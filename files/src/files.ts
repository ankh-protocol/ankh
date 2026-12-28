// 15: files at /files, over a disk (store.ts): what a file server does but for
// its key records and /info. The file server (server.ts) and the relay
// (../../relay/) both serve it.

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, rmSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as zlib from 'node:zlib';
import {
  authenticateHeader,
  checkBoundBody,
  checkFileCid,
  checkFilesInfo,
  cidHash,
  errorResponse,
  FILE_OPERATIONS,
  fileAnswer,
  fileAt,
  fileUrl,
  hex,
  isCid,
  isIdentity,
  MAX_KEEP,
  parseJson,
  readFileName,
  readKeepRequest,
  takesType,
  type BoundRequest,
  type ErrorBody,
  type ErrorCode,
  type FilesInfo,
  type KeepState,
} from '../../ref/src/index.ts';
import { openRemote } from './fetch.ts';
import { FileStore } from './store.ts';

/** What it takes and keeps, and where. */
export interface FilesConfig {
  /** The folder its files are in. */
  dir: string;
  /** The largest file, in bytes (15 §7). */
  maxBytes: number;
  /** The media types it takes (15 §7). Absent: all. */
  types?: string[];
  /** Who may upload. Absent: anyone. */
  identities?: string[];
  /** The most bytes it keeps for one identity. Absent: as many as there's room for. */
  quota?: number;
  /** Whether it gets files from where a request says (15 §4). */
  fetch: boolean;
  /** Gets them from this machine and private networks too, and over `http`: for trying it out, never on a server others can reach. */
  loopback: boolean;
}

export const FILES_DEFAULTS: Omit<FilesConfig, 'dir'> = { maxBytes: 104_857_600, fetch: true, loopback: false };

/** Milliseconds a transfer may be silent: it may take hours, but not hang. */
export const SILENT_MS = 60_000;

/** Files it gets from elsewhere at once, in all and for one identity. */
const FETCHES = 8;
const FETCHES_EACH = 2;
/** Files that wait to be got, for one identity: a request's. */
const WAITING_EACH = MAX_KEEP;
const PAGE = 100;
/** A request's JSON: 1,000 files, or a key record of 12 KB with its definition. */
const MAX_JSON = 524_288;
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'Location, ETag, Accept-Ranges, Content-Length, Content-Range, Retry-After, WWW-Authenticate',
};
/** A refusal, thrown and answered as an error (07 §1.6). */
export class Refusal extends Error {
  readonly status: number;
  readonly body: ErrorBody;
  readonly headers: Record<string, string>;
  constructor(code: ErrorCode, message: string, o: { status?: number; headers?: Record<string, string>; key?: string } = {}) {
    super(message);
    const r = errorResponse(code, message, o.key === undefined ? {} : { key: o.key });
    this.status = o.status ?? r.status;
    this.body = r.body;
    this.headers = o.headers ?? {};
  }
}

/** A refusal for want of a good token, by `401` whatever is wrong with it (09 §5). */
export function needsToken(url: string, message: string, error?: 'key-missing' | 'key-revoked' | 'key-expired', key?: string): Refusal {
  return new Refusal(error ?? 'auth-required', message, { status: 401, key, headers: { 'WWW-Authenticate': authenticateHeader({ url, keys: url, error, key }) } });
}

const otherBody = (url: string) => needsToken(url, 'the token is for another body');

/** A request's JSON (07 §1.3), if it's what the token for `url` is bound to. */
export async function readJson(req: IncomingMessage, url: string, bound?: BoundRequest): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const x of req) {
    size += (x as Buffer).length;
    if (size > MAX_JSON) throw new Refusal('too-large', `the body is at most ${MAX_JSON} bytes`);
    chunks.push(x as Buffer);
  }
  let body: Buffer = Buffer.concat(chunks);
  const encoding = req.headers['content-encoding']?.trim().toLowerCase();
  if (encoding && encoding !== 'identity') {
    const o = { maxOutputLength: MAX_JSON };
    if (encoding !== 'gzip' && encoding !== 'zstd') throw new Refusal('invalid', 'bodies may be compressed with gzip or zstd', { status: 415, headers: { 'Accept-Encoding': 'gzip, zstd' } });
    try {
      body = encoding === 'gzip' ? zlib.gunzipSync(body, o) : zlib.zstdDecompressSync(body, o);
    } catch (err) {
      throw new Refusal((err as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE' ? 'too-large' : 'invalid', `the body isn't ${encoding} of at most ${MAX_JSON} bytes`);
    }
  }
  if (bound && !checkBoundBody(bound, body)) throw otherBody(url);
  return parseJson(body);
}

export function answer(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}): void {
  const bytes = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  res.writeHead(status, { ...CORS, 'Cache-Control': 'no-store', ...(bytes ? { 'Content-Type': 'application/json', 'Content-Length': String(bytes.length) } : {}), ...headers });
  res.end(res.req.method === 'HEAD' ? undefined : bytes);
}

/** What's left of a request that's refused isn't read for long: the answer is sent, with these headers, and then it's cut off. */
export function cutOff(req: IncomingMessage): Record<string, string> {
  if (req.complete) return {};
  req.unpipe();
  req.resume();
  setTimeout(() => req.destroy(), 2_000).unref();
  return { Connection: 'close' };
}

/** A file being got from elsewhere, and for whom. */
interface Fetch {
  size: number;
  from: string[];
  by: Set<string>;
  started: boolean;
}

/** The server that files are part of. */
export interface FilesHost {
  /** Its base URL. */
  url: string;
  now: () => number;
  /** Who a request is by, which needs a token for the operation (15 §8), and what the token is bound to, whose body is still to be checked. Throws if it has no good one. */
  authorOf(req: IncomingMessage, operation: string): { author: string; bound?: BoundRequest };
  /** The header that links an answer to its schema (07 §1.7), by the schema's name. */
  link(schema: string): Record<string, string>;
}

export interface Files {
  /** What `/info` says of them (15 §7). */
  readonly info: FilesInfo;
  readonly store: FileStore;
  /** Whether an identity may upload. Throws if not. */
  letIn(identity: string): void;
  /** Answer a request for `/files` or what's under it. `target` is what follows the base URL. Throws refusals. */
  handle(req: IncomingMessage, res: ServerResponse, target: string): Promise<void>;
  /** Stop getting files from elsewhere. The store is still to be closed. */
  stop(): Promise<void>;
}

/** Is this path, after the base URL, for files? */
export const isFilesPath = (path: string) => path === '/files' || path.startsWith('/files/');

export function createFiles(c: FilesConfig, o: FilesHost): Files {
  for (const i of c.identities ?? []) if (!isIdentity(i)) throw new Error(`identities: ${i} isn't one`);
  const info = checkFilesInfo({ maxBytes: c.maxBytes, ...(c.types ? { types: c.types } : {}), ...(c.identities ? { restricted: true } : {}) });
  const store = new FileStore(c.dir);
  store.clean();

  function letIn(identity: string): void {
    if (c.identities && !c.identities.includes(identity)) throw new Refusal('restricted', 'this server lets in only some identities');
  }

  function whose(req: IncomingMessage, operation: string): { author: string; bound?: BoundRequest } {
    const r = o.authorOf(req, operation);
    letIn(r.author);
    return r;
  }

  /** Write bytes to a new file, of at most `max`, and give where it is, its size and its hash in hex. */
  async function receive(from: Readable, max: number, signal?: AbortSignal): Promise<{ path: string; size: number; hash: string }> {
    const path = store.temporary();
    const hash = createHash('sha256');
    let size = 0;
    const count = new Transform({
      transform(chunk: Buffer, _, next) {
        size += chunk.length;
        if (size > max) return next(new Refusal('too-large', `at most ${max} bytes more are taken`));
        hash.update(chunk);
        next(null, chunk);
      },
    });
    try {
      await pipeline(from, count, createWriteStream(path, { flags: 'wx' }), { signal });
    } catch (err) {
      rmSync(path, { force: true });
      throw err;
    }
    return { path, size, hash: hash.digest('hex') };
  }

  // -------------------------------------------------------------------------
  // What it takes

  const fetches = new Map<string, Fetch>();
  /** Bytes of what's being got for an identity. */
  const coming = (identity: string) => [...fetches.values()].reduce((n, f) => (f.by.has(identity) ? n + f.size : n), 0);

  /** Why a file of this size isn't taken for an identity that doesn't keep it yet, if it isn't. */
  function refusal(identity: string, cid: string, size: number): ErrorCode | undefined {
    if (store.isBlocked(cid)) return 'blocked';
    if (size > c.maxBytes) return 'too-large';
    if (c.quota !== undefined && store.used(identity) + coming(identity) + size > c.quota) return 'too-large';
    return undefined;
  }

  const REASONS: Partial<Record<ErrorCode, string>> = { blocked: 'this server won\'t have this file', 'too-large': 'it\'s larger than this server takes, or than there\'s room for' };

  /** An upload's media type: what its `Content-Type` says, without parameters. */
  function typeOf(header: string | undefined): string {
    const type = header?.split(';')[0]!.trim().toLowerCase() ?? '';
    return MEDIA_TYPE.test(type) ? type : 'application/octet-stream';
  }

  // -------------------------------------------------------------------------
  // Endpoints

  /** `GET /files/<cid>` (15 §2), as the type its extension stands for, if it has one that does. */
  async function read(req: IncomingMessage, res: ServerResponse, name: string): Promise<void> {
    const { cid, type } = readFileName(name);
    const file = store.get(cid);
    if (!file) throw new Refusal('not-found', 'this server doesn\'t have the file', { headers: { 'Cache-Control': 'public, max-age=5' } });
    const { headers: asked } = req;
    const { status, headers, start, end } = fileAnswer(cid, { size: file.size, type: type ?? file.type }, { ...(req.method === 'GET' ? { range: asked.range, ifRange: asked['if-range']?.toString() } : {}), ifNoneMatch: asked['if-none-match'] });
    if (status === 416) throw new Refusal('invalid', 'the file has no such range', { status, headers });
    if (req.method === 'HEAD' || start === end) {
      res.writeHead(status, { ...CORS, ...headers });
      res.end();
      return;
    }
    const stream = createReadStream(store.path(cid), { start, end: end - 1 });
    await new Promise((resolve, reject) => stream.once('open', resolve).once('error', reject));
    res.writeHead(status, { ...CORS, ...headers });
    await pipeline(stream, res).catch((err: { code?: string }) => {
      if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw err;
    });
  }

  /** `PUT /files/<cid>` (15 §3). */
  async function upload(req: IncomingMessage, res: ServerResponse, cid: string): Promise<void> {
    const { author, bound } = whose(req, FILE_OPERATIONS.upload);
    if (req.headers['content-encoding']) throw new Refusal('invalid', 'a file is sent as it is, without Content-Encoding', { status: 415 });
    // What the token's body is must be the file, unless that's empty, which is seen once it's here.
    if (bound?.cid !== undefined && bound.cid !== cid) throw otherBody(o.url);
    const type = typeOf(req.headers['content-type']);
    if (!takesType(info, type)) throw new Refusal('refused', `this server doesn't take ${type}`);
    const length = req.headers['content-length'];
    const already = () => store.kept(author, cid) !== undefined;
    const check = (size: number) => {
      const why = already() ? undefined : refusal(author, cid, size);
      if (why) throw new Refusal(why, REASONS[why]!);
    };
    check(Number(length ?? 0));
    const got = await receive(req, c.maxBytes);
    try {
      if (bound && (bound.cid === undefined) !== (got.size === 0)) throw otherBody(o.url);
      if (got.hash !== hex(cidHash(cid))) throw new Refusal('invalid', 'the body isn\'t what the CID names');
      check(got.size);
      store.add(cid, { size: got.size, type }, got.path);
    } catch (err) {
      rmSync(got.path, { force: true });
      throw err;
    }
    const added = store.keep(author, cid, o.now());
    answer(res, added ? 201 : 200, store.kept(author, cid), { ...o.link('file'), ...(added ? { Location: fileAt(o.url, cid) } : {}) });
  }

  /** `POST /files` (15 §4). */
  async function keep(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { author, bound } = whose(req, FILE_OPERATIONS.upload);
    const { files: asked, from } = readKeepRequest(await readJson(req, o.url, bound), { loopback: c.loopback });
    const one = ({ cid, size }: { cid: string; size: number }): KeepState => {
      if (!isCid(cid)) return { cid, state: 'refused', error: 'unsupported' };
      const file = store.get(cid);
      if (file && file.size !== size) return { cid, state: 'refused', error: 'invalid' };
      if (file && store.kept(author, cid)) return { cid, state: 'kept' };
      const fetching = fetches.get(cid);
      if (fetching?.by.has(author)) return { cid, state: 'fetching' };
      const error = refusal(author, cid, size);
      if (error) return { cid, state: 'refused', error };
      if (file) {
        store.keep(author, cid, o.now());
        return { cid, state: 'kept' };
      }
      if (!from || !c.fetch || [...fetches.values()].filter((f) => f.by.has(author)).length >= WAITING_EACH) return { cid, state: 'missing' };
      // Someone else's may be of another size, or from where it isn't: then this one is missing, and can be asked for again.
      if (fetching) {
        if (fetching.size !== size) return { cid, state: 'missing' };
        fetching.by.add(author);
      } else fetches.set(cid, { size, from, by: new Set([author]), started: false });
      return { cid, state: 'fetching' };
    };
    const states = asked.map(one);
    startFetches();
    answer(res, 200, { files: states }, o.link('kept'));
  }

  const stop = new AbortController();
  const running = new Set<Promise<void>>();

  /** Start getting files that wait, as many as may be got at once. */
  function startFetches(): void {
    for (const [cid, f] of fetches) {
      if (running.size >= FETCHES || stop.signal.aborted) return;
      const busy = (who: string) => [...fetches.values()].filter((x) => x.started && x.by.has(who)).length >= FETCHES_EACH;
      if (f.started || [...f.by].every(busy)) continue;
      f.started = true;
      const run: Promise<void> = getFile(cid, f).finally(() => {
        running.delete(run);
        fetches.delete(cid);
        startFetches();
      });
      running.add(run);
    }
  }

  /** Get a file from the first place that has it, and keep it for those who asked. */
  async function getFile(cid: string, f: Fetch): Promise<void> {
    for (const mirror of f.from) {
      if (stop.signal.aborted) return;
      try {
        // Its template is checked, which over http it would fail.
        const url = c.loopback ? fileUrl(mirror.replace(/^http:/, 'https:'), cid).replace(/^https:/, new URL(mirror).protocol) : fileUrl(mirror, cid);
        const remote = await openRemote(url, f.size, c.loopback, stop.signal);
        const type = typeOf(remote.headers['content-type']);
        if (!takesType(info, type)) {
          remote.on('error', () => {});
          remote.destroy();
          continue;
        }
        const got = await receive(remote, f.size, stop.signal);
        if (got.size !== f.size || got.hash !== hex(cidHash(cid)) || store.isBlocked(cid)) {
          rmSync(got.path, { force: true });
          continue;
        }
        store.add(cid, { size: got.size, type }, got.path);
        for (const identity of f.by) store.keep(identity, cid, o.now());
        return;
      } catch {
        // The next may have it.
      }
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse, target: string): Promise<void> {
    const [path, query] = target.split('?') as [string, string?];
    const name = path === '/files' ? undefined : path.slice('/files/'.length);
    const allowed = name === undefined ? ['GET', 'HEAD', 'POST'] : ['GET', 'HEAD', 'PUT', 'DELETE'];
    if (!allowed.includes(req.method ?? '')) throw new Refusal('invalid', `this takes ${allowed.join(', ')}`, { status: 405, headers: { Allow: allowed.join(', ') } });
    if (name !== undefined) {
      if (query !== undefined) throw new Refusal('invalid', 'a file\'s URL has no query string');
      if (req.method === 'GET' || req.method === 'HEAD') return read(req, res, name);
      const cid = name;
      checkFileCid(cid);
      if (req.method === 'PUT') return upload(req, res, cid);
      const { author, bound } = whose(req, FILE_OPERATIONS.delete);
      if (bound?.cid !== undefined) throw otherBody(o.url);
      if (!store.release(author, cid)) throw new Refusal('not-found', 'the file isn\'t kept for this identity');
      return answer(res, 204);
    }
    if (req.method === 'POST') {
      if (query !== undefined) throw new Refusal('invalid', 'a request to keep files has nothing in its URL');
      return keep(req, res);
    }
    const { author, bound } = whose(req, FILE_OPERATIONS.list);
    if (bound?.cid !== undefined) throw otherBody(o.url);
    const after = query === undefined ? undefined : /^after=(\d{1,15})$/.exec(query)?.[1];
    if (query !== undefined && after === undefined) throw new Refusal('invalid', 'a list takes only after in its URL, as next gave it');
    answer(res, 200, { ...store.list(author, PAGE, after === undefined ? undefined : Number(after)), used: store.used(author), ...(c.quota === undefined ? {} : { quota: c.quota }) }, o.link('file-list'));
  }

  return {
    info,
    store,
    letIn,
    handle,
    stop: async () => {
      stop.abort();
      await Promise.all(running);
    },
  };
}

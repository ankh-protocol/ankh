// 14: files at /files, over a disk (file-store.ts). Whose a request is, server.ts says.

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, rmSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { PassThrough, Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as zlib from 'node:zlib';
import {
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
  readKeepRequest,
  takesType,
  TYPE_BYTES,
  typeOfBytes,
  type BoundRequest,
  type ErrorBody,
  type ErrorCode,
  type FilesInfo,
  type KeepState,
} from '../../ref/src/index.ts';
import { openRemote } from './fetch.ts';
import { FileStore } from './file-store.ts';

/** What it takes and keeps, and where. */
export interface FilesConfig {
  /** The folder its files are in. */
  dir: string;
  /** The largest file, in bytes (11 §7). */
  maxBytes: number;
  /** The media types it takes (11 §7). Absent: all. */
  types?: string[];
  /** Who may upload. Absent: anyone. */
  identities?: string[];
  /** The most bytes it keeps for one identity. Absent: as many as there's room for. */
  quota?: number;
  /** Whether it gets files from where a request says (11 §4). */
  fetch: boolean;
  /** Gets them from this machine and private networks too, and over `http`: for trying it out, never on a relay others can reach. */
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
/** A request's JSON: 1,000 files. */
const MAX_JSON = 524_288;
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': '*',
};
/** What's kept for someone is for them alone (11 §5). */
const PRIVATE = { 'Cache-Control': 'no-store' };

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

/** A refusal of a token that's bound to another request (09 §4). */
const otherBody = () => new Refusal('auth-required', 'the token is for another body', { headers: { 'WWW-Authenticate': 'Ankh' } });

/** A request's JSON (07 §1.3), if it's what its token is bound to. */
async function readJson(req: IncomingMessage, bound?: BoundRequest): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const x of bodyOf(req)) {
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
  if (bound && !checkBoundBody(bound, body)) throw otherBody();
  return parseJson(body);
}

/** How long what's left of a refused request is read for. */
const CUT_OFF_MS = 2_000;

/** What's in a request, as a stream that can be destroyed without it, as what's left of one that's refused is still to be read (`cutOff`). */
function bodyOf(req: IncomingMessage): Readable {
  const body = new PassThrough();
  const gone = () => req.complete || body.destroy(new Error('the request was cut off'));
  req.once('close', gone);
  body.once('close', () => req.off('close', gone));
  return req.pipe(body);
}

/**
 * Answer a request that's refused before all of it came. What's left is read, but not for long, and then it's cut off.
 * Node closes the connection as soon as such an answer ends, and whoever is still sending then gets an error instead of
 * the answer. So it's sent whole, and ended later.
 */
export function cutOff(req: IncomingMessage, res: ServerResponse, status: number, headers: Record<string, string>, body: Buffer | undefined): void {
  // The answer has no socket yet if one before it on the connection is still being sent.
  const { socket } = req;
  const late = setTimeout(() => socket.destroy(), CUT_OFF_MS);
  late.unref();
  res.once('close', () => clearTimeout(late));
  res.writeHead(status, { ...headers, Connection: 'close' });
  if (body) res.write(body);
  else res.flushHeaders();
  req.once('end', () => res.end());
  req.unpipe();
  req.resume();
}

/** A file being got from elsewhere, and for whom. */
interface Fetch {
  size: number;
  from: string[];
  by: Set<string>;
  started: boolean;
}

/** The relay that files are part of. */
export interface FilesHost {
  /** Its base URL (07 §1.2). */
  base: string;
  now: () => number;
  /** Who a request is by, which needs a token for the operation (11 §8), and what the token is bound to, whose body is still to be checked. Throws if it has no good one. */
  authorOf(req: IncomingMessage, operation: string): { author: string; bound?: BoundRequest };
  /** Answers with JSON of the schema named (07 §1.7). */
  send(req: IncomingMessage, res: ServerResponse, status: number, body: unknown, headers: Record<string, string>, schema: string): void;
}

export interface Files {
  /** What the relay says of them (11 §7). */
  readonly info: FilesInfo;
  readonly store: FileStore;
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
    if (c.identities && !c.identities.includes(identity)) throw new Refusal('restricted', 'this relay lets in only some identities');
  }

  function whose(req: IncomingMessage, operation: string): { author: string; bound?: BoundRequest } {
    const r = o.authorOf(req, operation);
    letIn(r.author);
    return r;
  }

  /** Write bytes to a new file, of at most `max`, and give where it is, its size, its hash in hex and the type they show (11 §2.1). */
  async function receive(from: Readable, max: number, signal?: AbortSignal): Promise<{ path: string; size: number; hash: string; type: string }> {
    const path = store.temporary();
    const hash = createHash('sha256');
    let size = 0;
    let start = Buffer.alloc(0);
    const count = new Transform({
      transform(chunk: Buffer, _, next) {
        size += chunk.length;
        if (size > max) return next(new Refusal('too-large', `at most ${max} bytes more are taken`));
        hash.update(chunk);
        if (start.length < TYPE_BYTES) start = Buffer.concat([start, chunk.subarray(0, TYPE_BYTES - start.length)]);
        next(null, chunk);
      },
    });
    try {
      await pipeline(from, count, createWriteStream(path, { flags: 'wx' }), { signal });
    } catch (err) {
      rmSync(path, { force: true });
      throw err;
    }
    return { path, size, hash: hash.digest('hex'), type: typeOfBytes(start) };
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
    // One it deleted lately counts already (11 §6).
    if (c.quota !== undefined && !store.isBinned(identity, cid) && store.used(identity) + coming(identity) + size > c.quota) return 'too-large';
    return undefined;
  }

  const REASONS: Partial<Record<ErrorCode, string>> = { blocked: 'this relay won\'t have this file', 'too-large': 'it\'s larger than this relay takes, or than there\'s room for' };

  /** The media type that a `Content-Type` says, without parameters: only for whether the file is taken (11 §7). */
  function saidType(header: string | undefined): string {
    const type = header?.split(';')[0]!.trim().toLowerCase() ?? '';
    return MEDIA_TYPE.test(type) ? type : 'application/octet-stream';
  }

  // -------------------------------------------------------------------------
  // Endpoints

  /** `GET /files/<cid>` (11 §2). */
  async function read(req: IncomingMessage, res: ServerResponse, cid: string): Promise<void> {
    const file = store.get(cid);
    if (!file) throw new Refusal('not-found', 'this relay doesn\'t have the file', { headers: { 'Cache-Control': 'public, max-age=5' } });
    const { headers: asked } = req;
    const { status, headers, start, end } = fileAnswer(cid, file, { ...(req.method === 'GET' ? { range: asked.range, ifRange: asked['if-range']?.toString() } : {}), ifNoneMatch: asked['if-none-match'] });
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

  /** `PUT /files/<cid>` (11 §3). */
  async function upload(req: IncomingMessage, res: ServerResponse, cid: string): Promise<void> {
    const { author, bound } = whose(req, FILE_OPERATIONS.upload);
    if (req.headers['content-encoding']) throw new Refusal('invalid', 'a file is sent as it is, without Content-Encoding', { status: 415 });
    // What the token's body is must be the file, unless that's empty, which is seen once it's here.
    if (bound?.cid !== undefined && bound.cid !== cid) throw otherBody();
    const type = saidType(req.headers['content-type']);
    if (!takesType(info, type)) throw new Refusal('refused', `this relay doesn't take ${type}`);
    const length = req.headers['content-length'];
    const already = () => store.kept(author, cid) !== undefined;
    const check = (size: number) => {
      const why = already() ? undefined : refusal(author, cid, size);
      if (why) throw new Refusal(why, REASONS[why]!);
    };
    check(Number(length ?? 0));
    const got = await receive(bodyOf(req), c.maxBytes);
    try {
      if (bound && (bound.cid === undefined) !== (got.size === 0)) throw otherBody();
      if (got.hash !== hex(cidHash(cid))) throw new Refusal('invalid', 'the body isn\'t what the CID names');
      check(got.size);
      store.add(cid, { size: got.size, type: got.type }, got.path);
    } catch (err) {
      rmSync(got.path, { force: true });
      throw err;
    }
    const added = store.keep(author, cid, o.now());
    o.send(req, res, added ? 201 : 200, store.kept(author, cid), { ...PRIVATE, ...(added ? { Location: fileAt(o.base, cid) } : {}) }, 'file');
  }

  /** `POST /files` (11 §4). */
  async function keep(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { author, bound } = whose(req, FILE_OPERATIONS.upload);
    const { files: asked, from } = readKeepRequest(await readJson(req, bound), { loopback: c.loopback });
    const one = ({ cid, size }: { cid: string; size: number }): KeepState => {
      if (!isCid(cid)) return { cid, state: 'refused', error: { code: 'unsupported' } };
      const file = store.get(cid, author);
      if (file && file.size !== size) return { cid, state: 'refused', error: { code: 'invalid' } };
      if (file && store.kept(author, cid)) return { cid, state: 'kept' };
      const fetching = fetches.get(cid);
      if (fetching?.by.has(author)) return { cid, state: 'fetching' };
      const code = refusal(author, cid, size);
      if (code) return { cid, state: 'refused', error: { code } };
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
    o.send(req, res, 200, { files: states }, PRIVATE, 'kept');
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
        const type = saidType(remote.headers['content-type']);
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
        store.add(cid, { size: got.size, type: got.type }, got.path);
        for (const identity of f.by) store.keep(identity, cid, o.now());
        return;
      } catch {
        // The next may have it.
      }
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse, target: string): Promise<void> {
    const [path, query] = target.split('?') as [string, string?];
    const cid = path === '/files' ? undefined : path.slice('/files/'.length);
    const allowed = cid === undefined ? ['GET', 'HEAD', 'POST'] : ['GET', 'HEAD', 'PUT', 'DELETE'];
    if (!allowed.includes(req.method ?? '')) throw new Refusal('invalid', `this takes ${allowed.join(', ')}`, { status: 405, headers: { Allow: allowed.join(', ') } });
    if (cid !== undefined) {
      if (query !== undefined) throw new Refusal('invalid', 'a file\'s URL has no query string');
      checkFileCid(cid);
      if (req.method === 'GET' || req.method === 'HEAD') return read(req, res, cid);
      if (req.method === 'PUT') return upload(req, res, cid);
      const { author, bound } = whose(req, FILE_OPERATIONS.delete);
      if (bound?.cid !== undefined) throw otherBody();
      if (!store.release(author, cid, o.now())) throw new Refusal('not-found', 'the file isn\'t kept for this identity');
      res.writeHead(204, { ...CORS, ...PRIVATE });
      res.end();
      return;
    }
    if (req.method === 'POST') {
      if (query !== undefined) throw new Refusal('invalid', 'a request to keep files has nothing in its URL');
      return keep(req, res);
    }
    const { author, bound } = whose(req, FILE_OPERATIONS.list);
    if (bound?.cid !== undefined) throw otherBody();
    const after = query === undefined ? undefined : /^after=(\d{1,15})$/.exec(query)?.[1];
    if (query !== undefined && after === undefined) throw new Refusal('invalid', 'a list takes only after in its URL, as next gave it');
    o.send(req, res, 200, { ...store.list(author, PAGE, after === undefined ? undefined : Number(after)), used: store.used(author), ...(c.quota === undefined ? {} : { quota: c.quota }) }, PRIVATE, 'file-list');
  }

  return {
    info,
    store,
    handle,
    stop: async () => {
      stop.abort();
      await Promise.all(running);
    },
  };
}

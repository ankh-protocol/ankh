// 15: a file server's HTTP API, over files on a disk (store.ts).

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as zlib from 'node:zlib';
import {
  AnkhError,
  authenticateHeader,
  checkBoundBody,
  checkFileCid,
  checkFilesInfo,
  checkToken,
  cidHash,
  errorFrom,
  errorResponse,
  FILE_OPERATIONS,
  fileAt,
  fileUrl,
  hex,
  isCid,
  isIdentity,
  isObject,
  KEY_KIND,
  MAX_KEEP,
  parseJson,
  publishResponse,
  readKeepRequest,
  ServiceKeys,
  takesType,
  type BoundRequest,
  type ErrorBody,
  type ErrorCode,
  type FilesInfo,
  type KeepState,
  type RelayInfo,
} from '../../ref/src/index.ts';
import { openRemote } from './fetch.ts';
import { FileStore } from './store.ts';

export interface Config {
  /** The server's base URL, which tokens name. */
  url: string;
  host: string;
  port: number;
  /** The folder its files are in. */
  dir: string;
  name: string;
  description: string;
  operator?: string;
  contact?: string;
  terms?: string;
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

export const DEFAULTS: Config = {
  url: 'http://127.0.0.1:8789',
  host: '127.0.0.1',
  port: 8789,
  dir: 'data',
  name: 'Ankh file server',
  description: 'The Ankh reference file server.',
  maxBytes: 104_857_600,
  fetch: true,
  loopback: false,
};

/** Files it gets from elsewhere at once, in all and for one identity. */
const FETCHES = 8;
const FETCHES_EACH = 2;
/** Files that wait to be got, for one identity: a request's. */
const WAITING_EACH = MAX_KEEP;
const PAGE = 100;
/** A request's JSON: 1,000 files, or a key record of 12 KB with its definition. */
const MAX_JSON = 524_288;
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'Location, ETag, Accept-Ranges, Content-Length, Content-Range, Retry-After, WWW-Authenticate',
};
const PREFLIGHT = {
  ...CORS,
  'Access-Control-Allow-Methods': 'GET, HEAD, PUT, POST, DELETE',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Content-Encoding, Range, If-Range, If-None-Match',
  'Access-Control-Max-Age': '86400',
};

/** A refusal, thrown and answered as an error (07 §1.6). */
class Refusal extends Error {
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

/** A file being got from elsewhere, and for whom. */
interface Fetch {
  size: number;
  from: string[];
  by: Set<string>;
  started: boolean;
}

export interface FileServer {
  readonly config: Config;
  readonly store: FileStore;
  readonly server: Server;
  address(): AddressInfo;
  listen(): Promise<void>;
  close(): Promise<void>;
}

/** A file server with this configuration. `listen` starts it. */
export function createFileServer(config: Partial<Config> = {}, now: () => number = () => Date.now()): FileServer {
  const c: Config = { ...DEFAULTS, ...config };
  for (const i of c.identities ?? []) if (!isIdentity(i)) throw new Error(`identities: ${i} isn't one`);
  const files: FilesInfo = checkFilesInfo({ maxBytes: c.maxBytes, ...(c.types ? { types: c.types } : {}), ...(c.identities ? { restricted: true } : {}) });
  const info: RelayInfo = {
    name: c.name,
    description: c.description,
    ...(c.operator ? { operator: c.operator } : {}),
    ...(c.contact ? { contact: c.contact } : {}),
    ...(c.terms ? { terms: c.terms } : {}),
    // It isn't a relay, and takes only what it checks tokens by.
    publish: [{ where: { kind: KEY_KIND }, ...(c.identities ? { restricted: true } : {}) }],
    files,
  };
  const base = new URL(c.url).pathname.replace(/\/$/, '');
  const store = new FileStore(c.dir);
  const keys = new ServiceKeys(now);
  for (const r of store.keyRequests()) keys.receive(r);
  const letIn = (identity: string) => c.identities === undefined || c.identities.includes(identity);

  // -------------------------------------------------------------------------
  // Tokens

  /** Who a request is by, which needs a token for the operation (15 §8), and what the token is bound to. */
  function authorOf(req: IncomingMessage, operation: string): { author: string; bound?: BoundRequest } {
    const target = (req.url ?? '').slice(base.length);
    const r = checkToken(req.headers.authorization, { url: c.url, now: now(), request: { method: req.method ?? '', target }, operation, keyRecords: keys.keyRecords });
    if (!r) throw needsToken('this takes a token');
    if (!r.ok) {
      if (r.code === 'restricted') throw new Refusal('restricted', r.message);
      throw r.code === 'auth-required' ? needsToken(r.message) : needsToken(r.message, r.code, r.code === 'key-missing' ? r.key : undefined);
    }
    if (!letIn(r.author)) throw new Refusal('restricted', 'this server lets in only some identities');
    return { author: r.author, bound: r.request };
  }

  /** A refusal for want of a good token, by `401` whatever is wrong with it (09 §5). */
  function needsToken(message: string, error?: 'key-missing' | 'key-revoked' | 'key-expired', key?: string): Refusal {
    return new Refusal(error ?? 'auth-required', message, { status: 401, key, headers: { 'WWW-Authenticate': authenticateHeader({ url: c.url, keys: c.url, error, key }) } });
  }

  const otherBody = () => needsToken('the token is for another body');

  // -------------------------------------------------------------------------
  // Bodies

  /** A request's JSON (07 §1.3), and whether it's what the token is bound to. */
  async function readJson(req: IncomingMessage, bound?: BoundRequest): Promise<unknown> {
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
    if (bound && !checkBoundBody(bound, body)) throw otherBody();
    return parseJson(body);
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

  const answer = (res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}) => {
    const bytes = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    res.writeHead(status, { ...CORS, 'Cache-Control': 'no-store', ...(bytes ? { 'Content-Type': 'application/json', 'Content-Length': String(bytes.length) } : {}), ...headers });
    res.end(res.req.method === 'HEAD' ? undefined : bytes);
  };

  /** `GET /files/<cid>` (15 §2). */
  async function read(req: IncomingMessage, res: ServerResponse, cid: string): Promise<void> {
    const file = store.get(cid);
    if (!file) throw new Refusal('not-found', 'this server doesn\'t have the file', { headers: { 'Cache-Control': 'public, max-age=5' } });
    const etag = `"${cid}"`;
    const headers: Record<string, string> = {
      ...CORS,
      ETag: etag,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Type': file.type,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': 'sandbox',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    };
    if (req.headers['if-none-match']?.split(',').some((t) => ['*', etag].includes(t.trim().replace(/^W\//, '')))) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    // Several ranges, or one in a form that isn't known, get the whole, as HTTP lets it.
    const asked = req.method === 'GET' && (req.headers['if-range'] ?? etag) === etag ? /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '') : null;
    let [start, end] = [0, file.size - 1];
    let status = 200;
    if (asked && (asked[1] !== '' || asked[2] !== '')) {
      if (asked[1] === '') start = asked[2] === '0' || Number(asked[2]) === 0 ? file.size : Math.max(0, file.size - Number(asked[2]));
      else {
        start = Number(asked[1]);
        if (asked[2] !== '') end = Math.min(end, Number(asked[2]));
      }
      // A range that ends before it starts isn't one.
      if (asked[1] !== '' && asked[2] !== '' && Number(asked[2]) < Number(asked[1])) [start, end] = [0, file.size - 1];
      else if (start >= file.size) throw new Refusal('invalid', 'the file has no such range', { status: 416, headers: { 'Content-Range': `bytes */${file.size}` } });
      else {
        status = 206;
        headers['Content-Range'] = `bytes ${start}-${end}/${file.size}`;
      }
    }
    headers['Content-Length'] = String(end - start + 1);
    if (req.method === 'HEAD' || file.size === 0) {
      res.writeHead(status, headers);
      res.end();
      return;
    }
    const stream = createReadStream(store.path(cid), { start, end });
    await new Promise((resolve, reject) => stream.once('open', resolve).once('error', reject));
    res.writeHead(status, headers);
    await pipeline(stream, res).catch((err: { code?: string }) => {
      if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw err;
    });
  }

  /** `PUT /files/<cid>` (15 §3). */
  async function upload(req: IncomingMessage, res: ServerResponse, cid: string): Promise<void> {
    const { author, bound } = authorOf(req, FILE_OPERATIONS.upload);
    if (req.headers['content-encoding']) throw new Refusal('invalid', 'a file is sent as it is, without Content-Encoding', { status: 415 });
    // What the token's body is must be the file, unless that's empty, which is seen once it's here.
    if (bound?.cid !== undefined && bound.cid !== cid) throw otherBody();
    const type = typeOf(req.headers['content-type']);
    if (!takesType(files, type)) throw new Refusal('refused', `this server doesn't take ${type}`);
    const length = req.headers['content-length'];
    const already = () => store.kept(author, cid) !== undefined;
    const check = (size: number) => {
      const why = already() ? undefined : refusal(author, cid, size);
      if (why) throw new Refusal(why, REASONS[why]!);
    };
    check(Number(length ?? 0));
    const got = await receive(req, c.maxBytes);
    try {
      if (bound && (bound.cid === undefined) !== (got.size === 0)) throw otherBody();
      if (got.hash !== hex(cidHash(cid))) throw new Refusal('invalid', 'the body isn\'t what the CID names');
      check(got.size);
      store.add(cid, { size: got.size, type }, got.path);
    } catch (err) {
      rmSync(got.path, { force: true });
      throw err;
    }
    const added = store.keep(author, cid, now());
    answer(res, added ? 201 : 200, store.kept(author, cid), added ? { Location: fileAt(c.url, cid) } : {});
  }

  /** `POST /files` (15 §4). */
  async function keep(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { author, bound } = authorOf(req, FILE_OPERATIONS.upload);
    const { files: asked, from } = readKeepRequest(await readJson(req, bound), { loopback: c.loopback });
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
        store.keep(author, cid, now());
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
    answer(res, 200, { files: states });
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
        if (!takesType(files, type)) {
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
        for (const identity of f.by) store.keep(identity, cid, now());
        return;
      } catch {
        // The next may have it.
      }
    }
  }

  /** `POST /records`: a key record (09 §3.1). */
  async function sendKey(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readJson(req);
    const record = isObject(body) && isObject(body.record) ? body.record : {};
    if (record.kind === KEY_KIND && typeof record.author === 'string' && !letIn(record.author)) throw new Refusal('restricted', 'this server lets in only some identities');
    const { id, result } = keys.receive(body);
    // An older version than the one it has isn't kept.
    if (result.ok && !('duplicate' in result && result.duplicate) && !('current' in result && result.current)) store.saveKey(String(record.author), String(record.slot), body);
    const r = publishResponse(id, result);
    answer(res, r.status, r.body);
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, PREFLIGHT);
      res.end();
      return;
    }
    const [path, query] = ((req.url ?? '/').startsWith(base) ? (req.url ?? '/').slice(base.length) : '').split('?') as [string, string?];
    const cid = path.startsWith('/files/') ? path.slice('/files/'.length) : undefined;
    const methods: Record<string, string[]> = { '/files': ['GET', 'HEAD', 'POST'], '/info': ['GET', 'HEAD'], '/records': ['POST'] };
    const allowed = cid === undefined ? (Object.hasOwn(methods, path) ? methods[path]! : undefined) : ['GET', 'HEAD', 'PUT', 'DELETE'];
    if (!allowed) throw new Refusal('invalid', 'no such endpoint', { status: 404 });
    if (!allowed.includes(req.method ?? '')) throw new Refusal('invalid', `this takes ${allowed.join(', ')}`, { status: 405, headers: { Allow: allowed.join(', ') } });
    if (cid !== undefined) {
      checkFileCid(cid);
      if (query !== undefined) throw new Refusal('invalid', 'a file\'s URL ends with its CID');
      if (req.method === 'PUT') return upload(req, res, cid);
      if (req.method !== 'DELETE') return read(req, res, cid);
      const { author, bound } = authorOf(req, FILE_OPERATIONS.delete);
      if (bound?.cid !== undefined) throw otherBody();
      if (!store.release(author, cid)) throw new Refusal('not-found', 'the file isn\'t kept for this identity');
      return answer(res, 204);
    }
    if (path === '/info') return answer(res, 200, info, { 'Cache-Control': 'public, max-age=300' });
    if (path === '/records') return sendKey(req, res);
    if (req.method === 'POST') {
      if (query !== undefined) throw new Refusal('invalid', 'a request to keep files has nothing in its URL');
      return keep(req, res);
    }
    const { author, bound } = authorOf(req, FILE_OPERATIONS.list);
    if (bound?.cid !== undefined) throw otherBody();
    const after = query === undefined ? undefined : /^after=(\d{1,15})$/.exec(query)?.[1];
    if (query !== undefined && after === undefined) throw new Refusal('invalid', 'a list takes only after in its URL, as next gave it');
    answer(res, 200, { ...store.list(author, PAGE, after === undefined ? undefined : Number(after)), used: store.used(author), ...(c.quota === undefined ? {} : { quota: c.quota }) });
  }

  const server = createServer({ requestTimeout: 0 }, (req, res) => {
    handle(req, res).catch((err: unknown) => {
      if (res.headersSent || res.destroyed) return void res.destroy();
      // What's left of an upload that's refused isn't read for long: the answer is sent, and then it's cut off.
      const headers: Record<string, string> = {};
      if (!req.complete) {
        headers.Connection = 'close';
        req.unpipe();
        req.resume();
        setTimeout(() => req.destroy(), 2_000).unref();
      }
      if (err instanceof Refusal) return answer(res, err.status, err.body, { ...headers, ...err.headers });
      if (err instanceof AnkhError) {
        const r = errorFrom(err);
        return answer(res, r.status, r.body, headers);
      }
      console.error(err);
      answer(res, 500, { error: 'error', message: 'the server failed' }, headers);
    });
  });
  // An upload may take hours, but not be silent for a minute.
  server.timeout = 60_000;

  return {
    config: c,
    store,
    server,
    address: () => server.address() as AddressInfo,
    listen: () => {
      store.clean();
      return new Promise((resolve) => server.listen(c.port, c.host, () => resolve()));
    },
    close: async () => {
      stop.abort();
      await Promise.all(running);
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      store.close();
    },
  };
}

// 05: the relay's HTTP API, around a Store kept in SQLite, and the definitions it has at /kinds/ (05 §6).

import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Transform } from 'node:stream';
import * as zlib from 'node:zlib';
import {
  AnkhError,
  byteLength,
  checkAuth,
  checkBoundBody,
  errorFrom,
  errorResponse,
  Gatekeeper,
  hllEncode,
  isBoundTo,
  isWellFormedCid,
  isObject,
  KEY_KIND,
  NOBODY,
  MEMBERS,
  parseQueryString,
  publishResponse,
  queryTarget,
  Store,
  timestamp,
  type AnkhRecord,
  type BoundRequest,
  type ErrorBody,
  type LiveQuery,
  type Message,
  type Row,
  type Response,
  wantsStatus,
  wantsStream,
} from '../../ref/src/index.ts';
import { DEFAULTS, type Challenges, type Config } from './config.ts';
import { SqliteBackend } from './sqlite.ts';

/** Encodings for request and response bodies, best first (05 §1.3). */
const ENCODINGS = ['zstd', 'br', 'gzip'] as const;
type Encoding = (typeof ENCODINGS)[number];
/** Responses smaller than this go uncompressed. */
const COMPRESS_FROM = 1_024;
/** The longest query body taken, in bytes. */
const MAX_QUERY_BYTES = 1 << 20;
/** How long a found record by id may be cached, in seconds: a year, unless it expires sooner. */
const LONG = 31_536_000;
const HOUR = 3_600_000;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'Location, ETag, Retry-After, WWW-Authenticate',
};

const PREFLIGHT = {
  ...CORS,
  'Access-Control-Allow-Methods': 'GET, POST',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Content-Encoding, Last-Event-ID',
  'Access-Control-Max-Age': '86400',
};

/** A refusal, thrown and answered as an error response (05 §1.6). */
class Refusal extends Error {
  readonly response: Response<ErrorBody>;
  readonly headers: Record<string, string>;
  constructor(response: Response<ErrorBody>, headers: Record<string, string> = {}) {
    super(response.body.message ?? response.body.error);
    this.response = response;
    this.headers = headers;
  }
}

const refuse = (...a: Parameters<typeof errorResponse>) => new Refusal(errorResponse(...a));

/** The best encoding a request's Accept-Encoding allows, if any. */
function acceptedEncoding(header: string | undefined): Encoding | undefined {
  if (!header) return undefined;
  const offered = new Map<string, number>();
  for (const part of header.split(',')) {
    const [name, ...params] = part.trim().toLowerCase().split(';');
    const q = params.map((p) => /^\s*q=([\d.]+)\s*$/.exec(p)?.[1]).find((x) => x !== undefined);
    offered.set(name!, q === undefined ? 1 : Number(q));
  }
  return ENCODINGS.find((e) => (offered.get(e) ?? offered.get('*') ?? 0) > 0);
}

function compress(body: Buffer, e: Encoding): Buffer {
  if (e === 'zstd') return zlib.zstdCompressSync(body);
  if (e === 'br') return zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } });
  return zlib.gzipSync(body);
}

function decompress(body: Buffer, e: string, max: number): Buffer {
  const o = { maxOutputLength: max };
  if (e === 'zstd') return zlib.zstdDecompressSync(body, o);
  if (e === 'br') return zlib.brotliDecompressSync(body, o);
  if (e === 'gzip') return zlib.gunzipSync(body, o);
  throw new Refusal({ status: 415, body: { error: 'invalid', message: `this relay takes request bodies in ${ENCODINGS.join(', ')}` } });
}

/** A stream that compresses an event stream; the relay flushes it at `live` and after each message that follows (05 §1.3). */
function compressor(e: Encoding): Transform & { flush(cb?: () => void): void } {
  if (e === 'zstd') return zlib.createZstdCompress() as never;
  if (e === 'br') return zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }) as never;
  return zlib.createGzip() as never;
}

/** A subscription that is open (05 §2.5). */
interface Subscription {
  live: LiveQuery;
  client: string;
  send(event: string, data: unknown, id?: number): void;
  close(error?: Response<ErrorBody>): void;
  /** Kinds its subqueries read, whose records change their sets (05 §2.3 rule 5); undefined for any. */
  joinKinds?: Set<string>;
  /** What it remembered for its includes when it sent `live` (05 §2.5). */
  rememberedAtLive: number;
}

/** The kinds a query's subqueries read from, or undefined if one of them names none, so any record could change it. */
function subqueryKinds(query: unknown): Set<string> | undefined {
  const kinds = new Set<string>();
  let any = false;
  const visit = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(visit);
    if (!isObject(x)) return;
    if ('$from' in x && isObject(x.$from)) {
      const k = x.$from.kind;
      if (typeof k === 'string') kinds.add(k);
      else if (isObject(k) && Array.isArray(k.$in)) for (const v of k.$in) kinds.add(String(v));
      else if (isObject(k) && typeof k.$eq === 'string') kinds.add(k.$eq);
      else any = true;
    }
    Object.values(x).forEach(visit);
  };
  visit(query);
  return any ? undefined : kinds;
}

export interface Relay {
  readonly config: Config;
  readonly store: Store;
  /** What it challenges (05 §4.1). */
  readonly gate: Gatekeeper;
  /** Drop the identities idle for `challenges.idle` seconds now, rather than at the next hourly sweep (05 §4.2). */
  dropIdle(): string[];
  /** Check the load now, as the relay does each minute (05 §4.3), and give the bits it adds. */
  checkLoad(): number;
  readonly server: Server;
  /** The address it listens on, once listening. */
  readonly address: () => AddressInfo;
  listen(): Promise<void>;
  close(): Promise<void>;
}

/** A relay with this configuration. `listen` starts it. */
export function createRelay(config: Partial<Omit<Config, 'challenges'>> & { challenges?: Partial<Challenges> } = {}, now: () => number = () => Date.now()): Relay {
  const c: Config = {
    ...DEFAULTS,
    ...config,
    limits: { ...DEFAULTS.limits, ...config.limits },
    maxRead: { ...DEFAULTS.maxRead, ...config.maxRead },
    challenges: { ...DEFAULTS.challenges, ...config.challenges },
  };
  const backend = new SqliteBackend(c.database);
  /** When identities were made from each address, in the last hour (05 §4.2). */
  const made = new Map<string, number[]>();
  const madeFrom = (address: string) => {
    const times = (made.get(address) ?? []).filter((t) => t > now() - HOUR);
    if (times.length > 0) made.set(address, times);
    else made.delete(address);
    return times.length;
  };
  const gate = new Gatekeeper(now, {
    work: c.work,
    newIdentity: c.challenges.newIdentity,
    extra: (a) => (c.challenges.perAddress && a.record.kind === KEY_KIND && !a.known && a.address !== undefined ? madeFrom(a.address) : 0),
    url: c.challenges.url ? { base: `${c.url}/challenges`, lifetime: c.challenges.urlLifetime * 1000, grant: c.challenges.grant * 1000 } : undefined,
    maxSurcharge: c.challenges.maxSurcharge,
  });
  /** Requests being handled now, and the most at once since load was last checked (05 §4.3). */
  let inFlight = 0;
  let peak = 0;
  /** Each minute: ask a bit more if the relay was busy, a bit less if not (05 §4.3). */
  function checkLoad(): number {
    if (c.challenges.busy <= 0) return gate.surcharge;
    const busy = peak >= c.challenges.busy;
    peak = inFlight;
    return gate.adjust(busy);
  }
  const store = new Store(now, { backend, indexModes: c.indexModes, work: c.work, gate, maxRead: c.maxRead });
  /** When each identity last authenticated or published, so the idle can be dropped (05 §4.2). */
  const used = new Map<string, number>();
  const use = (author: string) => {
    if (used.size > 100_000) used.clear();
    used.set(author, now());
  };
  const subscriptions = new Set<Subscription>();
  /** Checked auth records, by header, until they expire: a signature is checked once, not on every request. */
  const auths = new Map<string, { author: string; expires: number; request?: BoundRequest }>();
  /** The requests whose auth records are bound to them, whose bodies are still to be checked (12 §4). */
  const bound = new WeakMap<IncomingMessage, BoundRequest>();
  const refuseAuth = (message: string) => new Refusal(errorResponse('auth-required', message), { 'WWW-Authenticate': 'Ankh' });

  const info = {
    name: c.name,
    description: c.description,
    software: 'https://github.com/ankh-protocol/ankh/tree/main/relay',
    version: '0.0.0',
    ankh: 1,
    limits: {
      maxRecordBytes: c.limits.maxRecordBytes,
      maxDefinitionBytes: c.limits.maxDefinitionBytes,
      defaultLimit: c.limits.defaultLimit,
      maxLimit: c.limits.maxLimit,
      maxSubscriptions: c.limits.maxSubscriptions,
      maxQueryValues: c.limits.maxQueryValues,
      maxSubqueryDepth: c.limits.maxSubqueryDepth,
      maxSubqueries: c.limits.maxSubqueries,
      maxSubqueryValues: c.limits.maxSubqueryValues,
      maxIncludes: c.limits.maxIncludes,
      maxIncluded: c.limits.maxIncluded,
      authRequired: c.limits.authRequired,
    },
    ...(c.work ? { work: c.work } : {}),
    challenges: [...(c.work || c.challenges.newIdentity > 0 || c.challenges.perAddress || c.challenges.busy > 0 ? ['work'] : []), ...(c.challenges.url ? ['url'] : [])],
    meta: { work: { type: 'integer' } },
    requestEncodings: [...ENCODINGS],
    countHll: true,
    indexModes: [...c.indexModes],
    keepsVersions: true,
    members: [...MEMBERS],
    accept: store.supports,
    kinds: 'any',
  };

  /** Who a request is made by (05 §4): an identity, or undefined if anonymous. Throws a refusal for a bad auth record. */
  function viewerOf(req: IncomingMessage): string | undefined {
    const header = req.headers.authorization;
    if (header === undefined) {
      if (c.limits.authRequired) throw refuseAuth('this relay needs requests authenticated');
      return undefined;
    }
    const line = { method: req.method ?? '', target: (req.url ?? '').slice(new URL(c.url).pathname.replace(/\/$/, '').length) };
    /** Hold a request to what its auth record is bound to: its body once it's read, or now if it has none to read. */
    const bind = (request: BoundRequest | undefined) => {
      if (request === undefined) return;
      if (!isBoundTo(request, line)) throw refuseAuth('the auth record is for another request');
      const hasBody = req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length'] ?? 0) > 0;
      if (req.method === 'POST') bound.set(req, request);
      else if (hasBody || request.cid !== undefined) throw refuseAuth('the auth record is for another body');
    };
    const cached = auths.get(header);
    if (cached && cached.expires > now()) {
      bind(cached.request);
      use(cached.author);
      return cached.author;
    }
    const r = checkAuth(header, store, c.url, line, { address: req.socket.remoteAddress });
    if (!r) return undefined;
    if (!r.ok) {
      if (r.code === 'key-missing') throw refuse('key-missing', r.message, { key: r.key });
      if (r.code === 'challenge-required') throw refuse('challenge-required', r.message, { challenges: r.challenges });
      if (r.code === 'auth-required') throw refuseAuth(r.message);
      throw refuse(r.code, r.message);
    }
    bind(r.request);
    if (auths.size > 10_000) auths.clear();
    auths.set(header, { author: r.author, expires: Date.parse(r.record.expires!), ...(r.request ? { request: r.request } : {}) });
    use(r.author);
    return r.author;
  }

  async function readBody(req: IncomingMessage, max: number): Promise<unknown> {
    const body = await readBytes(req, max);
    try {
      return JSON.parse(body.toString('utf8'));
    } catch {
      throw refuse('invalid', 'the body is not JSON');
    }
  }

  /** A request's body, decompressed, of at most `max` bytes (05 §1.3). */
  async function readBytes(req: IncomingMessage, max: number): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > max) throw refuse('too-large', `request bodies are at most ${max} bytes`);
      chunks.push(chunk as Buffer);
    }
    let body: Buffer = Buffer.concat(chunks);
    const encoding = req.headers['content-encoding'];
    if (encoding && encoding !== 'identity') {
      try {
        body = decompress(body, encoding.trim().toLowerCase(), max);
      } catch (err) {
        if (err instanceof Refusal) throw err;
        throw refuse((err as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE' ? 'too-large' : 'invalid', `the body isn't valid ${encoding}`);
      }
    }
    const request = bound.get(req);
    if (request && !checkBoundBody(request, body)) throw refuseAuth('the auth record is for another body');
    return body;
  }

  /** The query a request carries (05 §2.2): in `q` for GET and HEAD, in the body for POST; and the cursor in `after`. */
  async function readQuery(req: IncomingMessage, url: URL): Promise<{ query: unknown; after?: string }> {
    const search = url.search.slice(1);
    if (req.method === 'GET' || req.method === 'HEAD') return parseQueryString(search);
    const after = /^after=([A-Za-z0-9._~-]+)$/.exec(search)?.[1];
    if (search !== '' && after === undefined) throw refuse('invalid', `a query sent with ${req.method} takes only after in its URL`);
    const query = await readBody(req, MAX_QUERY_BYTES);
    return after === undefined ? { query } : { query, after };
  }

  function send(req: IncomingMessage, res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
    let bytes: Buffer = Buffer.from(JSON.stringify(body));
    const out: Record<string, string> = { ...CORS, 'Content-Type': 'application/json', Vary: 'Accept-Encoding', ...headers };
    if (status === 200 && (req.method === 'GET' || req.method === 'HEAD')) {
      const etag = `"${createHash('sha256').update(bytes).digest('base64url').slice(0, 22)}"`;
      out.ETag = etag;
      if (req.headers['if-none-match']?.split(',').some((t) => t.trim().replace(/^W\//, '') === etag)) {
        res.writeHead(304, out);
        res.end();
        return;
      }
    }
    const encoding = bytes.length >= COMPRESS_FROM ? acceptedEncoding(req.headers['accept-encoding']) : undefined;
    if (encoding) {
      bytes = compress(bytes, encoding);
      out['Content-Encoding'] = encoding;
    }
    out['Content-Length'] = String(bytes.length);
    res.writeHead(status, out);
    res.end(req.method === 'HEAD' ? undefined : bytes);
  }

  /**
   * How long an answer may be cached, and by whom (05 §1.5). An answer to an
   * authenticated request may depend on who asked (10 §6.4), so it is never
   * for shared caches.
   */
  function cacheControl(viewer: string | undefined, maxAge: number, swr = 30): string {
    if (viewer !== undefined) return 'private, no-cache';
    return `public, max-age=${maxAge}${swr > 0 ? `, stale-while-revalidate=${swr}` : ''}`;
  }

  /** Tell the subscriptions a record matches about it (05 §2.5), resolving their subqueries again first if it could change them. */
  function broadcast(e: AnkhRecord, seq: number | undefined): void {
    for (const sub of subscriptions) {
      try {
        const changesSets = sub.joinKinds === undefined || sub.joinKinds.has(e.kind) || store.isDeletion(e);
        if (sub.live.joins && seq !== undefined && changesSets) sub.live.refresh();
        // With include, records have no id: what it found before can't be resumed (05 §2.5).
        for (const m of sub.live.arrive(e)) sub.send(m.event, m.data, sub.live.query.include ? undefined : seq);
        // Too much to remember: the client reopens it, and it starts over.
        if (sub.live.remembered - sub.rememberedAtLive > c.limits.maxSubqueryValues) sub.close();
      } catch (err) {
        sub.close(errorFrom(err));
      }
    }
  }

  async function publish(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const viewer = viewerOf(req);
    const body = await readBody(req, (c.limits.maxRecordBytes + c.limits.maxDefinitionBytes) * 2 + 4_096);
    // What else is wrong with the request is the store's to say.
    const { record: input, definitions } = isObject(body) ? body : {};
    if (isObject(input) && byteLength(input) > c.limits.maxRecordBytes) throw refuse('too-large', `records are at most ${c.limits.maxRecordBytes} bytes in canonical form`);
    if (Array.isArray(definitions) && definitions.reduce((n: number, d) => n + byteLength(d), 0) > c.limits.maxDefinitionBytes) {
      throw refuse('too-large', `a request's definitions are at most ${c.limits.maxDefinitionBytes} bytes together in canonical form`);
    }
    const address = req.socket.remoteAddress;
    const author = isObject(input) && typeof input.author === 'string' ? input.author : undefined;
    // A key record of an identity the relay doesn't know makes one (05 §4.2).
    const making = isObject(input) && input.kind === KEY_KIND && author !== undefined && !store.knows(author);
    const result = store.receive(body, viewer, { address });
    // Nobody isn't one author, whose use keeps its key records (05 §2.1, §4.2).
    if (result.ok && author !== undefined && author !== NOBODY) use(author);
    if (result.ok && !('duplicate' in result && result.duplicate) && making && address !== undefined) {
      madeFrom(address);
      made.set(address, [...(made.get(address) ?? []), now()]);
    }
    const id = isObject(input) && typeof input.id === 'string' ? input.id : '';
    const r = publishResponse(id, result);
    const headers: Record<string, string> = {};
    if (r.status === 201) headers.Location = c.url + queryTarget('/query', { versions: 'all', where: { id } });
    if (r.status === 401) headers['WWW-Authenticate'] = 'Ankh';
    send(req, res, r.status, r.body, headers);
    if (r.status === 201) broadcast(input as AnkhRecord, store.backend.get(id)?.seq);
    if (r.status === 202) broadcast(input as AnkhRecord, undefined);
  }

  async function query(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const viewer = viewerOf(req);
    const { query, after } = await readQuery(req, url);
    const page = store.page(query, { limits: c.limits, viewer, after, limit: c.limits.defaultLimit, maxLimit: c.limits.maxLimit });
    const where = isObject(query) ? (query.where as Record<string, unknown>) : {};
    let maxAge = 2;
    // A record by id changes only when it expires or is deleted (05 §1.5).
    if (isObject(where) && Object.keys(where).length === 1 && typeof where.id === 'string' && (query as { versions?: string }).versions === 'all' && !('include' in (query as object)) && page.records.length === 1) {
      const expires = (page.records[0] as { expires?: string }).expires;
      maxAge = expires === undefined ? LONG : Math.max(0, Math.min(LONG, Math.floor((Date.parse(expires) - now()) / 1000)));
    }
    // The same URL answers with a stream for Accept: text/event-stream, so caches keep the two apart (05 §1.5).
    send(req, res, 200, page, { 'Cache-Control': cacheControl(viewer, maxAge, maxAge === 2 ? 30 : 0), Vary: 'Accept, Accept-Encoding' });
  }

  async function count(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const viewer = viewerOf(req);
    const { query, after } = await readQuery(req, url);
    if (after !== undefined) throw refuse('invalid', 'a count has no pages');
    const t = store.tally(query, c.limits, viewer);
    const body = t.hll ? { count: t.count, hll: hllEncode(t.hll) } : { count: t.count };
    send(req, res, 200, body, { 'Cache-Control': cacheControl(viewer, 60, 60) });
  }

  /** The records stored after a `seq`, or undefined if they're more than the relay reads for a page. */
  function rowsSince(seq: number): Row[] | undefined {
    const rows: Row[] = [];
    for (const row of store.backend.since(seq)) {
      if (rows.length === c.maxRead.page) return undefined;
      rows.push(row);
    }
    return rows;
  }

  /** A query asked for as a stream (05 §2.5): its stored records, `live`, then new ones as they arrive. */
  async function subscribe(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const viewer = viewerOf(req);
    const { query, after } = await readQuery(req, url);
    if (after !== undefined) throw refuse('invalid', 'a stream doesn\'t page: page the JSON answer');
    const client = viewer ?? req.socket.remoteAddress ?? '?';
    let open = 0;
    for (const s of subscriptions) if (s.client === client) open++;
    if (open >= c.limits.maxSubscriptions) throw new Refusal(errorResponse('rate-limited', `at most ${c.limits.maxSubscriptions} subscriptions at once`), { 'Retry-After': '30' });
    const live = store.live(query, c.limits, viewer);
    const lastId = req.headers['last-event-id'];
    const resumeFrom = !live.query.include && typeof lastId === 'string' && /^\d{1,16}$/.test(lastId) ? Number(lastId) : undefined;
    // Stored records are sent with the latest seq now, so that resuming from any of them sends what arrived after.
    const snapshot = store.backend.lastSeq();
    let stored: (Message & { id?: number })[] = [];
    const missed = resumeFrom !== undefined && resumeFrom <= snapshot ? rowsSince(resumeFrom) : undefined;
    if (missed) {
      for (const row of missed) for (const m of live.arrive(row.record)) stored.push({ ...m, id: row.seq });
    } else {
      const limit = Math.min(live.query.limit ?? c.limits.defaultLimit, c.limits.maxLimit);
      stored = live.stored(limit).map((m) => (live.query.include ? m : { ...m, id: snapshot }));
    }

    const encoding = acceptedEncoding(req.headers['accept-encoding']);
    res.writeHead(200, {
      ...CORS,
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      Vary: 'Accept, Accept-Encoding',
      ...(encoding ? { 'Content-Encoding': encoding } : {}),
    });
    const z = encoding ? compressor(encoding) : undefined;
    if (z) z.pipe(res);
    const out = z ?? res;
    let closed = false;
    let idle: NodeJS.Timeout | undefined;
    // Stored records go out in one compressed run, flushed at live (05 §1.3).
    let flushing = false;
    const write = (text: string) => {
      if (closed) return;
      out.write(text);
      if (z && flushing) z.flush();
      clearTimeout(idle);
      idle = setTimeout(() => write(': nothing new for a while\n\n'), c.heartbeat * 1000);
    };
    const sub: Subscription = {
      live,
      client,
      joinKinds: subqueryKinds(query),
      rememberedAtLive: 0,
      send: (event, data, id) => write(`event: ${event}\n${id === undefined ? '' : `id: ${id}\n`}data: ${JSON.stringify(data)}\n\n`),
      close: (error) => {
        if (closed) return;
        if (error) sub.send('closed', error.body);
        closed = true;
        finish();
        out.end();
      },
    };
    let expiry: NodeJS.Timeout | undefined;
    const finish = () => {
      closed = true;
      subscriptions.delete(sub);
      clearTimeout(idle);
      clearTimeout(expiry);
    };
    req.on('close', finish);
    res.on('close', finish);
    for (const s of stored) sub.send(s.event, s.data, s.id);
    flushing = true;
    sub.send('live', {});
    sub.rememberedAtLive = live.remembered;
    subscriptions.add(sub);
    // An authenticated subscription ends when its auth record expires (05 §4).
    const auth = viewer !== undefined ? auths.get(req.headers.authorization!) : undefined;
    if (auth) expiry = setTimeout(() => sub.close(errorResponse('auth-required', 'the auth record has expired')), Math.max(0, auth.expires - now()));
  }

  /**
   * `/kinds/<kind>` (05 §6): the definition of every kind the relay has, as
   * the bytes the kind is the CID of.
   */
  function kinds(req: IncomingMessage, res: ServerResponse, url: URL, rest: string): void {
    const [cid, ...path] = rest.split('/');
    if (path.length > 0) throw new Refusal(errorResponse('not-found', 'this relay serves only a kind\'s definition, at the kind'));
    if (!isWellFormedCid(cid)) throw refuse('invalid', 'not a CID in the form 01 §2 allows');
    if (url.search !== '') throw refuse('invalid', '/kinds/ takes nothing in its URL but the kind');
    const block = store.kindBytes(cid);
    if (!block) throw new Refusal(errorResponse('not-found', 'this relay doesn\'t have the kind'), { 'Cache-Control': 'no-cache' });
    const etag = `"${cid}"`;
    const headers: Record<string, string> = {
      ...CORS,
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=29030400, immutable',
      ETag: etag,
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Accept-Encoding',
    };
    if (req.headers['if-none-match']?.split(',').some((t) => t.trim().replace(/^W\//, '') === etag)) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    let bytes: Buffer = Buffer.from(block);
    const encoding = bytes.length >= COMPRESS_FROM ? acceptedEncoding(req.headers['accept-encoding']) : undefined;
    if (encoding) {
      bytes = compress(bytes, encoding);
      headers['Content-Encoding'] = encoding;
    }
    headers['Content-Length'] = String(bytes.length);
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : bytes);
  }

  /**
   * A `url` challenge (05 §4.1): its page, which asks only that a button be
   * pressed, standing in for a captcha or a payment; pressing it finishes the
   * challenge; and as JSON, its status, which clients poll.
   */
  function challenge(req: IncomingMessage, res: ServerResponse, token: string): void {
    if (!c.challenges.url || !/^[a-z2-7]{1,64}$/.test(token)) throw new Refusal(errorResponse('not-found', 'no such challenge'));
    if (req.method === 'POST') gate.complete(token);
    const status = gate.status(token);
    if (req.method !== 'POST' && wantsStatus(req.headers.accept)) {
      return send(req, res, 200, { status }, { 'Cache-Control': 'no-store', Vary: 'Accept, Accept-Encoding', ...(status === 'pending' ? { 'Retry-After': '2' } : {}) });
    }
    const body =
      status === 'pending'
        ? `<form method="post"><p>Press the button to go on.</p><button>I'm here</button></form>`
        : status === 'done'
          ? '<p>Done. You can go back now.</p>'
          : '<p>This challenge has expired. Go back and try again.</p>';
    const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(c.name)}</title><h1>${escapeHtml(c.name)}</h1>${body}\n`;
    res.writeHead(200, { ...CORS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept' });
    res.end(req.method === 'HEAD' ? undefined : html);
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://relay');
    const base = new URL(c.url).pathname.replace(/\/$/, '');
    if (!url.pathname.startsWith(base)) throw refuse('invalid', 'no such endpoint');
    const path = url.pathname.slice(base.length) || '/';
    if (req.method === 'OPTIONS') {
      res.writeHead(204, PREFLIGHT);
      res.end();
      return;
    }
    const methods: Record<string, string[]> = { '/info': ['GET', 'HEAD'], '/records': ['POST'], '/query': ['GET', 'HEAD', 'POST'], '/count': ['GET', 'HEAD', 'POST'], '/': ['GET', 'HEAD'] };
    if (path.startsWith('/kinds/')) {
      const allowed = ['GET', 'HEAD'];
      if (!allowed.includes(req.method ?? '')) throw new Refusal({ status: 405, body: { error: 'invalid', message: `/kinds/ takes ${allowed.join(', ')}` } }, { Allow: allowed.join(', ') });
      return kinds(req, res, url, path.slice('/kinds/'.length));
    }
    if (path.startsWith('/challenges/')) {
      const allowed = ['GET', 'HEAD', 'POST'];
      if (!allowed.includes(req.method ?? '')) throw new Refusal({ status: 405, body: { error: 'invalid', message: `/challenges/ takes ${allowed.join(', ')}` } }, { Allow: allowed.join(', ') });
      return challenge(req, res, path.slice('/challenges/'.length));
    }
    const allowed = methods[path];
    if (!allowed) throw new Refusal({ status: 404, body: { error: 'invalid', message: 'no such endpoint' } });
    if (!allowed.includes(req.method ?? '')) throw new Refusal({ status: 405, body: { error: 'invalid', message: `${path} takes ${allowed.join(', ')}` } }, { Allow: allowed.join(', ') });
    switch (path) {
      case '/info':
        return send(req, res, 200, info, { 'Cache-Control': 'public, max-age=300' });
      case '/records':
        return publish(req, res);
      case '/query':
        return req.method !== 'HEAD' && wantsStream(req.headers.accept) ? subscribe(req, res, url) : query(req, res, url);
      case '/count':
        return count(req, res, url);
      default: {
        const text = `${c.name}\n\n${c.description}\n\nAn Ankh relay. Its information document is at ${c.url}/info.\n`;
        res.writeHead(200, { ...CORS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
        res.end(req.method === 'HEAD' ? undefined : text);
      }
    }
  }

  const server = createServer({ requireHostHeader: false }, (req, res) => {
    peak = Math.max(peak, ++inFlight);
    handle(req, res).finally(() => inFlight--).catch((err) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (err instanceof Refusal) return send(req, res, err.response.status, err.response.body, err.headers);
      if (err instanceof AnkhError) return send(req, res, errorFrom(err).status, errorFrom(err).body);
      console.error(err);
      send(req, res, 500, { error: 'error', message: 'the relay failed' });
    });
  });

  /** When identities were last looked at for dropping: at most hourly, since it reads every key record. */
  let swept = 0;
  /** Drop identities with nothing but key records here, unused for `idle` seconds (05 §4.2). */
  function dropIdle(force = false): string[] {
    if (c.challenges.idle <= 0 || (!force && now() - swept < HOUR)) return [];
    swept = now();
    const dropped = store.dropIdle(now() - c.challenges.idle * 1000, (a) => used.get(a));
    if (dropped.length > 0) {
      const gone = new Set(dropped);
      for (const [header, a] of auths) if (gone.has(a.author)) auths.delete(header);
      for (const a of dropped) used.delete(a);
    }
    return dropped;
  }

  let purge: NodeJS.Timeout | undefined;
  let load: NodeJS.Timeout | undefined;
  return {
    checkLoad,
    config: c,
    store,
    gate,
    dropIdle: () => dropIdle(true),
    server,
    address: () => server.address() as AddressInfo,
    listen: () =>
      new Promise((resolve) => {
        purge = setInterval(() => {
          backend.purgeExpired(timestamp(now()));
          dropIdle();
        }, c.purgeInterval * 1000);
        purge.unref();
        if (c.challenges.busy > 0) {
          load = setInterval(checkLoad, 60_000);
          load.unref();
        }
        server.listen(c.port, c.host, () => resolve());
      }),
    close: () =>
      new Promise((resolve) => {
        clearInterval(purge);
        clearInterval(load);
        for (const s of subscriptions) s.close();
        server.closeAllConnections();
        server.close(() => {
          backend.close();
          resolve();
        });
      }),
  };
}

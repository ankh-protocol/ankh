// 07: the relay's HTTP API, around a Store kept in SQLite, with the definitions it has at /files/ (07 §4.1), and people's files if it stores them (11), scheduled records at /scheduled (07 §7) and push notifications at /push (12).

import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { Transform } from 'node:stream';
import * as zlib from 'node:zlib';
import {
  checkFileCid,
  DEFINITION_TYPE,
  fileAnswer,
  AnkhError,
  byteLength,
  checkAuth,
  checkBoundBody,
  covers,
  DEFAULT_LIMIT,
  errorFrom,
  errorResponse,
  Gatekeeper,
  INFO_PATH,
  atRelay,
  isBoundTo,
  isForFilesAlone,
  isIdentity,
  operationKind,
  isObject,
  SIGNING_KEY_KIND,
  MAX_RECORD_BYTES,
  namesRoot,
  NOBODY,
  parseJson,
  parseQueryJson,
  parseQueryString,
  publishResponse,
  queryTarget,
  RELAY_OPERATIONS,
  Store,
  BIN_DAYS,
  timestamp,
  type AnkhRecord,
  type AuthResult,
  type BoundRequest,
  type ErrorBody,
  type LiveQuery,
  type RelayInfo,
  type Response,
  wantsStatus,
  wantsStream,
  withKnownWork,
} from '../../ref/src/index.ts';
import { descriptions } from '../../ref/src/described.ts';
import { createFiles, cutOff, isFilesPath, Refusal as FilesRefusal, SILENT_MS, type Files } from './files.ts';
import { relayUrl } from './addresses.ts';
import { DEFAULTS, filesOf, followsOf, type Challenges, type Config } from './config.ts';
import { Follower, followsInfo } from './follows.ts';
import { createLive, LIVE_DEFAULTS, type Live } from './live.ts';
import { Pusher } from './push.ts';
import { Scheduler } from './schedule.ts';
import { SqliteBackend } from './sqlite.ts';

/** Encodings for request and response bodies, best first (07 §1.3). */
const ENCODINGS = ['zstd', 'br', 'gzip'] as const;
type Encoding = (typeof ENCODINGS)[number];
/** Responses smaller than this go uncompressed. */
const COMPRESS_FROM = 1_024;
/** How long a found record by id may be cached, in seconds: a year, unless it expires sooner. */
const LONG = 31_536_000;
const HOUR = 3_600_000;
/** Records undone at a time, once a key is said to be stolen (01 §8.1), others being answered in between. */
const ROLLBACK_BATCH = 100;
/** How long a key's `since` stays before it may be changed again: each change is a small request, and may be much to do. */
const ROLLBACK_EVERY_MS = 60_000;
/** The longest a request may take to come, in milliseconds, unless it's for files. */
const REQUEST_MS = 300_000;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': '*',
};

const PREFLIGHT = {
  ...CORS,
  'Access-Control-Allow-Methods': '*',
  'Access-Control-Allow-Headers': '*, Authorization',
  'Access-Control-Max-Age': '86400',
};

/** As much of a request as its token is checked by. */
interface Asking {
  method?: string;
  url?: string;
  headers: { authorization?: string };
  socket: { remoteAddress?: string };
}

/** A refusal, thrown and answered as an error response (07 §1.6). */
class Refusal extends Error {
  readonly response: Response<ErrorBody>;
  readonly headers: Record<string, string>;
  constructor(response: Response<ErrorBody>, headers: Record<string, string> = {}) {
    super(response.body.error.message ?? response.body.error.code);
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
  throw new Refusal({ status: 415, body: { error: { code: 'invalid', message: `this relay takes request bodies in ${ENCODINGS.join(', ')}` } } }, { 'Accept-Encoding': ENCODINGS.join(', ') });
}

/** A stream that compresses an event stream; the relay flushes it after each stored record, at `live`, and after each message that follows (07 §1.3). */
function compressor(e: Encoding): Transform & { flush(cb?: () => void): void } {
  if (e === 'zstd') return zlib.createZstdCompress() as never;
  if (e === 'br') return zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }) as never;
  return zlib.createGzip() as never;
}

/** A subscription that is open (08 §10). */
interface Subscription {
  live: LiveQuery;
  client: string;
  /** Unless `flush` is false, it goes out at once, though it's compressed. */
  send(event: string, data: unknown, flush?: boolean): void;
  close(error?: Response<ErrorBody>): void;
  /** What it remembered for its includes when it sent `live` (08 §10). */
  rememberedAtLive: number;
}

export interface Relay {
  readonly config: Config;
  readonly store: Store;
  /** The push notifications it sends (12). */
  readonly push: Pusher;
  /** The records it holds until their time comes (07 §7). */
  readonly schedule: Scheduler;
  /** The files it keeps for people (11), if it stores any. */
  readonly files: Files | undefined;
  /** What gets the records of those whom its users follow from their homes (13 §4.1), if it does. */
  readonly follower: Follower | undefined;
  /** Drop the copies that nobody here follows any more, or that are too old, now, rather than at the next hourly sweep (13 §4.1). */
  dropCopies(): Promise<void>;
  /** Its live channels, if it has any. */
  readonly live: Live | undefined;
  /** What it challenges (10 §2). */
  readonly gate: Gatekeeper;
  /** Drop the identities idle for `challenges.idle` seconds now, rather than at the next hourly sweep (10 §3). */
  dropIdle(): string[];
  /** Check the load now, as the relay does each minute (10 §4), and give the bits it adds. */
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
    auth: { ...DEFAULTS.auth, ...config.auth },
    maxRead: { ...DEFAULTS.maxRead, ...config.maxRead },
    challenges: { ...DEFAULTS.challenges, ...config.challenges },
    push: { ...DEFAULTS.push, ...config.push },
    url: relayUrl(config.url ?? DEFAULTS.url),
  };
  /** Its base URL, which the paths of its endpoints come after (07 §1.2). */
  const base = atRelay(c.url, c.path);
  const backend = new SqliteBackend(c.database);
  /** When identities were made from each address, in the last hour (10 §3). */
  const made = new Map<string, number[]>();
  const madeFrom = (address: string) => {
    const times = (made.get(address) ?? []).filter((t) => t > now() - HOUR);
    if (times.length > 0) made.set(address, times);
    else made.delete(address);
    return times.length;
  };
  const gate = new Gatekeeper(now, {
    newIdentity: c.challenges.newIdentity,
    extra: (a) => (c.challenges.perAddress && !a.known && namesRoot(a.record) && a.address !== undefined ? madeFrom(a.address) : 0),
    url: c.challenges.url ? { base: `${base}/challenges`, lifetime: c.challenges.urlLifetime * 1000, grant: c.challenges.grant * 1000 } : undefined,
    maxSurcharge: c.challenges.maxSurcharge,
  });
  /** Requests being handled now, and the most at once since load was last checked (10 §4). */
  let inFlight = 0;
  let peak = 0;
  /** Each minute: ask a bit more if the relay was busy, a bit less if not (10 §4). */
  function checkLoad(): number {
    if (c.challenges.busy <= 0) return gate.surcharge;
    const busy = peak >= c.challenges.busy;
    peak = inFlight;
    return gate.adjust(busy);
  }
  const store = new Store(now, { backend, rules: c.publish, auth: c.auth, gate, maxRead: c.maxRead, rollback: { batch: ROLLBACK_BATCH, every: ROLLBACK_EVERY_MS } });
  const push = new Pusher({ store, backend, limits: c.limits, url: c.url, contact: c.contact, loopback: c.push.loopback });
  const schedule = new Scheduler({ store, backend, limits: c.limits, published });
  /** When each identity last authenticated or published, so the idle can be dropped (10 §3). */
  const used = new Map<string, number>();
  const use = (author: string) => {
    if (used.size > 100_000) used.clear();
    used.set(author, now());
  };
  const subscriptions = new Set<Subscription>();
  /** Those that only some authors' records are for (`LiveQuery.authors`), by author, and the rest: with many relays that each follow hundreds of people here, a record is checked against few of them. */
  const byAuthor = new Map<string, Set<Subscription>>();
  const ofAll = new Set<Subscription>();
  /** Checked auth records, by header, until they expire: a signature is checked once, not on every request. */
  const auths = new Map<string, { author: string; key: string; expires: number; kinds?: string[]; request?: BoundRequest }>();
  /** The requests whose auth records are bound to them, whose bodies are still to be checked (09 §4). */
  const bound = new WeakMap<IncomingMessage, BoundRequest>();
  const refuseAuth = (message: string) => new Refusal(errorResponse('auth-required', message), { 'WWW-Authenticate': 'Ankh' });

  const filesConfig = filesOf(c);
  /** What it says of its answers (07 §1.7). */
  const described = descriptions(c.url, c.path, { files: filesConfig !== undefined, live: c.live !== false });
  /** Is it for files alone (07 §5.1)? It then takes key records, and has nothing to be asked for. */
  const filesAlone = isForFilesAlone({ files: filesConfig && {}, publish: c.publish });
  const files = filesConfig && createFiles(filesConfig, { base, now, authorOf, send });

  const live = c.live ? createLive({ ...LIVE_DEFAULTS, ...c.live }, { now, mayOpen }) : undefined;

  const followsConfig = filesAlone ? undefined : followsOf(c);
  const follower = followsConfig && new Follower({ store, backend, config: followsConfig, url: c.url, published });

  const { identities, ...auth } = c.auth;
  const info: RelayInfo = {
    path: c.path,
    name: c.name,
    description: c.description,
    ...(c.icon ? { icon: c.icon } : {}),
    ...(c.operator ? { operator: c.operator } : {}),
    ...(c.contact ? { contact: c.contact } : {}),
    ...(c.terms ? { terms: c.terms } : {}),
    limits: c.limits,
    auth: { ...auth, ...(identities ? { restricted: true } : {}) },
    // It drops no version but with its address, so it keeps them as long as it keeps that.
    publish: c.publish.map(({ authors, ...rule }) => ({
      ...rule,
      ...(authors ? { restricted: true } : {}),
      history: 'forever',
    })),
    ...(files ? { files: { ...files.info, ...(identities ? { restricted: true } : {}) } } : {}),
    ...(followsConfig ? { follows: followsInfo(followsConfig) } : {}),
    ...(c.nostr ? { nostr: c.nostr } : {}),
    ...(live ? { live: live.info } : {}),
  };

  /** Check a request's token for an operation, as `checkAuth` does, unless it was before. Whether it's for the request's body is still to be checked. */
  function checked(req: Asking, header: string, operation: string): { ok: true; author: string; request?: BoundRequest } | Exclude<AuthResult, { ok: true }> {
    const line = { method: req.method ?? '', target: req.url ?? '' };
    const cached = auths.get(header);
    if (cached && cached.expires > now()) {
      if (cached.request && !isBoundTo(cached.request, line)) return { ok: false, code: 'auth-required', message: 'the auth record is for another request' };
      if (!covers(cached.kinds, operation)) return { ok: false, code: 'restricted', message: 'the auth record is for other operations' };
      use(cached.author);
      return { ok: true, author: cached.author, request: cached.request };
    }
    const r = checkAuth(header, store, c.url, line, operation, { address: req.socket.remoteAddress })!;
    if (!r.ok) return r;
    if (auths.size > 10_000) auths.clear();
    auths.set(header, { author: r.author, key: r.record.key!, expires: Date.parse(r.record.expires!), kinds: r.record.body.kinds as string[] | undefined, request: r.request });
    use(r.author);
    return { ok: true, author: r.author, request: r.request };
  }

  /** Who a request with a token for this operation (09 §8) is by, and what the token is bound to, whose body is still to be checked. Throws a refusal for a bad one, or none. */
  function authorOf(req: Asking, operation: string): { author: string; bound?: BoundRequest } {
    const header = req.headers.authorization;
    if (header === undefined) throw refuseAuth('this takes a token');
    const r = checked(req, header, operation);
    if (r.ok) return { author: r.author, bound: r.request };
    if (r.code === 'key-missing') throw refuse('key-missing', r.message, { key: r.key });
    if (r.code === 'challenge-required') throw refuse('challenge-required', r.message, { challenges: r.challenges });
    if (r.code === 'auth-required') throw refuseAuth(r.message);
    throw refuse(r.code, r.message);
  }

  /** Whether whoever has this token may open a live channel (15 §3): if not, the body of the error that says why. */
  function mayOpen(token: string | undefined, address?: string): ErrorBody | undefined {
    try {
      const { bound } = authorOf({ method: 'GET', url: `${c.path}/live`, headers: { authorization: token }, socket: { remoteAddress: address } }, RELAY_OPERATIONS.live);
      if (bound?.cid !== undefined) throw refuseAuth('the auth record is for another body');
      return undefined;
    } catch (e) {
      if (e instanceof Refusal) return e.response.body;
      throw e;
    }
  }

  /** Who a request for this operation (09 §8.1) is made by (09 §7): an identity, or undefined if anonymous. Throws a refusal for a bad auth record. */
  function viewerOf(req: IncomingMessage, operation: string): string | undefined {
    if (req.headers.authorization === undefined) {
      // Key records are published without it, or no one could authenticate (07 §3.1).
      if (operation !== RELAY_OPERATIONS.publish && c.auth.read) throw refuseAuth('this relay needs requests authenticated');
      return undefined;
    }
    const { author, bound: request } = authorOf(req, operation);
    // A request is held to the body its auth record is bound to once that's read, or now if it has none to read.
    if (request) {
      const hasBody = req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length'] ?? 0) > 0;
      if (req.method === 'POST') bound.set(req, request);
      else if (hasBody || request.cid !== undefined) throw refuseAuth('the auth record is for another body');
    }
    return author;
  }

  async function readBody(req: IncomingMessage, max: number): Promise<unknown> {
    return parseJson(await readBytes(req, max));
  }

  /** A request's body, decompressed, of at most `max` bytes (07 §1.3). */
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

  /** The query a request carries (08 §1): in `q` for GET and HEAD, in the body for POST; and the cursor in `after`. */
  async function readQuery(req: IncomingMessage, url: URL): Promise<{ query: unknown; after?: string }> {
    const search = url.search.slice(1);
    if (req.method === 'GET' || req.method === 'HEAD') return parseQueryString(search);
    const after = /^after=([A-Za-z0-9._~-]+)$/.exec(search)?.[1];
    if (search !== '' && after === undefined) throw refuse('invalid', `a query sent with ${req.method} takes only after in its URL`);
    const query = parseQueryJson(await readBytes(req, c.limits.maxQueryBytes));
    return after === undefined ? { query } : { query, after };
  }

  /** Answer with JSON, linked to its schema (07 §1.7): the one named, or an error's. */
  function send(req: IncomingMessage, res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}, schema?: string): void {
    let bytes: Buffer = Buffer.from(JSON.stringify(body));
    const of = status >= 400 ? 'error' : schema;
    const out: Record<string, string> = { ...CORS, 'Content-Type': 'application/json', Vary: 'Accept-Encoding', ...(of ? described.link(of) : {}), ...headers };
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
   * How long an answer may be cached, and by whom (07 §1.5). An answer to an
   * authenticated request may depend on who asked (07 §1.5), so it is never
   * for shared caches.
   */
  function cacheControl(viewer: string | undefined, maxAge: number, swr = 30): string {
    if (viewer !== undefined) return 'private, no-cache';
    return `public, max-age=${maxAge}${swr > 0 ? `, stale-while-revalidate=${swr}` : ''}`;
  }

  /** Tell the subscriptions about a record that arrived, if they match it (08 §10), of what came back with it, and of what it deleted or replaced, resolving their subqueries again first if what they found may have changed; and push it (12 §3.1), if it's news. */
  function broadcast(e?: AnkhRecord, news = true): void {
    if (e && news) push.arrive(e);
    // What comes back isn't news, so it isn't pushed.
    const came = [...(e ? [e] : []), ...store.cameBack()];
    const touched = new Set([...came.map((x) => x.author), ...store.departedAuthors()]);
    for (const sub of new Set([...ofAll, ...[...touched].flatMap((a) => [...(byAuthor.get(a) ?? [])])])) {
      try {
        if (sub.live.stale) sub.live.refresh();
        for (const m of [...came.flatMap((x) => sub.live.arrive(x)), ...sub.live.gone()]) sub.send(m.event, m.data);
        // Too much to remember: the client reopens it, and it starts over.
        if (sub.live.remembered - sub.rememberedAtLive > c.limits.maxSubqueryValues) sub.close();
      } catch (err) {
        sub.close(errorFrom(err));
      }
    }
  }

  /** What follows from taking a record, however it came: what it cancels of what is scheduled (07 §7.3), whom it has the relay follow (13 §4.1), and who hears of it. */
  function published(sent: AnkhRecord, news = true): void {
    // Without what the store left out of it.
    const e = withKnownWork(sent);
    // Another version of a key may revoke it, so its tokens are checked anew.
    if (e.kind === SIGNING_KEY_KIND) for (const [header, a] of auths) if (a.key === e.slot && a.author === e.author) auths.delete(header);
    const erased = store.deletedBy(e).identities;
    schedule.took(e);
    broadcast(e, news);
    follower?.took(e);
    for (const who of erased) files?.store.empty(who);
    rollBack();
  }

  let rolling: NodeJS.Immediate | undefined;
  /** Go on undoing what a stolen key did (01 §8.1), a batch at a time, answering others in between. */
  function rollBack(): void {
    if (rolling !== undefined || store.settled) return;
    rolling = setImmediate(() => {
      rolling = undefined;
      try {
        store.rollBack();
        broadcast();
      } catch (err) {
        // The purge tries again.
        console.error(err);
        return;
      }
      rollBack();
    });
  }

  /** The largest record any of its rules takes, or that it takes whatever they say (10 §1.1). */
  const maxRecordBytes = Math.max(MAX_RECORD_BYTES, ...c.publish.map((r) => r.maxBytes ?? 0));

  /** The body of a request to publish or schedule a record, within the relay's limits. */
  async function readPublish(req: IncomingMessage): Promise<{ body: unknown; input: unknown }> {
    const body = await readBody(req, (maxRecordBytes + c.limits.maxDefinitionBytes) * 2 + 4_096);
    // What else is wrong with the request is the store's to say.
    const { record: input, definition } = isObject(body) ? body : {};
    if (isObject(definition) && byteLength(definition) > c.limits.maxDefinitionBytes) {
      throw refuse('too-large', `a request's definition is at most ${c.limits.maxDefinitionBytes} bytes in canonical form`);
    }
    return { body, input };
  }

  async function publish(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const viewer = viewerOf(req, RELAY_OPERATIONS.publish);
    const { body, input } = await readPublish(req);
    // Nobody could ask it for any other, also those that relays take whatever their rules say (10 §1.1).
    if (filesAlone && isObject(input) && typeof input.kind === 'string' && input.kind !== SIGNING_KEY_KIND) throw refuse('refused', 'this relay is for files alone, and takes only key records');
    const address = req.socket.remoteAddress;
    const author = isObject(input) && typeof input.author === 'string' ? input.author : undefined;
    // A record signed by the root of an identity the relay doesn't know, as its key record is, makes one (10 §3).
    const making = isObject(input) && isIdentity(author) && namesRoot(input as unknown as AnkhRecord) && !store.knows(author);
    const result = store.receive(body, viewer, { address });
    // Nobody isn't one author, whose use keeps its key records (07 §2, 10 §3).
    if (result.ok && author !== undefined && author !== NOBODY) use(author);
    if (result.ok && !('duplicate' in result && result.duplicate) && making && address !== undefined) {
      madeFrom(address);
      made.set(address, [...(made.get(address) ?? []), now()]);
    }
    const id = isObject(input) && typeof input.id === 'string' ? input.id : '';
    const r = publishResponse(id, result);
    const headers: Record<string, string> = {};
    if (r.status === 201) headers.Location = base + queryTarget('/query', { versions: 'all', where: { id } });
    if (r.status === 401) headers['WWW-Authenticate'] = 'Ankh';
    if (!result.ok && result.code === 'rate-limited') headers['Retry-After'] = String(result.retryAfter);
    send(req, res, r.status, r.body, headers, 'published');
    if (r.status === 201 || r.status === 202) published(input as AnkhRecord);
  }

  async function query(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const viewer = viewerOf(req, RELAY_OPERATIONS.query);
    const { query, after } = await readQuery(req, url);
    const page = store.page(query, { limits: c.limits, viewer, after, limit: DEFAULT_LIMIT, maxLimit: c.limits.maxLimit });
    const where = isObject(query) ? (query.where as Record<string, unknown>) : {};
    let maxAge = 2;
    // A record by id changes only when it expires or is deleted (07 §1.5).
    if (isObject(where) && Object.keys(where).length === 1 && typeof where.id === 'string' && (query as { versions?: string }).versions === 'all' && !('include' in (query as object)) && page.records.length === 1) {
      const expires = (page.records[0] as { expires?: string }).expires;
      maxAge = expires === undefined ? LONG : Math.max(0, Math.min(LONG, Math.floor((Date.parse(expires) - now()) / 1000)));
    }
    // The same URL answers with a stream for Accept: text/event-stream, so caches keep the two apart (07 §1.5).
    send(req, res, 200, page, { 'Cache-Control': cacheControl(viewer, maxAge, maxAge === 2 ? 30 : 0), Vary: 'Accept, Accept-Encoding' }, 'page');
  }

  async function count(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const viewer = viewerOf(req, RELAY_OPERATIONS.count);
    const { query, after } = await readQuery(req, url);
    if (after !== undefined) throw refuse('invalid', 'a count has no pages');
    send(req, res, 200, await countOf(query, viewer), { 'Cache-Control': cacheControl(viewer, 60, 60) }, 'count');
  }

  /** What `/count` answers (08 §11): how many match, also in ranges of time if the query has `split`, or for each value if it has `by`. */
  async function countOf(query: unknown, viewer: string | undefined): Promise<object> {
    if (!isObject(query) || !('split' in query || 'by' in query)) return { count: store.count(query, c.limits, viewer) };
    const steps: Generator<void, object> = 'by' in query ? store.counting(query, c.limits, viewer) : store.splitting(query, c.limits, viewer);
    for (;;) {
      const { done, value } = steps.next();
      if (done) return value;
      // Others are answered between two reads of much.
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  /** A query asked for as a stream (08 §10): its stored records, `live`, then new ones as they arrive. */
  async function subscribe(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const viewer = viewerOf(req, RELAY_OPERATIONS.query);
    const { query, after } = await readQuery(req, url);
    if (after !== undefined) throw refuse('invalid', 'a stream doesn\'t page: page the JSON answer');
    const client = viewer ?? req.socket.remoteAddress ?? '?';
    let open = 0;
    for (const s of subscriptions) if (s.client === client) open++;
    if (open >= c.limits.maxSubscriptions) throw new Refusal(errorResponse('rate-limited', `at most ${c.limits.maxSubscriptions} subscriptions at once`), { 'Retry-After': '30' });
    const live = store.live(query, c.limits, viewer);
    const stored = live.stored(Math.min(live.query.limit ?? DEFAULT_LIMIT, c.limits.maxLimit));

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
    const write = (text: string, flush = true) => {
      if (closed) return;
      out.write(text);
      if (z && flush) z.flush();
      clearTimeout(idle);
      idle = setTimeout(() => write(': nothing new for a while\n\n'), c.heartbeat * 1000);
    };
    const sub: Subscription = {
      live,
      client,
      rememberedAtLive: 0,
      send: (event, data, flush) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`, flush),
      close: (error) => {
        if (closed) return;
        if (error) sub.send('closed', error.body);
        closed = true;
        finish();
        out.end();
      },
    };
    /** Whom `byAuthor` has it under. */
    const authors: string[] = [];
    let expiry: NodeJS.Timeout | undefined;
    const finish = () => {
      closed = true;
      subscriptions.delete(sub);
      ofAll.delete(sub);
      for (const a of authors) {
        const theirs = byAuthor.get(a);
        theirs?.delete(sub);
        if (theirs?.size === 0) byAuthor.delete(a);
      }
      clearTimeout(idle);
      clearTimeout(expiry);
    };
    req.on('close', finish);
    res.on('close', finish);
    // Each stored record can be shown once it's there with what's included for it, which goes before it (07 §1.3).
    for (const s of stored) sub.send(s.event, s.data, s.event === 'record');
    sub.send('live', {});
    sub.rememberedAtLive = live.remembered;
    subscriptions.add(sub);
    if (live.authors === undefined) ofAll.add(sub);
    else authors.push(...live.authors);
    for (const a of authors) byAuthor.set(a, (byAuthor.get(a) ?? new Set()).add(sub));
    // An authenticated subscription ends when its auth record expires (09 §7).
    const auth = viewer !== undefined ? auths.get(req.headers.authorization!) : undefined;
    if (auth) expiry = setTimeout(() => sub.close(errorResponse('auth-required', 'the auth record has expired')), Math.max(0, auth.expires - now()));
  }

  /** `/scheduled` (07 §7), and `/scheduled/<id>` with an `id`: what whoever the request authenticates has scheduled. */
  async function scheduled(req: IncomingMessage, res: ServerResponse, url: URL, id?: string): Promise<void> {
    const viewer = viewerOf(req, RELAY_OPERATIONS.schedule);
    if (viewer === undefined) throw refuseAuth('scheduled records are for whoever the request authenticates');
    const { key } = auths.get(req.headers.authorization!)!;
    if (url.search !== '') throw refuse('invalid', '/scheduled takes nothing in its URL but an id');
    const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
    if (id === undefined && req.method === 'POST') {
      const { body, input } = await readPublish(req);
      const r = publishResponse(isObject(input) ? String(input.id) : '', schedule.schedule(body, viewer, key, req.socket.remoteAddress));
      if (r.status === 201) headers.Location = `${base}/scheduled/${(input as AnkhRecord).id}`;
      return send(req, res, r.status, r.body, headers, 'published');
    }
    if (id === undefined) return send(req, res, 200, { scheduled: schedule.list(viewer, key) }, headers, 'scheduled');
    if (req.method === 'DELETE') {
      if (!schedule.cancel(id, viewer, key)) throw refuse('not-found', 'no such scheduled record');
      res.writeHead(204, { ...CORS, ...headers });
      res.end();
      return;
    }
    const request = schedule.get(id, viewer, key);
    if (!request) throw refuse('not-found', 'no such scheduled record');
    send(req, res, 200, request, headers, 'publish');
  }

  /** `/push` (12 §1), and `/push/<id>` with an `id`: the registrations of whoever the request authenticates. */
  async function registrations(req: IncomingMessage, res: ServerResponse, url: URL, id?: string): Promise<void> {
    const viewer = viewerOf(req, RELAY_OPERATIONS.push);
    if (viewer === undefined) throw refuseAuth('registrations are for whoever the request authenticates');
    const { key } = auths.get(req.headers.authorization!)!;
    if (url.search !== '') throw refuse('invalid', '/push takes nothing in its URL but an id');
    const headers = { 'Cache-Control': 'no-store' };
    if (id !== undefined) {
      if (!push.remove(id, viewer, key)) throw refuse('not-found', 'no such registration');
      res.writeHead(204, { ...CORS, ...headers });
      res.end();
      return;
    }
    if (req.method !== 'POST') return send(req, res, 200, { registrations: push.list(viewer, key) }, headers, 'registrations');
    send(req, res, 200, push.register(await readBody(req, c.limits.maxPushBytes * 2), viewer, key), headers, 'registered');
  }

  /** `/files/<kind>` (07 §4.1): the definition of every kind the relay has, the file that the kind is the CID of; or a file it keeps (11 §2), if it stores any. */
  async function readFile(req: IncomingMessage, res: ServerResponse, url: URL, cid: string): Promise<void> {
    checkFileCid(cid);
    if (url.search !== '') throw refuse('invalid', 'a file\'s URL has no query string');
    const block = store.kindBytes(cid);
    if (!block && files) return files.handle(req, res, `/files/${cid}`);
    if (!block) throw new Refusal(errorResponse('not-found', 'this relay has no definition with this CID'), { 'Cache-Control': 'no-cache' });
    const { headers: asked } = req;
    const { status, headers, start, end } = fileAnswer(cid, { size: block.length, type: DEFINITION_TYPE }, { ...(req.method === 'GET' ? { range: asked.range, ifRange: asked['if-range']?.toString() } : {}), ifNoneMatch: asked['if-none-match'] });
    if (status === 416) throw new Refusal({ status, body: { error: { code: 'invalid', message: 'the file has no such range' } } }, headers);
    let bytes: Buffer = Buffer.from(block.subarray(start, end));
    const encoding = status === 200 && bytes.length >= COMPRESS_FROM ? acceptedEncoding(asked['accept-encoding']) : undefined;
    if (encoding) {
      bytes = compress(bytes, encoding);
      // Weak, as these bytes aren't the file's: a range of it can't go on from them (11 §2).
      Object.assign(headers, { ETag: `W/${headers.ETag}`, 'Content-Encoding': encoding, 'Content-Length': String(bytes.length) });
    }
    // A range of it isn't JSON.
    res.writeHead(status, { ...CORS, ...(status === 206 ? {} : described.link('definition')), ...headers, Vary: 'Accept-Encoding' });
    res.end(req.method === 'HEAD' || status === 304 ? undefined : bytes);
  }

  /**
   * A `url` challenge (10 §2): its page, which asks only that a button be
   * pressed, standing in for a captcha or a payment; pressing it finishes the
   * challenge; and as JSON, its status, which clients poll.
   */
  function challenge(req: IncomingMessage, res: ServerResponse, token: string): void {
    if (!c.challenges.url || !/^[a-z2-7]{1,64}$/.test(token)) throw new Refusal(errorResponse('not-found', 'no such challenge'));
    if (req.method === 'POST') gate.complete(token);
    const answer = gate.status(token);
    const { status } = answer;
    if (req.method !== 'POST' && wantsStatus(req.headers.accept)) {
      return send(req, res, 200, answer, { 'Cache-Control': 'no-store', Vary: 'Accept, Accept-Encoding', ...(status === 'pending' ? { 'Retry-After': '2' } : {}) }, 'challenge-status');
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
    if (req.method === 'OPTIONS') {
      res.writeHead(204, PREFLIGHT);
      res.end();
      return;
    }
    if (url.pathname === INFO_PATH) {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new Refusal({ status: 405, body: { error: { code: 'invalid', message: `${INFO_PATH} takes GET, HEAD` } } }, { Allow: 'GET, HEAD' });
      return send(req, res, 200, info, { 'Cache-Control': 'public, max-age=300' }, 'info');
    }
    const path = pathOf(req);
    if (path === undefined) throw new Refusal({ status: 404, body: { error: { code: 'invalid', message: 'no such endpoint' } } });
    const methods: Record<string, string[]> = { '/records': ['POST'], '/query': ['GET', 'HEAD', 'POST'], '/count': ['GET', 'HEAD', 'POST'], '/scheduled': ['GET', 'HEAD', 'POST'], '/push': ['GET', 'HEAD', 'POST'], '/': ['GET', 'HEAD'] };
    // What's read may be a definition. All else is for a relay that stores files.
    const reads = path.startsWith('/files/') && (req.method === 'GET' || req.method === 'HEAD');
    if (files && isFilesPath(path) && !reads) return files.handle(req, res, (req.url ?? '').slice(c.path.length));
    if (!files && isFilesPath(path) && !reads) throw refuse('unsupported', 'this relay stores no files');
    if (reads) return readFile(req, res, url, path.slice('/files/'.length));
    if (filesAlone && /^\/(query|count|scheduled|push)(\/|$)/.test(path)) throw refuse('unsupported', 'this relay is for files alone');
    if (path.startsWith('/scheduled/')) {
      const allowed = ['GET', 'HEAD', 'DELETE'];
      if (!allowed.includes(req.method ?? '')) throw new Refusal({ status: 405, body: { error: { code: 'invalid', message: `/scheduled/ takes ${allowed.join(', ')}` } } }, { Allow: allowed.join(', ') });
      return scheduled(req, res, url, path.slice('/scheduled/'.length));
    }
    if (path.startsWith('/push/')) {
      if (req.method !== 'DELETE') throw new Refusal({ status: 405, body: { error: { code: 'invalid', message: '/push/ takes DELETE' } } }, { Allow: 'DELETE' });
      return registrations(req, res, url, path.slice('/push/'.length));
    }
    if (path === '/live') {
      if (!live) throw refuse('unsupported', 'this relay has no live channels');
      if (req.method !== 'GET') throw new Refusal({ status: 405, body: { error: { code: 'invalid', message: '/live takes GET' } } }, { Allow: 'GET' });
      throw new Refusal({ status: 426, body: { error: { code: 'invalid', message: '/live takes a WebSocket' } } }, { Upgrade: 'websocket', Connection: 'Upgrade' });
    }
    if (path.startsWith('/challenges/')) {
      const allowed = ['GET', 'HEAD', 'POST'];
      if (!allowed.includes(req.method ?? '')) throw new Refusal({ status: 405, body: { error: { code: 'invalid', message: `/challenges/ takes ${allowed.join(', ')}` } } }, { Allow: allowed.join(', ') });
      return challenge(req, res, path.slice('/challenges/'.length));
    }
    const description = described.at(path);
    const allowed = description ? ['GET', 'HEAD'] : methods[path];
    if (!allowed) throw new Refusal({ status: 404, body: { error: { code: 'invalid', message: 'no such endpoint' } } });
    if (!allowed.includes(req.method ?? '')) throw new Refusal({ status: 405, body: { error: { code: 'invalid', message: `${path} takes ${allowed.join(', ')}` } } }, { Allow: allowed.join(', ') });
    if (description) return send(req, res, 200, description.body, { 'Content-Type': description.type, 'Cache-Control': 'public, max-age=300' });
    switch (path) {
      case '/records':
        return publish(req, res);
      case '/query':
        return req.method !== 'HEAD' && wantsStream(req.headers.accept) ? subscribe(req, res, url) : query(req, res, url);
      case '/scheduled':
        return scheduled(req, res, url);
      case '/push':
        return registrations(req, res, url);
      case '/count':
        return count(req, res, url);
      default: {
        const text = `${c.name}\n\n${c.description}\n\nAn Ankh relay. Its information document is at ${atRelay(c.url, INFO_PATH)}.\n`;
        res.writeHead(200, { ...CORS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300', ...(c.nostr && c.path === '' ? { Vary: 'Accept' } : {}) });
        res.end(req.method === 'HEAD' ? undefined : text);
      }
    }
  }

  /** The path that a request is for, after the base URL's, or undefined if it isn't under that. */
  function pathOf(req: IncomingMessage): string | undefined {
    const { pathname } = new URL(req.url ?? '/', 'http://relay');
    if (pathname === c.path) return '/';
    return pathname.startsWith(`${c.path}/`) ? pathname.slice(c.path.length) : undefined;
  }

  // An upload may take hours, so Node's limit on a whole request is off, and all others have one of their own.
  const server = createServer({ requireHostHeader: false, requestTimeout: 0, headersTimeout: 60_000 }, (req, res) => {
    const transfer = isFilesPath(pathOf(req) ?? '');
    // A connection may have been used for the other before.
    req.socket.setTimeout(transfer ? SILENT_MS : 0);
    if (!transfer) {
      const late = setTimeout(() => req.complete || req.destroy(), REQUEST_MS);
      late.unref();
      res.once('close', () => clearTimeout(late));
    }
    // Files mostly wait for the network, so however many there are, they don't make the relay busy (10 §4).
    if (!transfer) peak = Math.max(peak, ++inFlight);
    handle(req, res).finally(() => transfer || inFlight--).catch((err) => {
      if (res.headersSent || res.destroyed) {
        res.destroy();
        return;
      }
      const cut = transfer ? cutOff(req) : {};
      // What only whoever asks may see is never kept, refusals too (07 §7, 12 §1); and queries answer by `Accept` (07 §1.5).
      const path = pathOf(req) ?? '';
      const always: Record<string, string> = transfer ? { ...cut, ...(req.method === 'GET' || req.method === 'HEAD' ? {} : { 'Cache-Control': 'no-store' }) } : /^\/(scheduled|push)(\/|$)/.test(path) ? { 'Cache-Control': 'no-store' } : path === '/query' ? { Vary: 'Accept, Accept-Encoding' } : {};
      if (err instanceof FilesRefusal) return send(req, res, err.status, err.body, { 'Cache-Control': 'no-store', ...always, ...err.headers });
      if (err instanceof Refusal) return send(req, res, err.response.status, err.response.body, { ...always, ...err.headers });
      if (err instanceof AnkhError) {
        const r = errorFrom(err);
        return send(req, res, r.status, r.body, { ...always, ...(r.status === 401 ? { 'WWW-Authenticate': 'Ankh' } : {}) });
      }
      // What checks JSON calls itself for each level of it, so this is JSON nested deeper than the stack goes.
      if (err instanceof RangeError && /call stack/.test(err.message)) return send(req, res, 400, { error: { code: 'invalid', message: 'nested too deeply' } });
      console.error(err);
      send(req, res, 500, { error: { code: 'failed', message: 'the relay failed' } }, always);
    });
  });

  if (live) {
    server.on('upgrade', (req, socket, head) => {
      if (pathOf(req) === '/live') live.upgrade(req, socket as Socket, head);
      else socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    });
  }

  /** When identities were last looked at for dropping: at most hourly, since it reads every key record. */
  let swept = 0;
  let aged = 0;
  /** Drop the records kept as long as their rules say (10 §1.1): at most hourly, since it reads every one older than the shortest `keep`. */
  function dropOld(): void {
    if (now() - aged < HOUR) return;
    aged = now();
    store.dropOld();
  }

  /** Drop identities with nothing but key records here, nothing scheduled, no registrations for pushes and no files, unused for `idle` seconds (10 §3). */
  function dropIdle(force = false): string[] {
    if (c.challenges.idle <= 0 || (!force && now() - swept < HOUR)) return [];
    swept = now();
    const dropped = store.dropIdle(now() - c.challenges.idle * 1000, (a) => (push.has(a) || schedule.has(a) || files?.store.has(a) || follower?.follows(a) ? now() : used.get(a)));
    if (dropped.length > 0) {
      const gone = new Set(dropped);
      for (const [header, a] of auths) if (gone.has(a.author)) auths.delete(header);
      for (const a of dropped) used.delete(a);
    }
    return dropped;
  }

  let dropping = 0;
  /** Drop what copies needn't be kept (13 §4.1), a batch at a time, answering others in between. Those of a relay that follows nobody any more all go. */
  async function dropCopies(): Promise<void> {
    dropping = now();
    for (let after: string | undefined = ''; after !== undefined && server.listening; ) {
      after = store.dropCopies((a) => follower?.follows(a) ?? false, followsConfig?.keep ?? 'forever', after);
      await new Promise((done) => setImmediate(done));
    }
  }

  let purge: NodeJS.Timeout | undefined;
  let load: NodeJS.Timeout | undefined;
  return {
    checkLoad,
    config: c,
    store,
    push,
    schedule,
    files,
    follower,
    dropCopies,
    live,
    gate,
    dropIdle: () => dropIdle(true),
    server,
    address: () => server.address() as AddressInfo,
    listen: () =>
      new Promise((resolve) => {
        purge = setInterval(() => {
          store.gone(backend.purgeExpired(timestamp(now())));
          dropOld();
          dropIdle();
          store.emptyBin();
          files?.store.emptyBin(now() - BIN_DAYS * 24 * HOUR);
          rollBack();
          push.tick();
          follower?.tick();
          if (now() - dropping >= HOUR) dropCopies().catch((err) => console.error(err));
          schedule.run();
        }, c.purgeInterval * 1000);
        purge.unref();
        if (c.challenges.busy > 0) {
          load = setInterval(checkLoad, 60_000);
          load.unref();
        }
        schedule.start();
        rollBack();
        dropping = now();
        server.listen(c.port, c.host, () => {
          follower?.start();
          resolve();
        });
      }),
    close: async () => {
      await files?.stop();
      await follower?.stop();
      live?.close();
      await new Promise<void>((resolve) => {
        clearInterval(purge);
        clearInterval(load);
        clearImmediate(rolling);
        push.close();
        schedule.close();
        for (const s of subscriptions) s.close();
        server.closeAllConnections();
        server.close(() => {
          backend.close();
          files?.store.close();
          resolve();
        });
      });
    },
  };
}

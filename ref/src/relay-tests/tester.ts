// What the tests of a relay have in common: how they ask it, the people they
// publish as, and a store of this implementation's that is given all the relay
// takes, to say what it should answer.

import { signer, type RootSigner, type Signer } from '../algs.ts';
import { authHeader, createAuth } from '../auth.ts';
import type { Challenge } from '../challenge.ts';
import { b32, canonical, isObject, utf8 } from '../codec.ts';
import { ERROR_STATUS, queryTarget } from '../http.ts';
import { atRelay } from '../address.ts';
import { INFO_PATH, isForFilesAlone, ruleFor, type FullInfo } from '../info.ts';
import { kindOf, kinds, type Definition } from '../kinds.ts';
import { publishRequest } from '../publish.ts';
import { timestamp } from '../codec.ts';
import { createKeyRecord, createRecord, limitedSigner, type AnkhRecord, type Body, type Revocation } from '../record.ts';
import type { Filter } from '../query.ts';
import { Store } from '../store.ts';
import { leastWork, withWork, type Bits } from '../work.ts';
import { DEFINITIONS, K } from './kinds.ts';

/** The relay isn't as the specification says. */
export class Fail extends Error {}
/** It can't be told whether it is. */
export class Skip extends Error {}

/** The most work a test does for one record: some seconds. */
const MAX_WORK: Bits = { hashwx: 20 };
const TIMEOUT_MS = 30_000;
/** How many requests are open at once. */
const AT_ONCE = 6;
export const DAY = 86_400_000;

/** Someone the tests publish as, made for them. */
export interface Person {
  name: string;
  identity: string;
  root: RootSigner;
  key: Signer;
  record: AnkhRecord;
}

/** What a relay answered. */
export interface Answer {
  /** The request, to say what was asked. */
  line: string;
  status: number;
  headers: Headers;
  bytes: Uint8Array;
  /** Its body, if that's JSON. */
  json: Record<string, unknown> | undefined;
  /** The error's code (07 §1.6), if it's one. */
  code: string | undefined;
  /** Why this answer says nothing of what was tested, if it's one that a relay may always give. */
  excuse?: string;
}

export interface CallOptions {
  as?: Person;
  /** The Authorization header, instead of one for `as`. */
  auth?: string;
  json?: unknown;
  body?: Uint8Array | string;
  headers?: Record<string, string>;
}

export interface StreamEvent {
  event: string;
  data: Record<string, unknown>;
}

export interface TesterOptions {
  now?: () => number;
  /** Lets time pass, for the relay too. */
  sleep?: (ms: number) => Promise<void>;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** The keys of whom it publishes as, by name, instead of new ones. For the tests of the tests. */
  keys?: { root: (name: string) => RootSigner; key: (name: string) => Signer };
}

const show = (x: unknown, most = 200) => {
  const s = typeof x === 'string' ? x : (JSON.stringify(x) ?? 'nothing');
  return s.length > most ? `${s.slice(0, most)}…` : s;
};
/** What was answered, in words. */
export const said = (a: Answer) => `${a.status}${a.code ? ` ${a.code}` : ''}${isObject(a.json?.error) && typeof a.json.error.message === 'string' ? ` (“${show(a.json.error.message, 160)}”)` : ''}`;

export function wrong(a: Answer, expected: string): never {
  if (a.excuse) throw new Skip(a.excuse);
  throw new Fail(`${a.line} was answered ${said(a)}, not ${expected}.`);
}

/** Fails unless the answer has this status. */
export function status(a: Answer, ...expected: number[]): Answer {
  if (!expected.includes(a.status)) wrong(a, expected.join(' or '));
  return a;
}

/** Fails unless the answer is an error with one of these codes, and its status. */
export function refused(a: Answer, ...codes: (keyof typeof ERROR_STATUS)[]): Answer {
  if (!codes.some((c) => a.code === c && a.status === ERROR_STATUS[c])) wrong(a, codes.map((c) => `${ERROR_STATUS[c]} ${c}`).join(' or '));
  return a;
}

export function must(ok: unknown, otherwise: string): asserts ok {
  if (!ok) throw new Fail(otherwise);
}

/** Fails unless a header's value passes. */
export function header(a: Pick<Answer, 'line' | 'headers'>, name: string, passes: string | RegExp): void {
  const value = a.headers.get(name);
  const ok = value !== null && (typeof passes === 'string' ? value === passes : passes.test(value));
  if (value === null) throw new Fail(`${a.line} has no ${name} header.`);
  must(ok, `${a.line}: the ${name} header is “${show(value)}”${typeof passes === 'string' ? `, not “${passes}”` : ', which isn’t as it should be'}.`);
}

const sameJson = (a: unknown, b: unknown) => a === b || canonicalOf(a) === canonicalOf(b);
const canonicalOf = (x: unknown) => {
  try {
    return canonical(x);
  } catch {
    return JSON.stringify(x);
  }
};

export function equal(got: unknown, expected: unknown, what: string): void {
  must(sameJson(got, expected), `${what} is ${show(got ?? 'missing')}, not ${show(expected)}.`);
}

/** A stream that is open (08 §10). */
export class Stream {
  readonly events: StreamEvent[] = [];
  /** Lines that aren't an event's: comments, and what shouldn't be there. */
  readonly comments: string[] = [];
  readonly lines = new Set<string>();
  readonly line: string;
  readonly headers: Headers;
  ended = false;
  private broken: string | undefined;
  private readonly close_: () => void;

  constructor(line: string, res: Response, close: () => void) {
    this.line = line;
    this.headers = res.headers;
    this.close_ = close;
    void this.read(res.body!.getReader());
  }

  private async read(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
    const decoder = new TextDecoder();
    let text = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        text = (text + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
        for (let end = text.indexOf('\n\n'); end >= 0; end = text.indexOf('\n\n')) {
          this.take(text.slice(0, end).split('\n'));
          text = text.slice(end + 2);
        }
      }
    } catch (e) {
      this.broken ??= (e as Error).message;
    }
    this.ended = true;
  }

  private take(lines: string[]): void {
    let event = 'message';
    const data: string[] = [];
    for (const l of lines) {
      if (l.startsWith(':')) this.comments.push(l);
      const [, name = '', value = ''] = /^([^:]*):? ?(.*)$/s.exec(l) ?? [];
      if (name) this.lines.add(name);
      if (name === 'event') event = value;
      if (name === 'data') data.push(value);
    }
    if (data.length === 0) return;
    try {
      this.events.push({ event, data: JSON.parse(data.join('\n')) });
    } catch {
      this.broken = `an event's data isn't JSON: ${show(data.join('\n'))}`;
      this.close();
    }
  }

  /** The ids of the records sent, of one type of event. */
  ids(event = 'record'): string[] {
    return this.events.filter((e) => e.event === event).map((e) => String(e.data.id));
  }

  /** Wait until this holds, or fail. */
  async until(holds: (s: this) => boolean, what: string, ms = 10_000): Promise<void> {
    for (const from = Date.now(); !holds(this); await pause(20)) {
      if (this.ended) throw new Fail(`${this.line}: the stream ended${this.broken ? ` (${this.broken})` : ''} before ${what}.`);
      if (Date.now() - from > ms) throw new Fail(`${this.line}: waited ${Math.round(ms / 1000)} s for ${what}.`);
    }
  }

  live = () => this.until((s) => s.events.some((e) => e.event === 'live'), 'live was sent');

  close(): void {
    this.close_();
  }
}

export const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Random letters and digits, 26 of them. */
export const random = () => b32.encode(crypto.getRandomValues(new Uint8Array(16)));

export class Tester {
  readonly url: string;
  /** What it says of itself, with what that leaves out (10 §1). Set by the first test. */
  info: FullInfo | undefined;
  /** Its base URL, which the paths of its endpoints come after (07 §1.2). */
  get base(): string {
    return atRelay(this.url, this.info?.path ?? '');
  }
  /** Every answer so far, but for what was in it. */
  readonly seen: Pick<Answer, 'line' | 'status' | 'headers' | 'json' | 'code'>[] = [];
  /** Queries whose answer would be right though the relay had ignored part of them: a mistake in the tests. */
  readonly idle: string[] = [];
  /** What a relay that follows the specification answers, having been sent the same. */
  readonly model: Store;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  /** When the records made first are dated, an hour ago. */
  readonly start: number;
  readonly kinds = kinds(...DEFINITIONS);
  /** The difference between the relay's clock and this one, if that's known and more than it takes to ask. */
  private skew = 0;
  private signal: AbortSignal | undefined;
  private readonly fetch: typeof fetch;
  private readonly fakeClock: boolean;
  private readonly made = new Map<string, Promise<unknown>>();
  private readonly broken = new Map<string, string>();
  private readonly tokens = new Map<string, { header: string; until: number }>();
  private readonly labels = new Map<string, string>();
  private readonly streams = new Set<Stream>();
  private authWork: Bits | undefined;
  /** Whether it has asked for a token for what anyone may read. */
  private readsNeedAuth = false;
  private ticks = 0;
  private open = 0;
  private readonly waiting: (() => void)[] = [];
  readonly keys: NonNullable<TesterOptions['keys']>;

  constructor(url: string, o: TesterOptions = {}) {
    this.url = url;
    this.fetch = o.fetch ?? ((...a) => globalThis.fetch(...a));
    this.signal = o.signal;
    this.keys = o.keys ?? { root: () => signer('slh128s'), key: () => signer('falcon512') };
    this.fakeClock = o.now !== undefined;
    const now = o.now ?? Date.now;
    this.now = () => now() + this.skew;
    this.sleep = o.sleep ?? ((ms) => this.wait(ms));
    this.start = now() - 3_600_000;
    this.model = new Store(this.now);
  }

  /** Wait, unless the tests are stopped. */
  private async wait(ms: number): Promise<void> {
    for (const until = Date.now() + ms; Date.now() < until && !this.signal?.aborted; ) await pause(Math.min(200, until - Date.now()));
  }

  /** From here on nothing stops it: it's putting things in order. */
  finish(): void {
    this.signal = undefined;
    for (const s of this.streams) s.close();
  }

  /** Go by the relay's clock, if its answers say what it is: a computer whose clock is off would fail much. */
  setClock(date: string | null): void {
    const theirs = date === null ? NaN : Date.parse(date);
    if (this.fakeClock || Number.isNaN(theirs)) return;
    const off = theirs - Date.now();
    if (Math.abs(off) > 5_000) this.skew = off;
  }

  // -------------------------------------------------------------------------
  // What many tests need is made once. If that fails, it's one test's failure, and the others can't be done.

  async once<T>(what: string, make: () => Promise<T>): Promise<T> {
    const why = this.broken.get(what);
    if (why !== undefined) throw new Skip(why);
    let p = this.made.get(what) as Promise<T> | undefined;
    if (!p) this.made.set(what, (p = make()));
    try {
      return await p;
    } catch (e) {
      if (!this.broken.has(what)) this.broken.set(what, e instanceof Skip ? e.message : `This takes ${what}, which didn’t work before.`);
      throw e;
    }
  }

  // -------------------------------------------------------------------------
  // Asking.

  /** Sends a request. It waits if it's told to, and does the work it's asked for. */
  async call(method: string, path: string, o: CallOptions = {}): Promise<Answer> {
    for (let tries = 0; ; tries++) {
      const token = o.auth ?? (o.as && this.token(o.as));
      const body = o.json === undefined ? o.body : JSON.stringify(o.json);
      const headers = { ...(o.json === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: token } : {}), ...o.headers };
      const a = await this.send(method, path, headers, body);
      if (a.status === 429) {
        const after = Number(a.headers.get('retry-after') ?? NaN);
        if (tries < 3 && after <= 30) {
          await this.wait((after + 0.5) * 1000);
          continue;
        }
        a.excuse = 'The relay says it was asked too much. Try again later.';
      }
      if (a.code === 'challenge-required' && o.as && !o.auth && tries < 3) {
        const asked = challengesOf(a).find((c) => c.type === 'work' && c.id !== (o.json as { record?: AnkhRecord } | undefined)?.record?.id);
        const bits = asked && this.workAsked(a, (id) => id === (asked as { id: string }).id);
        if (bits) {
          this.authWork = bits;
          this.tokens.clear();
          continue;
        }
      }
      if (a.code === 'challenge-required') a.excuse = 'The relay asks for something first that only a person can do, or for much work.';
      if (a.code === 'restricted' && this.info?.auth.restricted) a.excuse = 'The relay lets in only those it knows.';
      return a;
    }
  }

  private async send(method: string, path: string, headers: Record<string, string>, body: string | Uint8Array | undefined): Promise<Answer> {
    const line = `${method} ${show(decodeURIComponentOr(path), 160)}`;
    while (this.open >= AT_ONCE) await new Promise<void>((go) => this.waiting.push(go));
    this.open++;
    try {
      const late = AbortSignal.timeout(TIMEOUT_MS);
      let res: Response;
      let bytes: Uint8Array;
      try {
        res = await this.fetch(path === INFO_PATH ? atRelay(this.url, path) : this.base + path, { method, headers, ...(body === undefined ? {} : { body: body as BodyInit }), cache: 'no-store', credentials: 'omit', redirect: path === INFO_PATH ? 'error' : 'follow', referrerPolicy: 'no-referrer', signal: late });
        bytes = new Uint8Array(await res.arrayBuffer());
      } catch {
        throw new Fail(`${line} got no answer${late.aborted ? ` in ${TIMEOUT_MS / 1000} s` : ', or one that a web page may not read, for want of CORS headers (07 §1.4)'}.`);
      }
      let json: unknown;
      if (bytes.length > 0 && method !== 'HEAD' && /json/.test(res.headers.get('content-type') ?? '')) {
        try {
          json = JSON.parse(new TextDecoder().decode(bytes));
        } catch {}
      }
      const error = isObject(json) && isObject(json.error) ? json.error : undefined;
      const a: Answer = { line, status: res.status, headers: res.headers, bytes, json: isObject(json) ? json : undefined, code: res.status >= 400 && typeof error?.code === 'string' ? error.code : undefined };
      const { bytes: _, ...rest } = a;
      this.seen.push(rest);
      return a;
    } finally {
      this.open--;
      this.waiting.shift()?.();
    }
  }

  /** The least work that a challenge asks for a record, if it's not too much (10 §2). */
  private workAsked(a: Answer, of: (id: string) => boolean): Bits | undefined {
    const asked = challengesOf(a).flatMap((c) => (c.type === 'work' && of(c.id) ? [[c.alg, c.bits] as const] : []));
    return leastWork(Object.fromEntries(asked), MAX_WORK);
  }

  /** A token (09 §2) with the work the relay asks: a new one each time if `more` is given. */
  token(who: Person, more?: Partial<Parameters<typeof createAuth>[0]>): string {
    const make = () => authHeader(createAuth({ author: who.identity, signer: who.key, url: this.url, now: this.now(), bits: this.authBits(), ...more }));
    if (more) return make();
    const kept = this.tokens.get(who.identity);
    if (kept && kept.until > this.now()) return kept.header;
    const header = make();
    this.tokens.set(who.identity, { header, until: this.now() + 480_000 });
    return header;
  }

  authBits(): Bits | undefined {
    return this.authWork ?? (this.info?.auth.work && leastWork(this.info.auth.work, MAX_WORK));
  }

  /** Whoever anyone's queries go as: nobody, unless the relay wants to know. */
  private async reader(): Promise<Person | undefined> {
    return this.readsNeedAuth || this.info?.auth.read ? (await this.people()).ann : undefined;
  }

  /** Asks a query, or a count (08). It's sent in the body, which no cache in between answers, unless `get` is set. */
  async ask(path: '/query' | '/count', query: unknown, o: { as?: Person; get?: boolean; after?: string; headers?: Record<string, string> } = {}): Promise<Answer> {
    const send = async (as: Person | undefined) => {
      const a = await (o.get
        ? this.call('GET', queryTarget(path, query, o.after), { as, headers: { Accept: 'application/json', ...o.headers } })
        : this.call('POST', `${path}${o.after ? `?after=${o.after}` : ''}`, { as, json: query, headers: { Accept: 'application/json', ...o.headers } }));
      if (!o.get) a.line = `POST ${path} ${show(query)}`;
      return a;
    };
    const as = o.as ?? (await this.reader());
    const a = await send(as);
    if (a.code !== 'auth-required' || as) return a;
    // A relay may ask it of some, such as those who ask much (10 §1).
    this.readsNeedAuth = true;
    return send(await this.reader());
  }

  /** All pages of a query's answer, or as many as it takes for its limit. */
  async pages(query: { where: Filter; limit?: number } & Record<string, unknown>, o: { as?: Person } = {}): Promise<{ records: Record<string, unknown>[]; included: Record<string, unknown>[]; pages: number }> {
    const records: Record<string, unknown>[] = [];
    const included: Record<string, unknown>[] = [];
    let after: string | undefined;
    let pages = 0;
    do {
      const a = status(await this.ask('/query', query, { ...o, after }), 200);
      must(Array.isArray(a.json?.records) && a.json.records.every(isObject), `${a.line}: the answer has no array of records.`);
      records.push(...(a.json.records as Record<string, unknown>[]));
      if (Array.isArray(a.json.included)) included.push(...(a.json.included as Record<string, unknown>[]));
      after = a.json.next as string | undefined;
      must(after === undefined || (typeof after === 'string' && /^[A-Za-z0-9._~-]+$/.test(after)), `${a.line}: next isn't of unreserved characters: ${show(after)}.`);
      must(++pages <= 100, `${a.line}: a hundred pages, and still next.`);
    } while (after !== undefined && records.length < (query.limit ?? Infinity));
    return { records, included, pages };
  }

  /** The ids of what a query finds. */
  async ids(where: Filter, o: { as?: Person } & Record<string, unknown> = {}): Promise<string[]> {
    const { as, ...rest } = o;
    return (await this.pages({ where, ...rest }, { as })).records.map((e) => String(e.id));
  }

  /** What ids are of, for people. */
  name = (ids: Iterable<string>) => [...ids].map((id) => this.labels.get(id) ?? `${id.slice(0, 12)}…`).join(', ') || 'nothing';

  /** Fails unless the relay finds what it should for these queries, in the right order. */
  async same(...queries: ({ where: Filter } & Record<string, unknown>)[]): Promise<void> {
    await Promise.all(
      queries.map(async (q) => {
        const expected = this.model.query(q).map((e) => e.id);
        if (expected.length === 0) this.idle.push(show(q));
        const got = (await this.pages(q)).records.map((e) => String(e.id));
        const what = show({ ...q, where: withoutScope(q.where) }, 300);
        const [extra, lacking] = [got.filter((id) => !expected.includes(id)), expected.filter((id) => !got.includes(id))];
        must(new Set(got).size === got.length, `${what} found something twice: ${this.name(got)}.`);
        must(extra.length === 0 && lacking.length === 0, `${what} found ${this.name(got)}. It should have found ${this.name(expected)}.`);
        must(sameJson(got, expected), `${what} was answered in the order ${this.name(got)}, not ${this.name(expected)}.`);
      }),
    );
  }

  /** Fails unless each of these queries is refused. */
  async refusesQueries(path: '/query' | '/count', codes: (keyof typeof ERROR_STATUS)[], ...queries: unknown[]): Promise<void> {
    await Promise.all(queries.map(async (q) => refused(await this.ask(path, q), ...codes)));
  }

  /** Opens a stream of a query (08 §10), or gives the refusal. */
  async subscribe(query: unknown, o: { as?: Person; anonymous?: boolean } = {}): Promise<Stream | Answer> {
    const as = o.as ?? (o.anonymous ? undefined : await this.reader());
    const target = queryTarget('/query', query);
    const line = `GET ${show(decodeURIComponentOr(target), 160)} as a stream`;
    const off = new AbortController();
    const late = setTimeout(() => off.abort(), TIMEOUT_MS);
    let res: Response;
    try {
      res = await this.fetch(this.base + target, { headers: { Accept: 'text/event-stream', ...(as ? { Authorization: this.token(as) } : {}) }, cache: 'no-store', credentials: 'omit', signal: off.signal });
    } catch {
      throw new Fail(`${line} got no answer, or one that a web page may not read.`);
    } finally {
      clearTimeout(late);
    }
    if (!res.ok || !res.headers.get('content-type')?.startsWith('text/event-stream')) {
      off.abort();
      // Its body goes with it, so it's asked again, for that alone.
      const a = await this.call('GET', target, { as, headers: { Accept: 'text/event-stream' } });
      a.line = line;
      return a;
    }
    this.seen.push({ line, status: res.status, headers: res.headers, json: undefined, code: undefined });
    const s = new Stream(line, res, () => {
      this.streams.delete(s);
      off.abort();
    });
    this.streams.add(s);
    return s;
  }

  /** Does something with a stream, once it's live, and closes it. */
  async streaming<T>(query: unknown, use: (s: Stream) => Promise<T>, o: { as?: Person } = {}): Promise<T> {
    const s = await this.subscribe(query, o);
    if (!(s instanceof Stream)) return wrong(s, 'a stream');
    try {
      await s.live();
      return await use(s);
    } finally {
      s.close();
    }
  }

  // -------------------------------------------------------------------------
  // Publishing.

  /** A time for the next record: each a second after the last, from an hour ago. */
  tick(): string {
    return timestamp(this.start + 1_000 * ++this.ticks);
  }

  private person(name: string): Person {
    const updated = timestamp(this.start);
    const [root, key] = [this.keys.root(name), this.keys.key(name)];
    let record: AnkhRecord | undefined;
    // Signed when it's needed, as a root takes a second or more in a browser.
    return { name, identity: root.identity, root, key, get record() { return (record ??= createKeyRecord({ root, key: key.key, updated })); } };
  }

  /** The two that nearly everything is by, whose key records the relay has. */
  people(): Promise<{ ann: Person; ben: Person }> {
    return this.once('publishing a key record', async () => {
      const [ann, ben] = [this.person('Ann'), this.person('Ben')];
      for (const p of [ann, ben]) await this.taken(p.record, {}, `${p.name}’s key`);
      return { ann, ben };
    });
  }

  /** Someone it's never told of. */
  stranger(): Person {
    return (this.strange ??= this.person('Stranger'));
  }
  private strange: Person | undefined;

  /** Another version of someone's key record, or another key's. */
  keyRecord(who: Person, key: Signer, o: { published?: string; updated?: string; until?: string; allow?: Filter[]; revoked?: Revocation; since?: string } = {}): AnkhRecord {
    return createKeyRecord({ root: who.root, key: key.key, updated: o.updated ?? this.tick(), ...o });
  }

  /**
   * A record. All of them expire tomorrow, so that if the tests can't delete
   * what they published, it's gone by then.
   */
  record(who: Person, kind: string, body: Body, o: { slot?: string; at?: string; edits?: AnkhRecord; signer?: Signer; expires?: string | null; client?: string; source?: string } = {}): AnkhRecord {
    const at = o.at ?? this.tick();
    const expires = o.expires === null ? undefined : (o.expires ?? timestamp(this.start + DAY));
    return createRecord({ author: who.identity, signer: o.signer ?? who.key, kind, published: o.edits?.published ?? at, ...(o.slot === undefined ? {} : { slot: o.slot, updated: at }), expires, client: o.client, source: o.source, body });
  }

  entry(who: Person, content: string, more: Body = {}, o: Parameters<Tester['record']>[3] = {}): AnkhRecord {
    return this.record(who, K.entry, { content, ...more }, o);
  }

  /** A signing key of theirs that may sign only what `allow` says (01 §4.1). */
  limited(key: Signer, allow: Filter[]): Signer {
    return limitedSigner(key, allow);
  }

  /** The definitions that a record is sent with (07 §2). */
  definitionsOf(e: AnkhRecord): Definition[] {
    try {
      return publishRequest(e, this.kinds).definitions;
    } catch {
      const d = this.kinds(e.kind);
      return d ? [d] : [];
    }
  }

  /** Sends a record, right or wrong, with the work that's asked for it. */
  async publish(e: AnkhRecord, o: { as?: Person; replaces?: string | null; definitions?: unknown[]; path?: string; auth?: string } = {}): Promise<Answer> {
    const { definitions = this.definitionsOf(e), path = '/records' } = o;
    let rule: { work?: Bits; restricted?: boolean } | undefined;
    let known = true;
    try {
      rule = ruleFor(this.info?.publish ?? [], e, (definitions as Definition[]).find((d) => kindOf(d) === e.kind) ?? this.kinds(e.kind)!);
    } catch {
      known = false;
    }
    const work = (bits: Bits | undefined) => {
      try {
        if (bits) e = withWork(e, bits);
      } catch {}
    };
    work(rule?.work && leastWork(rule.work, MAX_WORK));
    for (let tries = 0; ; tries++) {
      const a = await this.call('POST', path, { as: o.as, auth: o.auth, json: { record: e, definitions, ...(o.replaces === undefined ? {} : { replaces: o.replaces }) } });
      a.line = `POST ${path} (${this.name([e.id])})`;
      const bits = a.code === 'challenge-required' && tries < 3 ? this.workAsked(a, (id) => id === e.id) : undefined;
      if (bits) {
        work(bits);
        continue;
      }
      if (known && a.code === 'refused' && !rule) a.excuse = 'The relay’s rules don’t take the records this is tested with.';
      if (a.code === 'restricted' && rule?.restricted) a.excuse = 'The relay takes the records this is tested with only from those it lets in.';
      if ((a.status === 201 || a.status === 202) && path === '/records') this.learn({ record: e, definitions }, o.as);
      return a;
    }
  }

  /** Has the model take what the relay did. */
  learn(request: unknown, as?: Person): void {
    this.model.receive(request, as?.identity);
  }

  label(e: AnkhRecord, label: string): AnkhRecord {
    this.labels.set(e.id, label);
    return e;
  }

  /** Publishes a record that any relay takes whose rules do, and fails if it isn't stored. */
  async taken(e: AnkhRecord, o: Parameters<Tester['publish']>[1] = {}, label?: string): Promise<Answer> {
    this.label(e, label ?? `“${String(e.body.content ?? e.body.title ?? e.slot ?? e.id.slice(0, 12))}”`);
    const a = status(await this.publish(e, o), 201);
    equal(a.json?.id, e.id, `${a.line}: the id in the answer`);
    return a;
  }

  /** A relay for files alone has nothing to be asked for (07 §5.1). */
  get filesAlone(): boolean {
    return this.info !== undefined && isForFilesAlone(this.info);
  }
}

function challengesOf(a: Answer): Challenge[] {
  const error = a.json?.error;
  return isObject(error) && Array.isArray(error.challenges) ? (error.challenges as Challenge[]).filter(isObject) : [];
}

function decodeURIComponentOr(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** A filter without what every one of the tests has, to show it. */
function withoutScope({ author, kind, ...rest }: Filter): Filter {
  return { ...rest, ...(isObject(author) && !('$in' in author && Array.isArray(author.$in)) ? { author } : {}), ...(typeof kind === 'string' ? {} : { kind }) };
}

/** A zstd frame that has some bytes as they are (RFC 8878 §3.1): every decoder takes it, and it needs no encoder. */
export function zstdOf(bytes: Uint8Array): Uint8Array {
  const block = 1 | (bytes.length << 3);
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, bytes.length, true);
  return Uint8Array.of(0x28, 0xb5, 0x2f, 0xfd, 0xa0, ...size, block & 0xff, (block >> 8) & 0xff, (block >> 16) & 0xff, ...bytes);
}

export async function gzipOf(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export const jsonBytes = (x: unknown) => utf8(JSON.stringify(x));

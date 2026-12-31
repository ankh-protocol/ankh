// Getting what those whom the relay's users follow publish, from one of their
// homes (11 §4.1), so that a user's feed is all here.
//
// Each author is followed at one home, and each home once for all who are
// followed there: a few streams, that name up to 1,000 authors each. A stream
// goes on from the last `meta.seq` read. What was published before an author
// was followed is found by comparing (07 §6.2), as is, once a day, what the
// home they're followed at left out and another has.
//
// Records are taken one at a time, with whoever else is waiting served in
// between, and a stream isn't read on until its last record was: a relay that
// is busy just gets them later.

import {
  AnkhError,
  compareStrings,
  findMissing,
  HOMES_KIND,
  isIdentity,
  isObject,
  kindOf,
  kindsAsked,
  KindMissing,
  FOLLOW_DEFINITION,
  publishRequest,
  RelayClient,
  RelayError,
  selected,
  SIGNING_KEY_KIND,
  timeOf,
  timestamp,
  type AnkhRecord,
  type Days,
  type Definition,
  type Entry,
  type Filter,
  type FollowsInfo,
  type FullInfo,
  type PutResult,
  type Store,
  type Subquery,
} from '../../ref/src/index.ts';
import { relayUrl } from './addresses.ts';
import { fetchPublic } from './fetch.ts';
import type { SqliteBackend } from './sqlite.ts';

export interface FollowsConfig {
  /** Whom a user follows: what these find, with the user as `author` in `$from` (11 §4.1). */
  by: Subquery[];
  /** The most people followed for one user, the latest follows first. */
  max: number;
  /** Days copies are kept, but for what has an empty slot. */
  keep: Days;
  /** The users it does so for. Anyone who names it as a home, if absent. */
  identities?: readonly string[];
  /** Follow relays on this machine and private networks, over `http` too: for trying it out, never on a relay others can reach (11 §6). */
  loopback: boolean;
  /** Milliseconds, more or less, before a home that failed is asked again, and twice as many each time after. */
  retry: number;
}

export const FOLLOWS_DEFAULTS: FollowsConfig = {
  by: [{ $from: { kind: kindOf(FOLLOW_DEFINITION) }, $select: 'body.subject' }],
  max: 2_000,
  keep: 30,
  loopback: false,
  retry: 1_000,
};

/** What the information document says of it. */
export const followsInfo = ({ by, max, keep, identities }: FollowsConfig): FollowsInfo => ({ by, max, keep, ...(identities ? { restricted: true } : {}) });

const DAY = 86_400_000;
/** How far back a new author's records are got, if copies are kept for good. */
const BACK_DAYS = 30;
/** Authors in one stream, or one comparison: what every relay takes (10 §1.2). */
const MOST_AUTHORS = 1_000;
/** One with this many isn't opened again for someone new, if another may be opened. */
const FULL = 200;
/** After so many failures in a row, those with another home are followed there, and this one isn't chosen for an hour. */
const GIVE_UP = 5;
const AWAY_MS = 3_600_000;
const LONGEST_WAIT = 600_000;
const SAVE_MS = 600_000;
/** The longest a timer can wait. */
const LONGEST_TIMER = 2 ** 31 - 1;
/** Milliseconds of looking at whom users follow before others are answered. */
const LOOKING_MS = 20;
/** Refused records remembered for each home, so that comparing doesn't find them each time (07 §6.2). */
const MOST_REFUSED = 10_000;
const PAGE = 100;

interface Refused extends Entry {
  author: string;
  slot?: string;
}

/** Refusals of a record that may be taken later. */
const FOR_NOW = new Set(['future', 'rate-limited', 'key-missing']);

/** Did a relay not answer, or not now? Then it's asked again, and otherwise it hasn't got what it was asked for. */
const isPassing = (err: unknown) => !(err instanceof AnkhError) && (!(err instanceof RelayError) || ['unavailable', 'rate-limited'].includes(err.code));

/** A record as a relay sends it with its `meta`. */
type Sent = AnkhRecord & { meta?: { seq?: number } };

/** One stream at a home, of some authors there. */
interface Stream {
  authors: Set<string>;
  /** Those whose earlier records are still to be looked for. */
  fresh: Set<string>;
  /** The last `meta.seq` read. */
  last?: number;
  /** Ends the connection, to open it again with the authors it has now. */
  again: () => void;
  closed: boolean;
}

/** A home where someone is followed. */
class Home {
  readonly url: string;
  readonly client: RelayClient;
  readonly authors = new Set<string>();
  readonly streams = new Set<Stream>();
  readonly refused = new Map<string, Refused>();
  readonly definitions = new Map<string, Definition>();
  info?: FullInfo;
  /** Until when it isn't chosen, as it didn't answer. */
  away = 0;
  constructor(url: string, loopback: boolean) {
    this.url = url;
    this.client = new RelayClient(url, fetchPublic(loopback));
  }
}

export class Follower {
  private readonly store: Store;
  private readonly backend: SqliteBackend;
  private readonly config: FollowsConfig;
  private readonly url: string;
  /** Told of each record taken, and whether it's news: one that was found by comparing may be weeks old. */
  private readonly published: (e: AnkhRecord, news: boolean) => void;
  /** Whom each user follows. */
  private readonly users = new Map<string, Set<string>>();
  /** For how many users each author is followed. */
  private readonly wanted = new Map<string, number>();
  /** Relays where a user's records say that an author is found. */
  private readonly hints = new Map<string, Set<string>>();
  private readonly homes = new Map<string, Home>();
  private readonly placed = new Map<string, Home>();
  private readonly dirtyUsers = new Set<string>();
  private readonly dirtyAuthors = new Set<string>();
  /** From the last time the relay ran: where each author was followed, and up to where. */
  private readonly before = new Map<string, { relay: string; seq: number }>();
  /** The kinds that say whom someone follows, or none if any may. */
  private readonly kinds: ReadonlySet<string> | undefined;
  private readonly stopping = new AbortController();
  private readonly running = new Set<Promise<unknown>>();
  private lane: Promise<unknown> = Promise.resolve();
  private soon: NodeJS.Timeout | undefined;
  private started = false;
  private compared = 0;
  private searched = 0;
  private saved = 0;

  constructor(o: { store: Store; backend: SqliteBackend; config: FollowsConfig; url: string; published: (e: AnkhRecord, news: boolean) => void }) {
    this.store = o.store;
    this.backend = o.backend;
    this.config = o.config;
    this.url = o.url;
    this.published = o.published;
    const asked = this.config.by.map((s) => kindsAsked({ where: s.$from }));
    this.kinds = asked.some((ks) => ks.length === 0) ? undefined : new Set(asked.flat());
  }

  /** Is an author followed for someone here? Then their key records are in use (10 §3), and their copies kept. */
  follows(author: string): boolean {
    return this.wanted.has(author);
  }

  /** Where an author is followed. */
  at(author: string): string | undefined {
    return this.placed.get(author)?.url;
  }

  /** Waits until all that was changed has been looked at, and earlier records of all who are followed were looked for: for tests. */
  async settled(): Promise<void> {
    while (!this.stopping.signal.aborted && (this.soon !== undefined || this.dirtyUsers.size + this.dirtyAuthors.size > 0 || [...this.homes.values()].some((h) => [...h.streams].some((s) => s.fresh.size > 0)))) await new Promise((done) => setTimeout(done, 5));
  }

  start(): void {
    this.started = true;
    for (const { author, relay, seq } of this.backend.followed()) this.before.set(author, { relay, seq });
    this.compared = this.searched = this.saved = this.store.now();
    for (const e of this.all({ kind: HOMES_KIND })) this.dirtyUsers.add(e.author);
    this.look(Infinity);
  }

  async stop(): Promise<void> {
    if (!this.started) return;
    clearTimeout(this.soon);
    this.soon = undefined;
    this.stopping.abort();
    await Promise.all([...this.running]);
    this.save();
  }

  /** Now and then: remember how far it got, and once a day compare with other homes. */
  tick(): void {
    if (!this.started) return;
    const now = this.store.now();
    if (now - this.saved >= SAVE_MS) {
      this.saved = now;
      this.save();
    }
    // Some had no home that anyone knew, and what a stolen key did may have been undone.
    if (now - this.searched >= AWAY_MS) {
      this.searched = now;
      this.run(this.lookAgain());
    }
    if (now - this.compared >= DAY) {
      this.compared = now;
      this.run(this.compare(DAY));
    }
  }

  /** A record was taken, whoever sent it: it may change who is a user, whom they follow, or where. */
  took(e: AnkhRecord): void {
    if (!this.started) return;
    if (e.kind === HOMES_KIND) {
      this.dirtyUsers.add(e.author);
      if (this.wanted.has(e.author)) this.dirtyAuthors.add(e.author);
    } else if (this.users.has(e.author) && (this.kinds === undefined || this.kinds.has(e.kind) || this.store.isDeletion(e))) this.dirtyUsers.add(e.author);
    if (this.dirtyUsers.size + this.dirtyAuthors.size > 0) this.later();
  }

  private later(): void {
    if (this.stopping.signal.aborted) return;
    this.soon ??= setTimeout(() => {
      this.soon = undefined;
      try {
        this.look();
      } catch (err) {
        console.error(err);
      }
    }, 50);
  }

  private run(work: Promise<unknown>): void {
    const p: Promise<unknown> = work
      .catch((err) => {
        if (!this.stopping.signal.aborted && !(err instanceof AnkhError) && !(err instanceof RelayError)) console.error(err);
      })
      .finally(() => this.running.delete(p));
    this.running.add(p);
  }

  /** A URL that a record gives for a relay, if it may be followed there. */
  private relay(x: unknown): string | undefined {
    if (typeof x !== 'string') return undefined;
    try {
      const url = relayUrl(x);
      return url === this.url || url.startsWith('https:') || this.config.loopback ? url : undefined;
    } catch {
      return undefined;
    }
  }

  private homesOf(who: string): string[] {
    const e = this.store.current(`ankh:${who}/${HOMES_KIND}/`);
    const urls = e && Array.isArray(e.body.relays) ? (e.body.relays as unknown[]) : [];
    return [...new Set(urls.map((x) => this.relay(x)).filter((x) => x !== undefined))].slice(0, 3);
  }

  /** Look at everyone again, with others answered in between. */
  private async lookAgain(): Promise<void> {
    for (const who of this.users.keys()) this.dirtyUsers.add(who);
    for (const author of this.wanted.keys()) if (!this.placed.has(author)) this.dirtyAuthors.add(author);
    let n = 0;
    for (const e of this.all({ kind: HOMES_KIND })) {
      if (Array.isArray(e.body.relays) && e.body.relays.some((x) => this.relay(x) === this.url)) this.dirtyUsers.add(e.author);
      if (++n % 500 === 0) await new Promise((done) => setImmediate(done));
      if (this.stopping.signal.aborted) return;
    }
    this.later();
  }

  /** Look at what changed, or at as much as there's time for: whom users follow now, and where those are. */
  private look(ms = LOOKING_MS): void {
    const end = performance.now() + ms;
    for (const who of this.dirtyUsers) {
      this.dirtyUsers.delete(who);
      this.lookAtUser(who);
      if (performance.now() > end) break;
    }
    if (this.dirtyUsers.size > 0) this.later();
    const lost: string[] = [];
    const joined = new Map<Home, string[]>();
    for (const author of this.dirtyAuthors) {
      const was = this.placed.get(author);
      const url = this.placeFor(author);
      if (url === was?.url) {
        if (url === undefined && this.wanted.has(author) && !this.homesOf(author).includes(this.url)) lost.push(author);
        continue;
      }
      if (was) this.leave(author, was);
      if (url === undefined) {
        if (this.wanted.has(author) && !this.homesOf(author).includes(this.url)) lost.push(author);
        continue;
      }
      const home = this.homes.get(url) ?? new Home(url, this.config.loopback);
      this.homes.set(url, home);
      this.placed.set(author, home);
      home.authors.add(author);
      joined.set(home, [...(joined.get(home) ?? []), author]);
    }
    this.dirtyAuthors.clear();
    for (const [home, authors] of joined) this.join(home, authors);
    if (lost.length > 0) this.run(this.search(lost));
    for (const [url, h] of this.homes) if (h.authors.size === 0 && h.away < this.store.now()) this.homes.delete(url);
  }

  private lookAtUser(who: string): void {
    const now = new Set<string>();
    const isUser = this.homesOf(who).includes(this.url) && (this.config.identities?.includes(who) ?? true);
    if (isUser) {
      for (const { $from, $select } of this.config.by) {
        for (const e of this.all({ ...$from, author: who })) {
          if (now.size >= this.config.max) break;
          for (const x of selected(e, $select)) {
            if (typeof x !== 'string' || x === who || !isIdentity(x)) continue;
            now.add(x);
            this.hint(x, e);
          }
        }
      }
    }
    const was = this.users.get(who) ?? new Set<string>();
    for (const x of now) {
      if (was.has(x)) continue;
      this.wanted.set(x, (this.wanted.get(x) ?? 0) + 1);
      this.dirtyAuthors.add(x);
    }
    for (const x of was) {
      if (now.has(x)) continue;
      const left = this.wanted.get(x)! - 1;
      if (left > 0) this.wanted.set(x, left);
      else {
        this.wanted.delete(x);
        this.hints.delete(x);
      }
      this.dirtyAuthors.add(x);
    }
    if (isUser) this.users.set(who, now);
    else this.users.delete(who);
  }

  /** All that a filter matches, a page at a time. */
  private *all(where: Filter): Generator<AnkhRecord> {
    for (let after: string | undefined; ; ) {
      const { records, next } = this.store.page({ where, limit: 500 }, { after });
      yield* records as unknown as AnkhRecord[];
      if (next === undefined) return;
      after = next;
    }
  }

  /** Remember where a record that names someone says to find them. */
  private hint(who: string, e: AnkhRecord): void {
    const refs = Array.isArray(e.body.refs) ? (e.body.refs as unknown[]) : [];
    for (const r of refs) {
      if (!isObject(r) || r.uri !== who || !Array.isArray(r.relays)) continue;
      const had = this.hints.get(who) ?? new Set<string>();
      for (const x of r.relays) {
        const url = this.relay(x);
        if (url !== undefined && url !== this.url && had.size < 4) had.add(url);
      }
      this.hints.set(who, had);
    }
  }

  /** At which relay to follow an author: where they are already, or else any of their homes, so that no home has more than its share to send. */
  private placeFor(author: string): string | undefined {
    if (!this.wanted.has(author)) return undefined;
    const homes = this.homesOf(author);
    // What they publish comes here by itself.
    if (homes.includes(this.url)) return undefined;
    const now = this.store.now();
    const near = homes.length > 0 ? homes : [...(this.hints.get(author) ?? [])];
    const up = near.filter((u) => (this.homes.get(u)?.away ?? 0) <= now);
    const from = up.length > 0 ? up : near;
    for (const url of [this.placed.get(author)?.url, this.before.get(author)?.relay]) if (url !== undefined && from.includes(url)) return url;
    return from[Math.floor(Math.random() * from.length)];
  }

  /** Ask for the homes of those whose homes aren't known: the relays that follows of them name, and the other homes of whoever follows them. */
  private async search(authors: string[]): Promise<void> {
    const ask = new Map<string, Set<string>>();
    const add = (url: string, author: string) => ask.set(url, (ask.get(url) ?? new Set()).add(author));
    const lost = new Set(authors);
    for (const author of lost) for (const url of this.hints.get(author) ?? []) add(url, author);
    for (const [who, whom] of this.users) for (const url of this.homesOf(who)) if (url !== this.url) for (const x of whom) if (lost.has(x)) add(url, x);
    for (const [url, whom] of ask) {
      const home = this.homes.get(url) ?? new Home(url, this.config.loopback);
      const left = [...whom].filter((x) => this.homesOf(x).length === 0);
      try {
        for (let i = 0; i < left.length; i += PAGE) {
          const { records } = await home.client.page({ where: { kind: HOMES_KIND, slot: '', author: { $in: left.slice(i, i + PAGE) } }, limit: PAGE }, { signal: this.stopping.signal });
          for (const e of records) if (whom.has(e.author)) await this.take(home, e, false);
        }
      } catch (err) {
        if (this.stopping.signal.aborted) return;
        if (!(err instanceof RelayError) && !(err instanceof AnkhError)) console.error(err);
      }
    }
  }

  // --- Streams -------------------------------------------------------------------------------

  /** Follow more authors at a home. */
  private join(home: Home, authors: string[]): void {
    const { maxSubscriptions = 20, maxQueryValues = MOST_AUTHORS } = home.info?.limits ?? {};
    const size = Math.min(MOST_AUTHORS, maxQueryValues);
    const left = [...authors].sort((a, b) => (this.before.get(a)?.seq ?? 0) - (this.before.get(b)?.seq ?? 0));
    while (left.length > 0) {
      const open = [...home.streams];
      const small = open.find((s) => s.authors.size < FULL) ?? (open.length >= maxSubscriptions - 1 ? open.sort((a, b) => a.authors.size - b.authors.size)[0] : undefined);
      const stream: Stream = small ?? { authors: new Set(), fresh: new Set(), again: () => {}, closed: false };
      // Over what the home lets one relay ask for, a stream has more, and names no one: it's of everything there.
      const room = small && open.length >= maxSubscriptions - 1 ? Infinity : size - stream.authors.size;
      const some = left.splice(0, room);
      const befores = some.map((a) => this.before.get(a));
      if (!small && befores.every((b) => b?.relay === home.url)) stream.last = Math.min(...befores.map((b) => b!.seq));
      for (const a of some) {
        stream.authors.add(a);
        if (small || stream.last === undefined) stream.fresh.add(a);
        this.before.delete(a);
      }
      if (small) small.again();
      else {
        home.streams.add(stream);
        this.run(this.follow(home, stream));
      }
    }
  }

  private leave(author: string, home: Home): void {
    this.placed.delete(author);
    home.authors.delete(author);
    for (const s of home.streams) {
      s.fresh.delete(author);
      if (!s.authors.delete(author) || s.authors.size > 0) continue;
      s.closed = true;
      home.streams.delete(s);
      s.again();
    }
  }

  /** Keep a stream open until it's closed. */
  private async follow(home: Home, s: Stream): Promise<void> {
    let failures = 0;
    while (!s.closed && !this.stopping.signal.aborted) {
      const stop = new AbortController();
      const signal = AbortSignal.any([stop.signal, this.stopping.signal]);
      let again = false;
      s.again = () => {
        again = true;
        stop.abort();
      };
      let wait = 0;
      let looking: Promise<void> | undefined;
      try {
        home.info ??= await home.client.info({ signal });
        const { maxLimit, maxQueryValues } = home.info.limits;
        const authors: Filter = s.authors.size > maxQueryValues ? {} : { author: { $in: [...s.authors] } };
        const from = s.last;
        const query = from === undefined ? { where: authors, limit: 0, fields: { 'meta.seq': 1 } } : { where: { ...authors, 'meta.seq': { $gt: from } }, sort: { 'meta.seq': 1 }, limit: maxLimit, fields: { 'meta.seq': 1 } };
        let live = false;
        let stored = 0;
        const take = async (sent: AnkhRecord) => {
          const { meta, ...e } = sent as Sent;
          if (!live) stored++;
          if (s.authors.has(e.author)) await this.take(home, e as AnkhRecord, true, signal);
          if (typeof meta?.seq === 'number') s.last = Math.max(s.last ?? 0, meta.seq);
        };
        await home.client.follow(query, take, {
          signal,
          live: () => {
            live = true;
            failures = 0;
            // There's more than it sends at once (08 §10).
            if (stored >= maxLimit) s.again();
            else if (s.fresh.size > 0) looking = this.lookBack(home, s, signal).catch((err) => {
              if (!signal.aborted) stop.abort(err);
            });
          },
        });
      } catch (err) {
        if (this.stopping.signal.aborted) break;
        if (!again) {
          failures++;
          home.info = undefined;
          if (!(err instanceof RelayError) && !(err instanceof AnkhError) && !stop.signal.aborted) console.error(err);
          wait = err instanceof RelayError && err.retryAfter !== undefined ? err.retryAfter * 1000 : 0;
        }
      }
      stop.abort();
      await looking;
      // It never said where it was, so what came between this connection and the next is looked for too.
      if (s.last === undefined) for (const a of s.authors) s.fresh.add(a);
      if (again || s.closed) continue;
      if (failures >= GIVE_UP) this.moveFrom(home);
      // Soon the first time, as whoever comes back at once has missed the least, but not all at one moment.
      await this.sleep(Math.max(wait, Math.min(LONGEST_WAIT, this.config.retry * 2 ** Math.max(0, failures - 1)) * (0.5 + Math.random())), s, wait > 0);
    }
  }

  /** Wait, unless the stream is to be opened again before, and the home didn't say how long to wait. */
  private sleep(ms: number, s: Stream, told: boolean): Promise<void> {
    return new Promise((done) => {
      const { signal } = this.stopping;
      const end = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', end);
        done();
      };
      const timer = setTimeout(end, Math.min(ms, LONGEST_TIMER));
      signal.addEventListener('abort', end);
      s.again = () => {
        if (!told || s.closed) end();
      };
    });
  }

  /** A home doesn't answer: follow those who have another one there. */
  private moveFrom(home: Home): void {
    home.away = this.store.now() + AWAY_MS;
    for (const a of home.authors) {
      const others = this.homesOf(a).filter((u) => u !== home.url && (this.homes.get(u)?.away ?? 0) <= this.store.now());
      if (others.length > 0) this.dirtyAuthors.add(a);
    }
    if (this.dirtyAuthors.size > 0) this.later();
  }

  // --- Comparing -----------------------------------------------------------------------------

  /** Get what authors who are new to a stream published before. */
  private async lookBack(home: Home, s: Stream, signal: AbortSignal): Promise<void> {
    while (s.fresh.size > 0) {
      const some = [...s.fresh].slice(0, MOST_AUTHORS);
      const days = Math.min(BACK_DAYS, this.config.keep === 'forever' ? Infinity : this.config.keep);
      await this.catchUp(home, some, days * DAY, signal);
      for (const a of some) s.fresh.delete(a);
    }
  }

  /** Get what these authors' home has that isn't here: of some time, and whatever has an empty slot, as there's one of each kind. */
  private async catchUp(home: Home, authors: string[], back: number, signal: AbortSignal): Promise<void> {
    const since = timestamp(this.store.now() - back);
    const author = { $in: authors };
    const whom = new Set(authors);
    const source = {
      split: (q: Parameters<RelayClient['split']>[0]) => home.client.split(q, { signal }),
      page: (q: unknown, after?: string) => home.client.page(q, { signal, ...(after === undefined ? {} : { after }) }),
    };
    for (const where of [{ author, slot: '' }, { author, $and: [{ updated: { $gte: since } }] }] as Filter[]) {
      const held: Entry[] = [];
      for (let after: string | undefined, more = true; more; ) {
        const page = this.store.page({ where, sort: { updated: 1 }, fields: { id: 1, updated: 1, published: 1 }, limit: 500 }, { after });
        for (const e of page.records as unknown as AnkhRecord[]) held.push({ id: e.id, updated: timeOf(e) });
        after = page.next;
        more = after !== undefined;
        await new Promise((done) => setImmediate(done));
      }
      for (const r of home.refused.values()) if (whom.has(r.author) && ('slot' in where ? r.slot === '' : r.updated >= since)) held.push(r);
      const missing = await findMissing(source, held, { where });
      const found: AnkhRecord[] = [];
      for (let i = 0; i < missing.length; i += PAGE) {
        const { records } = await home.client.page({ versions: 'all', where: { id: { $in: missing.slice(i, i + PAGE) } }, limit: PAGE }, { signal });
        // Key records first, then what deletes, then the rest (07 §6.2), as far as a page has them.
        found.push(...records.filter((e) => whom.has(e.author)));
        const order = (e: AnkhRecord) => (e.kind === SIGNING_KEY_KIND ? 0 : this.store.isDeletion(e) ? 1 : 2);
        for (const e of found.splice(0).sort((a, b) => order(a) - order(b) || compareStrings(timeOf(a), timeOf(b)))) await this.take(home, e, false, signal);
      }
    }
  }

  /** Compare what came lately with another home of each author, which has what theirs left out. */
  async compare(back: number): Promise<void> {
    const by = new Map<string, string[]>();
    for (const [author, home] of this.placed) {
      const others = this.homesOf(author).filter((u) => u !== home.url);
      const other = others[Math.floor(Math.random() * others.length)];
      if (other !== undefined) by.set(other, [...(by.get(other) ?? []), author]);
    }
    // One home after another.
    for (const [url, authors] of by) {
      const home = this.homes.get(url) ?? new Home(url, this.config.loopback);
      try {
        for (let i = 0; i < authors.length; i += MOST_AUTHORS) await this.catchUp(home, authors.slice(i, i + MOST_AUTHORS), back, this.stopping.signal);
      } catch (err) {
        if (this.stopping.signal.aborted) return;
        if (!(err instanceof RelayError) && !(err instanceof AnkhError)) console.error(err);
      }
    }
  }

  // --- Taking records ------------------------------------------------------------------------

  /** Do one thing after all that waits, with others answered in between. */
  private turn<T>(work: () => T): Promise<T> {
    const next = this.lane.then(() => new Promise((done) => setImmediate(done))).then(work);
    this.lane = next.catch(() => {});
    return next;
  }

  /** Take a record from a home, as if it were published here (07 §2), with what it takes to check it. Whatever is wrong with it, the stream goes on. */
  private async take(home: Home, e: AnkhRecord, news: boolean, signal: AbortSignal = this.stopping.signal): Promise<void> {
    if (home.refused.has(e.id)) return;
    let result = await this.put(home, e, news, signal);
    if (result && !result.ok && result.code === 'key-missing') {
      const key = await this.keyOf(home, e.author, result.key, signal);
      if (key) {
        await this.put(home, key, false, signal);
        result = await this.put(home, e, news, signal);
      }
    }
    if (result && (result.ok || FOR_NOW.has(result.code))) return;
    if (home.refused.size >= MOST_REFUSED) home.refused.delete(home.refused.keys().next().value!);
    if (typeof e.id === 'string' && typeof e.published === 'string') home.refused.set(e.id, { id: e.id, updated: timeOf(e), author: e.author, ...(e.slot === undefined ? {} : { slot: e.slot }) });
  }

  private async keyOf(home: Home, author: string, slot: string, signal: AbortSignal): Promise<AnkhRecord | undefined> {
    try {
      const { records } = await home.client.page({ where: { kind: SIGNING_KEY_KIND, author, slot }, limit: 1 }, { signal });
      return records.find((k) => k.kind === SIGNING_KEY_KIND && k.author === author);
    } catch (err) {
      if (isPassing(err)) throw err;
      return undefined;
    }
  }

  /** The store's answer, or undefined for what isn't a record. */
  private async put(home: Home, e: AnkhRecord, news: boolean, signal: AbortSignal): Promise<PutResult | undefined> {
    const lookup = (kind: string) => this.store.definition(kind) ?? home.definitions.get(kind);
    let request: ReturnType<typeof publishRequest> | undefined;
    // Its own kind's, and those of what it deletes.
    while (request === undefined) {
      try {
        request = publishRequest(e, lookup);
      } catch (err) {
        if (!(err instanceof KindMissing)) return undefined;
        if (home.definitions.size > 1_000) home.definitions.clear();
        try {
          home.definitions.set(err.kind, await home.client.definition(err.kind, { signal }));
        } catch (failed) {
          if (isPassing(failed)) throw failed;
          return undefined;
        }
      }
    }
    return this.turn(() => {
      if (this.stopping.signal.aborted) return { ok: true, duplicate: true };
      const result = this.store.receive(request, undefined, { copy: true });
      if (result.ok && !('duplicate' in result)) this.published(e, news);
      return result;
    });
  }

  /** Remember how far each stream got, for when the relay starts again. */
  private save(): void {
    const all: { author: string; relay: string; seq: number }[] = [];
    for (const h of this.homes.values()) for (const s of h.streams) if (s.last !== undefined) for (const author of s.authors) if (!s.fresh.has(author)) all.push({ author, relay: h.url, seq: s.last });
    this.backend.setFollowed(all);
  }
}

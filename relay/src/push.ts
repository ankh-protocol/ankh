// 14: push notifications: the registrations a relay holds, which of them a
// record that arrives is pushed to, and sending it.
//
// Registrations are kept in the database, and in memory with their queries
// prepared, as subscriptions are. What waits to be sent is only in memory, so
// a relay that stops loses it: the records are still there for apps to query.

import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import {
  acceptsRecord,
  AnkhError,
  checkRegistration,
  encryptPush,
  fail,
  SIGNING_KEY_KIND,
  PUSH_BURST,
  PUSH_MAX_AGE_MS,
  PUSH_TTL,
  PUSH_WINDOW_MS,
  pushMessage,
  REGISTRATION_MS,
  registrationId,
  timeOf,
  timestamp,
  vapidHeader,
  type AnkhRecord,
  type ListedRegistration,
  type LiveQuery,
  type PushRegistration,
  type RelayLimits,
  type Store,
} from '../../ref/src/index.ts';
import { namesPrivateAddress, NotPublic, publicLookup } from './addresses.ts';
import type { SqliteBackend } from './sqlite.ts';

/** A registration as the database has it. */
export interface StoredRegistration {
  identity: string;
  id: string;
  /** The name of the key that registered it last. */
  key: string;
  created: string;
  expires: string;
  registration: PushRegistration;
}

/** What a push service answered: its status, or 0 if there was no answer, and how long it asks to wait, in milliseconds. */
export interface Delivered {
  status: number;
  retryAfter?: number;
}

export type Deliver = (url: string, headers: Record<string, string>, body: Uint8Array) => Promise<Delivered>;

/** Something to send: a record, or without one, a catch-up (13 §3.1). */
interface Job {
  queries: string[];
  record?: AnkhRecord;
  since: number;
}

interface Entry extends StoredRegistration {
  /** Its queries, prepared; without `live`, one over the relay's limits now. */
  prepared: { name: string; live?: LiveQuery }[];
  queue: Job[];
  sending: boolean;
  /** When to try again, after a failure, and how many there were in a row since when. */
  retryAt: number;
  failures: number;
  failingSince?: number;
  /** When it was last pushed to, within the window (13 §3.1). */
  sent: number[];
  /** The queries that matched while the relay held back. */
  held: Set<string>;
  authorization?: { header: string; until: number };
}

/** Pushes sent at once, over all registrations. */
const MAX_SENDING = 64;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export class Pusher {
  private readonly store: Store;
  private readonly backend: SqliteBackend;
  private readonly limits: RelayLimits;
  private readonly url: string;
  private readonly contact: string;
  private readonly deliver: Deliver;
  private readonly loopback: boolean;
  private readonly entries = new Map<string, Map<string, Entry>>();
  /** Those with something to send, when too many are being sent to. */
  private readonly waiting = new Set<Entry>();
  private sending = 0;
  private closed = false;

  /** `loopback` lets targets be anywhere, over `http` too, for tests. */
  constructor(o: { store: Store; backend: SqliteBackend; limits: RelayLimits; url: string; contact?: string; loopback?: boolean; deliver?: Deliver }) {
    this.store = o.store;
    this.backend = o.backend;
    this.limits = o.limits;
    this.url = o.url;
    this.contact = o.contact ?? o.url;
    this.loopback = o.loopback ?? false;
    this.deliver = o.deliver ?? ((url, headers, body) => post(url, headers, body, this.loopback));
    for (const r of this.backend.registrations()) this.add(r);
  }

  private add(r: StoredRegistration): void {
    const prepared = Object.entries(r.registration.queries).map(([name, query]) => ({ name, live: this.prepare(query, r.identity) }));
    const mine = this.entries.get(r.identity) ?? new Map<string, Entry>();
    mine.set(r.id, { ...r, prepared, queue: [], sending: false, retryAt: 0, failures: 0, sent: [], held: new Set() });
    this.entries.set(r.identity, mine);
  }

  /** A query ready to check what arrives, or undefined if it's over the limits by itself. */
  private prepare(query: unknown, identity: string): LiveQuery | undefined {
    try {
      const live = this.store.watch(query, this.limits, identity);
      this.refresh(live);
      return live;
    } catch (err) {
      if (err instanceof AnkhError) return undefined;
      throw err;
    }
  }

  /** Resolve a query's subqueries again. If they find more than the limits allow, it matches nothing until they may find something else (13 §3.1). */
  private refresh(live: LiveQuery): void {
    try {
      live.refresh();
    } catch (err) {
      if (!(err instanceof AnkhError)) throw err;
    }
  }

  private drop(e: Entry): void {
    e.queue.length = 0;
    e.held.clear();
    this.waiting.delete(e);
    const mine = this.entries.get(e.identity);
    // It may have been replaced since.
    if (mine?.get(e.id) !== e) return;
    this.backend.dropRegistration(e.identity, e.id);
    mine.delete(e.id);
    if (mine.size === 0) this.entries.delete(e.identity);
  }

  private now(): number {
    return this.store.now();
  }

  /** Has a registration ended (13 §1.4)? By its time, or its key's state. */
  private ended(e: Entry): boolean {
    const now = timestamp(this.now());
    if (e.expires <= now) return true;
    const key = this.store.keyState(e.identity, e.key);
    return key === undefined || !acceptsRecord(key, { published: now }).ok;
  }

  /** An identity's registrations that a key may see: all, or if it's limited, its own (13 §1). */
  private seenBy(identity: string, key: string): Entry[] {
    for (const e of [...(this.entries.get(identity)?.values() ?? [])]) if (this.ended(e)) this.drop(e);
    const mine = [...(this.entries.get(identity)?.values() ?? [])];
    return this.store.keyState(identity, key)?.allow === undefined ? mine : mine.filter((e) => e.key === key);
  }

  /** Does an identity have registrations? Then it uses the relay (10 §3). */
  has(identity: string): boolean {
    return this.entries.has(identity);
  }

  /** `POST /push` (13 §1.1). Throws what it refuses with. */
  register(input: unknown, identity: string, key: string): { id: string; expires: string } {
    const registration = checkRegistration(input, this.limits, { loopback: this.loopback });
    // Those over the limits of a query by what their subqueries find are refused now, as a subscription is.
    for (const q of Object.values(registration.queries)) this.store.live(q, this.limits, identity);
    this.seenBy(identity, key);
    const id = registrationId(registration.target.url);
    const mine = this.entries.get(identity);
    const old = mine?.get(id);
    if (!old && (mine?.size ?? 0) >= this.limits.maxRegistrations) fail('rate-limited', `at most ${this.limits.maxRegistrations} registrations: remove one first`);
    const now = this.now();
    const r: StoredRegistration = { identity, id, key, created: old?.created ?? timestamp(now), expires: timestamp(now + REGISTRATION_MS), registration };
    this.backend.putRegistration(r);
    this.add(r);
    const e = this.entries.get(identity)!.get(id)!;
    if (old) {
      // How much it was pushed goes on, or registering again would get around the limit.
      e.sent = old.sent;
      this.waiting.delete(old);
      old.queue.length = 0;
    }
    return { id, expires: r.expires };
  }

  /** `GET /push` (13 §1.2). */
  list(identity: string, key: string): ListedRegistration[] {
    return this.seenBy(identity, key)
      .sort((a, b) => (a.created === b.created ? (a.id < b.id ? -1 : 1) : a.created > b.created ? -1 : 1))
      .map((e) => ({ id: e.id, name: e.registration.name, host: new URL(e.registration.target.url).host, key: e.key, queries: e.registration.queries, created: e.created, expires: e.expires }));
  }

  /** `DELETE /push/<id>` (13 §1.3): whether there was one. */
  remove(id: string, identity: string, key: string): boolean {
    const e = this.seenBy(identity, key).find((x) => x.id === id);
    if (e) this.drop(e);
    return e !== undefined;
  }

  /** Push a record that just arrived to the registrations it matches (13 §3.1). */
  arrive(record: AnkhRecord): void {
    // A key that was revoked ends what it registered (13 §1.4).
    if (record.kind === SIGNING_KEY_KIND) {
      for (const e of [...(this.entries.get(record.author)?.values() ?? [])]) if (e.key === record.slot && this.ended(e)) this.drop(e);
    }
    const old = Date.parse(timeOf(record)) < this.now() - PUSH_MAX_AGE_MS;
    for (const mine of [...this.entries.values()]) {
      for (const e of [...mine.values()]) {
        const names: string[] = [];
        for (const q of e.prepared) {
          if (q.live?.stale) this.refresh(q.live);
          if (!old && q.live?.pushes(record)) names.push(q.name);
        }
        if (names.length === 0) continue;
        if (this.ended(e)) this.drop(e);
        else this.offer(e, names, record);
      }
    }
  }

  /** Send a registration something, or hold it back (13 §3.1). */
  private offer(e: Entry, names: string[], record?: AnkhRecord): void {
    const now = this.now();
    e.sent = e.sent.filter((t) => t > now - PUSH_WINDOW_MS);
    if (e.sent.length >= PUSH_BURST) {
      for (const n of names) e.held.add(n);
      return;
    }
    // The last before it holds back says that there may be more.
    const last = e.sent.length === PUSH_BURST - 1;
    e.sent.push(now);
    e.queue.push({ queries: names, ...(record && !last ? { record } : {}), since: now });
    // What its push service hasn't taken for long becomes one catch-up.
    if (e.queue.length > PUSH_BURST) e.queue = [{ queries: [...new Set(e.queue.flatMap((j) => j.queries))], since: now }];
    void this.run(e);
  }

  /** Send what a registration has queued, one at a time. */
  private async run(e: Entry): Promise<void> {
    if (e.sending || this.closed || e.retryAt > this.now()) return;
    if (this.sending >= MAX_SENDING) {
      this.waiting.add(e);
      return;
    }
    e.sending = true;
    this.sending++;
    try {
      while (e.queue.length > 0 && !this.closed) {
        const job = e.queue[0]!;
        const now = this.now();
        if (now - job.since >= PUSH_TTL * 1000) {
          e.queue.shift();
          continue;
        }
        const { target } = e.registration;
        if (!e.authorization || e.authorization.until <= now) e.authorization = { header: vapidHeader(target, this.contact, now), until: now + 6 * HOUR };
        const headers = { Authorization: e.authorization.header, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(PUSH_TTL), Urgency: 'high' };
        const { status, retryAfter } = await this.deliver(target.url, headers, encryptPush(target, pushMessage(this.url, e.identity, job.queries, job.record)));
        if (this.closed) return;
        if (status >= 200 && status < 300) {
          e.failures = 0;
          e.failingSince = undefined;
          // It may have become part of a catch-up meanwhile.
          if (e.queue[0] === job) e.queue.shift();
        } else if (status === 0 || status === 429 || status >= 500) {
          const at = this.now();
          e.failingSince ??= at;
          if (at - e.failingSince >= PUSH_TTL * 1000) return this.drop(e);
          e.retryAt = at + Math.max(retryAfter ?? 0, Math.min(HOUR, MINUTE * 2 ** e.failures++));
          return;
        } else {
          return this.drop(e);
        }
      }
    } catch (err) {
      console.error(err);
      e.queue.length = 0;
    } finally {
      e.sending = false;
      this.sending--;
      const next = this.waiting.values().next().value;
      if (next) {
        this.waiting.delete(next);
        void this.run(next);
      }
    }
  }

  /** What time brings, as the relay does each minute or so: ends registrations, tries again, and stops holding back. */
  tick(): void {
    const now = this.now();
    for (const mine of [...this.entries.values()]) {
      for (const e of [...mine.values()]) {
        // Its key is looked at when something matches, as that takes checking a signature.
        if (e.expires <= timestamp(now)) {
          this.drop(e);
          continue;
        }
        if (e.held.size > 0 && e.sent.filter((t) => t > now - PUSH_WINDOW_MS).length < PUSH_BURST) {
          const names = [...e.held];
          e.held.clear();
          this.offer(e, names);
        }
        if (e.queue.length > 0) void this.run(e);
      }
    }
  }

  close(): void {
    this.closed = true;
  }
}

/** `Retry-After` in milliseconds, whether seconds or a date, at most a day. */
function retryAfterOf(header: string | undefined): number | undefined {
  if (header === undefined) return undefined;
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), 24 * HOUR) : undefined;
}

/** Send a push (13 §3.2). A target that isn't public is answered for with 400, so that it's dropped. */
export function post(url: string, headers: Record<string, string>, body: Uint8Array, loopback = false): Promise<Delivered> {
  return new Promise((resolve) => {
    const u = new URL(url);
    if (!loopback && namesPrivateAddress(u)) return resolve({ status: 400 });
    const send = u.protocol === 'http:' ? httpRequest : httpsRequest;
    const req = send(u, { method: 'POST', headers: { ...headers, 'Content-Length': String(body.length) }, ...(loopback ? {} : { lookup: publicLookup }), signal: AbortSignal.timeout(15_000) }, (res) => {
      // Its body says nothing the relay acts on, and may be endless.
      res.on('error', () => {});
      res.destroy();
      resolve({ status: res.statusCode ?? 0, retryAfter: retryAfterOf(res.headers['retry-after']) });
    });
    req.on('error', (err) => resolve({ status: err instanceof NotPublic ? 400 : 0 }));
    req.end(body);
  });
}

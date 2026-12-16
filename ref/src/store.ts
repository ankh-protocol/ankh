// 04 §6–8 and 05 §2: storing versions, conflicts, expiration, deletion, queries and counts.
//
// An in-memory store with the rules a relay (or a client's local database)
// follows. It stores events that have already been validated (04 §2); use
// `publish` to validate and store in one step.

import { AnkhError, fail, timestamp } from './codec.ts';
import { hllAdd, hllNew } from './hll.ts';
import { addressOf, checkEvent, deletedAddresses, formatAddress, KEY_KIND, scopeOf, unindexedOf, type Event, type Index, type ScopeRule } from './event.ts';
import { acceptsEvent, canReplaceKeyEvent, resolveKey, scopeAllows, type KeyState } from './keys.ts';
import {
  checkCountQuery,
  checkQuery,
  compareStrings,
  DEFAULT_LIMITS,
  indexes,
  matches,
  resolveSubqueries,
  SCORE,
  sortValue,
  textScore,
  type Filter,
  type QueryLimits,
  type Scalar,
} from './query.ts';
import { validateEvent } from './validate.ts';

export type PutResult =
  /**
   * `unindexed` is what the store left out of the event's index (05 §2.4).
   * `forked` lists the address's other heads, when the event didn't replace
   * them all (04 §6.1).
   */
  | { ok: true; duplicate?: boolean; unindexed?: Index; forked?: string[] }
  | { ok: false; code: 'missing'; missing: string[]; message: string }
  | { ok: false; code: 'key-missing'; key: string; message: string }
  | { ok: false; code: 'deleted' | 'expired' | 'invalid' | 'key-revoked' | 'key-expired'; message: string };

/** The heads among some versions of one address: those no other version names in its `prev` (04 §6.1). */
export function headsOf<T extends Pick<Event, 'id' | 'prev'>>(versions: Iterable<T>): T[] {
  const list = [...versions];
  const replaced = new Set(list.flatMap((v) => v.prev ?? []));
  return list.filter((v) => !replaced.has(v.id));
}

/** What a client shows when it can't merge several heads: the latest `updated`, then the lowest id (04 §6.1). */
export function newest<T extends Pick<Event, 'id' | 'updated'>>(events: T[]): T | undefined {
  return [...events].sort((a, b) => (a.updated !== b.updated ? (a.updated < b.updated ? 1 : -1) : a.id < b.id ? -1 : 1))[0];
}

/** Order two sort values: missing first, then by type, then by value. */
function compareSort(a: Scalar | undefined, b: Scalar | undefined): number {
  if (a === b) return 0;
  if (a === undefined) return -1;
  if (b === undefined) return 1;
  if (typeof a !== typeof b) return typeof a < typeof b ? -1 : 1;
  if (typeof a === 'string') return compareStrings(a, b as string);
  return a < b ? -1 : 1;
}

export class Store {
  readonly now: () => number;
  private readonly events = new Map<string, Event>();
  /** Live versions by address. */
  private readonly addresses = new Map<string, Set<string>>();
  /** Deleted addresses: the latest deletion's `updated`. */
  private readonly tombstones = new Map<string, string>();

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  private versions(address: string): Event[] {
    return [...(this.addresses.get(address) ?? [])].map((id) => this.events.get(id)!);
  }

  heads(address: string): Event[] {
    return headsOf(this.versions(address));
  }

  get(id: string): Event | undefined {
    const e = this.events.get(id);
    return e && !this.isExpired(e) ? e : undefined;
  }

  private isExpired(e: Event): boolean {
    return e.expires !== undefined && e.expires <= timestamp(this.now());
  }

  /** What the key events held here say about one of an author's signing keys (03 §3). */
  keyState(author: string, id: string): KeyState | undefined {
    return resolveKey(author, id, this.versions(formatAddress(author, KEY_KIND, id)));
  }

  /**
   * Validate an event against the author's key events held here (05 §2.1, §3),
   * check that relays take it from its key (03 §5), then store it.
   */
  publish(input: unknown): PutResult {
    let e: Event;
    try {
      e = checkEvent(input);
    } catch (err) {
      // AnkhError's message starts with its code, which the error's own code repeats.
      const message = err instanceof AnkhError ? err.message.slice(err.code.length + 2) : (err as Error).message;
      return { ok: false, code: 'invalid', message };
    }
    if (this.events.has(e.id)) return { ok: true, duplicate: true };
    const keyEvents = e.kind === KEY_KIND ? [] : this.versions(formatAddress(e.author, KEY_KIND, e.key!));
    const v = validateEvent(e, keyEvents);
    if (!v.valid) {
      if (v.code === 'key-missing') return { ok: false, code: 'key-missing', key: e.key!, message: v.reason };
      return { ok: false, code: v.code as 'invalid', message: v.reason };
    }
    if (e.kind !== KEY_KIND) {
      const accepts = acceptsEvent(this.keyState(e.author, e.key!)!, e);
      if (!accepts.ok) return { ok: false, code: accepts.code, message: accepts.reason };
    }
    return this.put(e);
  }

  /** Store an event that is already known to be valid (04 §6.4, §7, §8). */
  put(e: Event): PutResult {
    if (this.events.has(e.id)) return { ok: true, duplicate: true };
    if (this.isExpired(e)) return { ok: false, code: 'expired', message: 'the event has expired' };

    const address = addressOf(e);
    const deletedAt = this.tombstones.get(address);
    if (deletedAt !== undefined && e.updated <= deletedAt) {
      return { ok: false, code: 'deleted', message: 'the address was deleted after this event was made' };
    }

    const prev = e.prev ?? [];
    const replaced = prev.map((id) => this.events.get(id));
    if (replaced.some((r) => r !== undefined && addressOf(r) !== address)) {
      return { ok: false, code: 'invalid', message: 'prev names a version at another address' };
    }
    const missing = prev.filter((_, i) => replaced[i] === undefined);
    if (missing.length > 0) {
      if (deletedAt !== undefined) return { ok: false, code: 'deleted', message: 'the versions it replaces were deleted' };
      return { ok: false, code: 'missing', missing, message: 'publish the versions it replaces first' };
    }
    // Versions of one address share `published`, except two first versions,
    // whose merge keeps the earlier (04 §6.4).
    if (replaced.length > 0 && e.published !== replaced.map((r) => r!.published).sort()[0]) {
      return { ok: false, code: 'invalid', message: 'published must stay the same in every version' };
    }

    if (e.kind === KEY_KIND) {
      if (replaced.some((v) => !canReplaceKeyEvent(e, v!))) {
        return { ok: false, code: 'invalid', message: 'a key must keep its scope and cannot weaken a revocation' };
      }
      const scope = scopeOf(e);
      if (scope && !e.prev && this.addresses.has(address)) this.recheckScope(e, scope);
    }

    this.events.set(e.id, e);
    const set = this.addresses.get(address) ?? new Set();
    set.add(e.id);
    this.addresses.set(address, set);

    if (e.kind === 'deletion') this.applyDeletion(e);
    const result: PutResult = { ok: true };
    const unindexed = unindexedOf(e);
    if (unindexed) result.unindexed = unindexed;
    const forked = this.heads(address).map((h) => h.id).filter((id) => id !== e.id);
    if (forked.length > 0) result.forked = forked.sort();
    return result;
  }

  private recheckScope(key: Event, scope: ScopeRule[]): void {
    // Parents precede children in insertion order. Drop dependent edits too.
    const removed = new Set<string>();
    let deleted = false;
    for (const e of this.events.values()) {
      if (e.author !== key.author || e.kind === KEY_KIND) continue;
      if (!e.prev?.some((id) => removed.has(id)) && (e.key !== key.slot || scopeAllows(scope, e))) continue;
      removed.add(e.id);
      this.events.delete(e.id);
      const address = addressOf(e);
      const versions = this.addresses.get(address)!;
      versions.delete(e.id);
      if (!versions.size) this.addresses.delete(address);
      if (e.kind === 'deletion') deleted = true;
    }
    if (deleted) {
      this.tombstones.clear();
      for (const e of this.events.values()) if (e.kind === 'deletion') this.applyDeletion(e);
    }
  }

  private applyDeletion(d: Event): void {
    for (const address of deletedAddresses(d)) {
      const was = this.tombstones.get(address);
      if (was === undefined || was < d.updated) this.tombstones.set(address, d.updated);
      const set = this.addresses.get(address);
      if (!set) continue;
      for (const id of [...set]) {
        if (this.events.get(id)!.updated <= d.updated) {
          set.delete(id);
          this.events.delete(id);
        }
      }
      if (set.size === 0) this.addresses.delete(address);
    }
  }

  /** The current, unexpired heads matching a filter whose subqueries are resolved. */
  private current(f: Filter): Event[] {
    const out: Event[] = [];
    for (const ids of this.addresses.values()) {
      for (const e of headsOf([...ids].map((id) => this.events.get(id)!))) {
        if (!this.isExpired(e) && matches(e, f)) out.push(e);
      }
    }
    return out;
  }

  /**
   * Answer a query (05 §2.2–2.3). Throws `invalid:` for a malformed query and
   * `unsupported:` for one over the limits. This store can answer any query;
   * a relay also refuses what its indexes can't serve (05 §2.4).
   */
  query(input: unknown, limits: QueryLimits = DEFAULT_LIMITS): Event[] {
    const q = checkQuery(input, limits);
    const where = resolveSubqueries(q.where, (f) => this.current(f), limits);
    const all = q.versions === 'all';
    const [field, dir] = Object.entries(q.sort ?? { [all ? 'updated' : 'published']: -1 })[0]!;

    let found = all ? [...this.events.values()].filter((e) => !this.isExpired(e) && matches(e, where)) : this.current(where);
    // Sorting on a body path considers only events that index it exact (05 §2.2).
    if (field.startsWith('body.')) found = found.filter((e) => indexes(e, field.slice('body.'.length), 'exact'));
    const search = where.$text as string | undefined;
    return found
      .map((e) => ({ e, v: field === SCORE ? textScore(e, search!) : sortValue(e, field) }))
      .sort((a, b) => dir * compareSort(a.v, b.v) || (a.e.id < b.e.id ? -1 : 1))
      .slice(0, q.limit ?? Infinity)
      .map(({ e }) => e);
  }

  /**
   * Count what a query matches (05 §2.6): addresses with a matching head, so
   * a forked address counts once, or with `versions: "all"`, versions.
   */
  count(input: unknown, limits: QueryLimits = DEFAULT_LIMITS): number {
    const q = checkCountQuery(input, limits);
    const where = resolveSubqueries(q.where, (f) => this.current(f), limits);
    if (q.versions === 'all') return [...this.events.values()].filter((e) => !this.isExpired(e) && matches(e, where)).length;
    return new Set(this.current(where).map(addressOf)).size;
  }

  /**
   * HyperLogLog registers for a count (05 §2.7): each address the count
   * counts, hashed with the query. Only for `versions: "heads"`.
   */
  hll(input: unknown, limits: QueryLimits = DEFAULT_LIMITS): Uint8Array {
    const q = checkCountQuery(input, limits);
    if (q.versions === 'all') fail('invalid', 'hll counts addresses, so not with versions: "all"');
    const where = resolveSubqueries(q.where, (f) => this.current(f), limits);
    const registers = hllNew();
    for (const address of new Set(this.current(where).map(addressOf))) hllAdd(registers, q, address);
    return registers;
  }
}

// 04 §5–8, 05 §2, §6 and 11 §6: kinds, storing versions, conflicts,
// expiration, deletion, spaces, queries and counts.
//
// An in-memory store with the rules a relay (or a client's local database)
// follows. It learns kinds from `def` records, and has the core kinds built in.
// `put` stores records that have already been validated (04 §2); `publish`
// validates and stores in one step.

import { MULTICODEC_NAME, parseKey } from './algs.ts';
import { AnkhError, fail, timestamp } from './codec.ts';
import { hllAdd, hllNew } from './hll.ts';
import { formatAddress, parseSpace } from './address.ts';
import { addressOf, checkEnvelope, deletedTargets, isAddressable, timeOf, type AnkhRecord } from './record.ts';
import { acceptsRecord, canReplaceKeyRecord, resolveKey, type KeyState } from './keys.ts';
import {
  checkDefinition,
  CORE_DEFINITIONS,
  DEF_KIND,
  DELETION_KIND,
  INDEX_MODES,
  isDeletable,
  isStored,
  KEY_KIND,
  kindOf,
  MEMBER_KIND,
  REMOVAL_KIND,
  SPACE_KIND,
  unindexedOf,
  type Definition,
  type IndexMap,
} from './kinds.ts';
import {
  checkCountQuery,
  checkQuery,
  compareStrings,
  CORE_META,
  DEFAULT_LIMITS,
  indexes,
  matches,
  project,
  recordMeta,
  resolveSubqueries,
  SCORE,
  sortValue,
  textScore,
  type Answer,
  type Filter,
  type MetaFields,
  type MetaOf,
  type Query,
  type QueryLimits,
  type Scalar,
} from './query.ts';
import { validateRecord } from './validate.ts';
import { workOf } from './work.ts';

/** A record the store has: just stored, or already there. */
export type Stored = { ok: true; duplicate?: boolean; unindexed?: Record<string, string[]>; forked?: string[] };

export type PutResult =
  /**
   * `unindexed` is what the store leaves out of the indexes a `def` record's
   * kind asks for (05 §2.4). `forked` lists the address's other heads, when
   * the record didn't replace them all (04 §6.1).
   */
  | { ok: true; duplicate?: boolean; unindexed?: Record<string, string[]>; forked?: string[] }
  /** A record of a kind that isn't stored (04 §7): valid, and passed on, but not kept. */
  | { ok: true; stored: false }
  | { ok: false; code: 'missing'; missing: string[]; message: string }
  | { ok: false; code: 'key-missing'; key: string; message: string }
  | { ok: false; code: 'kind-missing'; kind: string; message: string }
  | { ok: false; code: 'work-required'; work: number; message: string }
  | { ok: false; code: 'space-missing'; space: string; message: string }
  | { ok: false; code: 'deleted' | 'expired' | 'future' | 'invalid' | 'key-revoked' | 'key-expired' | 'restricted'; message: string };

/** Who may act in a space (11 §3): its owner, or a member in a role. */
export type SpaceRole = 'owner' | 'reader' | 'writer' | 'moderator';

/** 11 §1: a space record's settings, with their defaults. */
export function spaceSettings(e: Pick<AnkhRecord, 'body'>): { read: 'members' | 'anyone'; discoverable: boolean; relays: string[] } {
  const read = (e.body.read as 'members' | 'anyone' | undefined) ?? 'members';
  return { read, discoverable: read === 'anyone' || e.body.discoverable === true, relays: e.body.relays as string[] };
}

/** Who deleted a record by id: its author, in a space or outside every space (04 §8, 11 §2). */
const deleter = (author: string, space: string | undefined) => `${author} ${space ?? ''}`;

/** The heads among some versions of one address: those no other version names in its `prev` (04 §6.1). */
export function headsOf<T extends Pick<AnkhRecord, 'id' | 'prev'>>(versions: Iterable<T>): T[] {
  const list = [...versions];
  const replaced = new Set(list.flatMap((v) => v.prev ?? []));
  return list.filter((v) => !replaced.has(v.id));
}

/** What a client shows when it can't merge several heads: the latest `updated`, then the lowest id (04 §6.1). */
export function newest<T extends Pick<AnkhRecord, 'id' | 'published' | 'updated'>>(records: T[]): T | undefined {
  return [...records].sort((a, b) => (timeOf(a) !== timeOf(b) ? (timeOf(a) < timeOf(b) ? 1 : -1) : a.id < b.id ? -1 : 1))[0];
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


/** 05 §2.1: how far after the relay's clock a record's time may be, in milliseconds. */
export const MAX_FUTURE_MS = 10 * 60 * 1000;

export interface StoreOptions {
  /** The index modes the store supports (05 §2.4, §5). `exact` always; all three by default. */
  indexModes?: readonly string[];
  /**
   * The work the store asks of records (04 §1.3, 05 §5): `default` bits of
   * every record, and of those of the kinds in `kinds`, the number given.
   */
  work?: WorkRequirement;
}

/** What a relay asks in work, as its information document gives it (05 §5). */
export interface WorkRequirement {
  default?: number;
  kinds?: Record<string, number>;
}

export class Store {
  readonly now: () => number;
  readonly indexModes: readonly string[];
  readonly work: WorkRequirement;
  /** The `meta` fields the store gives (05 §2.2, §5): every core one. */
  readonly meta: MetaFields = CORE_META;
  private readonly records = new Map<string, AnkhRecord>();
  /** When the store took each record it holds: its `meta.received` (05 §2.2). */
  private readonly received = new Map<string, string>();
  /** Live versions by address. */
  private readonly addresses = new Map<string, Set<string>>();
  /** Deleted addresses: the latest deletion's `published`. */
  private readonly tombstones = new Map<string, string>();
  /** Ids deleted, with the authors whose deletions named them, and their spaces (04 §8). */
  private readonly deletedIds = new Map<string, Set<string>>();
  /** Ids removed, with the spaces whose removals named them (11 §4). */
  private readonly removedIds = new Map<string, Set<string>>();
  /** The kinds the store knows: the core kinds, and those of valid `def` records (05 §6). */
  private readonly definitions = new Map<string, Definition>(CORE_DEFINITIONS.map((d) => [kindOf(d), d]));
  /** What each kind indexes, as far as the store supports its modes. */
  private readonly indexMaps = new Map<string, IndexMap>();

  constructor(now: () => number = () => Date.now(), options: StoreOptions = {}) {
    this.now = now;
    this.indexModes = options.indexModes ?? INDEX_MODES;
    this.work = options.work ?? {};
  }

  /** The definition of a kind, if the store knows it. */
  definition(kind: string): Definition | undefined {
    return this.definitions.get(kind);
  }

  /** What a record's kind indexes, in the modes this store supports. */
  readonly indexOf = (e: Pick<AnkhRecord, 'kind'>): IndexMap => {
    let m = this.indexMaps.get(e.kind);
    if (m) return m;
    const d = this.definitions.get(e.kind);
    if (!d) return new Map();
    m = new Map([...checkDefinition(d)].map(([path, modes]) => [path, modes.filter((x) => this.indexModes.includes(x))] as const).filter(([, modes]) => modes.length > 0));
    this.indexMaps.set(e.kind, m);
    return m;
  };

  private versions(address: string): AnkhRecord[] {
    return [...(this.addresses.get(address) ?? [])].map((id) => this.records.get(id)!);
  }

  heads(address: string): AnkhRecord[] {
    return headsOf(this.versions(address));
  }

  get(id: string): AnkhRecord | undefined {
    const e = this.records.get(id);
    return e && !this.isExpired(e) ? e : undefined;
  }

  private isExpired(e: AnkhRecord): boolean {
    return e.expires !== undefined && e.expires <= timestamp(this.now());
  }

  /** What the key records held here say about one of an author's signing keys (03 §3). */
  keyState(author: string, id: string): KeyState | undefined {
    return resolveKey(author, id, this.versions(formatAddress(author, KEY_KIND, id)));
  }

  /** The current version of a space's record, or undefined if the store doesn't have the space (11 §1, §5). */
  spaceRecord(space: string): AnkhRecord | undefined {
    return newest(this.heads(space).filter((e) => !this.isExpired(e)));
  }

  /** What an identity may do in a space (11 §3), or undefined if nothing, or the store doesn't have the space. */
  roleIn(space: string, who: string | undefined): SpaceRole | undefined {
    const owner = parseSpace(space)?.owner;
    if (who === undefined || owner === undefined || !this.spaceRecord(space)) return undefined;
    if (who === owner) return 'owner';
    const member = newest(this.heads(formatAddress(owner, MEMBER_KIND, who, space)).filter((e) => !this.isExpired(e)));
    return member && (member.body.role as SpaceRole);
  }

  /** 11 §6: whether an identity, or anyone if undefined, may read a space. */
  canRead(space: string, who: string | undefined): boolean {
    const e = this.spaceRecord(space);
    return e !== undefined && (spaceSettings(e).read === 'anyone' || this.roleIn(space, who) !== undefined);
  }

  /** 11 §6: whether an identity, or anyone if undefined, may see that a space exists. */
  canSee(space: string, who: string | undefined): boolean {
    const e = this.spaceRecord(space);
    return e !== undefined && (spaceSettings(e).discoverable || this.canRead(space, who));
  }

  /** 11 §6.2–6.3: whether a record can be served to an identity, or to anyone if undefined. */
  private visible(e: AnkhRecord, viewer: string | undefined): boolean {
    if (e.space === undefined || this.canRead(e.space, viewer)) return true;
    // A discoverable space's record can be read by anyone; nothing else in it can.
    return e.kind === SPACE_KIND && this.canSee(e.space, viewer);
  }

  /**
   * 11 §6.1: whether the request may see the space a record is in, and its
   * author may publish there. Someone who may not see the space gets the
   * same answer as for a space the store doesn't have.
   */
  private checkSpace(e: AnkhRecord & { space: string }, viewer: string | undefined): PutResult | undefined {
    const missing: PutResult = { ok: false, code: 'space-missing', space: e.space, message: 'publish the space record first' };
    // A deletion needs no role, and its author may send it whatever they may see (11 §6.1).
    if (e.kind === DELETION_KIND) return viewer === e.author || this.canSee(e.space, viewer) ? undefined : missing;
    const held = this.spaceRecord(e.space) !== undefined;
    // The space record is a space's first record, and needs nothing before it.
    if (e.kind === SPACE_KIND && !held) return undefined;
    if (!held || !this.canSee(e.space, viewer)) return missing;
    const role = this.roleIn(e.space, e.author);
    const may = e.kind === REMOVAL_KIND ? role === 'owner' || role === 'moderator' : role !== undefined && role !== 'reader';
    return may ? undefined : { ok: false, code: 'restricted', message: 'the author may not do this in the space' };
  }

  /**
   * Validate a record against the kinds and the author's key records held
   * here (05 §2.1, §3, §6), check that relays take it from its key (03 §5),
   * and, in a space, that the request may see the space and the author may
   * publish there (11 §6.1), then store it. `viewer` is who the request is
   * authenticated as, if anyone (05 §4).
   */
  publish(input: unknown, viewer?: string): PutResult {
    let e: AnkhRecord;
    try {
      e = checkEnvelope(input);
    } catch (err) {
      // AnkhError's message starts with its code, which the error's own code repeats.
      const message = err instanceof AnkhError ? err.message.slice(err.code.length + 2) : (err as Error).message;
      return { ok: false, code: 'invalid', message };
    }
    // In a space, whether the relay has the record is told only to those who may see the space (11 §6.1).
    if (this.records.has(e.id) && e.space === undefined) return { ok: true, duplicate: true };
    const keyRecords = e.kind === KEY_KIND ? [] : this.versions(formatAddress(e.author, KEY_KIND, e.key));
    const v = validateRecord(e, keyRecords, (k) => this.definitions.get(k));
    if (!v.valid) {
      if (v.code === 'kind-missing') return { ok: false, code: 'kind-missing', kind: v.kind ?? e.kind, message: 'publish the kind\'s definition first' };
      if (v.code === 'key-missing') return { ok: false, code: 'key-missing', key: e.key, message: 'publish the key record first' };
      const message = v.reason.startsWith('invalid: ') ? v.reason.slice('invalid: '.length) : v.reason;
      return { ok: false, code: 'invalid', message };
    }
    if (e.kind === KEY_KIND) {
      for (const id of e.prev ?? []) {
        const replaced = this.records.get(id);
        if (replaced && !canReplaceKeyRecord(e, replaced)) {
          return { ok: false, code: 'invalid', message: 'a revoked key stays revoked, and compromised stays compromised' };
        }
      }
    } else {
      const accepts = acceptsRecord(this.keyState(e.author, e.key)!, e);
      if (!accepts.ok) return { ok: false, code: accepts.code, message: accepts.reason };
    }
    if (timeOf(e) > timestamp(this.now() + MAX_FUTURE_MS)) {
      return { ok: false, code: 'future', message: 'the record is dated more than ten minutes from now' };
    }
    const work = this.workFor(e.kind);
    if (workOf(e.id) < work) return { ok: false, code: 'work-required', work, message: `this relay asks for ${work} bits of work` };
    if (e.space !== undefined) {
      const refused = this.checkSpace(e as AnkhRecord & { space: string }, viewer);
      if (refused) return refused;
    }
    const result = this.put(e);
    // The heads of an address in a space are for those who may read it (11 §6.2).
    if (result.ok && 'forked' in result && e.space !== undefined && !this.canRead(e.space, viewer)) delete result.forked;
    return result;
  }

  /** The bits of work the store asks of a record of a kind (05 §5). */
  workFor(kind: string): number {
    return this.work.kinds?.[kind] ?? this.work.default ?? 0;
  }

  /** Can deletions remove this record? Not if its kind says it isn't deletable (04 §8). */
  private deletable(e: Pick<AnkhRecord, 'kind'>): boolean {
    const d = this.definitions.get(e.kind);
    return d === undefined || isDeletable(d);
  }

  /** Store a record that is already known to be valid (04 §6.4, §7, §8). */
  put(e: AnkhRecord): PutResult {
    if (this.records.has(e.id)) return { ok: true, duplicate: true };
    const d = this.definitions.get(e.kind);
    // A kind that isn't stored is passed to live subscribers only; this store has none to pass it to (04 §7, 05 §2.5).
    if (d && !isStored(d)) return { ok: true, stored: false };
    if (this.isExpired(e)) return { ok: false, code: 'expired', message: 'the record has expired' };
    if (!isAddressable(e) && this.deletable(e)) {
      const deleted = this.deletedIds.get(e.id)?.has(deleter(e.author, e.space));
      const removed = e.space !== undefined && this.removedIds.get(e.id)?.has(e.space);
      if (deleted || removed) return { ok: false, code: 'deleted', message: 'the record was deleted' };
    }
    if (!isAddressable(e)) {
      this.keep(e);
      return this.stored(e);
    }

    const address = addressOf(e);
    const deletedAt = this.tombstones.get(address);
    if (deletedAt !== undefined && e.updated <= deletedAt) {
      return { ok: false, code: 'deleted', message: 'the address was deleted after this record was made' };
    }

    const prev = e.prev ?? [];
    const replaced = prev.map((id) => this.records.get(id));
    if (replaced.some((r) => r !== undefined && (!isAddressable(r) || addressOf(r) !== address))) {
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

    this.keep(e);
    const set = this.addresses.get(address) ?? new Set();
    set.add(e.id);
    this.addresses.set(address, set);
    const result = this.stored(e);
    const forked = this.heads(address).map((h) => h.id).filter((id) => id !== e.id);
    if (forked.length > 0 && result.ok) result.forked = forked.sort();
    return result;
  }

  private keep(e: AnkhRecord): void {
    this.records.set(e.id, e);
    this.received.set(e.id, timestamp(this.now()));
  }

  /**
   * A record's `meta` values (05 §2.2): those read from the record, the
   * algorithm of the key that signed it, from its key record or, in a key
   * record, the root it names, and when the store took it.
   */
  readonly metaOf: MetaOf = (e, name) => {
    if (name === 'alg') {
      const key = e.kind === KEY_KIND ? e.key : this.keyState(e.author, e.key)?.key;
      return key === undefined ? undefined : MULTICODEC_NAME[parseKey(key).alg];
    }
    if (name === 'received') return this.received.get(e.id);
    return recordMeta(e, name);
  };

  /** What follows storing a record: learning its kind, or applying its deletion. */
  private stored(e: AnkhRecord): Stored {
    const result: Stored = { ok: true };
    if (e.kind === DEF_KIND) {
      const d = e.body as unknown as Definition;
      const kind = kindOf(d);
      if (!this.definitions.has(kind)) this.definitions.set(kind, d);
      const unindexed = unindexedOf(d, this.indexModes);
      if (unindexed) result.unindexed = unindexed;
    }
    if (e.kind === DELETION_KIND) this.applyDeletion(e);
    if (e.kind === REMOVAL_KIND) this.applyRemoval(e);
    return result;
  }

  /** Remove what a deletion names, and keep it as a tombstone (04 §8). */
  private applyDeletion(d: AnkhRecord): void {
    const { ids, addresses } = deletedTargets(d);
    for (const id of ids) {
      const by = this.deletedIds.get(id) ?? new Set();
      by.add(deleter(d.author, d.space));
      this.deletedIds.set(id, by);
      const e = this.records.get(id);
      // An id names a regular record of the deletion's author, in its space, and never a deletion.
      if (e && !isAddressable(e) && e.author === d.author && e.space === d.space && this.deletable(e)) this.drop(e);
    }
    this.removeAddresses(addresses, d.published);
  }

  /** Remove what a removal names from its space, and keep it as a tombstone (11 §4). */
  private applyRemoval(r: AnkhRecord): void {
    const { ids, addresses } = deletedTargets(r);
    for (const id of ids) {
      const spaces = this.removedIds.get(id) ?? new Set();
      spaces.add(r.space!);
      this.removedIds.set(id, spaces);
      const e = this.records.get(id);
      // An id names a regular record in the removal's space, by anyone, and never a deletion or removal.
      if (e && !isAddressable(e) && e.space === r.space && this.deletable(e)) this.drop(e);
    }
    this.removeAddresses(addresses, r.published);
  }

  /** Remove the versions at each address made no later than `time`, and remember the addresses as deleted. */
  private removeAddresses(addresses: string[], time: string): void {
    for (const address of addresses) {
      const was = this.tombstones.get(address);
      if (was === undefined || was < time) this.tombstones.set(address, time);
      const set = this.addresses.get(address);
      if (!set) continue;
      for (const id of [...set]) {
        if (this.records.get(id)!.updated! <= time) {
          set.delete(id);
          this.records.delete(id);
          this.received.delete(id);
        }
      }
      if (set.size === 0) {
        this.addresses.delete(address);
        // A deleted space takes everything in it along, but its deletions and removals (11 §5).
        if (parseSpace(address)) this.dropSpace(address);
      }
    }
  }

  private drop(e: AnkhRecord): void {
    this.records.delete(e.id);
    this.received.delete(e.id);
    if (!isAddressable(e)) return;
    const address = addressOf(e);
    const set = this.addresses.get(address);
    set?.delete(e.id);
    if (set?.size === 0) this.addresses.delete(address);
  }

  private dropSpace(space: string): void {
    for (const e of [...this.records.values()]) {
      if (e.space === space && e.kind !== DELETION_KIND && e.kind !== REMOVAL_KIND) this.drop(e);
    }
  }

  /**
   * The current, unexpired records matching a filter whose subqueries are
   * resolved, regular records and heads, among those `viewer` (anyone, if
   * undefined) may read (11 §6.2).
   */
  private current(f: Filter, viewer: string | undefined): AnkhRecord[] {
    const out: AnkhRecord[] = [];
    const take = (e: AnkhRecord) => {
      if (!this.isExpired(e) && matches(e, f, this.indexOf(e), this.metaOf) && this.visible(e, viewer)) out.push(e);
    };
    for (const e of this.records.values()) if (!isAddressable(e)) take(e);
    for (const ids of this.addresses.values()) for (const e of headsOf([...ids].map((id) => this.records.get(id)!))) take(e);
    return out;
  }

  private every(f: Filter, viewer: string | undefined): AnkhRecord[] {
    return [...this.records.values()].filter((e) => !this.isExpired(e) && matches(e, f, this.indexOf(e), this.metaOf) && this.visible(e, viewer));
  }

  /**
   * The records a query matches, whole, in its order (05 §2.2–2.3), with the
   * `meta` values for them: the store's, and `score` with `$text`.
   */
  private run(input: unknown, limits: QueryLimits, viewer: string | undefined): { q: Query; records: AnkhRecord[]; meta: MetaOf } {
    const q = checkQuery(input, limits, this.meta);
    const where = resolveSubqueries(q.where, (f) => this.current(f, viewer), limits, this.metaOf);
    const search = where.$text as string | undefined;
    const meta: MetaOf = (e, name) => (name === 'score' ? (search === undefined ? undefined : textScore(e, this.indexOf(e), search)) : this.metaOf(e, name));
    const all = q.versions === 'all';
    const [field, dir] = Object.entries(q.sort ?? { [all ? 'updated' : 'published']: -1 })[0]!;

    let found = all ? this.every(where, viewer) : this.current(where, viewer);
    // Sorting on a body path considers only records whose kinds index it exact (05 §2.2).
    if (field.startsWith('body.')) found = found.filter((e) => indexes(this.indexOf(e), field.slice('body.'.length), 'exact'));
    const records = found
      .map((e) => ({ e, v: field === SCORE ? meta(e, 'score') : sortValue(e, field, meta) }))
      .sort((a, b) => dir * compareSort(a.v, b.v) || (a.e.id < b.e.id ? -1 : 1))
      .slice(0, q.limit ?? Infinity)
      .map(({ e }) => e);
    return { q, records, meta };
  }

  /**
   * The records a query matches, whole, in its order (05 §2.2–2.3), whatever
   * its `fields`. Throws `invalid:` for a malformed query and `unsupported:`
   * for one over the limits. This store can answer any query; a relay also
   * refuses what its indexes can't serve (05 §2.4). `viewer` is who the
   * request is authenticated as, if anyone, which decides what it may read
   * in spaces (11 §6.2).
   */
  query(input: unknown, limits: QueryLimits = DEFAULT_LIMITS, viewer?: string): AnkhRecord[] {
    return this.run(input, limits, viewer).records;
  }

  /**
   * What a relay sends for a query (05 §2.2): its records, in order, shaped
   * by its `fields`, with the `meta` values they ask for.
   */
  answer(input: unknown, limits: QueryLimits = DEFAULT_LIMITS, viewer?: string): Answer[] {
    const { q, records, meta } = this.run(input, limits, viewer);
    return records.map((e) => project(e, q.fields, meta));
  }

  /** What a count counts (05 §2.6, §2.7): an addressable record's address, or a regular record's id. */
  private items(where: Filter, viewer: string | undefined): Set<string> {
    return new Set(this.current(where, viewer).map((e) => (isAddressable(e) ? addressOf(e) : e.id)));
  }

  /**
   * Count what a query matches (05 §2.6): regular records, and addresses with
   * a matching head, so a forked address counts once; or with
   * `versions: "all"`, records, every version counted.
   */
  count(input: unknown, limits: QueryLimits = DEFAULT_LIMITS, viewer?: string): number {
    const q = checkCountQuery(input, limits, this.meta);
    const where = resolveSubqueries(q.where, (f) => this.current(f, viewer), limits, this.metaOf);
    if (q.versions === 'all') return this.every(where, viewer).length;
    return this.items(where, viewer).size;
  }

  /**
   * HyperLogLog registers for a count (05 §2.7): each address or regular
   * record's id the count counts, hashed with the query. Only for
   * `versions: "heads"`.
   */
  hll(input: unknown, limits: QueryLimits = DEFAULT_LIMITS, viewer?: string): Uint8Array {
    const q = checkCountQuery(input, limits, this.meta);
    if (q.versions === 'all') fail('invalid', 'hll counts addresses and regular records, so not with versions: "all"');
    const where = resolveSubqueries(q.where, (f) => this.current(f, viewer), limits, this.metaOf);
    const registers = hllNew();
    for (const item of this.items(where, viewer)) hllAdd(registers, q, item);
    return registers;
  }
}

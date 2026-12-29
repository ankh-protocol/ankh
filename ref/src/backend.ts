// Where a Store keeps what it holds. The rules for storing, deleting and
// reading records (04, 08, 12 §6) are the Store's; a backend only
// keeps records and the few facts the rules need, and finds candidates for a
// query, which the Store checks one by one. `MemoryBackend` keeps everything
// in maps; a relay keeps it in a database (see relay/).

import { addressOf, isAddressable, type AnkhRecord } from './record.ts';
import { compareStrings, type Filter, type Scalar } from './query.ts';
import type { Counted } from './counts.ts';
import type { ExpiringEntry } from './splits.ts';
import type { Entry } from './sync.ts';
import { stepOf, type Definition, type IndexMap } from './kinds.ts';
import { withProof, type Proof } from './work.ts';

/** A record as a backend holds it, with its place in the order the store took them: its `meta.seq` (02 §4.2). */
export interface Row {
  record: AnkhRecord;
  seq: number;
  /** How well it matches a `$text` search, as the backend's own search ranks it, if it does: its `meta.score` (02 §4.7). */
  score?: number;
}

/** A row a sorted scan read and passed over, as the filter doesn't match it, without its record: where it is in the query's order. */
export interface Passed {
  passed: Position;
}

/** What a store gives a record when it takes it (02 §4.2, §4.3): its `meta.seq` and `meta.received`. */
export interface Arrival {
  seq: number;
  received: string;
}

/** Where a page ends: the last record's sort value, and its id, which breaks ties (08 §5). */
export interface Position {
  value: Scalar | undefined;
  id: string;
}

export interface ScanOptions {
  /** The filter, its subqueries already replaced by the sets they produce. */
  where: Filter;
  versions: 'current' | 'all';
  /** A field to sort by, and its direction. Ties go by id, in the same direction (08 §5). */
  sort: string;
  dir: 1 | -1;
  /** Start after this position, in a sorted scan. */
  after?: Position;
  /** Records that expire at or before this time may be left out. */
  now: string;
}

/**
 * Candidates for a query: every record the filter matches, and perhaps others,
 * which the Store checks. `sorted` means they come in the query's order from
 * `after` on, so the Store can stop reading after a page; otherwise they come
 * in any order, and the Store reads them all and sorts them itself. A backend
 * that passes over many rows says so of each, so that the Store can stop there.
 */
export interface Scan {
  rows: Iterable<Row | Passed>;
  sorted: boolean;
}

export interface Backend {
  /** A record by id, expired or not. */
  get(id: string): Row | undefined;
  /** What a record was given when it was taken. */
  arrival(id: string): Arrival | undefined;
  /** Optionally, a record's work by an algorithm, in bits (02 §7), kept as it takes long to work out. Undefined if it isn't. */
  work?(id: string, alg: string): number | undefined;
  /** Every version held at an address. */
  versions(address: string): AnkhRecord[];
  /**
   * Keep a record. Its `seq` is higher than every one before it. `index` is
   * what its kind indexes, as far as the store supports its modes (08 §13),
   * and `indexed` the part of its body that its kind's types name (03 §7),
   * where the values to index are. `deletes` is
   * what it deletes: its `meta.deletes` (02 §4.6). `deleters` is who may
   * delete it besides its author (03 §3.6), by whom `involving` finds it.
   * `step` is how far its kind's ratchet is (04 §1), which decides which
   * version is current before `updated` does.
   */
  insert(e: AnkhRecord, arrival: Arrival, index: IndexMap, indexed: Record<string, unknown>, deletes: readonly string[], deleters: readonly string[], step: number): void;
  /** Give a record it holds another proof by an algorithm, which gives it this much work (02 §7). Nothing else of it changes. */
  setProof(id: string, alg: string, proof: Proof, bits: number): void;
  delete(id: string): void;
  /** Delete everything in a space but the records that delete others (12 §5). */
  deleteSpace(space: string): void;
  /**
   * Every version of the records an identity wrote, or may delete as one of
   * their `deleters`, in spaces or not, with `published` no later than
   * `until`. The Store may delete each as it comes.
   */
  involving(who: string, until: string): Iterable<AnkhRecord>;
  /** When an address, or an identity's records, under a name the Store gives them, were last deleted: the `published` of the latest deletion. */
  tombstone(name: string): string | undefined;
  setTombstone(name: string, time: string): void;
  /** Whether a deletion by `by` (its author and space) named this id (04 §5). */
  isDeleted(id: string, by: string): boolean;
  addDeleted(id: string, by: string): void;
  /** Whether a deletion by this space's owner or a moderator named this id (12 §4). */
  isRemoved(id: string, space: string): boolean;
  addRemoved(id: string, space: string): void;
  /** Kinds learned from their definitions (07 §2, §4). */
  definition(kind: string): Definition | undefined;
  addDefinition(kind: string, d: Definition): void;
  scan(o: ScanOptions): Scan;
  /**
   * Optionally, count what a filter (its subqueries resolved) matches without
   * the Store reading the records, when the backend can decide the filter
   * exactly (08 §11), and which of them expire. Undefined when it can't, and
   * the Store reads the records.
   */
  count?(o: { where: Filter; versions: 'current' | 'all'; now: string }): Counted | undefined;
  /** Optionally, count the authors of what a filter matches, but for nobody (08 §11). As for `count`, undefined when the backend can't decide the filter exactly. */
  countAuthors?(o: { where: Filter; versions: 'current' | 'all'; now: string }): number | undefined;
  /**
   * Optionally, the id, `updated` and kind of all that a filter (its
   * subqueries resolved) matches, by `updated` and then id, without the Store
   * reading the records, for a count with `split` (08 §11.1). As for `count`,
   * undefined when the backend can't decide the filter exactly. With `after`
   * and `upto`, only those after one entry, and up to and with another. With
   * `limit`, only the first so many, or all if it would read as much anyway.
   */
  entries?(o: { where: Filter; versions: 'current' | 'all'; now: string; after?: Entry; upto?: Entry; limit?: number }): (ExpiringEntry & { kind: string })[] | undefined;
  /** The records held that were taken by a time, in milliseconds, in the order taken, as their `seq` has it (02 §4.2). The Store may delete them as they come. */
  arrivedBy(time: number): Iterable<Row>;
  /** The highest `seq` it was ever given, even if that record is gone, or 0. */
  lastSeq(): number;
  /** Run `fn` so that what it writes is kept all together or not at all. */
  transaction<T>(fn: () => T): T;
}

/** Order two sort values: missing first, then by type, then by value. */
export function compareSort(a: Scalar | undefined, b: Scalar | undefined): number {
  if (a === b) return 0;
  if (a === undefined) return -1;
  if (b === undefined) return 1;
  if (typeof a !== typeof b) return typeof a < typeof b ? -1 : 1;
  if (typeof a === 'string') return compareStrings(a, b as string);
  return a < b ? -1 : 1;
}

/** Order two positions in a query's direction: by value, then by id (08 §5). */
export function comparePositions(a: Position, b: Position, dir: 1 | -1): number {
  return dir * (compareSort(a.value, b.value) || compareStrings(a.id, b.id));
}

/**
 * The current version among some versions of one address, of a kind defined by
 * `d`: the furthest along its ratchet, if it has one, then the latest
 * `updated`, then the id that sorts first (04 §1).
 */
export function currentOf<T extends Version>(versions: Iterable<T>, d: Definition | undefined): T | undefined {
  let best: T | undefined;
  for (const v of versions) if (best === undefined || isAhead(v, best, d)) best = v;
  return best;
}

type Version = Pick<AnkhRecord, 'id' | 'published' | 'updated' | 'body'>;

/** Is version `a` current rather than `b` (04 §1)? */
export function isAhead(a: Version, b: Version, d: Definition | undefined): boolean {
  const steps = d === undefined ? 0 : stepOf(d, a.body) - stepOf(d, b.body);
  return steps !== 0 ? steps > 0 : isLater(a, b);
}

/**
 * Does a version fail to replace the one its request says (07 §2.1)? When
 * another is current, or it wouldn't become current itself. Never without `replaces`.
 */
export function conflicts(before: AnkhRecord, e: AnkhRecord, d: Definition | undefined, replaces: string | null | undefined): boolean {
  return replaces !== undefined && (before.id !== replaces || isAhead(before, e, d));
}

/** The refusal of a version whose request conflicts with the current one, `before`. */
export function conflict(before: AnkhRecord) {
  return { ok: false as const, code: 'conflict' as const, current: before.id, message: 'the current version isn\'t the one this replaces, or is dated after it' };
}

function isLater(a: Version, b: Version): boolean {
  const ta = a.updated ?? a.published;
  const tb = b.updated ?? b.published;
  return ta !== tb ? ta > tb : compareStrings(a.id, b.id) < 0;
}

/** Everything in maps. It reads every record for every query, which is fine for tests and clients' own copies. */
export class MemoryBackend implements Backend {
  private readonly records = new Map<string, Row>();
  private readonly arrivals = new Map<string, Arrival>();
  /** Versions by address. */
  private readonly addresses = new Map<string, Set<string>>();
  private readonly tombstones = new Map<string, string>();
  private readonly deleted = new Set<string>();
  private readonly removed = new Set<string>();
  /** The ids of the records held that delete others. */
  private readonly deletions = new Set<string>();
  /** Who may delete each record held besides its author, if anyone. */
  private readonly deleters = new Map<string, readonly string[]>();
  /** How far along their kinds' ratchets records are, if at all (04 §1). */
  private readonly steps = new Map<string, number>();
  private readonly definitions = new Map<string, Definition>();
  private seq = 0;

  get(id: string): Row | undefined {
    return this.records.get(id);
  }

  arrival(id: string): Arrival | undefined {
    return this.arrivals.get(id);
  }

  versions(address: string): AnkhRecord[] {
    return [...(this.addresses.get(address) ?? [])].map((id) => this.records.get(id)!.record);
  }

  insert(e: AnkhRecord, arrival: Arrival, _index?: IndexMap, _indexed?: Record<string, unknown>, deletes: readonly string[] = [], deleters: readonly string[] = [], step = 0): void {
    if (step > 0) this.steps.set(e.id, step);
    if (deleters.length > 0) this.deleters.set(e.id, deleters);
    if (deletes.length > 0) this.deletions.add(e.id);
    this.records.set(e.id, { record: e, seq: arrival.seq });
    this.arrivals.set(e.id, arrival);
    this.seq = arrival.seq;
    if (!isAddressable(e)) return;
    const address = addressOf(e);
    const set = this.addresses.get(address) ?? new Set();
    set.add(e.id);
    this.addresses.set(address, set);
  }

  setProof(id: string, alg: string, proof: Proof): void {
    const row = this.records.get(id);
    if (row) this.records.set(id, { ...row, record: withProof(row.record, alg, proof) });
  }

  delete(id: string): void {
    const row = this.records.get(id);
    if (!row) return;
    this.records.delete(id);
    this.arrivals.delete(id);
    this.deletions.delete(id);
    this.deleters.delete(id);
    this.steps.delete(id);
    if (!isAddressable(row.record)) return;
    const address = addressOf(row.record);
    const set = this.addresses.get(address);
    set?.delete(id);
    if (set?.size === 0) this.addresses.delete(address);
  }

  deleteSpace(space: string): void {
    for (const { record: e } of [...this.records.values()]) {
      if (e.space === space && !this.deletions.has(e.id)) this.delete(e.id);
    }
  }

  *involving(who: string, until: string): Iterable<AnkhRecord> {
    for (const { record: e } of [...this.records.values()]) {
      if (e.published <= until && (e.author === who || this.deleters.get(e.id)?.includes(who))) yield e;
    }
  }

  tombstone(name: string): string | undefined {
    return this.tombstones.get(name);
  }

  setTombstone(name: string, time: string): void {
    this.tombstones.set(name, time);
  }

  isDeleted(id: string, by: string): boolean {
    return this.deleted.has(`${id} ${by}`);
  }

  addDeleted(id: string, by: string): void {
    this.deleted.add(`${id} ${by}`);
  }

  isRemoved(id: string, space: string): boolean {
    return this.removed.has(`${id} ${space}`);
  }

  addRemoved(id: string, space: string): void {
    this.removed.add(`${id} ${space}`);
  }

  definition(kind: string): Definition | undefined {
    return this.definitions.get(kind);
  }

  addDefinition(kind: string, d: Definition): void {
    this.definitions.set(kind, d);
  }

  scan(o: ScanOptions): Scan {
    if (o.versions === 'all') return { rows: this.records.values(), sorted: false };
    const rows: Row[] = [];
    for (const row of this.records.values()) if (!isAddressable(row.record)) rows.push(row);
    for (const ids of this.addresses.values()) {
      // What is furthest along the kind's ratchet, then as if it had none (04 §1).
      const step = (id: string) => this.steps.get(id) ?? 0;
      const furthest = Math.max(...[...ids].map(step));
      const e = currentOf([...ids].filter((id) => step(id) === furthest).map((id) => this.records.get(id)!.record), undefined);
      if (e) rows.push(this.records.get(e.id)!);
    }
    return { rows, sorted: false };
  }

  *arrivedBy(time: number): Iterable<Row> {
    yield* [...this.records.values()].filter((r) => r.seq <= time * 1_000).sort((a, b) => a.seq - b.seq);
  }

  lastSeq(): number {
    return this.seq;
  }

  transaction<T>(fn: () => T): T {
    return fn();
  }
}

// Where a Store keeps what it holds. The rules for storing, deleting and
// reading records (04 §4–8, 05 §2, 10 §6) are the Store's; a backend only
// keeps records and the few facts the rules need, and finds candidates for a
// query, which the Store checks one by one. `MemoryBackend` keeps everything
// in maps; a relay keeps it in a database (see relay/).

import { addressOf, isAddressable, type AnkhRecord } from './record.ts';
import { compareStrings, type Filter, type Scalar } from './query.ts';
import { stepOf, type Definition, type IndexMap } from './kinds.ts';

/** A record as a backend holds it, with its `seq`: the order the backend took records in, which subscriptions resume by (05 §2.5). */
export interface Row {
  record: AnkhRecord;
  seq: number;
  /** How well it matches a `$text` search, as the backend's own search ranks it, if it does: its `meta.score` (05 §2.2). */
  score?: number;
}

/** Where a page ends: the last record's sort value, and its id, which breaks ties (05 §2.2). */
export interface Position {
  value: Scalar | undefined;
  id: string;
}

export interface ScanOptions {
  /** The filter, its subqueries already replaced by the sets they produce. */
  where: Filter;
  versions: 'current' | 'all';
  /** A field to sort by, and its direction. Ties go by id, in the same direction (05 §2.2). */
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
 * in any order, and the Store reads them all and sorts them itself.
 */
export interface Scan {
  rows: Iterable<Row>;
  sorted: boolean;
}

export interface Backend {
  /** A record by id, expired or not. */
  get(id: string): Row | undefined;
  /** When the backend took a record: its `meta.received` (05 §2.2). */
  received(id: string): string | undefined;
  /** The latest `received` it was ever given, even if that record is gone. */
  lastReceived(): string | undefined;
  /** Every version held at an address. */
  versions(address: string): AnkhRecord[];
  /**
   * Keep a record. `received` is later than every one before it, so it orders
   * records as `seq` does (05 §2.2). `index` is what its kind indexes, as far as the store
   * supports its modes (05 §2.4), and `indexed` the part of its body that its
   * kind's types name (04 §3.4), where the values to index are. `deletes` is
   * what it deletes: its `meta.deletes` (05 §2.2). `deleters` is who may
   * delete it besides its author (04 §3.2), by whom `involving` finds it.
   * `step` is how far its kind's ratchet is (04 §4.1), which decides which
   * version is current before `updated` does.
   */
  insert(e: AnkhRecord, received: string, index: IndexMap, indexed: Record<string, unknown>, deletes: readonly string[], deleters: readonly string[], step: number): void;
  delete(id: string): void;
  /** Delete everything in a space but the records that delete others (10 §5). */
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
  /** Whether a deletion by `by` (its author and space) named this id (04 §6). */
  isDeleted(id: string, by: string): boolean;
  addDeleted(id: string, by: string): void;
  /** Whether a deletion by this space's owner or a moderator named this id (10 §4). */
  isRemoved(id: string, space: string): boolean;
  addRemoved(id: string, space: string): void;
  /** Kinds learned from their definitions (05 §2.1, §6). */
  definition(kind: string): Definition | undefined;
  addDefinition(kind: string, d: Definition): void;
  scan(o: ScanOptions): Scan;
  /**
   * Optionally, count what a filter (its subqueries resolved) matches without
   * the Store reading the records, when the backend can decide the filter
   * exactly: with `versions: "current"`, the distinct items a count counts,
   * addresses and regular records' ids (05 §2.6); with `"all"`, the count
   * alone. Undefined when it can't, and the Store reads the records.
   */
  count?(o: { where: Filter; versions: 'current' | 'all'; now: string }): { count: number; items?: string[] } | undefined;
  /** Records taken after `seq`, in the order taken, for resuming a subscription (05 §2.5). */
  since(seq: number): Iterable<Row>;
  /** The latest `seq`. */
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

/** Order two positions in a query's direction: by value, then by id (05 §2.2). */
export function comparePositions(a: Position, b: Position, dir: 1 | -1): number {
  return dir * (compareSort(a.value, b.value) || compareStrings(a.id, b.id));
}

/**
 * The current version among some versions of one address, of a kind defined by
 * `d`: the furthest along its ratchet, if it has one, then the latest
 * `updated`, then the id that sorts first (04 §4.1).
 */
export function currentOf<T extends Version>(versions: Iterable<T>, d: Definition | undefined): T | undefined {
  let best: T | undefined;
  for (const v of versions) if (best === undefined || isAhead(v, best, d)) best = v;
  return best;
}

type Version = Pick<AnkhRecord, 'id' | 'published' | 'updated' | 'body'>;

/** Is version `a` current rather than `b` (04 §4.1)? */
export function isAhead(a: Version, b: Version, d: Definition | undefined): boolean {
  const steps = d === undefined ? 0 : stepOf(d, a.body) - stepOf(d, b.body);
  return steps !== 0 ? steps > 0 : isLater(a, b);
}

function isLater(a: Version, b: Version): boolean {
  const ta = a.updated ?? a.published;
  const tb = b.updated ?? b.published;
  return ta !== tb ? ta > tb : compareStrings(a.id, b.id) < 0;
}

/** Everything in maps. It reads every record for every query, which is fine for tests and clients' own copies. */
export class MemoryBackend implements Backend {
  private readonly records = new Map<string, Row>();
  private readonly receivedAt = new Map<string, string>();
  /** Versions by address. */
  private readonly addresses = new Map<string, Set<string>>();
  private readonly tombstones = new Map<string, string>();
  private readonly deleted = new Set<string>();
  private readonly removed = new Set<string>();
  /** The ids of the records held that delete others. */
  private readonly deletions = new Set<string>();
  /** Who may delete each record held besides its author, if anyone. */
  private readonly deleters = new Map<string, readonly string[]>();
  /** How far along their kinds' ratchets records are, if at all (04 §4.1). */
  private readonly steps = new Map<string, number>();
  private readonly definitions = new Map<string, Definition>();
  private seq = 0;
  private latest: string | undefined;

  get(id: string): Row | undefined {
    return this.records.get(id);
  }

  received(id: string): string | undefined {
    return this.receivedAt.get(id);
  }

  lastReceived(): string | undefined {
    return this.latest;
  }

  versions(address: string): AnkhRecord[] {
    return [...(this.addresses.get(address) ?? [])].map((id) => this.records.get(id)!.record);
  }

  insert(e: AnkhRecord, received: string, _index?: IndexMap, _indexed?: Record<string, unknown>, deletes: readonly string[] = [], deleters: readonly string[] = [], step = 0): void {
    if (step > 0) this.steps.set(e.id, step);
    if (deleters.length > 0) this.deleters.set(e.id, deleters);
    if (deletes.length > 0) this.deletions.add(e.id);
    this.records.set(e.id, { record: e, seq: ++this.seq });
    this.receivedAt.set(e.id, received);
    this.latest = received;
    if (!isAddressable(e)) return;
    const address = addressOf(e);
    const set = this.addresses.get(address) ?? new Set();
    set.add(e.id);
    this.addresses.set(address, set);
  }

  delete(id: string): void {
    const row = this.records.get(id);
    if (!row) return;
    this.records.delete(id);
    this.receivedAt.delete(id);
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
      // What is furthest along the kind's ratchet, then as if it had none (04 §4.1).
      const step = (id: string) => this.steps.get(id) ?? 0;
      const furthest = Math.max(...[...ids].map(step));
      const e = currentOf([...ids].filter((id) => step(id) === furthest).map((id) => this.records.get(id)!.record), undefined);
      if (e) rows.push(this.records.get(e.id)!);
    }
    return { rows, sorted: false };
  }

  *since(seq: number): Iterable<Row> {
    const rows = [...this.records.values()].filter((r) => r.seq > seq).sort((a, b) => a.seq - b.seq);
    yield* rows;
  }

  lastSeq(): number {
    return this.seq;
  }

  transaction<T>(fn: () => T): T {
    return fn();
  }
}

// Three ways for a relay to find which records another has that it lacks
// (docs/todo.md, "Syncing relays"), to compare what each costs. None of it is
// in the specification but `byFeed`, which is a query (06 §10).

import { zstdCompressSync } from 'node:zlib';
import { canonical, cidHash, rawCid, utf8 } from '../src/codec.ts';
import { timeOf } from '../src/record.ts';
import type { Filter } from '../src/query.ts';
import type { Store } from '../src/store.ts';

/** What a sync compares of a record: its id, and its `updated`, which is a regular record's `published` (06 §2.2). */
export interface Entry {
  id: string;
  updated: string;
}

/** The query whose matches are compared. */
export interface Scope {
  where: Filter;
  versions: 'current' | 'all';
}

/** Records in a page: the least `maxLimit` a relay may have (08 §1.2). */
const PAGE = 100;
/** How many ranges a relay splits one into. */
const SPLIT = 16;

/** What a sync sent and received. */
export class Wire {
  requests = 0;
  /** Requests that had to wait for one another. */
  rounds = 0;
  ids = 0;
  /** Queries, and answers as relays compress them: those over 1 KB (05 §1.3). No headers. */
  bytes = 0;

  exchange<T extends object>(query: object, answer: T): T {
    const json = utf8(JSON.stringify(answer));
    this.requests++;
    this.bytes += utf8(canonical(query)).length + (json.length > 1024 ? zstdCompressSync(json).length : json.length);
    return answer;
  }
}

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** One string for a set of ids: the CID of the canonical form of an array of them, sorted. */
export function fingerprint(entries: readonly Entry[]): string {
  return rawCid(utf8(canonical(entries.map((e) => e.id).sort(byId))));
}

/** What a store has in a scope, oldest first. */
export function entriesOf(store: Store, { where, versions }: Scope): Entry[] {
  return store.query({ where, versions, sort: { updated: 1 } }).map((e) => ({ id: e.id, updated: timeOf(e) }));
}

/** From `from`, up to but without `to`. */
interface Range {
  from?: string;
  to?: string;
}

const within = (e: Entry, { from, to }: Range) => (from === undefined || e.updated >= from) && (to === undefined || e.updated < to);

function scoped({ where, versions }: Scope, { from, to }: Range): Scope {
  if (from === undefined && to === undefined) return { where, versions };
  const updated = { ...(from === undefined ? {} : { $gte: from }), ...(to === undefined ? {} : { $lt: to }) };
  // A filter's conditions on `space` and `kind` count only at its top level (06 §2.3), so it stays there.
  return { where: { ...where, $and: [...((where.$and as Filter[] | undefined) ?? []), { updated }] }, versions };
}

/** Read every page of a query's ids. */
function list(source: Store, query: Scope, wire: Wire, fields: Record<string, 1> = { id: 1 }, sort: Record<string, 1> = { updated: 1 }): { ids: string[]; pages: number } {
  const ids: string[] = [];
  let after: string | undefined;
  let pages = 0;
  do {
    const q = { ...query, fields, sort, limit: PAGE };
    const page = wire.exchange({ ...q, ...(after === undefined ? {} : { after }) }, source.page(q, { after }));
    ids.push(...page.records.map((r) => r.id as string));
    after = page.next;
    pages++;
  } while (after !== undefined);
  wire.ids += ids.length;
  return { ids, pages };
}

/** What the source stored since the `meta.seq` last read (06 §10). */
export function byFeed(source: Store, held: readonly Entry[], { where, versions }: Scope, seq: number, wire = new Wire()): string[] {
  const { ids, pages } = list(source, { where: { ...where, 'meta.seq': { $gt: seq } }, versions }, wire, { id: 1, 'meta.seq': 1 }, { 'meta.seq': 1 });
  wire.rounds += pages;
  const have = new Set(held.map((e) => e.id));
  return ids.filter((id) => !have.has(id));
}

/** Sixteen buckets by the first four bits of an id's hash, each listed whole if it differs. */
export function byBuckets(source: Store, held: readonly Entry[], scope: Scope, wire = new Wire()): string[] {
  const bucketed = (entries: readonly Entry[]) => {
    const sorted = [...entries].sort((a, b) => byId(a.id, b.id));
    return Map.groupBy(sorted, (e) => cidHash(e.id)[0]! >> 4);
  };
  const theirs = bucketed(entriesOf(source, scope));
  const ours = bucketed(held);
  const heads = [...theirs].map(([bucket, entries]) => ({ bucket, count: entries.length, fingerprint: fingerprint(entries) }));
  wire.exchange(scope, { snapshot: 's', buckets: heads });
  let pages = 0;
  const missing: string[] = [];
  for (const { bucket, fingerprint: theirPrint } of heads) {
    const mine = ours.get(bucket) ?? [];
    if (fingerprint(mine) === theirPrint) continue;
    const ids = theirs.get(bucket)!.map((e) => e.id);
    for (let i = 0; i < ids.length; i += PAGE) {
      const next = i + PAGE < ids.length ? { next: ids[i + PAGE - 1]! } : {};
      wire.exchange({ snapshot: 's', bucket, ...(i > 0 ? { after: ids[i - 1]! } : {}) }, { records: ids.slice(i, i + PAGE).map((id) => ({ id })), ...next });
    }
    wire.ids += ids.length;
    pages = Math.max(pages, Math.ceil(ids.length / PAGE));
    const have = new Set(mine.map((e) => e.id));
    missing.push(...ids.filter((id) => !have.has(id)));
  }
  wire.rounds += 1 + pages;
  return missing;
}

/** A range of an answer: up to the next one's `from`, or the end of what was asked. */
interface Part {
  from: string;
  count: number;
  fingerprint: string;
}

/**
 * What a relay would answer to a count with `split`: its matches by time, in
 * at most that many ranges of about as many records. Records of one time are
 * all in one range. It keeps nothing between requests.
 */
export function split(source: Store, scope: Scope, n = SPLIT): { count: number; ranges: Part[] } {
  const entries = entriesOf(source, scope);
  const size = Math.ceil(entries.length / n);
  const ranges: Part[] = [];
  let start = 0;
  for (let i = 1; i <= entries.length; i++) {
    if (i < entries.length && (i - start < size || entries[i]!.updated === entries[i - 1]!.updated)) continue;
    const part = entries.slice(start, i);
    ranges.push({ from: part[0]!.updated, count: part.length, fingerprint: fingerprint(part) });
    start = i;
  }
  return { count: entries.length, ranges };
}

/** Ranges of time, split again where they differ until few enough records are left to list. */
export function byRanges(source: Store, held: readonly Entry[], scope: Scope, wire = new Wire()): string[] {
  const have = new Set(held.map((e) => e.id));
  const missing: string[] = [];
  let open: Range[] = [{}];
  while (open.length > 0) {
    const next: Range[] = [];
    let pages = 0;
    for (const range of open) {
      const asked = scoped(scope, range);
      const { ranges } = wire.exchange({ ...asked, split: SPLIT }, split(source, asked));
      ranges.forEach((part, i) => {
        // The first and last reach to the ends of what was asked, so that no record falls between two answers.
        const r: Range = { from: i === 0 ? range.from : part.from, to: ranges[i + 1]?.from ?? range.to };
        if (fingerprint(held.filter((e) => within(e, r))) === part.fingerprint) return;
        // A range that didn't split is all of one time, so it never will.
        if (part.count > PAGE && ranges.length > 1) {
          next.push(r);
          return;
        }
        const listed = list(source, scoped(scope, r), wire);
        pages = Math.max(pages, listed.pages);
        missing.push(...listed.ids.filter((id) => !have.has(id)));
      });
    }
    // Ranges are listed while others are split, so the two take one round between them.
    wire.rounds += 1;
    if (next.length === 0) wire.rounds += pages;
    open = next;
  }
  return missing;
}

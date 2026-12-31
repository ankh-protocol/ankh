// A Store backend in SQLite (node:sqlite), for a relay.
//
// Records are rows, with the members queries use most as columns. Every value
// a query can look up is also a row of `terms`: the envelope's members, the
// body paths each kind indexes `exact` (and the words of those it indexes
// `prefix`), and an author with a kind together, since that is what most
// queries ask. `terms` is indexed by (field, value) and then by
// time, so a query that names a value reads its records already in order and
// stops after a page. `seq`, the row number, is the record's `meta.seq`, so
// rows are kept in the order they were stored. Text a kind indexes `text` goes
// in an FTS5 table.
//
// Records that not everyone may find (08 §12) are kept apart: their terms are
// under other fields, and they're in none of the indexes that the rest are read
// by, or in FTS5. They're read only by what opens them, so that they change
// nothing for whoever has none of it, not even how much is read.
//
// The backend only finds candidates. The Store checks each one with the
// reference implementation's matching, so the SQL here never decides what a
// query means: it narrows, and orders.
//
// What's deleted or undone (04 §5.2) moves from `records` and `terms` to `bin`,
// which no query reads, so keeping it slows none of them.

import { DatabaseSync, type StatementSync, type SQLInputValue } from 'node:sqlite';
import {
  addressOf,
  compareSort,
  isAddressable,
  isObject,
  NOBODY,
  parseRecordUri,
  parseSearch,
  SEQ,
  sizeOf,
  valuesAt,
  words,
  WORK_ALGORITHMS,
  withProof,
  workOf,
  type AnkhRecord,
  type Arrival,
  type Backend,
  type Binned,
  type Counted,
  type Definition,
  type Entry,
  type ExpiringEntry,
  type Filter,
  type IndexMap,
  type Passed,
  type Position,
  type Proof,
  type Rollback,
  type Row,
  type Scan,
  type ScanOptions,
} from '../../ref/src/index.ts';
import type { StoredRegistration } from './push.ts';
import type { StoredScheduled } from './schedule.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS records (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  author TEXT NOT NULL,
  kind TEXT NOT NULL,
  key TEXT,
  slot TEXT,
  address TEXT,
  published TEXT NOT NULL,
  updated TEXT NOT NULL,
  expires TEXT,
  client TEXT,
  source TEXT,
  received TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  step INTEGER NOT NULL,
  hidden INTEGER NOT NULL,
  current INTEGER NOT NULL,
  tie TEXT NOT NULL,
  json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS records_address ON records (address, step DESC, updated DESC, tie) WHERE address IS NOT NULL;
CREATE INDEX IF NOT EXISTS records_current ON records (address) WHERE address IS NOT NULL AND current = 1;
CREATE INDEX IF NOT EXISTS records_expires ON records (expires) WHERE expires IS NOT NULL;
CREATE INDEX IF NOT EXISTS records_published ON records (published, tie) WHERE hidden = 0;
CREATE INDEX IF NOT EXISTS records_updated ON records (updated, tie, kind, current, expires) WHERE hidden = 0;
CREATE INDEX IF NOT EXISTS records_open ON records (seq) WHERE hidden = 0;
CREATE INDEX IF NOT EXISTS records_bytes ON records (bytes) WHERE hidden = 0;
CREATE TABLE IF NOT EXISTS work (seq INTEGER NOT NULL, alg TEXT NOT NULL, bits INTEGER NOT NULL, hidden INTEGER NOT NULL, PRIMARY KEY (seq, alg)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS work_bits ON work (alg, bits, seq) WHERE hidden = 0;
CREATE TABLE IF NOT EXISTS terms (
  field TEXT NOT NULL,
  value NOT NULL,
  seq INTEGER NOT NULL,
  published TEXT NOT NULL,
  updated TEXT NOT NULL,
  tie TEXT NOT NULL,
  current INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS terms_published ON terms (field, value, published, tie, seq, current);
CREATE INDEX IF NOT EXISTS terms_updated ON terms (field, value, updated, tie, seq, current);
CREATE INDEX IF NOT EXISTS terms_arrival ON terms (field, value, seq, current);
CREATE INDEX IF NOT EXISTS terms_seq ON terms (seq, field, value);
CREATE INDEX IF NOT EXISTS terms_sorted ON terms (field, value, published, tie, seq, current) WHERE substr(field, -1) = '~';
CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5 (content, tokenize = "unicode61 remove_diacritics 0");
CREATE TABLE IF NOT EXISTS bin (id TEXT PRIMARY KEY, key TEXT, address TEXT, published TEXT NOT NULL, updated TEXT NOT NULL, received TEXT NOT NULL, binned INTEGER NOT NULL, rolled INTEGER NOT NULL, marked INTEGER NOT NULL DEFAULT 0, json TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS bin_address ON bin (address) WHERE address IS NOT NULL;
CREATE INDEX IF NOT EXISTS bin_rolled ON bin (key, received) WHERE rolled = 1;
CREATE INDEX IF NOT EXISTS bin_marked ON bin (id) WHERE marked = 1;
CREATE INDEX IF NOT EXISTS bin_binned ON bin (binned);
CREATE TABLE IF NOT EXISTS bin_of (who TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (who, id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS bin_of_id ON bin_of (id);
CREATE TABLE IF NOT EXISTS rollbacks (key TEXT PRIMARY KEY, author TEXT NOT NULL, after INTEGER NOT NULL, upto INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cursor_key (key BLOB NOT NULL);
INSERT INTO cursor_key SELECT randomblob(32) WHERE NOT EXISTS (SELECT 1 FROM cursor_key);
CREATE TABLE IF NOT EXISTS definitions (kind TEXT PRIMARY KEY, json TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS registrations (identity TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (identity, id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS scheduled (identity TEXT NOT NULL, id TEXT NOT NULL, time TEXT NOT NULL, failed TEXT, json TEXT NOT NULL, PRIMARY KEY (identity, id));
CREATE INDEX IF NOT EXISTS scheduled_time ON scheduled (time, id) WHERE failed IS NULL;
CREATE INDEX IF NOT EXISTS scheduled_id ON scheduled (id);
CREATE INDEX IF NOT EXISTS scheduled_failed ON scheduled (failed) WHERE failed IS NOT NULL;
`;

/** Members kept as terms, looked up by value. */
const TERM_MEMBERS = ['author', 'kind', 'key', 'slot', 'client', 'source'] as const;
/** Members kept as columns of `records`, which a condition can be checked on in SQL. */
const COLUMNS = new Set(['author', 'kind', 'key', 'slot', 'client', 'source']);
/** Timestamps kept as columns, whose ranges SQL checks. */
const TIMES = new Set(['published', 'updated', 'expires']);
/** `meta` values that SQL checks: what they are for a row of `records` (as `r`), and the type of what they're compared with. */
const META: Readonly<Record<string, { sql: string; type: 'number' | 'string' }>> = {
  'meta.bytes': { sql: 'r.bytes', type: 'number' },
  'meta.received': { sql: 'r.received', type: 'string' },
  // A record without a proof by an algorithm has no row for it, and no work.
  ...Object.fromEntries(Object.keys(WORK_ALGORITHMS).map((alg) => ['meta.work.' + alg, { sql: "coalesce((SELECT k.bits FROM work k WHERE k.seq = r.seq AND k.alg = '" + alg + "'), 0)", type: 'number' as const }])),
};
const WORK = 'meta.work.';
const AUTHOR_KIND = 'author+kind';
/** What a record deletes, its `meta.deletes` (02 §4.6). */
const DELETES = 'deletes';
/** A record's id that one deletes, with who wrote that: anyone may name an id, but only some may delete it (04 §5). */
const DELETES_BY = 'deletes+author';
/** Who may delete a record besides its author (03 §3.6). */
const DELETER = 'deleter';
/** What opens a record that not everyone may find (08 §12), as the Store says. */
const OPENS = 'opens';
/** After every other field of such a record, so that nothing that reads the rest comes across it. */
const HIDDEN = '!';
const PREFIX = '^';
/** After a body path, the terms of a path indexed `sort`, read in value order (03 §7.4). */
const SORTED = '~';
/** The most values one condition may look up as separate ordered runs, merged. */
const MAX_RUNS = 1_000;
/** Counted up to this many when choosing which condition to read a query by. */
const ESTIMATE_CAP = 1_000;

type Value = string | number | Uint8Array;

/**
 * Ties between records with the same sort value are broken by their ids,
 * compared as strings (08 §5). Ids are ASCII, so SQLite's comparison of
 * text, byte by byte, is the same as comparing them as strings anywhere.
 * `LEAST` and `GREATEST` are before every tie and after every one.
 */
const LEAST = '';
const GREATEST = '\u{10FFFF}';
/** Above every sorted value: SQLite sorts numbers before text, and text before blobs, which no sorted value is. */
const ABOVE_VALUES = new Uint8Array([0xff]);

/** Changed whenever the schema is, so that an older database is refused rather than misread. */
const SCHEMA_VERSION = 28;

const TRUE = new Uint8Array([1]);
const FALSE = new Uint8Array([0]);

/**
 * A value as `terms` keeps it. SQLite has no booleans, so they are one-byte
 * blobs, which never equal a string or a number, as `true` never equals 1.
 */
function termValue(v: unknown): Value | undefined {
  if (typeof v === 'string' || typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? TRUE : FALSE;
  return undefined;
}

function scalars(values: unknown[]): unknown[] {
  return values.flatMap((v) => (Array.isArray(v) ? v : [v]));
}

/** A condition at the top level of a filter (or in its `$and`), which SQL can look up or check. */
type Cond =
  | { field: string; eq: Value[] }
  | { field: string; range: Bound[] }
  | { field: string; exists: true }
  /** Words in a row, the last perhaps only started. */
  | { field: string; prefix: string[] };

/** The conditions every matching record meets: the filter's top-level members and its `$and`s. */
function conditions(f: Filter, out: Cond[] = [], text: { search?: string } = {}): { conds: Cond[]; search?: string } {
  for (const [k, v] of Object.entries(f)) {
    if (k === '$and') {
      for (const x of v as Filter[]) conditions(x, out, text);
      continue;
    }
    if (k === '$text') {
      text.search = v as string;
      continue;
    }
    if (k.startsWith('$')) continue;
    if (!isObject(v)) {
      const t = termValue(v);
      if (t !== undefined) out.push({ field: k, eq: [t] });
      continue;
    }
    const range: Bound[] = [];
    for (const [op, x] of Object.entries(v)) {
      if (op === '$eq') {
        const t = termValue(x);
        if (t !== undefined) out.push({ field: k, eq: [t] });
      } else if ((op === '$in' || op === '$only') && Array.isArray(x)) {
        // With `$only`, one of them is there, and the Store checks that nothing else is.
        out.push({ field: k, eq: x.map(termValue).filter((t): t is Value => t !== undefined) });
      } else if (op === '$all' && Array.isArray(x)) {
        // Every value is there: a condition for each.
        for (const y of x) {
          const t = termValue(y);
          if (t !== undefined) out.push({ field: k, eq: [t] });
        }
      } else if ((op === '$gt' || op === '$gte' || op === '$lt' || op === '$lte') && (typeof x === 'string' || typeof x === 'number')) {
        range.push({ op, v: x });
      } else if (op === '$exists' && x === true) {
        out.push({ field: k, exists: true });
      } else if (op === '$prefix' && typeof x === 'string') {
        out.push({ field: k, prefix: words(x) });
      }
    }
    if (range.length > 0) out.push({ field: k, range });
  }
  return { conds: out, search: text.search };
}

const SQL_OP = { $gt: '>', $gte: '>=', $lt: '<', $lte: '<=' } as const;

interface Bound {
  op: keyof typeof SQL_OP;
  v: Value;
}

/**
 * That one value a record (as `r`) has at a body path meets every bound, as
 * all in one condition must (08 §2). Bounds and value are of one type, or none
 * does (08 §2.2), where SQLite would put any number before any text.
 */
function inRange(field: string, range: Bound[], w: Where): void {
  const cond = range.map((b) => `x.value ${SQL_OP[b.op]} ? AND typeof(x.value) ${typeof b.v === 'string' ? "= 'text'" : "IN ('integer', 'real')"}`).join(' AND ');
  w.add(`EXISTS (SELECT 1 FROM terms x WHERE x.seq = r.seq AND x.field = ? AND ${cond})`, field, ...range.map((b) => b.v));
}

/** The field a condition is looked up by in `terms`, or undefined if it isn't kept there. */
function termField(field: string): string | undefined {
  if ((TERM_MEMBERS as readonly string[]).includes(field) || field.startsWith('body.')) return field;
  if (field === 'meta.deletes') return DELETES;
  return undefined;
}

/** SQL conditions on `records` (as `r`), with their parameters. */
class Where {
  readonly parts: string[] = [];
  readonly params: SQLInputValue[] = [];
  add(sql: string, ...params: SQLInputValue[]): void {
    this.parts.push(sql);
    this.params.push(...params);
  }
  in(column: string, values: Value[]): void {
    this.add(`${column} IN (${values.map(() => '?').join(', ')})`, ...values);
  }
  /** Both of these. */
  and(other: Where): Where {
    const w = new Where();
    w.parts.push(...this.parts, ...other.parts);
    w.params.push(...this.params, ...other.params);
    return w;
  }
  get sql(): string {
    return this.parts.length === 0 ? '' : ` AND ${this.parts.join(' AND ')}`;
  }
}

/** A place in SQL for each value of a list. */
const marks = (values: readonly unknown[]) => values.map(() => '?').join(', ');

/** Any of a list of strings, however long, as one parameter. */
const AMONG = '(SELECT value FROM json_each(?))';

/** The column that a sort by a time or by arrival reads. */
const timeColumn = (sort: string) => (sort === 'published' || sort === 'updated' ? sort : sort === SEQ ? 'seq' : undefined);

/** The URI of a row of `records` (as `r`), its `meta.uri` (02 §5.1). No index has it: `byUri` finds the rows. */
const URI = "coalesce(r.address, 'ankh:' || r.author || '/' || r.id)";

/** The URIs that a condition every matching record meets names, if there is one. */
function urisIn(conds: Cond[]): Value[] | undefined {
  return conds.find((c): c is Cond & { eq: Value[] } => c.field === 'meta.uri' && 'eq' in c)?.eq;
}

/**
 * The rows of `records` (as `r`) that some URIs may name, found by its
 * indexes: an address, or a regular record's id. Whether a URI is all its
 * record's, `URI` or the Store checks. For an empty list, NULL, which matches
 * nothing either: with IN () in an OR, SQLite scans every record.
 */
function byUri(uris: Value[]): { sql: string; params: Value[] } {
  const ids = uris.map((u) => parseRecordUri(u)?.id).filter((id) => id !== undefined);
  return { sql: `(r.address IN (${marks(uris) || 'NULL'}) OR r.id IN (${marks(ids) || 'NULL'}))`, params: [...uris, ...ids] };
}

/** A field of `terms` a query could read by, the values it looks up, and the condition they come from, if one. */
interface Lookup {
  field: string;
  values: Value[];
  estimate: number;
  cond?: Cond;
}

/** Fields of `terms` by how few records each value usually has, fewest first. */
function selectivity(name: string): number {
  const field = name.endsWith(HIDDEN) ? name.slice(0, -1) : name;
  if (field === AUTHOR_KIND) return 0;
  if (field === 'slot' || field === 'key' || field === 'source' || field === DELETES) return 1;
  if (field.startsWith('body.')) return 2;
  if (field === 'author') return 3;
  if (field === 'client') return 4;
  return 5;
}

/** How a scan reads: one value of one field of `terms` in order, all of `records` in order, or a set of rows in any order. */
type Plan =
  | ({ type: 'terms' } & Lookup)
  | { type: 'records'; estimate: number }
  | ({ type: 'set'; estimate: number } & Rows);

/** Rows of `records` (as `r`), by what follows FROM in SQL. */
interface Rows {
  from: string;
  params: SQLInputValue[];
}

/** How the records open to all are read: some rows in any order, or runs in order. */
type Planned = Rows | { runs: Generator<DbRow>[] };

/** A min-heap of ordered runs, by their next row's position. */
class Heap<T> {
  private readonly items: T[] = [];
  private readonly less: (a: T, b: T) => boolean;
  constructor(less: (a: T, b: T) => boolean) {
    this.less = less;
  }
  get size(): number {
    return this.items.length;
  }
  push(x: T): void {
    const a = this.items;
    a.push(x);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(a[i]!, a[p]!)) break;
      [a[i], a[p]] = [a[p]!, a[i]!];
      i = p;
    }
  }
  pop(): T | undefined {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length > 0 && last !== undefined) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.less(a[l]!, a[m]!)) m = l;
        if (r < a.length && this.less(a[r]!, a[m]!)) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m]!, a[i]!];
        i = m;
      }
    }
    return top;
  }
}

/** A condition as a hidden record's terms have it. */
const ofHidden = (c: Cond): Cond => (c.field.startsWith('body.') ? { ...c, field: c.field + HIDDEN } : c);

/** Which records conditions are for: those open to all, the hidden ones, whose conditions `ofHidden` gives, or both. */
type Part = 'open' | 'hidden' | 'both';

/** The records stored after one `seq` and before another. */
interface Span {
  after: number;
  before: number;
}

/** A row of an ordered run: its seq and sort value, and its JSON unless the run leaves it to be fetched once it is sent. */
interface DbRow {
  seq: number;
  sv: string | number;
  tie: string;
  /** With a sort by a body path or score, what its ties go by before the id (08 §5). */
  published?: string;
  json?: string | null;
  /** Whether it meets the conditions on `meta`, if there are any. */
  ok?: number;
}

/**
 * The SQL for a filter when SQL can decide it exactly, as the reference's
 * matching would, so that a count needn't read the records: conditions on
 * members kept as columns, times, ids, URIs, and body values with
 * `$eq`, `$in` and `$all`, ANDed. Undefined for anything else.
 */
function exactly(f: Filter, w: Where): boolean {
  for (const [k, v] of Object.entries(f)) {
    if (k === '$and') {
      if (!(v as Filter[]).every((x) => exactly(x, w))) return false;
      continue;
    }
    if (k.startsWith('$')) return false;
    const ops: Record<string, unknown> = isObject(v) ? v : { $eq: v };
    const range: Bound[] = [];
    for (const [op, x] of Object.entries(ops)) {
      const values = op === '$eq' ? [x] : (op === '$in' || op === '$all') && Array.isArray(x) ? x : undefined;
      const meta = META[k];
      if (meta) {
        // SQLite would take a number in text for the number, so only values of the column's type are compared.
        if (values !== undefined && op !== '$all' && values.every((y) => typeof y === meta.type)) w.in(meta.sql, values as Value[]);
        else if (op in SQL_OP && typeof x === meta.type) w.add(meta.sql + ' ' + SQL_OP[op as keyof typeof SQL_OP] + ' ?', x as Value);
        else return false;
        continue;
      }
      const column = COLUMNS.has(k) || k === 'id' ? k : undefined;
      if (values !== undefined && values.every((y) => termValue(y) !== undefined)) {
        const vs = values.map((y) => termValue(y)!);
        if (column !== undefined && op !== '$all') w.in(`r.${column}`, vs);
        else if (k === 'meta.uri' && op !== '$all') w.in(URI, vs);
        else if (k.startsWith('body.') && op === '$all') for (const y of vs) w.add('EXISTS (SELECT 1 FROM terms x WHERE x.seq = r.seq AND x.field = ? AND x.value = ?)', k, y);
        else if (k.startsWith('body.') && vs.length > 0) w.add(`EXISTS (SELECT 1 FROM terms x WHERE x.seq = r.seq AND x.field = ? AND x.value IN (${vs.map(() => '?').join(', ')}))`, k, ...vs);
        else return false;
      } else if (TIMES.has(k) && op in SQL_OP && typeof x === 'string') {
        w.add(`r.${k} ${SQL_OP[op as keyof typeof SQL_OP]} ?`, x);
      } else if (k.startsWith('body.') && op in SQL_OP && (typeof x === 'string' || typeof x === 'number')) {
        range.push({ op: op as keyof typeof SQL_OP, v: x });
      } else {
        return false;
      }
    }
    if (range.length > 0) inRange(k, range, w);
  }
  return true;
}

export interface SqliteOptions {
  /** A file, or `:memory:`. */
  path: string;
  /**
   * Sort searches best first by FTS5's BM25 ranking, read in that order,
   * rather than by the reference's count of matching words, for which every
   * match is read. True by default.
   */
  rank?: boolean;
}

export class SqliteBackend implements Backend {
  readonly db: DatabaseSync;
  private readonly key: Uint8Array;
  private readonly statements = new Map<string, StatementSync>();
  private depth = 0;
  private readonly rank: boolean;

  constructor(o: SqliteOptions | string = ':memory:') {
    const path = typeof o === 'string' ? o : o.path;
    this.rank = typeof o === 'string' || o.rank !== false;
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -65536;');
    const made = this.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'records'").get() !== undefined;
    const version = Number((this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
    if (made && version !== SCHEMA_VERSION) throw new Error(`${path} was made by another version of the relay; move it aside and start a new one`);
    this.db.exec(SCHEMA);
    this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    this.key = (this.db.prepare('SELECT key FROM cursor_key').get() as { key: Uint8Array }).key;
  }

  close(): void {
    this.db.close();
  }

  /** A prepared statement, made once for each SQL text. */
  private st(sql: string): StatementSync {
    let s = this.statements.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      this.statements.set(sql, s);
    }
    return s;
  }

  private row(r: { seq: number; json: string } | undefined): Row | undefined {
    return r && { seq: Number(r.seq), record: JSON.parse(r.json) as AnkhRecord };
  }

  get(id: string): Row | undefined {
    return this.row(this.st('SELECT seq, json FROM records WHERE id = ?').get(id) as { seq: number; json: string } | undefined);
  }

  arrival(id: string): Arrival | undefined {
    return this.st('SELECT seq, received FROM records WHERE id = ?').get(id) as Arrival | undefined;
  }

  work(id: string, alg: string): number | undefined {
    return (this.st('SELECT coalesce(k.bits, 0) AS bits FROM records r LEFT JOIN work k ON k.seq = r.seq AND k.alg = ? WHERE r.id = ?').get(alg, id) as { bits: number } | undefined)?.bits;
  }

  versions(address: string): AnkhRecord[] {
    return (this.st('SELECT json FROM records WHERE address = ?').all(address) as { json: string }[]).map((r) => JSON.parse(r.json) as AnkhRecord);
  }

  current(address: string): AnkhRecord | undefined {
    const r = this.st('SELECT json FROM records WHERE address = ? AND current = 1').get(address) as { json: string } | undefined;
    return r && (JSON.parse(r.json) as AnkhRecord);
  }

  insert(e: AnkhRecord, { seq, received }: Arrival, index: IndexMap, indexed: Record<string, unknown>, deletes: readonly string[], deleters: readonly string[], step: number, opens?: readonly string[]): void {
    this.transaction(() => {
      const address = isAddressable(e) ? addressOf(e) : null;
      const updated = e.updated ?? e.published;
      this.st(
        'INSERT INTO records (seq, id, author, kind, key, slot, address, published, updated, expires, client, source, received, bytes, step, hidden, current, tie, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)',
      ).run(seq, e.id, e.author, e.kind, e.key ?? null, e.slot ?? null, address, e.published, updated, e.expires ?? null, e.client ?? null, e.source ?? null, received, sizeOf(e), step, opens ? 1 : 0, e.id, JSON.stringify(e));
      for (const alg of Object.keys(e.work ?? {})) this.putWork(seq, alg, workOf(e, alg));
      const terms: [string, Value][] = [[AUTHOR_KIND, `${e.author} ${e.kind}`]];
      for (const m of TERM_MEMBERS) {
        const v = (e as unknown as Record<string, unknown>)[m];
        // A null member, a record by nobody's key, is absent (08 §2.2).
        for (const x of Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]) terms.push([m, x as string]);
      }
      for (const x of deletes) {
        terms.push([DELETES, x]);
        // An id has no colon, as addresses and identities do.
        if (!x.includes(':')) terms.push([DELETES_BY, `${x} ${e.author}`]);
      }
      for (const x of new Set(deleters)) terms.push([DELETER, x]);
      const text: string[] = [];
      for (const [path, modes] of index) {
        const values = scalars(valuesAt(indexed, path));
        if (modes.includes('exact')) {
          for (const v of new Set(values.map(termValue))) if (v !== undefined) terms.push([`body.${path}`, v]);
        }
        if (modes.includes('prefix')) {
          const ps = new Set(values.flatMap((v) => (typeof v === 'string' ? words(v) : [])));
          for (const p of ps) terms.push([`body.${path}${PREFIX}`, p]);
        }
        if (modes.includes('text')) for (const v of values) if (typeof v === 'string') text.push(v);
        // One value, since a path indexed sort goes through no array.
        if (modes.includes('sort') && (typeof values[0] === 'string' || typeof values[0] === 'number')) terms.push([`body.${path}${SORTED}`, values[0]]);
      }
      const ins = this.st('INSERT INTO terms (field, value, seq, published, updated, tie, current) VALUES (?, ?, ?, ?, ?, ?, 1)');
      for (const [f, v] of terms) ins.run(opens ? f + HIDDEN : f, v, seq, e.published, updated, e.id);
      for (const v of new Set(opens)) ins.run(OPENS, v, seq, e.published, updated, e.id);
      // A ranking goes by all that is in the index, so hidden records aren't: the Store searches those that are opened.
      if (text.length > 0 && !opens) this.st('INSERT INTO fts (rowid, content) VALUES (?, ?)').run(seq, text.join('\n'));
      if (address !== null) this.updateCurrent(address);
    });
  }

  /**
   * Mark which version at an address is current (04 §1), in `records` and
   * `terms`: the furthest along its kind's ratchet, then the latest `updated`,
   * then the id that sorts first, which `tie` holds and SQLite compares as
   * strings are compared.
   */
  private updateCurrent(address: string): void {
    const first = (this.st('SELECT seq FROM records WHERE address = ? ORDER BY step DESC, updated DESC, tie ASC LIMIT 1').get(address) as { seq: number } | undefined)?.seq;
    const mark = (seq: number, current: 0 | 1) => {
      this.st('UPDATE records SET current = ? WHERE seq = ?').run(current, seq);
      this.st('UPDATE terms SET current = ? WHERE seq = ?').run(current, seq);
    };
    // One just stored is marked current, so there may be two.
    const marked = (this.st('SELECT seq FROM records WHERE address = ? AND current = 1').all(address) as { seq: number }[]).map((r) => r.seq);
    for (const seq of marked) if (seq !== first) mark(seq, 0);
    if (first !== undefined && !marked.includes(first)) mark(first, 1);
  }

  setProof(id: string, alg: string, proof: Proof, bits: number): void {
    this.transaction(() => {
      const row = this.get(id);
      if (!row) return;
      this.st('UPDATE records SET json = ? WHERE seq = ?').run(JSON.stringify(withProof(row.record, alg, proof)), row.seq);
      this.putWork(row.seq, alg, bits);
    });
  }

  private putWork(seq: number, alg: string, bits: number): void {
    this.st('INSERT OR REPLACE INTO work (seq, alg, bits, hidden) SELECT seq, ?, ?, hidden FROM records WHERE seq = ?').run(alg, bits, seq);
  }

  private deleteSeq(seq: number): void {
    this.st('DELETE FROM records WHERE seq = ?').run(seq);
    this.st('DELETE FROM terms WHERE seq = ?').run(seq);
    this.st('DELETE FROM work WHERE seq = ?').run(seq);
    this.st('DELETE FROM fts WHERE rowid = ?').run(seq);
  }

  delete(id: string): void {
    this.transaction(() => {
      const r = this.st('SELECT seq, address FROM records WHERE id = ?').get(id) as { seq: number; address: string | null } | undefined;
      if (!r) return;
      this.deleteSeq(r.seq);
      if (r.address !== null) this.updateCurrent(r.address);
    });
  }

  /** Delete records that have expired (04 §4), a batch at a time. Returns them, for the Store to know. */
  purgeExpired(now: string, batch = 1_000): AnkhRecord[] {
    const expired = (this.st('SELECT json FROM records WHERE expires IS NOT NULL AND expires <= ? LIMIT ?').all(now, batch) as { json: string }[]).map((r) => JSON.parse(r.json) as AnkhRecord);
    this.transaction(() => expired.forEach((e) => this.delete(e.id)));
    return expired;
  }

  /** Every registration for push notifications (13 §1), ended or not. */
  registrations(): StoredRegistration[] {
    return (this.st('SELECT json FROM registrations').all() as { json: string }[]).map((r) => JSON.parse(r.json) as StoredRegistration);
  }

  /** Keep a registration, in place of the identity's of the same id. */
  putRegistration(r: StoredRegistration): void {
    this.st('INSERT OR REPLACE INTO registrations (identity, id, json) VALUES (?, ?, ?)').run(r.identity, r.id, JSON.stringify(r));
  }

  dropRegistration(identity: string, id: string): void {
    this.st('DELETE FROM registrations WHERE identity = ? AND id = ?').run(identity, id);
  }

  /** An identity's scheduled records (07 §7), failed ones too, the earliest first. */
  scheduledOf(identity: string): StoredScheduled[] {
    return (this.st('SELECT json FROM scheduled WHERE identity = ? ORDER BY time, id').all(identity) as { json: string }[]).map((r) => JSON.parse(r.json) as StoredScheduled);
  }

  scheduled(identity: string, id: string): StoredScheduled | undefined {
    const r = this.st('SELECT json FROM scheduled WHERE identity = ? AND id = ?').get(identity, id) as { json: string } | undefined;
    return r && (JSON.parse(r.json) as StoredScheduled);
  }

  /** The next to be published, of all that wait. */
  nextScheduled(): StoredScheduled | undefined {
    const r = this.st('SELECT json FROM scheduled WHERE failed IS NULL ORDER BY time, id LIMIT 1').get() as { json: string } | undefined;
    return r && (JSON.parse(r.json) as StoredScheduled);
  }

  /** Keep a scheduled record, in place of the identity's of the same id. */
  putScheduled(s: StoredScheduled): void {
    this.st('INSERT OR REPLACE INTO scheduled (identity, id, time, failed, json) VALUES (?, ?, ?, ?, ?)').run(s.identity, s.id, s.time, s.failed ?? null, JSON.stringify(s));
  }

  dropScheduled(identity: string, id: string): void {
    this.st('DELETE FROM scheduled WHERE identity = ? AND id = ?').run(identity, id);
  }

  /** Drop a record that is published now, whoever scheduled it. */
  dropPublished(id: string): void {
    this.st('DELETE FROM scheduled WHERE id = ?').run(id);
  }

  /** Drop those that failed before a time. */
  dropFailed(before: string): void {
    this.st('DELETE FROM scheduled WHERE failed IS NOT NULL AND failed <= ?').run(before);
  }

  /** Read a batch at a time, in the order of `terms_published`, so that the Store may delete what it's given. */
  *involving(who: string, until: string): Iterable<AnkhRecord> {
    for (const field of ['author', DELETER, 'author' + HIDDEN, DELETER + HIDDEN]) {
      for (let published = LEAST, tie = LEAST; ; ) {
        const rows = this.st(
          'SELECT t.published, t.tie, r.json FROM terms t JOIN records r ON r.seq = t.seq WHERE t.field = ? AND t.value = ? AND t.published <= ? AND (t.published, t.tie) > (?, ?) ORDER BY t.published, t.tie LIMIT 256',
        ).all(field, who, until, published, tie) as { published: string; tie: string; json: string }[];
        for (const r of rows) yield JSON.parse(r.json) as AnkhRecord;
        if (rows.length < 256) break;
        ({ published, tie } = rows.at(-1)!);
      }
    }
  }

  deletion(name: string, by?: string): string | undefined {
    const [field, value] = by === undefined ? [DELETES, name] : [DELETES_BY, `${name} ${by}`];
    return (this.st('SELECT published FROM terms WHERE field = ? AND value = ? ORDER BY published DESC LIMIT 1').get(field, value) as { published: string } | undefined)?.published;
  }

  bin(id: string, now: number, rolled: boolean, deleters: readonly string[]): void {
    this.transaction(() => {
      const r = this.st(
        'INSERT OR REPLACE INTO bin (id, key, address, published, updated, received, binned, rolled, json) SELECT id, key, address, published, updated, received, ?, ?, json FROM records WHERE id = ? RETURNING json',
      ).get(now, rolled ? 1 : 0, id) as { json: string } | undefined;
      if (!r) return;
      const { author } = JSON.parse(r.json) as AnkhRecord;
      for (const who of new Set([author, ...deleters])) this.st('INSERT OR IGNORE INTO bin_of (who, id) VALUES (?, ?)').run(who, id);
      this.delete(id);
    });
  }

  private binnedOf(rows: unknown[]): Binned[] {
    return (rows as { json: string; received: string }[]).map((r) => ({ record: JSON.parse(r.json) as AnkhRecord, received: r.received }));
  }

  binned(id: string): Binned | undefined {
    return this.binnedOf(this.st('SELECT json, received FROM bin WHERE id = ?').all(id))[0];
  }

  mark(name: string): void {
    // An id has no colon, as an address does.
    this.st(`UPDATE bin SET marked = 1 WHERE ${name.includes(':') ? 'address' : 'id'} = ?`).run(name);
  }

  marked(limit: number): Binned[] {
    return this.binnedOf(this.st('SELECT json, received FROM bin WHERE marked = 1 LIMIT ?').all(limit));
  }

  *binnedInvolving(who: string, until: string): Iterable<AnkhRecord> {
    for (let after = LEAST; ; ) {
      const rows = this.st('SELECT b.id, b.published, b.json FROM bin_of o JOIN bin b ON b.id = o.id WHERE o.who = ? AND o.id > ? ORDER BY o.id LIMIT 256').all(who, after) as { id: string; published: string; json: string }[];
      for (const r of rows) if (r.published <= until) yield JSON.parse(r.json) as AnkhRecord;
      if (rows.length < 256) return;
      after = rows.at(-1)!.id;
    }
  }

  rolled(key: string, upto: string | undefined, limit: number): Binned[] {
    const upTo = upto === undefined ? '' : ' AND received <= ?';
    return this.binnedOf(this.st(`SELECT json, received FROM bin WHERE rolled = 1 AND key = ?${upTo} ORDER BY received LIMIT ?`).all(key, ...(upto === undefined ? [] : [upto]), limit));
  }

  setRolled(id: string, rolled: boolean): void {
    this.st('UPDATE bin SET rolled = ?, marked = 0 WHERE id = ?').run(rolled ? 1 : 0, id);
  }

  unbin(id: string): void {
    if (this.st('DELETE FROM bin WHERE id = ?').run(id).changes > 0) this.st('DELETE FROM bin_of WHERE id = ?').run(id);
  }

  emptyBin(before: number, limit: number): void {
    this.transaction(() => {
      for (const { id } of this.st('SELECT id FROM bin WHERE binned < ? ORDER BY binned LIMIT ?').all(before, limit) as { id: string }[]) this.unbin(id);
    });
  }

  signedSince({ key, after, upto }: Rollback, since: string, limit: number): Row[] {
    // What was received later has a higher seq than any that time gives (02 §4.2), so the index starts there. One that came back has a higher one still, but not its time.
    const from = Math.max(after, Date.parse(since) * 1_000);
    const st = this.st(
      'SELECT r.seq, r.json FROM terms t INDEXED BY terms_arrival CROSS JOIN records r ON r.seq = t.seq WHERE t.field = ? AND t.value = ? AND t.seq > ? AND t.seq <= ? AND r.received > ? ORDER BY t.seq LIMIT ?',
    );
    const rows = ['key', 'key' + HIDDEN].flatMap((field) => st.all(field, key, from, upto, since, limit) as { seq: number; json: string }[]);
    return rows.sort((a, b) => a.seq - b.seq).slice(0, limit).map((r) => this.row(r)!);
  }

  rollbacks(): Rollback[] {
    return this.st('SELECT key, author, after, upto FROM rollbacks').all() as unknown as Rollback[];
  }

  setRollback({ key, author, after, upto }: Rollback): void {
    this.st('INSERT OR REPLACE INTO rollbacks (key, author, after, upto) VALUES (?, ?, ?, ?)').run(key, author, after, upto);
  }

  endRollback(key: string): void {
    this.st('DELETE FROM rollbacks WHERE key = ?').run(key);
  }

  cursorKey(): Uint8Array {
    return this.key;
  }

  definition(kind: string): Definition | undefined {
    const r = this.st('SELECT json FROM definitions WHERE kind = ?').get(kind) as { json: string } | undefined;
    return r && (JSON.parse(r.json) as Definition);
  }

  addDefinition(kind: string, d: Definition): void {
    this.st('INSERT OR IGNORE INTO definitions (kind, json) VALUES (?, ?)').run(kind, JSON.stringify(d));
  }

  *arrivedBy(time: number): Iterable<Row> {
    for (let after = 0; ; ) {
      const rows = this.st('SELECT seq, json FROM records WHERE seq > ? AND seq <= ? ORDER BY seq LIMIT 256').all(after, time * 1_000) as { seq: number; json: string }[];
      for (const r of rows) yield this.row(r)!;
      if (rows.length < 256) return;
      after = Number(rows.at(-1)!.seq);
    }
  }

  lastSeq(): number {
    // AUTOINCREMENT has SQLite keep it, though the record is gone.
    return (this.st("SELECT seq FROM sqlite_sequence WHERE name = 'records'").get() as { seq: number } | undefined)?.seq ?? 0;
  }

  transaction<T>(fn: () => T): T {
    if (this.depth > 0) {
      this.depth++;
      try {
        return fn();
      } finally {
        this.depth--;
      }
    }
    this.db.exec('BEGIN IMMEDIATE');
    this.depth = 1;
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    } finally {
      this.depth = 0;
    }
  }

  // -------------------------------------------------------------------------
  // Queries

  /** How many rows `terms` has for a value, counted up to ESTIMATE_CAP. */
  private estimate(field: string, values: Value[]): number {
    const sample = values.slice(0, 16);
    let n = 0;
    for (const v of sample) n += (this.st(`SELECT count(*) AS n FROM (SELECT 1 FROM terms WHERE field = ? AND value = ? LIMIT ${ESTIMATE_CAP})`).get(field, v) as { n: number }).n;
    return Math.round((n * values.length) / sample.length);
  }

  /** What SQL checks of every candidate, on `records` as r: expiry, current versions, and the conditions on columns. */
  private filters(o: Pick<ScanOptions, 'where' | 'versions' | 'now'>, conds: Cond[], part: Part = 'open'): Where {
    const w = new Where();
    if (part !== 'both') w.add(`r.hidden = ${part === 'open' ? 0 : 1}`);
    w.add('(r.expires IS NULL OR r.expires > ?)', o.now);
    for (const c of conds) {
      if ('eq' in c && COLUMNS.has(c.field) && c.eq.length <= 1_000) w.in(`r.${c.field}`, c.eq);
      // What opens a hidden record doesn't always have its kind, which the filter must name.
      else if ('eq' in c && c.field === 'kind' && part !== 'open') w.add(`(r.hidden = 0 OR r.kind IN ${AMONG})`, JSON.stringify(c.eq));
      if ('eq' in c && TIMES.has(c.field)) w.in(`r.${c.field}`, c.eq);
      if ('range' in c && TIMES.has(c.field)) for (const r of c.range) w.add(`r.${c.field} ${SQL_OP[r.op]} ?`, r.v);
      if ('exists' in c && (COLUMNS.has(c.field) || c.field === 'expires')) w.add(`r.${c.field} IS NOT NULL`);
      // Body values are looked up by the record's seq, among its few terms, so SQL skips what can't match.
      if ('eq' in c && c.field.startsWith('body.') && c.eq.length > 0 && c.eq.length <= 1_000) {
        w.add(`EXISTS (SELECT 1 FROM terms x WHERE x.seq = r.seq AND x.field = ? AND x.value IN (${c.eq.map(() => '?').join(', ')}))`, c.field, ...c.eq);
      }
      if ('range' in c && c.field.startsWith('body.')) inRange(c.field, c.range, w);
    }
    const arrived = this.arrived(conds);
    if (arrived) w.add('r.seq > ? AND r.seq < ?', arrived.after, arrived.before);
    if (o.versions === 'current') w.add('r.current = 1');
    return w;
  }

  /** What SQL checks of the `meta` values it has, apart from `filters`, since few records may meet it: a scan in order says which it passed over. */
  private checks(conds: Cond[]): Where {
    const w = new Where();
    for (const c of conds) {
      const meta = META[c.field];
      if (!meta) continue;
      if ('eq' in c && c.eq.length <= 1_000 && c.eq.every((v) => typeof v === meta.type)) w.in(meta.sql, c.eq);
      if ('range' in c) for (const r of c.range) if (typeof r.v === meta.type) w.add(meta.sql + ' ' + SQL_OP[r.op] + ' ?', r.v);
    }
    return w;
  }

  /** The rows of `records` that a condition on size or work finds by its index, if it can, each with how many, counted up to ESTIMATE_CAP. */
  private measured(conds: Cond[]): { from: string; params: SQLInputValue[]; estimate: number }[] {
    const out: { from: string; params: SQLInputValue[]; estimate: number }[] = [];
    for (const c of conds) {
      const worked = c.field.startsWith(WORK);
      if (c.field !== 'meta.bytes' && !worked) continue;
      const w = this.checks([c]);
      if (w.parts.length === 0) continue;
      let from = 'records r INDEXED BY records_bytes WHERE r.hidden = 0' + w.sql;
      if (worked) {
        // Records without work have no row to find, so only what they don't meet is looked up.
        const some = 'eq' in c ? c.eq.length > 0 && c.eq.every((v) => (v as number) > 0) : 'range' in c && c.range.some((r) => (r.op === '$gte' && (r.v as number) > 0) || (r.op === '$gt' && (r.v as number) >= 0));
        if (!some) continue;
        from = 'work w INDEXED BY work_bits CROSS JOIN records r ON r.seq = w.seq WHERE w.hidden = 0 AND w.alg = ?' + w.sql.replaceAll(META[c.field]!.sql, 'w.bits');
        w.params.unshift(c.field.slice(WORK.length));
      }
      const { n } = this.st('SELECT count(*) AS n FROM (SELECT 1 FROM ' + from + ' LIMIT ' + ESTIMATE_CAP + ')').get(...w.params) as { n: number };
      out.push({ from, params: w.params, estimate: n });
    }
    return out.sort((a, b) => a.estimate - b.estimate);
  }

  /** What the ranges on `meta.seq` among some conditions come to, if there are any. A bound that isn't a number the Store checks. */
  private arrived(conds: Cond[]): Span | undefined {
    const ranges = conds.flatMap((c) => ('range' in c && c.field === SEQ ? c.range : []));
    if (ranges.length === 0) return undefined;
    const span: Span = { after: 0, before: Number.MAX_SAFE_INTEGER };
    for (const { op, v } of ranges) {
      if (typeof v !== 'number') continue;
      if (op === '$gt') span.after = Math.max(span.after, v);
      if (op === '$gte') span.after = Math.max(span.after, v - 1);
      if (op === '$lt') span.before = Math.min(span.before, v);
      if (op === '$lte') span.before = Math.min(span.before, v + 1);
    }
    return span;
  }

  /** The `terms` lookups a query could read by, each with how many rows it has, counted up to ESTIMATE_CAP. */
  private lookups(conds: Cond[], suffix = ''): Lookup[] {
    const out: Lookup[] = [];
    const author = conds.find((c): c is Cond & { eq: Value[] } => c.field === 'author' && 'eq' in c);
    const kind = conds.find((c): c is Cond & { eq: Value[] } => c.field === 'kind' && 'eq' in c);
    if (author && kind && author.eq.length * kind.eq.length <= MAX_RUNS) {
      const values = author.eq.flatMap((a) => kind.eq.map((k) => `${a} ${k}`));
      out.push({ field: AUTHOR_KIND + suffix, values, estimate: this.estimate(AUTHOR_KIND + suffix, values) });
    }
    for (const c of conds) {
      const name = termField(c.field);
      if (name === undefined) continue;
      const field = name + suffix;
      if ('eq' in c && c.eq.length <= MAX_RUNS) out.push({ field, values: c.eq, estimate: c.eq.length === 0 ? 0 : this.estimate(field, c.eq), cond: c });
    }
    // Estimates stop counting at ESTIMATE_CAP, so ties go to the field that usually has fewer records. If there's nothing to find, to the one with the fewest values to look up.
    return out.sort((a, b) => a.estimate - b.estimate || (a.estimate === 0 && a.values.length - b.values.length) || selectivity(a.field) - selectivity(b.field));
  }

  /** The FTS5 query for a `$text` search: what it must find (08 §3). What it excludes, the Store checks. */
  private static match(search: string): string {
    return parseSearch(search)
      .filter((t) => !t.exclude)
      .map((t) => (t.phrase ? `"${t.words.join(' ')}"` : t.words.map((x) => `"${x}"`).join(' AND ')))
      .join(' AND ');
  }

  scan(o: ScanOptions): Scan {
    const { conds, search } = conditions(o.where);
    const opens = o.opens && [...new Set(o.opens)];
    const checks = this.checks(conds);

    // An id is a lookup, whatever else the query asks. So is a URI. A hidden record's body values are under other fields, so the Store checks those.
    const ids = conds.find((c): c is Cond & { eq: Value[] } => c.field === 'id' && 'eq' in c)?.eq;
    const uris = urisIn(conds);
    if (ids || uris) {
      const w = this.filters(o, conds.filter((c) => !c.field.startsWith('body.')), 'both').and(checks);
      // With the +, SQLite checks a record's few terms against the list, rather than look each of the list up among them.
      if (opens) w.add(`(r.hidden = 0 OR EXISTS (SELECT 1 FROM terms x WHERE x.seq = r.seq AND x.field = '${OPENS}' AND +x.value IN ${AMONG}))`, JSON.stringify(opens));
      const found = ids ? { sql: `r.id IN (${marks(ids)})`, params: ids } : byUri(uris!);
      return this.set({ from: `records r WHERE ${found.sql}${w.sql}`, params: [...found.params, ...w.params] });
    }
    // Best matches first: in the order of the search index's own ranking. Hidden records have none, so with those the Store ranks them all.
    if (search !== undefined && o.sort === 'meta.score' && this.rank && opens?.length === 0) return { rows: this.ranked(SqliteBackend.match(search), o, this.filters(o, conds)), sorted: true };
    const open = this.plan(o, conds, search);
    if (opens?.length === 0) return 'runs' in open ? { rows: this.merged(open.runs, o.dir), sorted: true } : this.set(open);

    const column = timeColumn(o.sort);
    const w = this.filters(o, conds.map(ofHidden), 'hidden');
    const all = w.and(checks);
    /** Hidden records with a value of a field of `terms`. */
    const having = (field: string, list: string, values: Value[]): Rows => ({ from: `terms t JOIN records r ON r.seq = t.seq WHERE t.field = ? AND t.value IN ${list}${all.sql}`, params: [field, ...values, ...all.params] });
    if (opens === undefined) {
      const lookup = this.lookups(conds, HIDDEN)[0];
      const hidden = this.set(lookup ? having(lookup.field, `(${marks(lookup.values)})`, lookup.values) : { from: `records r WHERE 1${all.sql}`, params: all.params });
      return SqliteBackend.together('runs' in open ? { rows: this.merged(open.runs, o.dir), sorted: true } : this.set(open), hidden);
    }
    // What is opened is read by what opens it alone, or how much is read would tell how many other records meet the conditions.
    if (!column && !o.sort.startsWith('body.')) return SqliteBackend.together(this.set(open as Rows), this.set(having(OPENS, AMONG, [JSON.stringify(opens)])));
    const opened = column ? this.runs(OPENS, opens, column, o, w, this.arrived(conds), checks) : [this.inOrder(having(OPENS, AMONG, [JSON.stringify(opens)]), o, HIDDEN)];
    return { rows: this.merged([...('runs' in open ? open.runs : [this.inOrder(open, o)]), ...opened], o.dir), sorted: true };
  }

  /** The rows of two scans, in any order. */
  private static together(a: Scan, b: Scan): Scan {
    return {
      sorted: false,
      rows: {
        *[Symbol.iterator]() {
          yield* a.rows;
          yield* b.rows;
        },
      },
    };
  }

  /** How to read the records open to all that may match. In runs, if the sort is one that an index has. */
  private plan(o: ScanOptions, conds: Cond[], search: string | undefined): Planned {
    const column = timeColumn(o.sort);
    const checks = this.checks(conds);
    /** What a scan in order checks, but for `checks`, of which it says what they leave out. */
    const inOrder = this.filters(o, conds);
    const w = inOrder.and(checks);

    // Which condition to read by: the one with the fewest records.
    const plans: Plan[] = this.lookups(conds).map((l) => ({ type: 'terms', ...l }));
    for (const c of conds) {
      const field = termField(c.field);
      if (field === undefined || !(field.startsWith('body.') || field === DELETES)) continue;
      if ('range' in c) {
        // Every bound, since one value meets them all (08 §2).
        const cond = c.range.map((r) => `t.value ${SQL_OP[r.op]} ?`).join(' AND ');
        plans.push(this.termSet(field, cond, c.range.map((r) => r.v), w));
      }
      if ('exists' in c) plans.push(this.termSet(field, '1', [], w));
      if ('prefix' in c && field !== DELETES) {
        // Read by any of its words, the last by how it starts. The Store checks that they're in a row.
        const last = c.prefix.at(-1)!;
        plans.push(this.termSet(`${field}${PREFIX}`, 't.value >= ? AND t.value < ?', [last, `${last}\u{10FFFF}`], w));
        for (const x of c.prefix.slice(0, -1)) plans.push(this.termSet(`${field}${PREFIX}`, 't.value = ?', [x], w));
      }
    }
    if (search !== undefined) {
      const match = SqliteBackend.match(search);
      const n = (this.st(`SELECT count(*) AS n FROM (SELECT 1 FROM fts WHERE fts MATCH ? LIMIT ${ESTIMATE_CAP})`).get(match) as { n: number }).n;
      plans.push({ type: 'set', from: `fts JOIN records r ON r.seq = fts.rowid WHERE fts MATCH ?${w.sql}`, params: [match, ...w.params], estimate: n });
    }
    for (const m of this.measured(conds)) plans.push({ type: 'set', from: m.from + w.sql, params: [...m.params, ...w.params], estimate: m.estimate });
    const arrived = this.arrived(conds);
    if (arrived) {
      const n = (this.st(`SELECT count(*) AS n FROM (SELECT 1 FROM records WHERE hidden = 0 AND seq > ? AND seq < ? LIMIT ${ESTIMATE_CAP})`).get(arrived.after, arrived.before) as { n: number }).n;
      plans.push({ type: 'set', from: `records r WHERE 1${w.sql}`, params: w.params, estimate: n });
    }
    if (column) plans.push({ type: 'records', estimate: Infinity });

    // The fewest records first; a set read in any order only if it is small, since it is read whole.
    plans.sort((a, b) => a.estimate - b.estimate);
    // Sorted by a body path: its values in order, unless a condition finds few enough records to sort.
    if (o.sort.startsWith('body.') && !(plans[0] && plans[0].estimate < ESTIMATE_CAP)) {
      return { runs: [this.sortedByValue(`${o.sort}${SORTED}`, o, inOrder)] };
    }
    const ordered = column ? plans.find((p) => p.type !== 'set') : undefined;
    let plan = plans[0];
    if (plan?.type === 'set' && plan.estimate >= ESTIMATE_CAP && ordered) plan = ordered;
    if (plan?.type === 'terms' && !column) {
      return { from: `terms t JOIN records r ON r.seq = t.seq WHERE t.field = ? AND t.value IN (${marks(plan.values)})${w.sql}`, params: [plan.field, ...plan.values, ...w.params] };
    }
    if (plan?.type === 'terms') return { runs: this.runs(plan.field, plan.values, column!, o, inOrder, arrived, checks) };
    if (plan?.type === 'records') return { runs: [this.ordered(column!, o, inOrder, arrived, checks)] };
    return plan?.type === 'set' ? plan : { from: `records r WHERE 1${w.sql}`, params: w.params };
  }

  /**
   * Count in SQL alone, when SQL decides the filter exactly (see `exactly`)
   * and one of its values can be looked up. Undefined otherwise, and the Store
   * reads the records.
   */
  count(o: { where: Filter; versions: 'current' | 'all'; now: string }): Counted | undefined {
    const c = this.counted(o);
    if (!c) return undefined;
    const n = c.once ? 'count(*)' : 'count(DISTINCT r.seq)';
    const row = this.st('SELECT ' + n + ' AS n, json_group_array(json_array(r.id, r.expires)) FILTER (WHERE r.expires IS NOT NULL) AS expiring FROM ' + c.from).get(...c.params) as { n: number; expiring: string };
    return { count: row.n, expiring: JSON.parse(row.expiring) as [string, string][] };
  }

  /** As `count`, but of who wrote them, leaving out nobody. */
  countAuthors(o: { where: Filter; versions: 'current' | 'all'; now: string }): number | undefined {
    const c = this.counted(o);
    return c && (this.st('SELECT count(DISTINCT r.author) AS n FROM ' + c.from + ' AND r.author <> ?').get(...c.params, NOBODY) as { n: number }).n;
  }

  /** The rows of `records` (as `r`) that a count counts, and whether each is there once. */
  private counted(o: { where: Filter; versions: 'current' | 'all'; now: string }): { from: string; params: SQLInputValue[]; once: boolean } | undefined {
    const exact = new Where();
    if (!exactly(o.where, exact)) return undefined;
    const { conds } = conditions(o.where);
    const w = this.filters(o, []);
    const uris = urisIn(conds);
    let from: string;
    let found: SQLInputValue[];
    /** One value has each record once, so only several can find one twice. */
    let once = false;
    if (uris) {
      const { sql, params } = byUri(uris);
      from = `records r WHERE ${sql}`;
      found = params;
    } else {
      const lookup = this.lookups(conds)[0];
      if (!lookup) return undefined;
      const measured = this.measured(conds)[0];
      if (measured && measured.estimate < Math.min(lookup.estimate, ESTIMATE_CAP)) {
        from = measured.from;
        found = measured.params;
        once = true;
      } else {
        // Ranges of time are on `terms` too, whose indexes have both times, so that only what's in them is read.
        const times = new Where();
        for (const c of conds) if ('range' in c && (c.field === 'published' || c.field === 'updated')) for (const r of c.range) times.add(`t.${c.field} ${SQL_OP[r.op]} ?`, r.v);
        from = `terms t JOIN records r ON r.seq = t.seq WHERE t.field = ? AND t.value IN (${lookup.values.map(() => '?').join(', ')})${times.sql}`;
        found = [lookup.field, ...lookup.values, ...times.params];
        once = lookup.values.length === 1;
      }
    }
    from += w.sql + exact.sql;
    return { from, params: [...found, ...w.params, ...exact.params], once };
  }

  /**
   * What a filter matches, by `updated` and then id, when SQL decides it
   * exactly, for a count with `split` (08 §11.1). `records_updated` has all
   * that takes, so no record is read, unless a condition finds few enough, or
   * is on what that index doesn't have.
   */
  entries(o: { where: Filter; versions: 'current' | 'all'; now: string; after?: Entry; upto?: Entry; limit?: number }): ExpiringEntry[] | undefined {
    type Found = ExpiringEntry[];
    const exact = new Where();
    if (!exactly(o.where, exact)) return undefined;
    const { conds } = conditions(o.where);
    const w = this.filters(o, []);
    const rest = w.sql + exact.sql;
    const params = [...w.params, ...exact.params];
    /** Between which entries, in the columns of a table. */
    const between = (t: string) => {
      const b = new Where();
      if (o.after) b.add('(' + t + '.updated, ' + t + '.tie) > (?, ?)', o.after.updated, o.after.id);
      if (o.upto) b.add('(' + t + '.updated, ' + t + '.tie) <= (?, ?)', o.upto.updated, o.upto.id);
      return b;
    };
    const limited = o.limit !== undefined && Number.isFinite(o.limit) ? ' LIMIT ' + o.limit : '';
    const select = 'r.tie AS id, r.updated, r.expires';
    const order = ' ORDER BY r.updated, r.tie';
    const b = between('r');
    const uris = urisIn(conds);
    if (uris) {
      const found = byUri(uris);
      return this.st('SELECT ' + select + ' FROM records r WHERE ' + found.sql + b.sql + rest + order).all(...found.params, ...b.params, ...params) as unknown as Found;
    }
    const lookup = this.lookups(conds)[0];
    // Little is between two entries, so a kind's are looked up there, though it has many.
    if (lookup && (lookup.field !== 'kind' || lookup.estimate < ESTIMATE_CAP || (o.after && o.upto))) {
      // The range of time is on `terms` too, so that a part of what's there is found by its index.
      const t = between('t');
      for (const c of conds) if ('range' in c && c.field === 'updated') for (const r of c.range) t.add('t.updated ' + SQL_OP[r.op] + ' ?', r.v);
      // One value has its records in order, each once. Several have to be sorted, which reads them all.
      const one = lookup.values.length === 1;
      const sql =
        'SELECT ' + (one ? '' : 'DISTINCT ') + select + ' FROM terms t ' + (one ? 'CROSS ' : '') + 'JOIN records r ON r.seq = t.seq WHERE t.field = ? AND t.value IN (' + lookup.values.map(() => '?').join(', ') + ')' +
        t.sql + rest + (one ? ' ORDER BY t.updated, t.tie' + limited : order);
      return this.st(sql).all(lookup.field, ...lookup.values, ...t.params, ...params) as unknown as Found;
    }
    return this.st('SELECT ' + select + ' FROM records r INDEXED BY records_updated WHERE 1' + b.sql + rest + order + limited).all(...b.params, ...params) as unknown as Found;
  }

  /** A plan that reads the rows of `terms` for a field that meet a condition, in any order. */
  private termSet(field: string, cond: string, params: SQLInputValue[], w: Where): Plan {
    const n = (this.st(`SELECT count(*) AS n FROM (SELECT 1 FROM terms t WHERE t.field = ? AND ${cond} LIMIT ${ESTIMATE_CAP})`).get(field, ...params) as { n: number }).n;
    return {
      type: 'set',
      from: `terms t JOIN records r ON r.seq = t.seq WHERE t.field = ? AND ${cond}${w.sql}`,
      params: [field, ...params, ...w.params],
      estimate: n,
    };
  }

  /** Rows in any order. */
  private set({ from, params }: Rows): Scan {
    // Only by a term is a record there more than once.
    const st = this.st(`SELECT ${from.startsWith('terms ') ? 'DISTINCT ' : ''}r.seq, r.json FROM ${from}`);
    const self = this;
    return {
      sorted: false,
      rows: {
        *[Symbol.iterator]() {
          // Read lazily, so that a store that stops reading early doesn't fetch the rest.
          for (const r of st.iterate(...params) as Iterable<{ seq: number; json: string }>) yield self.row(r)!;
        },
      },
    };
  }

  /**
   * The SQL that pages through records in order after a position, reading
   * from `terms` or `records`. A run from `terms` leaves out the JSON, which
   * is fetched for the rows sent, since merged runs read ahead. The position
   * is compared as a pair, which SQLite finds in the index: with an OR of the
   * two it reads everything before it again.
   */
  private orderedSql(from: 'terms' | 'records', column: string, dir: 1 | -1, w: Where, checks: Where): string {
    const t = from === 'terms' ? 't' : 'r';
    const cmp = dir === -1 ? '<' : '>';
    const order = dir === -1 ? 'DESC' : 'ASC';
    const current = from === 'terms' && w.parts.includes('r.current = 1') ? ' AND t.current = 1' : '';
    const source = from === 'terms' ? 'terms t JOIN records r ON r.seq = t.seq WHERE t.field = ? AND t.value = ?' : `records r INDEXED BY records_${column} WHERE 1`;
    return `SELECT r.seq${SqliteBackend.shown(from, checks)}, ${t}.${column} AS sv, ${t}.tie FROM ${source}${current} AND (${t}.${column}, ${t}.tie) ${cmp} (?, ?)${w.sql} ORDER BY ${t}.${column} ${order}, ${t}.tie ${order} LIMIT ?`;
  }

  /** What a run in order gives of a row besides its place: its JSON, from `records`; and with checks, whether it meets them, and the JSON only then. */
  private static shown(from: 'terms' | 'records', checks: Where): string {
    if (checks.parts.length === 0) return from === 'records' ? ', r.json' : '';
    const met = checks.parts.join(' AND ');
    return from === 'records' ? ', CASE WHEN ' + met + ' THEN r.json END AS json' : ', (' + met + ') AS ok';
  }

  /** The row of a run, or that it was passed over. */
  private rowOf(r: DbRow): Row | Passed {
    if (r.ok === 0 || r.json === null) return { passed: { value: r.sv, id: r.tie } };
    return this.row((r.json === undefined ? this.st('SELECT seq, json FROM records WHERE seq = ?').get(r.seq) : r) as { seq: number; json: string })!;
  }

  /** A run of rows in order, fetched a few at a time, growing: `first` rows, then four times as many, up to 1,024. */
  private *run(sql: string, key: SQLInputValue[], o: ScanOptions, w: Where, first: number, start: SQLInputValue[]): Generator<DbRow> {
    let place = start;
    for (let size = first; ; size = Math.min(size * 4, 1_024)) {
      const rows = this.st(sql).all(...key, ...place, ...w.params, size) as unknown as DbRow[];
      yield* rows;
      if (rows.length < size) return;
      const last = rows.at(-1)!;
      place = [last.sv, ...(last.published === undefined ? [] : [last.published]), last.tie];
    }
  }

  /** Where a run starts: after the position, or before everything. */
  private static start(o: ScanOptions): [string, string] {
    if (o.after) return [String(o.after.value), o.after.id];
    // A time after every timestamp, or before, and a tie past every tie.
    return o.dir === -1 ? ['\u{10FFFF}', GREATEST] : ['', LEAST];
  }

  /** A run of rows in the order they were stored: as `run`, of those in `span` past the position. */
  private *arrivals(from: 'terms' | 'records', key: SQLInputValue[], o: ScanOptions, w: Where, first: number, span: Span | undefined, checks: Where): Generator<DbRow> {
    let { after, before } = span ?? { after: 0, before: Number.MAX_SAFE_INTEGER };
    if (o.after && o.dir === 1) after = Math.max(after, Number(o.after.value));
    if (o.after && o.dir === -1) before = Math.min(before, Number(o.after.value));
    const t = from === 'terms' ? 't' : 'r';
    const current = from === 'terms' && w.parts.includes('r.current = 1') ? ' AND t.current = 1' : '';
    const source = from === 'terms' ? 'terms t JOIN records r ON r.seq = t.seq WHERE t.field = ? AND t.value = ?' : 'records r INDEXED BY records_open WHERE 1';
    const sql = `SELECT r.seq${SqliteBackend.shown(from, checks)}, r.seq AS sv, r.tie FROM ${source}${current} AND ${t}.seq > ? AND ${t}.seq < ?${w.sql} ORDER BY ${t}.seq ${o.dir === -1 ? 'DESC' : 'ASC'} LIMIT ?`;
    for (let size = first; ; size = Math.min(size * 4, 1_024)) {
      const rows = this.st(sql).all(...checks.params, ...key, after, before, ...w.params, size) as unknown as DbRow[];
      yield* rows;
      if (rows.length < size) return;
      if (o.dir === 1) after = rows.at(-1)!.seq;
      else before = rows.at(-1)!.seq;
    }
  }

  /** All of `records` in order. */
  private ordered(column: string, o: ScanOptions, w: Where, span: Span | undefined, checks: Where): Generator<DbRow> {
    return column === 'seq' ? this.arrivals('records', [], o, w, 16, span, checks) : this.run(this.orderedSql('records', column, o.dir, w, checks), checks.params, o, w, 16, SqliteBackend.start(o));
  }

  /** Records with a value at a path indexed `sort`, in order of the value, then `published`, then the id (03 §7.4, 08 §5). */
  private sortedByValue(field: string, o: ScanOptions, w: Where): Generator<DbRow> {
    const cmp = o.dir === -1 ? '<' : '>';
    const order = o.dir === -1 ? 'DESC' : 'ASC';
    const current = w.parts.includes('r.current = 1') ? ' AND t.current = 1' : '';
    const sql = `SELECT r.seq, r.json, t.value AS sv, t.published, t.tie FROM terms t JOIN records r ON r.seq = t.seq WHERE t.field = ? AND substr(t.field, -1) = '${SORTED}'${current} AND (t.value, t.published, t.tie) ${cmp} (?, ?, ?)${w.sql} ORDER BY t.value ${order}, t.published ${order}, t.tie ${order} LIMIT ?`;
    return this.run(sql, [field], o, w, 16, SqliteBackend.startOfValues(o));
  }

  /** A run of rows that no index has in order, past the position, sorted whole for each page. `suffix` is of their terms. */
  private *inOrder({ from, params }: Rows, o: ScanOptions, suffix = ''): Generator<DbRow> {
    const column = timeColumn(o.sort);
    const [value, given, start] = column
      ? [`r.${column}`, [], o.after ? (column === 'seq' ? [Number(o.after.value), o.after.id] : SqliteBackend.start(o)) : undefined]
      : ['(SELECT x.value FROM terms x WHERE x.seq = r.seq AND x.field = ?)', [`${o.sort}${SORTED}${suffix}`], o.after && SqliteBackend.startOfValues(o)];
    const place = column ? ['sv', 'tie'] : ['sv', 'published', 'tie'];
    const past = start ? ` AND (${place.join(', ')}) ${o.dir === -1 ? '<' : '>'} (${marks(start)})` : '';
    const sql = `SELECT * FROM (SELECT DISTINCT r.seq, ${value} AS sv, ${column ? '' : 'r.published, '}r.tie FROM ${from}) WHERE sv IS NOT NULL${past} ORDER BY ${place.map((x) => `${x} ${o.dir === -1 ? 'DESC' : 'ASC'}`).join(', ')}`;
    yield* this.st(sql).iterate(...given, ...params, ...(start ?? [])) as Iterable<unknown> as Iterable<DbRow>;
  }

  /** Where a run in order of a body value starts. */
  private static startOfValues(o: ScanOptions): SQLInputValue[] {
    if (o.after) return [o.after.value as string | number, o.after.published ?? LEAST, o.after.id];
    return o.dir === -1 ? [ABOVE_VALUES, GREATEST, GREATEST] : [-Infinity, LEAST, LEAST];
  }

  /** A run for each value of a field of `terms`. */
  private runs(field: string, values: Value[], column: string, o: ScanOptions, w: Where, span: Span | undefined, checks: Where): Generator<DbRow>[] {
    const sql = this.orderedSql('terms', column, o.dir, w, checks);
    const distinct = [...new Set(values)];
    // Many runs read a few rows each to start: most of them never reach the page.
    const first = distinct.length > 16 ? 2 : 16;
    return distinct.map((v) => (column === 'seq' ? this.arrivals('terms', [field, v], o, w, first, span, checks) : this.run(sql, [...checks.params, field, v], o, w, first, SqliteBackend.start(o))));
  }

  /** Runs merged in order, each record once. */
  private *merged(runs: Generator<DbRow>[], dir: 1 | -1): Generator<Row | Passed> {
    type Run = { it: Generator<DbRow>; cur: DbRow };
    // Times, `seq` and ids compare as they are. Only values from a body, whose rows have `published` besides, may be of either type and any text.
    const plain = <T>(a: T, b: T) => (a === b ? 0 : a < b ? -1 : 1);
    const order = (a: DbRow, b: DbRow) => (a.published === undefined ? plain(a.sv, b.sv) : compareSort(a.sv, b.sv) || plain(a.published, b.published!)) || plain(a.tie, b.tie);
    const heap = new Heap<Run>((a, b) => order(a.cur, b.cur) * dir < 0);
    for (const it of runs) {
      const next = it.next();
      if (!next.done) heap.push({ it, cur: next.value });
    }
    let last = -1;
    try {
      while (heap.size > 0) {
        const run = heap.pop()!;
        const seq = Number(run.cur.seq);
        if (seq !== last) yield this.rowOf(run.cur);
        last = seq;
        const next = run.it.next();
        if (!next.done) heap.push({ it: run.it, cur: next.value });
      }
    } finally {
      // One may be reading from the database still, if the page is full.
      for (const it of runs) it.return(undefined);
    }
  }

  /**
   * Records matching a search, best first, as FTS5's BM25 ranks them: its
   * score, as an integer, is the record's `meta.score` (02 §4.7 leaves how
   * well a record matches to each relay).
   */
  private *ranked(match: string, o: ScanOptions, w: Where): Generator<Row> {
    const sql = `SELECT r.seq, r.json, f.s AS sv, r.published, r.tie FROM (SELECT rowid, CAST(round(-bm25(fts) * 1000) AS INTEGER) AS s FROM fts WHERE fts MATCH ?) f JOIN records r ON r.seq = f.rowid WHERE (f.s, r.published, r.tie) < (?, ?, ?)${w.sql} ORDER BY f.s DESC, r.published DESC, r.tie DESC LIMIT ?`;
    const start = o.after && typeof o.after.value === 'number' ? [o.after.value, o.after.published ?? LEAST, o.after.id] : [Number.MAX_SAFE_INTEGER, GREATEST, GREATEST];
    for (const r of this.run(sql, [match], o, w, 64, start)) yield { ...this.row(r as { seq: number; json: string })!, score: Number(r.sv) };
  }
}

/**
 * For ref's tests (ANKH_BACKEND): a new backend in memory, ranking searches
 * as the reference does, since its tests check its order.
 */
export default function create(): SqliteBackend {
  return new SqliteBackend({ path: ':memory:', rank: false });
}

// 05 §2.2–2.3 and §2.6: queries in MongoDB's filter syntax, subqueries, and counts.
//
// `checkQuery` validates a query as a relay would before running it.
// `matches` tests one record against a filter whose subqueries have already
// been replaced by the sets they produce (see Store.query).

import { fail, isDigest, isObject, isTimestamp } from './codec.ts';
import { addressOf, HEADER, valuesAt, type AnkhRecord, type Value } from './record.ts';
import { FIELD_NAME, type IndexMap, type IndexMode } from './kinds.ts';
import { workOf } from './work.ts';

export type Scalar = string | number | boolean;
export type Filter = { [key: string]: unknown };

export interface Subquery {
  $from: Filter;
  $select: string;
}

export interface Query {
  where: Filter;
  sort?: Record<string, 1 | -1>;
  limit?: number;
  versions?: 'heads' | 'all';
}

/** A relay's limits on queries (05 §2.4, §5). */
export interface QueryLimits {
  maxQueryValues: number;
  maxSubqueryDepth: number;
  maxSubqueries: number;
  maxSubqueryValues: number;
}

export const DEFAULT_LIMITS: QueryLimits = {
  maxQueryValues: 1_000,
  maxSubqueryDepth: 2,
  maxSubqueries: 4,
  maxSubqueryValues: 10_000,
};

/** The sort for relevance, with `$text` (05 §2.2). */
export const SCORE = 'score';
const TIMESTAMP_FIELDS = new Set(['published', 'updated', 'expires']);
/** Members a filter can't name: `sig` and `nonce` aren't indexed (05 §2.4). */
const UNINDEXED = new Set(['sig', 'nonce']);
/** Members with one value, where `$all` could never match. `prev` is an array. */
// Made on first use: kinds.ts checks filters with this module, so it may load before record.ts has finished.
let singleValued: ReadonlySet<string> | undefined;
const isSingleValued = (field: string) => (singleValued ??= new Set([...HEADER.filter((m) => m !== 'prev'), ADDRESS])).has(field);
/** Not a member, but an addressable record's address, `ankh:<author>/<kind>/<slot>` (05 §2.2). Regular records have none. */
const ADDRESS = 'address';
const LOGIC = new Set(['$and', '$or', '$nor']);
const RANGE = new Set(['$gt', '$gte', '$lt', '$lte']);

function isScalar(x: unknown): x is Scalar {
  return typeof x === 'string' || typeof x === 'boolean' || (typeof x === 'number' && Number.isSafeInteger(x));
}

export function isSubquery(x: unknown): x is Subquery {
  return isObject(x) && '$from' in x;
}

/** A field a filter can name: a header member or a body path (05 §2.2). */
function checkPath(path: string, inElement: boolean): void {
  if (inElement) {
    if (!path.split('.').every((s) => FIELD_NAME.test(s))) fail('invalid', `not a field path: ${path}`);
    return;
  }
  if ((HEADER.includes(path) && !UNINDEXED.has(path)) || path === ADDRESS) return;
  const [first, ...rest] = path.split('.');
  if (first !== 'body' || rest.length === 0 || !rest.every((s) => FIELD_NAME.test(s))) {
    fail('invalid', `unknown field ${path}: name a member of the record or a body path like body.topics`);
  }
}

interface Check {
  limits: QueryLimits;
  depth: number;
  subqueries: { count: number };
  /** A filter on one record by itself (04 §5.3): no `$text`, `$prefix` or subqueries. */
  standalone?: boolean;
}

function checkValue(field: string, op: string, v: unknown): void {
  if (!isScalar(v)) fail('invalid', `${field}: ${op} takes a string, integer or boolean`);
  if (TIMESTAMP_FIELDS.has(field) && !isTimestamp(v)) fail('invalid', `${field}: compare it with a timestamp`);
}

function checkOperators(field: string, ops: Record<string, unknown>, c: Check, inElement: boolean): void {
  for (const [op, v] of Object.entries(ops)) {
    switch (op) {
      case '$eq':
      case '$ne':
        checkValue(field, op, v);
        break;
      case '$gt':
      case '$gte':
      case '$lt':
      case '$lte':
        checkValue(field, op, v);
        if (typeof v === 'boolean') fail('invalid', `${field}: ${op} compares strings or integers`);
        break;
      case '$in':
      case '$nin':
        if (isSubquery(v)) {
          if (c.standalone) fail('invalid', `${field}: a filter on one record has no subqueries`);
          if (inElement) fail('invalid', `${field}: subqueries can't be used inside $elemMatch`);
          checkSubquery(v, c);
          break;
        }
        if (!Array.isArray(v)) fail('invalid', `${field}: ${op} takes an array or a subquery`);
        if (v.length > c.limits.maxQueryValues) fail('unsupported', `${field}: more than ${c.limits.maxQueryValues} values`);
        v.forEach((x) => checkValue(field, op, x));
        break;
      case '$all':
        if (!inElement && isSingleValued(field)) fail('invalid', `${field} has one value, so $all could never match`);
        if (!Array.isArray(v)) fail('invalid', `${field}: $all takes an array`);
        if (v.length > c.limits.maxQueryValues) fail('unsupported', `${field}: more than ${c.limits.maxQueryValues} values`);
        v.forEach((x) => checkValue(field, op, x));
        break;
      case '$exists':
        if (typeof v !== 'boolean') fail('invalid', `${field}: $exists takes true or false`);
        break;
      case '$not':
        if (!isObject(v) || Object.keys(v).length === 0 || !Object.keys(v).every((k) => k.startsWith('$'))) {
          fail('invalid', `${field}: $not takes an object of operators`);
        }
        checkOperators(field, v, c, inElement);
        break;
      case '$elemMatch':
        if (!isObject(v)) fail('invalid', `${field}: $elemMatch takes a filter`);
        if (Object.keys(v).every((k) => k.startsWith('$') && !LOGIC.has(k))) checkOperators(field, v, c, true);
        else checkFilter(v, c, true);
        break;
      case '$work':
        if (inElement || field !== 'id') fail('invalid', `${field}: $work applies to id, whose hash shows the work`);
        if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > 256) fail('invalid', `${field}: $work takes a number of bits from 0 to 256`);
        break;
      case '$prefix':
        if (c.standalone) fail('invalid', `${field}: a filter on one record has no $prefix`);
        if (typeof v !== 'string' || words(v).length === 0) fail('invalid', `${field}: $prefix takes text`);
        break;
      case '$text':
        fail('invalid', `${field}: $text searches the whole record, at the top level of where`);
      default:
        fail('invalid', `${field}: unknown operator ${op}`);
    }
  }
}

function checkFilter(f: unknown, c: Check, inElement = false, top = false): void {
  if (!isObject(f)) fail('invalid', 'a filter is an object');
  for (const [k, v] of Object.entries(f)) {
    if (LOGIC.has(k)) {
      if (!Array.isArray(v) || v.length === 0) fail('invalid', `${k} takes a non-empty array of filters`);
      v.forEach((x) => checkFilter(x, c, inElement));
      continue;
    }
    if (k === '$text') {
      if (c.standalone) fail('invalid', 'a filter on one record has no $text');
      if (!top) fail('invalid', '$text goes at the top level of where, not in a subquery or $and, $or, $nor or $elemMatch');
      if (typeof v !== 'string') fail('invalid', '$text takes text');
      parseSearch(v);
      continue;
    }
    if (k.startsWith('$')) fail('invalid', `unknown operator ${k}`);
    checkPath(k, inElement);
    if (isObject(v)) {
      if (Object.keys(v).length === 0 || !Object.keys(v).every((o) => o.startsWith('$'))) {
        fail('invalid', `${k}: a filter can't match a whole object; use operators or a dotted path`);
      }
      checkOperators(k, v, c, inElement);
    } else {
      checkValue(k, '$eq', v);
    }
  }
}

function checkSubquery(s: Subquery, c: Check): void {
  if (!isObject(s) || Object.keys(s).some((k) => k !== '$from' && k !== '$select')) {
    fail('invalid', 'a subquery has $from and $select');
  }
  c.subqueries.count++;
  if (c.subqueries.count > c.limits.maxSubqueries) fail('unsupported', `more than ${c.limits.maxSubqueries} subqueries`);
  if (c.depth + 1 > c.limits.maxSubqueryDepth) fail('unsupported', `subqueries nested more than ${c.limits.maxSubqueryDepth} deep`);
  if (typeof s.$select !== 'string') fail('invalid', '$select names a field');
  checkPath(s.$select, false);
  checkFilter(s.$from, { ...c, depth: c.depth + 1 });
}

/** Validate a query (05 §2.2–2.3). Throws `invalid:` or `unsupported:` errors. */
export function checkQuery(q: unknown, limits: QueryLimits = DEFAULT_LIMITS): Query {
  if (!isObject(q)) fail('invalid', 'a query is an object');
  for (const k of Object.keys(q)) {
    if (!['where', 'sort', 'limit', 'versions'].includes(k)) fail('invalid', `unknown query member ${k}`);
  }
  checkFilter(q.where, { limits, depth: 0, subqueries: { count: 0 } }, false, true);
  if ('sort' in q) {
    if (!isObject(q.sort) || Object.keys(q.sort).length !== 1) fail('invalid', 'sort names one field');
    const [[field, dir]] = Object.entries(q.sort) as [[string, unknown]];
    if (field === SCORE) {
      if (!isObject(q.where) || !('$text' in q.where)) fail('invalid', 'sort by score needs $text');
      if (dir !== -1) fail('invalid', 'score sorts -1: best matches first');
    } else {
      checkPath(field, false);
      if (dir !== 1 && dir !== -1) fail('invalid', 'sort is 1 (ascending) or -1 (descending)');
    }
  }
  if ('limit' in q && (!Number.isSafeInteger(q.limit) || (q.limit as number) < 0)) fail('invalid', 'limit is a whole number');
  if ('versions' in q && q.versions !== 'heads' && q.versions !== 'all') fail('invalid', 'versions is "heads" or "all"');
  return q as unknown as Query;
}

/**
 * Validate a filter on one record by itself (04 §5.3), as a key record's
 * `allow` is (03 §1.1): a query's `where` without `$text`, `$prefix` or
 * subqueries, which a verifier decides from the record alone. Throws `invalid:`.
 */
export function checkRecordFilter(f: unknown): Filter {
  checkFilter(f, { limits: DEFAULT_LIMITS, depth: 0, subqueries: { count: 0 }, standalone: true }, false, true);
  return f as Filter;
}

/** A query for `/count` (05 §2.6): `where` and `versions`, with no `sort` or `limit`. */
export type CountQuery = Pick<Query, 'where' | 'versions'>;

/** Validate a count query (05 §2.6). Throws `invalid:` or `unsupported:` errors. */
export function checkCountQuery(q: unknown, limits: QueryLimits = DEFAULT_LIMITS): CountQuery {
  if (isObject(q)) {
    for (const k of ['sort', 'limit']) if (k in q) fail('invalid', `a count has no ${k}`);
  }
  return checkQuery(q, limits);
}

// ---------------------------------------------------------------------------
// Matching
//
// A condition on a body path is decided only for records that index the path
// in the mode it needs (05 §2.2). For other records it is unknown, as SQL's
// NULL is, and a record matches only when the whole filter is true.

type Doc = Record<string, unknown>;
/** true, false, or unknown. */
type Tri = boolean | undefined;

function and(parts: Iterable<Tri>): Tri {
  let unknown = false;
  for (const p of parts) {
    if (p === false) return false;
    if (p === undefined) unknown = true;
  }
  return unknown ? undefined : true;
}

function or(parts: Iterable<Tri>): Tri {
  let unknown = false;
  for (const p of parts) {
    if (p === true) return true;
    if (p === undefined) unknown = true;
  }
  return unknown ? undefined : false;
}

const not = (p: Tri): Tri => (p === undefined ? undefined : !p);

/** The values a field has in a record: a header member, or a body path. */
export function valuesOf(e: AnkhRecord | Doc, path: string, inElement = false): unknown[] {
  if (inElement) return valuesAt(e, path);
  if (path === ADDRESS) return 'slot' in e && 'author' in e ? [addressOf(e as AnkhRecord)] : [];
  // A regular record has no `updated`: conditions and sorts on it use its `published` (05 §2.2).
  if (path === 'updated' && !('updated' in e) && 'published' in e) return [(e as Doc).published];
  if (!path.includes('.')) return path in e ? [(e as Doc)[path]] : [];
  return valuesAt(e, path);
}

/** Values compared by a condition: arrays stand for their elements (05 §2.2). */
function leaves(values: unknown[]): unknown[] {
  return values.flatMap((v) => (Array.isArray(v) ? v : [v]));
}

/** Unicode code point order, which is also byte order in UTF-8. */
export function compareStrings(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i]!.codePointAt(0)! - y[i]!.codePointAt(0)!;
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

function compare(a: unknown, b: Scalar): number | undefined {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') return compareStrings(a, b);
  return undefined;
}

/** Words for $text and $prefix: lowercase runs of letters and digits. */
function words(s: string): string[] {
  return s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * The body paths a record's kind indexes, with their modes, as far as the
 * store indexes them (04 §5.4, 05 §2.4). Empty for a kind it doesn't know.
 */
export type IndexOf = (e: AnkhRecord) => IndexMap;

/** Does a record's kind index a body path (without `body.`) in a mode? */
export function indexes(index: IndexMap, path: string, mode: IndexMode): boolean {
  return index.get(path)?.includes(mode) ?? false;
}

/** Does a record's kind index anything at or under a body path? */
function indexesUnder(index: IndexMap, path: string): boolean {
  return [...index.keys()].some((p) => p === path || p.startsWith(`${path}.`));
}

/** The strings at a record's `text` paths (04 §5.4). */
function textOf(e: AnkhRecord, index: IndexMap): string[] {
  const out: string[] = [];
  for (const [path, modes] of index) {
    if (modes.includes('text')) for (const v of leaves(valuesAt(e.body, path))) if (typeof v === 'string') out.push(v);
  }
  return out;
}

/**
 * A term of a `$text` search (05 §2.2): its words, whether they must appear
 * together and in order (a phrase), and whether the term excludes records.
 */
export interface SearchTerm {
  words: string[];
  phrase: boolean;
  exclude: boolean;
}

const TERM = /\s*(-?)(?:"([^"]*)"|([^\s"]+))\s*/y;

/**
 * Parse a `$text` search: terms separated by spaces, each a word or a
 * `"quoted phrase"`, either one excluded by a leading `-`. Terms without
 * words are ignored. Throws `invalid:` for an unclosed quote, or a search
 * with nothing to find.
 */
export function parseSearch(search: string): SearchTerm[] {
  const terms: SearchTerm[] = [];
  TERM.lastIndex = 0;
  while (TERM.lastIndex < search.length) {
    const at = TERM.lastIndex;
    const m = TERM.exec(search);
    if (!m) {
      if (/^\s*$/.test(search.slice(at))) break;
      fail('invalid', '$text: a quote that is never closed');
    }
    const phrase = m[2] !== undefined;
    const ws = words(phrase ? m[2]! : m[3]!);
    if (ws.length > 0) terms.push({ words: ws, phrase, exclude: m[1] === '-' });
  }
  if (!terms.some((t) => !t.exclude)) fail('invalid', '$text needs at least one word to find, not only words to exclude');
  return terms;
}

/** Does any one of a record's texts hold these words in a row? */
function hasPhrase(texts: string[][], phrase: string[]): boolean {
  return texts.some((t) => t.some((_, i) => phrase.every((w, j) => t[i + j] === w)));
}

/** Does a term occur in a record's text, given as the words of each text value? */
function hasTerm(texts: string[][], all: Set<string>, t: SearchTerm): boolean {
  return t.phrase ? hasPhrase(texts, t.words) : t.words.every((w) => all.has(w));
}

/** Does a record's text contain every term of a `$text` search, and none it excludes? */
function matchesText(e: AnkhRecord, index: IndexMap, search: string): boolean {
  const texts = textOf(e, index).map(words);
  const all = new Set(texts.flat());
  return parseSearch(search).every((t) => hasTerm(texts, all, t) !== t.exclude);
}

/**
 * How well a record matches a `$text` search: how often the words it looks
 * for occur in its text. The spec leaves relevance to each relay (05 §2.2);
 * this is one way.
 */
export function textScore(e: AnkhRecord, index: IndexMap, search: string): number {
  const want = new Set(parseSearch(search).filter((t) => !t.exclude).flatMap((t) => t.words));
  return textOf(e, index).flatMap(words).filter((w) => want.has(w)).length;
}

interface Context {
  record: AnkhRecord;
  /** What the record's kind indexes. */
  index: IndexMap;
  /** The body path (without `body.`) whose index decides the condition; undefined for header members. */
  path?: string;
  /** Decide every condition from the record itself, whatever its kind indexes (04 §5.3). */
  whole?: boolean;
}

function applyOperators(values: unknown[], ops: Record<string, unknown>, c: Context): Tri {
  const ls = leaves(values);
  const eq = (x: unknown) => ls.some((l) => l === x);
  const known = (mode: IndexMode) => c.whole === true || c.path === undefined || indexes(c.index, c.path, mode);
  return and(
    Object.entries(ops).map(([op, v]): Tri => {
      switch (op) {
        case '$not':
          return not(applyOperators(values, v as Record<string, unknown>, c));
        case '$elemMatch': {
          const f = v as Filter;
          const operatorForm = Object.keys(f).every((k) => k.startsWith('$') && !LOGIC.has(k));
          if (!c.whole && c.path !== undefined && !indexesUnder(c.index, c.path)) return undefined;
          const elements = values.flatMap((arr) => (Array.isArray(arr) ? arr : []));
          return or(
            elements.map((el) =>
              operatorForm ? applyOperators([el], f, c) : isObject(el) ? matchDoc(el, f, { record: c.record, index: c.index, path: c.path, whole: c.whole }, true) : false,
            ),
          );
        }
        case '$work':
          return ls.some((l) => isDigest(l) && workOf(l) >= (v as number));
        case '$prefix': {
          if (!known('prefix')) return undefined;
          const want = words(v as string).join(' ');
          const text = ls.filter((l) => typeof l === 'string').map((l) => (l as string).toLowerCase());
          return text.some((t) => words(t).some((w) => w.startsWith(want)) || t.startsWith(want));
        }
      }
      if (!known('exact')) return undefined;
      switch (op) {
        case '$eq':
          return eq(v);
        case '$ne':
          return !eq(v);
        case '$in':
          return (v as unknown[]).some(eq);
        case '$nin':
          return !(v as unknown[]).some(eq);
        case '$all':
          return (v as unknown[]).length > 0 && (v as unknown[]).every(eq);
        case '$gt':
          return ls.some((l) => { const r = compare(l, v as Scalar); return r !== undefined && r > 0; });
        case '$gte':
          return ls.some((l) => { const r = compare(l, v as Scalar); return r !== undefined && r >= 0; });
        case '$lt':
          return ls.some((l) => { const r = compare(l, v as Scalar); return r !== undefined && r < 0; });
        case '$lte':
          return ls.some((l) => { const r = compare(l, v as Scalar); return r !== undefined && r <= 0; });
        case '$exists':
          return (values.length > 0) === v;
        default:
          fail('invalid', `unknown operator ${op}`);
      }
    }),
  );
}

/**
 * Match a document against a filter. At the top, the document is the record;
 * inside `$elemMatch`, it's an element of an array of objects, and `c.path`
 * is the body path of that array.
 */
function matchDoc(doc: AnkhRecord | Doc, f: Filter, c: Context, inElement: boolean): Tri {
  return and(
    Object.entries(f).map(([k, v]): Tri => {
      if (k === '$and') return and((v as Filter[]).map((x) => matchDoc(doc, x, c, inElement)));
      if (k === '$or') return or((v as Filter[]).map((x) => matchDoc(doc, x, c, inElement)));
      if (k === '$nor') return not(or((v as Filter[]).map((x) => matchDoc(doc, x, c, inElement))));
      if (k === '$text') return matchesText(c.record, c.index, v as string);
      const values = valuesOf(doc, k, inElement);
      const path = inElement ? `${c.path}.${k}` : k.startsWith('body.') ? k.slice('body.'.length) : undefined;
      return applyOperators(values, isObject(v) ? v : { $eq: v }, { record: c.record, index: c.index, path, whole: c.whole });
    }),
  );
}

/**
 * Does a record match a filter? Subqueries must already be replaced by
 * arrays. `index` is what the record's kind indexes (04 §5.4).
 */
export function matches(e: AnkhRecord, f: Filter, index: IndexMap): boolean {
  return matchDoc(e, f, { record: e, index }, false) === true;
}

/**
 * Does a record match a filter on one record by itself (`checkRecordFilter`)?
 * Every condition is decided from the record, indexed or not (04 §5.3).
 */
export function matchesRecord(e: AnkhRecord, f: Filter): boolean {
  return matchDoc(e, f, { record: e, index: new Map(), whole: true }, false) === true;
}

/**
 * Replace every subquery in a filter with the set of values it selects
 * (05 §2.3). `run` returns the current versions matching a filter, and is
 * called with filters whose own subqueries are already replaced.
 */
export function resolveSubqueries(f: Filter, run: (f: Filter) => AnkhRecord[], limits: QueryLimits, budget = { values: 0 }): Filter {
  const resolveOps = (ops: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [op, v] of Object.entries(ops)) {
      if ((op === '$in' || op === '$nin') && isSubquery(v)) {
        const from = resolveSubqueries(v.$from, run, limits, budget);
        const set = new Set<Value>();
        for (const e of run(from)) for (const x of leaves(valuesOf(e, v.$select))) if (isScalar(x)) set.add(x);
        budget.values += set.size;
        if (budget.values > limits.maxSubqueryValues) {
          fail('unsupported', `subqueries produce more than ${limits.maxSubqueryValues} values`);
        }
        out[op] = [...set];
      } else if (op === '$not' && isObject(v)) {
        out[op] = resolveOps(v);
      } else {
        out[op] = v;
      }
    }
    return out;
  };
  const out: Filter = {};
  for (const [k, v] of Object.entries(f)) {
    if (LOGIC.has(k)) out[k] = (v as Filter[]).map((x) => resolveSubqueries(x, run, limits, budget));
    else out[k] = isObject(v) ? resolveOps(v) : v;
  }
  return out;
}

/** The value a record sorts by: the first of a field's values (05 §2.2). */
export function sortValue(e: AnkhRecord, field: string): Scalar | undefined {
  const v = leaves(valuesOf(e, field))[0];
  return isScalar(v) ? v : undefined;
}

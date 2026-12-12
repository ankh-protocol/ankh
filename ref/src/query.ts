// 05 §2.2–2.3: queries in MongoDB's filter syntax, and subqueries.
//
// `checkQuery` validates a query as a relay would before running it.
// `matches` tests one event against a filter whose subqueries have already
// been replaced by the sets they produce (see Store.query).

import { fail, isObject, isTimestamp } from './codec.ts';
import { FIELD_NAME, HEADER, type Event, type Value } from './event.ts';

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

/** A relay's limits on queries (05 §2.4, §6). */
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

const TIMESTAMP_FIELDS = new Set(['published', 'updated', 'expires']);
/** Members with one value, where `$all` could never match. */
const SINGLE_VALUED = new Set(HEADER);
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
  if (HEADER.includes(path) && path !== 'sig') return;
  const [first, ...rest] = path.split('.');
  if (first !== 'body' || rest.length === 0 || !rest.every((s) => FIELD_NAME.test(s))) {
    fail('invalid', `unknown field ${path}: name a member of the event or a body path like body.topics`);
  }
}

interface Check {
  limits: QueryLimits;
  depth: number;
  subqueries: { count: number };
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
          if (inElement) fail('invalid', `${field}: subqueries can't be used inside $elemMatch`);
          checkSubquery(v, c);
          break;
        }
        if (!Array.isArray(v)) fail('invalid', `${field}: ${op} takes an array or a subquery`);
        if (v.length > c.limits.maxQueryValues) fail('unsupported', `${field}: more than ${c.limits.maxQueryValues} values`);
        v.forEach((x) => checkValue(field, op, x));
        break;
      case '$all':
        if (!inElement && SINGLE_VALUED.has(field)) fail('invalid', `${field} has one value, so $all could never match`);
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
      case '$text':
      case '$prefix':
        if (typeof v !== 'string' || v.trim() === '') fail('invalid', `${field}: ${op} takes text`);
        break;
      default:
        fail('invalid', `${field}: unknown operator ${op}`);
    }
  }
}

function checkFilter(f: unknown, c: Check, inElement = false): void {
  if (!isObject(f)) fail('invalid', 'a filter is an object');
  for (const [k, v] of Object.entries(f)) {
    if (LOGIC.has(k)) {
      if (!Array.isArray(v) || v.length === 0) fail('invalid', `${k} takes a non-empty array of filters`);
      v.forEach((x) => checkFilter(x, c, inElement));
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
  checkFilter(q.where, { limits, depth: 0, subqueries: { count: 0 } });
  if ('sort' in q) {
    if (!isObject(q.sort) || Object.keys(q.sort).length !== 1) fail('invalid', 'sort names one field');
    const [[field, dir]] = Object.entries(q.sort) as [[string, unknown]];
    checkPath(field, false);
    if (dir !== 1 && dir !== -1) fail('invalid', 'sort is 1 (ascending) or -1 (descending)');
  }
  if ('limit' in q && (!Number.isSafeInteger(q.limit) || (q.limit as number) < 0)) fail('invalid', 'limit is a whole number');
  if ('versions' in q && q.versions !== 'heads' && q.versions !== 'all') fail('invalid', 'versions is "heads" or "all"');
  return q as unknown as Query;
}

// ---------------------------------------------------------------------------
// Matching

type Doc = Record<string, unknown>;

/** The values at a dotted path, reaching into arrays of objects on the way. */
function walk(doc: unknown, segments: string[]): unknown[] {
  let current: unknown[] = [doc];
  for (const s of segments) {
    const next: unknown[] = [];
    for (const v of current) {
      for (const o of Array.isArray(v) ? v : [v]) {
        if (isObject(o) && s in o) next.push(o[s]);
      }
    }
    current = next;
  }
  return current;
}

/** The values a field has in an event: a header member, or a body path. */
export function valuesOf(e: Event | Doc, path: string, inElement = false): unknown[] {
  if (inElement) return walk(e, path.split('.'));
  if (!path.includes('.')) return path in e ? [(e as Doc)[path]] : [];
  return walk(e, path.split('.'));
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

function applyOperators(values: unknown[], ops: Record<string, unknown>): boolean {
  const ls = leaves(values);
  const eq = (x: unknown) => ls.some((l) => l === x);
  for (const [op, v] of Object.entries(ops)) {
    let ok: boolean;
    switch (op) {
      case '$eq':
        ok = eq(v);
        break;
      case '$ne':
        ok = !eq(v);
        break;
      case '$in':
        ok = (v as unknown[]).some(eq);
        break;
      case '$nin':
        ok = !(v as unknown[]).some(eq);
        break;
      case '$all':
        ok = (v as unknown[]).length > 0 && (v as unknown[]).every(eq);
        break;
      case '$gt':
        ok = ls.some((l) => { const c = compare(l, v as Scalar); return c !== undefined && c > 0; });
        break;
      case '$gte':
        ok = ls.some((l) => { const c = compare(l, v as Scalar); return c !== undefined && c >= 0; });
        break;
      case '$lt':
        ok = ls.some((l) => { const c = compare(l, v as Scalar); return c !== undefined && c < 0; });
        break;
      case '$lte':
        ok = ls.some((l) => { const c = compare(l, v as Scalar); return c !== undefined && c <= 0; });
        break;
      case '$exists':
        ok = (values.length > 0) === v;
        break;
      case '$not':
        ok = !applyOperators(values, v as Record<string, unknown>);
        break;
      case '$elemMatch': {
        const f = v as Filter;
        const operatorForm = Object.keys(f).every((k) => k.startsWith('$') && !LOGIC.has(k));
        ok = values.some(
          (arr) => Array.isArray(arr) && arr.some((el) => (operatorForm ? applyOperators([el], f) : isObject(el) && matchDoc(el, f, true))),
        );
        break;
      }
      case '$text': {
        const have = new Set(ls.filter((l) => typeof l === 'string').flatMap((l) => words(l as string)));
        ok = words(v as string).every((w) => have.has(w));
        break;
      }
      case '$prefix': {
        const want = words(v as string).join(' ');
        const text = ls.filter((l) => typeof l === 'string').map((l) => (l as string).toLowerCase());
        ok = text.some((t) => words(t).some((w) => w.startsWith(want)) || t.startsWith(want));
        break;
      }
      default:
        fail('invalid', `unknown operator ${op}`);
    }
    if (!ok) return false;
  }
  return true;
}

function matchDoc(doc: Event | Doc, f: Filter, inElement: boolean): boolean {
  for (const [k, v] of Object.entries(f)) {
    if (k === '$and' && !(v as Filter[]).every((x) => matchDoc(doc, x, inElement))) return false;
    if (k === '$or' && !(v as Filter[]).some((x) => matchDoc(doc, x, inElement))) return false;
    if (k === '$nor' && (v as Filter[]).some((x) => matchDoc(doc, x, inElement))) return false;
    if (LOGIC.has(k)) continue;
    const values = valuesOf(doc, k, inElement);
    const ops = isObject(v) ? v : { $eq: v };
    if (!applyOperators(values, ops)) return false;
  }
  return true;
}

/** Does an event match a filter? Subqueries must already be replaced by arrays. */
export function matches(e: Event, f: Filter): boolean {
  return matchDoc(e, f, false);
}

/**
 * Replace every subquery in a filter with the set of values it selects
 * (05 §2.3). `run` returns the current versions matching a filter, and is
 * called with filters whose own subqueries are already replaced.
 */
export function resolveSubqueries(f: Filter, run: (f: Filter) => Event[], limits: QueryLimits, budget = { values: 0 }): Filter {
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

/** The value an event sorts by: the first of a field's values (05 §2.2). */
export function sortValue(e: Event, field: string): Scalar | undefined {
  const v = leaves(valuesOf(e, field))[0];
  return isScalar(v) ? v : undefined;
}

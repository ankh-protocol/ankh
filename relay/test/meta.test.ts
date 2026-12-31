// 02 §4: conditions on a record's size, work and arrival, which SQL checks, find what the reference finds.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cidOf, MemoryBackend, rawCid, sizeOf, Store, timestamp, withWork, workOf, type AnkhRecord } from '../../ref/src/index.ts';
import { DEFINITIONS, K, makeIdentity, T0, teach } from '../../ref/test/helpers.ts';
import { SqliteBackend } from '../src/sqlite.ts';

const people = ['ana', 'ben', 'cat'].map((n) => makeIdentity('meta/' + n));
const KEY = rawCid(new Uint8Array(0));

/** A record with a blank signature, which `put` doesn't check, and at least some work. */
function make(fields: Record<string, unknown>, work: number): AnkhRecord {
  const f = { ...fields, key: KEY };
  return withWork({ id: cidOf(f), ...f, work: { hashwx: 0 }, sig: 'A'.repeat(888) } as unknown as AnkhRecord, { hashwx: work });
}

let now = T0;
const both = (maxRead?: { page: number; set: number }) => {
  const backends = [new MemoryBackend(), new SqliteBackend(':memory:')];
  return backends.map((backend) => {
    const s = new Store(() => now, { backend, ...(maxRead && backend instanceof SqliteBackend ? { maxRead } : {}) });
    s.accepts = () => true;
    for (const d of [DEFINITIONS.statement, DEFINITIONS.essay]) teach(s, d);
    return s;
  }) as [Store, Store];
};

const records = Array.from({ length: 240 }, (_, i) => {
  const time = timestamp(T0 + 1_000 * Math.floor(i / 2));
  const author = people[i % 3]!.identity;
  const body = { title: 'x', content: 'x'.repeat((i * 37) % 400), topics: i % 7 === 0 ? ['c', 'd'] : [i % 2 === 0 ? 'a' : 'b'] };
  const work = i % 30 === 0 ? 9 : i % 47 === 0 ? 11 : 0;
  // Some are versions of an address.
  if (i % 5 !== 0) return make({ author, kind: K.statement, published: time, body: { content: body.content, topics: body.topics } }, work);
  return make({ author, kind: K.essay, slot: 's' + (i % 25), published: timestamp(T0), updated: time, body }, work);
});
const sizes = records.map(sizeOf).sort((a, b) => a - b);
const middle = sizes[120]!;
const when = timestamp(T0 + 60_000);

const CONDITIONS: Record<string, unknown>[] = [
  // Indexed, and few.
  ...[8, 9, 10, 40].map((n) => ({ 'meta.work.hashwx': { $gte: n } })),
  { 'meta.work.hashwx': { $gt: 8 } },
  { 'meta.work.hashwx': { $gt: 7 } },
  { 'meta.work.hashwx': { $gte: 2, $lte: 9 } },
  { 'meta.work.hashwx': workOf(records[30]!, 'hashwx') },
  { 'meta.work.hashwx': { $in: [0, 9, 10] } },
  { 'meta.work.hashwx': { $in: [9, 11] } },
  { 'meta.work.hashwx': { $in: [] } },
  // Not indexed, or not by itself.
  { 'meta.work.hashwx': 0 },
  { 'meta.work.hashwx': { $gte: 1 } },
  { 'meta.work.hashwx': { $lt: 1 } },
  { 'meta.work.hashwx': { $ne: 0 } },
  { 'meta.work.hashwx': { $not: { $gte: 9 } } },
  { $or: [{ 'meta.work.hashwx': { $gte: 9 } }, { 'meta.bytes': { $gt: sizes[230]! } }] },
  { $and: [{ 'meta.work.hashwx': { $gte: 1 } }, { 'meta.work.hashwx': { $lt: 4 } }] },
  { 'meta.bytes': { $lte: middle } },
  { 'meta.bytes': { $gt: middle } },
  { 'meta.bytes': { $gte: middle, $lt: sizes[180]! } },
  { 'meta.bytes': sizes[3]! },
  { 'meta.bytes': { $lt: 1 } },
  { 'meta.bytes': { $gt: middle }, 'meta.work.hashwx': { $gte: 1 } },
  { 'meta.received': { $lte: when } },
  { 'meta.received': { $gt: when }, 'meta.work.hashwx': { $gte: 2 } },
  { 'meta.received': when },
];
const WITH: Record<string, unknown>[] = [
  {},
  { kind: K.statement },
  { kind: { $in: [K.statement, K.essay] } },
  { author: people[1]!.identity },
  { 'body.topics': { $in: ['a', 'b'] } },
  // Each has both.
  { kind: K.statement, 'body.topics': { $in: ['c', 'd'] } },
  { kind: K.essay, author: { $in: people.slice(0, 2).map((p) => p.identity) } },
];

/** All that a query finds, page by page, and how many pages that took. */
function read(s: Store, q: object): { ids: string[]; pages: number } {
  const ids: string[] = [];
  let after: string | undefined;
  let pages = 0;
  do {
    const p = s.page(q, after === undefined ? {} : { after });
    ids.push(...p.records.map((e) => e.id));
    after = p.next;
    assert.ok(++pages < 1_000, 'it goes on');
  } while (after !== undefined);
  return { ids, pages };
}

test('conditions on size, work and arrival: the same records, in the same order, and the same counts', () => {
  const [mem, sql] = both({ page: 3, set: 100_000 });
  for (const e of records) {
    now += 500;
    assert.deepEqual(sql.put(e), mem.put(e));
  }
  let found = 0;
  let short = 0;
  const ORDERS = [{}, { versions: 'all' }, { sort: { updated: 1 }, versions: 'all' }, { sort: { 'meta.seq': -1 } }, { sort: { 'meta.seq': 1 }, versions: 'all' }];
  for (const [i, c] of CONDITIONS.entries()) {
    for (const [j, w] of WITH.entries()) {
      const where = { ...w, ...c };
      // Two orders of each pair, and over them all, every condition and every query in each order.
      for (const o of ORDERS.filter((_, n) => (i + j + n) % 5 < 2)) {
        const q = { where, ...o };
        const want = mem.query(q).map((e) => e.id);
        const got = read(sql, { ...q, limit: 7 });
        assert.deepEqual(got.ids, want, JSON.stringify(q));
        found += want.length;
        if (got.pages > Math.ceil(want.length / 7) + 1) short++;
      }
      for (const versions of [(i + j) % 2 ? 'current' : 'all']) {
        assert.equal(sql.count({ where, versions }), mem.count({ where, versions }), 'count ' + JSON.stringify(where));
        assert.deepEqual(sql.split({ where, versions, split: 5 }), mem.split({ where, versions, split: 5 }), 'split ' + JSON.stringify(where));
      }
    }
  }
  assert.ok(found > 5_000);
  assert.ok(short > 20, 'some pages end at what was passed over, not at a record');
});

test('few of a size, or with work, are found among many without reading the others', () => {
  const [, sql] = both({ page: 20, set: 20 });
  for (const e of records) sql.put(e);
  // Enough that a kind is no longer rare.
  for (let i = 0; i < 1_000; i++) sql.put(make({ author: people[0]!.identity, kind: K.statement, published: timestamp(T0 + i), body: { content: 'more' } }, 0));
  const long = Math.max(...records.filter((e) => e.kind === K.statement).map(sizeOf));
  for (const c of [{ 'meta.work.hashwx': { $gte: 11 } }, { 'meta.bytes': { $gte: long } }]) {
    const where = { kind: K.statement, ...c };
    const { records: page, next } = sql.page({ where });
    assert.ok(page.length > 0 && page.length < 20);
    assert.equal(next, undefined, 'in one page');
    assert.equal(sql.count({ where }), page.length);
    // As a subquery too, which can't be cut short.
    assert.ok(sql.query({ where: { 'meta.uri': { $in: { $from: where, $select: 'meta.uri' } } } }).length === page.length);
  }
});

test('a page that finds nothing ends too, after reading so many, and the next goes on from there', () => {
  const [, sql] = both({ page: 5, set: 5 });
  for (const e of records) sql.put(e);
  const where = { 'meta.received': { $gt: timestamp(now + 1_000) } };
  for (const sort of [{ published: -1 }, { updated: 1 }, { 'meta.seq': 1 }]) {
    const { ids, pages } = read(sql, { where, sort, versions: 'all' });
    assert.deepEqual(ids, []);
    // Ten passed over count as one read.
    assert.ok(pages >= records.length / 60 && pages <= records.length / 40 + 1, pages + ' pages');
  }
  // What can't be cut short is refused.
  assert.throws(() => sql.count({ where, versions: 'all' }), { code: 'unsupported' });
});

test('a record sent again with more work is found by that, and nothing else of it changes', () => {
  for (const s of both()) {
    for (const e of records.slice(0, 20)) s.put(e);
    const e = records[3]!;
    const before = s.backend.arrival(e.id)!;
    const more = withWork(e, { hashwx: 12 });
    assert.deepEqual(s.put(more), { ok: true, duplicate: true });
    assert.deepEqual(s.query({ where: { 'meta.work.hashwx': { $gte: 12 } } }), [more]);
    s.put(e);
    assert.deepEqual(s.backend.get(e.id), { seq: before.seq, record: more }, 'less work changes nothing');
    assert.equal(s.metaOf(more, 'work.hashwx'), workOf(more, 'hashwx'));
    assert.equal(s.backend.arrival(e.id)!.received, before.received);
  }
});

test('work is kept for each record and algorithm, but not by one the relay doesn\'t have, and goes with its record', () => {
  const sql = new SqliteBackend(':memory:');
  const s = new Store(() => T0 + 1e9, { backend: sql });
  const kept = () => sql.db.prepare('SELECT alg, bits FROM work').all().map((r) => ({ ...r }));
  const [e, plain] = [withWork(records[3]!, { hashwx: 9 }), records[4]!];
  s.put({ ...e, work: { later: 'proof', ...e.work } });
  const { work: _, ...none } = plain;
  s.put({ ...none, work: { later: 7 } });
  assert.deepEqual(kept(), [{ alg: 'hashwx', bits: workOf(e, 'hashwx') }]);
  assert.deepEqual(sql.get(e.id)!.record, e);
  assert.deepEqual(sql.get(plain.id)!.record, none);
  assert.deepEqual([e, plain].map((r) => sql.work(r.id, 'hashwx')), [workOf(e, 'hashwx'), 0]);
  sql.delete(e.id);
  assert.deepEqual(kept(), []);
});

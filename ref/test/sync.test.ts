// 07 §6, 08 §11.1: counts split by time, and finding what a relay has that you lack.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canonical, rawCid, utf8 } from '../src/codec.ts';
import { DELETION_KIND } from '../src/kinds.ts';
import { timeOf, type AnkhRecord } from '../src/record.ts';
import type { Store } from '../src/store.ts';
import { compareEntries, findMissing, fingerprint, MAX_SPLIT, type Entry, type FindOptions, type Scope, type Source } from '../src/sync.ts';
import { K, makeIdentity, record, storeWith, T0, text } from './helpers.ts';

const alice = makeIdentity('sync/alice');
const NOW = T0 + 1_000_000;
const statements: Scope = { where: { kind: K.statement } };
const articles = (versions: Scope['versions']): Scope => ({ where: { kind: K.article }, versions });

function storeOf(records: AnkhRecord[]): Store {
  const s = storeWith(NOW, [alice]);
  // Signatures are checked elsewhere.
  for (const e of records) assert.ok(s.put(e).ok);
  return s;
}
const say = (i: number, at: number) => record(alice, { at, body: text(`${i}`) });
const ids = (records: { id: string }[]) => records.map((e) => e.id).sort();
const entry = (e: AnkhRecord): Entry => ({ id: e.id, updated: timeOf(e) });
const entriesOf = (s: Store, scope: Scope) => s.query(scope).map(entry);

/** A store asked as a relay is, and what was asked of it. */
function sourceOf(s: Store): Source & { splits: number; pages: number; listed: number } {
  return {
    splits: 0,
    pages: 0,
    listed: 0,
    split(q) {
      this.splits++;
      return s.split(q);
    },
    page(q, after) {
      this.pages++;
      const page = s.page(q, { after });
      this.listed += page.records.length;
      return page;
    },
  };
}
const missing = async (s: Store, held: Entry[], scope: Scope, o?: FindOptions) => (await findMissing(sourceOf(s), held, scope, o)).sort();

test('a split count has ranges of about as many records, each with a fingerprint of its ids by time and then id', () => {
  const all = [say(0, 0), say(1, 1_000), say(2, 2_000), say(3, 2_000), say(4, 2_000), say(5, 3_000), say(6, 4_000)];
  const { count, ranges } = storeOf(all).split({ ...statements, split: 3 });
  assert.equal(count, 7);
  const of = (part: AnkhRecord[]) => ({ from: timeOf(part[0]!), count: part.length, fingerprint: fingerprint(part.map(entry).sort(compareEntries)) });
  // Three in each, but what has the time of a range's last record is in it too.
  assert.deepEqual(ranges, [of(all.slice(0, 5)), of(all.slice(5))]);
  assert.deepEqual(storeOf([]).split({ ...statements, split: 2 }), { count: 0, ranges: [] });
});

test('a fingerprint is of the pieces that ids are cut into, after each that ends in aa', () => {
  const cid = (x: string[]) => rawCid(utf8(canonical(x)));
  const of = (...ids: string[]) => fingerprint(ids.map((id) => ({ id, updated: '' })));
  assert.equal(of('b', 'ca'), cid([cid(['b', 'ca'])]));
  assert.equal(of('b', 'caa', 'd'), cid([cid(['b', 'caa']), cid(['d'])]));
  assert.equal(of('baa', 'caa'), cid([cid(['baa']), cid(['caa'])]));
});

test('only a count is split, into 2 to 256', () => {
  const s = storeOf([]);
  for (const split of [0, 1, MAX_SPLIT + 1, 2.5, '2', null]) assert.throws(() => s.split({ ...statements, split }), { code: 'invalid' }, `${split}`);
  assert.throws(() => s.page({ ...statements, split: 2 }), { code: 'invalid' });
  assert.throws(() => s.split({ ...statements, split: 2, limit: 1 }), { code: 'invalid' });
});

test('comparing finds exactly what the receiver lacks, whatever it has of its own', async () => {
  // 40 of them have one time, on the edge of a range.
  const all = Array.from({ length: 260 }, (_, i) => say(i, i >= 100 && i < 140 ? 100_000 : i * 1_000));
  const lacks = all.filter((_, i) => i % 53 === 0 || i === 120 || i === 259);
  const own = [say(1_000, 0), say(1_001, 100_000), say(1_002, 900_000)];
  const source = storeOf(all);
  const cases: [AnkhRecord[], AnkhRecord[]][] = [
    [all, []],
    [[...all, ...own], []],
    [[...all.filter((e) => !lacks.includes(e)), ...own], lacks],
    [own, all],
    [[], all],
  ];
  for (const [holds, lacking] of cases) {
    for (const o of [undefined, { split: 2, list: 1 }, { split: 7, list: 20 }, { split: 256, list: 100 }]) {
      assert.deepEqual(await missing(source, holds.map(entry), statements, o), ids(lacking), JSON.stringify(o));
    }
  }
  assert.deepEqual(await missing(storeOf([]), all.map(entry), statements), []);
});

test('records of one time are never split, and are listed over several pages', async () => {
  const all = Array.from({ length: 130 }, (_, i) => say(i, 5_000));
  const store = storeOf(all);
  assert.equal(store.split({ ...statements, split: 16 }).ranges.length, 1);
  const source = sourceOf(store);
  assert.deepEqual(await findMissing(source, all.slice(1).map(entry), statements), [all[0]!.id]);
  assert.deepEqual([source.splits, source.pages, source.listed], [1, 2, 130]);
});

test('ranges side by side that differ are listed in one request, if they have few records', async () => {
  const all = Array.from({ length: 64 }, (_, i) => say(i, i * 1_000));
  const source = sourceOf(storeOf(all));
  assert.equal((await findMissing(source, [], statements)).length, 64);
  assert.deepEqual([source.splits, source.pages, source.listed], [1, 1, 64]);
});

test('relays that keep different old versions agree on the current ones', async () => {
  const first = record(alice, { slot: 's', at: 1 });
  const lost = record(alice, { slot: 's', at: 2, edits: first });
  const current = record(alice, { slot: 's', at: 3, edits: first });
  const source = storeOf([first, lost, current]);
  const held = (versions: Scope['versions']) => entriesOf(storeOf([current]), articles(versions));
  assert.deepEqual(await missing(source, held('current'), articles('current')), []);
  assert.deepEqual(await missing(source, held('all'), articles('all')), ids([first, lost]));
});

test('a record the receiver refuses differs on every pull, unless it counts it as held', async () => {
  const e = say(1, 1);
  const source = storeOf([e]);
  const receiver = storeOf([record(alice, { kind: DELETION_KIND, at: 2, body: { ids: [e.id] } })]);
  const held = entriesOf(receiver, statements);
  assert.deepEqual(await missing(source, held, statements), [e.id]);
  const refused = receiver.publish(e);
  assert.ok(!refused.ok && refused.code === 'deleted');
  assert.deepEqual(await missing(source, [...held, entry(e)], statements), []);
});

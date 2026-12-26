// scripts/sync.ts: that what docs/todo.md compares finds what it says it does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AnkhRecord } from '../src/record.ts';
import { DELETION_KIND } from '../src/kinds.ts';
import type { Store } from '../src/store.ts';
import { byBuckets, byFeed, byRanges, entriesOf, split, Wire, type Scope } from '../scripts/sync.ts';
import { K, makeIdentity, record, storeWith, T0, text } from './helpers.ts';

const alice = makeIdentity('sync/alice');
const NOW = T0 + 1_000_000;
const statements: Scope = { where: { kind: K.statement }, versions: 'current' };
const articles = (versions: Scope['versions']): Scope => ({ where: { kind: K.article }, versions });

function storeOf(records: AnkhRecord[]): Store {
  const s = storeWith(NOW, [alice]);
  // Signatures are checked elsewhere.
  for (const e of records) assert.ok(s.put(e).ok);
  return s;
}
const say = (i: number, at: number) => record(alice, { at, body: text(`${i}`) });
const ids = (records: AnkhRecord[]) => records.map((e) => e.id).sort();

test('buckets and ranges find exactly what the receiver lacks, whatever it has of its own', () => {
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
  for (const [holds, missing] of cases) {
    const held = entriesOf(storeOf(holds), statements);
    assert.deepEqual(byRanges(source, held, statements).sort(), ids(missing));
    assert.deepEqual(byBuckets(source, held, statements).sort(), ids(missing));
  }
  assert.deepEqual(byRanges(storeOf([]), entriesOf(source, statements), statements), []);
});

test('records of one time are never split, and are listed over several pages', () => {
  const all = Array.from({ length: 130 }, (_, i) => say(i, 5_000));
  const source = storeOf(all);
  assert.equal(split(source, statements).ranges.length, 1);
  const wire = new Wire();
  assert.deepEqual(byRanges(source, entriesOf(storeOf(all.slice(1)), statements), statements, wire), [all[0]!.id]);
  assert.deepEqual([wire.requests, wire.rounds, wire.ids], [3, 3, 130]);
});

test('a feed misses what the receiver failed to store before the last seq it read; ranges find it', () => {
  const all = Array.from({ length: 5 }, (_, i) => say(i, i));
  const source = storeOf(all);
  const held = entriesOf(storeOf(all.slice(1)), statements);
  const last = source.answer({ where: { id: all[2]!.id }, fields: { 'meta.seq': 1 } })[0] as unknown as { meta: { seq: number } };
  assert.deepEqual(byFeed(source, held, statements, last.meta.seq), []);
  assert.deepEqual(byRanges(source, held, statements), [all[0]!.id]);
});

test('relays that keep different old versions agree on the current ones', () => {
  const first = record(alice, { slot: 's', at: 1 });
  const lost = record(alice, { slot: 's', at: 2, edits: first });
  const current = record(alice, { slot: 's', at: 3, edits: first });
  const source = storeOf([first, lost, current]);
  const held = (versions: Scope['versions']) => entriesOf(storeOf([current]), articles(versions));
  assert.deepEqual(byRanges(source, held('current'), articles('current')), []);
  assert.deepEqual(byRanges(source, held('all'), articles('all')).sort(), ids([first, lost]));
});

test('a record the receiver refuses differs on every pull, unless it counts it as held', () => {
  const e = say(1, 1);
  const source = storeOf([e]);
  const receiver = storeOf([record(alice, { kind: DELETION_KIND, at: 2, body: { ids: [e.id] } })]);
  const held = entriesOf(receiver, statements);
  assert.deepEqual(byRanges(source, held, statements), [e.id]);
  const refused = receiver.publish(e);
  assert.ok(!refused.ok && refused.code === 'deleted');
  assert.deepEqual(byRanges(source, [...held, { id: e.id, updated: e.published }], statements), []);
});

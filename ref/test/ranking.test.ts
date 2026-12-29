// 02 §4.8: `meta` fields of a relay's own, which queries may sort by.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DELETION_KIND } from '../src/kinds.ts';
import type { AnkhRecord } from '../src/record.ts';
import type { OwnField, StoreOptions } from '../src/store.ts';
import { K, makeIdentity, newStore, record, storeWith, T0, text } from './helpers.ts';

const people = ['ana', 'ben', 'cat'].map((name) => makeIdentity(`ranking/${name}`));
const NOW = T0 + 10_000_000;

/** A store with nine statements by three people, the score each has, and those with one, best first. */
function world(options: StoreOptions = {}) {
  const scores = new Map<string, number>();
  const hot: OwnField = { type: 'integer', sort: true, description: 'How popular it is', of: (e) => scores.get(e.id) };
  const lang: OwnField = { type: 'string', of: (e) => (scores.has(e.id) ? 'en' : undefined) };
  const s = storeWith(NOW, people, { ...options, meta: { hot, lang } });
  const all = Array.from({ length: 9 }, (_, i) => record(people[i % 3]!, { at: i, body: text(i % 2 ? 'chess again' : 'chess', { topics: [i < 6 ? 'chess' : 'go'] }) }));
  for (const [i, e] of all.entries()) {
    assert.ok(s.put(e).ok);
    // The last has none, and two tie.
    if (i < 8) scores.set(e.id, [5, 40, 7, 40, 1, 90, 3, 60][i]!);
  }
  const ranked = (es: AnkhRecord[] = all) =>
    es.filter((e) => scores.has(e.id)).sort((a, b) => scores.get(b.id)! - scores.get(a.id)! || (a.published < b.published ? 1 : -1)).map((e) => e.id);
  return { s, all, scores, ranked };
}

const where = { kind: K.statement };
const sort = { 'meta.hot': -1 };
const ids = (es: { id: string }[]) => es.map((e) => e.id);

test('a query sorts by a field of the relay\'s own, with any filter, and leaves out what has no value there', () => {
  const { s, all, ranked } = world();
  assert.deepEqual(ids(s.query({ where, sort })), ranked());
  assert.deepEqual(ids(s.query({ where, sort: { 'meta.hot': 1 } })), ranked().reverse());
  assert.deepEqual(ids(s.query({ where: {}, sort })), ranked());
  assert.deepEqual(ids(s.query({ where: { ...where, 'body.topics': 'go' }, sort })), ranked(all.slice(6)));
  assert.deepEqual(ids(s.query({ where: { ...where, $text: 'again' }, sort })), ranked(all.filter((_, i) => i % 2)));
  assert.deepEqual(ids(s.query({ where: { ...where, 'meta.hot': { $gte: 40 } }, sort })), ranked().slice(0, 4));
  assert.deepEqual(s.answer({ where, sort, limit: 1, fields: { id: 1, 'meta.hot': 1, 'meta.lang': 1 } }), [{ id: all[5]!.id, meta: { hot: 90, lang: 'en' } }]);
});

test('its pages have each record once while no value changes, and one that changed may come again', () => {
  const { s, all, scores, ranked } = world();
  for (const limit of [1, 2, 3]) {
    const got: string[] = [];
    for (let after: string | undefined; ; ) {
      const page = s.page({ where, sort, limit }, { after });
      got.push(...ids(page.records as { id: string }[]));
      if (page.next === undefined) break;
      after = page.next;
    }
    assert.deepEqual(got, ranked());
  }
  const first = s.page({ where, sort, limit: 2 });
  scores.set(all[5]!.id, 2);
  const rest = s.page({ where, sort }, { after: first.next });
  assert.ok(ids(rest.records as { id: string }[]).includes(all[5]!.id));
});

test('the best of each author', () => {
  const { s, all } = world();
  const best = [all[5]!, all[7]!, all[3]!].map((e) => e.id);
  assert.deepEqual(ids(s.query({ where, sort, distinct: 'author' })), best);
  const first = s.page({ where, sort, distinct: 'author', limit: 1 });
  assert.deepEqual(ids(s.page({ where, sort, distinct: 'author' }, { after: first.next }).records as { id: string }[]), best.slice(1));
});

test('a stream sends what has a value as it\'s stored', () => {
  const { s, scores, ranked } = world();
  const live = s.live({ where, sort });
  assert.deepEqual(live.stored(3).map((m) => (m.data as { id: string }).id), ranked().slice(0, 3));
  const [none, some] = [record(people[0]!, { at: 20, body: text('x') }), record(people[0]!, { at: 21, body: text('y') })];
  scores.set(some!.id, 1);
  for (const e of [none!, some!]) assert.ok(s.put(e).ok);
  assert.deepEqual(live.arrive(none!), []);
  assert.equal(live.arrive(some!).length, 1);
  // What is deleted is gone, though the relay has dropped what it told of it.
  scores.delete(some!.id);
  assert.ok(s.put(record(people[0]!, { kind: DELETION_KIND, at: 30, body: { ids: [some!.id] } })).ok);
  assert.deepEqual(live.gone(), [{ event: 'gone', data: { id: some!.id } }]);
});

test('nothing found by its values is kept, as no record tells when they change', () => {
  const { s, all, scores } = world({ keepCountsFrom: 1 });
  const liked = { ...where, 'meta.hot': { $gte: 40 } };
  const joined = { where: { ...where, author: { $in: { $from: { ...where, 'meta.hot': { $gte: 60 } }, $select: 'author' } } } };
  const live = s.live(joined);
  const seen = () => [s.count({ where: liked }), s.split({ where: liked, split: 2 }).count, s.query(joined).length];
  assert.deepEqual(seen(), [4, 4, 6]);
  for (const e of all) scores.set(e.id, 0);
  assert.deepEqual(seen(), [0, 0, 0]);
  assert.ok(live.stale);
});

test('what this relay doesn\'t sort by is unsupported, as another may, and what none does is invalid', () => {
  const { s } = world();
  const code = (by: string, dir = -1) => {
    try {
      s.query({ where, sort: { [by]: dir } });
    } catch (e) {
      return (e as { code: string }).code;
    }
    return 'ok';
  };
  assert.equal(code('meta.hot'), 'ok');
  for (const by of ['meta.lang', 'meta.top']) assert.equal(code(by), 'unsupported', by);
  for (const by of ['meta.bytes', 'meta.work', 'meta.work.hashwx', 'meta.uri', 'meta.Hot', 'author']) assert.equal(code(by), 'invalid', by);
  assert.equal(code('meta.hot', 0), 'invalid');
});

test('a relay\'s own fields don\'t have the names of those that every relay gives', () => {
  for (const name of ['bytes', 'work', 'score', 'Hot', 'a.b']) assert.throws(() => newStore(() => NOW, { meta: { [name]: { type: 'integer', of: () => 1 } } }), { code: 'invalid' }, name);
});

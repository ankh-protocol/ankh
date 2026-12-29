// 08 §5.1, §11: only the first match of each author, and counts of who wrote what matches.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNobodyRecord, type AnkhRecord } from '../src/record.ts';
import { WRAP_KIND } from '../src/kinds.ts';
import { checkCountQuery, checkQuery } from '../src/query.ts';
import type { StoreOptions } from '../src/store.ts';
import { at, K, makeIdentity, record, storeWith, T0, text, type TestIdentity } from './helpers.ts';

const people = Array.from({ length: 7 }, (_, i) => makeIdentity('distinct/' + i));
const NOW = T0 + 1_000_000;

let seed = 5;
const rand = (n: number) => {
  seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
  return (seed >>> 12) % n;
};

/** Statements and essays by a few people, some of whom write far more, and edit; several at one moment. */
const records: AnkhRecord[] = [];
for (let i = 0; i < 90; i++) {
  const who = people[Math.min(rand(7), rand(7), rand(7))]!;
  const topics = [[], ['a'], ['b'], ['a', 'b']][rand(4)]!;
  const body = text(i % 3 === 0 ? 'chess' : 'go', topics.length > 0 ? { topics } : {});
  const slot = 's' + rand(6);
  const old = records.findLast((e) => e.author === who.identity && e.slot === slot);
  records.push(rand(3) === 0 ? record(who, { at: 1_000 * i, slot, body, ...(old ? { edits: old } : {}) }) : record(who, { at: 1_000 * (i - (i % 4)), body }));
}

function world(options: StoreOptions = {}) {
  const s = storeWith(NOW, people, options);
  for (const e of records) assert.ok(s.put(e).ok);
  return s;
}

const firsts = (es: AnkhRecord[]) => es.filter((e, i) => es.findIndex((x) => x.author === e.author) === i).map((e) => e.id);

const wheres = [
  { kind: K.statement },
  { kind: { $in: [K.statement, K.essay] } },
  { kind: K.statement, author: { $in: people.slice(1, 5).map((p) => p.identity) } },
  { kind: K.statement, 'body.topics': 'a' },
  { kind: { $in: [K.statement, K.essay] }, 'body.topics': { $ne: 'a' } },
  { kind: K.statement, $text: 'chess' },
  { kind: K.statement, author: { $in: { $from: { kind: K.essay, 'body.topics': 'b' }, $select: 'author' } } },
  { $or: [{ kind: K.essay }, { author: people[0]!.identity, 'body.topics': 'b' }] },
];

test('a query with distinct has the first match of each author in its order, whatever its pages', () => {
  const whole = world();
  // One that stops reading after a few records has short pages, which still come to the same.
  const hurried = world({ maxRead: { page: 3, set: 10_000 } });
  for (const where of wheres) {
    for (const sort of [undefined, { updated: 1 }, { 'meta.seq': -1 }] as const) {
      for (const versions of ['current', 'all'] as const) {
        const q = { where, versions, ...(sort ? { sort } : {}) };
        const expected = firsts(whole.query(q));
        assert.ok(expected.length > 1 && expected.length <= people.length, JSON.stringify(q));
        assert.deepEqual(whole.query({ ...q, distinct: 'author' }).map((e) => e.id), expected, JSON.stringify(q));
        for (const s of [whole, hurried]) {
          for (const limit of [1, 4]) {
            const got: string[] = [];
            let after: string | undefined;
            let pages = 0;
            do {
              const page = s.page({ ...q, distinct: 'author', limit }, { after });
              assert.ok(page.records.length <= limit);
              got.push(...page.records.map((e) => e.id));
              after = page.next;
              assert.ok(++pages <= 2 * records.length + 2, 'each page goes on');
            } while (after !== undefined);
            assert.deepEqual(got, expected, JSON.stringify([q, limit]));
          }
        }
        assert.equal(whole.count({ where, versions, distinct: 'author' }), expected.length, JSON.stringify(q));
      }
    }
  }
});

test('whoever writes again between two pages isn\'t sent twice, nor for something older', () => {
  const s = storeWith(NOW, people);
  const [ana, ben, cat] = people as [(typeof people)[0], (typeof people)[0], (typeof people)[0]];
  const put = (who: typeof ana, ms: number) => {
    const e = record(who, { at: ms, body: text('hi') });
    assert.ok(s.put(e).ok);
    return e;
  };
  put(ana, 1);
  put(ben, 2);
  const cats = put(cat, 3);
  const anas = put(ana, 4);
  const q = { where: { kind: K.statement }, distinct: 'author', limit: 1 };
  const first = s.page(q);
  assert.deepEqual(first.records, [anas]);
  put(ben, 5);
  const second = s.page(q, { after: first.next });
  // Ben's newest is before where the page starts, as any record that arrives there is missed (08 §5), so there's no more.
  assert.deepEqual(second, { records: [cats] });
});

test('includes are of what a page with distinct sends', () => {
  const s = world();
  const q = { where: { kind: K.statement }, distinct: 'author', include: [{ where: { kind: K.essay, slot: 's1', author: { $in: { $select: 'author' } } } }] };
  const page = s.page(q);
  const authors = new Set(page.records.map((e) => e.author));
  assert.equal(authors.size, page.records.length);
  assert.ok(page.included!.length > 0 && page.included!.every((e) => authors.has(e.author)));
});

test('nobody is no author: records by did:null:null are neither sent nor counted', () => {
  const s = world();
  const ana = people[0]!;
  for (let i = 0; i < 3; i++) assert.ok(s.put(createNobodyRecord({ kind: WRAP_KIND, published: at(i), body: { to: ana.identity, kind: K.statement, key: ana.issue(0).slot!, ciphertext: 'AAAA' } })).ok);
  const where = { kind: { $in: [WRAP_KIND, K.statement] } };
  const all = (q: object) => s.query({ where, ...q }, undefined, ana.identity);
  assert.equal(all({}).filter((e) => e.kind === WRAP_KIND).length, 3);
  assert.deepEqual(all({ distinct: 'author' }).map((e) => e.id), firsts(all({}).filter((e) => e.kind !== WRAP_KIND)));
  assert.equal(s.count({ where, distinct: 'author' }, undefined, ana.identity), all({ distinct: 'author' }).length);
  assert.equal(s.count({ where: { kind: WRAP_KIND }, distinct: 'author' }, undefined, ana.identity), 0);
});

test('a count by value: as many counts, each as if the value were there alone (08 §11.2)', () => {
  const [ana, ben, cat] = people as [TestIdentity, TestIdentity, TestIdentity];
  const s = storeWith(T0 + 10_000_000, people);
  const posts = [ana, ben].map((who, i) => record(who, { body: text('post ' + i, { topics: ['a', 'b'].slice(0, i + 1) }), at: i }));
  const more = [ana, ana, cat].map((who, i) => record(who, { body: text('more ' + i, { topics: ['a', 'c'] }), at: 10 + i }));
  for (const e of [...posts, ...more]) assert.equal(s.publish(e).ok, true);
  const by = (q: object) => s.countBy(q);
  const where = { kind: K.statement, 'body.topics': { $in: ['c', 'b', 'x', 'a'] } };
  // The second reads the records, as the backend can't decide it.
  for (const w of [where, { ...where, slot: { $exists: false } }]) {
    assert.deepEqual(by({ where: w, by: 'body.topics' }), { count: 5, by: [3, 1, 0, 5] });
    assert.deepEqual(by({ where: w, by: 'body.topics', distinct: 'author' }), { count: 3, by: [2, 1, 0, 3] });
  }
  assert.deepEqual(by({ where: { ...where, author: { $in: [cat.identity, ana.identity] } }, by: 'author' }), { count: 4, by: [1, 3] });
  assert.deepEqual(by({ where: { kind: K.statement, 'body.topics': { $in: ['a', 'b'], $nin: ['c'] } }, by: 'body.topics' }), { count: 2, by: [2, 1] }, 'its other conditions hold');
  const bad = (q: object) => assert.throws(() => checkCountQuery(q), /^AnkhError: invalid|invalid: /, JSON.stringify(q));
  bad({ where, by: 'author' });
  bad({ where, by: 5 });
  bad({ where, by: 'body.topics', split: 4 });
  bad({ where: { kind: K.statement, 'body.topics': 'a' }, by: 'body.topics' });
  bad({ where: { $and: [where] }, by: 'body.topics' });
  bad({ where: { author: { $in: { $from: {}, $select: 'author' } } }, by: 'author' });
  assert.throws(() => checkQuery({ where, by: 'body.topics' }), /unknown query member by/);
});

test('distinct is of authors alone, and not in a subscription, a split count or a sort by relevance', () => {
  const s = world();
  const where = { kind: K.statement };
  for (const distinct of ['kind', 'body.subject', true, null, ['author']]) {
    assert.throws(() => s.page({ where, distinct }), { code: 'invalid' });
    assert.throws(() => s.count({ where, distinct }), { code: 'invalid' });
  }
  assert.throws(() => s.live({ where, distinct: 'author' }), { code: 'invalid' });
  assert.throws(() => s.split({ where, distinct: 'author', split: 2 }), { code: 'invalid' });
  assert.throws(() => s.page({ where: { $text: 'chess' }, sort: { 'meta.score': -1 }, distinct: 'author' }), { code: 'invalid' });
});

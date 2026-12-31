// 08 §12: to whoever may not find a record, everything is as if it weren't
// there: what is found, where a page ends, and what is refused.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rawCid, utf8 } from '../src/codec.ts';
import { decodeCursor } from '../src/cursor.ts';
import { kindOf, type Definition } from '../src/kinds.ts';
import { DEFAULT_LIMITS, MemoryBackend, type AnkhRecord, type Query, type Store } from '../src/index.ts';
import { makeIdentity, newStore, record, storeWith, T0, teach } from './helpers.ts';

const [ann, ben, eve] = [makeIdentity('hidden/ann'), makeIdentity('hidden/ben'), makeIdentity('hidden/eve')];
const FIELDS = {
  title: { type: 'string', max: 200, index: ['prefix', 'text'] },
  price: { type: 'integer', index: ['exact', 'sort'] },
  topics: { type: 'array', max: 8, of: { type: 'string', max: 64 }, index: ['exact'] },
  to: { type: 'string', max: 200, index: ['exact'] },
  owner: { type: 'identity', index: ['exact'] },
} as const;
const body = { type: 'object', fields: FIELDS, required: ['owner', 'to'] } as const;
const OPEN = { name: 'example-open', slot: { type: 'string' }, body } as unknown as Definition;
const MEMO = { name: 'example-memo', slot: { type: 'string' }, readers: ['author', 'body.owner'], body } as unknown as Definition;
const DROP = { name: 'example-drop', slot: { type: 'string' }, unlisted: 'body.to', body } as unknown as Definition;
/** Found by the same field as those, but there are none. */
const OTHER = { ...DROP, name: 'example-other' } as Definition;
const [open, memo, drop, other] = [kindOf(OPEN), kindOf(MEMO), kindOf(DROP), kindOf(OTHER)];

const people = [ann, ben, eve];
const make = (kind: string, i: number, who = people[i % 3]!, to: string = ben.identity) =>
  record(who, { kind, slot: `${i}`, at: 10 * (i % 40), published: 10 * (i % 40), body: { title: `quantum ${i % 2 ? 'chess' : 'go'} ${i}`, price: i % 5, topics: [i % 3 ? 'a' : 'b'], to, owner: ben.identity } });
const seen = Array.from({ length: 40 }, (_, i) => make(open, i));
/** Ben's and Ann's memos, and ones found only by a value, among the rest in every order: none is Eve's to find. */
const unseen = Array.from({ length: 120 }, (_, i) => make(i % 2 ? memo : drop, i, i % 4 < 2 ? ann : ben, i % 2 ? ben.identity : `secret ${i % 7}`));

function store(records: AnkhRecord[], maxRead = { page: 5, set: 45 }, backend?: MemoryBackend): Store {
  const s = backend ? newStore(() => T0 + 1_000, { maxRead, backend }) : storeWith(T0 + 1_000, [], { maxRead });
  for (const d of [OPEN, MEMO, DROP, OTHER]) assert.deepEqual(teach(s, d), { ok: true });
  for (const e of [...people.map((p) => p.issue(0)), ...records]) assert.ok(s.put(e).ok);
  return s;
}
const mixed = seen.flatMap((e, i) => [...unseen.slice(3 * i, 3 * i + 3), e]);
const without = store(seen);
const among = store(mixed);

/** What an answer is, or how it's refused. */
const told = (f: () => unknown): unknown => {
  try {
    return f();
  } catch (err) {
    const { code, message } = err as Error & { code?: string };
    assert.ok(code === 'unsupported' || code === 'auth-required', message);
    return `${code}: ${message}`;
  }
};
/** Every page of a query, each with where its cursor is: at a record it read, by id, as arrival isn't the same in both stores. */
const pages = (s: Store, q: Query, viewer?: string): unknown =>
  told(() => {
    const out: unknown[] = [];
    for (let after: string | undefined; ; ) {
      const p = s.page(q, { after, viewer });
      out.push({ sent: p.records.map((e) => e.id), ...(p.included && { with: p.included.map((e) => e.id).sort() }), at: p.next && decodeCursor(s.backend.cursorKey(), q, p.next).id });
      if (!p.next) return out;
      after = p.next;
    }
  });

const all = [ann, ben, eve].map((p) => p.identity);
/** What only the reference checks, so that records are read and not sent, and pages end at them. */
const few = { $or: [{ 'body.price': 1 }, { 'body.price': 9 }] };
const WHERES = [
  {},
  few,
  { author: { $in: all } },
  { author: { $in: all }, ...few },
  { author: ben.identity, published: { $gte: seen[20]!.published } },
  { kind: { $in: [memo, open] } },
  { kind: { $in: [memo, open, drop] }, ...few },
  { kind: memo },
  { kind: memo, author: ben.identity },
  { kind: { $in: [memo, open] }, author: { $in: [eve.identity, ben.identity] } },
  { kind: { $in: [drop, open] }, 'body.to': 'secret' },
  { kind: { $in: [drop, open] }, 'body.to': { $gte: 'secret' } },
  { kind: { $in: [drop, open] }, 'body.topics': 'a', ...few },
  { 'body.topics': 'b' },
  { 'body.price': { $gte: 2 } },
  { 'body.to': ben.identity },
  { 'body.title': { $prefix: 'quantum ch' } },
  { $text: 'quantum chess' },
  { 'meta.bytes': { $gt: 10 } },
  { 'meta.bytes': { $gt: 100_000 } },
  { 'meta.bytes': { $lt: 1 }, author: { $in: all } },
  { $and: [{ kind: open }, few] },
  { id: { $in: [...unseen.slice(0, 50), ...seen.slice(0, 5)].map((e) => e.id) } },
  { 'body.owner': { $in: { $from: { author: ben.identity }, $select: 'body.owner' } } },
] as unknown as Query['where'][];
const SORTS = [undefined, { published: 1 }, { updated: -1 }, { 'meta.seq': 1 }, { 'meta.seq': -1 }, { 'body.price': 1 }, { 'body.price': -1 }] as const;

test('pages end where they would, and what is refused is refused, as if what someone may not find were not there', () => {
  let ended = 0;
  let refused = 0;
  for (const where of WHERES) {
    for (const sort of SORTS) {
      for (const versions of ['current', 'all'] as const) {
        const q = { where, versions, limit: 4, ...(sort && { sort }) } as Query;
        for (const viewer of [undefined, eve.identity]) {
          const expected = pages(without, q, viewer);
          assert.deepEqual(pages(among, q, viewer), expected, JSON.stringify([q, viewer]));
          if (typeof expected === 'string') refused++;
          else ended += (expected as { sent: unknown[]; at?: string }[]).filter((p) => p.sent.length < 4 && p.at).length;
        }
      }
    }
  }
  // Or it would show nothing of either. The backend in memory gives rows in no order, of which no page ends early.
  assert.ok(refused > 0 && (ended > 0 || !process.env.ANKH_BACKEND), `${refused} refused, ${ended} short pages`);
});

test('so it is for counts, splits, joins, includes, one of each author, and what is found by a value', () => {
  // One set more than is read: a relay that counted hidden records would refuse it.
  for (const where of [...WHERES, { 'meta.bytes': { $gt: 10 }, ...few }] as Query['where'][]) {
    for (const viewer of [undefined, eve.identity]) {
      const name = JSON.stringify([where, viewer]);
      for (const f of [
        (s: Store) => s.count({ where } as never, undefined, viewer),
        (s: Store) => s.count({ where, distinct: 'author' } as never, undefined, viewer),
        (s: Store) => s.split({ where, split: 8 } as never, undefined, viewer),
      ]) assert.deepEqual(told(() => f(among)), told(() => f(without)), name);
      assert.deepEqual(pages(among, { where, limit: 2, distinct: 'author' } as Query, viewer), pages(without, { where, limit: 2, distinct: 'author' } as Query, viewer), name);
      // A search is of the query itself, not of a subquery.
      const from = '$text' in where ? { author: { $in: all } } : where;
      const joined = { where: { kind: open, author: { $in: { $from: from, $select: 'author' } } }, limit: 3 } as unknown as Query;
      assert.deepEqual(pages(among, joined, viewer), pages(without, joined, viewer), name);
      const including = { where, limit: 4, include: [open, memo].map((kind) => ({ where: { kind, slot: '1', author: { $in: { $select: 'author' } } } })) } as unknown as Query;
      assert.deepEqual(pages(among, including, viewer), pages(without, including, viewer), name);
    }
  }
});

test('whoever may find them finds them all, in order, as the reference does', () => {
  const reference = store(mixed, undefined, new MemoryBackend());
  const roomy = store(mixed, { page: 7, set: 1_000 });
  Object.assign((reference as unknown as { maxRead: object }).maxRead, { page: 1_000, set: 1_000 });
  let found = 0;
  const wheres = [...WHERES, { kind: { $in: [drop, open] }, 'body.to': { $in: ['secret 2', 'secret 3', ben.identity] } }, { kind: drop, 'body.to': 'secret 4', 'body.topics': 'a' }, { kind: memo, $text: 'chess' }, { kind: memo, 'body.price': { $gte: 2 } }, { kind: { $in: [memo, open] }, 'meta.bytes': { $gt: 10 } }, { id: unseen[1]!.id, kind: memo, 'body.to': ben.identity }] as Query['where'][];
  for (const where of wheres) {
    for (const sort of [...SORTS, ...('$text' in where ? [{ 'meta.score': -1 }] : [])]) {
      const q = { where, versions: 'all', limit: 500, ...(sort && { sort }) } as Query;
      const flat = (s: Store) => {
        const p = pages(s, q, ben.identity);
        return typeof p === 'string' ? p : (p as { sent: string[] }[]).flatMap((x) => x.sent);
      };
      const expected = flat(reference);
      assert.deepEqual(flat(roomy), expected, JSON.stringify(q));
      if (typeof expected !== 'string') found += expected.filter((id) => unseen.some((e) => e.id === id)).length;
    }
    const counted = (s: Store) => told(() => [s.count({ where } as never, undefined, ben.identity), s.split({ where, split: 8 } as never, undefined, ben.identity)]);
    assert.deepEqual(counted(roomy), counted(reference), JSON.stringify(where));
  }
  assert.ok(found > 100);
});

test('one found by a value, of a kind that the filter does not name among many, is not there either', () => {
  const q = (n: number): Query => ({ where: { kind: { $in: [other, ...Array.from({ length: n }, (_, i) => rawCid(utf8(`kind ${i}`)))] }, 'body.to': 'secret 4' } });
  const limits = { ...DEFAULT_LIMITS, maxQueryValues: 5_000 };
  for (const n of [2, 1_100]) {
    for (const sort of [{ published: -1 }, { 'meta.seq': 1 }, { 'body.price': 1 }] as const) assert.deepEqual(among.page({ ...q(n), sort }, { limits }), { records: [] }, `${n} kinds`);
    assert.deepEqual(among.page({ where: { ...q(n).where, id: { $in: unseen.map((e) => e.id) } } }, { limits }), { records: [] });
  }
});

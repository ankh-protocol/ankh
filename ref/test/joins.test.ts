// 08 §8: what subqueries found is kept until something could change it (src/joins.ts).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { DELETION_KIND, MEMBER_KIND, SPACE_KIND } from '../src/kinds.ts';
import { DEFAULT_LIMITS } from '../src/query.ts';
import type { AnkhRecord, Body } from '../src/record.ts';
import { Store } from '../src/store.ts';
import { following, K, makeIdentity, record, storeWith, subjectSlot, T0, text, type TestIdentity } from './helpers.ts';

const ana = makeIdentity('joins/ana');
const ben = makeIdentity('joins/ben');
const cat = makeIdentity('joins/cat');
const people = [ana, ben, cat];
const SLOT = 'club';
const SPACE = formatAddress(ana.identity, SPACE_KIND, SLOT);

const followsOf = (who: TestIdentity) => ({ $from: { kind: K.follow, author: who.identity }, $select: 'body.subject' });
const feedOf = (who: TestIdentity) => ({ where: { kind: K.statement, author: { $in: followsOf(who) } } });

test('only what could change what a subquery found makes a stream stale', () => {
  const s = storeWith(T0 + 10_000_000, people);
  const put = (e: AnkhRecord) => assert.equal(s.publish(e).ok, true);
  const live = s.live(feedOf(ana));
  const stale = (e: AnkhRecord) => {
    put(e);
    const was = live.stale;
    if (was) live.refresh();
    return was;
  };
  const deletion = (who: TestIdentity, address: string, at: number) => record(who, { kind: DELETION_KIND, at, body: { addresses: [address] } });
  assert.equal(stale(record(ben, { ...following(cat.identity), at: 1_000 })), false, 'someone else follows');
  assert.equal(stale(record(ana, { at: 2_000, body: text('hi') })), false, 'she posts');
  assert.equal(stale(deletion(ben, formatAddress(ben.identity, K.follow, subjectSlot(cat.identity)), 3_000)), false, 'someone else unfollows');
  const post = record(cat, { at: 4_000, body: text('meow') });
  put(post);
  assert.equal(live.matches(post), false);
  assert.equal(stale(record(ana, { ...following(cat.identity), at: 5_000 })), true, 'she follows');
  assert.equal(live.matches(post), true);
  assert.equal(stale(deletion(ana, formatAddress(ana.identity, K.follow, subjectSlot(cat.identity)), 6_000)), true, 'she unfollows');
  assert.equal(live.matches(post), false);
});

test('a live query over the limits matches nothing until its subqueries find less (14 §3.1)', () => {
  const s = storeWith(T0 + 10_000_000, people);
  const follow = (who: TestIdentity, at: number) => s.publish(record(ana, { ...following(who.identity), at }));
  follow(ben, 1_000);
  const post = record(ben, { at: 2_000, body: text('hi') });
  s.publish(post);
  const live = s.watch(feedOf(ana), { ...DEFAULT_LIMITS, maxSubqueryValues: 1 });
  live.refresh();
  assert.equal(live.matches(post), true);
  follow(cat, 3_000);
  assert.equal(live.stale, true);
  assert.throws(() => live.refresh(), /^AnkhError: unsupported|unsupported/);
  assert.deepEqual([live.stale, live.matches(post)], [false, false]);
  s.publish(record(ana, { kind: DELETION_KIND, at: 4_000, body: { addresses: [formatAddress(ana.identity, K.follow, subjectSlot(cat.identity))] } }));
  assert.equal(live.stale, true);
  live.refresh();
  assert.equal(live.matches(post), true);
});

test('whatever is stored, deleted, dropped or expires, answers are as if nothing were kept', () => {
  let now = T0 + 1_000;
  const s = storeWith(() => now, people, { rules: [{ where: { kind: K.article }, keep: 1 }, { where: { space: { $exists: true } } }, { where: {} }] });
  let seed = 5;
  const rand = (n: number) => {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
    return (seed >>> 12) % n;
  };
  const one = <T>(xs: readonly T[]): T => xs[rand(xs.length)]!;

  // A statement by each, for what the joins find to be seen by.
  for (const p of people) s.publish(record(p, { at: 0, body: text(p.identity.slice(-4)) }));

  const froms = [
    ...people.map((p) => ({ kind: K.follow, author: p.identity })),
    { kind: K.follow },
    { kind: { $in: [K.follow, K.mute] }, author: { $in: [ana.identity, ben.identity] } },
    { kind: K.follow, author: { $in: followsOf(ana) } },
    // Follows are never in a space, but articles may be.
    { kind: K.article, space: SPACE },
    { kind: K.article, space: { $exists: true } },
    { kind: K.article, author: cat.identity, space: { $in: [SPACE] } },
    { author: { $ne: cat.identity }, kind: K.article },
    { kind: MEMBER_KIND, space: SPACE },
  ];
  const queries = [
    ...froms.map(($from) => ({ where: { kind: K.statement, author: { $in: { $from, $select: $from.kind === K.article || $from.kind === MEMBER_KIND ? 'slot' : 'body.subject' } } } })),
    ...people.map((p) => ({ where: { kind: K.statement, author: { $nin: { $from: { kind: K.mute, author: p.identity }, $select: 'body.subject' } } } })),
  ];
  const viewers = people.map((p) => p.identity);
  const lives = queries.flatMap((q) => viewers.map((v) => ({ q, v, live: s.live(q, undefined, v) })));
  const statements = s.query({ where: { kind: K.statement } });
  assert.equal(statements.length, 3);

  const versions = new Map<string, AnkhRecord>();
  const seen = new Set<string>();
  const taken = new Set<string>();
  for (let i = 0; i < 150; i++) {
    now += rand(30) === 0 ? 86_400_000 : 60_000;
    const at = now - T0;
    const who = one(people);
    const whom = one(people);
    const put = (author: TestIdentity, o: { kind: string; slot: string; space?: string; body?: Body; expires?: number }) => {
      const address = formatAddress(author.identity, o.kind, o.slot, o.space);
      const old = versions.get(address);
      const e = record(author, { ...o, at, ...(old && s.get(old.id) ? { edits: old } : {}) });
      if (!s.publish(e, author.identity).ok) return;
      versions.set(address, e);
      taken.add(o.kind + (o.space !== undefined));
    };
    const op = rand(12);
    if (op < 3) put(who, { ...following(whom.identity), ...(rand(4) === 0 ? { expires: at + 200_000 } : {}) });
    else if (op < 5) put(who, { kind: K.article, slot: whom.identity, body: text(''), space: rand(3) > 0 ? SPACE : undefined });
    else if (op === 5) put(who, { kind: K.mute, slot: one(['m1', 'm2']), body: { subject: whom.identity } });
    else if (op === 6) put(ana, { kind: SPACE_KIND, slot: SLOT, space: SPACE, body: { relays: ['https://relay.example.com'], visibility: one(['hidden', 'listed', 'public']) } });
    else if (op === 7) put(ana, { kind: MEMBER_KIND, slot: whom.identity, space: SPACE, body: { role: one(['reader', 'writer', 'moderator']) } });
    else if (op === 8 && versions.size > 0) {
      const e = one([...versions.values()]);
      const address = formatAddress(e.author, e.kind, e.slot!, e.space);
      const by = people.find((p) => p.identity === e.author)!;
      s.publish(record(by, { kind: DELETION_KIND, space: e.space, at, body: { addresses: [address] } }), by.identity);
    } else if (op === 9 && rand(4) === 0) {
      s.publish(record(who, { kind: DELETION_KIND, space: SPACE, at, body: { identities: [whom.identity] } }), who.identity);
    } else if (op === 10) s.dropOld();

    // The same records, read by stores that have kept nothing, not even from another viewer.
    const fresh = new Map(viewers.map((v) => [v, new Store(() => now, { backend: s.backend, rules: s.rules })]));
    for (const { q, v, live } of lives) {
      const want = fresh.get(v)!.query(q, undefined, v).map((e) => e.id);
      seen.add(want.join());
      assert.deepEqual(s.query(q, undefined, v).map((e) => e.id), want, `page ${i}: ${JSON.stringify(q)}`);
      if (live.stale) live.refresh();
      assert.deepEqual(statements.filter((e) => live.matches(e)).map((e) => e.id).sort(), [...want].sort(), `stream ${i}: ${JSON.stringify(q)}`);
    }
  }
  assert.deepEqual([seen.size, taken.size], [8, 6], 'every answer there is was given, and every sort of record taken');
});

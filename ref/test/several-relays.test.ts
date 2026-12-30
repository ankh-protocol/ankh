// docs/several-relays.md: the guide's own queries, run against two stores as
// relays, bring together what either has, and what a trusted one leaves out can
// be had and checked later.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { cidOf } from '../src/codec.ts';
import { ARTICLE_KIND, DELETION_KIND, ERASURE_KIND, SIGNING_KEY_KIND, kindOf, STANDARD_DEFINITIONS } from '../src/kinds.ts';
import type { CountQuery, Query } from '../src/query.ts';
import { timeOf, type AnkhRecord } from '../src/record.ts';
import type { Store } from '../src/store.ts';
import { findMissing, fingerprint, type Entry } from '../src/sync.ts';
import { validateRecord } from '../src/validate.ts';
import { at, following, K, makeIdentity, record, storeWith, T0, testKinds, text, uri, type TestIdentity } from './helpers.ts';

const me = makeIdentity('several/me');
const ivy = makeIdentity('several/ivy');
const NOW = T0 + 1_000_000;
const SLOT = 'p6yqcueapkm3x';
const SECTION_2 = '## 2. Ask for a few whole, and for the ids of the page';

const GUIDE = readFileSync(new URL('../../docs/several-relays.md', import.meta.url), 'utf8');
/** The guide's blocks of a sort under a heading, with the identities, kinds and ids they stand for. */
function guide<T>(sort: string, heading: string, stands: Record<string, string> = {}): T[] {
  const from = GUIDE.indexOf(heading + '\n');
  assert.ok(from >= 0, heading);
  const end = GUIDE.slice(from + heading.length).search(/\n##/);
  const section = GUIDE.slice(from, end < 0 ? undefined : from + heading.length + end);
  return [...section.matchAll(/```json ([\w.-]+)\n([\s\S]*?)```/g)].filter((m) => m[1] === sort).map((m) => {
    let json = m[2]!.replace(/did:key:uoCQ1CJy…dKsw/g, ivy.identity).replace(/<([a-z-]+)>/g, (_, n: string) => (n === 'me' ? me.identity : n === 'signing-key' ? SIGNING_KEY_KIND : kindOf(STANDARD_DEFINITIONS[n]!)));
    for (const [name, value] of Object.entries(stands)) json = json.replaceAll(name, value);
    return JSON.parse(json) as T;
  });
}

const post = (who: TestIdentity, slot: string, ms: number) => record(who, { kind: K.post, slot, at: ms, body: text(`${who.name} says ${slot}`) });
const follow = record(me, { ...following(ivy.identity), at: 0 });
const relay = (...records: AnkhRecord[]): Store => {
  const s = storeWith(NOW, [me, ivy]);
  for (const r of [follow, ...records]) assert.deepEqual(s.publish(r, r.author), { ok: true });
  return s;
};
const ids = (records: { id: string }[]) => records.map((r) => r.id);
const entry = (r: AnkhRecord): Entry => ({ id: r.id, updated: timeOf(r) });

test('the first relay to list ids sends its records, and each other only what none before had', () => {
  const [a, b, c] = [post(ivy, 'a', 1), post(ivy, 'b', 2), post(ivy, 'c', 3)];
  const relays = [relay(a, c), relay(a, b), relay(a, c)];
  const [, listed] = guide<Query>('query', SECTION_2);
  assert.deepEqual(relays[1]!.answer(listed!), [{ id: b.id, published: b.published }, { id: a.id, published: a.published }]);

  const have = new Set<string>();
  const sent = relays.map((s) => {
    const lacks = ids(s.answer(listed!)).filter((id) => !have.has(id));
    for (const id of lacks) have.add(id);
    const [, , byId] = guide<Query>('query', SECTION_2, { 'bafkreibbb2…44': lacks[0] ?? a.id, 'bafkreiccc3…': lacks[1] ?? lacks[0] ?? a.id });
    return lacks.length === 0 ? [] : s.query(byId!);
  });
  assert.deepEqual(sent, [[c, a], [b], []]);
});

test('the newest few come whole, only those newer than the newest kept', () => {
  const posts = Array.from({ length: 8 }, (_, i) => post(ivy, `s${i}`, i + 1));
  const s = relay(...posts);
  const newest = (kept: AnkhRecord) => s.query(guide<Query>('query', SECTION_2, { '2026-12-22T14:20:37.054Z': kept.published })[0]!);
  assert.deepEqual(newest(posts[5]!), [posts[7], posts[6]]);
  assert.deepEqual(newest(posts[0]!), posts.slice(3).reverse());
  assert.deepEqual(newest(posts[7]!), []);
});

test('a key record is found by the key that a record names, and profiles by author', () => {
  const profile = record(ivy, { kind: K.profile, slot: '', at: 2, body: { name: 'Ivy' } });
  const [key, profiles] = guide<Query>('query', '### The keys and profiles', { 'bafkreig3y…3ekm': post(ivy, 'a', 1).key! });
  assert.deepEqual(relay().query(key!), [ivy.issue(0)]);
  assert.deepEqual(relay(profile).query(profiles!), [profile]);
});

test('what deleted a record is found on the relay that lacks it, an erasure too', () => {
  const theirs = post(ivy, SLOT, 1);
  const deletion = record(ivy, { kind: DELETION_KIND, at: 2, body: { addresses: [formatAddress(ivy.identity, K.post, SLOT)] } });
  const erasure = record(ivy, { signer: ivy.root, kind: ERASURE_KIND, at: 3, body: { identity: ivy.identity } });
  const [q] = guide<Query>('query', '### Deleted on one, not on the other');
  assert.deepEqual(q!.where['meta.deletes'], { $in: [uri(theirs), ivy.identity] });
  assert.deepEqual(relay().query(q!), [], 'one that never had it');
  assert.deepEqual(relay(theirs, deletion).query(q!), [deletion]);
  assert.deepEqual(relay(theirs, erasure).query(q!), [erasure]);
});

test('the first of each relay\'s pages merged are the first of all, and the next page goes on by time', () => {
  const posts = Array.from({ length: 60 }, (_, i) => post(ivy, `s${i}`, 10 * Math.floor(i / 2)));
  const relays = [relay(...posts.filter((_, i) => i % 3 !== 0)), relay(...posts.filter((_, i) => i % 3 !== 1))];
  // By `published` and then id, as relays sort (08 §5).
  const newest = [...posts].sort((a, b) => (a.published === b.published ? (a.id < b.id ? 1 : -1) : a.published < b.published ? 1 : -1));
  const [, listed] = guide<Query>('query', SECTION_2);

  const shown: { id: string; published: string }[] = [];
  let q = listed!;
  for (let page = 0; page < 4 && shown.length < posts.length; page++) {
    const all = new Map(relays.flatMap((s) => s.answer(q)).map((r) => [r.id, r as { id: string; published: string }]));
    const merged = newest.filter((r) => all.has(r.id)).slice(0, q.limit);
    for (const r of merged) if (!ids(shown).includes(r.id)) shown.push(r);
    assert.deepEqual(ids(shown), ids(newest.slice(0, shown.length)), 'nothing is missing between');
    [q] = guide<Query>('query', '### The next page', { '2026-12-22T14:20:37.054Z': shown.at(-1)!.published }) as [Query];
  }
  assert.equal(shown.length, posts.length);
});

test('a stream of ids has those of followed people as they come', () => {
  const s = relay();
  const [q] = guide<Query>('query', '## 4. Stay up to date');
  const live = s.live(q!);
  const said = [post(ivy, 'a', 1), post(me, 'b', 2)];
  for (const r of said) assert.deepEqual(s.publish(r, r.author), { ok: true });
  assert.deepEqual(said.map((r) => live.matches(r)), [true, false]);
});

test('an app goes on from the last meta.seq, and compares its copy both ways', async () => {
  const mine = [post(me, 'a', 1), post(me, 'b', 2), post(me, 'c', 3)];
  const s = relay(mine[0]!, mine[1]!);
  const all = [me.issue(0), follow, ...mine];
  const [since] = guide<Query>('query', '### When the app opens', { '1797271800000000': '0' });
  const read = s.answer(since!);
  assert.deepEqual(ids(read), ids(all.slice(0, 4)));
  const last = read[2]!.meta!.seq as number;
  const [later] = guide<Query>('query', '### When the app opens', { '1797271800000000': String(last) });
  assert.deepEqual(ids(s.answer(later!)), [mine[1]!.id]);

  const [compare] = guide<CountQuery & { split: number }>('count-query', '### Compare now and then');
  const scope = { where: compare!.where };
  const source = { split: (q: CountQuery & { split: number }) => s.split(q), page: (q: Query, after?: string) => s.page(q, { after }) };
  assert.equal(s.split({ ...compare!, split: 2 }).ranges[1]!.fingerprint, fingerprint(s.query({ ...scope, sort: { updated: 1 } }).slice(2).map(entry)));
  // The app lacks its second post, and the relay the third.
  const held = all.filter((r) => r !== mine[1]);
  assert.deepEqual(await findMissing(source, held.map(entry), scope), [mine[1]!.id]);
  assert.deepEqual(held.filter((r) => !ids(s.query({ ...scope, limit: 100 })).includes(r.id)), [mine[2]]);
});

test('a relay copies another whole, each key before what it signed', () => {
  const s = relay(post(ivy, 'a', 1), post(me, 'b', 2));
  const [q] = guide<Query>('query', '### Starting from nothing');
  const copy = storeWith(NOW, []);
  for (const { meta: _, ...r } of s.answer(q!)) assert.deepEqual(copy.publish(r as unknown as AnkhRecord), { ok: true });
  assert.deepEqual(copy.split({ where: {}, split: 2 }), s.split({ where: {}, split: 2 }));
});

test('without its sig a record\'s id still checks, and with it added later the record does', () => {
  const theirs = post(ivy, 'a', 1);
  const s = relay(theirs);
  const [feed, proof] = guide<Query>('query', '### Leave out the signatures', { 'bafkreibbb2…44': theirs.id });
  const [sent] = s.answer(feed!);
  assert.ok(!('sig' in sent!));
  assert.equal(cidOf(sent as Record<string, unknown>, 'id'), theirs.id);
  assert.notEqual(cidOf({ ...sent, published: at(9) }, 'id'), theirs.id);

  const [rest] = s.answer(proof!);
  assert.deepEqual(rest, { id: theirs.id, sig: theirs.sig });
  const whole = { ...sent, ...rest };
  assert.deepEqual(whole, theirs);
  assert.ok(validateRecord(whole, [ivy.issue(0)], testKinds).valid);
});

test('only what is shown of an article is sent', () => {
  const article = record(ivy, { kind: ARTICLE_KIND, slot: 'a', at: 1, body: { title: 'Why Ankh', content: 'Long.' } });
  const [q] = guide<Query>('query', '### Ask only for what\'s shown');
  assert.deepEqual(relay(article).answer(q!), [{ id: article.id, author: ivy.identity, published: article.published, body: { title: 'Why Ankh' } }]);
});

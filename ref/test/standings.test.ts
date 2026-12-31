// docs/moderation.md and kinds/standing.md: the guide's own queries, run
// against a store, find only what those a turnstile has let in wrote.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { APP_KIND, AUTH_KIND, DELETION_KIND, STANDARD_DEFINITIONS, STANDING_DEFINITION, STANDING_KIND, kindOf, slotFrom } from '../src/kinds.ts';
import { DEFAULT_LIMITS, type CountQuery, type Filter, type Query } from '../src/query.ts';
import type { AnkhRecord } from '../src/record.ts';
import type { Store } from '../src/store.ts';
import { formatAddress } from '../src/address.ts';
import { validateRecord } from '../src/validate.ts';
import { K, makeIdentity, on, reacting, record, storeWith, subjectSlot, T0, testKinds, text, uri, type TestIdentity } from './helpers.ts';

const turnstile = makeIdentity('standings/turnstile');
const another = makeIdentity('standings/another');
const ana = makeIdentity('standings/ana');
const ben = makeIdentity('standings/ben');
const cat = makeIdentity('standings/cat');
const everyone = [turnstile, another, ana, ben, cat];

const post = (who: TestIdentity, slot: string, at: number, more = {}) => record(who, { kind: K.post, slot, at, body: text(who.name + ' says ' + slot, more) });
const inPlace = (place: string, subject: string, word: string) => {
  const body = { place, subject, standing: word };
  return { kind: STANDING_KIND, slot: slotFrom(STANDING_DEFINITION, { author: '', body })!, body };
};
const standing = (by: TestIdentity, who: TestIdentity, word: string, at: number, more: { edits?: AnkhRecord; expires?: number } = {}) =>
  record(by, { ...inPlace(by.identity, who.identity, word), at, ...more });
const publish = (s: Store, ...records: AnkhRecord[]) => {
  for (const r of records) assert.deepEqual(s.publish(r, r.author), { ok: true });
};

const GUIDE = readFileSync(new URL('../../docs/moderation.md', import.meta.url), 'utf8');
const PAGE = readFileSync(new URL('../../kinds/standing.md', import.meta.url), 'utf8');
/** The page's open place is an app of ana's. */
const PLACE = 'ankh:' + ana.identity + '/' + APP_KIND + '/lantern';
/** The protocol's own kinds that they name. */
const OWN: Record<string, string> = { auth: AUTH_KIND, deletion: DELETION_KIND };
/** The guide's blocks of a sort under a heading, with the identities and kinds they stand for. */
function guide<T>(sort: string, heading: string, page = GUIDE): T[] {
  const from = page.indexOf(heading + '\n');
  assert.ok(from >= 0, heading);
  const end = page.slice(from + heading.length).search(/\n##/);
  const people: Record<string, string> = { turnstile: turnstile.identity, another: another.identity, me: cat.identity, owner: ana.identity, place: PLACE };
  const section = page.slice(from, end < 0 ? undefined : from + heading.length + end);
  return [...section.matchAll(/```json ([\w.-]+)\n([\s\S]*?)```/g)].filter((m) => m[1] === sort).map((m) => {
    const json = m[2]!
      .replace(/did:key:uoCQVf6g…tppw/g, ana.identity)
      .replace(/did:key:uoCQ1CJy…dKsw/g, ben.identity)
      .replace(/<([a-z-]+)>/g, (_, n: string) => people[n] ?? OWN[n] ?? kindOf(STANDARD_DEFINITIONS[n]!));
    return JSON.parse(json) as T;
  });
}
const ids = (s: Store, q: Query, viewer?: string) => s.query(q, undefined, viewer).map((r) => r.id);

test('the guide\'s feed has only posts by those let in, by the turnstile named, whatever they wrote before', () => {
  const s = storeWith(T0 + 1_000_000, everyone);
  const [as, bs, cs] = [post(ana, 'a1', 1), post(ben, 'b1', 2), post(cat, 'c1', 3)];
  publish(s, as, bs, cs);
  const [feed] = guide<Query>('query', '## 4. Show only those let in');
  assert.deepEqual(ids(s, feed!), [], 'a relay without standings lets in nobody');

  const suspended = standing(turnstile, ben, 'suspended', 5);
  publish(s, standing(turnstile, ana, 'member', 4), suspended, standing(cat, cat, 'member', 6), standing(another, cat, 'member', 7));
  assert.deepEqual(ids(s, feed!), [as.id], 'nor can anyone let themselves in');
  const live = s.live(feed!);
  assert.deepEqual([as, bs, cs].map((r) => live.matches(r)), [true, false, false]);

  publish(s, standing(turnstile, ben, 'trusted', 8, { edits: suspended }));
  assert.deepEqual(ids(s, feed!), [bs.id, as.id]);
  publish(s, record(turnstile, { kind: DELETION_KIND, at: 9, body: { addresses: [formatAddress(turnstile.identity, STANDING_KIND, inPlace(turnstile.identity, ana.identity, '').slot)] } }));
  assert.deepEqual(ids(s, feed!), [bs.id]);
});

test('a standing that expires ends by itself', () => {
  let now = T0 + 1_000;
  const s = storeWith(() => now, everyone);
  const as = post(ana, 'a1', 1);
  publish(s, as, standing(turnstile, ana, 'member', 2, { expires: 5_000 }));
  const [feed] = guide<Query>('query', '## 4. Show only those let in');
  assert.deepEqual(ids(s, feed!), [as.id]);
  now = T0 + 6_000;
  assert.deepEqual(ids(s, feed!), []);
});

test('the guide\'s query by kind lets members comment and only the trusted post, and its count is of people let in', () => {
  const s = storeWith(T0 + 1_000_000, everyone);
  const as = post(ana, 'p6yqcueapkm3x', 1);
  const bs = post(ben, 'b1', 2);
  const [answer, strangers] = [ben, cat].map((who, i) => record(who, { kind: K.comment, slot: 'c1', at: 3 + i, body: text('Hi.', on(as)) }));
  publish(s, as, bs, answer!, strangers!, standing(turnstile, ana, 'trusted', 5), standing(turnstile, ben, 'member', 6));
  const [, byKind] = guide<Query>('query', '## 4. Show only those let in');
  assert.deepEqual(ids(s, byKind!), [answer!.id, as.id]);

  publish(s, ...[ben, cat].map((who, i) => record(who, { ...reacting(uri(as), '❤️'), at: 7 + i })));
  const [count] = guide<CountQuery>('count-query', '## 4. Show only those let in');
  assert.equal(s.count(count!), 1);
  assert.equal(s.count({ where: { kind: K.reaction, 'body.subject': uri(as) } }), 2);
});

test('the guide\'s feed with includes has the standing of whoever wrote what members repost and quote, and none of strangers', () => {
  const s = storeWith(T0 + 1_000_000, everyone);
  const [bs, cs] = [post(ben, 'b1', 1), post(cat, 'c1', 2)];
  const quoting = post(ana, 'a1', 3, { quote: uri(bs) });
  const repost = record(ana, { kind: K.repost, slot: subjectSlot(uri(cs)), at: 4, body: { subject: uri(cs) } });
  const [ofAna, ofBen] = [standing(turnstile, ana, 'member', 5), standing(turnstile, ben, 'suspended', 6)];
  publish(s, bs, cs, quoting, repost, ofAna, ofBen);
  const [feed] = guide<Query>('query', '### What members repost and quote');
  const page = s.page(feed!);
  assert.deepEqual(page.records.map((r) => r.id), [repost.id, quoting.id]);
  assert.deepEqual(page.included!.map((r) => r.id).sort(), [bs, cs, ofAna, ofBen].map((r) => r.id).sort());
});

test('the include finds standings however many there are, where a subquery is refused', () => {
  const s = storeWith(T0 + 1_000_000, everyone);
  const as = post(ana, 'a1', 1);
  const ofAna = standing(turnstile, ana, 'member', 2);
  publish(s, as, ofAna, standing(turnstile, ben, 'member', 3));
  const [feed] = guide<Query>('query', '### What members repost and quote');
  const few = { ...DEFAULT_LIMITS, maxSubqueryValues: 1 };
  assert.throws(() => s.page(feed!, { limits: few }), /subqueries produce more than 1/);
  const { author: _, ...where } = feed!.where as Filter;
  assert.deepEqual(s.page({ ...feed!, where }, { limits: few }).included!.map((r) => r.id), [ofAna.id]);
});

test('the guide\'s look-ups and its queries by several turnstiles find what they say', () => {
  const s = storeWith(T0 + 1_000_000, everyone);
  const [as, bs, cs] = [post(ana, 'a1', 1), post(ben, 'b1', 2), post(cat, 'c1', 3)];
  const [ofAna, ofBen, ofCat] = [standing(turnstile, ana, 'member', 4), standing(turnstile, ben, 'member', 5), standing(another, cat, 'member', 6)];
  publish(s, as, bs, cs, ofAna, ofBen, ofCat, standing(another, ben, 'suspended', 7));

  const [mine] = guide<Query>('query', '### Publish their standing');
  assert.deepEqual(ids(s, mine!), [], 'cat has none with this turnstile');
  const [authors] = guide<Query>('query', '### What comes from other relays');
  assert.deepEqual(ids(s, authors!), [ofBen.id, ofAna.id]);

  const [either, butFor] = guide<Query>('query', '## 6. Go by others\' turnstiles');
  assert.deepEqual(ids(s, either!), [cs.id, bs.id, as.id]);
  assert.deepEqual(ids(s, butFor!), [as.id]);
});

test('the guide\'s key signs standings, takes them away, and signs in to its homes once allowed, and nothing else', () => {
  const [alone] = guide<Filter[]>('signing-key.body.allow', '## 1. Make the turnstile an identity');
  const [withReports] = guide<Filter[]>('signing-key.body.allow', '## 5. Moderate');
  const signs = (allow: Filter[], o: Parameters<typeof record>[1]) => validateRecord(record(turnstile, { ...o, signer: turnstile.limited(1, allow) }), [turnstile.issue(1, { allow })], testKinds).valid;
  const letIn = inPlace(turnstile.identity, ana.identity, 'member');
  const signIn = (url: string) => ({ kind: AUTH_KIND, expires: 60_000, body: { url } });
  for (const allow of [alone!, withReports!]) {
    assert.equal(signs(allow, letIn), true);
    assert.equal(signs(allow, { kind: DELETION_KIND, body: { addresses: [formatAddress(turnstile.identity, letIn.kind, letIn.slot)] } }), true);
    assert.equal(signs(allow, { kind: K.post, slot: 'x', body: text('x') }), false);
    assert.equal(signs(allow, signIn('https://relay.example.org/')), false);
  }
  assert.deepEqual([alone!, withReports!].map((a) => signs(a, signIn('https://relay.example.com/'))), [false, true]);
});

test('a standing in one place says nothing of another, and changes nothing there', () => {
  const s = storeWith(T0 + 1_000_000, everyone);
  const as = post(ana, 'a1', 1);
  const elsewhere = 'ankh:' + turnstile.identity + '/' + APP_KIND + '/other';
  publish(s, as, record(turnstile, { ...inPlace(elsewhere, ana.identity, 'member'), at: 2 }));
  const [feed] = guide<Query>('query', '## 4. Show only those let in');
  assert.deepEqual(ids(s, feed!), [], 'let in elsewhere');
  publish(s, standing(turnstile, ana, 'member', 3), record(turnstile, { ...inPlace(elsewhere, ana.identity, 'excluded'), at: 4 }));
  assert.deepEqual(ids(s, feed!), [as.id], 'kept out elsewhere');
});

test('the guide\'s query hides one post and keeps its author', () => {
  const s = storeWith(T0 + 1_000_000, everyone);
  const [one, two] = [post(ana, 'a1', 1), post(ana, 'a2', 2)];
  publish(s, one, two, standing(turnstile, ana, 'member', 3), record(turnstile, { ...inPlace(turnstile.identity, uri(one), 'excluded'), at: 4 }));
  const [feed] = guide<Query>('query', '### Hide one post');
  assert.deepEqual(ids(s, feed!), [two.id]);
});

test('an open place is without the people and posts its owner keeps out, there or everywhere, and only the owner can', () => {
  let now = T0 + 1_000;
  const s = storeWith(() => now, everyone);
  const [open] = guide<Query>('query', '## Queries', PAGE);
  const say = (who: TestIdentity, slot: string, at: number) => record(who, { kind: K.post, slot, at, body: { ...text(slot), topics: ['quantum'] } });
  const [b1, b2, c1] = [say(ben, 'b1', 1), say(ben, 'b2', 2), say(cat, 'c1', 3)];
  publish(s, b1, b2, c1);
  assert.deepEqual(ids(s, open!), [c1, b2, b1].map((r) => r.id), 'it is open to all');
  publish(s, record(cat, { ...inPlace(PLACE, ben.identity, 'excluded'), at: 4 }), record(ana, { ...inPlace(PLACE, ben.identity, 'member'), at: 5 }));
  assert.deepEqual(ids(s, open!), [c1, b2, b1].map((r) => r.id), 'a guest keeps out nobody');
  publish(s, record(ana, { ...inPlace(PLACE, uri(b1), 'excluded'), at: 6 }), record(ana, { ...inPlace(ana.identity, cat.identity, 'excluded'), at: 7, expires: 5_000 }));
  assert.deepEqual(ids(s, open!), [b2.id]);
  now = T0 + 6_000;
  assert.deepEqual(ids(s, open!), [c1, b2].map((r) => r.id), 'and for a while only');
});

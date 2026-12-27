// Follows (kinds/follow.md).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_LIMITS } from '../src/query.ts';
import { validateRecord } from '../src/validate.ts';
import { following, K, makeIdentity, record, storeWith, subjectSlot, T0, testKinds, text, uri } from './helpers.ts';

const dan = makeIdentity('test/follows/dan');
const ivy = makeIdentity('test/follows/ivy');
const check = (o: Parameters<typeof record>[1]) => validateRecord(record(dan, o), [dan.issue(0)], testKinds);
const post = record(ivy, { kind: K.post, slot: 'kq3vnfz2xw7ma', body: { content: 'Hi.' } });
const NOSTR = 'nostr:npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6';

test('a follow is of anything with a URI, says by what protocol, and has its slot made from the subject alone', () => {
  const all: [string, string][] = [[ivy.identity, 'ankh'], [uri(post), 'ankh'], [NOSTR, 'nostr'], ['did:plc:oky5czdrnfjpqslsw2a5iclo', 'atproto'], ['https://mastodon.social/users/Gargron', 'activitypub'], ['https://heidi.example/feed.xml', 'rss'], [`https://heidi.example/`, 'web']];
  for (const [subject, protocol] of all) assert.equal(check(following(subject, protocol)).valid, true, subject.slice(0, 60));
  assert.equal(following(ivy.identity, 'ankh').slot, following(ivy.identity, 'web').slot, 'one follow of each thing');
  assert.equal(check({ ...following(ivy.identity), slot: subjectSlot(dan.identity) }).valid, false, 'made from another subject');
  assert.equal(check({ ...following(ivy.identity), slot: ivy.identity }).valid, false, 'the subject itself');
  assert.equal(check({ kind: K.follow, slot: subjectSlot(ivy.identity), body: { subject: ivy.identity } }).valid, false, 'no protocol');
  assert.equal(check(following(ivy.identity, 'Ankh')).valid, false, 'a protocol in uppercase');
});

test('follows are found by protocol, and a home feed joins only those on Ankh', () => {
  const s = storeWith(() => T0 + 1_000_000, [dan, ivy]);
  const [toIvy, toNostr] = [record(dan, { ...following(ivy.identity), at: 1 }), record(dan, { ...following(NOSTR, 'nostr'), at: 2 })];
  const fromIvy = record(ivy, { at: 3, body: text('hi') });
  for (const e of [toIvy, toNostr, fromIvy]) assert.deepEqual(s.publish(e), { ok: true });
  const found = (where: object) => s.query({ where }).map((e) => e.id);
  assert.deepEqual(found({ kind: K.follow, author: dan.identity, 'body.protocol': 'nostr' }), [toNostr.id]);
  assert.deepEqual(found({ kind: K.follow, 'body.subject': ivy.identity }), [toIvy.id]);

  const feed = (from: object) => ({ where: { kind: K.statement, author: { $in: { $from: { kind: K.follow, author: dan.identity, ...from }, $select: 'body.subject' } } } });
  assert.deepEqual(s.query(feed({})).map((e) => e.id), [fromIvy.id], 'a URI that is no identity is no author\'s');
  // Those elsewhere count towards maxSubqueryValues, unless the join leaves them out.
  const one = { ...DEFAULT_LIMITS, maxSubqueryValues: 1 };
  assert.throws(() => s.query(feed({}), one), /subqueries produce more than 1/);
  assert.deepEqual(s.query(feed({ 'body.protocol': 'ankh' }), one).map((e) => e.id), [fromIvy.id]);
});

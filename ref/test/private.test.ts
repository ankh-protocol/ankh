// What someone keeps to themselves (kinds/design.md#private-data): in a kind that only its author reads,
// and encrypted.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DELETION_KIND, FOLLOW_KIND, STANDARD_DEFINITIONS } from '../src/kinds.ts';
import { checkRecord, uriOf, type Body } from '../src/record.ts';
import { K, makeIdentity, record, storeWith, T0, testKinds, text } from './helpers.ts';

const ana = makeIdentity('private/ana');
const ben = makeIdentity('private/ben');
const NOW = T0 + 1_000_000;

test('whom someone follows in private makes their feed, and nobody else learns of it, even once it\'s deleted', () => {
  const s = storeWith(NOW, [ana, ben]);
  const post = record(ben, { kind: K.post, slot: 'hi', at: 1, body: text('hi') });
  const follow = record(ana, { kind: K.watch, slot: 'k3vqy6tkc2wna', at: 2, body: { subject: ben.identity } });
  for (const e of [post, follow]) assert.deepEqual(s.publish(e, e.author), { ok: true });

  const feed = { where: { kind: K.post, author: { $in: { $from: { kind: K.watch, author: ana.identity }, $select: 'body.subject' } } } };
  assert.deepEqual(s.query(feed, undefined, ana.identity).map((e) => e.id), [post.id]);
  assert.deepEqual(s.query(feed, undefined, ben.identity), []);
  assert.deepEqual(s.query({ where: { kind: K.watch, 'body.subject': ben.identity } }, undefined, ben.identity), []);
  assert.throws(() => s.query({ where: { kind: K.watch } }), { code: 'auth-required' });

  // In one query with whom she follows in public .
  const both = { where: { kind: K.post, author: { $in: { $from: { kind: { $in: [FOLLOW_KIND, K.watch] }, author: ana.identity, 'body.subject': { $gte: 'did:key:', $lt: 'did:key;' } }, $select: 'body.subject' } } } };
  assert.deepEqual(s.query(both, undefined, ana.identity).map((e) => e.id), [post.id]);

  const unfollow = record(ana, { kind: DELETION_KIND, at: 3, body: { addresses: [uriOf(follow)] } });
  assert.deepEqual(s.publish(unfollow, ana.identity), { ok: true });
  assert.deepEqual(s.query(feed, undefined, ana.identity), []);
  assert.ok(!JSON.stringify(unfollow).includes(ben.identity));
});

test('a mute\'s slot doesn\'t tell what it\'s about, and only its author reads it', () => {
  const d = STANDARD_DEFINITIONS.mute!;
  assert.deepEqual(d.readers, ['author']);
  assert.equal(d.slot!.type, 'string');
  assert.equal(d.slot!.from, undefined);
});

test('what is encrypted can\'t be published in the clear', () => {
  const body = { key: 'bafkreih2m5xqe', notes: { text: 'Buy milk.' } } as unknown as Body;
  assert.throws(() => checkRecord(record(ana, { kind: K.notes, slot: '', body }), testKinds), { code: 'invalid' });
});

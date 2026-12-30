// What someone keeps to themselves: kinds/private-follow.md,
// kinds/private-bookmark.md, kinds/draft.md and kinds/known-accounts.md.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DELETION_KIND, DRAFT_KIND, FOLLOW_KIND, KNOWN_ACCOUNTS_KIND, PRIVATE_BOOKMARK_KIND, PRIVATE_FOLLOW_KIND, STANDARD_DEFINITIONS } from '../src/kinds.ts';
import { checkRecord, uriOf, type Body } from '../src/record.ts';
import { K, makeIdentity, record, storeWith, T0, testKinds, text } from './helpers.ts';

const ana = makeIdentity('private/ana');
const ben = makeIdentity('private/ben');
const NOW = T0 + 1_000_000;

test('a private follow makes its author\'s feed, and nobody else learns of it, even once it\'s deleted', () => {
  const s = storeWith(NOW, [ana, ben]);
  const post = record(ben, { kind: K.post, slot: 'hi', at: 1, body: text('hi') });
  const follow = record(ana, { kind: PRIVATE_FOLLOW_KIND, slot: 'k3vqy6tkc2wna', at: 2, body: { subject: ben.identity } });
  for (const e of [post, follow]) assert.deepEqual(s.publish(e, e.author), { ok: true });

  const feed = { where: { kind: K.post, author: { $in: { $from: { kind: PRIVATE_FOLLOW_KIND, author: ana.identity }, $select: 'body.subject' } } } };
  assert.deepEqual(s.query(feed, undefined, ana.identity).map((e) => e.id), [post.id]);
  assert.deepEqual(s.query(feed, undefined, ben.identity), []);
  assert.deepEqual(s.query({ where: { kind: PRIVATE_FOLLOW_KIND, 'body.subject': ben.identity } }, undefined, ben.identity), []);
  assert.throws(() => s.query({ where: { kind: PRIVATE_FOLLOW_KIND } }), { code: 'auth-required' });

  // In one query with whom she follows in public (kinds/private-follow.md).
  const both = { where: { kind: K.post, author: { $in: { $from: { kind: { $in: [FOLLOW_KIND, PRIVATE_FOLLOW_KIND] }, author: ana.identity, 'body.subject': { $gte: 'did:key:', $lt: 'did:key;' } }, $select: 'body.subject' } } } };
  assert.deepEqual(s.query(both, undefined, ana.identity).map((e) => e.id), [post.id]);

  const unfollow = record(ana, { kind: DELETION_KIND, at: 3, body: { addresses: [uriOf(follow)] } });
  assert.deepEqual(s.publish(unfollow, ana.identity), { ok: true });
  assert.deepEqual(s.query(feed, undefined, ana.identity), []);
  assert.ok(!JSON.stringify(unfollow).includes(ben.identity));
});

test('no private kind has a slot that tells what it\'s about, or readers but its author', () => {
  for (const name of ['private-follow', 'private-bookmark', 'draft', 'known-accounts', 'mute']) {
    const d = STANDARD_DEFINITIONS[name]!;
    assert.deepEqual(d.readers, ['author'], name);
    assert.equal(d.slot!.type, 'string', name);
    assert.equal(d.slot!.from, undefined, name);
  }
});

test('what is encrypted can\'t be published in the clear', () => {
  const key = 'bafkreih2m5xqe';
  for (const [kind, body] of [
    [PRIVATE_BOOKMARK_KIND, { key, bookmark: { subject: ben.identity } }],
    [DRAFT_KIND, { key, draft: { kind: K.post, body: { content: 'hi' } } }],
    [KNOWN_ACCOUNTS_KIND, { key, known: { identity: ben.identity, accounts: [] } }],
  ] as [string, Body][]) {
    assert.throws(() => checkRecord(record(ana, { kind, slot: 'x', body }), testKinds), { code: 'invalid' });
  }
});

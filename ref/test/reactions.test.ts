// Reactions and reposts (kinds/reaction.md, kinds/repost.md).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateRecord } from '../src/validate.ts';
import { emojiFile, K, makeIdentity, reacting, record, subjectSlot, testKinds, uri } from './helpers.ts';

const dan = makeIdentity('test/reactions/dan');
const ivy = makeIdentity('test/reactions/ivy');
const check = (o: Parameters<typeof record>[1]) => validateRecord(record(dan, o), [dan.issue(0)], testKinds);
const post = record(ivy, { kind: K.post, slot: 'kq3vnfz2xw7ma', body: { content: 'Hi.' } });

test('a subject is anything with a URI, and the slot is made from it, whatever its length', () => {
  for (const subject of [uri(post), uri(record(ivy)), ivy.identity, 'https://example.com/why-ankh', 'urn:isbn:9780140449136', `https://example.com/${'x'.repeat(2_000)}`]) {
    assert.equal(check(reacting(subject, '🔥')).valid, true, subject.slice(0, 60));
    assert.equal(check({ kind: K.repost, slot: subjectSlot(subject), body: { subject } }).valid, true, subject.slice(0, 60));
  }
  for (const kind of [K.reaction, K.repost]) {
    const body = { subject: uri(post), ...(kind === K.reaction ? { reactions: ['🔥'] } : {}) };
    assert.equal(check({ kind, slot: subjectSlot(ivy.identity), body }).valid, false, 'made from another subject');
    assert.equal(check({ kind, slot: uri(post), body }).valid, false, 'the subject itself');
  }
});

test('a reaction holds up to 16 different ones, custom emoji among them by cid', () => {
  const custom = emojiFile('blobcat');
  const r = reacting(uri(post), '❤️', custom.cid);
  assert.equal(check({ ...r, body: { ...r.body, emojis: [custom], mentions: [ivy.identity] } }).valid, true);
  assert.equal(check(reacting(uri(post))).valid, false, 'none: it is deleted instead');
  assert.equal(check(reacting(uri(post), '🔥', '🔥')).valid, false, 'one twice');
  assert.equal(check(reacting(uri(post), ...Array.from({ length: 16 }, (_, i) => String.fromCodePoint(0x1f600 + i)))).valid, true);
  assert.equal(check(reacting(uri(post), ...Array.from({ length: 17 }, (_, i) => String.fromCodePoint(0x1f600 + i)))).valid, false);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTEXT } from '../src/algs.ts';
import { checkpointBlob, createEvent, createRotation } from '../src/event.ts';
import { validateEvent } from '../src/validate.ts';
import { event, key, makeIdentity, T0 } from './helpers.ts';

const dave = makeIdentity('dave');
const reason = (v: ReturnType<typeof validateEvent>) => (v.valid ? '' : v.reason);

test('kinds are core names or domain/name', () => {
  const make = (kind: string) => event(dave, { kind, slot: '' });
  for (const kind of ['note', 'encryption-key', 'ditto.pub/zap-split', 'a.b-c.example/x1']) {
    assert.equal(validateEvent(make(kind)).valid, true, kind);
  }
  for (const kind of ['', 'Note', 'note-', '-note', 'two--hyphens', 'nodomain/x', 'ditto.pub/', 'ditto.pub/Zap', 'a/b/c', 'x'.repeat(129)]) {
    assert.match(reason(validateEvent(make(kind))), /kind/, JSON.stringify(kind));
  }
  assert.match(reason(validateEvent({ ...event(dave, { slot: 'x' }), kind: 1 })), /kind/);
});

test('slot is required and covered by the id; prev and expires are optional', () => {
  const ev = event(dave, { slot: 'a' });
  const { slot, ...noSlot } = ev;
  void slot;
  assert.match(reason(validateEvent(noSlot)), /missing slot/);
  assert.match(reason(validateEvent({ ...ev, slot: 'other' })), /wrong id/);
  assert.equal(validateEvent(event(dave, { slot: 'a', at: 1, prev: ev.id })).valid, true);
  assert.equal(validateEvent(event(dave, { kind: 'typing', slot: 't', expires: T0 + 30_000 })).valid, true);
  assert.match(reason(validateEvent(event(dave, { kind: 'typing', slot: 't', expires: T0 }))), /expires/);
});

test('an event has exactly one of next and rotation, and a signing key', () => {
  const ev = event(dave, { slot: 'a' });
  const { next, ...neither } = ev;
  void next;
  assert.match(reason(validateEvent(neither)), /exactly one of next and rotation/);
  assert.match(reason(validateEvent({ ...ev, rotation: 'ab'.repeat(32) })), /exactly one of next and rotation/);
  // A rotation key can't sign ordinary events.
  const withRotationKey = createEvent({
    author: dave.identity, signer: dave.rotationKey(1), next: dave.next, createdAt: T0, kind: 'note', slot: 'x',
  });
  assert.match(reason(validateEvent(withRotationKey)), /not allowed for signing keys/);
});

test('signatures: tampering and the wrong context are refused; slh128s works too', () => {
  const ev = event(dave, { slot: 'a', content: 'hi' });
  assert.match(reason(validateEvent({ ...ev, content: 'bye' })), /wrong id/);
  const wrongContext = { ...ev, sig: dave.signing(0).sign(ev.id, CONTEXT.rotation) };
  assert.match(reason(validateEvent(wrongContext)), /bad signature/);
  const slow = makeIdentity('dave-slow', 'slh128s');
  assert.equal(validateEvent(event(slow, { slot: 'a' })).valid, true);
  assert.equal(key('slh128s', 'x').key.startsWith('slh128s:'), true);
});

test('deletions name their own addresses, and are final', () => {
  const del = (tags: string[][], prev?: string) => event(dave, { kind: 'deletion', slot: 'd', tags, prev });
  assert.equal(validateEvent(del([['a', dave.identity, 'note', 'x']])).valid, true);
  assert.match(reason(validateEvent(del([]))), /at least one address/);
  assert.match(reason(validateEvent(del([['a', 'ff'.repeat(32), 'note', 'x']]))), /its author/);
  assert.match(reason(validateEvent(del([['a', dave.identity, 'note']]))), /exactly/);
  assert.match(reason(validateEvent(del([['a', dave.identity, 'deletion', 'x']]))), /cannot be deleted/);
  assert.match(reason(validateEvent(del([['a', dave.identity, 'rotation', '']]))), /cannot be deleted/);
  assert.match(reason(validateEvent(del([['a', dave.identity, 'note', 'x']], 'ab'.repeat(32)))), /cannot replace/);
});

test('rotation events are checked for their shape', () => {
  const base = {
    author: dave.identity, rotationKey: dave.rotationKey(1), signing: dave.signing(1).key,
    next: dave.rotationKey(2).id, createdAt: T0, from: dave.signing(0).id,
  };
  assert.equal(validateEvent(createRotation(base)).valid, true);
  assert.match(reason(validateEvent(createRotation({ ...base, from: undefined }))), /from tag/);
  assert.match(reason(validateEvent(createRotation({ ...base, signing: dave.rotationKey(3).key }))), /signing keys/);
  const cp = checkpointBlob(['ab'.repeat(32)]);
  assert.equal(validateEvent(createRotation({ ...base, checkpoints: [{ hash: cp.hash, count: 1 }] })).valid, true);
});

test('checkpoint blobs are sorted, deduplicated 32-byte ids', () => {
  const { blob, count } = checkpointBlob(['aa'.repeat(32), '01'.repeat(32), 'aa'.repeat(32)]);
  assert.equal(count, 2);
  assert.equal(blob[0], 0x01);
  assert.equal(blob.length, 64);
});

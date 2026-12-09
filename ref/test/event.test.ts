import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTEXT, keyDigest } from '../src/algs.ts';
import { digestOf } from '../src/codec.ts';
import { createEvent } from '../src/event.ts';
import { validateEvent } from '../src/validate.ts';
import { event, makeIdentity, T0 } from './helpers.ts';

const dave = makeIdentity('dave');
const keys = () => [dave.issue(0)];
const check = (e: unknown) => validateEvent(e, keys());
const reason = (v: ReturnType<typeof validateEvent>) => (v.valid ? '' : v.reason);

test('kinds are core names or domain/name', () => {
  const make = (kind: string) => event(dave, { kind, slot: '' });
  for (const kind of ['note', 'encryption-key', 'ditto.pub/zap-split', 'a.b-c.example/x1']) {
    assert.equal(check(make(kind)).valid, true, kind);
  }
  for (const kind of ['', 'Note', 'note-', '-note', 'two--hyphens', 'nodomain/x', 'ditto.pub/', 'ditto.pub/Zap', 'a/b/c', 'x'.repeat(129)]) {
    assert.match(reason(check(make(kind))), /kind/, JSON.stringify(kind));
  }
  assert.match(reason(check({ ...event(dave, { slot: 'x' }), kind: 1 })), /kind/);
});

test('slot is required and covered by the id; prev and expires are optional', () => {
  const ev = event(dave, { slot: 'a' });
  const { slot, ...noSlot } = ev;
  void slot;
  assert.match(reason(check(noSlot)), /missing slot/);
  assert.match(reason(check({ ...ev, slot: 'other' })), /wrong id/);
  assert.equal(check(event(dave, { slot: 'a', at: 1, prev: ev.id })).valid, true);
  assert.equal(check(event(dave, { kind: 'typing', slot: 't', expires: T0 + 30_000 })).valid, true);
  assert.match(reason(check(event(dave, { kind: 'typing', slot: 't', expires: T0 }))), /expires/);
});

test('an ordinary event names its signing key by digest', () => {
  const ev = event(dave, { slot: 'a' });
  assert.equal(ev.key, dave.signing(0).id);
  const { key, ...noKey } = ev;
  void key;
  assert.match(reason(check(noKey)), /key must be the key digest/);
  assert.match(reason(check({ ...ev, key: dave.signing(0).key })), /key must be the key digest/);
});

test('signatures: tampering, the wrong context and the wrong key are refused', () => {
  const ev = event(dave, { slot: 'a', content: 'hi' });
  assert.match(reason(check({ ...ev, content: 'bye' })), /wrong id/);
  assert.match(reason(check({ ...ev, sig: dave.signing(0).sign(ev.id, CONTEXT.key) })), /bad signature/);
  // Signed by key 1, but claiming key 0.
  assert.match(reason(check({ ...ev, sig: dave.signing(1).sign(ev.id, CONTEXT.event) })), /bad signature/);
});

test('deletions name their own addresses, and can\'t delete deletions or key events', () => {
  const del = (tags: string[][], prev?: string) => event(dave, { kind: 'deletion', slot: 'd', tags, prev });
  assert.equal(check(del([['a', dave.identity, 'note', 'x']])).valid, true);
  assert.match(reason(check(del([]))), /at least one address/);
  assert.match(reason(check(del([['a', 'ff'.repeat(32), 'note', 'x']]))), /its author/);
  assert.match(reason(check(del([['a', dave.identity, 'note']]))), /exactly/);
  assert.match(reason(check(del([['a', dave.identity, 'deletion', 'x']]))), /cannot be deleted/);
  assert.match(reason(check(del([['a', dave.identity, 'key', dave.signing(0).id]]))), /cannot be deleted/);
  assert.match(reason(check(del([['a', dave.identity, 'note', 'x']], 'ab'.repeat(32)))), /cannot replace/);
});

test('key events are signed by the root and checked for their shape', () => {
  const k = dave.issue(0);
  assert.deepEqual(validateEvent(k), { valid: true, signer: 'root' });
  assert.equal(k.slot, keyDigest(dave.signing(0).key));
  assert.equal(k.key, undefined);

  const base = { key: dave.signing(0).key };
  // Signed in the event context instead of the key context.
  assert.match(reason(validateEvent({ ...k, sig: dave.root.sign(k.id, CONTEXT.event) })), /bad root signature/);
  // Another root can't issue keys for Dave.
  const other = makeIdentity('dave-impostor');
  assert.match(reason(validateEvent({ ...k, sig: other.root.sign(k.id, CONTEXT.key) })), /bad root signature/);

  // Shape: the slot is the key digest, one key tag of an allowed type, no key or expires member.
  const shaped = (patch: Record<string, unknown>) => {
    const { id, sig, ...body } = k;
    void id;
    void sig;
    return { ...body, ...patch };
  };
  // Shape is checked before the signature, so the signature doesn't matter here.
  const signed = (body: Record<string, unknown>) => ({ ...body, id: digestOf(body), sig: k.sig });
  assert.match(reason(validateEvent(signed(shaped({ slot: 'phone' })))), /slot is the key digest/);
  assert.match(reason(validateEvent(signed(shaped({ key: dave.signing(0).id })))), /no key member/);
  assert.match(reason(validateEvent(signed(shaped({ expires: T0 + 1 })))), /cannot expire/);
  assert.match(reason(validateEvent(signed(shaped({ tags: [] })))), /exactly one key tag/);
  assert.match(reason(validateEvent(signed(shaped({ slot: keyDigest(dave.root.key), tags: [['key', dave.root.key]] })))), /not allowed for signing keys/);
  assert.match(reason(validateEvent(signed(shaped({ tags: [['key', base.key], ['revoked', 'lost']] })))), /revoked tag/);
  assert.match(reason(validateEvent(signed(shaped({ tags: [['key', base.key], ['until', '01']] })))), /until tag/);
});

test('an event can\'t be signed with the root', () => {
  const ev = createEvent({ author: dave.identity, signer: dave.root, createdAt: T0, kind: 'note', slot: 'x' });
  // The root's key digest names no key event, so there's nothing to check it against.
  assert.equal(validateEvent(ev, keys()).valid, false);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTEXT } from '../src/algs.ts';
import { checkpointBlob, createEvent, validateEvent } from '../src/event.ts';
import { applyKeyEvent, deviceChange, interaction, signKeyEvent, type KeyEvent } from '../src/kel.ts';
import { resolveKel } from '../src/witness.ts';
import { key, simpleIdentity, T0 } from './helpers.ts';

const { icp, state: s0, c0 } = simpleIdentity('dave', ['dave-phone', 'dave-laptop']);
const identity = s0.identity;
const phone = key('mldsa44', 'dave-phone');
const laptop = key('mldsa44', 'dave-laptop');

function note(signer = phone, content = 'hello', kel: [number, string] = [0, s0.digest]) {
  return createEvent({ author: identity, device: signer, kel, createdAt: T0, kind: 'note', slot: `note-${content}`, content });
}

const kel0 = resolveKel(identity, [{ event: icp }]);

test('a device event is valid against the KEL', () => {
  assert.deepEqual(validateEvent(note(), kel0), { valid: true });
});

test('kinds are core names or domain/name', () => {
  const make = (kind: string) => createEvent({ author: identity, device: phone, kel: [0, s0.digest], createdAt: T0, kind, slot: '' });
  for (const kind of ['note', 'device-keys', 'ditto.pub/zap-split', 'a.b-c.example/x1']) {
    assert.equal(validateEvent(make(kind), kel0).valid, true, kind);
  }
  for (const kind of ['', 'Note', 'note-', '-note', 'two--hyphens', 'nodomain/x', 'ditto.pub/', 'ditto.pub/Zap', 'a/b/c', 'x'.repeat(129)]) {
    assert.match((validateEvent(make(kind), kel0) as { reason: string }).reason, /kind/, JSON.stringify(kind));
  }
  assert.match((validateEvent({ ...note(), kind: 1 }, kel0) as { reason: string }).reason, /kind/);
});

test('slot is required and covered by the id; prev and expires are optional', () => {
  const ev = note();
  const { slot, ...noSlot } = ev;
  void slot;
  assert.match((validateEvent(noSlot, kel0) as { reason: string }).reason, /missing slot/);
  assert.match((validateEvent({ ...ev, slot: 'other' }, kel0) as { reason: string }).reason, /wrong id/);
  const edit = createEvent({ author: identity, device: phone, kel: [0, s0.digest], createdAt: T0 + 1, kind: 'note', slot: ev.slot, prev: ev.id });
  assert.equal(validateEvent(edit, kel0).valid, true);
  const expiring = (expires: number) =>
    createEvent({ author: identity, device: phone, kel: [0, s0.digest], createdAt: T0, kind: 'typing', slot: 'x', expires });
  assert.equal(validateEvent(expiring(T0 + 30_000), kel0).valid, true);
  assert.match((validateEvent(expiring(T0), kel0) as { reason: string }).reason, /expires/);
});

test('deletions name their own addresses, and are final', () => {
  const del = (tags: string[][], extra: { prev?: string } = {}) =>
    createEvent({ author: identity, device: phone, kel: [0, s0.digest], createdAt: T0, kind: 'deletion', slot: 'd', tags, ...extra });
  assert.equal(validateEvent(del([['a', identity, 'note', 'x']]), kel0).valid, true);
  const reason = (e: unknown) => (validateEvent(e, kel0) as { reason: string }).reason;
  assert.match(reason(del([])), /at least one address/);
  assert.match(reason(del([['a', 'ff'.repeat(32), 'note', 'x']])), /its author/);
  assert.match(reason(del([['a', identity, 'note']])), /exactly/);
  assert.match(reason(del([['a', identity, 'deletion', 'x']])), /cannot be deleted/);
  assert.match(reason(del([['a', identity, 'note', 'x']], { prev: 'ab'.repeat(32) })), /cannot replace/);
});

test('tampering, a wrong context or a foreign device makes it invalid', () => {
  const ev = note();
  assert.equal(validateEvent({ ...ev, content: 'bye' }, kel0).valid, false);
  const wrongContext = { ...ev, sig: phone.sign(ev.id, CONTEXT.keyEvent) };
  assert.match((validateEvent(wrongContext, kel0) as { reason: string }).reason, /bad signature/);
  const stranger = note(key('mldsa44', 'stranger'));
  assert.equal((validateEvent(stranger, kel0) as { code: string }).code, 'device-revoked');
});

test('an event referring to a state the verifier lacks is unresolved', () => {
  const ev = note(phone, 'later', [3, 'f'.repeat(64)]);
  const v = validateEvent(ev, kel0);
  assert.equal(v.valid, false);
  assert.equal((v as { unresolved: boolean }).unresolved, true);
  assert.equal((validateEvent(note(phone, 'x', [0, 'f'.repeat(64)]), kel0) as { code: string }).code, 'invalid');
});

test('revoked devices: retired keeps history, compromised needs a checkpoint', () => {
  const kept = note(phone, 'mine');
  const forged = note(phone, 'backdated by a thief');
  const { blob, hash, count } = checkpointBlob([kept.id, note(laptop, 'other').id]);

  const ixn = signKeyEvent(interaction(s0, { anchors: [{ type: 'checkpoint', blob: hash, count }], createdAt: T0 + 1 }), [
    [0, c0],
  ]) as KeyEvent;
  const s1 = applyKeyEvent(s0, ixn);
  const retire = signKeyEvent(
    deviceChange(s1, { remove: [{ device: phone.id, reason: 'retired' }], createdAt: T0 + 2 }),
    [[0, c0]],
  ) as KeyEvent;
  const s2 = applyKeyEvent(s1, retire);
  const compromise = signKeyEvent(
    deviceChange(s2, { remove: [{ device: phone.id, reason: 'compromised' }], createdAt: T0 + 3 }),
    [[0, c0]],
  ) as KeyEvent;

  const retired = resolveKel(identity, [icp, ixn, retire].map((event) => ({ event })));
  assert.equal(validateEvent(forged, retired).valid, true, 'retired: old events stay valid');
  const late = note(phone, 'after removal', [2, s2.digest]);
  assert.equal((validateEvent(late, retired) as { code: string }).code, 'device-revoked');

  const compromised = resolveKel(identity, [icp, ixn, retire, compromise].map((event) => ({ event })));
  const blobs = (h: string) => (h === hash ? blob : undefined);
  assert.equal(validateEvent(kept, compromised, blobs).valid, true, 'checkpointed event survives');
  assert.equal(validateEvent(forged, compromised, blobs).valid, false, 'unknown event does not');
  assert.equal(validateEvent(kept, compromised).valid, false, 'without the blob, it cannot be shown');
  assert.equal(validateEvent(note(laptop, 'fine'), compromised).valid, true, 'other devices are unaffected');
});

test('checkpoint blobs are sorted, deduplicated 32-byte ids', () => {
  const a = 'aa'.repeat(32);
  const b = '01'.repeat(32);
  const { blob, count } = checkpointBlob([a, b, a]);
  assert.equal(count, 2);
  assert.equal(blob[0], 0x01);
  assert.equal(blob.length, 64);
});

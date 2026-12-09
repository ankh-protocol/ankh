import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTEXT, keyDigest } from '../src/algs.ts';
import { decodeIdentity, encodeIdentity, hex } from '../src/codec.ts';
import { acceptsNewEvents, canReplaceKeyEvent, resolveKey } from '../src/keys.ts';
import { validateEvent } from '../src/validate.ts';
import { event, makeIdentity, T0 } from './helpers.ts';

const alice = makeIdentity('alice');
const code = (v: ReturnType<typeof validateEvent>) => (v.valid ? 'valid' : v.code);

test('the identity is the root public key', () => {
  assert.match(alice.identity, /^[0-9a-f]{64}$/);
  assert.equal(alice.root.key, `slh128s:${Buffer.from(alice.identity, 'hex').toString('base64url')}`);
  assert.equal(decodeIdentity(encodeIdentity(alice.identity)), alice.identity);
  assert.equal(hex(Buffer.from(alice.identity, 'hex')), alice.identity);
});

test('an event checks out against the key event that issued its key', () => {
  const k0 = alice.issue(0, { name: 'Phone' });
  const note = event(alice, { slot: 'a' });
  assert.deepEqual(validateEvent(note, [k0]), { valid: true, signer: alice.signing(0).id, warn: false });

  const unresolved = validateEvent(note);
  assert.equal(code(unresolved), 'key-missing');
  assert.equal((unresolved as { unresolved: boolean }).unresolved, true);

  // A key event for a different key, or by a different author, doesn't help.
  assert.equal(code(validateEvent(note, [alice.issue(1)])), 'key-missing');
  const mallory = makeIdentity('mallory');
  const stolen = { ...event(mallory, { slot: 'a' }), author: alice.identity };
  assert.equal(code(validateEvent(stolen, [mallory.issue(0)])), 'invalid', 'the id covers the author');

  assert.equal(resolveKey(alice.identity, alice.signing(0).id, [k0])?.name, 'Phone');
});

test('a key event signed by another root is ignored', () => {
  const k0 = alice.issue(0);
  const mallory = makeIdentity('mallory');
  const forged = { ...k0, sig: mallory.root.sign(k0.id, CONTEXT.key) };
  assert.equal(resolveKey(alice.identity, alice.signing(0).id, [forged]), undefined);
  assert.equal(code(validateEvent(event(alice, { slot: 'a' }), [forged])), 'key-missing');
});

test('an identity can issue several keys, one per device', () => {
  const phone = alice.issue(0, { name: 'Phone' });
  const laptop = alice.issue(1, { name: 'Laptop' });
  assert.notEqual(phone.slot, laptop.slot);
  assert.equal(validateEvent(event(alice, { slot: 'p', n: 0 }), [phone, laptop]).valid, true);
  assert.equal(validateEvent(event(alice, { slot: 'l', n: 1 }), [phone, laptop]).valid, true);
});

test('revoking: retired keys keep their events quietly, compromised keys get a warning', () => {
  const k0 = alice.issue(0);
  const note = event(alice, { slot: 'old' });
  const retired = alice.issue(0, { at: 100, prev: k0, revoked: 'retired' });
  assert.deepEqual(validateEvent(note, [k0, retired]), { valid: true, signer: alice.signing(0).id, revoked: 'retired', warn: false });
  const compromised = alice.issue(0, { at: 200, prev: retired, revoked: 'compromised' });
  assert.deepEqual(validateEvent(note, [k0, retired, compromised]), {
    valid: true,
    signer: alice.signing(0).id,
    revoked: 'compromised',
    warn: true,
  });
});

test('revocations are permanent', () => {
  const k0 = alice.issue(0);
  const retired = alice.issue(0, { at: 100, prev: k0, revoked: 'retired' });
  const compromised = alice.issue(0, { at: 200, prev: retired, revoked: 'compromised' });
  const unrevoked = alice.issue(0, { at: 300, prev: retired });
  const softened = alice.issue(0, { at: 300, prev: compromised, revoked: 'retired' });
  assert.equal(canReplaceKeyEvent(retired, k0), true);
  assert.equal(canReplaceKeyEvent(compromised, retired), true);
  assert.equal(canReplaceKeyEvent(unrevoked, retired), false);
  assert.equal(canReplaceKeyEvent(softened, compromised), false);
  // A verifier holding any revoked version treats the key as revoked, whatever the head says.
  assert.equal(resolveKey(alice.identity, alice.signing(0).id, [k0, retired, unrevoked])?.revoked, 'retired');
  assert.equal(resolveKey(alice.identity, alice.signing(0).id, [k0, compromised, softened])?.revoked, 'compromised');
});

test('relays refuse new events from revoked or expired keys, by their own clock', () => {
  const k0 = alice.issue(0, { until: 1_000 + T0 });
  const state = resolveKey(alice.identity, alice.signing(0).id, [k0])!;
  assert.equal(state.until, T0 + 1_000);
  assert.deepEqual(acceptsNewEvents(state, T0 + 1_000), { ok: true });
  assert.equal((acceptsNewEvents(state, T0 + 1_001) as { code: string }).code, 'key-expired');
  // Renewing is a new version with a later until.
  const renewed = alice.issue(0, { at: 500, prev: k0, until: T0 + 10_000 });
  assert.deepEqual(acceptsNewEvents(resolveKey(alice.identity, alice.signing(0).id, [k0, renewed])!, T0 + 5_000), { ok: true });
  const revoked = alice.issue(0, { at: 600, prev: renewed, revoked: 'retired' });
  const r = acceptsNewEvents(resolveKey(alice.identity, alice.signing(0).id, [k0, renewed, revoked])!, T0);
  assert.equal((r as { code: string }).code, 'key-revoked');
});

test('the key digest in an event is the slot of its key event', () => {
  const ev = event(alice, { slot: 'x', n: 1 });
  assert.equal(ev.key, keyDigest(alice.signing(1).key));
  assert.equal(ev.key, alice.issue(1).slot);
});

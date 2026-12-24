import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTEXT, formatKey, keySlot, parseKey, rootOf } from '../src/algs.ts';
import { acceptsRecord, resolveKey } from '../src/keys.ts';
import { brokenRatchet, KEY_DEFINITION } from '../src/kinds.ts';
import type { AnkhRecord } from '../src/record.ts';
import { validateRecord } from '../src/validate.ts';
import { at, record, makeIdentity, testKinds, text } from './helpers.ts';

const alice = makeIdentity('alice');
const code = (v: ReturnType<typeof validateRecord>) => (v.valid ? 'valid' : v.code);
/** Validate with the test kinds. */
const validate = (e: unknown, keyRecords: unknown[] = []) => validateRecord(e, keyRecords, testKinds);

test('the identity is the root public key, as a did:key', () => {
  assert.match(alice.identity, /^did:key:uoC/);
  assert.equal(rootOf(alice.identity), alice.root.key);
  assert.equal(`did:key:${formatKey('slh128s', parseKey(rootOf(alice.identity), 'root').publicKey)}`, alice.identity);
});

test('a record checks out against the key record that issued its key', () => {
  const k0 = alice.issue(0, { name: 'Phone' });
  const post = record(alice, { body: text('a') });
  assert.deepEqual(validate(post, [k0]), { valid: true, signer: alice.signing(0).id, warn: false });

  const unresolved = validate(post);
  assert.equal(code(unresolved), 'key-missing');
  assert.equal((unresolved as { unresolved: boolean }).unresolved, true);

  // A key record for a different key, or by a different author, doesn't help.
  assert.equal(code(validate(post, [alice.issue(1)])), 'key-missing');
  const mallory = makeIdentity('mallory');
  const stolen = { ...record(mallory, { body: text('a') }), author: alice.identity };
  assert.equal(code(validate(stolen, [mallory.issue(0)])), 'invalid', 'the id covers the author');

  assert.equal(resolveKey(alice.identity, alice.signing(0).id, [k0])?.name, 'Phone');
});

test('a key record signed by another root is ignored', () => {
  const k0 = alice.issue(0);
  const mallory = makeIdentity('mallory');
  const forged = { ...k0, sig: mallory.root.sign(k0.id, CONTEXT.record) };
  assert.equal(resolveKey(alice.identity, alice.signing(0).id, [forged]), undefined);
  assert.equal(code(validate(record(alice, { body: text('a') }), [forged])), 'key-missing');
});

test('an identity can issue several keys, one per device', () => {
  const phone = alice.issue(0, { name: 'Phone' });
  const laptop = alice.issue(1, { name: 'Laptop' });
  assert.notEqual(phone.slot, laptop.slot);
  assert.equal(validate(record(alice, { body: text('p'), n: 0 }), [phone, laptop]).valid, true);
  assert.equal(validate(record(alice, { body: text('l'), n: 1 }), [phone, laptop]).valid, true);
});

test('revoking: retired keys keep their records quietly, compromised keys get a warning', () => {
  const k0 = alice.issue(0);
  const post = record(alice, { body: text('old') });
  const retired = alice.issue(0, { at: 100, prev: k0, revoked: 'retired' });
  assert.deepEqual(validate(post, [k0, retired]), { valid: true, signer: alice.signing(0).id, revoked: 'retired', warn: false });
  const compromised = alice.issue(0, { at: 200, prev: retired, revoked: 'compromised' });
  assert.deepEqual(validate(post, [k0, retired, compromised]), {
    valid: true,
    signer: alice.signing(0).id,
    revoked: 'compromised',
    warn: true,
  });
  // What the root endorsed is shown as usual.
  const endorsed = alice.issue(0, { at: 300, prev: compromised, revoked: 'compromised', endorsed: [post] });
  assert.deepEqual(validate(post, [k0, retired, compromised, endorsed]), {
    valid: true,
    signer: alice.signing(0).id,
    revoked: 'compromised',
    warn: false,
  });
});

test('revocations are permanent', () => {
  const k0 = alice.issue(0);
  const retired = alice.issue(0, { at: 100, prev: k0, revoked: 'retired' });
  const compromised = alice.issue(0, { at: 200, prev: retired, revoked: 'compromised' });
  const unrevoked = alice.issue(0, { at: 300, prev: retired });
  const softened = alice.issue(0, { at: 300, prev: compromised, revoked: 'retired' });
  // revoked is a ratchet: a later version keeps it, at its value or one after it (04 §4.4).
  const follows = (next: AnkhRecord, earlier: AnkhRecord) => brokenRatchet(KEY_DEFINITION, next.body, earlier.body) === undefined;
  assert.equal(follows(retired, k0), true);
  assert.equal(follows(compromised, retired), true);
  assert.equal(follows(unrevoked, retired), false);
  assert.equal(follows(softened, compromised), false);
  // A verifier holding any revoked version treats the key as revoked, whatever the head says.
  assert.equal(resolveKey(alice.identity, alice.signing(0).id, [k0, retired, unrevoked])?.revoked, 'retired');
  assert.equal(resolveKey(alice.identity, alice.signing(0).id, [k0, compromised, softened])?.revoked, 'compromised');
});

test('relays take what a key signed while in use, by its time, and from a compromised key only what the root endorsed', () => {
  const post = (ms: number) => record(alice, { at: ms, body: text(`at ${ms}`) });
  const made = (ms: number) => ({ id: post(ms).id, published: at(ms) });
  const code = (r: ReturnType<typeof acceptsRecord>) => (r.ok ? 'ok' : r.code);
  const state = (...versions: ReturnType<typeof alice.issue>[]) => resolveKey(alice.identity, alice.signing(0).id, versions)!;

  const k0 = alice.issue(0, { until: 1_000 });
  assert.equal(state(k0).until, at(1_000));
  assert.equal(code(acceptsRecord(state(k0), made(1_000))), 'ok');
  assert.equal(code(acceptsRecord(state(k0), made(1_001))), 'key-expired');
  // Renewing is a new version with a later until.
  const renewed = alice.issue(0, { at: 500, prev: k0, until: 10_000 });
  assert.equal(code(acceptsRecord(state(k0, renewed), made(5_000))), 'ok');

  // A retired key's records are taken if they were made before it was retired.
  const retired = alice.issue(0, { at: 600, prev: renewed, revoked: 'retired' });
  assert.equal(state(k0, renewed, retired).revokedAt, at(600));
  assert.equal(code(acceptsRecord(state(k0, renewed, retired), made(599))), 'ok');
  assert.equal(code(acceptsRecord(state(k0, renewed, retired), made(600))), 'key-revoked');

  // A compromised key's dates prove nothing: only what the root endorsed is taken.
  const compromised = alice.issue(0, { at: 700, prev: retired, revoked: 'compromised' });
  const kept = made(100);
  assert.equal(code(acceptsRecord(state(k0, renewed, retired, compromised), kept)), 'key-revoked');
  const endorsed = alice.issue(0, { at: 800, prev: compromised, revoked: 'compromised', endorsed: [post(100)] });
  const all = state(k0, renewed, retired, compromised, endorsed);
  assert.deepEqual(all.endorsed, [kept.id]);
  assert.equal(code(acceptsRecord(all, kept)), 'ok');
  assert.equal(code(acceptsRecord(all, made(50))), 'key-revoked');
  // Endorsements add up across versions, and stay when a later version leaves them out.
  const more = alice.issue(0, { at: 900, prev: endorsed, revoked: 'compromised', endorsed: [post(50)] });
  assert.deepEqual(state(k0, renewed, retired, compromised, endorsed, more).endorsed, [kept.id, made(50).id].sort());
});

test('a record\'s key is the slot of its key record', () => {
  const ev = record(alice, { body: text('x'), n: 1 });
  assert.equal(ev.key, keySlot(alice.identity, alice.signing(1).key));
  assert.equal(ev.key, alice.issue(1).slot);
});

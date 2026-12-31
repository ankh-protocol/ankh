import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTEXT, formatKey, keySlot, parseKey, rootOf } from '../src/algs.ts';
import { acceptsRecord, resolveKey } from '../src/keys.ts';
import { DELETION_KIND, ENCRYPTION_KEY_KIND, ERASURE_KIND, SIGNING_KEY_KIND, kindOf, type Definition } from '../src/kinds.ts';
import type { AnkhRecord } from '../src/record.ts';
import { validateRecord } from '../src/validate.ts';
import { at, kem, record, makeIdentity, storeWith, T0, testKinds, text } from './helpers.ts';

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
  const k0 = alice.issue(0);
  const post = record(alice, { body: text('a') });
  assert.deepEqual(validate(post, [k0]), { valid: true, signer: alice.signing(0).id });

  const unresolved = validate(post);
  assert.equal(code(unresolved), 'key-missing');
  assert.equal((unresolved as { unresolved: boolean }).unresolved, true);

  // A key record for a different key, or by a different author, doesn't help.
  assert.equal(code(validate(post, [alice.issue(1)])), 'key-missing');
  const mallory = makeIdentity('mallory');
  const stolen = { ...record(mallory, { body: text('a') }), author: alice.identity };
  assert.equal(code(validate(stolen, [mallory.issue(0)])), 'invalid', 'the id covers the author');

  assert.equal(resolveKey(alice.identity, alice.signing(0).id, [k0])?.key, alice.signing(0).key);
});

test('a key record signed by another root is ignored', () => {
  const k0 = alice.issue(0);
  const mallory = makeIdentity('mallory');
  const forged = { ...k0, sig: mallory.root.sign(k0.id, CONTEXT.record) };
  assert.equal(resolveKey(alice.identity, alice.signing(0).id, [forged]), undefined);
  assert.equal(code(validate(record(alice, { body: text('a') }), [forged])), 'key-missing');
});

test('an identity can issue several keys, one per device', () => {
  const phone = alice.issue(0);
  const laptop = alice.issue(1);
  assert.notEqual(phone.slot, laptop.slot);
  assert.equal(validate(record(alice, { body: text('p'), n: 0 }), [phone, laptop]).valid, true);
  assert.equal(validate(record(alice, { body: text('l'), n: 1 }), [phone, laptop]).valid, true);
});

test('records of retired and compromised keys stay valid, and say if the key was compromised', () => {
  const k0 = alice.issue(0);
  const post = record(alice, { body: text('old') });
  const retired = alice.issue(0, { at: 100, edits: k0, until: 100 });
  assert.deepEqual(validate(post, [retired]), { valid: true, signer: alice.signing(0).id });
  const compromised = alice.issue(0, { at: 200, edits: retired, revoked: 'compromised' });
  assert.deepEqual(validate(post, [compromised]), { valid: true, signer: alice.signing(0).id, revoked: 'compromised' });
});

test('a key\'s state is its current version\'s, and revocations are permanent (01 §6, §7)', () => {
  const k0 = alice.issue(0);
  const compromised = alice.issue(0, { at: 200, edits: k0, revoked: 'compromised' });
  const later = alice.issue(0, { at: 300, edits: compromised, until: 9_000 });
  const state = (...versions: AnkhRecord[]) => resolveKey(alice.identity, alice.signing(0).id, versions);
  // A version without the revocation is never current once there is one with it, whatever its date.
  const expected = { author: alice.identity, key: alice.signing(0).key, id: alice.signing(0).id, revoked: 'compromised' };
  assert.deepEqual(state(k0, compromised, later), expected);
  assert.deepEqual(state(later, compromised, k0), expected);
  // The current version alone says as much as all of them.
  assert.deepEqual(state(compromised), expected);
});

test('relays take what a key signed while in use, by its time, and nothing from a compromised key', () => {
  const made = (ms: number) => ({ published: at(ms) });
  const code = (r: ReturnType<typeof acceptsRecord>) => (r.ok ? 'ok' : r.code);
  const state = (...versions: ReturnType<typeof alice.issue>[]) => resolveKey(alice.identity, alice.signing(0).id, versions)!;

  const k0 = alice.issue(0, { until: 1_000 });
  assert.equal(state(k0).until, at(1_000));
  assert.equal(code(acceptsRecord(state(k0), made(1_000))), 'ok');
  assert.equal(code(acceptsRecord(state(k0), made(1_001))), 'key-expired');
  // Renewing is a new version with a later until.
  const renewed = alice.issue(0, { at: 500, edits: k0, until: 10_000 });
  assert.equal(code(acceptsRecord(state(k0, renewed), made(5_000))), 'ok');

  // Retiring it is a version with until now.
  const retired = alice.issue(0, { at: 600, edits: renewed, until: 600 });
  assert.equal(code(acceptsRecord(state(k0, renewed, retired), made(600))), 'ok');
  assert.equal(code(acceptsRecord(state(k0, renewed, retired), made(601))), 'key-expired');

  // A compromised key's dates prove nothing, so none is taken.
  const compromised = alice.issue(0, { at: 700, edits: retired, revoked: 'compromised' });
  assert.equal(code(acceptsRecord(state(k0, renewed, retired, compromised), made(100))), 'key-revoked');
});

test('a record\'s key is the slot of its key record', () => {
  const ev = record(alice, { body: text('x'), n: 1 });
  assert.equal(ev.key, keySlot(alice.identity, alice.signing(1).key));
  assert.equal(ev.key, alice.issue(1).slot);
});

test('a kind with key root is signed by the root alone, whoever\'s kind it is, and no other is (03 §3.11)', () => {
  const pledge: Definition = { name: 'pledge', key: 'root', deleters: [], body: { type: 'object', fields: { content: { type: 'string' } } } };
  const lookup = (kind: string) => (kind === kindOf(pledge) ? pledge : testKinds(kind));
  const why = (v: ReturnType<typeof validateRecord>) => (v.valid ? 'valid' : v.reason);
  const kem0 = kem('alice/0').key;
  const encryption = { kind: ENCRYPTION_KEY_KIND, slot: keySlot(alice.identity, kem0), body: { publicKey: kem0 } };
  // No key record is needed to check one: the root is in the author.
  for (const o of [encryption, { kind: kindOf(pledge), body: text('x') }]) {
    assert.deepEqual(validateRecord(record(alice, { ...o, signer: alice.root }), [], lookup), { valid: true, signer: 'root' });
    assert.match(why(validateRecord(record(alice, o), [alice.issue(0)], lookup)), /are signed by the author's root/);
    const forged = { ...record(alice, { ...o, signer: alice.root }), sig: record(alice, { ...o, signer: makeIdentity('mallory').root }).sig };
    assert.equal(why(validateRecord(forged, [], lookup)), 'bad root signature');
  }
  assert.match(why(validate(record(alice, { body: text('x'), signer: alice.root }), [alice.issue(0)])), /signed by a signing key, not the root/);
  // Nor can a key whose allow takes in the kind sign one.
  const allow = [{ kind: ENCRYPTION_KEY_KIND }];
  const limited = record(alice, { ...encryption, signer: { ...alice.signing(0), allow } });
  assert.match(why(validate(limited)), /are signed by the author's root/);
});

test('a stolen signing key can neither replace, revoke nor delete an encryption key (03 §3.11, 06 §1)', () => {
  const s = storeWith(T0 + 1_000, [alice]);
  const own = kem('alice/0').key;
  const mine = record(alice, { kind: ENCRYPTION_KEY_KIND, slot: keySlot(alice.identity, own), body: { publicKey: own }, signer: alice.root });
  assert.deepEqual(s.publish(mine), { ok: true });
  const code = (e: AnkhRecord) => {
    const r = s.publish(e);
    return r.ok ? 'ok' : r.code;
  };
  const theirs = kem('mallory/0').key;
  assert.equal(code(record(alice, { kind: ENCRYPTION_KEY_KIND, at: 10, slot: keySlot(alice.identity, theirs), body: { publicKey: theirs } })), 'invalid');
  assert.equal(code(record(alice, { kind: ENCRYPTION_KEY_KIND, at: 10, edits: mine, slot: mine.slot, body: { publicKey: own, revoked: 'compromised' } })), 'invalid');
  assert.equal(code(record(alice, { kind: DELETION_KIND, at: 10, body: { identities: [alice.identity] } })), 'invalid');
  // Nor does the root's own erasure take it along.
  const erasure = record(alice, { signer: alice.root, kind: ERASURE_KIND, at: 10, body: { identity: alice.identity } });
  assert.equal(code(erasure), 'ok');
  assert.deepEqual(s.query({ where: { author: alice.identity, kind: ENCRYPTION_KEY_KIND } }).map((e) => e.id), [mine.id]);
  // Its root signed it, so a client that knows no type of signing key can still check it (08 §7).
  const found = s.query({ where: { author: alice.identity }, accept: { signing: [] } });
  assert.deepEqual(new Set(found.map((e) => e.kind)), new Set([SIGNING_KEY_KIND, ENCRYPTION_KEY_KIND, ERASURE_KIND]));
});

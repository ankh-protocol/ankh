import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTEXT, formatKey, formatPrivateKey, isWellFormedKey, keySlot, parseKey, rootOf } from '../src/algs.ts';
import { formatAnkhKey, openAnkhKey, parseAnkhKey } from '../src/ankh-key.ts';
import { b64u } from '../src/codec.ts';
import { formatSecret, newSeed } from '../src/seed.ts';
import { acceptsRecord, resolveKey } from '../src/keys.ts';
import { DELETION_KIND, ENCRYPTION_KEY_KIND, ERASURE_KIND, SIGNING_KEY_KIND, kindOf, type Definition } from '../src/kinds.ts';
import type { AnkhRecord } from '../src/record.ts';
import { validateRecord } from '../src/validate.ts';
import { at, K, kem, record, makeIdentity, seed, signingSecret, storeWith, T0, testKinds, text } from './helpers.ts';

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

test('a signing key goes to an app as text, with encryption keys or without, and is read as it was written (01 §11)', () => {
  const allow = [{ kind: K.statement }];
  const signing = signingSecret('alice/key/0');
  const seeds = ['alice', 'alice-old'].map((n) => seed(`mlkem1024/${n}`, 64));
  const { id: name } = alice.signing(0);
  const relays = ['https://relay.example.com/', 'https://ankh.example.org/'];
  const text = formatAnkhKey({ name, signing, encryption: seeds, relays });
  assert.match(text, /^ankh-key:bafkrei[a-z2-7]{52}\?secret=uriZ[\w-]{1708}&secret=urS[\w-]{86}&secret=urS[\w-]{86}&relay=https:\/\/relay\.example\.com\/&relay=https:\/\/ankh\.example\.org\/$/);
  const read = parseAnkhKey(text);
  assert.deepEqual(read, { name, signing, encryption: seeds, relays });
  assert.deepEqual(parseAnkhKey(` ${text.replace(/.{64}/g, '$&\n')} `), read, 'wrapped as mail wraps lines');
  assert.deepEqual(parseAnkhKey(formatAnkhKey({ name, signing })), { name, signing, encryption: [], relays: [] });

  const opened = openAnkhKey(read, [alice.issue(1), alice.issue(0)]);
  assert.equal(opened.identity, alice.identity);
  assert.equal(opened.keyRecord.id, alice.issue(0).id);
  assert.deepEqual(opened.encryption.map((e) => [e.name, e.publicKey]), ['alice', 'alice-old'].map((n) => [keySlot(alice.identity, kem(n).key), kem(n).key]));
  // The current version says that it was revoked, whichever comes first.
  const revoked = alice.issue(0, { at: 1_000, edits: alice.issue(0), revoked: 'compromised' });
  assert.equal(openAnkhKey(read, [revoked, alice.issue(0)]).keyRecord.id, revoked.id);

  // A limited key has a name of its own, so the text says which of the two it is.
  assert.throws(() => openAnkhKey({ ...read, name: alice.limited(0, allow).id }, [alice.issue(0)]), /^Error: key-missing: /);
  assert.throws(() => openAnkhKey({ ...read, name: alice.signing(1).id }, [alice.issue(1)]), /^Error: invalid: .*secret/);
  assert.throws(() => openAnkhKey({ ...read, signing: new Uint8Array(1281).fill(0x59) }, [alice.issue(0)]), /^Error: invalid: /, 'bytes that are no key');
});

test('what isn\'t a signing key as text is refused, and no error repeats a secret (01 §11)', () => {
  const { id: name, key } = alice.signing(0);
  const secret = formatPrivateKey('falcon512', signingSecret('alice/key/0'));
  const other = formatPrivateKey('falcon512', signingSecret('alice/key/1'));
  const open = formatPrivateKey('mlkem1024', seed('mlkem1024/alice', 64));
  const later = `u${b64u.encode(new Uint8Array([0xb0, 0x26, ...new Array(64).fill(1)]))}`;
  const known = parseAnkhKey(`ankh-key:${name}?secret=${secret}&secret=${open}`);
  assert.deepEqual(parseAnkhKey(`ankh-key:${name}?relay=http://relay.example.com&secret=${open}&later=1&secret=${later}&secret=${open}&secret=${secret}#x`), known, 'in any order, with what a later version may add');
  for (const bad of [
    formatSecret(newSeed()),
    `ankh-key:${name}`,
    `ankh-key:${name}?secret=${open}`,
    `ankh-key:${name}?secret=${later}`,
    `ankh-key:${name}?secret=${secret}&secret=${other}`,
    `ankh-key:${name}?secret=${secret}&secret=${secret}`,
    `ankh-key:${name}?secret=${key}`, // the public key
    `ankh-key:${name}?secret=${secret.slice(0, -4)}`,
    `ankh-key:${name}?secret=${secret}&secret=${open.slice(0, -4)}`,
    `ankh-key:${name}?secret=${secret.replace(/^u/, '')}`,
    `ankh-key:${alice.identity}?secret=${secret}`,
    `ankh-key:?secret=${secret}`,
    `ankh:${name}?secret=${secret}`,
    secret,
  ]) assert.throws(() => parseAnkhKey(bad), (e: Error) => /^invalid: /.test(e.message) && ![secret, open].some((s) => e.message.includes(s.slice(10, 40))), bad.slice(0, 90));

  // Nor is a private key ever taken for a public one, or for one of a type that a later version may add (05 §5.1).
  for (const k of [secret, open]) {
    assert.equal(isWellFormedKey(k), false);
    assert.throws(() => parseKey(k), /^Error: invalid: a private key/);
  }
  assert.equal(code(validate({ ...alice.issue(0), body: { publicKey: secret } })), 'invalid');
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
  const expected = { key: alice.signing(0).key, id: alice.signing(0).id, revoked: 'compromised' };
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

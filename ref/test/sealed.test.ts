// Sealed fields (03 §5, 06 §2.1), in wraps (kinds/wrap.md) and in kinds like them, as a signer opens them (12 §3.4).

import assert from 'node:assert/strict';
import { createDecipheriv, hkdfSync } from 'node:crypto';
import { test } from 'node:test';
import { CIPHERTEXT_TYPE, formatKey, keySlot, mlkem1024 } from '../src/algs.ts';
import { b64u, concat, varint } from '../src/codec.ts';
import { checkDefinition, checkValue, kindOf, kinds, MIN_SEALED, ROOM_DEFINITION, ROOM_KIND, WRAP_DEFINITION, WRAP_KIND, type Definition } from '../src/kinds.ts';
import { decryptRecord, encryptRecord } from '../src/encrypted.ts';
import { checkRecord, createNobodyRecord, createRecord, type AnkhRecord } from '../src/record.ts';
import { createRoomSecret } from '../src/rooms.ts';
import { box, createWrap, seal, sealRecord, unbox, unseal } from '../src/sealed.ts';
import { validateRecord } from '../src/validate.ts';
import { at, kem, makeIdentity, membersSlot, seed } from './helpers.ts';

const ivy = makeIdentity('nobody/ivy');
const jon = makeIdentity('nobody/jon');
const IVY = kem('sealed/ivy');
const key = keySlot(ivy.identity, IVY.key);
const JON = kem('sealed/jon');
const secrets = (k: string) => (k === key ? IVY.secretKey : k === keySlot(jon.identity, JON.key) ? JON.secretKey : undefined);
const roomOf = (members: string[], name = 'Lunch') => createRecord({ author: jon.identity, signer: jon.signing(0), kind: ROOM_KIND, slot: membersSlot(members), updated: at(5), body: { secret: createRoomSecret(), members, relays: ['https://relay.example.com/'], name } });
const room = roomOf([jon.identity, ivy.identity]);

test('what is sealed opens with the key it was sealed to, for the same use and associated data, and unchanged', () => {
  const [m, aad] = [seed('m', 40), seed('aad', 8)];
  const c = seal(IVY.key, 'a', aad, m);
  assert.equal(c.length, 3 + 1568 + 40 + 16);
  assert.deepEqual(unseal(IVY.secretKey, 'a', aad, c), m);
  assert.notDeepEqual(seal(IVY.key, 'a', aad, m), c, 'fresh randomness');
  assert.equal(unseal(kem('sealed/jon').secretKey, 'a', aad, c), undefined);
  assert.equal(unseal(IVY.secretKey, 'b', aad, c), undefined);
  assert.equal(unseal(IVY.secretKey, 'a', m, c), undefined);
  for (const i of [3, 1570, 1571, 1626]) assert.equal(unseal(IVY.secretKey, 'a', aad, c.map((b, j) => (i === j ? b ^ 1 : b))), undefined, `byte ${i}`);
  for (const n of [0, 2, 3, 1570, 1571, 1586]) assert.equal(unseal(IVY.secretKey, 'a', aad, c.slice(0, n)), undefined, `${n} bytes`);
});

test('nothing is sealed to a key that fails the check of FIPS 203 §7.2', () => {
  assert.throws(() => seal(formatKey('mlkem1024', new Uint8Array(1568).fill(0xff)), 'a', seed('aad', 8), seed('m', 40)), /modulus/);
});

test('a box and what is sealed are HKDF-SHA256 and ChaCha20-Poly1305 as Node has them too', () => {
  const [k, m, aad] = [seed('k', 32), seed('m', 40), seed('aad', 8)];
  const open = (key: ArrayBuffer, c: Uint8Array) => {
    const d = createDecipheriv('chacha20-poly1305', new Uint8Array(key), new Uint8Array(12), { authTagLength: 16 });
    d.setAAD(aad, { plaintextLength: c.length - 16 });
    d.setAuthTag(c.slice(-16));
    return Uint8Array.from(Buffer.concat([d.update(c.slice(0, -16)), d.final()]));
  };
  // 06 §2: a context, a zero, and the cipher's type, which the ciphertext starts with.
  const type = [0x80, 0xc0, 0x02];
  const info = (context: string) => Uint8Array.from([...Buffer.from(context), 0, ...type]);
  const b = box(k, aad, m);
  assert.deepEqual([...b.slice(0, 3)], type);
  assert.equal(b.length, 3 + 24 + 40 + 16);
  assert.deepEqual(open(hkdfSync('sha256', k, b.slice(3, 27), info('ankh/v1/box'), 32), b.slice(27)), m);
  assert.notDeepEqual(box(k, aad, m), b, 'a fresh salt');
  const c = seal(IVY.key, 'a', aad, m);
  const ss = mlkem1024.decapsulate(c.slice(3, 1571), IVY.secretKey);
  assert.deepEqual(open(hkdfSync('sha256', ss, '', info('a'), 32), c.slice(1571)), m);
});

test('a ciphertext says what it was encrypted with, and one of a type this version lacks is unsupported, not broken (06 §2)', () => {
  const [k, m, aad] = [seed('k', 32), seed('m', 40), seed('aad', 8)];
  const later = (c: Uint8Array) => concat(varint(0x300000), c.slice(3));
  assert.throws(() => unbox(k, aad, later(box(k, aad, m))), /^Error: unsupported: /);
  assert.throws(() => unseal(IVY.secretKey, 'a', aad, later(seal(IVY.key, 'a', aad, m))), /^Error: unsupported: /);
  const check = (bytes: Uint8Array) => () => checkValue({ type: 'ciphertext' }, b64u.encode(bytes), 'x');
  assert.doesNotThrow(check(box(k, aad, m)));
  assert.doesNotThrow(check(later(box(k, aad, m))));
  assert.doesNotThrow(check(concat(varint(0x300000), new Uint8Array(1))));
  assert.doesNotThrow(check(concat(CIPHERTEXT_TYPE, new Uint8Array(41))));
  for (const bad of [new Uint8Array(), CIPHERTEXT_TYPE, concat(CIPHERTEXT_TYPE, new Uint8Array(40)), varint(0x300000), new Uint8Array(60).fill(0xff), concat(new Uint8Array([0x81, 0x00]), new Uint8Array(60)), concat(varint(0x1230), new Uint8Array(60))]) {
    assert.throws(check(bad), /must be a ciphertext, its type first/, b64u.encode(bad));
    assert.equal(unbox(k, aad, bad), undefined);
  }
  assert.throws(() => checkValue({ type: 'ciphertext' }, 'AQID==', 'x'), /base64url/);
});

test('a wrap is valid, and its reader opens the record in it, which is still signed', () => {
  const w = createWrap(room, ivy.identity, IVY.key, at(1));
  checkRecord(w);
  const { fields, kinds: allow } = decryptRecord(w, kinds(), ivy.identity, secrets);
  assert.deepEqual(fields, { ciphertext: room });
  assert.deepEqual(allow, [ROOM_KIND], 'the client needs the kind inside, not the wrap\'s');
  assert.equal(validateRecord(fields.ciphertext as AnkhRecord, [jon.issue(0)]).valid, true);
  assert.throws(() => decryptRecord(w, kinds(), jon.identity, secrets), /nothing in it is for the identity/);
  assert.throws(() => decryptRecord(w, kinds(), ivy.identity, () => undefined), /unsupported: .*doesn't have/);
  const { expires: _, ...lasting } = ROOM_DEFINITION;
  const brief: Definition = { ...lasting, name: 'brief' };
  const expiring = createRecord({ author: jon.identity, signer: jon.signing(0), kind: kindOf(brief), slot: room.slot, updated: at(5), expires: at(90), body: room.body, lookup: kinds(brief) } as Parameters<typeof createRecord>[0]);
  assert.equal(createWrap(expiring, ivy.identity, IVY.key, at(1)).expires, at(90));
});

test('nothing is looked for by the wrap\'s kind id: any kind with a sealed field opens, whatever its fields are called', () => {
  const PARCEL: Definition = {
    name: 'parcel',
    body: {
      type: 'object',
      fields: { for: { type: 'identity' }, lock: { type: 'cid' }, note: { type: 'string' }, contents: { type: 'sealed', to: 'body.for', key: 'body.lock' } },
      required: ['for', 'lock'],
    },
  };
  const lookup = kinds(PARCEL);
  const contents = sealRecord(room, IVY.key, { kind: kindOf(PARCEL), field: 'contents', to: ivy.identity });
  const parcel = createRecord({ author: jon.identity, signer: jon.signing(0), kind: kindOf(PARCEL), published: at(1), body: { for: ivy.identity, lock: key, note: 'Open me', contents }, lookup } as Parameters<typeof createRecord>[0]);
  checkRecord(parcel, lookup);
  const opened = decryptRecord(parcel, lookup, ivy.identity, secrets);
  assert.deepEqual(opened.fields, { contents: room }, 'and nothing of its public fields');
  // Without the definition, a signer can't know what to open.
  assert.throws(() => decryptRecord(parcel, kinds(), ivy.identity, secrets), /invalid: definitions lacks/);
  // Moved to a wrap, it doesn't open.
  const moved = createNobodyRecord({ kind: WRAP_KIND, published: at(1), body: { to: ivy.identity, kind: ROOM_KIND, key, ciphertext: contents } });
  assert.throws(() => decryptRecord(moved, lookup, ivy.identity, secrets), /doesn't open/);
});

test('whom it\'s to may be in the slot: one record for each reader', () => {
  const LETTER: Definition = { name: 'letter', slot: { type: 'identity' }, body: { type: 'object', fields: { key: { type: 'cid' }, text: { type: 'sealed', to: 'slot', key: 'body.key' } }, required: ['key', 'text'] } };
  const lookup = kinds(LETTER);
  const kind = kindOf(LETTER);
  const e = { author: jon.identity, kind, slot: ivy.identity, body: { key, text: sealRecord(room, IVY.key, { kind, field: 'text', to: ivy.identity }) } };
  assert.deepEqual(decryptRecord(e, lookup, ivy.identity, secrets).fields, { text: room });
  assert.throws(() => decryptRecord({ ...e, slot: jon.identity }, lookup, ivy.identity, secrets), /nothing in it is for the identity/);
});

test('one record may have both: each opens for whom it\'s for, and no one is given the other', () => {
  const BOTH: Definition = {
    name: 'both',
    body: {
      type: 'object',
      fields: { to: { type: 'identity' }, key: { type: 'cid' }, own: { type: 'cid' }, mine: { type: 'encrypted', key: 'body.own', of: { type: 'string' } }, theirs: { type: 'sealed', to: 'body.to', key: 'body.key' } },
      required: ['to', 'key', 'own'],
    },
  };
  const lookup = kinds(BOTH);
  const kind = kindOf(BOTH);
  const theirs = sealRecord(room, IVY.key, { kind, field: 'theirs', to: ivy.identity });
  const e = { author: jon.identity, ...encryptRecord({ kind, body: { to: ivy.identity, key, theirs } as Record<string, unknown> }, { mine: 'sent her lunch' }, BOTH, jon.identity, JON.key) };
  const forJon = decryptRecord(e, lookup, jon.identity, secrets);
  assert.deepEqual(forJon, { fields: { mine: 'sent her lunch' }, kinds: [kind] });
  const forIvy = decryptRecord(e, lookup, ivy.identity, secrets);
  assert.deepEqual(forIvy, { fields: { theirs: room }, kinds: [ROOM_KIND] });
});

test('what\'s inside must be a record of a kind for sealing, known to the signer, whose readers include whom it\'s to', () => {
  const w = createWrap(room, ivy.identity, IVY.key, at(1));
  const holding = (inner: unknown, kind = ROOM_KIND) => ({ ...w, body: { ...w.body, kind, ciphertext: sealRecord(inner as AnkhRecord, IVY.key, { kind: WRAP_KIND, field: 'ciphertext', to: ivy.identity }) } });
  const open = (e: AnkhRecord, ...more: Definition[]) => decryptRecord(e, kinds(...more), ivy.identity, secrets);
  assert.doesNotThrow(() => open(holding(room)));
  assert.throws(() => open(holding(room, WRAP_KIND)), /another kind than the one named/);
  assert.throws(() => open(holding({ ...room, body: { ...room.body, name: 'Dinner' } })), /wrong id/);
  assert.throws(() => open(holding({ hello: 1 })), /invalid/);
  const toJon = roomOf([jon.identity]);
  assert.throws(() => open(holding(toJon)), /readers don't include/);
  assert.throws(() => open(holding(w, WRAP_KIND)), /isn't for sealing/, 'a wrap in a wrap');
  const INVOICE: Definition = { ...ROOM_DEFINITION, name: 'invoice' };
  const invoice = createRecord({ author: jon.identity, signer: jon.signing(0), kind: kindOf(INVOICE), slot: room.slot, updated: at(5), body: room.body, lookup: kinds(INVOICE) } as Parameters<typeof createRecord>[0]);
  assert.throws(() => open(holding(invoice, invoice.kind)), (e: Error) => /unsupported: .*no definition/.test(e.message) && !e.message.includes(invoice.kind), 'the client isn\'t told which kind');
  assert.deepEqual(open(holding(invoice, invoice.kind), INVOICE).kinds, [invoice.kind]);
});

test('sealed is only a field\'s type, and names the slot or required fields of the body (03 §5)', () => {
  const base = { to: { type: 'identity' }, key: { type: 'cid' }, kind: { type: 'cid' }, text: { type: 'string' } };
  const def = (t: unknown, required = ['to', 'key', 'kind']) => () => checkDefinition({ name: 'x', body: { type: 'object', fields: { ...base, x: t }, required } });
  const sealed = { type: 'sealed', to: 'body.to', key: 'body.key' };
  assert.doesNotThrow(def(sealed));
  assert.doesNotThrow(def({ ...sealed, kind: 'body.kind' }));
  assert.doesNotThrow(() => checkDefinition(WRAP_DEFINITION));
  assert.throws(def({ type: 'sealed', key: 'body.key' }), /needs to/);
  assert.throws(def({ type: 'sealed', to: 'body.to' }), /needs key/);
  assert.throws(def({ ...sealed, of: { type: 'string' } }), /takes no of/);
  assert.throws(def({ ...sealed, to: 'to' }), /x\.to: slot, or body\. and a required field, of type identity/);
  assert.throws(def({ ...sealed, to: 'author' }), /x\.to/);
  assert.throws(def({ ...sealed, to: 'body.text' }), /x\.to/);
  assert.throws(def({ ...sealed, key: 'body.none' }), /x\.key/);
  assert.throws(def({ ...sealed, kind: 'body.kind' }, ['to', 'key']), /x\.kind/);
  assert.doesNotThrow(() => checkDefinition({ name: 'x', slot: { type: 'identity' }, body: { type: 'object', fields: { key: { type: 'cid' }, x: { ...sealed, to: 'slot' } }, required: ['key'] } }));
  assert.throws(def({ type: 'array', of: sealed }), /only a field's type is sealed/);
  assert.throws(def({ type: 'object', fields: { y: sealed } }), /only a field's type is sealed/);
  assert.throws(def({ type: 'encrypted', key: 'body.key', of: sealed }), /only a field's type is sealed/);
  assert.throws(def({ ...sealed, index: ['exact'] }), /exact indexes/);
  // Relays check only its type and length.
  const value = (n: number) => () => checkValue(WRAP_DEFINITION.body.fields.ciphertext!, b64u.encode(concat(CIPHERTEXT_TYPE, new Uint8Array(n - 3))), 'x');
  assert.doesNotThrow(value(MIN_SEALED));
  assert.throws(value(MIN_SEALED - 1), /must be sealed, at least 1588 bytes/);
});

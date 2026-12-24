// Encrypted fields (04 §3.3) and the private boxes they hold (06 §5), as a signer makes and opens them (07 §2.3, §2.6).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { b64u } from '../src/codec.ts';
import { checkDefinition, kindOf, kinds, type Definition } from '../src/kinds.ts';
import { decryptRecord, ENCRYPTED, encryptRecord, openPrivate, sealPrivate } from '../src/private.ts';
import { checkRecord, createRecord, type Body } from '../src/record.ts';
import { at, DEFINITIONS, makeIdentity, seed } from './helpers.ts';

const WALLET: Definition = DEFINITIONS.wallet as Definition;
const NOTES: Definition = { ...WALLET, name: 'notes' };
/** Two encrypted fields and a public one, at any slot. */
const PAIR: Definition = {
  name: 'pair',
  storage: 'addressable',
  slot: { type: 'string' },
  fields: { title: { type: 'string' }, a: { type: 'encrypted', of: { type: 'string', max: 10 } }, b: { type: 'encrypted', of: { type: 'string', max: 10 } } },
};
const dk = seed('private/derivation', 32);
const alice = makeIdentity('alice');
const id = alice.identity;
const template = (d: Definition, body: Record<string, unknown>): { kind: string; published: string; updated: string; slot: string; body: Record<string, unknown> } => ({ kind: kindOf(d), published: at(1), updated: at(1), slot: '', body });
/** What decryptRecord opens, for a kind whose definition is `d`. */
const decrypt = <T extends { author?: string; kind: string; body: Record<string, unknown> }>(r: T, d: Definition, who: string, derivationKey: Uint8Array): T => decryptRecord(r, kinds(d), who, { derivationKey }).record;
const plain = { [ENCRYPTED]: { seed: 'abandon ability able', restoreHeight: 3_000_000 } };

test('a record is encrypted, signed, and decrypted to what it was; between, it is valid, and before and after, it is not', () => {
  const t = template(WALLET, { wallet: plain });
  const encrypted = encryptRecord(t, WALLET, id, dk);
  assert.equal(typeof encrypted.body.wallet, 'string');
  assert.deepEqual(t.body.wallet, plain, 'the template is left as it was');
  const lookup = kinds(WALLET);
  const record = createRecord({ author: id, signer: alice.signing(0), ...encrypted, body: encrypted.body as Body, lookup } as Parameters<typeof createRecord>[0]);
  checkRecord(record, lookup);
  const opened = decrypt(record, WALLET, id, dk);
  assert.deepEqual(opened.body, t.body);
  assert.throws(() => checkRecord(opened as typeof record, lookup), /invalid/);
});

test('a box opens only as the field, kind and author it was made for', () => {
  const place = { author: id, kind: kindOf(WALLET), field: 'wallet' };
  const box = sealPrivate(dk, place, { seed: 'x' });
  assert.deepEqual(openPrivate(dk, place, box), { seed: 'x' });
  for (const other of [{ kind: kindOf(NOTES) }, { field: 'note' }, { author: makeIdentity('bob').identity }]) {
    assert.throws(() => openPrivate(dk, { ...place, ...other }, box), /doesn't open/);
  }
  assert.throws(() => openPrivate(seed('another', 32), place, box), /doesn't open/);
  const bytes = b64u.decode(box, 'box');
  bytes[40]! ^= 1;
  assert.throws(() => openPrivate(dk, place, b64u.encode(bytes)), /doesn't open/);
  // A thief who may decrypt notes puts the wallet's box in a note.
  assert.throws(() => decrypt({ author: id, kind: kindOf(NOTES), body: { wallet: box } }, NOTES, id, dk), /doesn't open/);
});

test('values are checked against the field\'s type, both ways', () => {
  const enc = (value: unknown) => encryptRecord(template(WALLET, { wallet: { [ENCRYPTED]: value } }), WALLET, id, dk);
  assert.throws(() => enc({ sead: 'x' }), /missing seed/);
  assert.throws(() => enc({ seed: 'x', restoreHeight: 1.5 }), /integer/);
  assert.throws(() => enc({ seed: 'x', extra: null }), /null/);
  assert.throws(() => enc({ seed: 'x', deep: [[[[[[1]]]]]] }), /levels of nesting/);
  assert.doesNotThrow(() => enc({ seed: 'x', extra: 1 }), 'an open object takes members of() doesn\'t name');
  const wrong = sealPrivate(dk, { author: id, kind: kindOf(WALLET), field: 'wallet' }, { sead: 'x' });
  assert.throws(() => decrypt({ author: id, kind: kindOf(WALLET), body: { wallet: wrong } }, WALLET, id, dk), /missing seed/);
});

test('fields already encrypted, and public ones, are left as they are, and only encrypted ones take $encrypted', () => {
  const first = encryptRecord(template(PAIR, { title: 'One', a: { [ENCRYPTED]: 'x' }, b: { [ENCRYPTED]: 'y' } }), PAIR, id, dk);
  const next: ReturnType<typeof template> = encryptRecord<ReturnType<typeof template>>({ ...first, body: { ...first.body, title: 'Two', b: { [ENCRYPTED]: 'z' } } }, PAIR, id, dk);
  assert.equal(next.body.a, first.body.a);
  assert.deepEqual(decrypt({ ...next, author: id }, PAIR, id, dk).body, { title: 'Two', a: { [ENCRYPTED]: 'x' }, b: { [ENCRYPTED]: 'z' } });
  assert.throws(() => decrypt({ ...next, author: id, body: { a: first.body.b } }, PAIR, id, dk), /doesn't open/, 'one field\'s box in another');
  assert.throws(() => encryptRecord({ ...first, body: { a: first.body.b } }, PAIR, id, dk), /doesn't open/, 'a box from another field isn\'t signed');
  assert.throws(() => encryptRecord(template(PAIR, { a: b64u.encode(new Uint8Array(64)) }), PAIR, id, dk), /doesn't open/, 'nor what is no box');
  assert.throws(() => encryptRecord(template(PAIR, { a: 'plain' }), PAIR, id, dk), /invalid/, 'nor a value not marked to be encrypted');
  const wrong = sealPrivate(dk, { author: id, kind: kindOf(PAIR), field: 'a' }, 'longer than ten');
  assert.throws(() => encryptRecord(template(PAIR, { a: wrong }), PAIR, id, dk), /at most 10/, 'nor a box of a value the kind doesn\'t allow');
  assert.throws(() => encryptRecord(template(PAIR, { title: { [ENCRYPTED]: 'x' } }), PAIR, id, dk), /isn't encrypted/);
  assert.throws(() => encryptRecord({ ...template(PAIR, {}), author: 'did:key:x' }, PAIR, id, dk), /author/);
  assert.throws(() => decrypt({ ...next, author: makeIdentity('bob').identity }, PAIR, id, dk), /nothing in it is for the identity/);
});

test('encrypted is only a field\'s type, and what\'s in it takes nothing relays act on (04 §3.3)', () => {
  const def = (t: unknown, more: Record<string, unknown> = {}) => () => checkDefinition({ name: 'x', storage: 'regular', fields: { x: t }, ...more });
  const encrypted = (of: unknown) => ({ type: 'encrypted', of });
  const string = { type: 'string' };
  assert.doesNotThrow(def(encrypted(string)));
  assert.doesNotThrow(def(encrypted({ type: 'ref', to: 'y' }), { types: { y: string } }));
  assert.throws(def({ type: 'encrypted' }), /needs of/);
  assert.throws(def({ type: 'array', of: encrypted(string) }), /only a field's type is encrypted/);
  assert.throws(def({ type: 'object', fields: { y: encrypted(string) } }), /only a field's type is encrypted/);
  assert.throws(def(encrypted(encrypted(string))), /only a field's type is encrypted/);
  assert.throws(def(string, { types: { y: encrypted(string) } }), /only a field's type is encrypted/);
  assert.throws(def({ ...encrypted(string), index: ['exact'] }), /exact indexes/);
  assert.throws(def(encrypted({ ...string, index: ['exact'] })), /takes index/);
  assert.throws(def(encrypted({ type: 'object', fields: { y: { ...string, index: ['exact'] } } })), /takes index/);
  assert.throws(def(encrypted({ type: 'id', target: { space: 'same' } })), /takes target/);
  assert.throws(def(encrypted({ type: 'identity', deletes: true })), /takes deletes/);
  assert.throws(def(encrypted({ type: 'string', values: ['a'], ratchet: true })), /takes ratchet/);
  assert.throws(def(encrypted(string), { author: 'null', space: 'forbidden', deleters: [] }), /author null/);
});

test('encryption vectors open, or don\'t, as they say', () => {
  const v = JSON.parse(readFileSync(new URL('../vectors/encryption.json', import.meta.url), 'utf8'));
  const bytes = (hex: string) => Uint8Array.from(Buffer.from(hex, 'hex'));
  const secrets = { derivationKey: bytes(v.derivationKeyHex), decapsulationKey: (k: string) => (k in v.decapsulationKeysHex ? bytes(v.decapsulationKeysHex[k]) : undefined) };
  const lookup = kinds(...v.definitions);
  assert.ok(v.cases.length > 0);
  for (const c of v.cases) {
    const open = () => decryptRecord(c.encrypted, lookup, c.identity, secrets);
    if (c.valid) assert.deepEqual(open(), { record: c.decrypted, kinds: c.kinds }, c.name);
    else assert.throws(open, /invalid:/, c.name);
  }
});

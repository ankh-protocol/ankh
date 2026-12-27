// Encrypted fields (03 §5, 06 §2.2), as clients make them and signers open them (13 §3.4).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { keySlot } from '../src/algs.ts';
import { b64u } from '../src/codec.ts';
import { decryptRecord, decryptValue, ENCRYPTED, encryptRecord, encryptValue } from '../src/encrypted.ts';
import { checkDefinition, kindOf, kinds, type Definition } from '../src/kinds.ts';
import { checkRecord, createRecord, type Body } from '../src/record.ts';
import { at, DEFINITIONS, kem, makeIdentity } from './helpers.ts';

const NOTES: Definition = DEFINITIONS.notes as Definition;
const DRAFTS: Definition = { ...NOTES, name: 'example-drafts' };
/** Two encrypted fields and a public one, at any slot. */
const PAIR: Definition = {
  name: 'pair',
  storage: 'addressable',
  slot: { type: 'string' },
  body: {
    type: 'object',
    fields: {
      title: { type: 'string' },
      key: { type: 'cid' },
      a: { type: 'encrypted', key: 'body.key', of: { type: 'string', max: 10 } },
      b: { type: 'encrypted', key: 'body.key', of: { type: 'string', max: 10 } },
    },
    required: ['key'],
  },
};
const alice = makeIdentity('alice');
const id = alice.identity;
const bob = makeIdentity('bob').identity;
const OLD = kem('encrypted/old');
const NOW = kem('encrypted/now');
/** Every key Alice has had: old ones are kept (06 §1). */
const secrets = (k: string) => [OLD, NOW].find((x) => keySlot(id, x.key) === k)?.secretKey;
type Template = { kind: string; published: string; updated: string; slot: string; body: Record<string, unknown> };
const template = (d: Definition, body: Record<string, unknown>): Template => ({ kind: kindOf(d), published: at(1), updated: at(1), slot: '', body });
const encrypt = (t: Template, d: Definition, k = NOW) => ({ author: id, ...encryptRecord(t, d, id, k.key) });
const decrypt = <T extends { author?: string; kind: string; body: Record<string, unknown> }>(r: T, d: Definition, who = id): T => decryptRecord(r, kinds(d), who, secrets).record;
const plain = { [ENCRYPTED]: { text: 'Buy milk', color: 'yellow' } };

test('a record is encrypted, signed, and decrypted to what it was; between, it is valid, and before and after, it is not', () => {
  const t = template(NOTES, { notes: plain });
  const encrypted = encrypt(t, NOTES);
  assert.equal(typeof encrypted.body.notes, 'string');
  assert.equal(encrypted.body.key, keySlot(id, NOW.key), 'it names its key');
  assert.deepEqual(t.body, { notes: plain }, 'the template is left as it was');
  const lookup = kinds(NOTES);
  const record = createRecord({ signer: alice.signing(0), ...encrypted, body: encrypted.body as Body, lookup } as Parameters<typeof createRecord>[0]);
  checkRecord(record, lookup);
  const opened = decryptRecord(record, lookup, id, secrets);
  assert.deepEqual(opened.record.body.notes, plain);
  assert.deepEqual(opened.kinds, [kindOf(NOTES)]);
  assert.throws(() => checkRecord(opened.record, lookup), /invalid/);
  assert.throws(() => decryptRecord(record, lookup, id, () => undefined), /unsupported: .*doesn't have/);
});

test('it opens only as the field, kind and author it was made for, by the key it names', () => {
  const place = { author: id, kind: kindOf(NOTES), field: 'notes' };
  const key = keySlot(id, NOW.key);
  const value = encryptValue({ text: 'x' }, NOW.key, place);
  assert.deepEqual(decryptValue(NOW.secretKey, { ...place, key }, value), { text: 'x' });
  for (const other of [{ kind: kindOf(DRAFTS) }, { field: 'note' }, { author: bob }, { key: keySlot(id, OLD.key) }]) {
    assert.throws(() => decryptValue(NOW.secretKey, { ...place, key, ...other }, value), /doesn't open/);
  }
  assert.throws(() => decryptValue(OLD.secretKey, { ...place, key }, value), /doesn't open/);
  const bytes = b64u.decode(value, 'value');
  bytes[1200]! ^= 1;
  assert.throws(() => decryptValue(NOW.secretKey, { ...place, key }, b64u.encode(bytes)), /doesn't open/);
  // A thief who may decrypt drafts puts the notes' ciphertext in one.
  assert.throws(() => decrypt({ author: id, kind: kindOf(DRAFTS), body: { key, notes: value } }, DRAFTS), /doesn't open/);
});

test('values are checked against the field\'s type, both ways', () => {
  const enc = (value: unknown) => encrypt(template(NOTES, { notes: { [ENCRYPTED]: value } }), NOTES);
  assert.throws(() => enc({ txet: 'x' }), /missing text/);
  assert.throws(() => enc({ text: 'x', color: 1 }), /must be a string/);
  assert.throws(() => enc({ text: 'x', extra: null }), /null/);
  assert.throws(() => enc({ text: 'x', deep: [[[[[[1]]]]]] }), /levels of nesting/);
  assert.doesNotThrow(() => enc({ text: 'x', extra: 1 }), 'an open object takes members of() doesn\'t name');
  const wrong = encryptValue({ txet: 'x' }, NOW.key, { author: id, kind: kindOf(NOTES), field: 'notes' });
  assert.throws(() => decrypt({ author: id, kind: kindOf(NOTES), body: { key: keySlot(id, NOW.key), notes: wrong } }, NOTES), /missing text/);
});

test('fields already encrypted, and public ones, are left as they are, and only encrypted ones take $encrypted', () => {
  const first = encrypt(template(PAIR, { title: 'One', a: { [ENCRYPTED]: 'x' }, b: { [ENCRYPTED]: 'y' } }), PAIR);
  const next = encrypt({ ...first, body: { ...first.body, title: 'Two', b: { [ENCRYPTED]: 'z' } } }, PAIR);
  assert.equal(next.body.a, first.body.a);
  const key = keySlot(id, NOW.key);
  assert.deepEqual(decrypt(next, PAIR).body, { title: 'Two', key, a: { [ENCRYPTED]: 'x' }, b: { [ENCRYPTED]: 'z' } });
  assert.throws(() => decrypt({ ...next, body: { key, a: first.body.b } }, PAIR), /doesn't open/, 'one field\'s in another');
  assert.throws(() => encrypt(template(PAIR, { title: { [ENCRYPTED]: 'x' } }), PAIR), /isn't encrypted/);
  assert.throws(() => encrypt(template(PAIR, { a: { [ENCRYPTED]: 'x', more: 1 } }), PAIR), /alone in its object/);
  assert.throws(() => decrypt({ ...next, author: bob }, PAIR), /nothing in it is for the identity/);
});

test('after a key is changed, the old one still opens what names it, and a record moves to the new one whole', () => {
  const before = encrypt(template(PAIR, { a: { [ENCRYPTED]: 'x' }, b: { [ENCRYPTED]: 'y' } }), PAIR, OLD);
  const opened = decrypt(before, PAIR);
  assert.deepEqual(opened.body.a, { [ENCRYPTED]: 'x' });
  // Editing something public leaves it under the old key.
  assert.equal(encrypt({ ...before, body: { ...before.body, title: 'New' } }, PAIR).body.key, keySlot(id, OLD.key));
  // One field can't move and leave the other, whose key would no longer be named.
  assert.throws(() => encrypt({ ...before, body: { ...before.body, a: { [ENCRYPTED]: 'z' } } }, PAIR), /body\.b: sealed to another key/);
  const moved = encrypt(opened, PAIR);
  assert.equal(moved.body.key, keySlot(id, NOW.key));
  assert.deepEqual(decrypt(moved, PAIR).body.b, { [ENCRYPTED]: 'y' });
});

test('encrypted is only a field\'s type, names its key, and what\'s in it takes nothing relays act on (03 §5.19)', () => {
  const def = (t: unknown, { required = ['key'], ...more }: Record<string, unknown> = {}) => () => checkDefinition({ name: 'x', storage: 'regular', body: { type: 'object', fields: { key: { type: 'cid' }, x: t }, required }, ...more });
  const encrypted = (of: unknown) => ({ type: 'encrypted', key: 'body.key', of });
  const string = { type: 'string' };
  assert.doesNotThrow(def(encrypted(string)));
  assert.doesNotThrow(def(encrypted({ type: 'ref', to: 'y' }), { types: { y: string } }));
  assert.throws(def({ type: 'encrypted', key: 'body.key' }), /needs of/);
  assert.throws(def({ type: 'encrypted', of: string }), /needs key/);
  assert.throws(def({ ...encrypted(string), key: 'key' }), /x\.key: slot, or body\. and a required field, of type cid/);
  assert.throws(def(encrypted(string), { required: [] }), /x\.key/);
  assert.throws(def({ ...encrypted(string), key: 'slot' }), /x\.key/, 'a regular kind has no slot');
  assert.doesNotThrow(def({ ...encrypted(string), key: 'slot' }, { storage: 'addressable', slot: { type: 'cid' } }));
  assert.throws(def({ ...encrypted(string), key: 'slot' }, { storage: 'addressable', slot: { type: 'string' } }), /x\.key/);
  assert.throws(def({ ...encrypted(string), to: 'body.key' }), /takes no to/);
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

test('a key may be named in the slot: one record for each key, encrypted to it', () => {
  const d: Definition = { name: 'x', storage: 'addressable', slot: { type: 'cid' }, body: { type: 'object', fields: { a: { type: 'encrypted', key: 'slot', of: { type: 'string' } }, b: { type: 'encrypted', key: 'slot', of: { type: 'string' } } } } };
  const e = encrypt(template(d, { a: { [ENCRYPTED]: 'x' }, b: { [ENCRYPTED]: 'y' } }), d);
  assert.equal(e.slot, keySlot(id, NOW.key));
  assert.deepEqual(decrypt(e, d).body, { a: { [ENCRYPTED]: 'x' }, b: { [ENCRYPTED]: 'y' } });
  assert.throws(() => encrypt({ ...e, body: { ...e.body, a: { [ENCRYPTED]: 'z' } } }, d, OLD), /body\.b: sealed to another key than slot now names/);
});

test('encryption vectors open, or don\'t, as they say', () => {
  const v = JSON.parse(readFileSync(new URL('../vectors/encryption.json', import.meta.url), 'utf8'));
  const has = (k: string) => (k in v.decapsulationKeysHex ? Uint8Array.from(Buffer.from(v.decapsulationKeysHex[k], 'hex')) : undefined);
  // Only the definitions given, as a request to a signer has them (13 §2.3), none built in.
  const lookupIn = (definitions: Definition[]) => { const map = new Map(definitions.map((d) => [kindOf(d), d])); return (kind: string) => map.get(kind); };
  assert.ok(v.cases.length > 0);
  for (const c of v.cases) {
    const open = () => decryptRecord(c.encrypted, lookupIn(c.definitions ?? v.definitions), c.identity, has);
    if (c.valid) assert.deepEqual(open(), { record: c.decrypted, kinds: c.kinds }, c.name);
    else assert.throws(open, c.unsupported ? /unsupported:/ : /invalid:/, c.name);
  }
});

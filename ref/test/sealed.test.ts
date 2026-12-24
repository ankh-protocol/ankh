// Sealed fields (02 §5, 11 §2.1), in wraps (kinds/wrap.md) and in kinds like them, as a signer opens them (12 §2.8).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keySlot } from '../src/algs.ts';
import { b64u } from '../src/codec.ts';
import { checkDefinition, checkValue, kindOf, kinds, MIN_SEALED, ROOM_DEFINITION, ROOM_KIND, WRAP_DEFINITION, WRAP_KIND, type Definition } from '../src/kinds.ts';
import { decryptRecord, ENCRYPTED, encryptRecord } from '../src/encrypted.ts';
import { checkRecord, createNobodyRecord, createRecord, type AnkhRecord } from '../src/record.ts';
import { createRoomSecret } from '../src/rooms.ts';
import { createWrap, seal, sealRecord, unseal } from '../src/sealed.ts';
import { validateRecord } from '../src/validate.ts';
import { at, kem, makeIdentity, seed } from './helpers.ts';

const ivy = makeIdentity('nobody/ivy');
const jon = makeIdentity('nobody/jon');
const IVY = kem('sealed/ivy');
const key = keySlot(ivy.identity, IVY.key);
const JON = kem('sealed/jon');
const secrets = (k: string) => (k === key ? IVY.secretKey : k === keySlot(jon.identity, JON.key) ? JON.secretKey : undefined);
const roomOf = (members: string[], name = 'Lunch') => createRecord({ author: jon.identity, signer: jon.signing(0), kind: ROOM_KIND, slot: 'q7f2', updated: at(5), body: { secret: createRoomSecret(), members, relays: ['https://relay.example.com'], name } });
const room = roomOf([jon.identity, ivy.identity]);
const inside = (e: { body: Record<string, unknown> }, field = 'ciphertext') => (e.body[field] as Record<string, unknown>)[ENCRYPTED];

test('what is sealed opens with the key it was sealed to, for the same use and associated data, and unchanged', () => {
  const [m, aad] = [seed('m', 40), seed('aad', 8)];
  const c = seal(IVY.key, 'a', aad, m);
  assert.equal(c.length, 1120 + 24 + 40 + 16);
  assert.deepEqual(unseal(IVY.secretKey, 'a', aad, c), m);
  assert.notDeepEqual(seal(IVY.key, 'a', aad, m), c, 'fresh randomness');
  assert.equal(unseal(kem('sealed/jon').secretKey, 'a', aad, c), undefined);
  assert.equal(unseal(IVY.secretKey, 'b', aad, c), undefined);
  assert.equal(unseal(IVY.secretKey, 'a', m, c), undefined);
  for (const i of [0, 1119, 1120, 1199]) assert.equal(unseal(IVY.secretKey, 'a', aad, c.map((b, j) => (i === j ? b ^ 1 : b))), undefined, `byte ${i}`);
  for (const n of [0, 1119, 1120, 1159]) assert.equal(unseal(IVY.secretKey, 'a', aad, c.slice(0, n)), undefined, `${n} bytes`);
});

test('a wrap is valid, and its reader opens the record in it, which is still signed', () => {
  const w = createWrap(room, ivy.identity, IVY.key, at(1));
  checkRecord(w);
  const { record, kinds: allow } = decryptRecord(w, kinds(), ivy.identity, secrets);
  assert.deepEqual(inside(record), room);
  assert.deepEqual(allow, [ROOM_KIND], 'the client needs the kind inside, not the wrap\'s');
  assert.equal(validateRecord(inside(record) as AnkhRecord, [jon.issue(0)]).valid, true);
  assert.throws(() => checkRecord(record), /invalid/, 'opened, it can\'t be published');
  assert.throws(() => decryptRecord(w, kinds(), jon.identity, secrets), /nothing in it is for the identity/);
  assert.throws(() => decryptRecord(w, kinds(), ivy.identity, () => undefined), /unsupported: .*doesn't have/);
  const { expires: _, ...lasting } = ROOM_DEFINITION;
  const brief: Definition = { ...lasting, name: 'brief' };
  const expiring = createRecord({ author: jon.identity, signer: jon.signing(0), kind: kindOf(brief), slot: 'q7f2', updated: at(5), expires: at(90), body: room.body, lookup: kinds(brief) } as Parameters<typeof createRecord>[0]);
  assert.equal(createWrap(expiring, ivy.identity, IVY.key, at(1)).expires, at(90));
});

test('nothing is looked for by the wrap\'s kind id: any kind with a sealed field opens, whatever its fields are called', () => {
  const PARCEL: Definition = {
    name: 'parcel',
    storage: 'regular',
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
  assert.deepEqual(inside(opened.record, 'contents'), room);
  assert.equal(opened.record.body.note, 'Open me');
  // Without the definition, a signer can't know what to open.
  assert.throws(() => decryptRecord(parcel, kinds(), ivy.identity, secrets), /invalid: definitions lacks/);
  // Moved to a wrap, it doesn't open.
  const moved = createNobodyRecord({ kind: WRAP_KIND, published: at(1), body: { to: ivy.identity, kind: ROOM_KIND, key, ciphertext: contents } });
  assert.throws(() => decryptRecord(moved, lookup, ivy.identity, secrets), /doesn't open/);
});

test('whom it\'s to may be in the slot: one record for each reader', () => {
  const LETTER: Definition = { name: 'letter', storage: 'addressable', slot: { type: 'identity' }, body: { type: 'object', fields: { key: { type: 'cid' }, text: { type: 'sealed', to: 'slot', key: 'body.key' } }, required: ['key', 'text'] } };
  const lookup = kinds(LETTER);
  const kind = kindOf(LETTER);
  const e = { author: jon.identity, kind, slot: ivy.identity, body: { key, text: sealRecord(room, IVY.key, { kind, field: 'text', to: ivy.identity }) } };
  assert.deepEqual(inside(decryptRecord(e, lookup, ivy.identity, secrets).record, 'text'), room);
  assert.throws(() => decryptRecord({ ...e, slot: jon.identity }, lookup, ivy.identity, secrets), /nothing in it is for the identity/);
});

test('one record may have both: each opens for whom it\'s for, and the rest stays as it is', () => {
  const BOTH: Definition = {
    name: 'both',
    storage: 'regular',
    body: {
      type: 'object',
      fields: { to: { type: 'identity' }, key: { type: 'cid' }, own: { type: 'cid' }, mine: { type: 'encrypted', key: 'body.own', of: { type: 'string' } }, theirs: { type: 'sealed', to: 'body.to', key: 'body.key' } },
      required: ['to', 'key', 'own'],
    },
  };
  const lookup = kinds(BOTH);
  const kind = kindOf(BOTH);
  const theirs = sealRecord(room, IVY.key, { kind, field: 'theirs', to: ivy.identity });
  const e = { author: jon.identity, ...encryptRecord({ kind, body: { to: ivy.identity, key, mine: { [ENCRYPTED]: 'sent her lunch' }, theirs } }, BOTH, jon.identity, JON.key) };
  const forJon = decryptRecord(e, lookup, jon.identity, secrets);
  assert.deepEqual(forJon, { record: { ...e, body: { ...e.body, mine: { [ENCRYPTED]: 'sent her lunch' } } }, kinds: [kind] });
  const forIvy = decryptRecord(e, lookup, ivy.identity, secrets);
  assert.deepEqual(forIvy, { record: { ...e, body: { ...e.body, theirs: { [ENCRYPTED]: room } } }, kinds: [ROOM_KIND] });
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
  const invoice = createRecord({ author: jon.identity, signer: jon.signing(0), kind: kindOf(INVOICE), slot: 'q7f2', updated: at(5), body: room.body, lookup: kinds(INVOICE) } as Parameters<typeof createRecord>[0]);
  assert.throws(() => open(holding(invoice, invoice.kind)), (e: Error) => /unsupported: .*no definition/.test(e.message) && !e.message.includes(invoice.kind), 'the client isn\'t told which kind');
  assert.deepEqual(open(holding(invoice, invoice.kind), INVOICE).kinds, [invoice.kind]);
});

test('sealed is only a field\'s type, and names the slot or required fields of the body (02 §5)', () => {
  const base = { to: { type: 'identity' }, key: { type: 'cid' }, kind: { type: 'cid' }, text: { type: 'string' } };
  const def = (t: unknown, required = ['to', 'key', 'kind']) => () => checkDefinition({ name: 'x', storage: 'regular', body: { type: 'object', fields: { ...base, x: t }, required } });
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
  assert.doesNotThrow(() => checkDefinition({ name: 'x', storage: 'addressable', slot: { type: 'identity' }, body: { type: 'object', fields: { key: { type: 'cid' }, x: { ...sealed, to: 'slot' } }, required: ['key'] } }));
  assert.throws(def({ type: 'array', of: sealed }), /only a field's type is sealed/);
  assert.throws(def({ type: 'object', fields: { y: sealed } }), /only a field's type is sealed/);
  assert.throws(def({ type: 'encrypted', key: 'body.key', of: sealed }), /only a field's type is sealed/);
  assert.throws(def({ ...sealed, index: ['exact'] }), /exact indexes/);
  // Relays check only its length.
  const value = (n: number) => () => checkValue(WRAP_DEFINITION.body.fields.ciphertext!, b64u.encode(new Uint8Array(n)), 'x');
  assert.doesNotThrow(value(MIN_SEALED));
  assert.throws(value(MIN_SEALED - 1), /must be sealed, at least 1161 bytes/);
});

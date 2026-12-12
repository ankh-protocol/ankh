import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canonical, parseCanonical, utf8 } from '../src/codec.ts';
import { encodeEvent } from '../src/event.ts';
import {
  checkEnvelope, createEnvelope, decodeEnvelope, encodeEnvelope, envelopeFromJson, envelopeToJson,
  open, openEnvelope, pad, seal, unpad,
} from '../src/seal.ts';
import { at, event, kem, makeIdentity } from './helpers.ts';

const phone = kem('erin-phone');
const laptop = kem('erin-laptop');
const stranger = kem('stranger');

test('sealed payloads open on every recipient device and nowhere else', () => {
  const sealed = seal(utf8('secret'), [phone.key, laptop.key]);
  assert.equal(new TextDecoder().decode(open(sealed, phone)), 'secret');
  assert.equal(new TextDecoder().decode(open(sealed, laptop)), 'secret');
  assert.throws(() => open(sealed, stranger), /not sealed/);
});

test('tampering is detected', () => {
  const sealed = seal(utf8('secret'), [phone.key]);
  const p = sealed.payload;
  const flipped = { ...sealed, payload: (p[0] === 'A' ? 'B' : 'A') + p.slice(1) };
  assert.throws(() => open(flipped, phone), /cannot open/);
  const swapped = { ...sealed, recipients: [{ ...sealed.recipients[0]!, kem: laptop.id }] };
  assert.throws(() => open(swapped, laptop), /cannot open/, 'a ciphertext is bound to its key');
});

test('padding hides length to a power of two, at least 256 bytes', () => {
  assert.equal(pad(new Uint8Array(0)).length, 256);
  assert.equal(pad(new Uint8Array(252)).length, 256);
  assert.equal(pad(new Uint8Array(253)).length, 512);
  const p = pad(utf8('hi'));
  assert.deepEqual(unpad(p), utf8('hi'));
  const bad = p.slice();
  bad[200] = 1;
  assert.throws(() => unpad(bad), /padding/);
  assert.throws(() => unpad(new Uint8Array(512)), /padded length/);
});

test('envelopes carry a signed letter', () => {
  const to = makeIdentity('erin').identity;
  const letter = event(makeIdentity('frank'), {
    kind: 'chat',
    slot: '01kbx4m2qzc2v8d0h7w3n5r9tf',
    body: { participants: [to], content: 'hi Erin' },
  });
  const env = checkEnvelope(createEnvelope(to, letter, [phone.key, laptop.key], at(-3_600_000)));
  assert.deepEqual(open(env, phone), encodeEvent(letter));
  assert.deepEqual(openEnvelope(decodeEnvelope(encodeEnvelope(env)), laptop), letter);
  const source = canonical(envelopeToJson(env));
  assert.deepEqual(envelopeFromJson(parseCanonical(source)), env);
  assert.throws(() => envelopeFromJson(parseCanonical(source.replace('"v":1', '"v":1e0'))), /non-canonical JSON/);
  assert.throws(() => checkEnvelope({ ...env, to: letter.author }), /wrong id/);
});

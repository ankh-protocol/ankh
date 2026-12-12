// 06 Encryption: sealing and private envelopes.

import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { keyDigest, ml_kem768, parseKey, type KemKeyPair } from './algs.ts';
import {
  b64u,
  cbor,
  concat,
  expectArray,
  expectMembers,
  expectTimestamp,
  fail,
  fromCbor,
  H,
  identifier,
  identifierBytes,
  isObject,
  parseTimestamp,
  timestamp,
  utf8,
} from './codec.ts';
import { decodeEvent, encodeEvent, type Event } from './event.ts';

const ZERO_NONCE = new Uint8Array(12);
const PAYLOAD_AAD = utf8('ankh/v1/payload');
const SEAL_INFO = utf8('ankh/v1/seal');

export interface RecipientEntry {
  kem: string;
  ct: string;
  key: string;
}

export interface Sealed {
  recipients: RecipientEntry[];
  payload: string;
}

/** Randomness can be injected for test vectors only. */
export interface SealRandom {
  contentKey?: Uint8Array;
  encaps?: Uint8Array[];
}

function paddedSize(len: number): number {
  let size = 256;
  while (size < len + 4) size *= 2;
  return size;
}

export function pad(plaintext: Uint8Array): Uint8Array {
  const out = new Uint8Array(paddedSize(plaintext.length));
  new DataView(out.buffer).setUint32(0, plaintext.length);
  out.set(plaintext, 4);
  return out;
}

export function unpad(padded: Uint8Array): Uint8Array {
  if (padded.length < 4) fail('invalid', 'too short');
  const len = new DataView(padded.buffer, padded.byteOffset).getUint32(0);
  if (paddedSize(len) !== padded.length) fail('invalid', 'wrong padded length');
  if (padded.subarray(4 + len).some((b) => b !== 0)) fail('invalid', 'non-zero padding');
  return padded.slice(4, 4 + len);
}

function kek(sharedSecret: Uint8Array, kemKey: string, ct: Uint8Array): Uint8Array {
  return hkdf(sha256, sharedSecret, undefined, concat(SEAL_INFO, identifierBytes('akey', keyDigest(kemKey)), H(ct)), 32);
}

export function seal(plaintext: Uint8Array, kemKeys: string[], random: SealRandom = {}): Sealed {
  const K = random.contentKey ?? randomBytes(32);
  const payload = chacha20poly1305(K, ZERO_NONCE, PAYLOAD_AAD).encrypt(pad(plaintext));
  const recipients = kemKeys.map((k, i) => {
    const { publicKey } = parseKey(k, 'kem');
    const { cipherText, sharedSecret } = ml_kem768.encapsulate(publicKey, random.encaps?.[i]);
    const wrapped = chacha20poly1305(kek(sharedSecret, k, cipherText), ZERO_NONCE).encrypt(K);
    return { kem: keyDigest(k), ct: b64u.encode(cipherText), key: b64u.encode(wrapped) };
  });
  return { recipients, payload: b64u.encode(payload) };
}

export function open(sealed: Sealed, kem: KemKeyPair): Uint8Array {
  const entry = sealed.recipients.find((r) => r.kem === kem.id);
  if (!entry) fail('invalid', 'not sealed to this key');
  try {
    const ct = b64u.decode(entry.ct, 'ct');
    const ss = ml_kem768.decapsulate(ct, kem.secretKey);
    const K = chacha20poly1305(kek(ss, kem.key, ct), ZERO_NONCE).decrypt(b64u.decode(entry.key, 'key'));
    const padded = chacha20poly1305(K, ZERO_NONCE, PAYLOAD_AAD).decrypt(b64u.decode(sealed.payload, 'payload'));
    return unpad(padded);
  } catch {
    fail('invalid', 'cannot open');
  }
}

// ---------------------------------------------------------------------------
// Envelopes (06 §4)

export interface Envelope {
  v: 1;
  type: 'envelope';
  to: string;
  sent: number;
  recipients: RecipientEntry[];
  payload: string;
  id: string;
}

export function createEnvelope(
  to: string,
  letter: Event,
  kemKeys: string[],
  sent: number,
  random?: SealRandom,
): Envelope {
  const sealed = seal(encodeEvent(letter), kemKeys, random);
  const body = { v: 1 as const, type: 'envelope' as const, to, sent, ...sealed };
  return { ...body, id: identifier('aevt', H(cbor(wireFields(body)))) };
}

function checkHeader(x: unknown): asserts x is Record<string, unknown> & { v: 1; type: 'envelope'; sent: number } {
  if (!isObject(x)) fail('invalid', 'envelope must be an object');
  expectMembers(x, ['v', 'type', 'to', 'sent', 'recipients', 'payload', 'id'], [], 'envelope');
  if (x.v !== 1 || x.type !== 'envelope') fail('invalid', 'envelope: bad header');
  expectTimestamp(x.sent, 'sent');
}

function wireFields(e: Omit<Envelope, 'id'>) {
  const recipients = expectArray(e.recipients, 1, 256, 'recipients').map((r) => {
    if (!isObject(r)) fail('invalid', 'recipient must be an object');
    expectMembers(r, ['kem', 'ct', 'key'], [], 'recipient');
    const ct = b64u.decode(r.ct, 'ct');
    const key = b64u.decode(r.key, 'key');
    if (ct.length !== 1088 || key.length !== 48) fail('invalid', 'wrong recipient ciphertext length');
    return { kem: identifierBytes('akey', r.kem), ct, key };
  });
  return {
    v: e.v, type: e.type, to: identifierBytes('ankh', e.to), sent: expectTimestamp(e.sent, 'sent'),
    recipients, payload: b64u.decode(e.payload, 'payload'),
  };
}

export function envelopeToWire(e: Envelope) {
  checkHeader(e);
  const fields = wireFields(e);
  const id = H(cbor(fields));
  if (e.id !== identifier('aevt', id)) fail('invalid', 'wrong id');
  return { ...fields, id };
}

export function checkEnvelope(x: unknown): Envelope {
  const env = x as Envelope;
  envelopeToWire(env);
  return env;
}

export function envelopeFromWire(x: unknown): Envelope {
  checkHeader(x);
  const { id, ...fields } = x;
  if (!(id instanceof Uint8Array) || Buffer.compare(id, H(cbor(fields))) !== 0) fail('invalid', 'wrong id');
  if (!(x.to instanceof Uint8Array) || !(x.payload instanceof Uint8Array)) fail('invalid', 'expected envelope bytes');
  const recipients = expectArray(x.recipients, 1, 256, 'recipients').map((r) => {
    if (!isObject(r)) fail('invalid', 'recipient must be an object');
    expectMembers(r, ['kem', 'ct', 'key'], [], 'recipient');
    if (!(r.kem instanceof Uint8Array) || !(r.ct instanceof Uint8Array) || !(r.key instanceof Uint8Array)) {
      fail('invalid', 'expected recipient bytes');
    }
    if (r.ct.length !== 1088 || r.key.length !== 48) fail('invalid', 'wrong recipient ciphertext length');
    return { kem: identifier('akey', r.kem), ct: b64u.encode(r.ct), key: b64u.encode(r.key) };
  });
  return {
    v: x.v, type: x.type, to: identifier('ankh', x.to), sent: x.sent, recipients,
    payload: b64u.encode(x.payload), id: identifier('aevt', id),
  };
}

export function encodeEnvelope(env: Envelope): Uint8Array {
  return cbor(envelopeToWire(env));
}

export function decodeEnvelope(bytes: Uint8Array): Envelope {
  return envelopeFromWire(fromCbor(bytes));
}

export function envelopeToJson(env: Envelope) {
  return { ...env, sent: timestamp(env.sent) };
}

export function envelopeFromJson(x: unknown): Envelope {
  if (!isObject(x)) fail('invalid', 'envelope must be an object');
  return checkEnvelope({ ...x, sent: parseTimestamp(x.sent) });
}

/** The caller verifies the signature and checks the recipient (06 §4). */
export function openEnvelope(env: Envelope, kem: KemKeyPair): Event {
  return decodeEvent(open(env, kem));
}

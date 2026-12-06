// 06 Encryption: sealing and private envelopes.

import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { keyDigest, ml_kem768, parseKey, type KemKeyPair } from './algs.ts';
import {
  b64u,
  concat,
  digestBytes,
  digestOf,
  expectArray,
  expectInt,
  expectMembers,
  fail,
  H,
  isDigest,
  isObject,
  utf8,
} from './codec.ts';
import type { Event } from './event.ts';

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
  return hkdf(sha256, sharedSecret, undefined, concat(SEAL_INFO, digestBytes(keyDigest(kemKey)), H(ct)), 32);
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
  created_at: number;
  recipients: RecipientEntry[];
  payload: string;
  id: string;
}

export function createEnvelope(
  to: string,
  letter: Event,
  kemKeys: string[],
  createdAt: number,
  random?: SealRandom,
): Envelope {
  const sealed = seal(utf8(JSON.stringify(letter)), kemKeys, random);
  const body = { v: 1 as const, type: 'envelope' as const, to, created_at: createdAt, ...sealed };
  return { ...body, id: digestOf(body) };
}

export function checkEnvelope(x: unknown): Envelope {
  if (!isObject(x)) fail('invalid', 'envelope must be an object');
  expectMembers(x, ['v', 'type', 'to', 'created_at', 'recipients', 'payload', 'id'], [], 'envelope');
  if (x.v !== 1 || x.type !== 'envelope' || !isDigest(x.to)) fail('invalid', 'envelope: bad header');
  expectInt(x.created_at, 0, Number.MAX_SAFE_INTEGER, 'created_at');
  expectArray(x.recipients, 1, 256, 'recipients').forEach((r, i) => {
    if (!isObject(r)) fail('invalid', `recipients[${i}]: must be an object`);
    expectMembers(r, ['kem', 'ct', 'key'], [], `recipients[${i}]`);
    if (!isDigest(r.kem)) fail('invalid', `recipients[${i}].kem: must be a digest`);
    b64u.decode(r.ct, 'ct');
    b64u.decode(r.key, 'key');
  });
  b64u.decode(x.payload, 'payload');
  if (x.id !== digestOf(x, 'id')) fail('invalid', 'wrong id');
  return x as unknown as Envelope;
}

/** Returns the letter's JSON. The caller validates it as an event, and checks `to` (06 §4). */
export function openEnvelope(env: Envelope, kem: KemKeyPair): unknown {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(open(env, kem)));
}

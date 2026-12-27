// 06 §2: boxes and sealing, and sealed fields (03 §5.19): a signed record, encrypted
// to someone. Which fields are, whom to and by which key is in a kind's
// definition, so nothing here depends on the kind but `createWrap` (kinds/wrap.md).

import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { keySlot, mlkem768, NOBODY, parseKey } from './algs.ts';
import { b64u, canonical, concat, fail, utf8 } from './codec.ts';
import { identitiesAt, isSealable, valueAt, WRAP_KIND, type KindLookup, type Type } from './kinds.ts';
import { checkRecord, createNobodyRecord, KindMissing, type AnkhRecord } from './record.ts';

/** 06 §2.1: the fewest bytes a plaintext is padded to. */
const MIN_PADDED = 1024;
const NONCE_LENGTH = 24;
const TAG_LENGTH = 16;
/** 06 §2: the bytes of an ML-KEM-768 ciphertext. */
const KEM_CIPHERTEXT_LENGTH = 1088;

/** 06 §2: `box`. `nonce` is for test vectors only. */
export function box(k: Uint8Array, aad: Uint8Array, m: Uint8Array, nonce: Uint8Array = randomBytes(NONCE_LENGTH)): Uint8Array {
  return concat(nonce, xchacha20poly1305(k, nonce, aad).encrypt(m));
}

/** What's in a box, or undefined if it doesn't open. */
export function unbox(k: Uint8Array, aad: Uint8Array, bytes: Uint8Array): Uint8Array | undefined {
  if (bytes.length < NONCE_LENGTH + TAG_LENGTH) return undefined;
  try {
    return Uint8Array.from(xchacha20poly1305(k, bytes.slice(0, NONCE_LENGTH), aad).decrypt(bytes.slice(NONCE_LENGTH)));
  } catch {
    return undefined;
  }
}

/** Randomness for sealing, fixed in test vectors only. */
export interface Randomness {
  /** ML-KEM-768's, 32 bytes. */
  encapsulation: Uint8Array;
  nonce: Uint8Array;
}

const keyFor = (ss: Uint8Array, context: string) => hkdf(sha256, ss, undefined, utf8(context), 32);

/** 06 §2: `seal`, to an encryption key. */
export function seal(ek: string, context: string, aad: Uint8Array, m: Uint8Array, random?: Randomness): Uint8Array {
  const { cipherText, sharedSecret } = mlkem768.encapsulate(parseKey(ek, 'encryption').publicKey, random?.encapsulation);
  return concat(cipherText, box(keyFor(sharedSecret, context), aad, m, random?.nonce));
}

/** 06 §2: what was sealed, or undefined if it doesn't open. */
export function unseal(decapsulationKey: Uint8Array, context: string, aad: Uint8Array, bytes: Uint8Array): Uint8Array | undefined {
  if (bytes.length < KEM_CIPHERTEXT_LENGTH) return undefined;
  // With the wrong key this gives another secret, not an error, and the box doesn't open.
  const ss = mlkem768.decapsulate(bytes.slice(0, KEM_CIPHERTEXT_LENGTH), decapsulationKey);
  return unbox(keyFor(ss, context), aad, bytes.slice(KEM_CIPHERTEXT_LENGTH));
}

/** 06 §2.1: a value's canonical form, with spaces to a power of two bytes, at least 1,024. */
export function padded(value: unknown): Uint8Array {
  const m = utf8(canonical(value));
  const out = new Uint8Array(2 ** Math.ceil(Math.log2(Math.max(MIN_PADDED, m.length)))).fill(0x20);
  out.set(m);
  return out;
}

/** The value `padded` was given. Throws `invalid:` if what's left without the spaces isn't canonical JSON. */
export function unpadded(plaintext: Uint8Array, path: string): unknown {
  let end = plaintext.length;
  while (end > 0 && plaintext[end - 1] === 0x20) end--;
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(plaintext.slice(0, end));
    const value: unknown = JSON.parse(text);
    if (canonical(value) === text) return value;
  } catch {
    // Not JSON, or not JSON 05 §1 allows.
  }
  return fail('invalid', `${path}: holds no canonical JSON`);
}

/** What a sealed field is bound to (06 §2.1): it opens only as this field of a record of this kind, to this identity, by this key. */
export interface SealedPlace {
  /** The kind of the record the field is in, not of the one inside. */
  kind: string;
  field: string;
  to: string;
  /** The encryption key it's sealed to, as records name keys (01 §4). */
  key: string;
}

const SEALED_CONTEXT = 'ankh/v1/sealed';
const aadOf = ({ field, key, kind, to }: SealedPlace) => utf8(canonical({ field, key, kind, to }));

/** 06 §2.1: a sealed field's value, holding a signed record. It takes only the reader's public key, so clients do it, not signers. */
export function sealRecord(inner: AnkhRecord, ek: string, place: Omit<SealedPlace, 'key'>, random?: Randomness): string {
  return b64u.encode(seal(ek, SEALED_CONTEXT, aadOf({ ...place, key: keySlot(place.to, ek) }), padded(inner), random));
}

/**
 * 06 §2.1: the record in a sealed field, checked but for its signature:
 * whoever uses it validates it as any record (02 §8). `kind` is what the
 * outer record says it is, if anything. Throws `unsupported:` without a
 * definition it takes, and doesn't say which: whoever asked may not know what's
 * inside (13 §3.4).
 */
export function openRecord(decapsulationKey: Uint8Array, place: SealedPlace, value: unknown, lookup: KindLookup, kind?: unknown): AnkhRecord {
  const path = `body.${place.field}`;
  const plaintext = unseal(decapsulationKey, SEALED_CONTEXT, aadOf(place), b64u.decode(value, path));
  if (plaintext === undefined) fail('invalid', `${path}: doesn't open as this field of a record of this kind, to this identity, by this key`);
  const inner = unpadded(plaintext, path);
  let record: AnkhRecord;
  try {
    record = checkRecord(inner, lookup);
  } catch (e) {
    if (e instanceof KindMissing) fail('unsupported', `${path}: no definition of a kind inside`);
    throw e;
  }
  const d = lookup(record.kind)!;
  if (kind !== undefined && kind !== record.kind) fail('invalid', `${path}: holds a record of another kind than the one named`);
  if (record.author === NOBODY || !isSealable(d)) fail('invalid', `${path}: holds a record of a kind that isn't for sealing`);
  if (!identitiesAt(d.readers!, record).includes(place.to)) fail('invalid', `${path}: holds a record whose readers don't include whom it's sealed to`);
  return record;
}

/** What a record holds where a sealed field's type says: whom it's to, their key, and the kind inside, if it says (03 §5.19). */
export function sealedAt(t: Type, e: { body: Record<string, unknown> }): { to: string; key: string; kind?: string } {
  const at = (path: string) => valueAt(path, e) as string;
  return { to: at(t.to!), key: at(t.key!), ...(t.kind === undefined ? {} : { kind: at(t.kind) }) };
}

/** kinds/wrap.md: a wrap of a signed record, to the identity whose current encryption key `ek` is. */
export function createWrap(inner: AnkhRecord, to: string, ek: string, published: string, random?: Randomness): AnkhRecord {
  return createNobodyRecord({
    kind: WRAP_KIND,
    published,
    ...(inner.expires === undefined ? {} : { expires: inner.expires }),
    body: { to, kind: inner.kind, key: keySlot(to, ek), ciphertext: sealRecord(inner, ek, { kind: WRAP_KIND, field: 'ciphertext', to }, random) },
  });
}

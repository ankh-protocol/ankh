// 06 §5, 07 §2.3, §2.6: private boxes, the encrypted fields of a record (04 §3.3),
// which only its author can open: what a signer's `sign` does before signing, and its `decrypt`.

import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { b64u, canonical, concat, fail, isObject, utf8 } from './codec.ts';
import { checkValue, MIN_PRIVATE_BOX, type Definition } from './kinds.ts';
import { checkBody } from './record.ts';

/** The member that holds an encrypted field's value while it isn't encrypted (04 §3.3). No record can hold it. */
export const ENCRYPTED = '$encrypted';
/** 06 §3: the fewest bytes a plaintext is padded to. */
const MIN_PADDED = 1024;
const NONCE_LENGTH = 24;

/** What a private box is bound to (06 §5): it opens only as this field of a record of this kind by this author. */
export interface Place {
  author: string;
  kind: string;
  field: string;
}

/** 06 §5: the key of all an identity's private boxes, from its derivation key (02 §4). */
export function privateKey(derivationKey: Uint8Array): Uint8Array {
  return hkdf(sha256, derivationKey, undefined, utf8('ankh/v1/private'), 32);
}

const aadOf = ({ author, kind, field }: Place) => utf8(canonical({ author, field, kind }));

/** 06 §3: with spaces to a power of two bytes, at least 1,024. */
function pad(m: Uint8Array): Uint8Array {
  const out = new Uint8Array(2 ** Math.ceil(Math.log2(Math.max(MIN_PADDED, m.length)))).fill(0x20);
  out.set(m);
  return out;
}

/** 06 §5: put a value in a private box. `nonce` is for test vectors only. */
export function sealPrivate(derivationKey: Uint8Array, place: Place, value: unknown, nonce: Uint8Array = randomBytes(NONCE_LENGTH)): string {
  return b64u.encode(concat(nonce, xchacha20poly1305(privateKey(derivationKey), nonce, aadOf(place)).encrypt(pad(utf8(canonical(value))))));
}

/** 06 §5: open a private box as what's at `place`. Throws `invalid:` if it was made for another, or changed. */
export function openPrivate(derivationKey: Uint8Array, place: Place, box: unknown): unknown {
  const no = (what: string): never => fail('invalid', `body.${place.field}: ${what}`);
  const bytes = b64u.decode(box, `body.${place.field}`);
  if (bytes.length < MIN_PRIVATE_BOX) no('too short for a private box');
  let plaintext = new Uint8Array();
  try {
    plaintext = Uint8Array.from(xchacha20poly1305(privateKey(derivationKey), bytes.slice(0, NONCE_LENGTH), aadOf(place)).decrypt(bytes.slice(NONCE_LENGTH)));
  } catch {
    no('doesn\'t open as this field of a record of this kind by this author');
  }
  let end = plaintext.length;
  while (end > 0 && plaintext[end - 1] === 0x20) end--;
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(plaintext.slice(0, end));
    const value: unknown = JSON.parse(text);
    if (canonical(value) === text) return value;
  } catch {
    // Not JSON, or not JSON 01 §1 allows.
  }
  return no('holds no canonical JSON');
}

/** 04 §3.3: a value against its field's `of`, and as part of a body (04 §1.1). */
function checkPlain(d: Definition, field: string, value: unknown): void {
  checkBody(value, `body.${field}`, 2); // the body is the first level
  checkValue(d.fields[field]!.of!, value, `body.${field}`, d.types);
  canonical(value); // integers only (01 §1)
}

const isEncrypted = (d: Definition, field: string) => Object.hasOwn(d.fields, field) && d.fields[field]!.type === 'encrypted';

type Plain = { author?: string; kind: string; body: Record<string, unknown> };

/**
 * 07 §2.3: a template as it is signed, with each `{ "$encrypted": … }` in its
 * encrypted fields put in a private box. One already encrypted stays as it
 * is, if it opens. `d` is its kind's definition.
 */
export function encryptRecord<T extends Plain>(record: T, d: Definition, identity: string, derivationKey: Uint8Array, nonce?: (field: string) => Uint8Array): T {
  if (record.author !== undefined && record.author !== identity) fail('invalid', 'author: must be the identity signing');
  const body: Record<string, unknown> = {};
  for (const [field, v] of Object.entries(record.body)) {
    if (!isObject(v) || !Object.hasOwn(v, ENCRYPTED)) {
      if (isEncrypted(d, field)) checkPlain(d, field, openPrivate(derivationKey, { author: identity, kind: record.kind, field }, v));
      body[field] = v;
      continue;
    }
    if (!isEncrypted(d, field)) fail('invalid', `body.${field}: ${ENCRYPTED} in a field that isn't encrypted`);
    if (Object.keys(v).length !== 1) fail('invalid', `body.${field}: ${ENCRYPTED} is alone in its object`);
    checkPlain(d, field, v[ENCRYPTED]);
    body[field] = sealPrivate(derivationKey, { author: identity, kind: record.kind, field }, v[ENCRYPTED], nonce?.(field));
  }
  return { ...record, body };
}

/** 07 §2.6: a record with its encrypted fields opened, each as `{ "$encrypted": … }`. Whether the client may have it is the signer's to ask first. */
export function decryptRecord<T extends Plain>(record: T, d: Definition, identity: string, derivationKey: Uint8Array): T {
  if (record.author !== identity) fail('invalid', 'author: must be the identity decrypting');
  const body: Record<string, unknown> = {};
  for (const [field, v] of Object.entries(record.body)) {
    if (!isEncrypted(d, field)) {
      body[field] = v;
      continue;
    }
    const value = openPrivate(derivationKey, { author: identity, kind: record.kind, field }, v);
    checkPlain(d, field, value);
    body[field] = { [ENCRYPTED]: value };
  }
  return { ...record, body };
}

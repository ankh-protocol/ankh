// 06 §5, 07 §2.3, §2.6: private boxes, the encrypted fields of a record (04 §3.3),
// which only its author can open: what a signer's `sign` does before signing. And
// its `decrypt`, which opens those and sealed fields (sealed.ts).

import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { b64u, canonical, fail, isObject, utf8 } from './codec.ts';
import { checkValue, type Definition, type KindLookup } from './kinds.ts';
import { checkBody } from './record.ts';
import { box, openRecord, padded, sealedAt, unbox, unpadded } from './sealed.ts';

/** The member that holds what's in an encrypted or sealed field while it's open (04 §3.3). No record can hold it. */
export const ENCRYPTED = '$encrypted';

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

/** 06 §5: put a value in a private box. `nonce` is for test vectors only. */
export function sealPrivate(derivationKey: Uint8Array, place: Place, value: unknown, nonce?: Uint8Array): string {
  return b64u.encode(box(privateKey(derivationKey), aadOf(place), padded(value), nonce));
}

/** 06 §5: open a private box as what's at `place`. Throws `invalid:` if it was made for another, or changed. */
export function openPrivate(derivationKey: Uint8Array, place: Place, value: unknown): unknown {
  const path = `body.${place.field}`;
  const plaintext = unbox(privateKey(derivationKey), aadOf(place), b64u.decode(value, path));
  if (plaintext === undefined) fail('invalid', `${path}: doesn't open as this field of a record of this kind by this author`);
  return unpadded(plaintext, path);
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

/** What a signer opens fields with. */
export interface Secrets {
  /** 02 §4. Opens private boxes. */
  derivationKey?: Uint8Array;
  /** An encryption key's decapsulation key, by the CID records name it by (06 §1), if the signer has it. */
  decapsulationKey?: (key: string) => Uint8Array | undefined;
}

/** A record with what an identity can open opened, and the kinds whose permission a client needs to have it (07 §2.6). */
export interface Decrypted<T> {
  record: T;
  kinds: string[];
}

/**
 * 07 §2.6: open a record's encrypted fields, if the identity is its author,
 * and its sealed ones to the identity, each as `{ "$encrypted": … }`. The
 * others stay as they are. Which are which is in the definitions alone:
 * `lookup` gives those of the record's kind, and of kinds sealed in it.
 * Whether the client may have it is the signer's to ask first.
 */
export function decryptRecord<T extends Plain>(record: T, lookup: KindLookup, identity: string, secrets: Secrets): Decrypted<T> {
  const d = lookup(record.kind) ?? fail('unsupported', `no definition of ${record.kind}`);
  const body: Record<string, unknown> = { ...record.body };
  const kinds = new Set<string>();
  for (const [field, t] of Object.entries(d.fields)) {
    if (!Object.hasOwn(body, field)) continue;
    const v = record.body[field];
    if (t.type === 'encrypted' && record.author === identity) {
      if (secrets.derivationKey === undefined) fail('unsupported', 'no derivation key');
      const value = openPrivate(secrets.derivationKey, { author: identity, kind: record.kind, field }, v);
      checkPlain(d, field, value);
      body[field] = { [ENCRYPTED]: value };
      kinds.add(record.kind);
    } else if (t.type === 'sealed') {
      const { to, key, kind } = sealedAt(t, record.body);
      if (to !== identity) continue;
      const secret = secrets.decapsulationKey?.(key) ?? fail('unsupported', `body.${field}: sealed to an encryption key this signer doesn't have`);
      const inner = openRecord(secret, { kind: record.kind, field, to, key }, v, lookup, kind);
      body[field] = { [ENCRYPTED]: inner };
      kinds.add(inner.kind);
    }
  }
  if (kinds.size === 0) fail('invalid', 'nothing in it is for the identity to open');
  return { record: { ...record, body }, kinds: [...kinds] };
}

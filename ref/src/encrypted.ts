// 06 §2.2: encrypted fields (04 §3.3), a value an author keeps for themselves,
// sealed to their own encryption key, which clients do. And a signer's
// `decrypt` (07 §2.6), which opens those and sealed fields (sealed.ts).

import { keySlot } from './algs.ts';
import { b64u, canonical, fail, isObject, utf8 } from './codec.ts';
import { checkValue, type Definition, type KindLookup, type Type } from './kinds.ts';
import { checkBody } from './record.ts';
import { openRecord, padded, seal, sealedAt, unpadded, unseal, type Randomness } from './sealed.ts';

/** The member that holds what's in an encrypted or sealed field while it's open (04 §3.3). No record can hold it. */
export const ENCRYPTED = '$encrypted';

/** What an encrypted field is bound to (06 §2.2): it opens only as this field of a record of this kind by this author, by this key. */
export interface EncryptedPlace {
  author: string;
  kind: string;
  field: string;
  /** The author's encryption key it's sealed to, as records name keys: D({"publicKey": …}). */
  key: string;
}

const ENCRYPTED_CONTEXT = 'ankh/v1/encrypted';
const aadOf = ({ author, field, key, kind }: EncryptedPlace) => utf8(canonical({ author, field, key, kind }));

/** 06 §2.2: an encrypted field's value, sealed to its author's encryption key `ek`. */
export function encryptValue(value: unknown, ek: string, place: Omit<EncryptedPlace, 'key'>, random?: Randomness): string {
  return b64u.encode(seal(ek, ENCRYPTED_CONTEXT, aadOf({ ...place, key: keySlot(ek) }), padded(value), random));
}

/** 06 §2.2: what's in an encrypted field. Throws `invalid:` if it was made for another place, or changed. */
export function decryptValue(decapsulationKey: Uint8Array, place: EncryptedPlace, value: unknown): unknown {
  const path = `body.${place.field}`;
  const plaintext = unseal(decapsulationKey, ENCRYPTED_CONTEXT, aadOf(place), b64u.decode(value, path));
  if (plaintext === undefined) fail('invalid', `${path}: doesn't open as this field of a record of this kind by this author, by this key`);
  return unpadded(plaintext, path);
}

/** 04 §3.3: a value against its field's `of`, and as part of a body (04 §1.1). */
function checkPlain(d: Definition, field: string, value: unknown): void {
  checkBody(value, `body.${field}`, 2); // the body is the first level
  checkValue(d.fields[field]!.of!, value, `body.${field}`, d.types);
  canonical(value); // integers only (01 §1)
}

type Plain = { author?: string; kind: string; body: Record<string, unknown> };

/** The body field that names the key an encrypted field is sealed to (04 §3.3). */
const keyField = (t: Type) => t.key!.slice('body.'.length);

/**
 * 06 §2.2: a template to be signed, with each `{ "$encrypted": … }` in its
 * encrypted fields sealed to its author's encryption key `ek`, which it then
 * names. One already encrypted stays as it is, so a client can edit a record
 * it may not decrypt, but not under a name of another key.
 */
export function encryptRecord<T extends Plain>(record: T, d: Definition, author: string, ek: string, random?: (field: string) => Randomness): T {
  const body: Record<string, unknown> = { ...record.body };
  const named = new Set<string>();
  for (const [field, v] of Object.entries(record.body)) {
    if (!isObject(v) || !Object.hasOwn(v, ENCRYPTED)) continue;
    const t = Object.hasOwn(d.fields, field) ? d.fields[field]! : undefined;
    if (t?.type !== 'encrypted') return fail('invalid', `body.${field}: ${ENCRYPTED} in a field that isn't encrypted`);
    if (Object.keys(v).length !== 1) fail('invalid', `body.${field}: ${ENCRYPTED} is alone in its object`);
    checkPlain(d, field, v[ENCRYPTED]);
    body[field] = encryptValue(v[ENCRYPTED], ek, { author, kind: record.kind, field }, random?.(field));
    body[keyField(t)] = keySlot(ek);
    named.add(keyField(t));
  }
  for (const [field, t] of Object.entries(d.fields)) {
    if ((t.type !== 'encrypted' && t.type !== 'sealed') || typeof record.body[field] !== 'string') continue;
    const name = keyField(t);
    if (named.has(name) && body[name] !== record.body[name]) fail('invalid', `body.${field}: sealed to another key than body.${name} now names`);
  }
  return { ...record, body };
}

/** What a signer opens fields with: an encryption key's decapsulation key, by the CID records name it by (06 §1), if it has it. */
export type DecapsulationKeys = (key: string) => Uint8Array | undefined;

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
export function decryptRecord<T extends Plain>(record: T, lookup: KindLookup, identity: string, secrets: DecapsulationKeys): Decrypted<T> {
  const d = lookup(record.kind) ?? fail('unsupported', `no definition of ${record.kind}`);
  const body: Record<string, unknown> = { ...record.body };
  const kinds = new Set<string>();
  const secretOf = (key: string, field: string) => secrets(key) ?? fail('unsupported', `body.${field}: sealed to an encryption key this signer doesn't have`);
  for (const [field, t] of Object.entries(d.fields)) {
    if (!Object.hasOwn(body, field)) continue;
    const v = record.body[field];
    if (t.type === 'encrypted' && record.author === identity) {
      const key = record.body[keyField(t)] as string;
      const value = decryptValue(secretOf(key, field), { author: identity, kind: record.kind, field, key }, v);
      checkPlain(d, field, value);
      body[field] = { [ENCRYPTED]: value };
      kinds.add(record.kind);
    } else if (t.type === 'sealed') {
      const { to, key, kind } = sealedAt(t, record.body);
      if (to !== identity) continue;
      const inner = openRecord(secretOf(key, field), { kind: record.kind, field, to, key }, v, lookup, kind);
      body[field] = { [ENCRYPTED]: inner };
      kinds.add(inner.kind);
    }
  }
  if (kinds.size === 0) fail('invalid', 'nothing in it is for the identity to open');
  return { record: { ...record, body }, kinds: [...kinds] };
}

// A record before it's signed: what a signer is asked to sign (13 §3.3), made
// from its body by the rules of its kind. The sign tool uses it in the browser,
// and the build to check its templates (templates.ts).

import { formatAddress } from '../../ref/src/address.ts';
import { AnkhError, b32, byteLength, cidOf, isObject, timestamp } from '../../ref/src/codec.ts';
import { encryptRecord } from '../../ref/src/encrypted.ts';
import { ALL_DEFINITIONS, type Definition, isRootSigned, kindOf, kinds, slotFrom, SPACE_KIND } from '../../ref/src/kinds.ts';
import { type AnkhRecord, type Body, checkRecord, deletedTargets } from '../../ref/src/record.ts';

/** How a record of a kind gets its slot: it has none, it's made from the body, it's always empty, it's random, or it's for the author to say. */
export type SlotIs = 'none' | 'derived' | 'empty' | 'random' | 'given';

export function slotIs(d: Definition): SlotIs {
  if (!d.slot) return 'none';
  if (d.slot.from) return 'derived';
  if (d.slot.max === 0) return 'empty';
  // What posts and others at random slots take (kinds/design.md#storage-and-slots).
  return d.slot.type === 'string' && d.slot.max === 128 ? 'random' : 'given';
}

export const randomSlot = () => b32.encode(crypto.getRandomValues(new Uint8Array(10))).slice(0, 13);

/** The fields of a kind that only their author can read (03 §5.19). */
export const encryptedFields = (d: Definition) => Object.entries(d.body.fields).flatMap(([name, t]) => (t.type === 'encrypted' ? [name] : []));

export interface DraftOf {
  author: string;
  /** The kind's name in this repository. */
  kind: string;
  slot?: string;
  space?: string;
  /** With encrypted fields as they are before they're encrypted. */
  body: unknown;
  now: number;
  /** The author's encryption key, for a kind with encrypted fields. */
  encryptionKey?: string;
}

export interface Draft {
  template: Omit<AnkhRecord, 'id' | 'sig' | 'author' | 'key'>;
  /** What a signer needs with it (13 §2.3), and a relay (07 §2). */
  definitions: Definition[];
  /** How many records and addresses publishing it deletes. */
  deletes: number;
  bytes: number;
}

/** A week: how long a record lasts whose kind makes it expire, but doesn't say when. */
const WEEK = 7 * 24 * 60 * 60;

/** Throws an `AnkhError` that says what's wrong, if it would be no valid record. */
export function draft({ author, kind, slot, space, body, now, encryptionKey }: DraftOf): Draft {
  const d = ALL_DEFINITIONS[kind];
  if (!d) throw new AnkhError('invalid', `no kind ${kind}`);
  if (isRootSigned(d)) throw new AnkhError('invalid', `only the root signs records of kind ${kind}`);
  if (!isObject(body)) throw new AnkhError('invalid', 'body must be an object');
  const id = kindOf(d);
  const secret = encryptedFields(d).filter((f) => Object.hasOwn(body, f));
  let made: { kind: string; slot?: string; body: Record<string, unknown> } = { kind: id, body };
  if (secret.length > 0) {
    if (encryptionKey === undefined) throw new AnkhError('invalid', `${secret.join(', ')}: needs the author's encryption key`);
    const rest = Object.fromEntries(Object.entries(body).filter(([f]) => !secret.includes(f)));
    made = encryptRecord({ kind: id, body: rest }, Object.fromEntries(secret.map((f) => [f, body[f]])), d, author, encryptionKey);
  }
  const time = timestamp(now);
  const how = slotIs(d);
  const at = { none: undefined, derived: slotFrom(d, { author, space, body: made.body }), empty: '', random: slot, given: slot }[how];
  const fields = {
    kind: id,
    published: time,
    ...(how === 'none' ? {} : { updated: time, slot: made.slot ?? at ?? '' }),
    // A space is in itself (12 §1).
    ...(id === SPACE_KIND ? { space: formatAddress(author, id, slot ?? '') } : space ? { space } : {}),
    ...(d.expires === 'required' ? { expires: timestamp(now + 1000 * Math.min(d.maxLifetime ?? WEEK, WEEK)) } : {}),
    body: made.body as Body,
  };
  // As a signer checks it before it signs: any key's name will do.
  const whole = { ...fields, author, key: cidOf({}) };
  const used = new Map<string, Definition>();
  const lookup = kinds();
  const record = checkRecord({ ...whole, id: cidOf(whole), sig: '' }, (k) => {
    const found = lookup(k);
    if (found) used.set(k, found);
    return found;
  });
  const deleted = deletedTargets(record, d);
  return { template: fields, definitions: [...used.values()], deletes: deleted.ids.length + deleted.addresses.length + deleted.identities.length, bytes: byteLength(record) + 888 };
}

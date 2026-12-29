// 02 Records: the envelope and its body, checking a record against its kind,
// the rules of the kinds relays act on, and building records and key records.

import { formatAddress, formatRecordUri, MAX_SLOT_LENGTH, parseAddress, parseSpace } from './address.ts';
import { CONTEXT, isIdentity, isWellFormedIdentity, isWellFormedKey, keySlot, NOBODY, rootOf, type RootSigner, type Signer } from './algs.ts';
import { AnkhError, byteLength, cidOf, describeCid, expectTimestamp, fail, isCid, isObject, isTimestamp, isWellFormedCid } from './codec.ts';
import {
  checkValue,
  FIELD_NAME,
  standardKinds,
  DELETION_KIND,
  deletersOf,
  identitiesAt,
  indexedBody,
  indexOf,
  isDeletable,
  isOfSpace,
  isPublicOnly,
  isRootSigned,
  isUrl,
  KEY_KIND,
  MAX_INDEXED_VALUES,
  MEMBER_KIND,
  slotFrom,
  SPACE_KIND,
  namedToDelete,
  type Definition,
  type KindLookup,
  type Named,
} from './kinds.ts';
import type { Filter } from './query.ts';
import { checkProofs, withWork, type Bits, type Proofs } from './work.ts';

/** A body value (02 §3): no null, no floats. */
export type Value = string | number | boolean | Value[] | Body;
export interface Body {
  [field: string]: Value;
}

/**
 * A record (02 §2). A regular record has no `updated` or `slot`; an
 * addressable record has both.
 */
export interface AnkhRecord {
  id: string;
  author: string;
  /**
   * The key that made `sig`, as the CID that names it (02 §2.3, 01 §4): the slot of the key
   * record issuing a signing key, or in a record of a kind with `key` `root`, D of the author's root.
   * `null` in a record by nobody, which isn't signed (02 §6).
   */
  key: string | null;
  /** The CID of the kind's definition (03 §2). */
  kind: string;
  /** When the record was made; for an addressable record, when its address was first published. */
  published: string;
  /** When this version was made. Addressable records only. */
  updated?: string;
  /** Which instance of the kind. Addressable records only. */
  slot?: string;
  /** The space the record is in, as its space record's address (12 §2). Absent on a public record. */
  space?: string;
  /** When it stops being valid (02 §2.9). */
  expires?: string;
  /** The app that made this version, by its address, as it claims (02 §2.10). Never in a record by nobody. */
  client?: string;
  /** The URI of what this record is a copy of, as it claims (02 §2.11). Never in a record by nobody. */
  source?: string;
  /** Proofs of work done on the record, by algorithm (02 §7). Neither `id` nor `sig` covers them, so anyone may change them. */
  work?: Proofs;
  body: Body;
  /** `null` in a record by nobody (02 §6). */
  sig: string | null;
}

/** An addressable record (04 §1). */
export type AddressableRecord = AnkhRecord & { updated: string; slot: string };

/** A signed record: one by anybody but nobody (02 §6). */
export type SignedRecord = AnkhRecord & { key: string; sig: string };

/** Is this record signed, by anybody but nobody (02 §6)? */
export function isSigned<T extends Pick<AnkhRecord, 'author'>>(e: T): e is T & { key: string; sig: string } {
  return e.author !== NOBODY;
}

export const MEMBERS = ['id', 'author', 'key', 'kind', 'published', 'updated', 'slot', 'space', 'expires', 'client', 'source', 'work', 'body', 'sig'];
const REQUIRED = ['id', 'author', 'key', 'kind', 'published', 'body', 'sig'];
/** The members of a record other than its body, which queries name directly (08 §2). */
export const HEADER = MEMBERS.filter((m) => m !== 'body');

export const MAX_BODY_DEPTH = 8;
/** 02 §2.11: the most characters of a `source`. */
export const MAX_SOURCE_LENGTH = 2048;

/** Why a key is revoked (01 §7). One no longer used isn't: its `until` has passed. */
export type Revocation = 'compromised';

/** Is this record addressable: does it have a slot (02 §2)? */
export function isAddressable(e: Pick<AnkhRecord, 'slot'>): e is AddressableRecord {
  return e.slot !== undefined;
}

/** 02 §2.7: a record's time, `updated` in an addressable record and `published` in a regular one. */
export function timeOf(e: Pick<AnkhRecord, 'published' | 'updated'>): string {
  return e.updated ?? e.published;
}

/** The address of an addressable record (04 §1): in its space, if it's in one (12 §2). */
export function addressOf(e: Pick<AnkhRecord, 'author' | 'kind' | 'slot' | 'space'>): string {
  if (e.slot === undefined) fail('invalid', 'a regular record has no address');
  return formatAddress(e.author, e.kind, e.slot, e.space);
}

/**
 * 02 §5.1, 02 §5.2: a record's URI, by which other records refer to it: its
 * address if it's addressable, else `ankh:<author>/<id>`, in its space if
 * it's in one.
 */
export function uriOf(e: Pick<AnkhRecord, 'author' | 'kind' | 'slot' | 'space' | 'id'>): string {
  return e.slot !== undefined ? addressOf(e) : formatRecordUri(e.author, e.id, e.space);
}

/**
 * kinds/fields.md#references, kinds/fields.md: what a record says of one it refers to, in `refs`: its URI,
 * the id of the version seen, and relays as hints of where to find it.
 */
export function refOf(e: Pick<AnkhRecord, 'author' | 'kind' | 'slot' | 'space' | 'id'>, relays?: string[]): Body {
  const r: Body = { uri: uriOf(e), id: e.id };
  if (relays !== undefined) r.relays = relays;
  return r;
}

/**
 * 02 §3: check a body's values and depth. Its member names and types are
 * its definition's to check (03 §8.1): every name a definition gives is a
 * member name, and only a `filter` holds others, its operators and paths.
 */
export function checkBody(x: unknown, path: string, depth: number): void {
  if (depth > MAX_BODY_DEPTH) fail('invalid', `${path}: more than ${MAX_BODY_DEPTH} levels of nesting`);
  if (typeof x === 'string' || typeof x === 'boolean') return;
  if (typeof x === 'number') return; // integers only, checked by the canonical form (05 §1)
  if (x === null) fail('invalid', `${path}: null is not allowed in a body`);
  if (Array.isArray(x)) {
    x.forEach((v, i) => checkBody(v, `${path}[${i}]`, depth + 1));
    return;
  }
  if (isObject(x)) {
    for (const [k, v] of Object.entries(x)) checkBody(v, `${path}.${k}`, depth + 1);
    return;
  }
  fail('invalid', `${path}: not a body value`);
}

/** The values at a dotted path in a body, reaching into arrays of objects on the way. */
export function valuesAt(body: unknown, path: string): unknown[] {
  let current: unknown[] = [body];
  for (const s of path.split('.')) {
    const next: unknown[] = [];
    for (const v of current) {
      for (const o of Array.isArray(v) ? v : [v]) {
        if (isObject(o) && Object.hasOwn(o, s)) next.push(o[s]);
      }
    }
    current = next;
  }
  return current;
}

/** 03 §7.6: the distinct values a record indexes `exact` or `prefix`, at most 256. */
function checkIndexedValues(e: AnkhRecord, d: Definition): void {
  const counted = new Set<string>();
  // What the kind's types name, as relays index it (§5.4).
  const body = indexedBody(e.body, d);
  for (const [path, modes] of indexOf(d)) {
    if (!modes.includes('exact') && !modes.includes('prefix')) continue;
    for (const v of valuesAt(body, path)) for (const l of Array.isArray(v) ? v : [v]) counted.add(JSON.stringify([path, l]));
  }
  if (counted.size > MAX_INDEXED_VALUES) fail('invalid', `body: more than ${MAX_INDEXED_VALUES} values indexed exact or prefix`);
}

/** 03 §8.1: does a record follow its kind's definition? Throws `invalid:` if not. */
export function checkAgainstKind(e: AnkhRecord, d: Definition): void {
  const addressable = isAddressable(e);
  if (d.slot !== undefined && !addressable) fail('invalid', `kind ${d.name} is addressable, so its records have slot and updated`);
  if (d.slot === undefined && addressable) fail('invalid', `kind ${d.name} is regular, so its records have no slot or updated`);
  // A record is by nobody exactly when its kind says so (02 §6).
  if (d.key === 'null' && e.author !== NOBODY) fail('invalid', `records of kind ${d.name} are by nobody: their author is ${NOBODY}`);
  if (d.key !== 'null' && e.author === NOBODY) fail('invalid', `only records of kinds with key null are by ${NOBODY}`);
  // A record names its author's root exactly when its kind says so (03 §3.11).
  if (isSigned(e)) {
    const byRoot = namesRoot(e);
    if (isRootSigned(d) && !byRoot) fail('invalid', `records of kind ${d.name} are signed by the author's root, so their key is the CID that names it`);
    if (!isRootSigned(d) && byRoot) fail('invalid', `records of kind ${d.name} are signed by a signing key, not the root`);
  }
  checkSpaceOf(e, d);
  if (addressable) checkValue(d.slot!, e.slot, 'slot', d.types);
  const expires = d.expires ?? 'optional';
  if (expires === 'forbidden' && e.expires !== undefined) fail('invalid', `records of kind ${d.name} cannot expire`);
  if (expires === 'required' && e.expires === undefined) fail('invalid', `records of kind ${d.name} must have expires`);
  if (d.maxLifetime !== undefined && e.expires !== undefined && Date.parse(e.expires) - Date.parse(timeOf(e)) > d.maxLifetime * 1000) {
    fail('invalid', `expires is more than ${d.maxLifetime} seconds after the record's time`);
  }
  checkValue(d.body, e.body, 'body', d.types);
  // After the body, so that a slot is checked against fields of the right types.
  const from = slotFrom(d, e);
  if (addressable && from !== undefined && e.slot !== from) fail('invalid', `slot must be the CID of the record's ${d.slot!.from!.join(', ')}`);
  checkIndexedValues(e, d);
}

/** 12 §2: the rules for a record's space that its kind decides. */
function checkSpaceOf(e: AnkhRecord, d: Definition): void {
  if (e.space !== undefined) {
    // Nobody has a role in a space.
    if (!isSigned(e)) fail('invalid', `a record by ${NOBODY} is never in a space`);
    if (isPublicOnly(e.kind)) fail('invalid', `records of kind ${d.name} are never in a space`);
  } else if (isOfSpace(e.kind)) {
    fail('invalid', `records of kind ${d.name} are in a space`);
  }
  if (e.kind === SPACE_KIND && e.space !== formatAddress(e.author, e.kind, e.slot!)) fail('invalid', 'a space record is in itself: its space is its own address');
  if (e.kind === MEMBER_KIND && e.author !== parseSpace(e.space)?.owner) fail('invalid', 'member records are authored by their space\'s owner');
}

/** Does a record name its author's root as the key that signed it (03 §3.11)? Assumes its envelope has been checked. */
export function namesRoot(e: Pick<AnkhRecord, 'author' | 'key'>): boolean {
  return e.author !== NOBODY && e.key === keySlot(e.author, rootOf(e.author)!);
}

/** What a record deletes (04 §5): records by id, addresses, and identities' records, each named once. */
export interface Deleted {
  ids: string[];
  addresses: string[];
  identities: string[];
}

/** What a record deletes: what its kind's fields with `deletes` name (04 §5). Assumes it passed checkRecord. */
export function deletedTargets(e: Pick<AnkhRecord, 'body'>, d: Definition): Deleted {
  const named = namedToDelete(d, e.body);
  const of = (type: Named['type']) => [...new Set(named.filter((t) => t.type === type).map((t) => t.value))];
  return { ids: of('id'), addresses: of('address'), identities: of('identity') };
}

/**
 * 03 §6.2: the addresses a record deletes are in its space, and outside spaces
 * it deletes no identity's records but its author's, and only if the root signed it. An id's space is checked
 * once its record is known, by whoever acts on it. Whether
 * the author may name others' records in a space is the store's to decide,
 * from the roles it holds. What an address's kind allows takes its
 * definition, so naming an address of a kind the verifier doesn't know is
 * unresolved (`kind-missing`).
 */
function checkDeletes(x: AnkhRecord, d: Definition, lookup: KindLookup): void {
  for (const { value, type } of namedToDelete(d, x.body)) {
    if (type === 'identity' && x.space === undefined) {
      if (value !== x.author) fail('invalid', `${value}: outside spaces, a record deletes only its author's records`);
      if (!isRootSigned(d)) fail('invalid', `${value}: outside spaces, only a record that the root signs deletes all of an identity's`);
    }
    if (type !== 'address') continue;
    const a = parseAddress(value)!;
    if (a.space !== x.space) fail('invalid', `${value}: must be in the same space as the record`);
    const t = lookupAddressed(a.kind, lookup);
    if (!isDeletable(t)) fail('invalid', `${value}: records of kind ${t.name} can't be deleted`);
    // An address is for those its kind's `deleters` name to delete, or in a space, its owner and moderators (04 §5).
    if (mayDeleteAddress(x.author, a, t)) continue;
    if (x.space === undefined) fail('invalid', `${value}: outside spaces, must be one its author may delete`);
    // A moderator's reach in a space never covers what only the owner writes (12 §4).
    if (isOfSpace(a.kind) && a.author !== x.author) fail('invalid', `${value}: only the owner names others' records of kind ${t.name}`);
  }
}

/** 04 §5: may `who` delete an address, by the `deleters` of its kind, which name only what every version of it has, its author and slot? */
function mayDeleteAddress(who: string, a: { author: string; slot: string }, d: Definition): boolean {
  return identitiesAt(deletersOf(d), { author: a.author, slot: a.slot, body: {} }).includes(who);
}

/**
 * 12 §4: does a record delete others' addresses or all their records, so that its author must be
 * the space's owner or a moderator?
 */
export function namesOthers(x: AnkhRecord, d: Definition, lookup: KindLookup): boolean {
  return namedToDelete(d, x.body).some(({ value, type }) => {
    if (type === 'id') return false;
    if (type === 'identity') return value !== x.author;
    const a = parseAddress(value)!;
    return !mayDeleteAddress(x.author, a, lookupAddressed(a.kind, lookup));
  });
}

/**
 * The definition of the kind of an address a deletion names, which
 * says whether it is deletable (04 §5): `kind-missing` if the verifier lacks
 * it, and `unsupported` for a kind of a CID this version doesn't support
 * (02 §8), whose definition it couldn't check.
 */
function lookupAddressed(kind: string, lookup: KindLookup): Definition {
  if (!isCid(kind)) fail('unsupported', 'an address of a kind whose CID this version doesn\'t support: ' + kind);
  const d = lookup(kind);
  if (!d) throw new KindMissing(kind);
  return d;
}

/** 12 §2: the rules for `space` that need no definition. */
function checkSpace(x: Record<string, unknown>): void {
  if ('space' in x) {
    const space = parseSpace(x.space);
    if (!space) {
      const a = parseAddress(x.space);
      // A space whose kind may be a later version's `space` (02 §5.1).
      if (a && a.space === undefined && !isCid(a.kind)) fail('unsupported', `space: this version doesn't support CIDs of ${describeCid(a.kind)}`);
      fail('invalid', 'space must be the address of a space record');
    }
    if (space.owner === NOBODY) fail('invalid', 'space: nobody owns a space');
    if (!isIdentity(space.owner)) fail('unsupported', `space: this version doesn't support the identity ${space.owner}`);
  }
}

/** A record's id (02 §2.1): the CID of all of it but `id`, `work` and `sig`. */
export function idOf(x: object): string {
  return cidOf(x as Record<string, unknown>, 'id', 'work', 'sig');
}

/** A record's size (02 §4.4), its `meta.bytes`: that of its canonical form without `work`, which may differ from relay to relay. */
export function sizeOf(x: object): number {
  const { work: _, ...rest } = x as { work?: unknown };
  return byteLength(rest);
}

/** The signing key a key record issues. Assumes the record passed checkRecord. */
export function issuedKey(e: Pick<AnkhRecord, 'body'>): string {
  return e.body.publicKey as string;
}

/** A key record's revocation, if it has one. Assumes the record passed checkRecord. */
export function revocationOf(e: Pick<AnkhRecord, 'body'>): Revocation | undefined {
  return e.body.revoked as Revocation | undefined;
}

/** A key record's `until`, if it has one. Assumes the record passed checkRecord. */
export function untilOf(e: Pick<AnkhRecord, 'body'>): string | undefined {
  return e.body.until as string | undefined;
}

/** The filters a key record's `allow` limits its key to (01 §4.1), if any. Assumes the record passed checkRecord. */
export function allowOf(e: Pick<AnkhRecord, 'body'>): Filter[] | undefined {
  return e.body.allow as Filter[] | undefined;
}

export { keySlot };

/**
 * A signing key limited by `allow` (01 §4.1): the same key, named in records
 * by the slot of the key record that limits it.
 */
export function limitedSigner(signer: Signer, allow: Filter[]): Signer {
  return { key: signer.key, allow, sign: (cid, context) => signer.sign(cid, context) };
}

/**
 * 02 §8: a member that a later version may have added is `unsupported`, not `invalid`. What it means,
 * and whether the id covers it, can't be known, so this goes before the id is checked.
 * `meta` is a relay's and never a record's, and a name in no form for one is nobody's.
 */
export function checkMembers(x: Record<string, unknown>, known: readonly string[], what: string): void {
  for (const k of Object.keys(x)) {
    if (known.includes(k)) continue;
    if (k === 'meta') fail('invalid', `${what}: meta is no part of a record`);
    if (!FIELD_NAME.test(k)) fail('invalid', `${what}: unknown member ${k}`);
    fail('unsupported', `${what}: this version doesn't support the member ${k}`);
  }
}

/**
 * Check a record's envelope and id (02 §2): its members, their forms, regular
 * or addressable, and the body's names and depth. Does not need its kind.
 */
export function checkEnvelope(x: unknown): AnkhRecord {
  if (!isObject(x)) fail('invalid', 'record must be an object');
  // Without what every record has, it's none. With more, it may be a later version's.
  for (const m of REQUIRED) if (!(m in x)) fail('invalid', `record: missing ${m}`);
  checkMembers(x, MEMBERS, 'record');
  // A record by nobody has no key or signature, so both are null, and nothing else's are (02 §2, §6).
  const nobody = x.author === NOBODY;
  if (nobody && (x.key !== null || x.sig !== null)) fail('invalid', `a record by ${NOBODY} has null key and sig`);
  if (!nobody && (x.key === null || x.sig === null)) fail('invalid', `only a record by ${NOBODY} has a null key or sig`);
  // Forms a later version may add are unsupported, not invalid (02 §8): the record may be valid, but this version can't check it.
  if (!nobody && !isIdentity(x.author)) {
    if (isWellFormedIdentity(x.author)) fail('unsupported', `this version doesn't support the identity ${x.author}: it supports did:key identities of SLH-DSA-SHA2-128s keys`);
    fail('invalid', 'author must be an identity: the did:key of an SLH-DSA-SHA2-128s key');
  }
  checkSupportedCid(x.kind, 'kind', 'a CID: the id of its definition');
  if (!nobody) {
    checkSupportedCid(x.key, 'key', 'the CID that names the key that signed it');
  }
  const published = expectTimestamp(x.published, 'published');
  const addressable = 'slot' in x || 'updated' in x;
  let time = published;
  if (addressable) {
    if (!('slot' in x) || !('updated' in x)) fail('invalid', 'an addressable record has both slot and updated, and a regular record neither');
    time = expectTimestamp(x.updated, 'updated');
    if (time < published) fail('invalid', 'updated cannot be earlier than published');
    if (typeof x.slot !== 'string' || [...x.slot].length > MAX_SLOT_LENGTH) {
      fail('invalid', `slot must be a string of at most ${MAX_SLOT_LENGTH} characters`);
    }
  }
  if ('expires' in x) {
    if (!isTimestamp(x.expires) || x.expires <= time) fail('invalid', 'expires must be a timestamp later than the record\'s time');
  }
  checkSpace(x);
  if ('client' in x) {
    // Only its form: what's there may be missing, or of a form a later version adds (02 §8).
    if (nobody) fail('invalid', `a record by ${NOBODY} has no client`);
    if (!parseAddress(x.client)) fail('invalid', 'client must be the address of a record about the app');
  }
  if ('source' in x) {
    if (nobody) fail('invalid', `a record by ${NOBODY} has no source`);
    if (!isUrl(x.source) || [...x.source].length > MAX_SOURCE_LENGTH) fail('invalid', `source must be a URI of at most ${MAX_SOURCE_LENGTH} characters, in its one form`);
  }
  if ('work' in x) checkProofs(x.work);
  if (!isObject(x.body)) fail('invalid', 'body must be an object');
  checkBody(x.body, 'body', 1);
  if (!nobody && typeof x.sig !== 'string') fail('invalid', 'sig must be a string');
  checkSupportedCid(x.id, 'id', 'the CID of the record');
  if (x.id !== idOf(x)) fail('invalid', 'wrong id');
  return x as unknown as AnkhRecord;
}

/**
 * One of a record's own CIDs (02 §8): one this version supports, or else
 * `unsupported:` for a well-formed CID, of another codec or hash function
 * (05 §2), and `invalid:` for anything else.
 */
function checkSupportedCid(v: unknown, member: string, what: string): void {
  if (isCid(v)) return;
  if (isWellFormedCid(v)) fail('unsupported', `${member}: this version doesn't support CIDs of ${describeCid(v)}`);
  fail('invalid', `${member} must be ${what}`);
}

/**
 * Check a record's structure and id (02 §2), that it follows its kind's
 * definition (03 §8.1), and the rules of the kinds relays act on (03 §9). Does not
 * check signatures. Throws `kind-missing:` if `lookup` has no definition for
 * its kind, and `invalid:` if the record is invalid.
 */
export function checkRecord(x: unknown, lookup: KindLookup = standardKinds): AnkhRecord {
  const e = checkEnvelope(x);
  const d = lookup(e.kind);
  if (!d) throw new KindMissing(e.kind);
  checkAgainstKind(e, d);
  checkDeletes(e, d, lookup);
  return e;
}

/** Thrown when the verifier has no definition for a record's kind (02 §8). */
export class KindMissing extends AnkhError {
  readonly kind: string;
  constructor(kind: string) {
    super('kind-missing', `need the definition of ${kind}`);
    this.kind = kind;
  }
}

function build(fields: Record<string, unknown>, signer: Signer | undefined, bits: Bits = {}): AnkhRecord {
  for (const k of Object.keys(fields)) if (fields[k] === undefined) delete fields[k];
  const id = idOf(fields);
  return withWork({ id, ...fields, sig: signer ? signer.sign(id, CONTEXT.record) : null } as AnkhRecord, bits);
}

/**
 * A record by nobody (02 §6), of a kind with `key` `null`: regular,
 * made at `published`, its key and sig null. With `bits`, it does at least
 * that much work on it (02 §7).
 */
export function createNobodyRecord(o: { kind: string; published: string; expires?: string; work?: Proofs; bits?: Bits; body?: Body }): AnkhRecord {
  return build({ author: NOBODY, key: null, kind: o.kind, published: o.published, expires: o.expires, work: o.work, body: o.body ?? {} }, undefined, o.bits);
}

/**
 * A record signed by a signing key the author issued, or for a kind with
 * `key` `root` (03 §3.11), its root (02 §2). With `slot`
 * it is addressable: `updated` is when this version is made, and
 * `published` defaults to it, as on an address's first version. Without, it is regular,
 * made at `published`. With `bits`, it does at least that much work on it
 * (02 §7); or `work` gives proofs.
 */
export function createRecord(o: {
  author: string;
  signer: Signer;
  kind: string;
  published?: string;
  updated?: string;
  slot?: string;
  space?: string;
  expires?: string;
  client?: string;
  source?: string;
  work?: Proofs;
  bits?: Bits;
  body?: Body;
}): AnkhRecord {
  const addressable = o.slot !== undefined;
  if (!addressable && o.updated !== undefined) fail('invalid', 'a regular record has no updated');
  if (addressable && o.updated === undefined) fail('invalid', 'an addressable record needs updated');
  const published = o.published ?? o.updated;
  if (published === undefined) fail('invalid', 'a regular record needs published');
  return build(
    {
      author: o.author,
      key: keySlot(o.author, o.signer.key, o.signer.allow),
      kind: o.kind,
      published,
      updated: o.updated,
      slot: o.slot,
      space: o.space,
      expires: o.expires,
      client: o.client,
      source: o.source,
      work: o.work,
      body: o.body ?? {},
    },
    o.signer,
    o.bits,
  );
}

/** A key record (01 §4), signed by the root. */
export function createKeyRecord(o: {
  root: RootSigner;
  /** The signing key it issues, as its `publicKey` holds it (05 §5). */
  key: string;
  published?: string;
  updated: string;
  revoked?: Revocation;
  until?: string;
  /** What the key may sign (01 §4.1); every version of its key record has the same. */
  allow?: Filter[];
  /** Work to do on it, as a relay may ask of a new identity's (10 §3). */
  bits?: Bits;
}): AnkhRecord {
  const body: Body = { publicKey: o.key };
  if (o.allow !== undefined) body.allow = o.allow as Body[];
  if (o.until !== undefined) body.until = o.until;
  if (o.revoked !== undefined) body.revoked = o.revoked;
  return build(
    {
      author: o.root.identity,
      key: keySlot(o.root.identity, o.root.key),
      kind: KEY_KIND,
      published: o.published ?? o.updated,
      updated: o.updated,
      slot: keySlot(o.root.identity, o.key, o.allow),
      body,
    },
    o.root,
    o.bits,
  );
}

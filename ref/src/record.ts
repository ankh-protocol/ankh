// 04 Records: the envelope and its body, checking a record against its kind,
// the rules of the kinds relays act on, and building records and key records.

import { formatAddress, formatRecordUri, MAX_SLOT_LENGTH, parseAddress, parseSpace } from './address.ts';
import { CONTEXT, isIdentity, isWellFormedIdentity, isWellFormedKey, keySlot, NOBODY, rootOf, type RootSigner, type Signer } from './algs.ts';
import { AnkhError, cidOf, describeCid, expectMembers, expectTimestamp, fail, isCid, isObject, isTimestamp, isWellFormedCid } from './codec.ts';
import {
  checkValue,
  standardKinds,
  DELETION_KIND,
  deletersOf,
  identitiesAt,
  indexedBody,
  indexOf,
  isDeletable,
  isOwnerOnly,
  KEY_KIND,
  MAX_INDEXED_VALUES,
  slotFrom,
  targetsOf,
  type Definition,
  type KindLookup,
  type Named,
} from './kinds.ts';
import type { Filter } from './query.ts';
import { isNonce, mine } from './work.ts';

/** A body value (04 §1.1): no null, no floats. */
export type Value = string | number | boolean | Value[] | Body;
export interface Body {
  [field: string]: Value;
}

/**
 * A record (04 §1). A regular record has no `updated`, `slot` or `prev`; an
 * addressable record has `updated` and `slot`, and may have `prev`.
 */
export interface AnkhRecord {
  id: string;
  author: string;
  /**
   * The key that made `sig`, as the CID that names it (04 §1, 03 §1): the slot of the key
   * record issuing a signing key, or in a key record D of the author's root.
   * `null` in a record by nobody, which isn't signed (04 §1.4).
   */
  key: string | null;
  /** The CID of the kind's definition (04 §3.1). */
  kind: string;
  /** When the record was made; for an addressable record, when its address was first published. */
  published: string;
  /** When this version was made. Addressable records only. */
  updated?: string;
  /** Which instance of the kind. Addressable records only. */
  slot?: string;
  /** The space the record is in, as its space record's address (10 §2). Absent on a public record. */
  space?: string;
  /** The versions at the address its author had seen and this one replaces: the current one, and any others it takes in (04 §4.1). */
  prev?: string[];
  expires?: string;
  /** Varied to give the id work (04 §1.3). */
  nonce?: number;
  body: Body;
  /** `null` in a record by nobody (04 §1.4). */
  sig: string | null;
}

/** An addressable record (04 §4). */
export type AddressableRecord = AnkhRecord & { updated: string; slot: string };

/** A signed record: one by anybody but nobody (04 §1.4). */
export type SignedRecord = AnkhRecord & { key: string; sig: string };

/** Is this record signed, by anybody but nobody (04 §1.4)? */
export function isSigned<T extends Pick<AnkhRecord, 'author'>>(e: T): e is T & { key: string; sig: string } {
  return e.author !== NOBODY;
}

export const MEMBERS = ['id', 'author', 'key', 'kind', 'published', 'updated', 'slot', 'space', 'prev', 'expires', 'nonce', 'body', 'sig'];
const REQUIRED = ['id', 'author', 'key', 'kind', 'published', 'body', 'sig'];
/** The members of a record other than its body, which queries name directly (05 §2.2). */
export const HEADER = MEMBERS.filter((m) => m !== 'body');

export const MAX_BODY_DEPTH = 8;
/** 04 §1: the most versions one version may replace. */
export const MAX_PREV = 16;

/** Why a key is revoked (03 §4). One no longer used isn't: its `until` has passed. */
export type Revocation = 'compromised';

/** Is this record addressable: does it have a slot (04 §1)? */
export function isAddressable(e: Pick<AnkhRecord, 'slot'>): e is AddressableRecord {
  return e.slot !== undefined;
}

/** 04 §1: a record's time, `updated` in an addressable record and `published` in a regular one. */
export function timeOf(e: Pick<AnkhRecord, 'published' | 'updated'>): string {
  return e.updated ?? e.published;
}

/** The address of an addressable record (04 §4.1): in its space, if it's in one (10 §2). */
export function addressOf(e: Pick<AnkhRecord, 'author' | 'kind' | 'slot' | 'space'>): string {
  if (e.slot === undefined) fail('invalid', 'a regular record has no address');
  return formatAddress(e.author, e.kind, e.slot, e.space);
}

/**
 * 01 §8, 04 §4.3: a record's URI, by which other records refer to it: its
 * address if it's addressable, else `ankh:<author>/<id>`, in its space if
 * it's in one.
 */
export function uriOf(e: Pick<AnkhRecord, 'author' | 'kind' | 'slot' | 'space' | 'id'>): string {
  return e.slot !== undefined ? addressOf(e) : formatRecordUri(e.author, e.id, e.space);
}

/**
 * 04 §4.3, 08 §2: what a record says of one it refers to, in `refs`: its URI,
 * the id of the version seen, and relays as hints of where to find it.
 */
export function refOf(e: Pick<AnkhRecord, 'author' | 'kind' | 'slot' | 'space' | 'id'>, relays?: string[]): Body {
  const r: Body = { uri: uriOf(e), id: e.id };
  if (relays !== undefined) r.relays = relays;
  return r;
}

/**
 * 04 §1.1: check a body's values and depth. Its member names and types are
 * its definition's to check (04 §3.6): every name a definition gives is a
 * member name, and only a `filter` holds others, its operators and paths.
 */
export function checkBody(x: unknown, path: string, depth: number): void {
  if (depth > MAX_BODY_DEPTH) fail('invalid', `${path}: more than ${MAX_BODY_DEPTH} levels of nesting`);
  if (typeof x === 'string' || typeof x === 'boolean') return;
  if (typeof x === 'number') return; // integers only, checked by the canonical form (01 §1)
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

/** 04 §3.4: the distinct values a record indexes `exact` or `prefix`, at most 256. */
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

/** 04 §3.6: does a record follow its kind's definition? Throws `invalid:` if not. */
export function checkAgainstKind(e: AnkhRecord, d: Definition): void {
  const addressable = isAddressable(e);
  if (d.storage === 'addressable' && !addressable) fail('invalid', `kind ${d.name} is addressable, so its records have slot and updated`);
  if (d.storage === 'regular' && addressable) fail('invalid', `kind ${d.name} is regular, so its records have no slot, updated or prev`);
  const space = d.space ?? 'optional';
  if (space === 'forbidden' && e.space !== undefined) fail('invalid', `records of kind ${d.name} are never in a space`);
  if ((space === 'required' || space === 'self') && e.space === undefined) fail('invalid', `records of kind ${d.name} are in a space`);
  if (space === 'self' && addressable && e.space !== formatAddress(e.author, e.kind, e.slot)) fail('invalid', `a record of kind ${d.name} is in itself: its space is its own address`);
  // A record is by nobody exactly when its kind says so (04 §1.4).
  if (d.author === 'null' && e.author !== NOBODY) fail('invalid', `records of kind ${d.name} are by nobody: their author is ${NOBODY}`);
  if (d.author !== 'null' && e.author === NOBODY) fail('invalid', `only records of kinds with author null are by ${NOBODY}`);
  if (d.author === 'owner' && e.space !== undefined && e.author !== parseSpace(e.space)?.owner) fail('invalid', `records of kind ${d.name} are authored by their space's owner`);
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

/** What a record deletes (04 §6): records by id, addresses, and identities' records, each named once. */
export interface Deleted {
  ids: string[];
  addresses: string[];
  identities: string[];
}

/** What a record deletes: what its kind's fields with `deletes` name (04 §6). Assumes it passed checkRecord. */
export function deletedTargets(e: Pick<AnkhRecord, 'body'>, d: Definition): Deleted {
  const named = targetsOf(d, e.body).filter((t) => t.deletes);
  const of = (type: Named['type']) => [...new Set(named.filter((t) => t.type === type).map((t) => t.value))];
  return { ids: of('id'), addresses: of('address'), identities: of('identity') };
}

/**
 * 04 §3.3: the addresses in fields with `target` name what it allows, and
 * outside spaces a record deletes no identity's records but its author's. An id's
 * target is checked once its record is known, by whoever acts on it. Whether
 * the author may name others' records in a space is the store's to decide,
 * from the roles it holds. What an address's kind allows takes its
 * definition, so naming an address of a kind the verifier doesn't know is
 * unresolved (`kind-missing`).
 */
function checkTargets(x: AnkhRecord, d: Definition, lookup: KindLookup): void {
  for (const { value, type, target, deletes } of targetsOf(d, x.body)) {
    if (type === 'identity' && x.space === undefined && value !== x.author) fail('invalid', `${value}: outside spaces, a record deletes only its author's records`);
    if (type !== 'address') continue;
    const a = parseAddress(value)!;
    if (target.space === 'same' && a.space !== x.space) fail('invalid', `${value}: must be in the same space as the record`);
    if (target.author !== undefined && !identitiesAt(target.author, x).includes(a.author)) fail('invalid', `${value}: must be by one of the record's ${target.author.join(', ')}`);
    if (!deletes) continue;
    const t = lookupAddressed(a.kind, lookup);
    if (!isDeletable(t)) fail('invalid', `${value}: records of kind ${t.name} can't be deleted`);
    // An address is for those its kind's `deleters` name to delete, or in a space, its owner and moderators (04 §6).
    if (mayDeleteAddress(x.author, a, t)) continue;
    if (x.space === undefined) fail('invalid', `${value}: outside spaces, must be one its author may delete`);
    // A moderator's reach in a space never covers what only the owner writes (10 §4).
    if (isOwnerOnly(t) && a.author !== x.author) fail('invalid', `${value}: only the owner names records of kind ${t.name}`);
  }
}

/** 04 §6: may `who` delete an address, by the `deleters` of its kind, which name only what every version of it has, its author and slot? */
function mayDeleteAddress(who: string, a: { author: string; slot: string }, d: Definition): boolean {
  return identitiesAt(deletersOf(d), { author: a.author, slot: a.slot, body: {} }).includes(who);
}

/**
 * 10 §4: does a record delete others' addresses or all their records, so that its author must be
 * the space's owner or a moderator?
 */
export function namesOthers(x: AnkhRecord, d: Definition, lookup: KindLookup): boolean {
  return targetsOf(d, x.body).some(({ value, type, deletes }) => {
    if (!deletes || type === 'id') return false;
    if (type === 'identity') return value !== x.author;
    const a = parseAddress(value)!;
    return !mayDeleteAddress(x.author, a, lookupAddressed(a.kind, lookup));
  });
}

/**
 * The definition of the kind of an address a deletion names, which
 * says whether it is deletable (04 §6): `kind-missing` if the verifier lacks
 * it, and `unsupported` for a kind of a CID this version doesn't support
 * (04 §2), whose definition it couldn't check.
 */
function lookupAddressed(kind: string, lookup: KindLookup): Definition {
  if (!isCid(kind)) fail('unsupported', 'an address of a kind whose CID this version doesn\'t support: ' + kind);
  const d = lookup(kind);
  if (!d) throw new KindMissing(kind);
  return d;
}

/** 10 §2: the rules for `space` that need no definition. */
function checkSpace(x: Record<string, unknown>): void {
  if ('space' in x) {
    const space = parseSpace(x.space);
    if (!space) {
      const a = parseAddress(x.space);
      // A space whose kind may be a later version's `space` (01 §8).
      if (a && a.space === undefined && !isCid(a.kind)) fail('unsupported', `space: this version doesn't support CIDs of ${describeCid(a.kind)}`);
      fail('invalid', 'space must be the address of a space record');
    }
    if (space.owner === NOBODY) fail('invalid', 'space: nobody owns a space');
    if (!isIdentity(space.owner)) fail('unsupported', `space: this version doesn't support the identity ${space.owner}`);
  }
}

/** The signing key a key record issues. Assumes the record passed checkRecord. */
export function issuedKey(e: Pick<AnkhRecord, 'body'>): string {
  return e.body.publicKey as string;
}

/** A key record's revocation, if it has one. Assumes the record passed checkRecord. */
export function revocationOf(e: Pick<AnkhRecord, 'body'>): Revocation | undefined {
  return e.body.revoked as Revocation | undefined;
}

/** The record ids a key record endorses (03 §5). Assumes the record passed checkRecord. */
export function endorsedOf(e: Pick<AnkhRecord, 'body'>): string[] {
  return (e.body.endorsed as string[] | undefined) ?? [];
}

/** A key record's `until`, if it has one. Assumes the record passed checkRecord. */
export function untilOf(e: Pick<AnkhRecord, 'body'>): string | undefined {
  return e.body.until as string | undefined;
}

/** The filters a key record's `allow` limits its key to (03 §1.1), if any. Assumes the record passed checkRecord. */
export function allowOf(e: Pick<AnkhRecord, 'body'>): Filter[] | undefined {
  return e.body.allow as Filter[] | undefined;
}

export { keySlot };

/**
 * A signing key limited by `allow` (03 §1.1): the same key, named in records
 * by the slot of the key record that limits it.
 */
export function limitedSigner(signer: Signer, allow: Filter[]): Signer {
  return { key: signer.key, allow, sign: (cid, context) => signer.sign(cid, context) };
}

/**
 * Check a record's envelope and id (04 §1): its members, their forms, regular
 * or addressable, and the body's names and depth. Does not need its kind.
 */
export function checkEnvelope(x: unknown): AnkhRecord {
  if (!isObject(x)) fail('invalid', 'record must be an object');
  expectMembers(x, REQUIRED, MEMBERS.filter((m) => !REQUIRED.includes(m)), 'record');
  // A record by nobody has no key or signature, so both are null, and nothing else's are (04 §1, §1.4).
  const nobody = x.author === NOBODY;
  if (nobody && (x.key !== null || x.sig !== null)) fail('invalid', `a record by ${NOBODY} has null key and sig`);
  if (!nobody && (x.key === null || x.sig === null)) fail('invalid', `only a record by ${NOBODY} has a null key or sig`);
  // Forms a later version may add are unsupported, not invalid (04 §2): the record may be valid, but this version can't check it.
  if (!nobody && !isIdentity(x.author)) {
    if (isWellFormedIdentity(x.author)) fail('unsupported', `this version doesn't support the identity ${x.author}: it supports did:key identities of SLH-DSA-SHA2-128s keys`);
    fail('invalid', 'author must be an identity: the did:key of an SLH-DSA-SHA2-128s key');
  }
  checkSupportedCid(x.kind, 'kind', 'a CID: the id of its definition');
  if (!nobody) {
    checkSupportedCid(x.key, 'key', 'the CID that names the key that signed it');
    // A key record names the author's root, as any record names its key, and nothing else does (04 §2).
    const root = keySlot(x.author as string, rootOf(x.author as string)!);
    if (x.kind === KEY_KIND && x.key !== root) fail('invalid', 'a key record is signed by the author\'s root, so its key is the CID that names the root');
    if (x.kind !== KEY_KIND && x.key === root) fail('invalid', 'only a key record is signed by the root');
  }
  const published = expectTimestamp(x.published, 'published');
  const addressable = 'slot' in x || 'updated' in x || 'prev' in x;
  let time = published;
  if (addressable) {
    if (!('slot' in x) || !('updated' in x)) fail('invalid', 'an addressable record has both slot and updated, and a regular record neither');
    time = expectTimestamp(x.updated, 'updated');
    if (time < published) fail('invalid', 'updated cannot be earlier than published');
    if (typeof x.slot !== 'string' || [...x.slot].length > MAX_SLOT_LENGTH) {
      fail('invalid', `slot must be a string of at most ${MAX_SLOT_LENGTH} characters`);
    }
    if ('prev' in x) {
      const p = x.prev;
      if (!Array.isArray(p) || p.length === 0 || p.length > MAX_PREV) fail('invalid', `prev must be an array of 1 to ${MAX_PREV} record ids`);
      for (const v of p) checkSupportedCid(v, 'prev', 'an array of record ids');
      if (new Set(p).size !== p.length) fail('invalid', 'prev names each version once');
    }
  }
  if ('expires' in x) {
    if (!isTimestamp(x.expires) || x.expires <= time) fail('invalid', 'expires must be a timestamp later than the record\'s time');
  }
  checkSpace(x);
  if ('nonce' in x && !isNonce(x.nonce)) fail('invalid', 'nonce must be an integer from 0 to 2^53 - 1');
  if (!isObject(x.body)) fail('invalid', 'body must be an object');
  checkBody(x.body, 'body', 1);
  if (!nobody && typeof x.sig !== 'string') fail('invalid', 'sig must be a string');
  checkSupportedCid(x.id, 'id', 'the CID of the record');
  if (x.id !== cidOf(x, 'id', 'sig')) fail('invalid', 'wrong id');
  return x as unknown as AnkhRecord;
}

/**
 * One of a record's own CIDs (04 §2): one this version supports, or else
 * `unsupported:` for a well-formed CID, of another codec or hash function
 * (01 §2), and `invalid:` for anything else.
 */
function checkSupportedCid(v: unknown, member: string, what: string): void {
  if (isCid(v)) return;
  if (isWellFormedCid(v)) fail('unsupported', `${member}: this version doesn't support CIDs of ${describeCid(v)}`);
  fail('invalid', `${member} must be ${what}`);
}

/**
 * Check a record's structure and id (04 §1), that it follows its kind's
 * definition (04 §3.6), and the rules of the kinds relays act on (04 §3.7). Does not
 * check signatures. Throws `kind-missing:` if `lookup` has no definition for
 * its kind, and `invalid:` if the record is invalid.
 */
export function checkRecord(x: unknown, lookup: KindLookup = standardKinds): AnkhRecord {
  const e = checkEnvelope(x);
  const d = lookup(e.kind);
  if (!d) throw new KindMissing(e.kind);
  checkAgainstKind(e, d);
  checkTargets(e, d, lookup);
  return e;
}

/** Thrown when the verifier has no definition for a record's kind (04 §2). */
export class KindMissing extends AnkhError {
  readonly kind: string;
  constructor(kind: string) {
    super('kind-missing', `need the definition of ${kind}`);
    this.kind = kind;
  }
}

function build(fields: Record<string, unknown>, signer: Signer | undefined, work?: number): AnkhRecord {
  for (const k of Object.keys(fields)) if (fields[k] === undefined) delete fields[k];
  if (work !== undefined) fields.nonce = mine(fields, work).nonce;
  const id = cidOf(fields);
  return { id, ...fields, sig: signer ? signer.sign(id, CONTEXT.record) : null } as AnkhRecord;
}

/**
 * A record by nobody (04 §1.4), of a kind with `author` `null`: regular,
 * made at `published`, its key and sig null. With `work`, it finds a
 * `nonce` that gives the id at least that many bits of work (04 §1.3).
 */
export function createNobodyRecord(o: { kind: string; published: string; expires?: string; nonce?: number; work?: number; body?: Body }): AnkhRecord {
  return build({ author: NOBODY, key: null, kind: o.kind, published: o.published, expires: o.expires, nonce: o.nonce, body: o.body ?? {} }, undefined, o.work);
}

/**
 * A record signed by a signing key the author issued (04 §1). With `slot`
 * it is addressable: `updated` is when this version is made, and
 * `published` defaults to it, as on an address's first version. Without, it is regular,
 * made at `published`. With `work`, it finds a `nonce` that gives the id at
 * least that many bits of work before signing (04 §1.3); or `nonce` gives one.
 */
export function createRecord(o: {
  author: string;
  signer: Signer;
  kind: string;
  published?: string;
  updated?: string;
  slot?: string;
  space?: string;
  prev?: string[];
  expires?: string;
  nonce?: number;
  work?: number;
  body?: Body;
}): AnkhRecord {
  const addressable = o.slot !== undefined;
  if (!addressable && (o.updated !== undefined || o.prev !== undefined)) fail('invalid', 'a regular record has no updated or prev');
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
      prev: o.prev,
      expires: o.expires,
      nonce: o.nonce,
      body: o.body ?? {},
    },
    o.signer,
    o.work,
  );
}

/** A key record (03 §1), signed by the root. */
export function createKeyRecord(o: {
  root: RootSigner;
  /** The signing key it issues, as its `publicKey` holds it (01 §5). */
  key: string;
  published?: string;
  updated: string;
  /** The versions it replaces, to revoke or retire the key, or change its until or name. */
  prev?: string[];
  revoked?: Revocation;
  /** Ids of records signed with the key that the root vouches for (03 §5): all of them, as only the current version's count. */
  endorsed?: string[];
  until?: string;
  name?: string;
  content?: string;
  /** What the key may sign (03 §1.1); every version of its key record has the same. */
  allow?: Filter[];
  /** Bits of work to give it, as a relay may ask of a new identity's (05 §4.2). */
  work?: number;
}): AnkhRecord {
  const body: Body = { publicKey: o.key };
  if (o.allow !== undefined) body.allow = o.allow as Body[];
  if (o.name !== undefined) body.name = o.name;
  if (o.until !== undefined) body.until = o.until;
  if (o.revoked !== undefined) body.revoked = o.revoked;
  if (o.endorsed !== undefined) body.endorsed = o.endorsed;
  if (o.content !== undefined) body.content = o.content;
  return build(
    {
      author: o.root.identity,
      key: keySlot(o.root.identity, o.root.key),
      kind: KEY_KIND,
      published: o.published ?? o.updated,
      updated: o.updated,
      slot: keySlot(o.root.identity, o.key, o.allow),
      prev: o.prev,
      body,
    },
    o.root,
    o.work,
  );
}

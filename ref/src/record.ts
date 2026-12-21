// 04 Records: the envelope and its body, checking a record against its kind,
// the rules of the core kinds, and building records and key records.

import { formatAddress, MAX_SLOT_LENGTH, parseAddress, parseSpace } from './address.ts';
import { CONTEXT, isIdentity, isWellFormedIdentity, isWellFormedKey, keyCid, keyTypeName, parseKey, rootOf, type RootSigner, type Signer } from './algs.ts';
import { AnkhError, cidOf, cidPrefix, expectMembers, expectTimestamp, fail, isCid, isObject, isObjectCid, isTimestamp, isWellFormedCid, isWellFormedObjectCid } from './codec.ts';
import {
  checkValue,
  coreKinds,
  AUTH_KIND,
  DELETION_KIND,
  indexOf,
  isDeletable,
  KEY_KIND,
  MAX_INDEXED_VALUES,
  MEMBER_KIND,
  REMOVAL_KIND,
  SPACE_KIND,
  type Definition,
  type KindLookup,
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
 * addressable record has `updated` and `slot`, and `prev` on later versions.
 */
export interface AnkhRecord {
  id: string;
  author: string;
  /** The key that made `sig`: a signing key's key CID, or in a key record the author's root, as a did:key. */
  key: string;
  /** The CID of the kind's definition (04 §5.1). */
  kind: string;
  /** When the record was made; for an addressable record, when its address was first published. */
  published: string;
  /** When this version was made. Addressable records only. */
  updated?: string;
  /** Which instance of the kind. Addressable records only. */
  slot?: string;
  /** The space the record is in, as its space record's address (11 §2). Absent on a public record. */
  space?: string;
  /** The versions this one replaces: one for an edit, several for a merge (04 §6.1). */
  prev?: string[];
  expires?: string;
  /** Varied to give the id work (04 §1.3). */
  nonce?: number;
  body: Body;
  sig: string;
}

/** An addressable record (04 §6). */
export type AddressableRecord = AnkhRecord & { updated: string; slot: string };

export const MEMBERS = ['id', 'author', 'key', 'kind', 'published', 'updated', 'slot', 'space', 'prev', 'expires', 'nonce', 'body', 'sig'];
const REQUIRED = ['id', 'author', 'key', 'kind', 'published', 'body', 'sig'];
/** The members of a record other than its body, which queries name directly (05 §2.2). */
export const HEADER = MEMBERS.filter((m) => m !== 'body');

export const MAX_BODY_DEPTH = 8;
/** 04 §1: the most versions one version may replace. */
export const MAX_PREV = 16;

export type Revocation = 'retired' | 'compromised';

/** Is this record addressable: does it have a slot (04 §1)? */
export function isAddressable(e: Pick<AnkhRecord, 'slot'>): e is AddressableRecord {
  return e.slot !== undefined;
}

/** 04 §1: a record's time, `updated` in an addressable record and `published` in a regular one. */
export function timeOf(e: Pick<AnkhRecord, 'published' | 'updated'>): string {
  return e.updated ?? e.published;
}

/** The address of an addressable record (04 §6.1): in its space, if it's in one (11 §2). */
export function addressOf(e: Pick<AnkhRecord, 'author' | 'kind' | 'slot' | 'space'>): string {
  if (e.slot === undefined) fail('invalid', 'a regular record has no address');
  return formatAddress(e.author, e.kind, e.slot, e.space);
}

/**
 * 04 §6.3: a reference to a record: its author, kind and id, its slot if
 * it's addressable, so that the reference is to its address and pins this
 * version, and its space if it's in one. Relays are hints of where to find it.
 */
export function referenceTo(e: Pick<AnkhRecord, 'author' | 'kind' | 'slot' | 'space' | 'id'>, relays?: string[]): Body {
  const r: Body = { author: e.author, kind: e.kind, id: e.id };
  if (e.slot !== undefined) r.slot = e.slot;
  if (e.space !== undefined) r.space = e.space;
  if (relays !== undefined) r.relays = relays;
  return r;
}

/**
 * 04 §1.1: check a body's values and depth. Its member names and types are
 * its definition's to check (04 §5.6): every name a definition gives is a
 * member name, and only a `filter` holds others, its operators and paths.
 */
function checkBody(x: unknown, path: string, depth: number): void {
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

/** 04 §5.4: the distinct values a record indexes `exact` or `prefix`, at most 256. */
function checkIndexedValues(e: AnkhRecord, d: Definition): void {
  const counted = new Set<string>();
  for (const [path, modes] of indexOf(d)) {
    if (!modes.includes('exact') && !modes.includes('prefix')) continue;
    for (const v of valuesAt(e.body, path)) for (const l of Array.isArray(v) ? v : [v]) counted.add(JSON.stringify([path, l]));
  }
  if (counted.size > MAX_INDEXED_VALUES) fail('invalid', `body: more than ${MAX_INDEXED_VALUES} values indexed exact or prefix`);
}

/** 04 §5.6: does a record follow its kind's definition? Throws `invalid:` if not. */
export function checkAgainstKind(e: AnkhRecord, d: Definition): void {
  const addressable = isAddressable(e);
  if (d.storage === 'addressable' && !addressable) fail('invalid', `kind ${d.name} is addressable, so its records have slot and updated`);
  if (d.storage === 'regular' && addressable) fail('invalid', `kind ${d.name} is regular, so its records have no slot, updated or prev`);
  if (addressable) checkValue(d.slot!, e.slot, 'slot', d.types);
  const expires = d.expires ?? 'optional';
  if (expires === 'forbidden' && e.expires !== undefined) fail('invalid', `records of kind ${d.name} cannot expire`);
  if (expires === 'required' && e.expires === undefined) fail('invalid', `records of kind ${d.name} must have expires`);
  if (d.maxLifetime !== undefined && e.expires !== undefined && Date.parse(e.expires) - Date.parse(timeOf(e)) > d.maxLifetime * 1000) {
    fail('invalid', `expires is more than ${d.maxLifetime} seconds after the record's time`);
  }
  checkValue({ type: 'object', fields: d.fields, ...(d.required ? { required: d.required } : {}), ...(d.closed === false ? { closed: false } : {}) }, e.body, 'body', d.types);
  checkIndexedValues(e, d);
}

/** The ids and addresses a deletion names (04 §8). Assumes it passed checkRecord. */
export function deletedTargets(e: Pick<AnkhRecord, 'body'>): { ids: string[]; addresses: string[] } {
  return { ids: (e.body.ids as string[] | undefined) ?? [], addresses: (e.body.addresses as string[] | undefined) ?? [] };
}

/**
 * 04 §8: the rules of deletions beyond their definition. It names at least
 * one record or address, and every address is its author's, in its own
 * space (11 §2). Whether an address's kind is deletable takes its
 * definition, so a deletion naming an address of a kind the verifier doesn't
 * know is unresolved (`kind-missing`).
 */
function checkDeletion(x: AnkhRecord, lookup: KindLookup): void {
  const { ids, addresses } = deletedTargets(x);
  if (ids.length + addresses.length === 0) fail('invalid', 'a deletion names at least one record in ids or addresses');
  for (const address of addresses) {
    const a = parseAddress(address)!;
    if (a.author !== x.author) fail('invalid', 'a deletion can only delete its author\'s records');
    if (a.space !== x.space) fail('invalid', 'a deletion is in the same space as the addresses it deletes');
    const d = lookupAddressed(a.kind, lookup);
    if (!isDeletable(d)) fail('invalid', `records of kind ${d.name} can't be deleted`);
  }
}

/**
 * 11 §4: the rules of removals beyond their definition: those of a
 * deletion, but for whose records it names. Every address is in its own
 * space, by any author, and of a deletable kind, but not the space record or
 * a member record, which are the owner's alone.
 */
function checkRemoval(x: AnkhRecord, lookup: KindLookup): void {
  const { ids, addresses } = deletedTargets(x);
  if (ids.length + addresses.length === 0) fail('invalid', 'a removal names at least one record in ids or addresses');
  for (const address of addresses) {
    const a = parseAddress(address)!;
    if (a.space !== x.space) fail('invalid', 'a removal names addresses in its own space');
    if (a.kind === SPACE_KIND || a.kind === MEMBER_KIND) fail('invalid', 'a removal can\'t remove the space record or member records');
    const d = lookupAddressed(a.kind, lookup);
    if (!isDeletable(d)) fail('invalid', `records of kind ${d.name} can't be removed`);
  }
}

/**
 * The definition of the kind of an address a deletion or removal names, which
 * says whether it is deletable (04 §8): `kind-missing` if the verifier lacks
 * it, and `unsupported` for a kind of a CID this version doesn't support
 * (04 §2), whose definition it couldn't check.
 */
function lookupAddressed(kind: string, lookup: KindLookup): Definition {
  if (!isObjectCid(kind)) fail('unsupported', 'an address of a kind whose CID this version doesn\'t support: ' + kind);
  const d = lookup(kind);
  if (!d) throw new KindMissing(kind);
  return d;
}

/** 11 §3: a member record is the owner's, and never names the owner. */
function checkMember(x: AnkhRecord): void {
  const owner = parseSpace(x.space)!.owner;
  if (x.author !== owner) fail('invalid', 'only the space\'s owner names its members');
  if (x.slot === owner) fail('invalid', 'the owner is a member of its space without a member record');
}

/** 11 §2: the rules for `space` that need no definition. */
function checkSpace(x: Record<string, unknown>): void {
  if ('space' in x) {
    const space = parseSpace(x.space);
    if (!space) {
      const a = parseAddress(x.space);
      // A space whose kind may be a later version's `space` (01 §8).
      if (a && a.space === undefined && !isObjectCid(a.kind)) fail('unsupported', `space: this version doesn't support the CID prefix ${cidPrefix(a.kind)}`);
      fail('invalid', 'space must be the address of a space record');
    }
    if (!isIdentity(space.owner)) fail('unsupported', `space: this version doesn't support the identity ${space.owner}`);
    if (x.kind === KEY_KIND || x.kind === AUTH_KIND) fail('invalid', 'key and auth records are never in a space');
    if (x.kind === SPACE_KIND && x.space !== formatAddress(x.author as string, SPACE_KIND, x.slot as string)) {
      fail('invalid', 'a space record is in itself: its space is its own address');
    }
  } else if (x.kind === SPACE_KIND || x.kind === MEMBER_KIND || x.kind === REMOVAL_KIND) {
    fail('invalid', 'space, member and removal records are in a space');
  }
}

/** The signing key a key record issues. Assumes the record passed checkRecord. */
export function issuedKey(e: Pick<AnkhRecord, 'body'>): string {
  return e.body.key as string;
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

/**
 * 03 §1: the slot of the key record that issues `key`, which records signed
 * with it name in `key`: its key CID, or with `allow`, the CID of
 * both, so a key record's limits can't change from version to version (03 §1.1).
 */
export function keySlot(key: string, allow?: Filter[]): string {
  return allow === undefined ? keyCid(key) : cidOf({ allow, key });
}

/**
 * A signing key limited by `allow` (03 §1.1): the same key, named in records
 * by the slot of the key record that limits it.
 */
export function limitedSigner(signer: Signer, allow: Filter[]): Signer {
  const id = keySlot(signer.key, allow);
  return { key: signer.key, id, sign: (cid, context) => signer.sign(cid, context) };
}

/** 03 §1: the rules of key records beyond their definition. */
function checkKeyRecord(x: AnkhRecord): void {
  // A key of a type this version doesn't support is issued all the same: what it signs is unsupported (03 §1).
  if (!isWellFormedKey(x.body.key) || keyTypeName(x.body.key) !== undefined) parseKey(x.body.key, 'signing');
  if (x.slot !== keySlot(x.body.key as string, allowOf(x))) {
    fail('invalid', 'a key record\'s slot is the key CID of its key, or with allow, the CID of allow and key');
  }
}

/**
 * Check a record's envelope and id (04 §1): its members, their forms, regular
 * or addressable, and the body's names and depth. Does not need its kind.
 */
export function checkEnvelope(x: unknown): AnkhRecord {
  if (!isObject(x)) fail('invalid', 'record must be an object');
  expectMembers(x, REQUIRED, MEMBERS.filter((m) => !REQUIRED.includes(m)), 'record');
  // Forms a later version may add are unsupported, not invalid (04 §2): the record may be valid, but this version can't check it.
  if (!isIdentity(x.author)) {
    if (isWellFormedIdentity(x.author)) fail('unsupported', `this version doesn't support the identity ${x.author}: it supports did:key identities of SLH-DSA-SHA2-128s keys`);
    fail('invalid', 'author must be an identity: the did:key of an SLH-DSA-SHA2-128s key');
  }
  checkSupportedCid(x.kind, 'kind', isObjectCid, isWellFormedObjectCid, 'the CID of an object: the id of its definition');
  if (x.kind === KEY_KIND) {
    if (x.key !== rootOf(x.author)) fail('invalid', 'a key record is signed by the author\'s root, so its key is that root');
  } else {
    checkSupportedCid(x.key, 'key', isCid, isWellFormedCid, 'the key CID of the signing key');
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
      for (const v of p) checkSupportedCid(v, 'prev', isObjectCid, isWellFormedObjectCid, 'an array of record ids');
      if (new Set(p).size !== p.length) fail('invalid', 'prev names each version once');
    } else if (time !== published) {
      fail('invalid', 'a first version is updated when it is published');
    }
  }
  if ('expires' in x) {
    if (!isTimestamp(x.expires) || x.expires <= time) fail('invalid', 'expires must be a timestamp later than the record\'s time');
  }
  checkSpace(x);
  if ('nonce' in x && !isNonce(x.nonce)) fail('invalid', 'nonce must be an integer from 0 to 2^53 - 1');
  if (!isObject(x.body)) fail('invalid', 'body must be an object');
  checkBody(x.body, 'body', 1);
  if (typeof x.sig !== 'string') fail('invalid', 'sig must be a string');
  checkSupportedCid(x.id, 'id', isObjectCid, isWellFormedObjectCid, 'the CID of the record');
  if (x.id !== cidOf(x, 'id', 'sig')) fail('invalid', 'wrong id');
  return x as unknown as AnkhRecord;
}

/**
 * One of a record's own CIDs (04 §2): one this version supports, as
 * `supported` says, or else `unsupported:` for a CID `wellFormed` takes, of
 * another codec or hash function (01 §2), and `invalid:` for anything else.
 */
function checkSupportedCid(v: unknown, member: string, supported: (v: unknown) => boolean, wellFormed: (v: unknown) => v is string, what: string): void {
  if (supported(v)) return;
  if (wellFormed(v)) fail('unsupported', `${member}: this version doesn't support the CID prefix ${cidPrefix(v)}`);
  fail('invalid', `${member} must be ${what}`);
}

/**
 * Check a record's structure and id (04 §1), that it follows its kind's
 * definition (04 §5.6), and the rules of the core kinds (04 §5.7). Does not
 * check signatures. Throws `kind-missing:` if `lookup` has no definition for
 * its kind, and `invalid:` if the record is invalid.
 */
export function checkRecord(x: unknown, lookup: KindLookup = coreKinds): AnkhRecord {
  const e = checkEnvelope(x);
  const d = lookup(e.kind);
  if (!d) throw new KindMissing(e.kind);
  checkAgainstKind(e, d);
  if (e.kind === KEY_KIND) checkKeyRecord(e);
  if (e.kind === DELETION_KIND) checkDeletion(e, lookup);
  if (e.kind === REMOVAL_KIND) checkRemoval(e, lookup);
  if (e.kind === MEMBER_KIND) checkMember(e);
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

function build(fields: Record<string, unknown>, signer: Signer, work?: number): AnkhRecord {
  for (const k of Object.keys(fields)) if (fields[k] === undefined) delete fields[k];
  if (work !== undefined) fields.nonce = mine(fields, work).nonce;
  const id = cidOf(fields);
  return { id, ...fields, sig: signer.sign(id, CONTEXT.record) } as AnkhRecord;
}

/**
 * A record signed by a signing key the author issued (04 §1). With `slot`
 * it is addressable: `updated` is when this version is made, and
 * `published` defaults to it, as on a first version. Without, it is regular,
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
      key: o.signer.id,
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
  /** The signing key it issues, as a did:key. */
  key: string;
  published?: string;
  updated: string;
  /** The versions it replaces, to revoke the key or change its until or name. */
  prev?: string[];
  revoked?: Revocation;
  /** Ids of records signed with the key that the root vouches for (03 §5). */
  endorsed?: string[];
  until?: string;
  name?: string;
  content?: string;
  /** What the key may sign (03 §1.1); every version of its key record has the same. */
  allow?: Filter[];
}): AnkhRecord {
  const body: Body = { key: o.key };
  if (o.allow !== undefined) body.allow = o.allow as Body[];
  if (o.name !== undefined) body.name = o.name;
  if (o.until !== undefined) body.until = o.until;
  if (o.revoked !== undefined) body.revoked = o.revoked;
  if (o.endorsed !== undefined) body.endorsed = o.endorsed;
  if (o.content !== undefined) body.content = o.content;
  return build(
    {
      author: o.root.identity,
      key: o.root.key,
      kind: KEY_KIND,
      published: o.published ?? o.updated,
      updated: o.updated,
      slot: keySlot(o.key, o.allow),
      prev: o.prev,
      body,
    },
    o.root,
  );
}

// 04 Events: the format and its body, building events and key events, and addresses.

import { CONTEXT, keyDigest, parseKey, type RootSigner, type Signer } from './algs.ts';
import { byteLength, digestOf, expectMembers, expectTimestamp, fail, isDigest, isObject, isTimestamp } from './codec.ts';

export const MAX_EVENT_BYTES = 131_072;

/** A body value (04 §1.1): no null, no floats. */
export type Value = string | number | boolean | Value[] | Body;
export interface Body {
  [field: string]: Value;
}

export interface Event {
  id: string;
  author: string;
  /** The key digest of the signing key; absent on key events, which the root signs. */
  key?: string;
  /** When the address was first published; the same in every version. */
  published: string;
  /** When this version was made. */
  updated: string;
  kind: string;
  slot: string;
  prev?: string;
  expires?: string;
  body: Body;
  sig: string;
}

const REQUIRED = ['id', 'author', 'published', 'updated', 'kind', 'slot', 'body', 'sig'];
const OPTIONAL = ['key', 'prev', 'expires'];
/** The members of an event other than its body, which queries name directly (05 §2.2). */
export const HEADER = [...REQUIRED, ...OPTIONAL].filter((m) => m !== 'body');

const CORE_KIND = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EXTENSION_KIND = /^[a-z0-9-]+(\.[a-z0-9-]+)+\/[a-z0-9]+(-[a-z0-9]+)*$/;
export const MAX_KIND_LENGTH = 128;
export const MAX_SLOT_LENGTH = 256;
/** 04 §1.1: member names in a body. */
export const FIELD_NAME = /^[a-z][a-z0-9_-]{0,63}$/;
export const MAX_BODY_DEPTH = 8;

/** 03 §1: the kind of a key event. */
export const KEY_KIND = 'key';
export type Revocation = 'retired' | 'compromised';
const REVOCATIONS: readonly string[] = ['retired', 'compromised'];

/** 04 §5: `note`, `encryption-key`, `ditto.pub/zap-split`. */
export function isKind(x: unknown): x is string {
  return typeof x === 'string' && x.length <= MAX_KIND_LENGTH && (CORE_KIND.test(x) || EXTENSION_KIND.test(x));
}

/** 04 §1.2: an address as one string, `<author>:<kind>:<slot>`. */
export function formatAddress(author: string, kind: string, slot: string): string {
  return `${author}:${kind}:${slot}`;
}

/** 04 §1.2: split an address at its first two colons. Undefined if it isn't one. */
export function parseAddress(s: unknown): { author: string; kind: string; slot: string } | undefined {
  if (typeof s !== 'string') return undefined;
  const a = s.indexOf(':');
  const b = s.indexOf(':', a + 1);
  if (a < 0 || b < 0) return undefined;
  const author = s.slice(0, a);
  const kind = s.slice(a + 1, b);
  const slot = s.slice(b + 1);
  if (!isDigest(author) || !isKind(kind) || [...slot].length > MAX_SLOT_LENGTH) return undefined;
  return { author, kind, slot };
}

/** The address of an event (04 §6.1). */
export function addressOf(e: Pick<Event, 'author' | 'kind' | 'slot'>): string {
  return formatAddress(e.author, e.kind, e.slot);
}

/** 04 §1.1: check a body's values, names, array types and depth. */
function checkBody(x: unknown, path: string, depth: number): void {
  if (depth > MAX_BODY_DEPTH) fail('invalid', `${path}: more than ${MAX_BODY_DEPTH} levels of nesting`);
  if (typeof x === 'string' || typeof x === 'boolean') return;
  if (typeof x === 'number') return; // integers only, checked by the canonical form (01 §1)
  if (x === null) fail('invalid', `${path}: null is not allowed in a body`);
  if (Array.isArray(x)) {
    const types = new Set(x.map((v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v)));
    if (types.size > 1) fail('invalid', `${path}: the elements of an array have one type`);
    x.forEach((v, i) => checkBody(v, `${path}[${i}]`, depth + 1));
    return;
  }
  if (isObject(x)) {
    for (const [k, v] of Object.entries(x)) {
      if (!FIELD_NAME.test(k)) fail('invalid', `${path}: field names are a lowercase letter, then a-z, 0-9, - and _ (${JSON.stringify(k)})`);
      checkBody(v, `${path}.${k}`, depth + 1);
    }
    return;
  }
  fail('invalid', `${path}: not a body value`);
}

/** 04 §8: the addresses a deletion names. Assumes the deletion passed checkEvent. */
export function deletedAddresses(e: Event): string[] {
  return e.body.delete as string[];
}

function checkDeletion(x: Event): void {
  if (x.prev !== undefined) fail('invalid', 'a deletion cannot replace anything');
  expectMembers(x.body, ['delete'], ['content'], 'a deletion\'s body');
  const targets = x.body.delete;
  if (!Array.isArray(targets) || targets.length === 0) fail('invalid', 'a deletion names at least one address');
  if (new Set(targets).size !== targets.length) fail('invalid', 'a deletion names each address once');
  for (const t of targets) {
    const a = parseAddress(t);
    if (!a) fail('invalid', 'a deletion names addresses, <author>:<kind>:<slot>');
    if (a.author !== x.author) fail('invalid', 'a deletion can only delete its author\'s events');
    if (a.kind === 'deletion' || a.kind === KEY_KIND) fail('invalid', `${a.kind} events cannot be deleted`);
  }
  if ('content' in x.body && typeof x.body.content !== 'string') fail('invalid', 'content must be a string');
}

/** The signing key a key event issues. Assumes the event passed checkEvent. */
export function issuedKey(e: Pick<Event, 'body'>): string {
  return e.body.key as string;
}

/** A key event's revocation, if it has one. Assumes the event passed checkEvent. */
export function revocationOf(e: Pick<Event, 'body'>): Revocation | undefined {
  return e.body.revoked as Revocation | undefined;
}

/** A key event's `until`, if it has one. Assumes the event passed checkEvent. */
export function untilOf(e: Pick<Event, 'body'>): string | undefined {
  return e.body.until as string | undefined;
}

/** 03 §1: what makes a key event well formed. */
function checkKeyEvent(x: Event): void {
  if (x.key !== undefined) fail('invalid', 'a key event is signed by the root and has no key member');
  if (x.expires !== undefined) fail('invalid', 'a key event cannot expire; use until in its body');
  expectMembers(x.body, ['key'], ['name', 'until', 'revoked', 'content'], 'a key event\'s body');
  if (typeof x.body.key !== 'string') fail('invalid', 'a key event\'s body has the typed key it issues in key');
  parseKey(x.body.key, 'signing');
  if (x.slot !== keyDigest(x.body.key)) fail('invalid', 'a key event\'s slot is the key digest of its key');
  if ('revoked' in x.body && !REVOCATIONS.includes(x.body.revoked as string)) {
    fail('invalid', 'revoked is "retired" or "compromised"');
  }
  if ('until' in x.body) expectTimestamp(x.body.until, 'until');
  for (const k of ['name', 'content']) {
    if (k in x.body && typeof x.body[k] !== 'string') fail('invalid', `${k} must be a string`);
  }
}

/** Check an event's structure and id (04 §1, §5, §8; 03 §1). Does not check signatures. */
export function checkEvent(x: unknown): Event {
  if (!isObject(x)) fail('invalid', 'event must be an object');
  expectMembers(x, REQUIRED, OPTIONAL, 'event');
  if (!isDigest(x.author)) fail('invalid', 'author must be a digest-length hex identity');
  const published = expectTimestamp(x.published, 'published');
  const updated = expectTimestamp(x.updated, 'updated');
  if (updated < published) fail('invalid', 'updated cannot be earlier than published');
  if (!isKind(x.kind)) fail('invalid', 'kind must be a core name or domain/name');
  if (x.kind !== KEY_KIND && !isDigest(x.key)) fail('invalid', 'key must be the key digest of the signing key');
  if (typeof x.slot !== 'string' || [...x.slot].length > MAX_SLOT_LENGTH) {
    fail('invalid', `slot must be a string of at most ${MAX_SLOT_LENGTH} characters`);
  }
  if ('prev' in x && !isDigest(x.prev)) fail('invalid', 'prev must be a digest');
  if (!('prev' in x) && updated !== published) fail('invalid', 'a first version is updated when it is published');
  if ('expires' in x) {
    if (!isTimestamp(x.expires) || x.expires <= updated) fail('invalid', 'expires must be a timestamp later than updated');
  }
  if (!isObject(x.body)) fail('invalid', 'body must be an object');
  checkBody(x.body, 'body', 1);
  if (typeof x.sig !== 'string') fail('invalid', 'sig must be a string');
  if (byteLength(x) > MAX_EVENT_BYTES) fail('invalid', 'event too large');
  if (!isDigest(x.id) || x.id !== digestOf(x, 'id', 'sig')) fail('invalid', 'wrong id');
  const ev = x as unknown as Event;
  if (ev.kind === 'deletion') checkDeletion(ev);
  if (ev.kind === KEY_KIND) checkKeyEvent(ev);
  return ev;
}

interface Common {
  author: string;
  /** When the address was first published. Defaults to `updated`, as on a first version. */
  published?: string;
  /** When this version is made. */
  updated: string;
  slot: string;
  prev?: string;
  body?: Body;
}

function build(fields: Record<string, unknown>, signer: Signer, context: (typeof CONTEXT)[keyof typeof CONTEXT]): Event {
  for (const k of Object.keys(fields)) if (fields[k] === undefined) delete fields[k];
  const id = digestOf(fields);
  return { id, ...fields, sig: signer.sign(id, context) } as Event;
}

/** An event signed by a signing key the author issued (04 §1). */
export function createEvent(o: Common & { signer: Signer; kind: string; expires?: string }): Event {
  return build(
    {
      author: o.author,
      key: o.signer.id,
      published: o.published ?? o.updated,
      updated: o.updated,
      kind: o.kind,
      slot: o.slot,
      prev: o.prev,
      expires: o.expires,
      body: o.body ?? {},
    },
    o.signer,
    CONTEXT.event,
  );
}

/** A key event (03 §1), signed by the root. */
export function createKeyEvent(o: {
  root: RootSigner;
  /** The typed signing key it issues. */
  key: string;
  published?: string;
  updated: string;
  /** The version it replaces, to revoke the key or change its until or name. */
  prev?: string;
  revoked?: Revocation;
  until?: string;
  name?: string;
  content?: string;
}): Event {
  const body: Body = { key: o.key };
  if (o.name !== undefined) body.name = o.name;
  if (o.until !== undefined) body.until = o.until;
  if (o.revoked !== undefined) body.revoked = o.revoked;
  if (o.content !== undefined) body.content = o.content;
  return build(
    {
      author: o.root.identity,
      published: o.published ?? o.updated,
      updated: o.updated,
      kind: KEY_KIND,
      slot: keyDigest(o.key),
      prev: o.prev,
      body,
    },
    o.root,
    CONTEXT.key,
  );
}

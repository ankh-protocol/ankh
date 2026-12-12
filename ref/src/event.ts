// 04 Events: the format and its body, building events and key events, and addresses.

import { CONTEXT, keyDigest, keyToWire, parseKey, type RootSigner, type Signer } from './algs.ts';
import {
  b64u, cbor, expectMembers, expectTimestamp, fail, fromCbor, H, identifier, identifierBytes,
  isObject, isTimestamp, parseTimestamp, timestamp, utf8,
} from './codec.ts';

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
  published: number;
  /** When this version was made. */
  updated: number;
  kind: string;
  slot: string;
  prev?: string;
  expires?: number;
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
  if (!isKind(kind) || [...slot].length > MAX_SLOT_LENGTH) return undefined;
  try {
    identifierBytes('ankh', author);
  } catch {
    return undefined;
  }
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
  if (typeof x === 'number') {
    if (!Number.isSafeInteger(x) || x < 0) fail('invalid', `${path}: expected nonnegative safe integers`);
    return;
  }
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

function checkDeletion(x: Unsigned): void {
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
export function untilOf(e: Pick<Event, 'body'>): number | undefined {
  return e.body.until as number | undefined;
}

/** 03 §1: what makes a key event well formed. */
function checkKeyEvent(x: Unsigned): void {
  if ('key' in x) fail('invalid', 'a key event is signed by the root and has no key member');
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

function checkFields(x: unknown): Event {
  if (!isObject(x)) fail('invalid', 'event must be an object');
  expectMembers(x, REQUIRED, OPTIONAL, 'event');
  const e = x as unknown as Event;
  checkUnsigned(e);
  return e;
}

type Unsigned = Omit<Event, 'id' | 'sig'>;

function checkUnsigned(x: Unsigned): void {
  const published = expectTimestamp(x.published, 'published');
  const updated = expectTimestamp(x.updated, 'updated');
  if (updated < published) fail('invalid', 'updated cannot be earlier than published');
  if (!isKind(x.kind)) fail('invalid', 'kind must be a core name or domain/name');
  if (x.kind !== KEY_KIND && typeof x.key !== 'string') fail('invalid', 'key must be the key digest of the signing key');
  if (typeof x.slot !== 'string' || [...x.slot].length > MAX_SLOT_LENGTH) {
    fail('invalid', `slot must be a string of at most ${MAX_SLOT_LENGTH} characters`);
  }
  if ('prev' in x && typeof x.prev !== 'string') fail('invalid', 'prev must be a digest');
  if (!('prev' in x) && updated !== published) fail('invalid', 'a first version is updated when it is published');
  if ('expires' in x) {
    if (!isTimestamp(x.expires) || x.expires <= updated) fail('invalid', 'expires must be a timestamp later than updated');
  }
  if (!isObject(x.body)) fail('invalid', 'body must be an object');
  if (x.kind === KEY_KIND) {
    checkKeyEvent(x);
  } else {
    checkBody(x.body, 'body', 1);
    if (x.kind === 'deletion') checkDeletion(x);
    if (x.kind === 'encryption-key') {
      if (x.slot !== '') fail('invalid', 'encryption-key requires the empty slot');
      expectMembers(x.body, ['kem'], [], 'encryption key');
      parseKey(x.body.kem, 'kem');
    }
  }
}

function signatureSize(kind: string): number {
  return kind === KEY_KIND ? 7856 : 666;
}

function wireBody({ kind, body }: Unsigned): Uint8Array {
  if (kind === KEY_KIND) return cbor({ ...body, key: keyToWire(body.key, 'signing') });
  if (kind === 'encryption-key') return cbor({ ...body, kem: keyToWire(body.kem, 'kem') });
  return cbor(body);
}

function readBody(kind: string, bytes: Uint8Array): Body {
  const body = fromCbor(bytes);
  if (!isObject(body)) fail('invalid', 'body must be a map');
  if (kind === KEY_KIND || kind === 'encryption-key') {
    const field = kind === KEY_KIND ? 'key' : 'kem';
    const pair = body[field];
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || !(pair[1] instanceof Uint8Array)) {
      fail('invalid', 'expected a typed key pair');
    }
    body[field] = `${pair[0]}:${b64u.encode(pair[1])}`;
  }
  return body as Body;
}

function fieldSize(n: number): number {
  return n + (n < 128 ? 1 : n < 16384 ? 2 : 3);
}

/** 04 §1: the id covers the bytes up to, but excluding, the id and signature. */
function eventBytes(e: Unsigned, sig?: Uint8Array): Uint8Array {
  const kind = utf8(e.kind);
  const slot = utf8(e.slot);
  if (kind.length > MAX_KIND_LENGTH || slot.length > 4 * MAX_SLOT_LENGTH) fail('invalid', 'kind or slot too long');
  const body = wireBody(e);
  const flags = (e.key !== undefined ? 1 : 0) | (e.prev !== undefined ? 2 : 0) | (e.expires !== undefined ? 4 : 0);
  const size = 2 + 32 + (e.key !== undefined ? 32 : 0) + 16 + (e.expires !== undefined ? 8 : 0)
    + (e.prev !== undefined ? 32 : 0) + fieldSize(kind.length) + fieldSize(slot.length) + fieldSize(body.length);
  const total = size + 32 + signatureSize(e.kind);
  if (total > MAX_EVENT_BYTES) fail('invalid', 'event too large');
  const out = new Uint8Array(sig ? total : size);
  const view = new DataView(out.buffer);
  let offset = 0;
  function put(bytes: Uint8Array) {
    out.set(bytes, offset);
    offset += bytes.length;
  }
  function field(bytes: Uint8Array) {
    let n = bytes.length;
    while (n >= 128) {
      out[offset++] = (n & 0x7f) | 0x80;
      n >>>= 7;
    }
    out[offset++] = n;
    put(bytes);
  }
  function time(ms: number) {
    view.setBigInt64(offset, BigInt(expectTimestamp(ms, 'time')));
    offset += 8;
  }
  out[offset++] = 1;
  out[offset++] = flags;
  put(identifierBytes('ankh', e.author));
  if (e.key !== undefined) put(identifierBytes('akey', e.key));
  time(e.published);
  time(e.updated);
  if (e.expires !== undefined) time(e.expires);
  if (e.prev !== undefined) put(identifierBytes('aevt', e.prev));
  field(kind);
  field(slot);
  field(body);
  if (sig) {
    put(H(out.subarray(0, size)));
    put(sig);
  }
  return out;
}

export function eventId(e: Unsigned): string {
  return identifier('aevt', H(eventBytes(e)));
}

/** Checks the structure and id, not the signature's validity. */
export function encodeEvent(e: Event): Uint8Array {
  checkFields(e);
  const sig = b64u.decode(e.sig, 'signature');
  if (sig.length !== signatureSize(e.kind)) fail('invalid', 'wrong signature length');
  const bytes = eventBytes(e, sig);
  const end = bytes.length - sig.length;
  if (identifier('aevt', bytes.subarray(end - 32, end)) !== e.id) fail('invalid', 'wrong id');
  return bytes;
}

export function checkEvent(x: unknown): Event {
  const e = checkFields(x);
  if (e.id !== eventId(e)) fail('invalid', 'wrong id');
  if (b64u.decode(e.sig, 'signature').length !== signatureSize(e.kind)) fail('invalid', 'wrong signature length');
  return e;
}

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function decodeEvent(bytes: Uint8Array): Event {
  if (bytes.length > MAX_EVENT_BYTES) fail('invalid', 'event too large');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let offset = 0;
  function take(n: number) {
    if (offset + n > bytes.length) fail('invalid', 'truncated event');
    offset += n;
    return bytes.subarray(offset - n, offset);
  }
  function field(max: number) {
    let length = 0;
    for (let scale = 1; scale <= max; scale *= 128) {
      const byte = bytes[offset++];
      if (byte === undefined) fail('invalid', 'truncated event length');
      length += (byte & 0x7f) * scale;
      if (length > max) break;
      if (byte < 128) {
        if (scale > 1 && byte === 0) fail('invalid', 'non-minimal event length');
        return take(length);
      }
    }
    fail('invalid', 'event field too long');
  }
  function time() {
    take(8);
    return Number(view.getBigInt64(offset - 8));
  }
  if (bytes[0] !== 1 || bytes[1] === undefined || bytes[1] > 7) fail('invalid', 'bad event version or flags');
  const flags = bytes[1];
  offset = 2;
  const author = identifier('ankh', take(32));
  const key = flags & 1 ? { key: identifier('akey', take(32)) } : {};
  const published = time();
  const updated = time();
  const expires = flags & 4 ? { expires: time() } : {};
  const prev = flags & 2 ? { prev: identifier('aevt', take(32)) } : {};
  const kind = decoder.decode(field(MAX_KIND_LENGTH));
  const slot = decoder.decode(field(4 * MAX_SLOT_LENGTH));
  const bodyBytes = field(MAX_EVENT_BYTES);
  const end = offset;
  if (bytes.length - end !== 32 + signatureSize(kind)) fail('invalid', 'wrong event trailer length');
  const body = readBody(kind, bodyBytes);
  const id = identifier('aevt', take(32));
  if (id !== identifier('aevt', H(bytes.subarray(0, end)))) fail('invalid', 'wrong id');
  const sig = b64u.encode(bytes.subarray(offset));
  return checkFields({ id, author, ...key, published, updated, ...expires, ...prev, kind, slot, body, sig });
}

export function eventToJson(e: Event) {
  const until = e.kind === KEY_KIND ? untilOf(e) : undefined;
  const { published, updated, expires, body, ...rest } = e;
  return {
    ...rest, published: timestamp(published), updated: timestamp(updated),
    ...(expires !== undefined && { expires: timestamp(expires) }),
    body: until === undefined ? body : { ...body, until: timestamp(until) },
  };
}

export function eventFromJson(x: unknown): Event {
  if (!isObject(x)) fail('invalid', 'event must be an object');
  const body = x.kind === KEY_KIND && isObject(x.body) && 'until' in x.body
    ? { ...x.body, until: parseTimestamp(x.body.until) } : x.body;
  return checkEvent({
    ...x, published: parseTimestamp(x.published), updated: parseTimestamp(x.updated),
    ...('expires' in x && { expires: parseTimestamp(x.expires) }), body,
  });
}

interface Common {
  author: string;
  /** When the address was first published. Defaults to `updated`, as on a first version. */
  published?: number;
  /** When this version is made. */
  updated: number;
  slot: string;
  prev?: string;
  body?: Body;
}

function build(fields: Unsigned, signer: Signer, context: (typeof CONTEXT)[keyof typeof CONTEXT]): Event {
  if (fields.prev === undefined) delete fields.prev;
  if (fields.expires === undefined) delete fields.expires;
  checkUnsigned(fields);
  const id = eventId(fields);
  return { id, ...fields, sig: signer.sign(id, context) };
}

/** An event signed by a signing key the author issued (04 §1). */
export function createEvent(o: Common & { signer: Signer; kind: string; expires?: number }): Event {
  parseKey(o.signer.key, 'signing');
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
  published?: number;
  updated: number;
  /** The version it replaces, to revoke the key or change its until or name. */
  prev?: string;
  revoked?: Revocation;
  until?: number;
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

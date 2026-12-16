// 04 Events: the format and its body, building events and key events, and addresses.

import { CONTEXT, isIdentity, keyDigest, parseKey, rootOf, type RootSigner, type Signer } from './algs.ts';
import {
  byteLength,
  decodeSlot,
  digestOf,
  encodeSlot,
  expectMembers,
  expectTimestamp,
  fail,
  isDigest,
  isObject,
  isTimestamp,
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
  /** The key that made `sig`: a signing key's key digest, or in a key event the author's root, as a did:key. */
  key: string;
  /** When the address was first published; the same in every version. */
  published: string;
  /** When this version was made. */
  updated: string;
  kind: string;
  slot: string;
  /** The versions this one replaces: one for an edit, several for a merge (04 §6.1). */
  prev?: string[];
  expires?: string;
  body: Body;
  /** Which body paths relays index, and how (04 §1.3). */
  index?: Index;
  sig: string;
}

/** 04 §1.3: body paths, without `body.`, to one mode or several. */
export type Index = Record<string, string | string[]>;
/** The modes this draft defines (04 §1.3). Others are allowed, and ignored. */
export const INDEX_MODES = ['exact', 'text', 'prefix'] as const;
export type IndexMode = (typeof INDEX_MODES)[number];
export const MAX_INDEX_PATHS = 32;
export const MAX_INDEXED_VALUES = 256;
const MODE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const REQUIRED = ['id', 'author', 'key', 'published', 'updated', 'kind', 'slot', 'body', 'sig'];
const OPTIONAL = ['prev', 'expires', 'index'];
/** The members of an event other than its body and index, which queries name directly (05 §2.2). */
export const HEADER = [...REQUIRED, ...OPTIONAL].filter((m) => m !== 'body' && m !== 'index');

const CORE_KIND = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** 04 §5: a domain name reversed, then a core name: `pub.ditto.zap-split`. */
const EXTENSION_KIND = /^[a-z0-9-]+(\.[a-z0-9-]+)+\.[a-z0-9]+(-[a-z0-9]+)*$/;
export const MAX_KIND_LENGTH = 128;
export const MAX_SLOT_LENGTH = 512;
/** 04 §1.1: member names in a body. */
export const FIELD_NAME = /^[a-z][a-z0-9_-]{0,63}$/;
export const MAX_BODY_DEPTH = 8;
/** 04 §1: the most versions one version may replace. */
export const MAX_PREV = 16;

/** 03 §1: the kind of a key event. */
export const KEY_KIND = 'key';
export type Revocation = 'retired' | 'compromised';
type Scalar = string | number | boolean;
export type ScopeCondition = { path: string } & (
  | { eq: Scalar }
  | { in: Scalar[] }
  | { all: Scalar[]; only?: Scalar[] }
  | { only: Scalar[]; all?: Scalar[] }
);
export type ScopeRule = { kind: string } & (
  | { action?: 'create'; where?: ScopeCondition[] }
  | { action: 'write'; slot: string; where?: ScopeCondition[] }
  | { action: 'delete'; slot: string }
);
const REVOCATIONS: readonly string[] = ['retired', 'compromised'];

/** 04 §5: `post`, `encryption-key`, `pub.ditto.zap-split`. */
export function isKind(x: unknown): x is string {
  return typeof x === 'string' && x.length <= MAX_KIND_LENGTH && (CORE_KIND.test(x) || EXTENSION_KIND.test(x));
}

const SCHEME = 'ankh:';

/** 01 §8: an address as one string, `ankh:<author>/<kind>/<slot>`, with the slot percent-encoded. */
export function formatAddress(author: string, kind: string, slot: string): string {
  return `${SCHEME}${author}/${kind}/${encodeSlot(slot)}`;
}

/** 01 §8: the parts of an address in its one canonical form. Undefined if it isn't one. */
export function parseAddress(s: unknown): { author: string; kind: string; slot: string } | undefined {
  if (typeof s !== 'string' || !s.startsWith(SCHEME)) return undefined;
  const parts = s.slice(SCHEME.length).split('/');
  if (parts.length !== 3) return undefined;
  const [author, kind, encoded] = parts as [string, string, string];
  const slot = decodeSlot(encoded);
  if (!isIdentity(author) || !isKind(kind) || slot === undefined || [...slot].length > MAX_SLOT_LENGTH) return undefined;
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

/** The values at a dotted path in a body, reaching into arrays of objects on the way. */
export function valuesAt(body: unknown, path: string): unknown[] {
  let current: unknown[] = [body];
  for (const s of path.split('.')) {
    const next: unknown[] = [];
    for (const v of current) {
      for (const o of Array.isArray(v) ? v : [v]) {
        if (isObject(o) && s in o) next.push(o[s]);
      }
    }
    current = next;
  }
  return current;
}

/** The modes an index gives a path, as a list. */
export function modesOf(index: Index | undefined, path: string): string[] {
  const m = index?.[path];
  return m === undefined ? [] : Array.isArray(m) ? m : [m];
}

function isBodyPath(path: unknown): path is string {
  if (typeof path !== 'string') return false;
  const segments = path.split('.');
  return segments.length < MAX_BODY_DEPTH && segments.every((s) => FIELD_NAME.test(s));
}

/** 04 §1.3: check an event's index against its body. */
function checkIndex(index: unknown, body: Body): void {
  if (!isObject(index)) fail('invalid', 'index must be an object');
  const paths = Object.keys(index);
  if (paths.length > MAX_INDEX_PATHS) fail('invalid', `index names at most ${MAX_INDEX_PATHS} paths`);
  const counted = new Set<string>();
  for (const path of paths) {
    if (!isBodyPath(path)) fail('invalid', `index: not a body path: ${JSON.stringify(path)}`);
    const value = index[path];
    const modes = Array.isArray(value) ? value : [value];
    if (modes.length === 0 || !modes.every((m) => typeof m === 'string' && MODE.test(m))) {
      fail('invalid', `index.${path}: a mode, or an array of modes, each a lowercase word`);
    }
    if (new Set(modes).size !== modes.length) fail('invalid', `index.${path}: each mode at most once`);

    const leaves: unknown[] = [];
    for (const v of valuesAt(body, path)) {
      if (isObject(v)) fail('invalid', `index.${path}: holds an object; name the paths inside it`);
      if (!Array.isArray(v)) {
        leaves.push(v);
        continue;
      }
      for (const el of v) {
        if (isObject(el) || Array.isArray(el)) fail('invalid', `index.${path}: holds an array of objects or arrays`);
        leaves.push(el);
      }
    }
    if ((modes.includes('text') || modes.includes('prefix')) && leaves.some((l) => typeof l !== 'string')) {
      fail('invalid', `index.${path}: text and prefix index strings`);
    }
    if (modes.includes('exact') || modes.includes('prefix')) {
      for (const l of leaves) counted.add(JSON.stringify([path, l]));
    }
  }
  if (counted.size > MAX_INDEXED_VALUES) fail('invalid', `index: more than ${MAX_INDEXED_VALUES} values indexed exact or prefix`);
}

/** What a relay that indexes only `supported` modes leaves out of an event's index (05 §2.4). */
export function unindexedOf(e: Pick<Event, 'index'>, supported: readonly string[] = INDEX_MODES): Index | undefined {
  const out: Index = {};
  for (const path of Object.keys(e.index ?? {})) {
    const left = modesOf(e.index, path).filter((m) => !supported.includes(m));
    if (left.length) out[path] = left.length === 1 ? left[0]! : left;
  }
  return Object.keys(out).length ? out : undefined;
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
    if (!a) fail('invalid', 'a deletion names addresses, ankh:<author>/<kind>/<slot>');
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

/** The event ids a key event endorses (03 §5). Assumes the event passed checkEvent. */
export function endorsedOf(e: Pick<Event, 'body'>): string[] {
  return (e.body.endorsed as string[] | undefined) ?? [];
}

/** A key event's `until`, if it has one. Assumes the event passed checkEvent. */
export function untilOf(e: Pick<Event, 'body'>): string | undefined {
  return e.body.until as string | undefined;
}

function checkSlot(slot: unknown): void {
  if (typeof slot !== 'string' || [...slot].length > MAX_SLOT_LENGTH) {
    fail('invalid', `slot must be a string of at most ${MAX_SLOT_LENGTH} characters`);
  }
}

function scalar(x: unknown): x is Scalar {
  return typeof x === 'string' || typeof x === 'boolean' || typeof x === 'number';
}

function checkCondition(c: unknown): void {
  if (!isObject(c) || !isBodyPath(c.path)) fail('invalid', 'scope: expected a body path');
  if ('eq' in c) {
    expectMembers(c, ['path', 'eq'], [], 'scope condition');
    if (!scalar(c.eq)) fail('invalid', 'scope: eq needs a scalar');
    return;
  }
  if ('in' in c) expectMembers(c, ['path', 'in'], [], 'scope condition');
  else {
    expectMembers(c, ['path'], ['all', 'only'], 'scope condition');
    if (!('all' in c || 'only' in c)) fail('invalid', 'scope: missing test');
  }
  for (const test of ['in', 'all', 'only']) {
    if (!(test in c)) continue;
    const list = c[test];
    if (!Array.isArray(list) || !list.length || !list.every((v) => scalar(v) && typeof v === typeof list[0])) {
      fail('invalid', `scope: ${test} needs a nonempty array of scalars of one type`);
    }
  }
}

function checkScope(scope: unknown): void {
  if (!Array.isArray(scope) || scope.length > 100) fail('invalid', 'scope: expected an array of at most 100 rules');
  if (byteLength(scope) > 65_536) fail('invalid', 'scope exceeds 65536 bytes');
  for (const rule of scope) {
    if (!isObject(rule) || !isKind(rule.kind) || rule.kind === KEY_KIND || rule.kind === 'deletion') {
      fail('invalid', 'scope: expected a kind other than key or deletion');
    }
    if (rule.action === 'write' || rule.action === 'delete') {
      expectMembers(rule, ['kind', 'action', 'slot'], rule.action === 'write' ? ['where'] : [], 'scope rule');
      checkSlot(rule.slot);
    } else {
      expectMembers(rule, ['kind'], ['action', 'where'], 'scope rule');
      if ('action' in rule && rule.action !== 'create') fail('invalid', 'scope: unknown action');
    }
    if ('where' in rule) {
      if (!Array.isArray(rule.where) || !rule.where.length || rule.where.length > 32) {
        fail('invalid', 'scope: where needs 1 to 32 conditions');
      }
      rule.where.forEach(checkCondition);
    }
  }
}

export function scopeOf(e: Pick<Event, 'body'>): ScopeRule[] | undefined {
  return e.body.scope as ScopeRule[] | undefined;
}

/** 03 §1: what makes a key event well formed. */
function checkKeyEvent(x: Event): void {
  if (x.expires !== undefined) fail('invalid', 'a key event cannot expire; use until in its body');
  expectMembers(x.body, ['key'], ['name', 'scope', 'until', 'revoked', 'endorsed', 'content'], 'a key event\'s body');
  if ('scope' in x.body) checkScope(x.body.scope);
  if (typeof x.body.key !== 'string') fail('invalid', 'a key event\'s body has the key it issues, as a did:key, in key');
  parseKey(x.body.key, 'signing');
  if (x.slot !== keyDigest(x.body.key)) fail('invalid', 'a key event\'s slot is the key digest of its key');
  if ('revoked' in x.body && !REVOCATIONS.includes(x.body.revoked as string)) {
    fail('invalid', 'revoked is "retired" or "compromised"');
  }
  if ('until' in x.body) expectTimestamp(x.body.until, 'until');
  if ('endorsed' in x.body) {
    const ids = x.body.endorsed;
    if (!Array.isArray(ids) || ids.length === 0 || !ids.every(isDigest)) fail('invalid', 'endorsed must be an array of event ids');
    if (new Set(ids).size !== ids.length) fail('invalid', 'endorsed names each event once');
  }
  for (const k of ['name', 'content']) {
    if (k in x.body && typeof x.body[k] !== 'string') fail('invalid', `${k} must be a string`);
  }
}

/** Check an event's structure and id (04 §1, §5, §8; 03 §1). Does not check signatures. */
export function checkEvent(x: unknown): Event {
  if (!isObject(x)) fail('invalid', 'event must be an object');
  expectMembers(x, REQUIRED, OPTIONAL, 'event');
  if (!isIdentity(x.author)) fail('invalid', 'author must be an identity: the did:key of an SLH-DSA-SHA2-128s key');
  const published = expectTimestamp(x.published, 'published');
  const updated = expectTimestamp(x.updated, 'updated');
  if (updated < published) fail('invalid', 'updated cannot be earlier than published');
  if (!isKind(x.kind)) fail('invalid', 'kind must be a core name or a reversed domain and a name');
  if (x.kind === KEY_KIND) {
    if (x.key !== rootOf(x.author)) fail('invalid', 'a key event is signed by the author\'s root, so its key is that root');
  } else if (!isDigest(x.key)) {
    fail('invalid', 'key must be the key digest of the signing key');
  }
  checkSlot(x.slot);
  if ('prev' in x) {
    const p = x.prev;
    if (!Array.isArray(p) || p.length === 0 || p.length > MAX_PREV || !p.every(isDigest)) {
      fail('invalid', `prev must be an array of 1 to ${MAX_PREV} digests`);
    }
    if (new Set(p).size !== p.length) fail('invalid', 'prev names each version once');
  }
  if (!('prev' in x) && updated !== published) fail('invalid', 'a first version is updated when it is published');
  if ('expires' in x) {
    if (!isTimestamp(x.expires) || x.expires <= updated) fail('invalid', 'expires must be a timestamp later than updated');
  }
  if (!isObject(x.body)) fail('invalid', 'body must be an object');
  checkBody(x.body, 'body', 1);
  if ('index' in x) checkIndex(x.index, x.body as Body);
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
  /** Omit for a digest slot (03 §1.1). */
  slot?: string;
  prev?: string[];
  body?: Body;
}

function build(fields: Record<string, unknown>, signer: Signer, context: (typeof CONTEXT)[keyof typeof CONTEXT]): Event {
  for (const k of Object.keys(fields)) if (fields[k] === undefined) delete fields[k];
  if (!('slot' in fields)) {
    if ('prev' in fields) fail('invalid', 'an edit needs the original slot');
    fields.slot = digestOf(fields);
  }
  const id = digestOf(fields);
  return { id, ...fields, sig: signer.sign(id, context) } as Event;
}

/** An event signed by a signing key the author issued (04 §1). */
export function createEvent(o: Common & { signer: Signer; kind: string; expires?: string; index?: Index }): Event {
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
      index: o.index,
    },
    o.signer,
    CONTEXT.event,
  );
}

/** A key event (03 §1), signed by the root. */
export function createKeyEvent(o: {
  root: RootSigner;
  /** The signing key it issues, as a did:key. */
  key: string;
  published?: string;
  updated: string;
  /** The versions it replaces, to revoke the key or change its until or name. */
  prev?: string[];
  revoked?: Revocation;
  /** Ids of events signed with the key that the root vouches for (03 §5). */
  endorsed?: string[];
  until?: string;
  name?: string;
  scope?: ScopeRule[];
  content?: string;
}): Event {
  const body: Body = { key: o.key };
  if (o.scope !== undefined) {
    checkScope(o.scope);
    body.scope = o.scope;
  }
  if (o.name !== undefined) body.name = o.name;
  if (o.until !== undefined) body.until = o.until;
  if (o.revoked !== undefined) body.revoked = o.revoked;
  if (o.endorsed !== undefined) body.endorsed = o.endorsed;
  if (o.content !== undefined) body.content = o.content;
  return build(
    {
      author: o.root.identity,
      key: o.root.key,
      published: o.published ?? o.updated,
      updated: o.updated,
      kind: KEY_KIND,
      slot: keyDigest(o.key),
      prev: o.prev,
      body,
    },
    o.root,
    CONTEXT.event,
  );
}

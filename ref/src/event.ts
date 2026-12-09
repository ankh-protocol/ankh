// 04 Events: the format, building events and key events, and addresses.

import { CONTEXT, keyDigest, parseKey, type RootSigner, type Signer } from './algs.ts';
import { byteLength, digestOf, expectInt, expectMembers, fail, isDigest, isObject } from './codec.ts';

export const MAX_EVENT_BYTES = 131_072;

export interface Event {
  id: string;
  author: string;
  /** The key digest of the signing key; absent on key events, which the root signs. */
  key?: string;
  created_at: number;
  kind: string;
  slot: string;
  prev?: string;
  expires?: number;
  tags: string[][];
  content: string;
  sig: string;
}

const REQUIRED = ['id', 'author', 'created_at', 'kind', 'slot', 'tags', 'content', 'sig'];
const OPTIONAL = ['key', 'prev', 'expires'];

const CORE_KIND = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EXTENSION_KIND = /^[a-z0-9-]+(\.[a-z0-9-]+)+\/[a-z0-9]+(-[a-z0-9]+)*$/;
export const MAX_KIND_LENGTH = 128;
export const MAX_SLOT_LENGTH = 256;

/** 03 §1: the kind of a key event. */
export const KEY_KIND = 'key';
export type Revocation = 'retired' | 'compromised';
const REVOCATIONS: readonly string[] = ['retired', 'compromised'];
const MS = /^(0|[1-9][0-9]{0,15})$/;

/** 04 §5: `note`, `encryption-key`, `ditto.pub/zap-split`. */
export function isKind(x: unknown): x is string {
  return typeof x === 'string' && x.length <= MAX_KIND_LENGTH && (CORE_KIND.test(x) || EXTENSION_KIND.test(x));
}

/** The address of an event (04 §6.1), as a string usable as a map key. */
export function addressKey(author: string, kind: string, slot: string): string {
  return JSON.stringify([author, kind, slot]);
}

export function addressOf(e: Pick<Event, 'author' | 'kind' | 'slot'>): string {
  return addressKey(e.author, e.kind, e.slot);
}

/** 04 §8: the addresses a deletion names. Assumes the deletion passed checkEvent. */
export function deletedAddresses(e: Event): string[] {
  return e.tags.filter((t) => t[0] === 'a').map((t) => addressKey(t[1]!, t[2]!, t[3]!));
}

export function tagValues(e: Pick<Event, 'tags'>, name: string): string[][] {
  return e.tags.filter((t) => t[0] === name);
}

function checkDeletion(x: Event): void {
  if (x.prev !== undefined) fail('invalid', 'a deletion cannot replace anything');
  const targets = tagValues(x, 'a');
  if (targets.length === 0) fail('invalid', 'a deletion names at least one address');
  for (const t of targets) {
    if (t.length !== 4) fail('invalid', 'a deletion\'s a tags have exactly author, kind and slot');
    if (t[1] !== x.author) fail('invalid', 'a deletion can only delete its author\'s events');
    if (!isKind(t[2])) fail('invalid', 'a deletion names an invalid kind');
    if (t[2] === 'deletion' || t[2] === KEY_KIND) fail('invalid', `${t[2]} events cannot be deleted`);
  }
}

/** The signing key a key event issues. Assumes the event passed checkEvent. */
export function issuedKey(e: Pick<Event, 'tags'>): string {
  return tagValues(e, 'key')[0]![1]!;
}

/** A key event's revocation, if it has one. Assumes the event passed checkEvent. */
export function revocationOf(e: Pick<Event, 'tags'>): Revocation | undefined {
  return tagValues(e, 'revoked')[0]?.[1] as Revocation | undefined;
}

/** A key event's `until`, if it has one. Assumes the event passed checkEvent. */
export function untilOf(e: Pick<Event, 'tags'>): number | undefined {
  const t = tagValues(e, 'until')[0];
  return t ? Number(t[1]) : undefined;
}

/** 03 §1: what makes a key event well formed. */
function checkKeyEvent(x: Event): void {
  if (x.key !== undefined) fail('invalid', 'a key event is signed by the root and has no key member');
  if (x.expires !== undefined) fail('invalid', 'a key event cannot expire; use an until tag');
  const keys = tagValues(x, 'key');
  if (keys.length !== 1 || keys[0]!.length !== 2) fail('invalid', 'a key event has exactly one key tag');
  parseKey(keys[0]![1], 'signing');
  if (x.slot !== keyDigest(keys[0]![1]!)) fail('invalid', 'a key event\'s slot is the key digest of its key');
  const revoked = tagValues(x, 'revoked');
  if (revoked.length > 1 || revoked.some((t) => t.length !== 2 || !REVOCATIONS.includes(t[1]!))) {
    fail('invalid', 'at most one revoked tag, ["revoked", "retired" or "compromised"]');
  }
  const until = tagValues(x, 'until');
  if (until.length > 1 || until.some((t) => t.length !== 2 || !MS.test(t[1]!) || !Number.isSafeInteger(Number(t[1])))) {
    fail('invalid', 'at most one until tag, ["until", <milliseconds>]');
  }
}

/** Check an event's structure and id (04 §1, §5, §8; 03 §1). Does not check signatures. */
export function checkEvent(x: unknown): Event {
  if (!isObject(x)) fail('invalid', 'event must be an object');
  expectMembers(x, REQUIRED, OPTIONAL, 'event');
  if (!isDigest(x.author)) fail('invalid', 'author must be a digest-length hex identity');
  const createdAt = expectInt(x.created_at, 0, Number.MAX_SAFE_INTEGER, 'created_at');
  if (!isKind(x.kind)) fail('invalid', 'kind must be a core name or domain/name');
  if (x.kind !== KEY_KIND && !isDigest(x.key)) fail('invalid', 'key must be the key digest of the signing key');
  if (typeof x.slot !== 'string' || [...x.slot].length > MAX_SLOT_LENGTH) {
    fail('invalid', `slot must be a string of at most ${MAX_SLOT_LENGTH} characters`);
  }
  if ('prev' in x && !isDigest(x.prev)) fail('invalid', 'prev must be a digest');
  if ('expires' in x) expectInt(x.expires, createdAt + 1, Number.MAX_SAFE_INTEGER, 'expires (after created_at)');
  if (
    !Array.isArray(x.tags) ||
    !x.tags.every((t) => Array.isArray(t) && t.length > 0 && t.every((s) => typeof s === 'string'))
  ) {
    fail('invalid', 'tags must be non-empty arrays of strings');
  }
  if (typeof x.content !== 'string') fail('invalid', 'content must be a string');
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
  createdAt: number;
  slot: string;
  prev?: string;
  tags?: string[][];
  content?: string;
}

function build(body: Record<string, unknown>, signer: Signer, context: (typeof CONTEXT)[keyof typeof CONTEXT]): Event {
  for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
  const id = digestOf(body);
  return { id, ...body, sig: signer.sign(id, context) } as Event;
}

/** An event signed by a signing key the author issued (04 §1). */
export function createEvent(o: Common & { signer: Signer; kind: string; expires?: number }): Event {
  return build(
    {
      author: o.author,
      key: o.signer.id,
      created_at: o.createdAt,
      kind: o.kind,
      slot: o.slot,
      prev: o.prev,
      expires: o.expires,
      tags: o.tags ?? [],
      content: o.content ?? '',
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
  createdAt: number;
  /** The version it replaces, to revoke the key or change its until or name. */
  prev?: string;
  revoked?: Revocation;
  until?: number;
  name?: string;
  content?: string;
}): Event {
  const tags: string[][] = [['key', o.key]];
  if (o.name !== undefined) tags.push(['name', o.name]);
  if (o.until !== undefined) tags.push(['until', String(o.until)]);
  if (o.revoked !== undefined) tags.push(['revoked', o.revoked]);
  return build(
    {
      author: o.root.identity,
      created_at: o.createdAt,
      kind: KEY_KIND,
      slot: keyDigest(o.key),
      prev: o.prev,
      tags,
      content: o.content ?? '',
    },
    o.root,
    CONTEXT.key,
  );
}

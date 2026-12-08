// 04 Events: the format, building events and rotations, addresses, and checkpoint blobs.

import { CONTEXT, parseKey, type Signer } from './algs.ts';
import {
  byteLength,
  concat,
  digestBytes,
  digestOf,
  expectInt,
  expectMembers,
  fail,
  H,
  hex,
  isDigest,
  isObject,
} from './codec.ts';

export const MAX_EVENT_BYTES = 131_072;

export interface Event {
  id: string;
  author: string;
  key: string;
  next?: string;
  rotation?: string;
  created_at: number;
  kind: string;
  slot: string;
  prev?: string;
  expires?: number;
  tags: string[][];
  content: string;
  sig: string;
}

const REQUIRED = ['id', 'author', 'key', 'created_at', 'kind', 'slot', 'tags', 'content', 'sig'];
const OPTIONAL = ['next', 'rotation', 'prev', 'expires'];

const CORE_KIND = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EXTENSION_KIND = /^[a-z0-9-]+(\.[a-z0-9-]+)+\/[a-z0-9]+(-[a-z0-9]+)*$/;
export const MAX_KIND_LENGTH = 128;
export const MAX_SLOT_LENGTH = 256;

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
    if (t[2] === 'deletion' || t[2] === 'rotation') fail('invalid', `${t[2]}s cannot be deleted`);
  }
}

/** 03 §1: what makes a rotation event well formed. */
function checkRotation(x: Event): void {
  if (x.slot !== '') fail('invalid', 'a rotation\'s slot is ""');
  if (x.next === undefined) fail('invalid', 'a rotation commits to the next rotation key');
  if (x.rotation !== undefined) fail('invalid', 'a rotation has no rotation member');
  if (x.expires !== undefined) fail('invalid', 'a rotation cannot expire');
  const signing = tagValues(x, 'signing');
  if (signing.length !== 1 || signing[0]!.length !== 2) fail('invalid', 'a rotation has exactly one signing tag');
  parseKey(signing[0]![1], 'signing');
  const from = tagValues(x, 'from');
  if (x.prev === undefined) {
    if (from.length !== 1 || from[0]!.length !== 2 || !isDigest(from[0]![1])) {
      fail('invalid', 'a first rotation has exactly one from tag with a digest');
    }
  } else if (from.length !== 0) {
    fail('invalid', 'only a first rotation has a from tag');
  }
  const compromised = tagValues(x, 'compromised');
  if (compromised.length > 1 || compromised.some((t) => t.length !== 1)) fail('invalid', 'at most one compromised tag');
  for (const t of tagValues(x, 'checkpoint')) {
    if (t.length !== 3 || !isDigest(t[1]) || !/^[1-9][0-9]*$/.test(t[2]!)) {
      fail('invalid', 'a checkpoint tag is ["checkpoint", <digest>, <count>]');
    }
  }
}

/** Check an event's structure and id (04 §1, §5; 03 §1; 04 §8). Does not check signatures. */
export function checkEvent(x: unknown): Event {
  if (!isObject(x)) fail('invalid', 'event must be an object');
  expectMembers(x, REQUIRED, OPTIONAL, 'event');
  if (!isDigest(x.author)) fail('invalid', 'author must be a digest');
  const createdAt = expectInt(x.created_at, 0, Number.MAX_SAFE_INTEGER, 'created_at');
  if (!isKind(x.kind)) fail('invalid', 'kind must be a core name or domain/name');
  parseKey(x.key, x.kind === 'rotation' ? 'rotation' : 'signing');
  if ('next' in x && !isDigest(x.next)) fail('invalid', 'next must be a digest');
  if ('rotation' in x && !isDigest(x.rotation)) fail('invalid', 'rotation must be a digest');
  if (x.kind !== 'rotation' && ('next' in x) === ('rotation' in x)) fail('invalid', 'an event has exactly one of next and rotation');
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
  if (ev.kind === 'rotation') checkRotation(ev);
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

/** An event signed by a signing key. Pass `next` in generation 0, `rotation` after (02 §3). */
export function createEvent(
  o: Common & { signer: Signer; kind: string; next?: string; rotation?: string; expires?: number },
): Event {
  return build(
    {
      author: o.author,
      key: o.signer.key,
      next: o.next,
      rotation: o.rotation,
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

/** A rotation (03 §1), signed by the rotation key it reveals. */
export function createRotation(o: {
  author: string;
  rotationKey: Signer;
  signing: string;
  next: string;
  createdAt: number;
  /** kd of the first signing key: only on the first rotation. */
  from?: string;
  /** The previous rotation's id: on every rotation but the first. */
  prev?: string;
  compromised?: boolean;
  checkpoints?: Array<{ hash: string; count: number }>;
  content?: string;
}): Event {
  const tags: string[][] = [['signing', o.signing]];
  if (o.from !== undefined) tags.push(['from', o.from]);
  if (o.compromised) tags.push(['compromised']);
  for (const c of o.checkpoints ?? []) tags.push(['checkpoint', c.hash, String(c.count)]);
  return build(
    {
      author: o.author,
      key: o.rotationKey.key,
      next: o.next,
      created_at: o.createdAt,
      kind: 'rotation',
      slot: '',
      prev: o.prev,
      tags,
      content: o.content ?? '',
    },
    o.rotationKey,
    CONTEXT.rotation,
  );
}

// ---------------------------------------------------------------------------
// Checkpoint blobs (03 §5)

export function checkpointBlob(ids: string[]): { blob: Uint8Array; hash: string; count: number } {
  const sorted = [...new Set(ids)].sort();
  const blob = concat(...sorted.map(digestBytes));
  return { blob, hash: hex(H(blob)), count: sorted.length };
}

/** Check a blob against its anchor and look an id up in it. */
export function checkpointContains(blob: Uint8Array, hash: string, count: number, id: string): boolean {
  if (blob.length !== count * 32 || hex(H(blob)) !== hash) return false;
  const want = digestBytes(id);
  let lo = 0;
  let hi = count - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = Buffer.compare(blob.subarray(mid * 32, mid * 32 + 32), want);
    if (c === 0) return true;
    if (c < 0) lo = mid + 1;
    else hi = mid - 1;
  }
  return false;
}

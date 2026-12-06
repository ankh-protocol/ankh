// 04 Events, and checkpoint blobs (02 §2.4).

import { CONTEXT, verify, type Signer } from './algs.ts';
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
import type { ResolvedKel } from './witness.ts';

export const MAX_EVENT_BYTES = 131_072;

export interface Event {
  id: string;
  author: string;
  device: string;
  kel: [number, string];
  created_at: number;
  kind: string;
  slot: string;
  prev?: string;
  expires?: number;
  tags: string[][];
  content: string;
  sig: string;
}

const REQUIRED = ['id', 'author', 'device', 'kel', 'created_at', 'kind', 'slot', 'tags', 'content', 'sig'];
const OPTIONAL = ['prev', 'expires'];

const CORE_KIND = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EXTENSION_KIND = /^[a-z0-9-]+(\.[a-z0-9-]+)+\/[a-z0-9]+(-[a-z0-9]+)*$/;
export const MAX_KIND_LENGTH = 128;
export const MAX_SLOT_LENGTH = 256;

/** 04 §5: `note`, `device-keys`, `ditto.pub/zap-split`. */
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

function checkDeletion(x: Event): void {
  if (x.prev !== undefined) fail('invalid', 'a deletion cannot replace anything');
  const targets = x.tags.filter((t) => t[0] === 'a');
  if (targets.length === 0) fail('invalid', 'a deletion names at least one address');
  for (const t of targets) {
    if (t.length !== 4) fail('invalid', 'a deletion\'s a tags have exactly author, kind and slot');
    if (t[1] !== x.author) fail('invalid', 'a deletion can only delete its author\'s events');
    if (!isKind(t[2])) fail('invalid', 'a deletion names an invalid kind');
    if (t[2] === 'deletion') fail('invalid', 'deletions cannot be deleted');
  }
}

/** Check an event's structure and id (04 §1, §2 steps 1 and 6). */
export function checkEvent(x: unknown): Event {
  if (!isObject(x)) fail('invalid', 'event must be an object');
  expectMembers(x, REQUIRED, OPTIONAL, 'event');
  if (!isDigest(x.author) || !isDigest(x.device)) fail('invalid', 'author and device must be digests');
  if (!Array.isArray(x.kel) || x.kel.length !== 2 || !isDigest(x.kel[1])) fail('invalid', 'kel must be [seq, digest]');
  expectInt(x.kel[0], 0, Number.MAX_SAFE_INTEGER, 'kel[0]');
  const createdAt = expectInt(x.created_at, 0, Number.MAX_SAFE_INTEGER, 'created_at');
  if (!isKind(x.kind)) fail('invalid', 'kind must be a core name or domain/name');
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
  return ev;
}

export function createEvent(o: {
  author: string;
  device: Signer;
  kel: [number, string];
  createdAt: number;
  kind: string;
  slot: string;
  prev?: string;
  expires?: number;
  tags?: string[][];
  content?: string;
}): Event {
  const body = {
    author: o.author,
    device: o.device.id,
    kel: o.kel,
    created_at: o.createdAt,
    kind: o.kind,
    slot: o.slot,
    ...(o.prev !== undefined ? { prev: o.prev } : {}),
    ...(o.expires !== undefined ? { expires: o.expires } : {}),
    tags: o.tags ?? [],
    content: o.content ?? '',
  };
  const id = digestOf(body);
  return { id, ...body, sig: o.device.sign(id, CONTEXT.event) };
}

export type Validity =
  | { valid: true }
  | { valid: false; unresolved?: boolean; code: string; reason: string };

/**
 * Validate an event (04 §2) against its author's resolved KEL.
 * `blob` fetches checkpoint blobs by hash (from Blossom); it's only called for compromised devices.
 */
export function validateEvent(
  input: unknown,
  kel: ResolvedKel,
  blob: (hash: string) => Uint8Array | undefined = () => undefined,
): Validity {
  const no = (code: string, reason: string, unresolved = false): Validity => ({ valid: false, code, reason, unresolved });
  let ev: Event;
  try {
    ev = checkEvent(input);
  } catch (e) {
    return no('invalid', (e as Error).message);
  }
  if (kel.identity !== ev.author) return no('invalid', 'KEL is for another identity');

  const [seq, digest] = ev.kel;
  if (kel.disputedAt !== undefined && seq >= kel.disputedAt) return no('kel-disputed', `disputed at seq ${kel.disputedAt}`);
  const state = kel.states[seq];
  if (!state) return no('kel-missing', `have seq ${kel.states.length - 1}`, true);
  if (state.digest !== digest) return no('invalid', 'kel digest does not match the accepted KEL');
  if (state.abandoned) return no('invalid', 'identity was abandoned');

  const device = state.devices.get(ev.device);
  if (!device) return no('device-revoked', 'device is not active in the referenced state');

  const removal = kel.states.at(-1)!.removed.get(ev.device);
  if (removal?.reason === 'compromised') {
    const covered = kel.states.at(-1)!.checkpoints.some((c) => {
      const bytes = blob(c.blob);
      return bytes !== undefined && checkpointContains(bytes, c.blob, c.count, ev.id);
    });
    if (!covered) return no('device-revoked', 'device was compromised and the event is in no checkpoint');
  }

  if (!verify(device.key, ev.sig, ev.id, CONTEXT.event)) return no('invalid', 'bad signature');
  return { valid: true };
}

// ---------------------------------------------------------------------------
// Checkpoint blobs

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

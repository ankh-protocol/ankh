// 02 Identity and keys, 03 Rotation.

import { CONTEXT, keyDigest, verify } from './algs.ts';
import { concat, digestBytes, H, hex, utf8 } from './codec.ts';
import { checkEvent, tagValues, type Event } from './event.ts';

export const IDENTITY_PREFIX = 'ankh/v1/identity';
/** A commitment no key can satisfy (03 §6). */
export const CLOSED = '0'.repeat(64);

/** identity = H("ankh/v1/identity" ‖ kd(S0) ‖ kd(R1)), with raw 32-byte digests (02 §2). */
export function identityOf(firstKeyDigest: string, commitment: string): string {
  return hex(H(concat(utf8(IDENTITY_PREFIX), digestBytes(firstKeyDigest), digestBytes(commitment))));
}

export interface Generation {
  /** The signing key. Unknown for generation 0 until an event shows it; only its digest is committed. */
  key?: string;
  keyDigest: string;
  /** Commitment to the rotation key that ends this generation. */
  next: string;
  /** The rotation that started this generation (absent for generation 0). */
  rotation?: string;
  /** A later rotation replaced this generation's key as compromised (03 §5). */
  compromised: boolean;
}

export interface Rotations {
  identity: string;
  /** The undisputed generations, from 0. Empty if no rotation is known. */
  generations: Generation[];
  /** Every valid rotation, including both sides of a fork: the generation it starts and its signing key. */
  byId: Map<string, { generation: number; key: string }>;
  /** Set when forked: the first generation that is disputed (03 §4). */
  disputedAt?: number;
  /** Checkpoint tags from the undisputed rotations. */
  checkpoints: Array<{ hash: string; count: number }>;
  /** The last rotation committed to CLOSED (03 §6). */
  closed: boolean;
}

function signingKey(r: Event): string {
  return tagValues(r, 'signing')[0]![1]!;
}

/**
 * 03 §3: is `r` a valid rotation following `prev` (the previous rotation), or
 * the first rotation when `prev` is undefined?
 */
function rotationIsValid(r: Event, prev: Event | undefined): boolean {
  let replacedKeyDigest: string;
  if (prev === undefined) {
    replacedKeyDigest = tagValues(r, 'from')[0]![1]!;
    if (identityOf(replacedKeyDigest, keyDigest(r.key)) !== r.author) return false;
  } else {
    if (keyDigest(r.key) !== prev.next) return false;
    replacedKeyDigest = keyDigest(signingKey(prev));
  }
  if (tagValues(r, 'compromised').length > 0 && keyDigest(signingKey(r)) === replacedKeyDigest) return false;
  return verify(r.key, r.sig, r.id, CONTEXT.rotation);
}

/**
 * Check an identity's rotations (03 §3, §4) from whatever was gathered, in any
 * order, with duplicates. Invalid and unrelated events are ignored.
 */
export function resolveRotations(identity: string, events: unknown[]): Rotations {
  const result: Rotations = { identity, generations: [], byId: new Map(), checkpoints: [], closed: false };
  const all = new Map<string, Event>();
  for (const x of events) {
    try {
      const e = checkEvent(x);
      if (e.kind === 'rotation' && e.author === identity) all.set(e.id, e);
    } catch {
      // ignore
    }
  }
  const children = new Map<string | undefined, Event[]>();
  for (const e of all.values()) children.set(e.prev, [...(children.get(e.prev) ?? []), e]);

  // Register a whole branch as disputed, so events using it are judged "disputed", not "missing".
  const registerBranch = (r: Event, generation: number) => {
    result.byId.set(r.id, { generation, key: signingKey(r) });
    for (const c of children.get(r.id) ?? []) if (rotationIsValid(c, r)) registerBranch(c, generation + 1);
  };

  const firsts = (children.get(undefined) ?? []).filter((r) => rotationIsValid(r, undefined));
  if (firsts.length === 0) return result;

  const from = tagValues(firsts[0]!, 'from')[0]![1]!;
  result.generations.push({ keyDigest: from, next: keyDigest(firsts[0]!.key), compromised: false });
  let candidates = firsts;
  for (;;) {
    const n = result.generations.length;
    if (candidates.length > 1) {
      result.disputedAt = n;
      for (const c of candidates) registerBranch(c, n);
      return result;
    }
    const r = candidates[0];
    if (!r) return result;
    const key = signingKey(r);
    result.byId.set(r.id, { generation: n, key });
    if (tagValues(r, 'compromised').length > 0) result.generations[n - 1]!.compromised = true;
    for (const t of tagValues(r, 'checkpoint')) result.checkpoints.push({ hash: t[1]!, count: Number(t[2]) });
    result.generations.push({ key, keyDigest: keyDigest(key), next: r.next!, rotation: r.id, compromised: false });
    result.closed = r.next === CLOSED;
    candidates = (children.get(r.id) ?? []).filter((c) => rotationIsValid(c, r));
  }
}

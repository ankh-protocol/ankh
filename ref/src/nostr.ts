// 08 Migrating from Nostr.
//
// OpenTimestamps verification needs Bitcoin block headers, so it's passed in:
// `verifyOts(proof, digest)` returns the height of the earliest Bitcoin block
// attesting `digest`, or null.

import { schnorr } from '@noble/curves/secp256k1.js';
import { hexToBytes } from '@noble/hashes/utils.js';
import { b64u, fail, H, hex, isDigest, isObject, utf8 } from './codec.ts';
import type { NostrAnchor, State } from './kel.ts';

export const CLAIM_KIND = 1776;

export interface NostrEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}

export type VerifyOts = (proof: Uint8Array, digest: string) => number | null;

function nostrId(e: Omit<NostrEvent, 'id' | 'sig'>): string {
  return hex(H(utf8(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]))));
}

export function verifyNostrEvent(x: unknown): NostrEvent {
  if (!isObject(x)) fail('invalid', 'not a Nostr event');
  const e = x as unknown as NostrEvent;
  if (!isDigest(e.pubkey) || !isDigest(e.id) || typeof e.sig !== 'string' || !/^[0-9a-f]{128}$/.test(e.sig)) {
    fail('invalid', 'malformed Nostr event');
  }
  if (nostrId(e) !== e.id) fail('invalid', 'wrong Nostr event id');
  if (!schnorr.verify(hexToBytes(e.sig), hexToBytes(e.id), hexToBytes(e.pubkey))) fail('invalid', 'bad BIP-340 signature');
  return e;
}

/** For tests and migration tools: sign a claim with a Nostr secret key. */
export function createClaim(secretKey: Uint8Array, identity: string, createdAt: number, content = ''): NostrEvent {
  const body = {
    pubkey: hex(schnorr.getPublicKey(secretKey)),
    created_at: createdAt,
    kind: CLAIM_KIND,
    tags: [['ankh', identity]],
    content,
  };
  const id = nostrId(body);
  return { id, ...body, sig: hex(schnorr.sign(hexToBytes(id), secretKey, new Uint8Array(32))) };
}

export interface Migration {
  pubkey: string;
  identity: string;
  height: number;
}

/** 08 §4 steps 1–2: the migrations an identity's KEL proves, at or below the cutoff. */
export function migrationsOf(state: State, verifyOts: VerifyOts, cutoffHeight = Infinity): Migration[] {
  const out: Migration[] = [];
  for (const { anchor } of state.anchors) {
    if (anchor.type !== 'nostr') continue;
    const { claim, ots } = anchor as NostrAnchor;
    try {
      const e = verifyNostrEvent(claim);
      const tags = e.tags.filter((t) => t[0] === 'ankh');
      if (e.kind !== CLAIM_KIND || tags.length !== 1 || tags[0]![1] !== state.identity) continue;
      const height = verifyOts(b64u.decode(ots), e.id);
      if (height === null || height > cutoffHeight) continue;
      out.push({ pubkey: e.pubkey, identity: state.identity, height });
    } catch {
      continue;
    }
  }
  return out;
}

/** 08 §4 step 3: the identity a Nostr key migrated to, `disputed`, or null. */
export function chooseMigration(pubkey: string, candidates: Migration[]): string | 'disputed' | null {
  const mine = candidates.filter((m) => m.pubkey === pubkey);
  if (mine.length === 0) return null;
  const best = Math.min(...mine.map((m) => m.height));
  const winners = new Set(mine.filter((m) => m.height === best).map((m) => m.identity));
  return winners.size === 1 ? [...winners][0]! : 'disputed';
}

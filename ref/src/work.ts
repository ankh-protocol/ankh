// 04 §1.3: proof of work. A record's work is the number of leading zero bits
// of its id's hash, and a client does work by trying values of `nonce`.

import { sha256 } from '@noble/hashes/sha2.js';
import { canonical, fail, hex, isDigest, SHA256_MULTIHASH_PREFIX, utf8 } from './codec.ts';

/** The largest `nonce`: numbers are integers from 0 to 2^53 - 1 (01 §1). */
export const MAX_NONCE = Number.MAX_SAFE_INTEGER;

/** Is this a `nonce` a record may have (04 §1)? */
export function isNonce(x: unknown): x is number {
  return typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
}

/** The leading zero bits of a hash, given in hex. */
function zeroBits(h: string): number {
  let bits = 0;
  for (const c of h) {
    const n = parseInt(c, 16);
    if (n === 0) {
      bits += 4;
      continue;
    }
    return bits + Math.clz32(n) - 28;
  }
  return bits;
}

/** 04 §1.3: a record's work, the leading zero bits of its id's SHA-256 hash, after the multihash prefix. */
export function workOf(id: string): number {
  if (!isDigest(id)) fail('invalid', `not a digest: ${id}`);
  return zeroBits(id.slice(SHA256_MULTIHASH_PREFIX.length));
}

/**
 * 04 §1.3: the id every record with at least `bits` of work sorts below, so
 * that `{"id": {"$lt": workBound(bits)}}` finds them: `1220` and the hash
 * 2^(256 - bits) in 64 hex digits, without its trailing zeros. With 0 bits,
 * every id is below it.
 */
export function workBound(bits: number): string {
  if (!Number.isInteger(bits) || bits < 0 || bits > 256) fail('invalid', 'work is from 0 to 256 bits');
  if (bits === 0) return SHA256_MULTIHASH_PREFIX.slice(0, -1) + '1';
  const h = (1n << BigInt(256 - bits)).toString(16).padStart(64, '0');
  return SHA256_MULTIHASH_PREFIX + h.replace(/0+$/, '');
}

/**
 * Find a `nonce` that gives a record at least `bits` of work (04 §1.3).
 * `fields` is the record without `id` and `sig`; any `nonce` it has is
 * replaced. Tries `start`, `start + 1` and so on, up to `limit` tries.
 *
 * The canonical form sorts `nonce` after `author`, `body`, `expires`, `key`
 * and `kind`, so everything before it is hashed once and SHA-256's state is
 * copied for each try, which then hashes only the rest of the record.
 */
export function mine(fields: Record<string, unknown>, bits: number, o: { start?: number; limit?: number } = {}): { nonce: number; id: string; tries: number } {
  if (!Number.isInteger(bits) || bits < 0 || bits > 256) fail('invalid', 'work is from 0 to 256 bits');
  const start = o.start ?? 0;
  const limit = o.limit ?? Infinity;
  const { prefix, suffix } = splitAtNonce(fields);
  const head = sha256.create().update(prefix);
  for (let tries = 1, nonce = start; tries <= limit && nonce <= MAX_NONCE; tries++, nonce++) {
    const h = hex(head.clone().update(utf8(String(nonce))).update(suffix).digest());
    if (zeroBits(h) >= bits) return { nonce, id: SHA256_MULTIHASH_PREFIX + h, tries };
  }
  fail('unsupported', `no nonce gives ${bits} bits of work within the tries allowed`);
}

/**
 * The canonical form of a record without `id` and `sig`, split around its
 * nonce's digits: the bytes before, through `"nonce":`, and the bytes after.
 */
export function splitAtNonce(fields: Record<string, unknown>): { prefix: Uint8Array; suffix: Uint8Array } {
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) if (k !== 'id' && k !== 'sig' && v !== undefined) copy[k] = v;
  copy.nonce = 0;
  const c = canonical(copy);
  // The last `"nonce":` is the record's own: a body's members come before it,
  // and what follows (prev, published, slot, updated) is digests, timestamps
  // and a slot, whose quotes are escaped.
  const marker = '"nonce":';
  const at = c.lastIndexOf(marker) + marker.length;
  if (c.slice(at, at + 1) !== '0') fail('error', 'nonce not found in the canonical form');
  return { prefix: utf8(c.slice(0, at)), suffix: utf8(c.slice(at + 1)) };
}

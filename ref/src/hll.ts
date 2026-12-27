// 08 §11.1: HyperLogLog registers for counts, which clients merge across relays.

import { sha256 } from '@noble/hashes/sha2.js';
import { b64u, canonical, concat, fail, H, utf8 } from './codec.ts';

/** The number of registers, one byte each. */
export const HLL_REGISTERS = 256;

/** Empty registers. */
export function hllNew(): Uint8Array {
  return new Uint8Array(HLL_REGISTERS);
}

/**
 * The hash of one counted address under a count query:
 * SHA-256 of the query's canonical form followed by the address, both UTF-8.
 * Salting with the query gives every query registers of its own.
 */
export function hllHash(query: unknown, address: string): Uint8Array {
  return H(concat(utf8(canonical(query)), utf8(address)));
}

/** Add one hash: its first byte picks the register, and the leading zero bits of the rest, plus one, are its value. */
export function hllAddHash(registers: Uint8Array, hash: Uint8Array): void {
  let rank = 1;
  for (const b of hash.subarray(1)) {
    if (b === 0) {
      rank += 8;
      continue;
    }
    rank += Math.clz32(b) - 24;
    break;
  }
  const i = hash[0]!;
  if (rank > registers[i]!) registers[i] = rank;
}

/** Add an address counted by a query. */
export function hllAdd(registers: Uint8Array, query: unknown, address: string): void {
  hllAddHash(registers, hllHash(query, address));
}

/**
 * Registers for many items counted by one query: the hash of the query's
 * canonical form is begun once, and each item finishes a copy of it.
 */
export function hllOf(query: unknown, items: Iterable<string>): Uint8Array {
  const registers = hllNew();
  const prefix = sha256.create().update(utf8(canonical(query)));
  for (const item of items) hllAddHash(registers, prefix.clone().update(utf8(item)).digest());
  return registers;
}

/** Merge registers from several relays: the largest value of each register. */
export function hllMerge(...all: Uint8Array[]): Uint8Array {
  const out = hllNew();
  for (const r of all) for (let i = 0; i < HLL_REGISTERS; i++) if (r[i]! > out[i]!) out[i] = r[i]!;
  return out;
}

/**
 * The estimate (08 §11.1): HyperLogLog's raw estimate, or linear counting while
 * it's at most 2.5 times the number of registers and some are still zero,
 * rounded to the nearest integer.
 */
export function hllEstimate(registers: Uint8Array): number {
  const m = HLL_REGISTERS;
  const alpha = 0.7213 / (1 + 1.079 / m);
  let sum = 0;
  let zeros = 0;
  for (const r of registers) {
    sum += 2 ** -r;
    if (r === 0) zeros++;
  }
  const raw = (alpha * m * m) / sum;
  return Math.round(raw <= 2.5 * m && zeros > 0 ? m * Math.log(m / zeros) : raw);
}

/**
 * How many items several relays' counts of one query come to (08 §11.1): the
 * estimate of their merged registers, but no less than the largest count and no
 * more than their sum. Authors can choose addresses and ids whose hashes make
 * registers estimate far more than was counted.
 */
export function hllCount(counts: readonly { count: number; hll: Uint8Array }[]): number {
  let largest = 0;
  let sum = 0;
  for (const { count } of counts) {
    largest = Math.max(largest, count);
    sum += count;
  }
  return Math.min(Math.max(hllEstimate(hllMerge(...counts.map((c) => c.hll))), largest), sum);
}

export function hllEncode(registers: Uint8Array): string {
  return b64u.encode(registers);
}

/** Decode `hll` from a count's answer, strictly. */
export function hllDecode(s: unknown): Uint8Array {
  const r = b64u.decode(s, 'hll');
  if (r.length !== HLL_REGISTERS) fail('invalid', `hll: ${HLL_REGISTERS} registers`);
  return r;
}

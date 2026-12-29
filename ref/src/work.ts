// 02 §7: proof of work. A record's work is the number of leading zero bits
// of a HashWX hash of its id and `nonce`, and anyone does work on a record by
// trying values of `nonce`, which its id and signature leave out.

import { sha256 } from '@noble/hashes/sha2.js';
import { cidBytes, concat, fail } from './codec.ts';
import { checkHashWX, compileHashWX, interpretHashWX, makeHashWX, type RunningHashWX } from './hashwx.ts';

/** The largest `nonce`: numbers are integers from 0 to 2^53 - 1 (05 §1). */
export const MAX_NONCE = Number.MAX_SAFE_INTEGER;

/** How many nonces in a row are tried with one hash function (02 §7). */
export const NONCES_PER_FUNCTION = 65_536;

/** The most work there is: a hash has 64 bits. */
export const MOST_WORK = 64;

/** Is this a `nonce` a record may have (02 §2.11)? */
export function isNonce(x: unknown): x is number {
  return typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
}

/** The seed of the hash function that a nonce is tried with: `id` is the bytes of the record's, `of` the function's number. */
function seedOf(id: Uint8Array, of: number): Uint8Array {
  const number = new Uint8Array(8);
  new DataView(number.buffer).setBigUint64(0, BigInt(of), true);
  return sha256(concat(id, number));
}

const zeroBits = (hash: bigint) => (hash === 0n ? MOST_WORK : MOST_WORK - hash.toString(2).length);

// Queries ask the work of a record again and again.
const known = new WeakMap<object, number>();

/** 02 §7: a record's work. One without a `nonce` has none. */
export function workOf(record: { id: string; nonce?: number }): number {
  const { nonce } = record;
  if (nonce === undefined) return 0;
  if (!isNonce(nonce)) fail('invalid', 'nonce must be an integer from 0 to 2^53 - 1');
  let work = known.get(record);
  if (work === undefined) {
    const seed = seedOf(cidBytes(record.id), Math.floor(nonce / NONCES_PER_FUNCTION));
    work = zeroBits(checkHashWX(seed, BigInt(nonce)));
    known.set(record, work);
  }
  return work;
}

/** The hash function of a seed, compiled where it can be: a web page's policy may allow no WebAssembly. */
function running(seed: Uint8Array): RunningHashWX {
  const f = makeHashWX(seed);
  try {
    return compileHashWX(f);
  } catch {
    const hash = (nonce: bigint) => interpretHashWX(f, nonce);
    return {
      hash,
      find(nonce, end, bits) {
        while (nonce < end && zeroBits(hash(nonce)) < bits) nonce++;
        return nonce;
      },
    };
  }
}

/**
 * Find a `nonce` that gives the record with this id at least `bits` of work
 * (02 §7). Tries `start`, `start + 1` and so on, up to `limit` tries. With
 * `share`, it tries only the nonces of every `among`th hash function, from the
 * `of`th, so that many threads can look at once, each for its own.
 */
export function mine(id: string, bits: number, o: { start?: number; limit?: number; share?: { of: number; among: number } } = {}): { nonce: number; tries: number } {
  if (!Number.isInteger(bits) || bits < 0 || bits > MOST_WORK) fail('invalid', `work is from 0 to ${MOST_WORK} bits`);
  const start = o.start ?? 0;
  const { of: own, among } = o.share ?? { of: 0, among: 1 };
  let tries = 0;
  const bytes = cidBytes(id);
  for (let from = start; from <= MAX_NONCE && tries < (o.limit ?? Infinity); ) {
    const of = Math.floor(from / NONCES_PER_FUNCTION);
    const next = (of + 1) * NONCES_PER_FUNCTION;
    if (of % among === own) {
      const end = Math.min(next, from + (o.limit ?? Infinity) - tries);
      const nonce = Number(running(seedOf(bytes, of)).find(BigInt(from), BigInt(end), bits));
      if (nonce < end) return { nonce, tries: tries + nonce - from + 1 };
      tries += end - from;
    }
    from = next;
  }
  fail('unsupported', `no nonce gives ${bits} bits of work within the tries allowed`);
}

/** A record with at least `bits` of work (02 §7): the same one, with another `nonce` if it has less. Whoever has it can do this. */
export function withWork<T extends { id: string; nonce?: number }>(record: T, bits: number): T {
  return workOf(record) >= bits ? record : { ...record, nonce: mine(record.id, bits).nonce };
}

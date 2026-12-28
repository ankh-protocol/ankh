// Which signs a secret ankh has, and restoring those that can't be read: a Reed–Solomon
// code over GF(64), 36 symbols of 6 bits in, 60 out. Reads with `e` symbols wrong and
// `m` missing are restored while 2e + m <= 24.

import { BASE64URL, secretText, seedOf } from '../seed.ts';

export const N = 60;
export const K = 36;
export const PARITY = N - K;

const EXP = new Uint8Array(126);
const LOG = new Uint8Array(64);
for (let i = 0, x = 1; i < 63; i++) {
  EXP[i] = EXP[i + 63] = x;
  LOG[x] = i;
  x = x << 1 >= 64 ? (x << 1) ^ 0x43 : x << 1;
}
const mul = (a: number, b: number) => (a && b ? EXP[LOG[a]! + LOG[b]!]! : 0);
const div = (a: number, b: number) => (a ? EXP[LOG[a]! + 63 - LOG[b]!]! : 0);

/** Polynomials here have their lowest power first. */
function mulPoly(a: number[], b: number[]): number[] {
  const out = new Array<number>(a.length + b.length - 1).fill(0);
  a.forEach((x, i) => b.forEach((y, j) => (out[i + j]! ^= mul(x, y))));
  return out;
}
const evalPoly = (p: number[], x: number) => p.reduceRight((sum, c) => mul(sum, x) ^ c, 0);

let generator = [1];
for (let i = 1; i <= PARITY; i++) generator = mulPoly(generator, [EXP[i]!, 1]);

export function encode(data: number[]): number[] {
  const rest = [...data, ...new Array<number>(PARITY).fill(0)];
  for (let i = 0; i < K; i++) {
    const q = rest[i]!;
    if (q) for (let j = 0; j <= PARITY; j++) rest[i + j]! ^= mul(q, generator[PARITY - j]!);
  }
  return [...data, ...rest.slice(K)];
}

const syndromes = (code: number[]) => Array.from({ length: PARITY }, (_, i) => code.reduce((sum, c) => mul(sum, EXP[i + 1]!) ^ c, 0));

/** The whole code from one with errors, and null where symbols are missing; undefined if there's too much of either. */
export function correct(received: (number | null)[]): number[] | undefined {
  const code = received.map((c) => c ?? 0);
  const missing = received.flatMap((c, i) => (c === null ? [N - 1 - i] : []));
  if (missing.length > PARITY) return undefined;
  const s = syndromes(code);
  if (s.every((x) => x === 0)) return code;

  // Berlekamp–Massey, starting from the locator of what's missing.
  let locator = [1];
  for (const p of missing) locator = mulPoly(locator, [1, EXP[p]!]);
  let previous = [...locator];
  let length = missing.length;
  for (let r = missing.length; r < PARITY; r++) {
    let delta = 0;
    for (let i = 0; i < locator.length; i++) if (r - i >= 0) delta ^= mul(locator[i]!, s[r - i]!);
    previous = [0, ...previous];
    if (!delta) continue;
    const next = Array.from({ length: Math.max(locator.length, previous.length) }, (_, i) => (locator[i] ?? 0) ^ mul(delta, previous[i] ?? 0));
    if (2 * length <= r + missing.length) {
      previous = locator.map((c) => div(c, delta));
      length = r + 1 + missing.length - length;
    }
    locator = next;
  }
  while (locator.at(-1) === 0) locator.pop();

  // Its roots say where, and Forney's formula by how much.
  const omega = mulPoly(s, locator).slice(0, PARITY);
  const slope = locator.map((c, i) => (i % 2 ? c : 0)).slice(1);
  let roots = 0;
  for (let p = 0; p < N; p++) {
    const inverse = EXP[(63 - p) % 63]!;
    if (evalPoly(locator, inverse)) continue;
    const d = evalPoly(slope, inverse);
    if (!d) return undefined;
    code[N - 1 - p]! ^= div(evalPoly(omega, inverse), d);
    roots++;
  }
  if (roots !== locator.length - 1 || syndromes(code).some((x) => x)) return undefined;
  return code;
}

/** With more missing than this, too few would be left to tell an ankh from noise. */
export const MAX_MISSING = 22;

/** The sign in each cell, by number: the characters of a seed's text (01 §10.1), and those that restore them. */
export const inscribe = (seed: Uint8Array): number[] => encode([...secretText(seed)].map((c) => BASE64URL.indexOf(c)));

/** A sign as read, and how sure of it, 0 to 1; null where there was nothing to read. */
export type Reading = { value: number; sure: number } | null;

export interface Deciphered {
  seed: Uint8Array;
  /** Which signs were read right. The others were missing or wrong, and restored. */
  read: boolean[];
}

export function decipher(readings: Reading[]): Deciphered | undefined {
  const missing = readings.filter((r) => !r).length;
  // What's least sure is better left out: a wrong symbol costs twice a missing one.
  const order = readings.map((r, i) => ({ i, sure: r?.sure ?? -1 })).sort((a, b) => a.sure - b.sure);
  for (let drop = missing; drop <= MAX_MISSING; drop = drop === MAX_MISSING ? Infinity : Math.min(MAX_MISSING, drop + 5)) {
    const left = new Set(order.slice(0, drop).map((o) => o.i));
    const code = correct(readings.map((r, i) => (r && !left.has(i) ? r.value : null)));
    if (!code) continue;
    const seed = seedOf(code.slice(0, K).map((c) => BASE64URL[c]).join(''));
    if (!seed) continue;
    return { seed, read: Array.from({ length: N }, (_, i) => readings[i]?.value === code[i]) };
  }
  return undefined;
}

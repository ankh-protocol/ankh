// Reads a secret ankh in any image of one (docs/secret-ankh.md): find its suns, guess how it
// lies from which could be which, and try each guess until one's check agrees.

import { decipher, MAX_MISSING } from './code.ts';
import { GOLD, RED } from './draw.ts';
import { findSuns, Picture, type Pixels, type RGB, type Sun } from './image.ts';
import { CELLS, type Point, SUN, SUNS } from './shape.ts';
import { readSign } from './signs.ts';

/** From an ankh's units to the image's pixels: a homography, by rows. */
export type Lie = [number, number, number, number, number, number, number, number, number];

export interface Found {
  ok: true;
  seed: Uint8Array;
  lie: Lie;
  /** The suns seen, in pixels. */
  suns: Sun[];
  /** Which symbols were read, not restored. */
  read: boolean[];
}
export interface NotFound {
  ok: false;
  /** No suns at all; suns, but too few signs in the picture; or signs that don't agree. */
  why: 'no-suns' | 'too-little' | 'unreadable';
  suns: Sun[];
}

export function place(m: Lie, [x, y]: Point): Point {
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

type Pair = { on: Point; seen: Sun };

/** The best turn, scale and shift for some pairs, by least squares. */
function similarity(pairs: Pair[]): Lie {
  const n = pairs.length;
  const sum = (g: (q: Pair) => number) => pairs.reduce((s, q) => s + g(q), 0);
  const [mx, my, sx, sy] = [sum((q) => q.on[0]) / n, sum((q) => q.on[1]) / n, sum((q) => q.seen.at[0]) / n, sum((q) => q.seen.at[1]) / n];
  let [a, b, d] = [0, 0, 0];
  for (const { on, seen } of pairs) {
    const [x, y, u, v] = [on[0] - mx, on[1] - my, seen.at[0] - sx, seen.at[1] - sy];
    a += x * u + y * v;
    b += x * v - y * u;
    d += x * x + y * y;
  }
  a /= d;
  b /= d;
  return [a, -b, sx - a * mx + b * my, b, a, sy - b * mx - a * my, 0, 0, 1];
}

/** The homography for four pairs or more, by least squares; undefined where they're in a line. */
function homography(pairs: Pair[]): Lie | undefined {
  // Scaled to about 1, or the sums lose their digits.
  const [S, T] = [900, Math.max(...pairs.flatMap((q) => q.seen.at.map(Math.abs)), 1)];
  const rows: number[][] = [];
  for (const { on, seen } of pairs) {
    const [x, y, u, v] = [on[0] / S, on[1] / S, seen.at[0] / T, seen.at[1] / T];
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  const m = Array.from({ length: 8 }, (_, i) => Array.from({ length: 9 }, (_, j) => rows.reduce((s, r) => s + r[i]! * r[j]!, 0)));
  for (let i = 0; i < 8; i++) {
    let pivot = i;
    for (let j = i + 1; j < 8; j++) if (Math.abs(m[j]![i]!) > Math.abs(m[pivot]![i]!)) pivot = j;
    [m[i], m[pivot]] = [m[pivot]!, m[i]!];
    if (Math.abs(m[i]![i]!) < 1e-9) return undefined;
    for (let j = 0; j < 8; j++) {
      if (j === i) continue;
      const k = m[j]![i]! / m[i]![i]!;
      for (let c = i; c < 9; c++) m[j]![c]! -= k * m[i]![c]!;
    }
  }
  const h = m.map((r, i) => r[8]! / r[i]!);
  return [(h[0]! * T) / S, (h[1]! * T) / S, h[2]! * T, (h[3]! * T) / S, (h[4]! * T) / S, h[5]! * T, h[6]! / S, h[7]! / S, 1];
}

interface Guess {
  lie: Lie;
  score: number;
}

/** How big a unit of the ankh is around a point, in pixels. */
function scaleAt(m: Lie, [x, y]: Point): number {
  const [a, b, c, d] = [place(m, [x - 5, y]), place(m, [x + 5, y]), place(m, [x, y - 5]), place(m, [x, y + 5])];
  return (Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(d[0] - c[0], d[1] - c[1])) / 20;
}

/** The suns that are where a lie says, each with its place on the ankh, and how many should be there but aren't. */
function agreeing(lie: Lie, suns: Sun[], picture: Picture, within: number): { pairs: Pair[]; absent: number } {
  const pairs: Pair[] = [];
  let absent = 0;
  for (const on of SUNS) {
    const at = place(lie, on);
    const r = scaleAt(lie, on) * SUN.ring;
    const seen = suns.find((s) => Math.hypot(s.at[0] - at[0], s.at[1] - at[1]) < r * within && Math.abs(s.r / r - 1) < 0.2);
    if (seen) pairs.push({ on, seen });
    else if (at[0] > r && at[1] > r && at[0] < picture.width - r && at[1] < picture.height - r) absent++;
  }
  return { pairs, absent };
}

function guesses(suns: Sun[], picture: Picture): Guess[] {
  const out: Guess[] = [];
  const add = (lie: Lie, within = 0.7) => {
    const { pairs, absent } = agreeing(lie, suns, picture, within);
    const score = pairs.length * 3 - absent * 2;
    if (pairs.length >= 2) out.push({ lie: similarity(pairs), score });
    if (pairs.length >= 4) {
      const h = homography(pairs);
      // A little less, as a screenshot is never seen at an angle.
      if (h) out.push({ lie: h, score: score - 0.5 });
    }
    return pairs.length;
  };
  // Two suns say how a flat ankh lies, level or turned.
  for (const a of suns) {
    for (const b of suns) {
      if (a === b || Math.abs(a.r / b.r - 1) > 0.15) continue;
      const apart = (Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) / (a.r + b.r)) * 2 * SUN.ring;
      SUNS.forEach((p, i) =>
        SUNS.forEach((q, j) => {
          if (i === j || Math.abs(Math.hypot(p[0] - q[0], p[1] - q[1]) / apart - 1) > 0.12) return;
          add(similarity([{ on: p, seen: a }, { on: q, seen: b }]));
        }),
      );
    }
  }
  // One sun's size does too, less exactly, if the ankh is upright.
  for (const a of suns) {
    for (const on of SUNS) {
      for (const stretch of [1, 0.985, 1.015]) {
        const k = (a.r / SUN.ring) * stretch;
        const lie: Lie = [k, 0, a.at[0] - k * on[0], 0, k, a.at[1] - k * on[1], 0, 0, 1];
        const { pairs, absent } = agreeing(lie, suns, picture, 1);
        if (pairs.length <= 1) out.push({ lie, score: 3 - absent * 2 - Math.abs(stretch - 1) * 10 });
      }
    }
  }
  // Four corners say how it lies in a photo taken at an angle.
  const some = suns.slice(0, 9);
  for (let mask = 0; mask < 1 << some.length; mask++) {
    const four = some.filter((_, i) => mask & (1 << i));
    if (four.length !== 4) continue;
    const [cx, cy] = [0, 1].map((k) => four.reduce((s, f) => s + f.at[k]!, 0) / 4) as Point;
    four.sort((a, b) => Math.atan2(a.at[1] - cy, a.at[0] - cx) - Math.atan2(b.at[1] - cy, b.at[0] - cx));
    for (let turn = 0; turn < 4; turn++) {
      const lie = homography(four.map((seen, i) => ({ on: SUNS[(i + turn) % 4]!, seen })));
      if (lie) add(lie, 0.7);
    }
  }
  out.sort((a, b) => b.score - a.score);
  // Many pairs of suns say the same thing.
  const said = new Set<string>();
  return out.filter(({ lie }) => {
    const unit = lie[0] ** 2 + lie[3] ** 2 > 0 ? scaleAt(lie, [450, 500]) * 4 : 1;
    const key = [...[[100, 100], [800, 100], [800, 1000]].flatMap((q) => place(lie, q as Point).map((v) => Math.round(v / unit)))].join();
    return !said.has(key) && said.add(key);
  });
}

/** The mean of several samples, or null if any is outside. */
function mean(samples: (RGB | null)[]): RGB | null {
  if (samples.some((s) => !s)) return null;
  const sum = (k: 0 | 1 | 2) => samples.reduce((t, s) => t + s![k], 0) / samples.length;
  return [sum(0), sum(1), sum(2)];
}
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;

/** What undoes a filter, a dim screen or a lamp, going by what became of the suns' two colours. */
function whiteBalance(picture: Picture, suns: Sun[]): (c: RGB) => RGB {
  const red = mean(suns.map((s) => picture.at(...s.at, s.r * 0.4)));
  const gold = mean(suns.flatMap((s) => [0, 1, 2, 3, 4, 5].map((i) => picture.at(s.at[0] + s.r * 0.575 * Math.cos(i), s.at[1] + s.r * 0.575 * Math.sin(i), s.r * 0.12))));
  if (!red || !gold) return (c) => c;
  const [R, G] = [rgb(RED), rgb(GOLD)];
  return (c) => c.map((v, k) => R[k]! + ((v - red[k]!) * (G[k]! - R[k]!)) / Math.max(4, gold[k]! - red[k]!)) as RGB;
}

export function readPicture(pixels: Pixels): Found | NotFound {
  const picture = new Picture(pixels);
  const suns = findSuns(picture);
  if (!suns.length) return { ok: false, why: 'no-suns', suns };
  let why: NotFound['why'] | undefined;
  for (const { lie } of guesses(suns, picture).slice(0, 80)) {
    const seen = agreeing(lie, suns, picture, 1).pairs.map((q) => q.seen);
    const balance = whiteBalance(picture, seen.length ? seen : suns);
    for (const corrected of [false, true]) {
      const look = (x: number, y: number, size: number) => {
        const c = picture.at(...place(lie, [x, y]), size * scaleAt(lie, [x, y]));
        return c && corrected ? balance(c) : c;
      };
      const readings = CELLS.map((cell) => readSign(look, cell));
      // The likeliest guess, the first, says what's wrong if none is right.
      const tooLittle = readings.filter((r) => !r).length > MAX_MISSING;
      why ??= tooLittle ? 'too-little' : 'unreadable';
      if (tooLittle) break;
      const found = decipher(readings);
      if (found) return { ok: true, ...found, lie, suns: seen };
    }
  }
  return { ok: false, why: why ?? 'unreadable', suns };
}

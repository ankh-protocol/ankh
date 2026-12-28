// Tells which sign is in a cell, by its likeness to each.

import type { Reading } from './code.ts';
import { fit, type Sign, SIGNS } from './draw.ts';
import type { RGB } from './image.ts';
import { contours, coverage } from './raster.ts';
import { BOX, type Cell } from './shape.ts';

/** The mean colour of about `size` units around a point on the ankh, or null outside the image. */
export type Look = (x: number, y: number, size: number) => RGB | null;

// What each sign looks like to the reader, on a small grid over its cell.
const GRID = { w: 20, h: 25, step: 4 };
const SHIFTS = [0, -3, 3];

/** Takes the mean out and makes the length 1, so a product with another is their correlation. Returns the contrast there was. */
function normalize(v: Float32Array): number {
  let mean = 0;
  for (const x of v) mean += x / v.length;
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += (v[i]! -= mean) ** 2;
  const length = Math.sqrt(sum);
  if (length) for (let i = 0; i < v.length; i++) v[i]! /= length;
  return length / Math.sqrt(v.length);
}

/** A sign as the reader sees it, brighter than its glass, drawn four times finer to give it its rim. */
function lookOf(s: Sign): Float32Array {
  const F = GRID.step;
  const [w, h] = [GRID.w * F, GRID.h * F];
  const k = fit(s);
  const place = [w, h, k, (w - s.width * k) / 2, (h - s.height * k) / 2] as const;
  const body = coverage(contours(s.body), ...place);
  const ink = coverage(contours(s.lines), ...place);
  const v = new Float32Array(GRID.w * GRID.h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let rim = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const [a, b] = [x + dx, y + dy];
          if (a >= 0 && b >= 0 && a < w && b < h) rim = Math.max(rim, body[b * w + a]!);
        }
      }
      v[Math.floor(y / F) * GRID.w + Math.floor(x / F)]! += (rim - 0.65 * ink[y * w + x]!) / (F * F);
    }
  }
  normalize(v);
  return v;
}

let looks: Float32Array[] | undefined;

/** The sign in a cell, by its number. */
export function readSign(from: Look, { at: [cx, cy], turn, size }: Cell): Reading {
  const known = (looks ??= SIGNS.map(lookOf));
  const step = GRID.step * size;
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180) * size, Math.sin((turn * Math.PI) / 180) * size];
  const look = (x: number, y: number) => from(cx + x * cos - y * sin, cy + x * sin + y * cos, step);
  if ([-1, 1].some((sx) => [-1, 1].some((sy) => !look((sx * BOX.w) / 2, (sy * BOX.h) / 2)))) return null;
  // The best likeness of each sign, over small shifts.
  const likeness = new Float32Array(known.length).fill(-1);
  for (const dx of SHIFTS) {
    for (const dy of SHIFTS) {
      const v = new Float32Array(GRID.w * GRID.h);
      for (let j = 0, i = 0; j < GRID.h; j++) {
        for (let k = 0; k < GRID.w; k++, i++) {
          const c = look(dx + (k + 0.5 - GRID.w / 2) * GRID.step, dy + (j + 0.5 - GRID.h / 2) * GRID.step);
          v[i] = c ? 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2] : 100;
        }
      }
      if (normalize(v) < 4) continue;
      known.forEach((sign, value) => {
        let like = 0;
        for (let i = 0; i < v.length; i++) like += v[i]! * sign[i]!;
        if (like > likeness[value]!) likeness[value] = like;
      });
    }
  }
  let value = 0;
  let second = -1;
  likeness.forEach((like, i) => {
    if (i && like > likeness[value]!) {
      second = likeness[value]!;
      value = i;
    } else if (i && like > second) second = like;
  });
  const best = likeness[value]!;
  return { value, sure: best < 0.5 ? 0 : Math.min(1, (best - second) * 2) };
}

// An identity's seed as text (01 §10.1) and as a picture (docs/secret-ankh.md).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildPicture, EXAMPLE } from '../scripts/build-picture.ts';
import { correct, decipher, encode, inscribe, K, MAX_MISSING, N, PARITY } from '../src/picture/code.ts';
import { fit, GOLD, RED, SIGNS } from '../src/picture/draw.ts';
import { readPicture } from '../src/picture/index.ts';
import type { Pixels } from '../src/picture/image.ts';
import { type Contour, contours, coverage } from '../src/picture/raster.ts';
import { CELLS, HEIGHT, type Point, SUN, SUNS, WIDTH } from '../src/picture/shape.ts';
import { BASE64URL, formatSecret, newSeed, parseSecret, SEED_BYTES } from '../src/seed.ts';

const random = (n: number) => Math.floor(Math.random() * n);
const shuffled = () => Array.from({ length: N }, (_, i) => i).sort(() => Math.random() - 0.5);

test('a secret is read as it was written, however it was typed, and no other is', () => {
  for (let round = 0; round < 50; round++) {
    const seed = newSeed();
    const text = formatSecret(seed);
    assert.match(text, /^ankh-secret:[\w-]{36}$/);
    assert.deepEqual(parseSecret(text), seed);
    assert.deepEqual(parseSecret(` ${text.slice('ankh-secret:'.length).replace(/.{6}/g, '$& ')}\n`), seed);
    const at = text.length - 1 - random(36);
    const other = BASE64URL[(BASE64URL.indexOf(text[at]!) + 1 + random(63)) % 64];
    assert.throws(() => parseSecret(text.slice(0, at) + other + text.slice(at + 1)), /invalid: secret/);
  }
  for (const s of ['', 'ankh-secret:', formatSecret(EXAMPLE).slice(0, -1), `${formatSecret(EXAMPLE)}A`, formatSecret(EXAMPLE).replace('ankh-secret', 'ankh+secret')]) assert.throws(() => parseSecret(s), /invalid: secret/);
});

test('any mix of errors and gaps within the bound is corrected', () => {
  for (let round = 0; round < 600; round++) {
    const code = encode(Array.from({ length: K }, () => random(64)));
    const gaps = random(PARITY + 1);
    const errors = random(Math.floor((PARITY - gaps) / 2) + 1);
    const at = shuffled();
    const bad: (number | null)[] = [...code];
    for (const i of at.slice(0, gaps)) bad[i] = null;
    for (const i of at.slice(gaps, gaps + errors)) bad[i] = code[i]! ^ (1 + random(63));
    assert.deepEqual(correct(bad), code, `${gaps} gaps, ${errors} errors`);
  }
});

test('the first 36 signs are the secret\'s characters, a seed survives losing a third of the 60, and noise is never a seed', () => {
  assert.equal(SIGNS.map((s) => s.character).join(''), BASE64URL);
  for (let round = 0; round < 100; round++) {
    const seed = crypto.getRandomValues(new Uint8Array(SEED_BYTES));
    const signs = inscribe(seed);
    assert.equal(`ankh-secret:${signs.slice(0, K).map((i) => BASE64URL[i]).join('')}`, formatSecret(seed));
    const gone = new Set(shuffled().slice(0, MAX_MISSING));
    assert.deepEqual(decipher(signs.map((value, i) => (gone.has(i) ? null : { value, sure: 1 })))?.seed, seed);
    assert.equal(decipher(Array.from({ length: N }, () => ({ value: random(64), sure: Math.random() }))), undefined);
  }
});

test('the template and charts are what the code draws: npm run picture', () => {
  for (const [name, text] of Object.entries(buildPicture())) assert.equal(readFileSync(new URL(`../picture/${name}`, import.meta.url), 'utf8'), text, name);
});

/** An ankh as another app may draw it: flat, with only what a reader needs. */
function flat(signs: number[], { width, turn = 0, cut = 0 }: { width: number; turn?: number; cut?: number }): Pixels {
  const k = width / WIDTH;
  const margin = 40 * k;
  const [w, h] = [Math.round(width * (1 - cut) + margin), Math.round(HEIGHT * k + 2 * margin)];
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const [cx, cy] = [WIDTH / 2, HEIGHT / 2];
  const place = ([x, y]: Point): Point => [(cx + (x - cx) * cos - (y - cy) * sin) * k + margin, (cy + (x - cx) * sin + (y - cy) * cos) * k + margin];
  const data = new Uint8ClampedArray(w * h * 4);
  const fill = (shape: Contour[], color: string) => {
    const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    const placed = shape.map((c) => c.map(place));
    // Only where it is, as the whole picture is a hundred times that of a sign.
    const [xs, ys] = [0, 1].map((n) => placed.flat().map((point) => point[n]!)) as [number[], number[]];
    const [left, top] = [Math.max(0, Math.floor(Math.min(...xs))), Math.max(0, Math.floor(Math.min(...ys)))];
    const [wide, high] = [Math.max(0, Math.min(w, Math.ceil(Math.max(...xs))) - left), Math.max(0, Math.min(h, Math.ceil(Math.max(...ys))) - top)];
    coverage(placed, wide, high, 1, -left, -top).forEach((part, i) => {
      const at = ((top + Math.floor(i / wide)) * w + left + (i % wide)) * 4;
      if (part) for (let c = 0; c < 3; c++) data[at + c] = data[at + c]! * (1 - part) + rgb[c]! * part;
    });
  };
  const circle = ([x, y]: Point, r: number): Contour => Array.from({ length: 48 }, (_, i) => [x + r * Math.cos((i / 24) * Math.PI), y + r * Math.sin((i / 24) * Math.PI)]);
  fill([[[-9e3, -9e3], [9e3, -9e3], [9e3, 9e3], [-9e3, 9e3]]], '#1a2a5a');
  for (const at of SUNS) for (const [r, color] of [[SUN.rim, GOLD], [SUN.ring, RED], [SUN.gap, GOLD], [SUN.dot, RED]] as const) fill([circle(at, r)], color);
  signs.forEach((value, i) => {
    const [s, cell] = [SIGNS[value]!, CELLS[i]!];
    const by = fit(s) * cell.size;
    const [c, z] = [Math.cos((cell.turn * Math.PI) / 180) * by, Math.sin((cell.turn * Math.PI) / 180) * by];
    const on = (d: string) => contours(d).map((shape) => shape.map(([x, y]): Point => [cell.at[0] + (x - s.width / 2) * c - (y - s.height / 2) * z, cell.at[1] + (x - s.width / 2) * z + (y - s.height / 2) * c]));
    fill(on(s.body), GOLD);
    fill(on(s.lines), '#6e3f0a');
  });
  return { width: w, height: h, data };
}

test('a secret ankh is read from a picture, drawn plainly, small, upside down or with its side cut off', () => {
  for (const o of [{ width: 700 }, { width: 260 }, { width: 500, turn: Math.PI }, { width: 500, cut: 0.2 }]) {
    const found = readPicture(flat(inscribe(EXAMPLE), o));
    assert.ok(found.ok, `${JSON.stringify(o)}: ${!found.ok && found.why}`);
    assert.deepEqual(found.seed, EXAMPLE);
  }
  assert.deepEqual({ ...readPicture({ width: 60, height: 60, data: new Uint8ClampedArray(60 * 60 * 4) }), suns: [] }, { ok: false, why: 'no-suns', suns: [] });
});

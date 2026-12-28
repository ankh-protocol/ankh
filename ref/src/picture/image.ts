// Seeing: an image at every scale, and the sun discs in it.

import { type Point, SUN } from './shape.ts';

export type RGB = [number, number, number];

/** What a canvas's getImageData gives. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

/** An image with ever smaller halves of itself, so the mean of any area is a cheap look. */
export class Picture {
  readonly width: number;
  readonly height: number;
  private levels: Pixels[];

  constructor(pixels: Pixels) {
    this.width = pixels.width;
    this.height = pixels.height;
    this.levels = [pixels];
    for (let last = pixels; Math.min(last.width, last.height) > 8 && this.levels.length < 8; ) {
      const [w, h] = [last.width >> 1, last.height >> 1];
      const data = new Uint8ClampedArray(w * h * 4);
      const s = last.data;
      for (let y = 0, o = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * 2 * last.width + x * 2) * 4;
          const j = i + last.width * 4;
          for (let c = 0; c < 4; c++) data[o++] = (s[i + c]! + s[i + 4 + c]! + s[j + c]! + s[j + 4 + c]!) / 4;
        }
      }
      this.levels.push((last = { width: w, height: h, data }));
    }
  }

  /** The colour around a point, in pixels, of an area about `size` across; null outside. */
  at(x: number, y: number, size: number): RGB | null {
    if (!(x >= 0 && y >= 0 && x <= this.width && y <= this.height)) return null;
    const level = Math.max(0, Math.min(this.levels.length - 1, Math.round(Math.log2(Math.max(1, size)))));
    const { width, height, data } = this.levels[level]!;
    const u = Math.max(0, Math.min(width - 1.001, x / 2 ** level - 0.5));
    const v = Math.max(0, Math.min(height - 1.001, y / 2 ** level - 0.5));
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b] = [u - i, v - j];
    const o = (j * width + i) * 4;
    const mix = (c: number) => (data[o + c]! * (1 - a) + data[o + 4 + c]! * a) * (1 - b) + (data[o + width * 4 + c]! * (1 - a) + data[o + width * 4 + 4 + c]! * a) * b;
    return [mix(0), mix(1), mix(2)];
  }

  light(x: number, y: number, size: number): number | null {
    const c = this.at(x, y, size);
    return c && luma(c[0], c[1], c[2]);
  }

  /** The level nearest to `longest` pixels on its longer side, as brightness. */
  grey(longest: number): { width: number; height: number; v: Uint8Array; scale: number } {
    let level = 0;
    while (level + 1 < this.levels.length && Math.max(this.width, this.height) / 2 ** level > longest) level++;
    const { width, height, data } = this.levels[level]!;
    const v = new Uint8Array(width * height);
    for (let i = 0; i < v.length; i++) v[i] = luma(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!);
    return { width, height, v, scale: 2 ** level };
  }
}

type Grey = ReturnType<Picture['grey']>;

/** Twice the size, smoothly, so rings a few pixels across come apart from their dots. */
function enlarge({ width: w, height: h, v, scale }: Grey): Grey {
  const [width, height] = [w * 2, h * 2];
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const b = Math.max(0, Math.min(h - 1, y / 2 - 0.25));
    const [j, below] = [Math.floor(b), Math.min(h - 1, Math.floor(b) + 1)];
    for (let x = 0; x < width; x++) {
      const a = Math.max(0, Math.min(w - 1, x / 2 - 0.25));
      const [i, beside] = [Math.floor(a), Math.min(w - 1, Math.floor(a) + 1)];
      const mix = (row: number) => v[row * w + i]! * (1 - a + i) + v[row * w + beside]! * (a - i);
      out[y * width + x] = mix(j) * (1 - b + j) + mix(below) * (b - j);
    }
  }
  return { width, height, v: out, scale: scale / 2 };
}

const luma = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;

export interface Sun {
  at: Point;
  /** The radius of its red ring, in pixels. */
  r: number;
}

// The edges of a sun, as parts of its ring's radius: see SUN in shape.ts.
const [DOT, GAP] = [SUN.dot / SUN.ring, SUN.gap / SUN.ring];

/** Finds the edges of a sun along rays from about its middle, for its place and size to a fraction of a pixel. */
function measure(picture: Picture, guess: Sun): Sun | undefined {
  let { at, r } = guess;
  for (let round = 0; round < 3; round++) {
    const RAYS = 40;
    const found: { angle: number; edge: number; d: number }[] = [];
    const [red, gold] = [picture.light(...at, r * 0.3), picture.light(at[0] + r * 0.575, at[1], 1)];
    if (red === null || gold === null || gold - red < 24) return undefined;
    const middle = (red + gold) / 2;
    for (let i = 0; i < RAYS; i++) {
      const angle = (i / RAYS) * 2 * Math.PI;
      const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
      [DOT, GAP, 1].forEach((edge, k) => {
        const out = k === 1 ? -1 : 1; // The dot and the ring end in gold; the gap ends in red.
        let last: number | null = null;
        let best: number | undefined;
        for (let d = (edge - 0.14) * r; d <= (edge + 0.14) * r; d += Math.max(0.25, r * 0.02)) {
          const light = picture.light(at[0] + ux * d, at[1] + uy * d, 1);
          const v = light === null ? null : (light - middle) * out;
          if (last !== null && v !== null && last < 0 && v >= 0) best ??= d - (Math.max(0.25, r * 0.02) * v) / (v - last);
          last = v;
        }
        if (best !== undefined) found.push({ angle, edge, d: best });
      });
    }
    if (found.length < RAYS * 1.2) return undefined;
    // Least squares for d = size·edge + x·cos + y·sin, whose terms are independent when rays go all around.
    const size = found.reduce((s, f) => s + f.d * f.edge, 0) / found.reduce((s, f) => s + f.edge ** 2, 0);
    const dx = (2 * found.reduce((s, f) => s + (f.d - size * f.edge) * Math.cos(f.angle), 0)) / found.length;
    const dy = (2 * found.reduce((s, f) => s + (f.d - size * f.edge) * Math.sin(f.angle), 0)) / found.length;
    at = [at[0] + dx, at[1] + dy];
    r = size;
  }
  return { at, r };
}

/** Dark dots alone inside dark rings, at one threshold per pixel. */
function rings(width: number, height: number, dark: (i: number) => boolean): Sun[] {
  // Label the connected dark areas, row by row, by joining runs.
  const label = new Int32Array(width * height);
  const parent = [0];
  const root = (a: number) => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]!]!;
    return a;
  };
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (!dark(i)) continue;
      const left = x ? label[i - 1]! : 0;
      const up = y ? label[i - width]! : 0;
      if (left && up) {
        const [a, b] = [root(left), root(up)];
        label[i] = parent[Math.max(a, b)] = Math.min(a, b);
      } else label[i] = left || up || parent.push(parent.length) - 1;
    }
  }
  const box = new Map<number, { n: number; x0: number; x1: number; y0: number; y1: number }>();
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (!label[i]) continue;
      const id = (label[i] = root(label[i]!));
      const b = box.get(id);
      if (!b) box.set(id, { n: 1, x0: x, x1: x, y0: y, y1: y });
      else {
        b.n++;
        if (x < b.x0) b.x0 = x;
        if (x > b.x1) b.x1 = x;
        b.y1 = y;
      }
    }
  }
  const out: Sun[] = [];
  for (const [id, b] of box) {
    const [w, h] = [b.x1 - b.x0 + 1, b.y1 - b.y0 + 1];
    if (b.n < 4 || w > h * 1.8 + 1 || h > w * 1.8 + 1 || b.n < w * h * 0.55) continue;
    const [cx, cy] = [(b.x0 + b.x1) >> 1, (b.y0 + b.y1) >> 1];
    // The next dark areas to the left and right must be one: the ring.
    const reach = Math.ceil(w * 2);
    const next = (step: number) => {
      for (let x = cx, n = 0; x >= 0 && x < width && n < reach; x += step, n++) {
        const l = label[cy * width + x]!;
        if (l && l !== id) return l;
      }
      return 0;
    };
    const ring = next(-1);
    if (!ring || ring !== next(1)) continue;
    const o = box.get(ring)!;
    const [ow, oh] = [o.x1 - o.x0 + 1, o.y1 - o.y0 + 1];
    if (ow < w * 1.6 || ow > w * 3.8 || oh < h * 1.6 || oh > h * 3.8 || o.n < b.n) continue;
    if (Math.abs(o.x0 + o.x1 - b.x0 - b.x1) > ow * 0.25 || Math.abs(o.y0 + o.y1 - b.y0 - b.y1) > oh * 0.25) continue;
    out.push({ at: [(o.x0 + o.x1 + 1) / 2, (o.y0 + o.y1 + 1) / 2], r: (ow + oh) / 4 });
  }
  return out;
}

/** Every sun disc in a picture, the surest first. */
export function findSuns(picture: Picture): Sun[] {
  const found: (Sun & { times: number })[] = [];
  const add = (sun: Sun) => {
    const same = found.find((f) => Math.hypot(f.at[0] - sun.at[0], f.at[1] - sun.at[1]) < f.r * 0.5);
    if (same) same.times++;
    else {
      const m = measure(picture, sun);
      if (m && Math.abs(m.r / sun.r - 1) < 0.35) found.push({ ...m, times: 1 });
    }
  };
  const looks = [() => picture.grey(1500), () => picture.grey(3000), () => enlarge(picture.grey(3000))];
  // The second look is the first again if the picture is small.
  if (Math.max(picture.width, picture.height) <= 1500) looks.splice(1, 1);
  for (const look of looks) {
    const { width, height, v, scale } = look();
    const up = (s: Sun): Sun => ({ at: [s.at[0] * scale, s.at[1] * scale], r: s.r * scale });
    for (const t of [128, 95, 160]) rings(width, height, (i) => v[i]! < t).map(up).forEach(add);
    if (found.length < 3) {
      // Uneven light, as in a photo: compare with the mean of what's around.
      const sums = new Float64Array((width + 1) * (height + 1));
      for (let y = 0; y < height; y++) {
        for (let x = 0, row = 0; x < width; x++) {
          row += v[y * width + x]!;
          sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1]! + row;
        }
      }
      for (const part of [14, 40]) {
        const reach = Math.max(6, Math.round(Math.min(width, height) / part));
        const local = (i: number) => {
          const [x, y] = [i % width, (i / width) | 0];
          const [x0, x1, y0, y1] = [Math.max(0, x - reach), Math.min(width, x + reach + 1), Math.max(0, y - reach), Math.min(height, y + reach + 1)];
          const at = (a: number, b: number) => sums[b * (width + 1) + a]!;
          return v[i]! < (at(x1, y1) - at(x0, y1) - at(x1, y0) + at(x0, y0)) / ((x1 - x0) * (y1 - y0)) - 4;
        };
        rings(width, height, local).map(up).forEach(add);
      }
    }
    if (found.length >= 3) break;
  }
  return found.sort((a, b) => b.times - a.times).slice(0, 14);
}

// The work on the homepage's ankh, as a goldsmith would lay it out: cells of
// stone between wires, grains of gold along the edges, and signs cut down the
// stem. It's drawn flat, once, as how high each point is and what stone is in it
// (black where it's gold), and scripts/ankh.ts lays both over the gold.

import { FORM, VIEW } from '../art/ankh';
import { STONE } from '../art/geometry';
import { CARVED } from '../glyphs';

const { loop, arms, stem, bevel } = FORM;
const { lapis, turquoise, carnelian, orpiment } = STONE;
type XY = [number, number];

/** Pixels in a unit. */
const SCALE = 1100;

/** The levels of the gold, from 0 to 1. */
const [CUT, SET, FIELD, WIRE] = [0.12, 0.34, 0.5, 0.8];
const grey = (h: number) => `rgb(${Array(3).fill(Math.round(h * 255)).join()})`;

export interface Goldwork {
  relief: HTMLCanvasElement;
  stones: HTMLCanvasElement;
}

export function goldwork(): Goldwork {
  const [r, s] = [FIELD, 0].map((h) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(VIEW.w * SCALE);
    canvas.height = Math.round(VIEW.h * SCALE);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = grey(h);
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(SCALE, SCALE);
    ctx.translate(-VIEW.x, -VIEW.y);
    ctx.lineJoin = ctx.lineCap = 'round';
    return ctx;
  }) as [CanvasRenderingContext2D, CanvasRenderingContext2D];

  const trace = (ctx: CanvasRenderingContext2D, points: XY[], close: boolean) => {
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, -y);
    if (close) ctx.closePath();
  };
  /** A wire, round on top. */
  const wire = (points: XY[], wide = 0.0048, close = false) => {
    trace(s, points, close);
    s.strokeStyle = '#000';
    s.lineWidth = wide;
    s.stroke();
    trace(r, points, close);
    for (const [w, h] of [[1, 0.6], [0.7, WIRE], [0.35, 0.95]] as const) {
      r.strokeStyle = grey(h);
      r.lineWidth = wide * w;
      r.stroke();
    }
  };
  /** A stone in its cell. */
  const cell = (points: XY[], color: string) => {
    trace(s, points, true);
    s.fillStyle = color;
    s.fill();
    trace(r, points, true);
    r.fillStyle = grey(SET);
    r.fill();
    wire(points, 0.0048, true);
  };
  const grain = (x: number, y: number, size: number) => {
    const g = r.createRadialGradient(x, -y, 0, x, -y, size);
    for (const [at, h] of [[0, 1], [0.5, 0.93], [0.8, 0.72], [1, 0.3]] as const) g.addColorStop(at, grey(h));
    r.fillStyle = g;
    s.fillStyle = '#000';
    for (const ctx of [r, s]) {
      ctx.beginPath();
      ctx.arc(x, -y, size, 0, 7);
      ctx.fill();
    }
  };
  /** Grains along a line, touching. */
  const grains = (points: XY[], size = 0.0052) => {
    let left = 0;
    for (let i = 1; i < points.length; i++) {
      const [[x0, y0], [x1, y1]] = [points[i - 1]!, points[i]!];
      const l = Math.hypot(x1 - x0, y1 - y0);
      for (; left < l; left += size * 2.1) grain(x0 + ((x1 - x0) * left) / l, y0 + ((y1 - y0) * left) / l, size);
      left -= l;
    }
  };
  const range = (a: number, b: number, count: number) => Array.from({ length: count + 1 }, (_, i) => a + ((b - a) * i) / count);
  /** A petal from one point to another. */
  const petal = ([x0, y0]: XY, [x1, y1]: XY, wide: number): XY[] => {
    const l = Math.hypot(x1 - x0, y1 - y0);
    const [dx, dy] = [(x1 - x0) / l, (y1 - y0) / l];
    const side = (k: number) => range(0, 1, 14).map((t): XY => {
      const w = k * wide * Math.sin(Math.PI * t ** 0.75) ** 0.8;
      return [x0 + dx * l * t - dy * w, y0 + dy * l * t + dx * w];
    });
    return [...side(1), ...side(-1).reverse()];
  };

  // The loop: two rows of feathers, round from one side of the crossing to the other.
  const lean = Math.asin((loop.r - loop.tip) / loop.h);
  const straight = loop.h * Math.cos(lean);
  const round = loop.r * (Math.PI + 2 * lean);
  const length = 2 * straight + round;
  /** A point of the band, `t` along it and `off` outwards from its middle. */
  const band = (t: number, off: number): XY => {
    let [a, back] = [-lean, 0];
    if (t < straight) back = straight - t;
    else if (t > straight + round) [a, back] = [Math.PI + lean, straight + round - t];
    else a += (t - straight) / loop.r;
    const [x, y] = [Math.cos(a) * loop.r + Math.sin(a) * back, loop.y + loop.h + Math.sin(a) * loop.r - Math.cos(a) * back];
    const wide = loop.wide * (0.72 + 0.28 * Math.min(1, Math.max(0, (y - 0.1) / 0.6))) - bevel;
    return [x + Math.cos(a) * off * wide, y + Math.sin(a) * off * wide];
  };
  const [from, to, feathers] = [0.13, length - 0.13, 58];
  const step = (to - from) / feathers;
  for (let i = 0; i < feathers; i++) {
    const t = from + i * step;
    const lay = [lapis, turquoise, lapis, carnelian];
    const row = (a: number, b: number, shift: number, color: string) => {
      const across = range(a, b, 6);
      cell([...across.map((o) => band(t + shift * Math.abs(o), o)), ...across.reverse().map((o) => band(t + step + shift * Math.abs(o), o))], color);
      // Its quill, and barbs.
      wire([band(t + step / 2 + shift * Math.abs(a), a * 0.95 + b * 0.05), band(t + step / 2 + shift * Math.abs(b), a * 0.2 + b * 0.8)], 0.0018);
    };
    row(0.1, 0.8, 0.022, lay[i % 4]!);
    row(-0.1, -0.8, 0.022, lay[(i + 2) % 4]!);
  }
  const all = range(from, to, 260);
  wire(all.map((t) => band(t, 0)), 0.007);
  for (const side of [-1, 1]) {
    wire(all.map((t) => band(t, side * 0.8)), 0.005);
    grains(all.map((t) => band(t, side * 0.98)));
  }
  for (const t of range(from, to, 29)) grain(...band(t, 0), 0.0062);

  // The limbs, each laid out along its own length.
  const limb = (o: { from: number; to: number; long: number }, place: (along: number, across: number) => XY) => {
    const wide = (a: number) => o.from + (o.to - o.from) * (a / o.long) ** 2 - bevel;
    const at = (a: number, across: number) => place(a, across * wide(a));
    const edge = (side: number, a: number, b: number) => range(a, b, 40).map((t) => at(t, side));
    const across = (a: number) => [at(a, -0.86), at(a, 0.86)];
    return {
      at,
      wide,
      across,
      rim(a: number, b: number) {
        for (const side of [-1, 1]) {
          grains(edge(side * 0.97, a, b));
          wire(edge(side * 0.84, a, b), 0.0045);
        }
      },
      chevrons(a: number, b: number, count: number) {
        const gap = (b - a) / count;
        for (let i = 0; i < count; i++) {
          const [t, color] = [a + i * gap, [turquoise, lapis, carnelian, lapis][i % 4]!];
          for (const side of [-1, 1]) cell([at(t, 0), at(t + gap, 0), at(t + gap + 0.014, side * 0.82), at(t + 0.014, side * 0.82)], color);
        }
        wire(range(a, b, 20).map((t) => at(t, 0)), 0.005);
      },
      /** A lotus open towards `b`. */
      lotus(a: number, b: number) {
        for (const [fan, colors] of [[[-0.72, -0.36, 0, 0.36, 0.72], [lapis, turquoise]], [[-0.54, -0.18, 0.18, 0.54], [carnelian, orpiment]]] as const) {
          fan.forEach((f, i) => {
            const shape = petal(at(a, f * 0.45), at(b - Math.abs(f) * 0.016, f), wide(b) * 0.17);
            cell(shape, colors[i % 2]!);
            wire([at(a + (b - a) * 0.2, f * 0.55), at(a + (b - a) * 0.75, f * 0.86)], 0.0018);
          });
        }
      },
    };
  };
  for (const side of [-1, 1]) {
    const arm = limb({ ...arms }, (a, b) => [side * a, arms.y + b]);
    const end = arms.long - bevel;
    arm.chevrons(0.135, 0.41, 15);
    wire(arm.across(0.43), 0.007);
    grains(arm.across(0.443));
    wire(arm.across(0.456), 0.007);
    arm.lotus(0.462, end - 0.018);
    arm.rim(0.12, end - 0.006);
    grains(arm.across(end - 0.008));
  }
  const shaft = limb({ ...stem }, (a, b) => [b, arms.y - a]);
  const foot = stem.long - bevel;
  shaft.chevrons(0.135, 0.26, 7);
  shaft.lotus(0.99, foot - 0.02);
  for (const a of [0.285, 0.955]) {
    wire(shaft.across(a), 0.006);
    grains(shaft.across(a + 0.012));
    wire(shaft.across(a + 0.024), 0.006);
  }
  shaft.rim(0.12, foot - 0.006);
  grains(shaft.across(foot - 0.008));
  // The signs, cut between them.
  r.textAlign = 'center';
  r.textBaseline = 'middle';
  const [top, bottom] = [0.322, 0.945];
  const room = (bottom - top) / CARVED.length;
  CARVED.forEach((signs, i) => {
    const y = top + room * (i + 0.5);
    // As tall as there's room for, if that's not too wide. Canvas text is set in
    // whole pixels, so it's drawn large and scaled.
    r.font = '100px Hieroglyphs';
    const size = Math.min(room * 1.02, (shaft.wide(y) * 1.5 * 100) / r.measureText(signs).width);
    r.save();
    r.translate(0, y - arms.y + size * 0.08);
    r.scale(size / 100, size / 100);
    for (const [w, h] of [[7, 0.36], [4, CUT]] as const) {
      r.lineWidth = w;
      r.strokeStyle = grey(h);
      r.strokeText(signs, 0, 0);
    }
    r.restore();
  });
  return { relief: r.canvas, stones: s.canvas };
}

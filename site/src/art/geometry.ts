// Drawing by numbers: what the pieces of jewellery in art/ are made with. A
// piece is cells of colored stone set in gold, as in Egyptian cloisonné. The
// server draws it as SVG (svg.ts), and the browser over that as metal and
// stone, lit from wherever the pointer is (scripts/inlay.ts).

export type Point = [number, number];

/** A cell of stone. Cells are laid in order: a later one is set over those before it. */
export interface Cell {
  /** Its outline, as an SVG path. */
  d: string;
  /** Its color, as #rrggbb. */
  c: string;
}

export interface Art {
  /** Where its frame begins, if not at 0. */
  left?: number;
  width: number;
  height: number;
  /** The width of the gold between cells. */
  wire: number;
  cells: Cell[];
}

/** The stones, as the jewellers had them, and glass for those they hadn't. */
export const STONE = {
  lapis: '#1c3fb4',
  night: '#12246b',
  turquoise: '#17b3a3',
  carnelian: '#cf3a1c',
  orpiment: '#f0ac24',
  calcite: '#efe5cf',
  obsidian: '#0b0c14',
};

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const n = (x: number) => Math.round(x * 10) / 10;

/** A closed path through points, with straight sides. */
export const polygon = (points: Point[]) => `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`;

/** A smooth curve through points (Catmull–Rom), as `steps` points a span. */
export function spline(points: Point[], steps = 10, closed = false): Point[] {
  const out: Point[] = [];
  const count = points.length;
  const at = (i: number) => (closed ? points[(i + count) % count]! : points[Math.max(0, Math.min(count - 1, i))]!);
  for (let i = 0; i < (closed ? count : count - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const f = (k: 0 | 1) =>
        0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3);
      out.push([f(0), f(1)]);
    }
  }
  if (!closed) out.push(points[count - 1]!);
  return out;
}

/** A smooth closed outline through points. */
export const blob = (points: Point[], steps = 8) => polygon(spline(points, steps, true));

export const ellipse = (x: number, y: number, rx: number, ry = rx, turn = 0) =>
  polygon(
    Array.from({ length: 48 }, (_, i): Point => {
      const a = (i / 48) * Math.PI * 2;
      const [u, v] = [Math.cos(a) * rx, Math.sin(a) * ry];
      return [x + u * Math.cos(turn) - v * Math.sin(turn), y + u * Math.sin(turn) + v * Math.cos(turn)];
    }),
  );

/** The part of a curve from `t0` to `t1`, by length, as `count` points with their directions. */
export function along(curve: Point[], t0: number, t1: number, count: number): { p: Point; dir: Point; t: number }[] {
  const lengths = [0];
  for (let i = 1; i < curve.length; i++) lengths.push(lengths[i - 1]! + Math.hypot(curve[i]![0] - curve[i - 1]![0], curve[i]![1] - curve[i - 1]![1]));
  const total = lengths.at(-1)!;
  const point = (t: number): Point => {
    const want = Math.max(0, Math.min(1, t)) * total;
    let i = 1;
    while (i < curve.length - 1 && lengths[i]! < want) i++;
    const f = (want - lengths[i - 1]!) / (lengths[i]! - lengths[i - 1]! || 1);
    return [mix(curve[i - 1]![0], curve[i]![0], f), mix(curve[i - 1]![1], curve[i]![1], f)];
  };
  return Array.from({ length: count }, (_, i) => {
    const t = mix(t0, t1, i / (count - 1));
    const [a, b] = [point(t - 0.004), point(t + 0.004)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { p: point(t), dir: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] as Point, t };
  });
}

/** A band that follows a curve, as wide as `width` says at each point, from `t0` to `t1`. */
export function ribbon(curve: Point[], width: (t: number) => number, t0 = 0, t1 = 1, count = 24): string {
  const spine = along(curve, t0, t1, count);
  const side = (s: number) => spine.map(({ p, dir, t }): Point => [p[0] - dir[1] * s * width(t) * 0.5, p[1] + dir[0] * s * width(t) * 0.5]);
  return polygon([...side(1), ...side(-1).reverse()]);
}

/** A ribbon cut into cells, whose colors repeat. `lengths` says how long each is beside the others. */
export function banded(curve: Point[], width: (t: number) => number, colors: string[], lengths: number[], t0 = 0, t1 = 1): Cell[] {
  const total = lengths.reduce((a, b) => a + b, 0);
  let at = 0;
  return lengths.map((l, i) => {
    const [a, b] = [mix(t0, t1, at / total), mix(t0, t1, (at += l) / total)];
    return { d: ribbon(curve, width, a, b, 12), c: colors[i % colors.length]! };
  });
}

/** One feather: narrow at `from`, round at its end. */
export function feather(from: Point, to: Point, w0: number, w1: number): string {
  const l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  const [dx, dy] = [(to[0] - from[0]) / l, (to[1] - from[1]) / l];
  const at = (u: number, v: number): Point => [from[0] + dx * u - dy * v, from[1] + dy * u + dx * v];
  const r = w1 / 2;
  const tip = Array.from({ length: 9 }, (_, i): Point => {
    const a = Math.PI * (i / 8 - 0.5);
    return at(l - r + Math.cos(a) * r, Math.sin(a) * r);
  });
  return polygon([at(0, -w0 / 2), ...tip, at(0, w0 / 2)]);
}

export interface Wing {
  /** The leading edge, from shoulder to tip. */
  edge: Point[];
  /** Each row of feathers, from the edge out: how many, how long at the shoulder and the tip, and their stones. */
  rows: { count: number; reach: [number, number]; colors: string[]; tips?: string }[];
  /** Which way feathers point, in radians, at the shoulder and the tip. */
  fan: [number, number];
  /** The stones of the leading edge. */
  colors: string[];
}

/** A wing, its longest feathers laid first and the leading edge last. */
export function wing(o: Wing): Cell[] {
  const cells: Cell[] = [];
  for (const row of [...o.rows].reverse()) {
    const roots = along(o.edge, 0.02, 0.98, row.count);
    const gap = Math.hypot(roots[1]!.p[0] - roots[0]!.p[0], roots[1]!.p[1] - roots[0]!.p[1]);
    roots.forEach(({ p, t }, i) => {
      const a = mix(o.fan[0], o.fan[1], t);
      const reach = mix(row.reach[0], row.reach[1], Math.sin((t * Math.PI) / 2));
      const to: Point = [p[0] + Math.cos(a) * reach, p[1] + Math.sin(a) * reach];
      const [w0, w1] = [gap * 1.1, gap * 1.42];
      if (row.tips) cells.push({ d: feather(p, to, w0, w1), c: row.tips });
      const f = row.tips ? 0.8 : 1;
      cells.push({ d: feather(p, [mix(p[0], to[0], f), mix(p[1], to[1], f)], w0, w1 * (row.tips ? 0.98 : 1)), c: row.colors[i % row.colors.length]! });
    });
  }
  cells.push(...banded(o.edge, (t) => mix(34, 16, t), o.colors, Array.from({ length: 15 }, (_, i) => (i % 2 ? 0.45 : 1))));
  return cells;
}

/** The same, seen in a mirror standing at `x`. */
export function mirror(cells: Cell[], x: number): Cell[] {
  return cells.map(({ d, c }) => ({ d: d.replace(/([ML])(-?[\d.]+) /g, (_, m, v) => `${m}${n(2 * x - Number(v))} `), c }));
}

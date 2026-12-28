// Where everything on a secret ankh is (docs/secret-ankh.md), in units of its own, 900
// by 1,462: the loop, arms and stem, the cells that signs are in, and the suns that a
// reader finds it by. What's here and in picture/signs.json never changes, or the
// pictures that people have couldn't be read.

export type Point = [number, number];

/** The radii of a sun's edges: its dot, the gold around that, its red ring, and a gold rim. */
export const SUN = { dot: 13, gap: 21.5, ring: 30, rim: 37 };
/** The most room a sign takes, in a cell of size 1. */
export const BOX = { w: 70, h: 88 };

export const X = 450;
/** The middle of the crossbar, where the loop comes to its point. */
export const Y = 724;
export const [WIDTH, HEIGHT] = [900, 1462];
export const FOOT = HEIGHT - 14;
/** Half the width of the loop's band, and how much of an edge the gold has around the glass. */
export const BAND = 104;
const EDGE = 17;
/** Half a wall between two cells. */
export const WALL = 3.5;

export interface Cell {
  /** Its corners and what's between them, clockwise from the sign's top left. */
  outline: Point[];
  at: Point;
  /** How far its sign is turned, in degrees. */
  turn: number;
  size: number;
  glass: string;
}

const LAPIS = '#17337f';
const TURQUOISE = '#0f6a70';
const CARNELIAN = '#8a2414';

// The loop: a teardrop, from its point, around by the right, and back.

export const STEPS = 1440;
export const LOOP: Point[] = Array.from({ length: STEPS + 1 }, (_, i) => {
  const t = (i / STEPS) * 2 * Math.PI;
  return [X + 292 * Math.sin(t) * Math.sin(t / 2) ** 0.72, 420 + 304 * Math.cos(t)];
});
const TOP = LOOP[STEPS / 2]!;

/** A point beside the loop's middle line, `out` from it. */
export function beside(i: number, out: number): Point {
  const [a, b, c] = [LOOP[i - 1]!, LOOP[i]!, LOOP[i + 1]!];
  const [dx, dy] = [c[0] - a[0], c[1] - a[1]];
  const d = Math.hypot(dx, dy);
  return [b[0] - (dy / d) * out, b[1] + (dx / d) * out];
}

/** Cells along one side of the loop, between two distances from its middle line. */
function ring(count: number, inner: number, outer: number, from: number, to: number, glass: string): Cell[] {
  const middle = (inner + outer) / 2;
  const path: { i: number; l: number }[] = [];
  let l = 0;
  let last: Point | undefined;
  for (let i = STEPS / 2 - 1; i > 2; i--) {
    const q = beside(i, middle);
    if (q[0] < X + from || q[1] > to) {
      if (last) break;
      continue;
    }
    if (last) l += Math.hypot(q[0] - last[0], q[1] - last[1]);
    last = q;
    path.push({ i, l });
  }
  const find = (at: number) => path.find((s) => s.l >= at)?.i ?? path.at(-1)!.i;
  return Array.from({ length: count }, (_, k): Cell => {
    const [a, b, m] = [find((l * k) / count + WALL), find((l * (k + 1)) / count - WALL), find((l * (k + 0.5)) / count)];
    const steps = Array.from({ length: 9 }, (_, s) => Math.round(a + ((b - a) * s) / 8));
    const at = beside(m, middle);
    const [ex, ey] = beside(m, outer);
    return {
      outline: [...steps.map((i) => beside(i, outer)), ...steps.reverse().map((i) => beside(i, inner))],
      at,
      turn: (Math.atan2(ex - at[0], at[1] - ey) * 180) / Math.PI,
      size: Math.min((l / count - 2 * WALL) / 76, (outer - inner) / 96),
      glass,
    };
  });
}
const mirror = (c: Cell): Cell => ({ ...c, outline: c.outline.map(([x, y]): Point => [2 * X - x, y]), at: [2 * X - c.at[0], c.at[1]], turn: -c.turn });

/** Half the crossbar's height so far from the middle, and half the stem's width so far down: both flare. */
export const armHalf = (d: number) => 88 + 34 * (d / 436) ** 2;
export const stemHalf = (y: number) => 122 + 30 * ((y - Y) / (FOOT - Y)) ** 2;

/** A cell between straight sides, with its top and bottom, or sides, following the flare. */
function box(corner: (u: number, v: number) => Point, glass: string): Cell {
  const at = corner(0.5, 0.5);
  const [l, r, t, b] = [corner(0, 0.5), corner(1, 0.5), corner(0.5, 0), corner(0.5, 1)];
  const edge = [0, 0.25, 0.5, 0.75, 1];
  return {
    outline: [...edge.map((u) => corner(u, 0)), ...edge.slice(1).map((v) => corner(1, v)), ...edge.slice(0, -1).reverse().map((u) => corner(u, 1)), ...edge.slice(1, -1).reverse().map((v) => corner(0, v))],
    at,
    turn: 0,
    size: Math.min(Math.abs(r[0] - l[0]) / 78, Math.abs(b[1] - t[1]) / 96),
    glass,
  };
}

const [ARM_FROM, ARM_WIDE] = [100, 77];
const arms = [0, 1, 2].flatMap((col) =>
  [-1, 1].map((row) =>
    box((u, v) => {
      const d = ARM_FROM + ARM_WIDE * col + WALL + u * (ARM_WIDE - 2 * WALL);
      const h = armHalf(d) - EDGE;
      return [X + d, Y + (row < 0 ? -h + v * (h - WALL) : WALL + v * (h - WALL))];
    }, CARNELIAN),
  ),
);

export const [PLATE_FROM, PLATE_TO] = [Y + 108, Y + 250];
const ROW = (FOOT - EDGE - PLATE_TO - 4) / 5;
const stemCell = (row: number, col: number) =>
  box((u, v) => {
    const y = PLATE_TO + 4 + row * ROW + WALL + v * (ROW - 2 * WALL);
    const w = stemHalf(y) - EDGE;
    return [X - w + ((2 * w) / 3) * col + WALL + u * ((2 * w) / 3 - 2 * WALL), y];
  }, col === 1 ? TURQUOISE : LAPIS);
export const plate = box((u, v) => {
  const y = PLATE_FROM + v * (PLATE_TO - PLATE_FROM);
  const w = stemHalf(y) - EDGE - WALL;
  return [X - w + u * 2 * w, y];
}, LAPIS);

/** A band of the loop, clockwise from its top. */
const around = (right: Cell[]) => [...right, ...right.map(mirror).reverse()];
/** An arm's two rows, each from left to right. */
const rows = (arm: Cell[]) => [...arm].sort((a, b) => Math.sign(a.at[1] - Y) - Math.sign(b.at[1] - Y) || a.at[0] - b.at[0]);
/** In the order they're read: the loop's outer band and its inner one, the left arm and the right, and down the stem. */
export const CELLS: Cell[] = [...around(ring(10, WALL, BAND - EDGE, 64, 570, LAPIS)), ...around(ring(7, EDGE - BAND, -WALL, 62, 522, TURQUOISE)), ...rows(arms.map(mirror)), ...rows(arms)];
for (let row = 0; row < 5; row++) for (const col of [0, 1, 2]) if (row < 4 || col !== 1) CELLS.push(stemCell(row, col));
const footSun: Point = stemCell(4, 1).at;
export const SUNS: Point[] = [TOP, [X + 382, Y], footSun, [X - 382, Y], [X, Y]];

/** Glass with no signs in it: behind the suns, and a fan of feathers that rises from the middle one to the loop. */
export const PLAIN: Cell[] = [];
const arcs = (o: number) => Array.from({ length: 13 }, (_, k) => beside(STEPS / 2 - 42 + k * 7, o));
PLAIN.push({ ...plate, outline: [...arcs(BAND - EDGE), ...arcs(EDGE - BAND).reverse()], glass: CARNELIAN });
const end = box((u, v) => {
  const d = ARM_FROM + 3 * ARM_WIDE + WALL + u * (436 - EDGE - ARM_FROM - 3 * ARM_WIDE - WALL);
  const h = armHalf(d) - EDGE;
  return [X + d, Y - h + 2 * v * h];
}, LAPIS);
PLAIN.push(end, mirror(end), stemCell(4, 1));

const inside = ([x, y]: Point, c: Point[]) => {
  let odd = false;
  c.forEach(([ax, ay], i) => {
    const [bx, by] = c[(i + 1) % c.length]!;
    if (ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) odd = !odd;
  });
  return odd;
};
/** Is there bare gold here, clear of the edges? */
const bare = (q: Point) =>
  !CELLS.some((c) => inside(q, c.outline)) &&
  (Math.abs(q[1] - Y) < armHalf(Math.abs(q[0] - X)) - EDGE || Math.min(...LOOP.filter((_, i) => i % 6 === 0).map((l) => Math.hypot(l[0] - q[0], l[1] - q[1]))) < BAND - EDGE);
const FEATHERS = 18;
const [SPREAD, ROOT] = [78, 84];
for (let i = 0; i < FEATHERS; i++) {
  const wide = (2 * SPREAD) / FEATHERS;
  const from = -SPREAD + i * wide;
  const ray = (degrees: number, d: number): Point => [X + d * Math.sin((degrees * Math.PI) / 180), Y - d * Math.cos((degrees * Math.PI) / 180)];
  const tip = Math.min(
    ...[0, 0.5, 1].map((u) => {
      let d = ROOT;
      while (d < 260 && bare(ray(from + u * wide, d + 2))) d += 2;
      return d;
    }),
  );
  const long = tip - 2 * WALL;
  if (long - ROOT < 9) continue;
  const gap = (d: number) => (WALL * 0.62 * 180) / Math.PI / d;
  const round = Math.min(12, (long - ROOT) / 2);
  const outline = [ray(from + gap(ROOT), ROOT), ray(from + gap(long), long - round), ray(from + wide * 0.25, long - round * 0.3), ray(from + wide * 0.5, long), ray(from + wide * 0.75, long - round * 0.3), ray(from + wide - gap(long), long - round), ray(from + wide - gap(ROOT), ROOT)];
  const k = i < FEATHERS / 2 ? i : FEATHERS - 1 - i;
  PLAIN.push({ ...plate, outline, glass: [LAPIS, CARNELIAN, TURQUOISE][k % 3]! });
}

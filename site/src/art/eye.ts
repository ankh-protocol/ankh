// The Eye of Ra: a falcon's right eye, the sun. (The left is Horus's, the
// moon.) Its front is on the right, and its markings sweep back to the left.
// The iris isn't a cell: it's drawn where it looks, by scripts/eye.ts, or by
// the SVG until that runs.

import { type Art, banded, mix, type Point, polygon, ribbon, spline, STONE } from './geometry.ts';

/** The opening of the lids: `x` from corner to corner, with the lids' height at each end and in between. */
export const LIDS = { x0: 262, x1: 902, y0: 392, y1: 428, up: 150, down: 104, lean: 1.14 };
/** Where the iris rests, how big it is, and how far it goes. */
export const IRIS = { x: 596, y: 372, r: 116, reachX: 128, reachY: 34 };

const arc = (s: number) => Math.sin(Math.PI * s ** LIDS.lean) ** 0.9;
const base = (s: number) => mix(LIDS.y0, LIDS.y1, s);
const X = (s: number) => mix(LIDS.x0, LIDS.x1, s);
const upper = (s: number, off = 0): Point => [X(s), base(s) - LIDS.up * arc(s) - off];
const lower = (s: number, off = 0): Point => [X(s), base(s) + LIDS.down * arc(s) + off];
const steps = (count: number, a = 0, b = 1) => Array.from({ length: count + 1 }, (_, i) => mix(a, b, i / count));

const { lapis, turquoise, carnelian, orpiment, calcite } = STONE;

const almond = polygon([...steps(60).map((s) => upper(s)), ...steps(60).reverse().slice(1, -1).map((s) => lower(s))]);

// The painted line round the eye, from its front corner back to the long tail.
const upperLine = spline([[940, 452], ...steps(14, 0.97, 0.06).map((s) => upper(s, 30)), [214, 372], [130, 372], [40, 372]], 6);
const lowerLine = spline([[925, 462], ...steps(14, 0.95, 0.08).map((s) => lower(s, 28)), [240, 424]], 6);
const brow = spline([[985, 318], [900, 232], [760, 148], [590, 118], [400, 146], [220, 220], [40, 262]], 14);

// What falls from the eye: a falcon's cheek mark, and the line that curls.
const tear = spline([[752, 548], [764, 610], [786, 676], [800, 742]], 10);
const curl: Point[] = [
  ...spline([[640, 548], [566, 606], [470, 660], [372, 684]], 12),
  ...Array.from({ length: 64 }, (_, i): Point => {
    const t = i / 63;
    const a = Math.PI * (0.5 + 2.55 * t);
    const r = mix(78, 17, t ** 0.8);
    return [350 + Math.cos(a) * r * 1.06, 607 + Math.sin(a) * r];
  }),
];

export const eye: Art = {
  width: 1030,
  height: 790,
  wire: 8,
  cells: [
    ...banded(brow, (t) => mix(54, 27, t), [lapis, orpiment, turquoise, orpiment], Array.from({ length: 27 }, (_, i) => (i % 2 ? 0.28 : 1))),
    ...banded(tear, (t) => mix(66, 18, t), [turquoise, carnelian, lapis], [1, 0.4, 1.8]),
    ...banded(curl, (t) => mix(44, 20, t), [lapis, carnelian, turquoise, carnelian], Array.from({ length: 21 }, (_, i) => (i % 2 ? 0.26 : 1))),
    { d: ribbon(upperLine, (t) => mix(26, 40, t), 0, 0.72, 80), c: lapis },
    ...banded(upperLine, (t) => mix(26, 40, t), [turquoise, carnelian, lapis], [0.35, 0.2, 1.5], 0.72, 1),
    { d: ribbon(lowerLine, (t) => mix(24, 32, t) * (1 - 0.6 * t ** 6), 0, 1, 80), c: lapis },
    { d: almond, c: calcite },
    // The corners, red as they are in life.
    { d: polygon([...steps(8, 0.9, 1).map((s) => upper(s)), ...steps(8, 0.9, 0.999).reverse().map((s) => lower(s)), [X(0.875), base(0.875) + 10]]), c: carnelian },
    { d: polygon([...steps(8, 0.001, 0.075).map((s) => upper(s)), [X(0.1), base(0.1)], ...steps(8, 0, 0.075).reverse().map((s) => lower(s))]), c: carnelian },
  ],
};

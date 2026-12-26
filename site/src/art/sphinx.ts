// The sphinx, before a pyramid of seven courses: the root's signature is a tree
// of trees, seven layers high, with the key at its top (FIPS 205, SLH-DSA-SHA2-128s).

import { type Art, blob, type Cell, ellipse, feather, mix, polygon, type Point, ribbon, spline, STONE } from './geometry.ts';

const { lapis, night, turquoise, carnelian, orpiment, calcite, obsidian } = STONE;

const COURSES = 7;
const APEX: Point = [470, 62];
const BASE = 742;
const HALF = 412;

const pyramid: Cell[] = Array.from({ length: COURSES }, (_, i) => {
  const [y0, y1] = [mix(APEX[1], BASE, i / COURSES), mix(APEX[1], BASE, (i + 1) / COURSES)];
  const half = (y: number) => (HALF * (y - APEX[1])) / (BASE - APEX[1]);
  if (i === 0) return [{ d: polygon([APEX, [APEX[0] + half(y1), y1], [APEX[0] - half(y1), y1]]), c: orpiment }];
  const count = i * 2 + 1;
  return Array.from({ length: count }, (_, k) => {
    const x = (t: number, y: number) => APEX[0] + half(y) * (2 * t - 1);
    const [a, b] = [k / count, (k + 1) / count];
    return { d: polygon([[x(a, y0), y0], [x(b, y0), y0], [x(b, y1), y1], [x(a, y1), y1]]), c: (k + i) % 2 ? lapis : night };
  });
}).flat();

/** The striped headcloth: bands from the brow back and down. */
const nemes: Cell[] = [
  { d: blob([[270, 378], [290, 322], [350, 296], [412, 320], [446, 388], [462, 470], [448, 540], [400, 560], [336, 520], [312, 430]], 10), c: lapis },
  ...Array.from({ length: 7 }, (_, i): Cell => {
    const t = i / 6;
    return {
      d: ribbon(
        spline([[mix(318, 330, t), mix(330, 512, t)], [mix(368, 400, t), mix(318, 520, t)], [mix(414, 458, t), mix(340, 506, t)]], 8),
        () => 13,
      ),
      c: orpiment,
    };
  }),
];
/** The part of it that hangs before the shoulder. */
const lappet: Cell[] = Array.from({ length: 8 }, (_, i) => {
  const at = (t: number): [Point, Point] => [[mix(306, 286, t), mix(470, 660, t)], [mix(352, 350, t), mix(478, 660, t)]];
  const [[a, b], [c, d]] = [at(i / 8), at((i + 1) / 8)];
  return { d: polygon([a, b, d, c]), c: i % 2 ? orpiment : lapis };
});

/** A folded wing, as sphinxes have, its longest feathers underneath. */
const folded: Cell[] = [
  { count: 6, reach: 210, w: 25, colors: [night, lapis], x: 440, y: 566 },
  { count: 6, reach: 120, w: 24, colors: [turquoise], x: 428, y: 562 },
  { count: 6, reach: 56, w: 23, colors: [carnelian], x: 418, y: 560 },
].flatMap(({ count, reach, w, colors, x, y }) =>
  Array.from({ length: count }, (_, i): Cell => {
    const from: Point = [x - i * 5, y + i * 18];
    return { d: feather(from, [from[0] + reach * (1 - i * 0.05), from[1] + reach * (0.2 - i * 0.035)], w, w), c: colors[i % colors.length]! };
  }),
);

export const sphinx: Art = {
  width: 900,
  height: 900,
  wire: 5.5,
  cells: [
    ...pyramid,
    // The tail, round the haunch.
    { d: ribbon(spline([[800, 772], [846, 716], [836, 650], [796, 622], [770, 640]], 12), (t) => mix(20, 26, t)), c: calcite },
    // Back, belly and breast.
    { d: blob([[330, 560], [430, 520], [560, 556], [690, 574], [780, 640], [808, 730], [796, 788], [560, 792], [360, 790], [286, 740], [290, 640]], 10), c: calcite },
    ...folded,
    // The haunch and the hind foot.
    { d: blob([[640, 640], [710, 604], [778, 644], [800, 722], [778, 780], [690, 786], [628, 736]], 10), c: calcite },
    { d: blob([[520, 764], [560, 746], [700, 752], [780, 768], [780, 792], [540, 794]], 8), c: calcite },
    // The forelegs.
    { d: blob([[92, 770], [116, 742], [180, 736], [290, 706], [372, 668], [420, 720], [410, 788], [240, 794], [104, 794]], 8), c: calcite },
    ...[118, 142, 166].map((x): Cell => ({ d: ribbon([[x, 758], [x - 5, 788]], () => 9), c: carnelian })),
    ...nemes,
    // The broad collar, then the face over it.
    ...lappet,
    { d: ribbon(spline([[250, 492], [262, 540], [250, 592], [232, 606]], 8), (t) => mix(20, 27, t)), c: lapis },
    {
      d: polygon([...spline([[280, 366], [262, 372], [256, 400], [244, 426], [232, 444], [246, 452], [242, 464], [248, 472], [243, 482], [250, 500], [272, 508], [312, 492], [330, 456], [326, 400], [312, 366]], 5)]),
      c: calcite,
    },
    { d: ribbon(spline([[262, 412], [282, 404], [304, 414]], 8), (t) => 4 + 13 * Math.sin(Math.PI * t)), c: obsidian },
    { d: ribbon(spline([[258, 390], [280, 382], [310, 392]], 8), () => 8), c: lapis },
    { d: ribbon(spline([[266, 380], [292, 358], [318, 362], [330, 396]], 8), () => 15), c: orpiment },
    // The cobra on the brow.
    { d: ribbon(spline([[274, 368], [248, 356], [242, 330], [254, 306], [244, 290]], 8), (t) => 9 + 13 * Math.sin(Math.PI * t) ** 2), c: turquoise },
    { d: ellipse(237, 284, 14, 8, -0.3), c: orpiment },
    // The plinth.
    ...Array.from({ length: 17 }, (_, i): Cell => ({ d: polygon([[56 + i * 47, 806], [103 + i * 47, 806], [103 + i * 47, 846], [56 + i * 47, 846]]), c: [lapis, orpiment, turquoise, orpiment][i % 4]! })),
  ],
};

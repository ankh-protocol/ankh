// Khepri, the scarab who rolls the sun through the night to be born again, on
// two pairs of wings that cross as an X.

import { type Art, blob, type Cell, ellipse, mirror, mix, polygon, ribbon, spline, STONE, wing } from './geometry.ts';

const { lapis, night, turquoise, carnelian, orpiment } = STONE;
const CX = 450;

const upper = wing({
  edge: spline([[508, 384], [600, 300], [710, 206], [848, 116]], 14),
  rows: [
    { count: 16, reach: [54, 34], colors: [turquoise] },
    { count: 15, reach: [112, 78], colors: [lapis], tips: turquoise },
    { count: 13, reach: [176, 150], colors: [night, lapis], tips: orpiment },
  ],
  fan: [1.1, 0.5],
  colors: [lapis, orpiment, turquoise, orpiment],
});
const lower = wing({
  edge: spline([[508, 560], [600, 636], [710, 726], [848, 806]], 14),
  rows: [
    { count: 16, reach: [54, 34], colors: [orpiment] },
    { count: 15, reach: [112, 78], colors: [carnelian], tips: orpiment },
    { count: 13, reach: [176, 150], colors: ['#7f1d14', carnelian], tips: turquoise },
  ],
  fan: [-1.1, -0.5],
  colors: [carnelian, orpiment, lapis, orpiment],
});

const legs: Cell[] = [
  { d: ribbon(spline([[506, 344], [548, 296], [540, 238], [502, 204]], 10), (t) => mix(26, 13, t)), c: turquoise },
  { d: ribbon(spline([[506, 602], [546, 652], [536, 712], [500, 744]], 10), (t) => mix(26, 13, t)), c: turquoise },
];

const back = blob([[456, 398], [530, 396], [556, 460], [544, 548], [508, 612], [456, 636]], 10);
const ridge = (off: number) => ribbon(spline([[474 + off, 418], [486 + off * 1.3, 500], [466 + off, 596]], 10), () => 7);

export const scarab: Art = {
  left: -115,
  width: 1130,
  height: 900,
  wire: 5.5,
  cells: [
    ...upper,
    ...mirror(upper, CX),
    ...lower,
    ...mirror(lower, CX),
    ...legs,
    ...mirror(legs, CX),
    // The sun he rolls, and the ring that has no end.
    { d: ellipse(CX, 158, 78), c: carnelian },
    { d: ellipse(CX, 772, 46), c: lapis },
    { d: ellipse(CX, 772, 25), c: orpiment },
    { d: polygon([[CX - 58, 818], [CX + 58, 818], [CX + 58, 836], [CX - 58, 836]]), c: turquoise },
    { d: back, c: lapis },
    ...mirror([{ d: back, c: lapis }], CX),
    ...[0, 26].flatMap((off) => [{ d: ridge(off), c: turquoise }, ...mirror([{ d: ridge(off), c: turquoise }], CX)]),
    { d: blob([[352, 372], [378, 326], [450, 308], [522, 326], [548, 372], [536, 398], [450, 406], [364, 398]], 10), c: turquoise },
    { d: ribbon(spline([[366, 378], [450, 388], [534, 378]], 10), () => 13), c: carnelian },
    { d: polygon([[398, 318], [386, 284], [408, 288], [416, 262], [436, 276], [450, 250], [464, 276], [484, 262], [492, 288], [514, 284], [502, 318], [450, 306]]), c: night },
    { d: ellipse(410, 304, 9), c: orpiment },
    { d: ellipse(490, 304, 9), c: orpiment },
  ],
};

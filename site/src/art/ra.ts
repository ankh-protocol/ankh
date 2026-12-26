// Ra as a falcon, the sun on his head and life in his claws, after the
// pectorals in Tutankhamun's tomb.

import { type Art, blob, type Cell, ellipse, feather, mirror, mix, polygon, type Point, ribbon, spline, STONE, wing } from './geometry.ts';

const { lapis, night, turquoise, carnelian, orpiment, calcite, obsidian } = STONE;
const CX = 450;

const right = wing({
  edge: spline([[486, 398], [580, 352], [690, 330], [782, 274], [828, 176], [812, 84]], 14),
  rows: [
    { count: 17, reach: [66, 40], colors: [turquoise] },
    { count: 16, reach: [150, 92], colors: [lapis], tips: carnelian },
    { count: 14, reach: [262, 186], colors: [turquoise, lapis], tips: orpiment },
  ],
  fan: [1.42, 0.2],
  colors: [lapis, orpiment, carnelian, orpiment],
});

const tail: Cell[] = Array.from({ length: 7 }, (_, i) => {
  const s = i / 6 - 0.5;
  return { d: feather([CX + s * 62, 640], [CX + s * 210, 838 - Math.abs(s) * 34], 16, 38), c: i % 2 ? turquoise : lapis };
});
const tailBand: Cell = { d: polygon([[CX - 46, 646], [CX + 46, 646], [CX + 56, 682], [CX - 56, 682]]), c: carnelian };

/** The breast, in rows of scales. */
const scales: Cell[] = [];
for (let row = 8; row >= 0; row--) {
  const y = 392 + row * 31;
  const half = 82 * Math.sin(Math.PI * mix(0.3, 0.88, row / 8)) ** 0.8;
  const count = Math.max(2, Math.round(half / 14) + (row % 2));
  for (let i = 0; i < count; i++) {
    const x = CX + (count === 1 ? 0 : (i / (count - 1) - 0.5) * 2 * half * 0.86);
    scales.push({ d: feather([x, y - 14], [x, y + 28], 24, 27), c: row % 3 === 1 ? turquoise : row % 3 === 2 ? orpiment : lapis });
  }
}

/** A ring with no end, `šn`, held in a claw, and the ankh below it. */
const held = (side: 1 | -1): Cell[] => {
  const x = CX + side * 138;
  return [
    { d: ribbon(spline([[CX + side * 42, 616], [CX + side * 86, 654], [x - side * 6, 690]], 10), (t) => mix(38, 22, t)), c: orpiment },
    { d: ellipse(x, 724, 36), c: lapis },
    { d: ellipse(x, 724, 19), c: carnelian },
    { d: polygon([[x - 40, 760], [x + 40, 760], [x + 40, 774], [x - 40, 774]]), c: turquoise },
    { d: ellipse(x, 802, 13, 18), c: turquoise },
    { d: polygon([[x - 28, 822], [x + 28, 822], [x + 28, 834], [x - 28, 834]]), c: lapis },
    { d: polygon([[x - 7, 836], [x + 7, 836], [x + 10, 882], [x - 10, 882]]), c: turquoise },
  ];
};

const head: Point[] = [[392, 262], [412, 226], [452, 212], [494, 228], [512, 270], [510, 330], [524, 396], [450, 420], [380, 396], [398, 338], [394, 300]];

export const ra: Art = {
  left: -145,
  width: 1190,
  height: 900,
  wire: 5.5,
  cells: [
    ...right,
    ...mirror(right, CX),
    ...tail,
    ...held(1),
    ...held(-1),
    tailBand,
    ...scales,
    { d: blob(head), c: lapis },
    // The collar.
    { d: ribbon(spline([[384, 372], [450, 396], [518, 372]], 10), () => 17), c: carnelian },
    { d: ribbon(spline([[378, 390], [450, 416], [524, 390]], 10), () => 17), c: turquoise },
    // The face: pale cheek, hooked beak, and the mark below the eye.
    { d: blob([[398, 268], [424, 244], [462, 244], [478, 274], [468, 312], [436, 330], [408, 316]]), c: calcite },
    { d: blob([[402, 262], [378, 268], [358, 290], [354, 326], [370, 312], [392, 306], [408, 298]], 6), c: orpiment },
    { d: ribbon(spline([[436, 292], [440, 322], [430, 350]], 8), (t) => mix(24, 8, t)), c: night },
    { d: ribbon(spline([[450, 280], [482, 284], [504, 300]], 8), (t) => mix(16, 8, t)), c: night },
    { d: ellipse(434, 278, 17), c: orpiment },
    { d: ellipse(433, 278, 9), c: obsidian },
    // The sun, with the cobra that guards it.
    { d: ellipse(456, 128, 84), c: carnelian },
    { d: ribbon(spline([[424, 226], [394, 208], [384, 180], [394, 154], [386, 132]], 8), (t) => 12 + 18 * Math.sin(Math.PI * t) ** 2), c: turquoise },
    { d: ellipse(378, 126, 17, 10, -0.3), c: orpiment },
  ],
};

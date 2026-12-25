// The golden ankh on the homepage: its measures, in units of which it's about
// two high, with y upwards and 0 near its middle. scripts/ankh.ts casts it in
// gold from these, and its pictures (plates/) are of that.

export const FORM = {
  /** The loop: a drop, from its point up to a round of radius `r`, `h` above. */
  loop: { y: 0.13, h: 0.55, r: 0.3, tip: 0.035, wide: 0.094 },
  /** The arms and the stem: how long, and half as wide as they are at the crossing and at the end. */
  arms: { y: 0.1, long: 0.6, from: 0.078, to: 0.13 },
  stem: { long: 1.2, from: 0.08, to: 0.138 },
  /** The round over the crossing: its radius. */
  boss: 0.118,
  /** Half as deep as it is. */
  deep: 0.085,
  /** How much of its edges is cut away. */
  bevel: 0.032,
};

/** What its frame on the page has of the plane: left, top, width, height, with y downwards. */
export const VIEW = { x: -0.75, y: -1.15, w: 1.5, h: 2.3 };

// The golden ankh on the homepage: its measures, in units of which it's about
// two high, with y upwards and 0 near its middle. scripts/ankh.ts casts it in
// gold from these, and the page has it as SVG until then, or without WebGL.

export const FORM = {
  /** The loop: a drop, from its point up to a round of radius `r`, `h` above. */
  loop: { y: 0.13, h: 0.55, r: 0.3, tip: 0.035, wide: 0.094 },
  /** The arms and the stem: how long, and half as wide as they are at the crossing and at the end. */
  arms: { y: 0.1, long: 0.6, from: 0.078, to: 0.13 },
  stem: { long: 1.2, from: 0.08, to: 0.138 },
  /** The sun over the crossing: its radius, with its setting. */
  boss: 0.132,
  /** Half as deep as it is. */
  deep: 0.085,
  /** How much of its edges is cut away. */
  bevel: 0.032,
};

/** What the SVG shows of the plane: left, top, width, height, with y downwards. */
export const VIEW = { x: -0.75, y: -1.15, w: 1.5, h: 2.3 };

const n = (x: number) => Math.round(x * 1000) / 1000;
type XY = [number, number];
const path = (points: XY[]) => `M${points.map(([x, y]) => `${n(x)} ${n(-y)}`).join('L')}Z`;

/** A limb from the crossing, widening as its square does. */
function limb(long: number, from: number, to: number, place: (along: number, across: number) => XY): string {
  const side = (s: number) => Array.from({ length: 13 }, (_, i) => place((i / 12) * long, s * (from + (to - from) * (i / 12) ** 2)));
  return path([...side(1), ...side(-1).reverse()]);
}

function drop(): string {
  const { y, h, r, tip } = FORM.loop;
  // Where the straight sides meet the round.
  const lean = Math.asin((r - tip) / h);
  const round = Array.from({ length: 41 }, (_, i): XY => {
    const a = -lean + ((Math.PI + 2 * lean) * i) / 40;
    return [Math.cos(a) * r, y + h + Math.sin(a) * r];
  });
  return path([...round, [-Math.cos(lean) * tip, y], [Math.cos(lean) * tip, y]]);
}

export function ankhSvg(): string {
  const { arms, stem, loop } = FORM;
  const limbs =
    limb(arms.long, arms.from, arms.to, (a, b) => [a, arms.y + b]) +
    limb(arms.long, arms.from, arms.to, (a, b) => [-a, arms.y + b]) +
    limb(stem.long, stem.from, stem.to, (a, b) => [b, arms.y - a]);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}" aria-hidden="true">` +
    '<defs><linearGradient id="gold" gradientUnits="userSpaceOnUse" x1="-.6" y1="-1" x2=".6" y2="1">' +
    '<stop offset="0" stop-color="#fff0bd"/><stop offset=".25" stop-color="#eaa93a"/><stop offset=".5" stop-color="#8a4a12"/><stop offset=".62" stop-color="#f3bd55"/><stop offset="1" stop-color="#5d2a18"/>' +
    '</linearGradient></defs>' +
    `<path d="${drop()}" fill="none" stroke="url(#gold)" stroke-width="${loop.wide * 2}" stroke-linejoin="round"/><path d="${limbs}" fill="url(#gold)"/><circle cy="${n(-arms.y)}" r="${FORM.boss}" fill="#ffe3a0" stroke="#b8741f" stroke-width=".02"/></svg>`
  );
}

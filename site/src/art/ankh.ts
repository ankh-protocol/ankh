// The golden ankh on the homepage: its measures, in units of which it's about
// two high, with y upwards and 0 near its middle. Its limbs are blades: faces that
// rise to a ridge, sweeping out to two points at each end. Every ridge begins at
// one point over the crossing.
// scripts/ankh.ts casts it in gold from these, and the page has it as SVG where
// there's no WebGL.

export const FORM = {
  /** The loop: a drop, from its point up to a round of radius `r`, `h` above; and half as wide as it is at the top. */
  loop: { y: 0.1, h: 0.58, r: 0.3, tip: 0.001, top: 0.1 },
  /** The arms and the stem: how long, and half as wide as they are at the end. */
  arms: { long: 0.64, to: 0.165 },
  stem: { long: 1.22, to: 0.17 },
  /** Half as wide as all of them are where they meet. */
  half: 0.06,
  /** How far the middle of an end is behind its points. */
  hollow: 0.055,
  /** Half its depth, beside half its width. */
  deep: 0.8,
};
/** How a limb widens along its length, from 0 to 1. */
export const FLARE = 2.6;

/** What the SVG shows of the plane: left, top, width, height, with y downwards. */
export const VIEW = { x: -0.75, y: -1.15, w: 1.5, h: 2.3 };

const n = (x: number) => Math.round(x * 1000) / 1000;
type XY = [number, number];
const path = (points: XY[]) => `M${points.map(([x, y]) => `${n(x)} ${n(-y)}`).join('L')}Z`;
const steps = Array.from({ length: 21 }, (_, i) => i / 20);

function limb(o: { long: number; to: number }, place: (along: number, across: number) => XY): string {
  const side = (s: number) => steps.map((t) => place(t * o.long, s * (FORM.half + (o.to - FORM.half) * t ** FLARE)));
  const end = steps.map((t) => 1 - 2 * t).map((k) => place(o.long - FORM.hollow * (1 - k * k), k * o.to));
  return path([...side(1), ...end, ...side(-1).reverse()]);
}

/** The loop's outline, `s` half-widths out from its middle. */
function drop(s: number): string {
  const { y, h, r, tip, top } = FORM.loop;
  const lean = Math.asin((r - tip) / h);
  const points: XY[] = [];
  for (let i = -8; i <= 48; i++) {
    const t = Math.max(0, Math.min(40, i)) / 40;
    const a = -lean + (Math.PI + 2 * lean) * t;
    const back = (i < 0 ? -i / 8 : i > 40 ? (i - 40) / 8 : 0) * h * Math.cos(lean) * (i < 0 ? 1 : -1);
    const at: XY = [Math.cos(a) * r + Math.sin(a) * back, y + h + Math.sin(a) * r - Math.cos(a) * back];
    const k = Math.max(0, Math.min(1, (at[1] - y) / (h + r)));
    const wide = s * (FORM.half + (top - FORM.half) * k * k * (3 - 2 * k));
    points.push([at[0] + Math.cos(a) * wide, at[1] + Math.sin(a) * wide]);
  }
  return path(points);
}

export function ankhSvg(): string {
  const { arms, stem, loop } = FORM;
  const limbs = limb(arms, (a, b) => [a, loop.y + b]) + limb(arms, (a, b) => [-a, loop.y + b]) + limb(stem, (a, b) => [b, loop.y - a]);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}" aria-hidden="true">` +
    '<defs><linearGradient id="gold" gradientUnits="userSpaceOnUse" x1="-.6" y1="-1" x2=".6" y2="1">' +
    '<stop offset="0" stop-color="#fff0bd"/><stop offset=".25" stop-color="#eaa93a"/><stop offset=".5" stop-color="#8a4a12"/><stop offset=".62" stop-color="#f3bd55"/><stop offset="1" stop-color="#5d2a18"/>' +
    `</linearGradient></defs><path d="${drop(1)}${drop(-1)}" fill="url(#gold)" fill-rule="evenodd"/><path d="${limbs}" fill="url(#gold)"/></svg>`
  );
}

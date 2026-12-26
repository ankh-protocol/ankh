// The site's logo: the homepage's golden ankh, small. It's the same shape, from the
// same measures, but drawn as an SVG and lit all the way down, since the dark foot
// that the large one has is lost at the size of a line of text.

import { FORM } from './ankh';

const { loop, arms, stem, boss, bevel } = FORM;
/** A length on it: a hundred to a unit. */
const size = (r: number) => +(r * 100).toFixed(1);
/** A place on it, with y downwards. */
const at = (x: number, y: number) => `${size(x)} ${size(-y)}`;

/** The outline of the loop, so much further out than the line down the middle of it, at its round and at its point. */
function drop(round: number, point: number) {
  const [top, tip] = [loop.r + round, loop.tip + point];
  const b = (tip - top) / loop.h;
  const a = Math.sqrt(1 - b * b);
  const [x, y] = [top * a, loop.y + loop.h + top * b];
  const over = `A${size(top)} ${size(top)} 0 1 0 ${at(-x, y)}`;
  // Far enough in, its sides meet before they get to the point.
  if (tip <= 0) return `M${at(0, loop.y + tip / b)}L${at(x, y)}${over}Z`;
  const [u, v] = [tip * a, loop.y + tip * b];
  return `M${at(u, v)}L${at(x, y)}${over}L${at(-u, v)}A${size(tip)} ${size(tip)} 0 0 0 ${at(u, v)}Z`;
}
/** The loop and the hole in it, with so much cut from its edges. It's narrower at its point: as in scripts/ankh.ts. */
const hole = (cut: number) => drop(cut - loop.wide, cut - loop.wide * 0.72);
const ring = (cut: number) => drop(loop.wide - cut, loop.wide * 0.72 - cut) + hole(cut);

/** A limb, from the crossing to its end, with so much cut from its edges. */
function limb({ from, to, long }: { from: number; to: number; long: number }, cut: number, place: (along: number, across: number) => string) {
  const [a, b, end] = [from - cut, to - cut, long - cut];
  return `M${place(0, a)}Q${place(end / 2, a)} ${place(end, b)}L${place(end, -b)}Q${place(end / 2, -a)} ${place(0, -a)}Z`;
}
const limbs = (cut: number) =>
  limb(arms, cut, (along, across) => at(-along, arms.y + across)) +
  limb(arms, cut, (along, across) => at(along, arms.y - across)) +
  limb(stem, cut, (along, across) => at(across, arms.y - along));

/** What of its edges is lit: inside the loop, and along the top of the arms. */
function lit() {
  const { from, to, long, y } = arms;
  const [end, a, b] = [long - bevel, y + from - bevel, y + to - bevel];
  const above = `M${at(-long, y + to)}Q${at(-long / 2, y + from)} ${at(0, y + from)}Q${at(long / 2, y + from)} ${at(long, y + to)}`;
  const below = `L${at(end, b)}Q${at(end / 2, a)} ${at(0, a)}Q${at(-end / 2, a)} ${at(-end, b)}Z`;
  return above + below + hole(0) + hole(bevel);
}

const [top, foot] = [loop.y + loop.h + loop.r + loop.wide, arms.y - stem.long];
/** Gold, from its top to its foot. */
const gold = (id: string, ...colors: [at: number, color: string][]) =>
  `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="-20" y1="${size(-top)}" x2="20" y2="${size(-foot)}">` +
  `${colors.map(([to, color]) => `<stop offset="${to}" stop-color="${color}"/>`).join('')}</linearGradient>`;

/** Its cut edges, those that are lit, its faces over them, and the round over the crossing. */
const drawn =
  `<defs>${gold('ankh-edge', [0, '#e8b54c'], [0.3, '#c98521'], [0.5, '#9a560e'], [1, '#7c400b'])}` +
  `${gold('ankh-face', [0, '#fff0b8'], [0.22, '#f6c95e'], [0.44, '#dc9730'], [0.6, '#d08826'], [1, '#b06a1a'])}</defs>` +
  `<g fill="url(#ankh-edge)"><path d="${limbs(0)}"/><path fill-rule="evenodd" d="${ring(0)}"/></g>` +
  `<path fill="#ffe39a" fill-rule="evenodd" d="${lit()}"/>` +
  `<g fill="url(#ankh-face)"><path d="${limbs(bevel)}"/><path fill-rule="evenodd" d="${ring(bevel)}"/></g>` +
  `<circle cy="${size(-arms.y)}" r="${size(boss + 0.012)}" fill="#9a560e"/><circle cy="${size(-arms.y)}" r="${size(boss - 0.012)}" fill="#e6a63c"/>`;

const box = [-arms.long, -top, arms.long * 2, top - foot].map(size).join(' ');

export const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" class="ankh" viewBox="${box}" aria-hidden="true">${drawn}</svg>`;

// Draws a secret ankh as an SVG (docs/secret-ankh.md), made as Tutankhamun's jewels
// were: gold, with cells of coloured glass between its walls, and a raised gold sign in each.

import data from '../../picture/signs.json' with { type: 'json' };
import { inscribe } from './code.ts';
import { armHalf, BAND, beside, BOX, type Cell, CELLS, FOOT, HEIGHT, LOOP, PLAIN, plate, PLATE_FROM, type Point, stemHalf, STEPS, SUN, SUNS, X, Y } from './shape.ts';

export interface Sign {
  /** What it stands for. */
  character: string;
  /** In Gardiner's list. */
  name: string;
  width: number;
  height: number;
  /** Its silhouette, to fill, and the lines on it. */
  body: string;
  lines: string;
}
/** By the number that its character has in base64url. */
export const SIGNS: Sign[] = data.signs;

/** The largest scale at which a sign fits a cell of size 1. */
export const fit = (s: Pick<Sign, 'width' | 'height'>) => Math.min(BOX.w / s.width, BOX.h / s.height);

const f = (n: number) => String(+n.toFixed(2));
const p = (v: Point) => `${f(v[0])} ${f(v[1])}`;

export const RED = '#8e1c12';
export const GOLD = '#f6c94f';
function sun([x, y]: Point): string {
  const at = `cx="${f(x)}" cy="${f(y)}"`;
  return `<circle ${at} r="${SUN.rim}" fill="${GOLD}"/><circle ${at} r="${(SUN.ring + SUN.gap) / 2}" fill="none" stroke="${RED}" stroke-width="${SUN.ring - SUN.gap}"/><circle ${at} r="${SUN.dot}" fill="${RED}"/>`;
}

/** A sign beaten in gold, to stand out from darker glass: its body has a rim, and its lines are chased into it. */
function raisedSign(value: number, { at, turn, size }: Cell): string {
  const s = SIGNS[value]!;
  const k = fit(s) * size;
  return `<g transform="translate(${at.map((v) => v.toFixed(1)).join(' ')}) rotate(${turn.toFixed(1)}) scale(${k.toFixed(4)}) translate(${-s.width / 2} ${-s.height / 2})"><path d="${s.body}" fill-rule="evenodd" fill="#f3c14c" stroke="#f3c14c" stroke-width="${((RIM * 2 * size) / k).toFixed(0)}" stroke-linejoin="round"/><path d="${s.lines}" fill="#6e3f0a"/></g>`;
}
/** How far its rim goes out from its body, in a cell of size 1. */
export const RIM = 2.6;

const wordsOn = () => `<g transform="translate(${X} ${PLATE_FROM})">${data.words.map((w) => `<path d="${w.path}" fill="${w.fill}"/>`).join('')}</g>`;

const all = [...CELLS, plate, ...PLAIN];

const closed = (points: Point[]) => `M${points.map(p).join('L')}Z`;
const edgeOf = (points: Point[]) => `M${points.map(p).join('L')}`;
const every = (from: number, to: number, count: number) => Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);

/** The ankh, drawn in by some units. */
function shape(inset: number, paint: string): string {
  const top = every(0, 436 - inset, 12).map((d): Point => [X + d, Y - armHalf(d) + inset]);
  const right = [...top, ...top.map(([x, y]): Point => [x, 2 * Y - y]).reverse()];
  const down = every(Y, FOOT - inset, 14).map((y): Point => [X + stemHalf(y) - inset, y]);
  const stem = [...down, ...down.map(([x, y]): Point => [2 * X - x, y]).reverse()];
  return `<path d="${closed(LOOP)}" fill="none" stroke="${paint}" stroke-width="${2 * (BAND - inset)}" stroke-linejoin="round"/>${[right, right.map(([x, y]): Point => [2 * X - x, y]), stem].map((s) => `<path d="${closed(s)}" fill="${paint}" stroke="${paint}" stroke-width="5" stroke-linejoin="round"/>`).join('')}`;
}

/** Grains of gold along the edges, each fused on by hand. */
function grains(): string {
  const lines: string[] = [];
  const o = 8;
  const outer: Point[] = [];
  const inner: Point[] = [];
  for (let i = 4; i < STEPS - 4; i += 6) {
    const q = beside(i, BAND - o);
    if (q[1] < Y - armHalf(Math.abs(q[0] - X)) - 3) outer.push(q);
    const n = beside(i, o - BAND);
    if ((n[0] - X) * (LOOP[i]![0] - X) > 0 && Math.abs(n[0] - X) > 5) inner.push(n);
  }
  lines.push(edgeOf(outer), closed(inner));
  for (const s of [1, -1]) {
    const x = (d: number) => X + s * d;
    const under = stemHalf(Y + 100) - o;
    lines.push(
      edgeOf([...every(250, 427, 8).map((d): Point => [x(d), Y - armHalf(d) + o]), ...every(427, under, 10).map((d): Point => [x(d), Y + armHalf(d) - o]), ...every(Y + 92, FOOT - o, 14).map((y): Point => [x(stemHalf(y) - o), y]), [X, FOOT - o]]),
    );
  }
  return `<path d="${lines.join('')}" fill="none" stroke="url(#ankh-gold)" stroke-width="7.5" stroke-linecap="round" stroke-dasharray="0 9.5"/>`;
}

/** A flower of glass petals around a sun. */
function rosette([x, y]: Point, r: number, count = 16): string {
  const petals = Array.from({ length: count }, (_, i) => {
    const wide = (r * Math.PI) / count - 1.5;
    return `<path transform="translate(${p([x, y])}) rotate(${(360 * i) / count})" d="M-3 ${-SUN.rim}L${-wide} ${-r + wide}A${wide} ${wide} 0 0 1 ${wide} ${-r + wide}L3 ${-SUN.rim}Z" fill="${i % 2 ? '#e8dcc0' : '#1f8f92'}"/>`;
  });
  return `<circle cx="${x}" cy="${y}" r="${r + 1}" fill="#6b4210"/>${petals.join('')}`;
}

/** An ankh with these signs in its cells, or with none, as a template. */
function ankh(signs: number[]): string {
  const glass = all.map((c) => `<path d="${closed(c.outline)}" fill="${c.glass}"/>`).join('');
  const holes = all.map((c) => closed(c.outline)).join('');
  const area = 'x="0" y="0" width="900" height="' + HEIGHT + '" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"';
  return `<defs>
<linearGradient id="ankh-gold" gradientUnits="userSpaceOnUse" x1="60" y1="0" x2="840" y2="${HEIGHT}"><stop stop-color="#f7c64f"/><stop offset=".28" stop-color="#dc9a28"/><stop offset=".48" stop-color="#f2bd48"/><stop offset=".74" stop-color="#cd8a1f"/><stop offset="1" stop-color="#ebb140"/></linearGradient>
<linearGradient id="ankh-shine" x1="0" y1="0" x2=".5" y2="1"><stop stop-color="#fff" stop-opacity=".26"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".28"/></linearGradient>
<mask id="ankh-walls" maskUnits="userSpaceOnUse" x="0" y="0" width="900" height="${HEIGHT}"><rect width="900" height="${HEIGHT}" fill="#fff"/><path d="${holes}" fill="#000" stroke="#000" stroke-width="1" stroke-linejoin="round"/></mask>
<filter id="ankh-metal" ${area}><feGaussianBlur in="SourceAlpha" stdDeviation="2.6" result="high"/><feSpecularLighting in="high" surfaceScale="4.5" specularConstant="1" specularExponent="38" lighting-color="#fff0b8" result="light"><feDistantLight azimuth="235" elevation="42"/></feSpecularLighting><feComposite in="light" in2="SourceAlpha" operator="in" result="light"/><feDiffuseLighting in="high" surfaceScale="4.5" diffuseConstant="1.28" lighting-color="#fff" result="shade"><feDistantLight azimuth="235" elevation="52"/></feDiffuseLighting><feBlend in="SourceGraphic" in2="shade" mode="multiply" result="lit"/><feComposite in="lit" in2="SourceAlpha" operator="in" result="lit"/><feTurbulence type="fractalNoise" baseFrequency=".018 .03" numOctaves="4" seed="11"/><feColorMatrix values="0 0 0 0 .28  0 0 0 0 .13  0 0 0 0 .02  .9 .7 0 0 -.66" result="wear"/><feComposite in="wear" in2="SourceAlpha" operator="in" result="wear"/><feMerge><feMergeNode in="lit"/><feMergeNode in="wear"/><feMergeNode in="light"/></feMerge></filter>
<filter id="ankh-stoneglass" ${area}><feTurbulence type="fractalNoise" baseFrequency=".05 .07" numOctaves="3" seed="4"/><feColorMatrix values="0 0 0 0 .02  0 0 0 0 .02  0 0 0 0 .08  1.1 .5 0 0 -.62"/><feComposite in2="SourceAlpha" operator="in" result="veins"/><feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="veins"/></feMerge></filter>
<filter id="ankh-raised" ${area}><feGaussianBlur in="SourceAlpha" stdDeviation="1.3" result="high"/><feSpecularLighting in="high" surfaceScale="2.6" specularConstant=".9" specularExponent="34" lighting-color="#fff6d8" result="light"><feDistantLight azimuth="235" elevation="45"/></feSpecularLighting><feComposite in="light" in2="SourceAlpha" operator="in" result="light"/><feOffset in="SourceAlpha" dx="2" dy="3" result="off"/><feGaussianBlur in="off" stdDeviation="1.6"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .7 0" result="shadow"/><feMerge><feMergeNode in="shadow"/><feMergeNode in="SourceGraphic"/><feMergeNode in="light"/></feMerge></filter>
</defs>
<g filter="url(#ankh-stoneglass)">${glass}</g><g fill="url(#ankh-shine)">${all.map((c) => `<path d="${closed(c.outline)}"/>`).join('')}</g>
<g filter="url(#ankh-metal)"><g mask="url(#ankh-walls)">${shape(0, 'url(#ankh-gold)')}</g></g>
<path d="${holes}" fill="none" stroke="#2a1604" stroke-width="2.5" stroke-linejoin="round" opacity=".8"/>
<g filter="url(#ankh-raised)">${grains()}</g>
${rosette(SUNS[0]!, 60)}${rosette(SUNS[2]!, 44, 14)}${rosette([X, Y], 76, 20)}${rosette([X + 382, Y], 45, 14)}${rosette([X - 382, Y], 45, 14)}
<g id="signs" filter="url(#ankh-raised)">${signs.map((s, i) => raisedSign(s, CELLS[i]!)).join('')}</g>
<g filter="url(#ankh-raised)">${wordsOn()}</g>
${SUNS.map(sun).join('')}`;
}

/** How much of the night is around it, in its units. */
const MARGIN = 50;
export const file = (inside: string, says: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDE}" height="${TALL}" viewBox="${-MARGIN} ${-MARGIN} ${WIDE} ${TALL}" role="img"><title>${says}</title>
<defs><radialGradient id="ankh-night" cx=".5" cy=".42" r=".75"><stop stop-color="#7a4b16"/><stop offset=".55" stop-color="#3a1f0c"/><stop offset="1" stop-color="#1a0e07"/></radialGradient></defs>
<rect x="${-MARGIN}" y="${-MARGIN}" width="${WIDE}" height="${TALL}" fill="url(#ankh-night)"/>
${inside}
</svg>
`;
const [WIDE, TALL] = [900 + 2 * MARGIN, HEIGHT + 2 * MARGIN];

/** The picture that a seed is kept as. Whoever has it has the identity. */
export const drawSecret = (seed: Uint8Array): string => file(ankh(inscribe(seed)), 'A secret ankh. Never share this.');

/** All of it but the signs, which go in its group `signs`. */
export const drawTemplate = (): string => file(ankh([]), 'A secret ankh, without its signs');

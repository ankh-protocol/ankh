// A piece of jewellery as SVG: what's there before the browser draws it in
// metal and stone, and all there is where it can't.

import type { Art } from './geometry.ts';
import { IRIS } from './eye.ts';

const GOLD = '#d9a036';

const disc = (r: number, fill: string) => `<circle cx="${IRIS.x}" cy="${IRIS.y}" r="${Math.round(IRIS.r * r)}" fill="${fill}"/>`;

/** The sun in the Eye of Ra. */
export const SUN = disc(1, '#0b0c14') + disc(0.9, '#e8691b') + disc(0.68, '#f8b52c') + disc(0.4, '#0b0c14');

export function svg(art: Art, inside = ''): string {
  const all = art.cells.map((c) => c.d).join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${art.left ?? 0} 0 ${art.width} ${art.height}" aria-hidden="true" stroke-linejoin="round">` +
    `<path d="${all}" fill="${GOLD}" stroke="${GOLD}" stroke-width="${art.wire * 2.4}"/>` +
    art.cells.map(({ d, c }) => `<path d="${d}" fill="${c}" stroke="${GOLD}" stroke-width="${art.wire}"/>`).join('') +
    `${inside}</svg>`
  );
}

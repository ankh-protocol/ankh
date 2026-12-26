// A piece of jewellery as SVG: what's there before the browser draws it in
// metal and stone, and all there is where it can't.

import type { Art } from './geometry.ts';

const GOLD = '#d9a036';

export function svg(art: Art): string {
  const all = art.cells.map((c) => c.d).join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${art.left ?? 0} 0 ${art.width} ${art.height}" aria-hidden="true" stroke-linejoin="round">` +
    `<path d="${all}" fill="${GOLD}" stroke="${GOLD}" stroke-width="${art.wire * 2.4}"/>` +
    art.cells.map(({ d, c }) => `<path d="${d}" fill="${c}" stroke="${GOLD}" stroke-width="${art.wire}"/>`).join('') +
    '</svg>'
  );
}

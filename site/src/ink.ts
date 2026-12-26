// Where each hieroglyph is drawn. In the font some hang below the line and some
// float above it, so set as text they'd be off center and touch what's under
// them. From the font itself, this gives the styles how far to move each one to
// have it in the middle of its line, and how tall it is.

import { readFileSync } from 'node:fs';
import { create, type Font } from 'fontkitten';
import { EXTENTS, MIDDLE, SIGNS, type SignName } from './glyphs';

/** From site/, where Astro runs: the config loads this too, before it can say where the repository is. */
export const FONT = 'node_modules/@fontsource/noto-sans-egyptian-hieroglyphs/files/noto-sans-egyptian-hieroglyphs-egyptian-hieroglyphs-400-normal.woff2';

const font = create(readFileSync(FONT)) as Font;
const em = (n: number) => Number((n / font.unitsPerEm).toFixed(3));

// A name's signs are laid out in the browser, which can't read the font, from
// numbers in glyphs.ts: these are what they must be.
const near = (a: number, b: number) => Math.abs(a - b) < 0.0011;
if (!near(MIDDLE, em((font.ascent + font.descent) / 2))) throw new Error('glyphs.ts: MIDDLE is not the middle of the font’s line');
for (const [sign, [bottom, top]] of Object.entries(EXTENTS)) {
  const { minY, maxY } = font.glyphForCodePoint(sign.codePointAt(0)!).bbox;
  if (!near(bottom, em(minY)) || !near(top, em(maxY))) throw new Error(`glyphs.ts: ${sign} is from ${em(minY)} to ${em(maxY)} in the font`);
}

/** The style of an element with a sign in it: --rise moves it to the middle of its line, and --ink is its height in ems. */
export function ink(sign: SignName): string {
  const { minY, maxY } = font.glyphForCodePoint(SIGNS[sign][0].codePointAt(0)!).bbox;
  return `--rise:${em((minY + maxY) / 2 - (font.ascent + font.descent) / 2)}em;--ink:${em(maxY - minY)}`;
}

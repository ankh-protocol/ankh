// What a link to a page looks like where it's shared: a picture of its title and
// its hieroglyph in gold, in the realm that it's in. The homepage's has the ankh
// over the city. Letters are drawn as outlines from the site's own fonts, so that
// they're the same wherever the site is built.

import { readFileSync } from 'node:fs';
import { create, type Font } from 'fontkitten';
import sharp from 'sharp';
import subset from 'subset-font';
import { LOGO } from './art/logo';
import { type SignName, SIGNS } from './glyphs';
import { FONT } from './ink';
import { CARD, NAME, type Realm, TITLE } from './site';

const { width: W, height: H } = CARD;

export interface Card {
  title: string;
  /** What's over the title: what it's a page of. */
  above: string;
  sign: SignName;
  realm: Realm;
}

const ROUND = 'node_modules/@fontsource-variable/quicksand/files/quicksand-latin-wght-normal.woff2';
const LETTERS = String.fromCharCode(...Array.from({ length: 95 }, (_, i) => 32 + i)) + '’“”–—…·é';
const quicksand = async (wght: number) =>
  create(await subset(readFileSync(ROUND), LETTERS, { targetFormat: 'truetype', variationAxes: { wght } })) as Font;
const [bold, medium] = await Promise.all([quicksand(700), quicksand(500)]);
const signs = create(readFileSync(FONT)) as Font;

const glyphs = (font: Font, text: string) =>
  [...text].map((c) => {
    if (!font.hasGlyphForCodePoint(c.codePointAt(0)!)) throw new Error(`cards.ts: no “${c}” in the font, for “${text}”`);
    return font.glyphForCodePoint(c.codePointAt(0)!);
  });
const wide = (font: Font, text: string, size: number) => (glyphs(font, text).reduce((w, g) => w + g.advanceWidth, 0) * size) / font.unitsPerEm;

/** A line of text, from its left end, on its baseline. */
function line(font: Font, text: string, size: number, x: number, y: number, fill: string) {
  let at = 0;
  const drawn = glyphs(font, text).map((g) => {
    const path = `<path transform="translate(${at})" d="${g.path.toSVG()}"/>`;
    at += g.advanceWidth;
    return path;
  });
  const k = size / font.unitsPerEm;
  return `<g fill="${fill}" transform="translate(${x} ${y}) scale(${k} ${-k})">${drawn.join('')}</g>`;
}

/** Text in lines no wider than the room there is, unless a word is. */
function wrap(font: Font, text: string, size: number, room: number) {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const longer = `${lines.at(-1)} ${word}`;
    if (lines.length && wide(font, longer, size) <= room) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}

/** The title as large as it can be in two lines. */
function fit(text: string, room: number) {
  for (let size = 104; size > 40; size -= 4) {
    const lines = wrap(bold, text, size, room);
    if (lines.length <= 2 && lines.every((l) => wide(bold, l, size) <= room)) return { size, lines };
  }
  throw new Error(`cards.ts: “${text}” is too long for a card`);
}

const NIGHT = '#0a0414';
/** Gold, from one height to another. */
const gold = (id: string, from: number, to: number) =>
  `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${from}" x2="0" y2="${to}"><stop offset="0" stop-color="#fff0b8"/><stop offset=".4" stop-color="#f6c95e"/><stop offset="1" stop-color="#d98f2b"/></linearGradient>`;
/** Dark on the left, under what's written there. */
const SHADE = `<linearGradient id="shade"><stop offset="0" stop-color="${NIGHT}" stop-opacity=".9"/><stop offset=".45" stop-color="${NIGHT}" stop-opacity=".62"/><stop offset=".85" stop-color="${NIGHT}" stop-opacity="0"/></linearGradient>`;
/** Dark behind a sign. */
const BEHIND = `<radialGradient id="behind"><stop offset="0" stop-color="${NIGHT}" stop-opacity=".78"/><stop offset=".55" stop-color="${NIGHT}" stop-opacity=".55"/><stop offset="1" stop-color="${NIGHT}" stop-opacity="0"/></radialGradient>`;
const SHADOW = `<filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="4" stdDeviation="9" flood-color="${NIGHT}" flood-opacity=".75"/></filter>`;
/** Where text begins. */
const LEFT = 76;

/** Part of a picture as the whole card, with what's drawn over it. */
function card(file: string, part: { left: number; top: number; width: number }, defs: string, body: string) {
  const drawn = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>${SHADE}${SHADOW}${defs}</defs><rect width="${W}" height="${H}" fill="url(#shade)"/>${body}</svg>`;
  return sharp(file)
    .extract({ ...part, height: Math.round((part.width * H) / W) })
    .resize(W, H)
    .composite([{ input: Buffer.from(drawn) }])
    .jpeg({ quality: 84, mozjpeg: true })
    .toBuffer();
}

export function drawHome() {
  const body =
    `<g filter="url(#shadow)">${line(bold, NAME, 210, LEFT - 6, 318, 'url(#name)')}</g>` +
    ['An open protocol', 'for social apps'].map((l, i) => line(medium, l, 54, LEFT, 410 + i * 66, '#f6effc')).join('');
  return card('src/art/plates/city-ankh.webp', { left: 300, top: 145, width: 1480 }, gold('name', 700, 0), body);
}

export function drawCard({ title, above, sign, realm }: Card) {
  // The sign is over the middle of its realm (--mid in styles/style.css), as it is beside the page's title.
  const middle = { x: 940, y: 315 };
  const g = signs.glyphForCodePoint(SIGNS[sign][0].codePointAt(0)!);
  const { minX, minY, maxX, maxY } = g.bbox;
  const k = Math.min(330 / (maxY - minY), 350 / (maxX - minX));
  const place = `translate(${middle.x - ((minX + maxX) / 2) * k} ${middle.y + ((minY + maxY) / 2) * k}) scale(${k} ${-k})`;

  const { size, lines } = fit(title, 600);
  const leading = size * 1.08;
  const first = 440 - (lines.length - 1) * leading;
  const body =
    `<circle cx="${middle.x}" cy="${middle.y}" r="300" fill="url(#behind)"/>` +
    `<g filter="url(#shadow)"><path transform="${place}" d="${g.path.toSVG()}" fill="url(#sign)" stroke="url(#sign)" stroke-width="${3 / k}" stroke-linejoin="round"/></g>` +
    LOGO.replace('<svg ', `<svg x="${LEFT}" y="62" width="40" height="72" `) +
    line(bold, TITLE, 34, LEFT + 58, 110, '#f6effc') +
    line(medium, above, 34, LEFT, first - size * 0.72 - 34, '#f6c95e') +
    `<g filter="url(#shadow)">${lines.map((l, i) => line(bold, l, size, LEFT - size * 0.04, first + i * leading, '#ffffff')).join('')}</g>`;
  return card(`src/art/realms/${realm}.webp`, { left: 202, top: 57, width: 1800 }, BEHIND + gold('sign', maxY, minY), body);
}

/** The logo on the night, for a phone's home screen and for apps that show a site's icon. */
export const drawIcon = () =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><rect width="180" height="180" fill="${NIGHT}"/>${LOGO.replace('<svg ', '<svg x="50" y="18" width="80" height="144" ')}</svg>`))
    .png()
    .toBuffer();

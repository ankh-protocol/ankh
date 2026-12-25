// Noto Sans Egyptian Hieroglyphs with only the signs the site uses (glyphs.ts):
// a few kilobytes of its four hundred.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { APIRoute } from 'astro';
import subset from 'subset-font';
import { ALL_SIGNS } from '../../glyphs';
import { REPO } from '../../paths';

const FONT = 'site/node_modules/@fontsource/noto-sans-egyptian-hieroglyphs/files/noto-sans-egyptian-hieroglyphs-egyptian-hieroglyphs-400-normal.woff2';

export const GET: APIRoute = async () =>
  new Response(new Uint8Array(await subset(readFileSync(join(REPO, FONT)), ALL_SIGNS, { targetFormat: 'woff2' })), { headers: { 'Content-Type': 'font/woff2' } });

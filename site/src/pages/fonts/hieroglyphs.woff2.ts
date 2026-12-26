// Noto Sans Egyptian Hieroglyphs with only the signs the site uses (glyphs.ts):
// a few kilobytes of its four hundred.

import { readFileSync } from 'node:fs';
import type { APIRoute } from 'astro';
import subset from 'subset-font';
import { ALL_SIGNS } from '../../glyphs';
import { FONT } from '../../ink';

export const GET: APIRoute = async () =>
  new Response(new Uint8Array(await subset(readFileSync(FONT), ALL_SIGNS, { targetFormat: 'woff2' })), { headers: { 'Content-Type': 'font/woff2' } });

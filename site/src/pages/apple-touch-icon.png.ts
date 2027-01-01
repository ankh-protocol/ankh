// The logo as an icon for what can't show an SVG.

import type { APIRoute } from 'astro';
import { drawIcon } from '../cards';

export const GET: APIRoute = async () => new Response(new Uint8Array(await drawIcon()), { headers: { 'Content-Type': 'image/png' } });

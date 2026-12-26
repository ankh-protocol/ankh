// The logo as the site's icon.

import type { APIRoute } from 'astro';
import { LOGO } from '../art/logo';

export const GET: APIRoute = () => new Response(LOGO, { headers: { 'Content-Type': 'image/svg+xml' } });

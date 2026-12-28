// What others need to draw a secret ankh, at /secret-ankh/template.svg and so
// on, from ref/picture/: docs/secret-ankh.md shows them and links to them.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { APIRoute, GetStaticPaths } from 'astro';
import { REPO } from '../../paths';

const DIR = join(REPO, 'ref/picture');

export const getStaticPaths = (() => readdirSync(DIR).map((file) => ({ params: { file } }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ params }) =>
  new Response(readFileSync(join(DIR, params.file!), 'utf8'), { headers: { 'Content-Type': params.file!.endsWith('.svg') ? 'image/svg+xml' : 'application/json' } });

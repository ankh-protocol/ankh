// The test vectors at /vectors/<name>.json, as they are in ref/vectors/: the
// page about them links to each.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { APIRoute, GetStaticPaths } from 'astro';
import { REPO } from '../../paths';

const DIR = join(REPO, 'ref/vectors');

export const getStaticPaths = (() =>
  readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => ({ params: { file: f.slice(0, -'.json'.length) } }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ params }) =>
  new Response(readFileSync(join(DIR, `${params.file}.json`), 'utf8'), { headers: { 'Content-Type': 'application/json' } });

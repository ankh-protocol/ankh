// The JSON Schemas at /ankh.schema.json, and the OpenAPI documents of relays at
// /openapi.json and of file servers at /files.openapi.json, from ref/schemas/, with
// their links to the specification made links to its pages here.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { APIRoute, GetStaticPaths } from 'astro';
import { REPO } from '../paths';
import { resolveLink } from '../site';

const DIR = 'ref/schemas';

export const getStaticPaths = (() =>
  readdirSync(join(REPO, DIR))
    .filter((f) => f.endsWith('.json'))
    .map((f) => ({ params: { schema: f.slice(0, -'.json'.length) } }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ params }) => {
  const src = `${DIR}/${params.schema}.json`;
  const json = JSON.parse(readFileSync(join(REPO, src), 'utf8'), (key, value) => {
    if (key !== 'externalDocs') return value;
    const url = resolveLink(value.url, src);
    if (!url) throw new Error(`${src}: no page for ${value.url}`);
    return { ...value, url };
  });
  return new Response(`${JSON.stringify(json, null, 2)}\n`, { headers: { 'Content-Type': 'application/json' } });
};

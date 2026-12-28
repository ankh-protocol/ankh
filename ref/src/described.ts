// 07 §1.7: what a server says of its own answers: their JSON Schemas and
// the OpenAPI document of its API, which it serves, and the links to them. Only
// for servers, as it reads schemas/ from the disk, so it isn't in index.ts.

import { readFileSync } from 'node:fs';

type Json = Record<string, unknown>;

/** Where the specification's pages are, for the links in what's served. */
const SITE = 'https://ankh.social';

/** One of the files in schemas/, its links to the specification made links to the site's pages. */
const read = (name: string): Json =>
  JSON.parse(readFileSync(new URL(`../schemas/${name}`, import.meta.url), 'utf8'), (key, value) =>
    key === 'externalDocs' ? { ...value, url: value.url.replace(/^\.\.\/\.\.\/(.+)\.md/, `${SITE}/$1/`) } : value,
  );

export interface Descriptions {
  /** The `Link` header of an answer whose body has this schema (src/schemas.ts). */
  link(schema: string): { Link: string };
  /** What's served at a path after the base URL, if it's one of these. */
  at(path: string): { type: string; body: unknown } | undefined;
}

/** The OpenAPI document of a server that is a relay, a file server or both, from those in schemas/. */
function openapi(url: string, is: { relay?: boolean; files?: boolean }): Json {
  const doc = read(is.relay ? 'openapi.json' : 'files.openapi.json') as { paths: Json; components: { securitySchemes: { ankh: { description: string } } } };
  if (is.relay && is.files) {
    // The rest of a file server's endpoints are a relay's too (15 §1).
    for (const [path, x] of Object.entries(read('files.openapi.json').paths as Json)) if (path.startsWith('/files')) doc.paths[path] = x;
    doc.components.securitySchemes.ankh.description += ' For files, it’s `file-upload`, `file-list` or `file-delete`.';
  }
  return { ...doc, servers: [{ url }] };
}

/** What the server at this base URL serves of itself, which is a relay, a file server or both. */
export function descriptions(url: string, is: { relay?: boolean; files?: boolean }): Descriptions {
  const base = new URL(url).pathname.replace(/\/$/, '');
  const schemas = read('ankh.schema.json');
  const served = new Map([
    ['/ankh.schema.json', { type: 'application/schema+json', body: schemas }],
    ['/openapi.json', { type: 'application/json', body: openapi(url, is) }],
  ]);
  return {
    link: (schema) => {
      if (!Object.hasOwn(schemas.$defs as Json, schema)) throw new Error(`no schema ${schema}`);
      return { Link: `<${base}/ankh.schema.json#/$defs/${schema}>; rel="describedby"${schema === 'info' ? `, <${base}/openapi.json>; rel="service-desc"` : ''}` };
    },
    at: (path) => served.get(path),
  };
}

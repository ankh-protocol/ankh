// 07 §1.7: what a relay says of its own answers: their JSON Schemas and
// the OpenAPI document of its API, which it serves, and the links to them. Only
// for servers, as it reads schemas/ from the disk, so it isn't in index.ts.

import { readFileSync } from 'node:fs';
import { atRelay } from './address.ts';
import { INFO_PATH } from './info.ts';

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

/** The OpenAPI document of a relay: every endpoint, but those for files if it stores none (11 §1), and for live channels if it has none (15 §2). Definitions are still read as files are (07 §4.1). */
function openapi(url: string, path: string, { files, live }: { files: boolean; live: boolean }): Json {
  const doc = read('openapi.json') as { paths: Record<string, Json> };
  if (!files) {
    delete doc.paths['/files'];
    for (const method of ['put', 'delete']) delete doc.paths['/files/{cid}']![method];
  }
  if (!live) delete doc.paths['/live'];
  // What it says of itself is at its origin, wherever the rest is (07 §1.2).
  const about = { ...doc.paths[INFO_PATH], servers: [{ url: atRelay(url, '') }] };
  return { ...doc, servers: [{ url: atRelay(url, path) }], paths: { ...doc.paths, [INFO_PATH]: about } };
}

/** What the relay at this URL, whose endpoints are at `path`, serves of itself. */
export function descriptions(url: string, path: string, o: { files: boolean; live: boolean }): Descriptions {
  const schemas = read('ankh.schema.json');
  const served = new Map([
    ['/ankh.schema.json', { type: 'application/schema+json', body: schemas }],
    ['/openapi.json', { type: 'application/json', body: openapi(url, path, o) }],
  ]);
  return {
    link: (schema) => {
      if (!Object.hasOwn(schemas.$defs as Json, schema)) throw new Error(`no schema ${schema}`);
      return { Link: `<${path}/ankh.schema.json#/$defs/${schema}>; rel="describedby"${schema === 'info' ? `, <${path}/openapi.json>; rel="service-desc"` : ''}` };
    },
    at: (asked) => served.get(asked),
  };
}

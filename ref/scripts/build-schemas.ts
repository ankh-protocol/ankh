// The files in schemas/, from src/schemas.ts and src/openapi.ts, with each
// `at` made a link to the section it names.

import { readdirSync, readFileSync } from 'node:fs';
import { FILES_OPENAPI, OPENAPI } from '../src/openapi.ts';
import { SCHEMAS } from '../src/schemas.ts';

const ROOT = new URL('../../', import.meta.url);

/** The anchor that a heading of Markdown gets. */
const slug = (heading: string) => heading.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-');

/** The specification's sections, `02 §2.1`, each with where it is in the repository. */
function sections(): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of readdirSync(new URL('spec/', ROOT)).filter((f) => f.endsWith('.md'))) {
    for (const [, heading, n] of readFileSync(new URL(`spec/${f}`, ROOT), 'utf8').matchAll(/^#{2,4} ((\d+(?:\.\d+)*)\.? .*)$/gm)) {
      out.set(`${f.slice(0, 2)} §${n}`, `spec/${f}#${slug(heading!)}`);
    }
  }
  return out;
}

const SECTIONS = sections();

/** Make each `at` an `externalDocs`, its URL relative to schemas/, and each `$ref` one to `base`. */
function resolve(x: unknown, base: string): unknown {
  if (Array.isArray(x)) return x.map((v) => resolve(v, base));
  if (typeof x !== 'object' || x === null) return x;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x)) {
    if (k === 'at' && typeof v === 'string') {
      const path = v.startsWith('kinds/') ? v : SECTIONS.get(v);
      if (!path) throw new Error(`no section ${v}`);
      out.externalDocs = { description: v.startsWith('kinds/') ? path.slice('kinds/'.length).replace('.md', '') : v, url: `../../${path}` };
    } else if (k === '$ref' && typeof v === 'string') out.$ref = v.replace('#/$defs/', base);
    else out[k] = resolve(v, base);
  }
  return out;
}

/** Each file of schemas/, by name. */
export function buildSchemas(): Record<string, unknown> {
  return {
    'ankh.schema.json': {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      title: 'Ankh',
      description: 'The protocol’s own JSON, draft 0, a schema of each under `$defs`. A record’s `body` isn’t here: its kind’s definition is its schema.',
      $defs: resolve(SCHEMAS, '#/$defs/'),
    },
    'openapi.json': resolve(OPENAPI, '#/components/schemas/'),
    'files.openapi.json': resolve(FILES_OPENAPI, '#/components/schemas/'),
  };
}

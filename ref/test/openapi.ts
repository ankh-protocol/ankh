// Checks answers against the OpenAPI documents of relays and of file servers
// (src/openapi.ts), for the tests here and theirs.

import assert from 'node:assert/strict';
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import { buildSchemas } from '../scripts/build-schemas.ts';

interface Doc {
  paths: Record<string, Record<string, { responses: Record<string, { content?: Record<string, unknown> }> }>>;
}
type DocName = 'openapi.json' | 'files.openapi.json';

const built = buildSchemas();
const ajv = new Ajv2020({ strict: false, allErrors: true, validateFormats: false });
for (const name of ['openapi.json', 'files.openapi.json']) ajv.addSchema(built[name] as object, name);

const pointer = (doc: DocName, ...parts: string[]) => `${doc}#/${parts.map((p) => encodeURIComponent(p.replaceAll('~', '~0').replaceAll('/', '~1'))).join('/')}`;

/** The validator of one of the schemas (src/schemas.ts), by its name. */
export function schemaOf(name: string): ValidateFunction {
  const v = ajv.getSchema(pointer('openapi.json', 'components', 'schemas', name));
  assert.ok(v, `no schema ${name}`);
  return v as ValidateFunction;
}

/** Fails unless `x` matches the schema of that name. */
export function assertSchema(name: string, x: unknown, what = name): void {
  const v = schemaOf(name);
  assert.ok(v(x), `${what}: ${ajv.errorsText(v.errors)}`);
}

/** Fails unless the document has this answer to this request, and its body matches. Methods and paths the document leaves out are let by. */
export function assertAnswer(method: string, path: string, status: number, type: string | null, body: unknown, name: DocName = 'openapi.json'): void {
  const doc = built[name] as Doc;
  const at = path.split('?')[0]!.replace(/^\/(push|scheduled)\/[^/]+$/, '/$1/{id}').replace(/^\/files\/[^/.]+$/, '/files/{cid}').replace(/^\/files\/[^/]+\.[^/]+$/, '/files/{cid}.{ext}');
  const operation = doc.paths[at]?.[method.toLowerCase()];
  if (!operation || status === 415) return;
  const what = `${method} ${at} ${status}`;
  const answer = operation.responses[status];
  assert.ok(answer, `${what}: not in the OpenAPI document`);
  // A file is of any type.
  if (!answer.content || '*/*' in answer.content) return;
  const media = type?.split(';')[0]!;
  assert.ok(answer.content[media], `${what}: ${media} isn't in the OpenAPI document`);
  if (!media.endsWith('json')) return;
  const v = ajv.getSchema(pointer(name, 'paths', at, method.toLowerCase(), 'responses', String(status), 'content', media, 'schema'))!;
  assert.ok(v(body), `${what}: ${ajv.errorsText(v.errors)}`);
}

/** Fails unless an answer in JSON links to a schema that it matches (07 §1.7), and one that isn't has no link. Gives the schema's URL, as the header has it. */
export function assertDescribed(headers: Headers, body: unknown, what: string): string | undefined {
  const link = headers.get('link');
  if (headers.get('content-type') !== 'application/json') {
    assert.equal(link, null, what);
    return undefined;
  }
  const [, at, name] = /^<([^>]*\/ankh\.schema\.json#\/\$defs\/([a-z-]+))>; rel="describedby"/.exec(link ?? '') ?? [];
  assert.ok(name, `${what}: no link to its schema`);
  assertSchema(name, body, what);
  return at;
}

/** The validator of the schema that a link names after its `#`, in the file that's served. */
export function schemaAt(file: unknown, link: string): ValidateFunction {
  const v = new Ajv2020({ strict: false, allErrors: true, validateFormats: false }).addSchema(file as object, 'served').getSchema(`served${link.slice(link.indexOf('#'))}`);
  assert.ok(v, `no schema at ${link}`);
  return v as ValidateFunction;
}

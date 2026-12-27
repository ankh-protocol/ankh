// Checks a relay's answers against the OpenAPI document (src/openapi.ts), for its tests and the relay's.

import assert from 'node:assert/strict';
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import { buildSchemas } from '../scripts/build-schemas.ts';

const doc = buildSchemas()['openapi.json'] as { paths: Record<string, Record<string, { responses: Record<string, { content?: Record<string, unknown> }> }>> };
const ajv = new Ajv2020({ strict: false, allErrors: true, validateFormats: false });
ajv.addSchema(doc, 'openapi');

const pointer = (...parts: string[]) => `openapi#/${parts.map((p) => encodeURIComponent(p.replaceAll('~', '~0').replaceAll('/', '~1'))).join('/')}`;

/** The validator of one of the schemas (src/schemas.ts), by its name. */
export function schemaOf(name: string): ValidateFunction {
  const v = ajv.getSchema(pointer('components', 'schemas', name));
  assert.ok(v, `no schema ${name}`);
  return v as ValidateFunction;
}

/** Fails unless `x` matches the schema of that name. */
export function assertSchema(name: string, x: unknown, what = name): void {
  const v = schemaOf(name);
  assert.ok(v(x), `${what}: ${ajv.errorsText(v.errors)}`);
}

/** Fails unless the document has this answer to this request, and its body matches. Methods and paths the document leaves out are let by. */
export function assertAnswer(method: string, path: string, status: number, type: string | null, body: unknown): void {
  const at = path.split('?')[0]!.replace(/^\/(kinds)\/[^/]+$/, '/$1/{kind}').replace(/^\/(push|scheduled)\/[^/]+$/, '/$1/{id}');
  const operation = doc.paths[at]?.[method.toLowerCase()];
  if (!operation || status === 415) return;
  const what = `${method} ${at} ${status}`;
  const answer = operation.responses[status];
  assert.ok(answer, `${what}: not in the OpenAPI document`);
  if (!answer.content) return;
  const media = type?.split(';')[0]!;
  assert.ok(answer.content[media], `${what}: ${media} isn't in the OpenAPI document`);
  if (!media.endsWith('json')) return;
  const v = ajv.getSchema(pointer('paths', at, method.toLowerCase(), 'responses', String(status), 'content', media, 'schema'))!;
  assert.ok(v(body), `${what}: ${ajv.errorsText(v.errors)}`);
}

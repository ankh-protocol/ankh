// The JSON Schemas and the OpenAPI document (src/schemas.ts, src/openapi.ts), against the implementation, the vectors and docs/index.md.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Validator } from '@seriousme/openapi-schema-validator';
import { buildSchemas } from '../scripts/build-schemas.ts';
import { ERROR_STATUS } from '../src/http.ts';
import { ALL_DEFINITIONS } from '../src/kinds.ts';
import { SCHEMAS, SIGNER_METHODS, TYPE_WORDS, type Schema } from '../src/schemas.ts';
import { assertSchema, schemaOf } from './openapi.ts';

const file = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const vectors = (name: string) => JSON.parse(file(`vectors/${name}.json`));

test('schemas/ is what npm run schemas writes', () => {
  for (const [name, data] of Object.entries(buildSchemas())) assert.equal(file(`schemas/${name}`), JSON.stringify(data, null, 2) + '\n', `${name}: run npm run schemas`);
});

test('the OpenAPI document is one', async () => {
  const result = await new Validator().validate(structuredClone(buildSchemas()['openapi.json']) as Record<string, unknown>);
  assert.ok(result.valid, JSON.stringify(result.errors));
});

test('every schema compiles, and says what it is of and where that is defined', () => {
  for (const [name, s] of Object.entries(SCHEMAS)) {
    schemaOf(name);
    assert.ok(s.title && s.description && s.at, name);
  }
  // As does every member of one, itself or in what it's a $ref to.
  const undocumented: string[] = [];
  const walk = (s: Schema, path: string) => {
    for (const [m, x] of Object.entries(s.properties ?? {})) {
      if (!x.description && !x.$ref) undocumented.push(`${path}.${m}`);
      walk(x, `${path}.${m}`);
    }
    for (const x of [s.items, s.additionalProperties, ...(s.anyOf ?? []), ...(s.oneOf ?? []), ...Object.values(s.patternProperties ?? {})]) if (typeof x === 'object') walk(x, path);
  };
  for (const [name, s] of Object.entries(SCHEMAS)) walk(s, name);
  assert.deepEqual(undocumented, []);
});

test('what the vectors have as valid matches', () => {
  for (const c of vectors('records').cases) if (c.expected.valid) assertSchema('record', c.record, c.name);
  for (const d of [...vectors('kinds').valid.map((v: { definition: unknown }) => v.definition), ...Object.values(ALL_DEFINITIONS)]) assertSchema('definition', d, d.name);
  const q = vectors('queries');
  for (const x of [...q.queries, ...q.answers, ...q.pages]) assertSchema('query', x.query, x.name);
  for (const x of [...q.counts, ...q.splits]) assertSchema('count-query', x.query, x.name);
  for (const x of q.splits) assertSchema('count', x.expected, x.name);
  for (const x of q.answers) for (const r of x.expected) assertSchema('result', r, x.name);
  assertSchema('info', q.relayInfo);
  const push = vectors('push');
  for (const r of push.registrations) if (r.expected?.id) assertSchema('registration', r.registration, r.name);
  for (const p of push.pushes) assertSchema('push-message', p.message, p.name);
  assertSchema('live-tracks', vectors('live').tracks);
  for (const d of vectors('accounts').documents) if (d.subject.startsWith('acct:') && d.valid) assertSchema('names-file', d.document, d.name);
  for (const s of vectors('sites').manifests) if (s.valid) assertSchema('site-manifest', JSON.parse(s.text), s.name);
  for (const s of vectors('git').manifests) if (s.valid && s.manifest.secret === undefined) assertSchema('repository-manifest', JSON.parse(s.text), s.name);
});

test('what isn\'t of a form doesn\'t match', () => {
  const { record } = vectors('records').cases.find((c: { expected: { valid: boolean }; record: { slot?: string } }) => c.expected.valid && c.record.slot !== undefined);
  const refused: [string, unknown][] = [
    ['record', { ...record, meta: {} }],
    ['record', { ...record, updated: undefined, slot: 'x' }],
    ['record', { ...record, published: '2026-12-14T18:09:58Z' }],
    ['definition', { name: 'x', slot: 'forever', body: { type: 'object', fields: {} } }],
    ['definition', { name: 'x' }],
    ['query', { where: { $regex: 'x' } }],
    ['query', { where: { kind: { $like: 'x' } } }],
    ['query', { where: {}, skip: 3 }],
    ['query', { where: {}, split: 16 }],
    ['query', { where: {}, distinct: 'kind' }],
    ['count-query', { where: {}, split: 1 }],
    ['count-query', { where: {}, limit: 1 }],
    ['query', {}],
  ];
  for (const [name, x] of refused) assert.ok(!schemaOf(name)(JSON.parse(JSON.stringify(x))), `${name}: ${JSON.stringify(x).slice(0, 80)}`);
});

test('names have the sections docs/index.md gives them', () => {
  const index = file('../docs/index.md');
  /** Each name under a heading, with the sections its row links to. */
  const rows = (heading: string) => {
    const from = index.indexOf(`\n## ${heading}\n`);
    assert.ok(from >= 0, heading);
    return [...index.slice(from, index.indexOf('\n## ', from + 1)).matchAll(/^\| `([^`]+)` \|.*\| (.*) \|$/gm)].map((m) => [m[1]!, [...m[2]!.matchAll(/\[(\d\d §[\d.]+)\]/g)].map((x) => x[1]!)] as const);
  };
  const same = (heading: string, at: (name: string) => string | undefined) => {
    for (const [name, sections] of rows(heading)) assert.ok(sections.includes(at(name)!), `${heading}: ${name} is defined in ${sections.join(' and ')}, and its schema says ${at(name)}`);
  };
  const member = (schema: string) => (name: string) => SCHEMAS[schema]!.properties![name]?.at;
  same('In a record', member('record'));
  same('In `meta`', (n) => member('meta')(n.slice('meta.'.length)));
  same('In a definition', member('definition'));
  same('Types', (n) => TYPE_WORDS[n]?.[1]);
  same('On a type', member('type'));
  same('In a query', (n) => member('query')(n) ?? SCHEMAS[n]?.at);
  same('Operators', (n) => (member('operators')(n) ?? member('filter')(n) ?? member('subquery')(n)));
  same('Errors', (n) => SCHEMAS.failure!.properties!.code!.oneOf!.find((x) => x.const === n)?.at);
  same("A relay's limits", (n) => SCHEMAS.info!.properties!.limits!.properties![n]?.at);
  assert.deepEqual([...SIGNER_METHODS].sort(), rows("Signers' methods").map(([n]) => n).sort());
  same("Signers' methods", (n) => SCHEMAS['signer-request']!.anyOf!.map((x) => x.properties!.method!).find((x) => x.const === n)?.at);
  assert.deepEqual(SCHEMAS.failure!.properties!.code!.oneOf!.map((x) => x.const), Object.keys(ERROR_STATUS));
});

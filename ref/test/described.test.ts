// What relays serve of their own answers (07 §1.7, src/described.ts).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Validator } from '@seriousme/openapi-schema-validator';
import { descriptions } from '../src/described.ts';
import { SCHEMAS } from '../src/schemas.ts';
import { schemaAt } from './openapi.ts';

test('each schema can be linked to, in a file whose links lead somewhere', () => {
  const d = descriptions('https://relay.example.com/', '', { files: true, live: true });
  const { type, body } = d.at('/ankh.schema.json')!;
  assert.equal(type, 'application/schema+json');
  for (const name of Object.keys(SCHEMAS)) {
    const [, link] = /^<([^>]*)>; rel="describedby"/.exec(d.link(name).Link)!;
    assert.equal((schemaAt(body, link!).schema as { title: string }).title, SCHEMAS[name]!.title);
  }
  for (const x of [body, d.at('/openapi.json')!.body]) {
    const text = JSON.stringify(x);
    assert.ok(!text.includes('../'));
    for (const [, url] of text.matchAll(/"externalDocs":{"description":"[^"]*","url":"([^"]*)"/g)) assert.match(url!, /^https:\/\/ankh\.social\/(spec|kinds)\/[\w-]+\/(#[\w-]+)?$/);
  }
  assert.deepEqual(d.link('page'), { Link: '</ankh.schema.json#/$defs/page>; rel="describedby"' });
  assert.throws(() => d.link('nothing'));
  assert.equal(d.at('/nothing.json'), undefined);
});

test('the OpenAPI document has the endpoints for files if the relay stores them', async () => {
  for (const files of [true, false]) {
    const doc = descriptions('https://relay.example.com/', '/ankh', { files, live: files }).at('/openapi.json')!.body as { paths: Record<string, object> };
    assert.deepEqual([doc.paths['/query'] !== undefined, '/files' in doc.paths, '/live' in doc.paths, 'put' in doc.paths['/files/{cid}']!, 'get' in doc.paths['/files/{cid}']!], [true, files, files, files, true]);
    const result = await new Validator().validate(structuredClone(doc));
    assert.ok(result.valid, JSON.stringify(result.errors));
  }
});

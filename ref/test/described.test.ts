// What servers serve of their own answers (07 §1.7, src/described.ts).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Validator } from '@seriousme/openapi-schema-validator';
import { descriptions } from '../src/described.ts';
import { SCHEMAS } from '../src/schemas.ts';
import { schemaAt } from './openapi.ts';

test('each schema can be linked to, in a file whose links lead somewhere', () => {
  const d = descriptions('https://relay.example.com', { relay: true, files: true });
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

test('the OpenAPI document has the endpoints of a relay, a file server or both', async () => {
  for (const [is, has] of [
    [{ relay: true }, [true, false]],
    [{ files: true }, [false, true]],
    [{ relay: true, files: true }, [true, true]],
  ] as const) {
    const doc = descriptions('https://relay.example.com', is).at('/openapi.json')!.body as { paths: Record<string, unknown> };
    assert.deepEqual(['/query', '/files'].map((p) => p in doc.paths), has);
    const result = await new Validator().validate(structuredClone(doc));
    assert.ok(result.valid, JSON.stringify(result.errors));
  }
});

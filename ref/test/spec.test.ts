// The definitions and patterns the spec's own text gives, checked against this implementation.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compilePattern } from '../src/iregexp.ts';
import { checkDefinition, DEFINITION_SCHEMA, kindOf, STANDARD_DEFINITIONS, type Definition } from '../src/kinds.ts';

const SPEC = new URL('../../spec/', import.meta.url);
const files = readdirSync(SPEC).filter((f) => f.endsWith('.md'));
const read = (f: string) => readFileSync(new URL(f, SPEC), 'utf8');

/** Every ```json block in a spec file that parses, with the section it's in. */
function blocks(f: string): { section: string; json: unknown }[] {
  const out: { section: string; json: unknown }[] = [];
  let section = '';
  const text = read(f);
  for (const m of text.matchAll(/^(#+ .*)$|```json\n([\s\S]*?)```/gm)) {
    if (m[1]) section = m[1];
    else {
      try {
        out.push({ section, json: JSON.parse(m[2]!) });
      } catch {
        // Examples with … or <placeholders> aren't JSON.
      }
    }
  }
  return out;
}

const isDefinition = (x: unknown): x is Definition => typeof x === 'object' && x !== null && 'name' in x && 'storage' in x;

/** Every `pattern` member anywhere in a JSON value. */
function patternsIn(x: unknown, out: string[] = []): string[] {
  if (Array.isArray(x)) x.forEach((v) => patternsIn(v, out));
  else if (typeof x === 'object' && x !== null) {
    for (const [k, v] of Object.entries(x)) {
      if (k === 'pattern' && typeof v === 'string') out.push(v);
      else patternsIn(v, out);
    }
  }
  return out;
}

test('every definition in the spec is valid, and the ones it defines are this implementation\'s', () => {
  const found = files.flatMap((f) => blocks(f).map((b) => b.json).filter(isDefinition).map((d) => ({ f, d })));
  assert.ok(found.length >= 10);
  for (const { f, d } of found) {
    assert.doesNotThrow(() => checkDefinition(d), `${f}: ${d.name}`);
    const mine = STANDARD_DEFINITIONS[d.name];
    if (mine) {
      assert.deepEqual(d, mine, `${f}: ${d.name} differs from src/kinds.ts`);
      assert.equal(kindOf(d), kindOf(mine));
    }
  }
});

test('the schema of definitions 04 §3.5 gives is this implementation\'s', () => {
  const schemas = blocks('04-records.md').filter((b) => b.section.startsWith('### 3.5') && typeof b.json === 'object' && b.json !== null && 'types' in b.json && !('name' in b.json));
  assert.equal(schemas.length, 1);
  assert.deepEqual(schemas[0]!.json, DEFINITION_SCHEMA);
});

test('every pattern in the spec is an I-Regexp within the limits', () => {
  const patterns = files.flatMap((f) => blocks(f).flatMap((b) => patternsIn(b.json)));
  // And the patterns 04 §3.3 and 08 §4 give in their text, as examples of patterns and of errors.
  const text = read('04-records.md') + read('08-conventions.md');
  const inText = ['[a-z0-9-]+', '[0-9a-f]{40}', '[a-z]{1,64}', '[0-9a-f]{128}', '[a-z0-9]+(-[a-z0-9]+)*'];
  for (const p of [...inText, '[z-a]', '{3,2}']) assert.ok(text.includes(`\`${p}\``), `the spec no longer says ${p}`);
  patterns.push(...inText);
  assert.ok(patterns.length >= 12, `found ${patterns.length}`);
  for (const p of patterns) assert.doesNotThrow(() => compilePattern(p), p);
  assert.equal(compilePattern('[a-z]{1,64}').atoms, 64);
  assert.equal(compilePattern('[0-9a-f]{128}').atoms, 128);
  assert.throws(() => compilePattern('[z-a]'), /ends before it starts/);
  assert.throws(() => compilePattern('a{3,2}'), /smaller than its first/);
});

test('the conventions\' examples, assembled into definitions, are valid (08 §2, §3)', () => {
  const examples = blocks('08-conventions.md');
  const fields = examples.find((b) => b.section.includes('Common fields'))!.json as Record<string, unknown>;
  const media = examples.find((b) => b.section.includes('Media'))!.json as Record<string, unknown>;
  assert.ok(fields && media);
  const common = { name: 'example', storage: 'regular', types: media.types, body: { type: 'object', fields } } as unknown as Definition;
  const withMedia = { name: 'example', storage: 'regular', types: media.types, body: { type: 'object', fields: (media.body as Definition['body']).fields } } as unknown as Definition;
  const both = { name: 'example', storage: 'regular', types: media.types, body: { type: 'object', fields: { ...fields, ...(media.body as Definition['body']).fields } } } as unknown as Definition;
  for (const d of [common, withMedia, both]) assert.doesNotThrow(() => checkDefinition(d));
  // Their patterns match what the conventions say they're for.
  const p = (path: string[]) => compilePattern(path.reduce((x: any, k) => x[k], both) as string);
  assert.ok(p(['body', 'fields', 'topics', 'of', 'pattern']).matches('ankh'));
  assert.ok(p(['body', 'fields', 'topics', 'of', 'pattern']).matches('日本語_2'));
  for (const t of ['コーヒー', 'हिन्दी', 'العَرَبِيَّة']) assert.ok(p(['body', 'fields', 'topics', 'of', 'pattern']).matches(t), t);
  assert.ok(!p(['body', 'fields', 'topics', 'of', 'pattern']).matches('Ankh'));
  assert.ok(!p(['body', 'fields', 'topics', 'of', 'pattern']).matches('#ankh'));
  for (const tag of ['en', 'pt-BR', 'zh-Hant-TW', 'sr-Latn-RS']) assert.ok(p(['body', 'fields', 'languages', 'of', 'pattern']).matches(tag), tag);
  for (const tag of ['e', 'en_US', 'en-', '-en']) assert.ok(!p(['body', 'fields', 'languages', 'of', 'pattern']).matches(tag), tag);
  assert.ok(p(['body', 'fields', 'geohash', 'pattern']).matches('u4pruydqqvj'));
  assert.ok(!p(['body', 'fields', 'geohash', 'pattern']).matches('u4pruydqqva'), 'a is not in the geohash alphabet');
  const image = p(['types', 'image', 'fields', 'type', 'pattern']);
  const video = p(['types', 'media', 'variants', 'video', 'fields', 'type', 'pattern']);
  const audio = p(['types', 'media', 'variants', 'audio', 'fields', 'type', 'pattern']);
  for (const t of ['image/jpeg', 'image/webp', 'image/svg+xml', 'image/vnd.microsoft.icon']) assert.ok(image.matches(t), t);
  for (const t of ['image', 'Image/JPEG', 'image/jpeg; q=1', 'video/mp4', 'application/json']) assert.ok(!image.matches(t), t);
  assert.ok(video.matches('video/mp4') && !video.matches('image/gif'));
  assert.ok(audio.matches('audio/ogg') && !audio.matches('video/ogg'));
  const file = p(['types', 'media', 'variants', 'file', 'fields', 'type', 'pattern']);
  for (const t of ['application/pdf', 'image/png', 'text/plain', 'model/gltf-binary', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']) assert.ok(file.matches(t), t);
  for (const t of ['pdf', 'application/', '/pdf', 'Application/PDF', 'text/plain; charset=utf-8', 'a/b/c']) assert.ok(!file.matches(t), t);
});

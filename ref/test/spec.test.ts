// The definitions, patterns and tables the text of spec/ and kinds/ gives, checked against this implementation.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CIPHERTEXT_TYPE } from '../src/algs.ts';
import { ERROR_STATUS } from '../src/http.ts';
import { LIMIT_FLOORS } from '../src/info.ts';
import { compilePattern } from '../src/iregexp.ts';
import { ALL_DEFINITIONS, checkDefinition, DEFINITION_SCHEMA, kindOf, MIN_SEALED, PROTOCOL_DEFINITIONS, STANDARD_DEFINITIONS, TYPE_NAMES, type Definition } from '../src/kinds.ts';
import { CORE_META } from '../src/query.ts';
import { MEMBERS } from '../src/record.ts';
import { SCHEMAS } from '../src/schemas.ts';

const ROOT = new URL('../../', import.meta.url);
const markdown = (dir: string) => readdirSync(new URL(dir, ROOT)).filter((f) => f.endsWith('.md')).map((f) => dir + f);
const files = [...markdown('spec/'), ...markdown('kinds/')];
const read = (f: string) => readFileSync(new URL(f, ROOT), 'utf8');

/** Every ```json block in a spec file that parses, with the section it's in. */
function blocks(f: string): { section: string; json: unknown }[] {
  const out: { section: string; json: unknown }[] = [];
  let section = '';
  const text = read(f);
  for (const m of text.matchAll(/^(#+ .*)$|```json .*\n([\s\S]*?)```/gm)) {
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

const isDefinition = (x: unknown): x is Definition => typeof x === 'object' && x !== null && 'name' in x && 'body' in x;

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
  // Each of this repository's kinds is written out once.
  assert.deepEqual(found.map(({ d }) => d.name).filter((n) => n in ALL_DEFINITIONS).sort(), Object.keys(ALL_DEFINITIONS).sort());
  for (const { f, d } of found) {
    assert.doesNotThrow(() => checkDefinition(d), `${f}: ${d.name}`);
    const mine = ALL_DEFINITIONS[d.name];
    if (mine) {
      assert.deepEqual(d, mine, `${f}: ${d.name} differs from src/kinds.ts`);
      assert.equal(kindOf(d), kindOf(mine));
    }
  }
});

test('the schema of definitions 03 §8.2 gives is this implementation\'s', () => {
  const schemas = blocks('spec/03-definitions.md').filter((b) => b.section.startsWith('### 8.2') && typeof b.json === 'object' && b.json !== null && 'types' in b.json && !('name' in b.json));
  assert.equal(schemas.length, 1);
  assert.deepEqual(schemas[0]!.json, DEFINITION_SCHEMA);
});

test('every pattern in the spec is an I-Regexp within the limits', () => {
  const patterns = files.flatMap((f) => blocks(f).flatMap((b) => patternsIn(b.json)));
  // And the patterns 03 §5.1 and kinds/design.md#storage-and-slots give in their text, as examples of patterns and of errors.
  const text = read('spec/03-definitions.md') + read('kinds/design.md');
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

test('the conventions\' examples, assembled into definitions, are valid (kinds/fields.md, kinds/media.md)', () => {
  const fields = blocks('kinds/fields.md').find((b) => b.section === '## All of them')!.json as Record<string, unknown>;
  const media = blocks('kinds/media.md').find((b) => b.section === '## In a definition')!.json as Record<string, unknown>;
  assert.ok(fields && media);
  const common = { name: 'example', types: media.types, body: { type: 'object', fields } } as unknown as Definition;
  const withMedia = { name: 'example', types: media.types, body: { type: 'object', fields: (media.body as Definition['body']).fields } } as unknown as Definition;
  const both = { name: 'example', types: media.types, body: { type: 'object', fields: { ...fields, ...(media.body as Definition['body']).fields } } } as unknown as Definition;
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

test('All kinds lists the kinds there are, and each standard one has a page with the fields of its definition (kinds/README.md)', () => {
  const index = read('kinds/README.md');
  const listed = (heading: string) => {
    const from = index.indexOf(`\n## ${heading}\n`);
    return [...index.slice(from, index.indexOf('\n## ', from + 1)).matchAll(/^\| `([a-z-]+)` \|/gm)].map((m) => m[1]);
  };
  assert.deepEqual(listed("The protocol's kinds"), Object.keys(PROTOCOL_DEFINITIONS));
  assert.deepEqual(listed('Standard kinds'), Object.keys(STANDARD_DEFINITIONS));
  const own = read('spec/03-definitions.md');
  assert.deepEqual([...own.slice(own.indexOf('## 9. ')).matchAll(/^\| `([a-z-]+)` \|/gm)].map((m) => m[1]), Object.keys(PROTOCOL_DEFINITIONS));

  for (const [name, d] of Object.entries(STANDARD_DEFINITIONS)) {
    const page = read(`kinds/${name}.md`);
    // Its fields, each once, and whether it's required.
    const at = page.indexOf('\n## Fields\n');
    const rows = at < 0 ? [] : [...page.slice(at, page.indexOf('\n## ', at + 1)).matchAll(/^\| (`[a-z]\w*`(?:, `[a-z]\w*`)*) \| .*? \| (yes|no) \|/gm)];
    const fields = rows.flatMap((m) => [...m[1]!.matchAll(/`(\w+)`/g)].map((f) => [f[1]!, m[2] === 'yes'] as const));
    assert.deepEqual(fields.map(([f]) => f).sort(), Object.keys(d.body.fields).sort(), `${name}'s fields`);
    for (const [f, required] of fields) assert.equal(required, d.body.required?.includes(f) ?? false, `${name}'s ${f}`);
  }
});

test('the sizes and type of ciphertexts that the text gives are this implementation\'s (03 §5.19, 05 §5, 06 §2)', () => {
  const type = [...CIPHERTEXT_TYPE].map((b) => b.toString(16).padStart(2, '0')).join(' ');
  assert.match(read('spec/06-encryption.md'), new RegExp(`= varint\\(0xa000\\) = ${type}\\n`));
  assert.match(read('spec/05-encoding.md'), new RegExp(`\\| ChaCha20-Poly1305 \\| \`${type}\``));
  const sizes = [...read('spec/03-definitions.md').matchAll(/least\s+([\d,]+) bytes/g)].map((m) => Number(m[1]!.replace(',', '')));
  assert.deepEqual(sizes, [MIN_SEALED]);
});

test('03 has a heading for every member and type of a definition, and tables that name them all', () => {
  const text = read('spec/03-definitions.md');
  const headings = [...text.matchAll(/^### (\d\.\d+) (.*)$/gm)].map((m) => [m[1]!, m[2]!] as const);
  const members = Object.keys(DEFINITION_SCHEMA.body.fields);
  const named = headings.filter(([n]) => n.startsWith('3.')).flatMap(([, h]) => [...h.matchAll(/`(\w+)`/g)].map((m) => m[1]!));
  assert.deepEqual(named.sort(), members.sort());
  const types = headings.filter(([n]) => n.startsWith('5.')).map(([, h]) => /`(\w+)`/.exec(h)![1]!);
  assert.deepEqual([...types].sort(), [...TYPE_NAMES].sort());
  for (const [n, h] of headings.filter(([n]) => n.startsWith('5.'))) assert.ok(text.includes(`| ${h} (§${n}) |`), `${h} in the table of types`);
});

test('02 has a heading for every member of a record and path of meta, and tables that name them all', () => {
  const text = read('spec/02-records.md');
  const under = (n: string) => [...text.matchAll(/^### (\d\.\d+) `([\w.]+)`$/gm)].filter((m) => m[1]!.startsWith(n)).map((m) => [m[1]!, m[2]!] as const);
  const envelope = under('2.');
  const meta = under('4.');
  assert.deepEqual(envelope.map(([, name]) => name).sort(), MEMBERS.filter((m) => m !== 'body').sort());
  assert.deepEqual(meta.map(([, name]) => name).sort(), Object.keys(CORE_META).map((m) => `meta.${m}`).sort());
  for (const [n, name] of [...envelope, ...meta]) assert.ok(text.includes(`| \`${name}\` (§${n}) |`), `${name} in its table`);
});

test('the index has every member, type, operator, error, limit and kind (docs/index.md)', () => {
  const index = read('docs/index.md');
  const under = (heading: string) => {
    const from = index.indexOf(`\n## ${heading}\n`);
    assert.ok(from >= 0, heading);
    const to = index.indexOf('\n## ', from + 1);
    return [...index.slice(from, to < 0 ? undefined : to).matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]!).sort();
  };
  const same = (heading: string, names: Iterable<string>) => assert.deepEqual(under(heading), [...names].sort(), heading);
  same('In a record', MEMBERS);
  same('In `meta`', Object.keys(CORE_META).map((m) => `meta.${m}`));
  same('In a definition', Object.keys(DEFINITION_SCHEMA.body.fields));
  same('Types', TYPE_NAMES);
  same('On a type', Object.keys(DEFINITION_SCHEMA.types.type!.fields!).filter((m) => m !== 'type'));
  same('Errors', Object.keys(ERROR_STATUS));
  const { count, 'count-range': range } = SCHEMAS;
  same('In a count', new Set(['split', ...Object.keys(count!.properties!), ...Object.keys(range!.properties!)]));
  same('In a request to publish', ['definitions', 'record', 'replaces']);
  same("A relay's limits", Object.keys(LIMIT_FLOORS));
  same('Kinds', Object.keys(ALL_DEFINITIONS));
  // Operators and a query's members are in 08's tables.
  const queries = read('spec/08-queries.md');
  const operators = queries.slice(queries.indexOf('## 2. Filters'), queries.indexOf('## 4. Versions'));
  same('Operators', new Set([...[...operators.matchAll(/`(\$[a-zA-Z]+)`/g)].map((m) => m[1]!).filter((o) => !['$regex', '$where', '$expr', '$size', '$type'].includes(o)), '$from', '$select']));
  const members = queries.slice(queries.indexOf('| Member | Req. |'), queries.indexOf('Other members, or other'));
  same('In a query', [...members.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]!));
});

test('every section that comments, vectors and tests name is there', () => {
  // Each document's numbered sections, and each kinds/ page's headings as links name them.
  const sections = new Set<string>();
  for (const f of markdown('spec/')) {
    const n = f.slice('spec/'.length, 'spec/'.length + 2);
    for (const m of read(f).matchAll(/^#{2,4} (\d+(?:\.\d+)*)\.? /gm)) sections.add(`${n} §${m[1]}`);
  }
  const anchors = new Set(markdown('kinds/'));
  for (const f of markdown('kinds/')) {
    for (const m of read(f).matchAll(/^#{2,4} (.+)$/gm)) anchors.add(`${f}#${m[1]!.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-')}`);
  }
  const sources = (dir: string): string[] => readdirSync(new URL(dir, ROOT), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => dir + f);
  const missing: string[] = [];
  for (const f of ['ref/src/', 'ref/scripts/', 'ref/test/', 'relay/src/', 'relay/scripts/', 'relay/test/', 'push/src/', 'push/test/', 'site/src/'].flatMap(sources)) {
    const text = read(f);
    for (const m of text.matchAll(/(?<![\w.])((?:0\d|1\d) §[\d.]*\d)((?:(?:, and |, | and | to )§[\d.]*\d)*)/g)) {
      const more = [...m[2]!.matchAll(/§[\d.]*\d/g)].map((x) => `${m[1]!.slice(0, 2)} ${x[0]}`);
      for (const at of [m[1]!, ...more]) if (!sections.has(at)) missing.push(`${f}: ${at}`);
    }
    for (const m of text.matchAll(/(?<![\w/])kinds\/[\w-]+\.md(?:#[\w-]+)?/g)) if (!anchors.has(m[0])) missing.push(`${f}: ${m[0]}`);
  }
  assert.deepEqual(missing, []);
});

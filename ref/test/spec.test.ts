// The definitions, patterns and tables the text of spec/ and kinds/ gives, checked against this implementation.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CIPHERTEXT_TYPE } from '../src/algs.ts';
import { cidOf } from '../src/codec.ts';
import { createFileSecret } from '../src/files.ts';
import { ERROR_STATUS } from '../src/http.ts';
import { LIMIT_FLOORS } from '../src/info.ts';
import { compilePattern } from '../src/iregexp.ts';
import { ALL_DEFINITIONS, checkDefinition, checkValue, DEFINITION_SCHEMA, kindOf, MIN_SEALED, PROTOCOL_DEFINITIONS, publishOf, TYPE_NAMES, type Definition, type Type } from '../src/kinds.ts';
import { CORE_META } from '../src/query.ts';
import { MEMBERS } from '../src/record.ts';
import { SCHEMAS } from '../src/schemas.ts';
import { formatAddress } from '../src/address.ts';
import { kem, makeIdentity } from './helpers.ts';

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
  // Each of this repository's kinds is written out once, on its page, and the protocol's own in their chapters too.
  const defined = (dir: string) => found.filter(({ f, d }) => f.startsWith(dir) && d.name in ALL_DEFINITIONS).map(({ f, d }) => [d.name, f] as const);
  assert.deepEqual(defined('kinds/').sort(), Object.keys(ALL_DEFINITIONS).map((n) => [n, `kinds/${n}.md`]).sort());
  assert.deepEqual(defined('spec/').map(([n]) => n).sort(), Object.keys(PROTOCOL_DEFINITIONS).sort());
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
  for (const t of ['コーヒー', 'हिन्दी', 'العَرَبِيَّة', 'می\u200cخواهم', 'スター・ウォーズ', 'paral·lel']) assert.ok(p(['body', 'fields', 'topics', 'of', 'pattern']).matches(t), t);
  assert.ok(!p(['body', 'fields', 'topics', 'of', 'pattern']).matches('Ankh'));
  assert.ok(!p(['body', 'fields', 'topics', 'of', 'pattern']).matches('#ankh'));
  for (const tag of ['en', 'pt-BR', 'zh-Hant-TW', 'sr-Latn-RS', 'es-419', 'de-1996', 'sl-rozaj', 'yue']) assert.ok(p(['body', 'fields', 'languages', 'of', 'pattern']).matches(tag), tag);
  for (const tag of ['e', 'en_US', 'en-', '-en', 'pt-br', 'PT', 'EN-us', 'zh-hant', 'zh-TW-Hant']) assert.ok(!p(['body', 'fields', 'languages', 'of', 'pattern']).matches(tag), tag);
  assert.ok(p(['body', 'fields', 'geohash', 'pattern']).matches('u4pruydqqvj'));
  assert.ok(!p(['body', 'fields', 'geohash', 'pattern']).matches('u4pruydqqva'), 'a is not in the geohash alphabet');
  const image = p(['types', 'image', 'fields', 'type', 'pattern']);
  const video = p(['body', 'fields', 'media', 'of', 'variants', 'video', 'fields', 'type', 'pattern']);
  const audio = p(['body', 'fields', 'media', 'of', 'variants', 'audio', 'fields', 'type', 'pattern']);
  for (const t of ['image/jpeg', 'image/webp', 'image/svg+xml', 'image/vnd.microsoft.icon']) assert.ok(image.matches(t), t);
  for (const t of ['image', 'Image/JPEG', 'image/jpeg; q=1', 'video/mp4', 'application/json']) assert.ok(!image.matches(t), t);
  assert.ok(video.matches('video/mp4') && !video.matches('image/gif'));
  assert.ok(audio.matches('audio/ogg') && !audio.matches('video/ogg'));
  const file = p(['body', 'fields', 'media', 'of', 'variants', 'file', 'fields', 'type', 'pattern']);
  for (const t of ['application/pdf', 'image/png', 'text/plain', 'model/gltf-binary', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']) assert.ok(file.matches(t), t);
  for (const t of ['pdf', 'application/', '/pdf', 'Application/PDF', 'text/plain; charset=utf-8', 'a/b/c']) assert.ok(!file.matches(t), t);
});

/** A record as the text shows it, with `…` and `<kind>` in place of long values. */
type Shown = { kind: string; slot?: string; updated?: string; expires?: string; body: unknown };

/** Every ```json record block that shows more than a member. Its last line is `…` where it leaves members out. */
const shownRecords = (f: string): Shown[] =>
  [...read(f).matchAll(/^ *```json record\n(\{[\s\S]*?)^ *```/gm)].map((m) => JSON.parse(m[1]!.replace(/,\s*…\s*}\s*$/, '\n}')) as Shown);

test('the walkthrough names the post kind by its id (docs/walkthrough.md)', () => {
  assert.ok(read('docs/walkthrough.md').includes('\n<post> = ' + kindOf(ALL_DEFINITIONS.post!) + '\n'));
});

test('every example of a record is of its kind, but for what it shortens', () => {
  const someone = makeIdentity('an example');
  /** The value, with each shortened string in it one its type takes. */
  const whole = (t: Type, v: unknown, types: Readonly<Record<string, Type>>): unknown => {
    if (t.type === 'ref') return whole(types[t.to!]!, v, types);
    if (Array.isArray(v)) return v.map((x) => (t.of ? whole(t.of, x, types) : x));
    if (typeof v === 'object' && v !== null) {
      const fields = t.variants ? fieldsOf(t, (v as { variant: string }).variant, types) : t.fields;
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fields?.[k] ? whole(fields[k]!, x, types) : t.type === 'map' && t.of ? whole(t.of, x, types) : x]));
    }
    if (typeof v !== 'string' || !/…|<[a-z-]+>/.test(v)) return v;
    // Two different ones stay so.
    const cid = cidOf({ v });
    switch (t.type) {
      case 'identity': return makeIdentity(v).identity;
      case 'cid': case 'id': return cid;
      case 'address': return formatAddress(someone.identity, cid, 'example');
      case 'key': return t.role?.includes('encryption') ? kem('an example').key : t.role?.includes('root') ? someone.root.key : t.role?.includes('file') ? createFileSecret() : someone.signing(0).key;
      case 'url': return v.replace(/did:key:u[\w-]*…[\w-]*/g, someone.identity).replace(/<[a-z-]+>/g, cid).replaceAll('…', 'x');
      case 'string': return v.replace('…', 'x'.repeat(t.pattern?.endsWith('{43}') ? 44 - v.length : 1));
      default: return 'A'.repeat(t.max ?? 4096);
    }
  };
  const fieldsOf = (t: Type, variant: string, types: Readonly<Record<string, Type>>) => {
    const of = t.variants![variant];
    return of && (of.type === 'ref' ? types[of.to!]! : of).fields;
  };
  const seen = new Set<string>();
  for (const f of [...files, ...markdown('docs/'), 'README.md']) {
    for (const r of shownRecords(f)) {
      const name = /^<([a-z-]+)>$/.exec(r.kind)?.[1];
      const d = name && ALL_DEFINITIONS[name];
      if (!d) continue;
      seen.add(name);
      const at = `${f}: the example of ${name}`;
      const types = d.types ?? {};
      const body = whole(d.body, r.body, types);
      assert.doesNotThrow(() => checkValue(d.body, body, 'body', types), at);
      assert.equal(r.slot !== undefined, d.slot !== undefined, `${at}: slot`);
      if (!d.slot) assert.equal(r.updated, undefined, `${at}: updated`);
      if (d.slot) assert.doesNotThrow(() => checkValue(d.slot as Type, whole(d.slot as Type, r.slot, types), 'slot', types), at);
      if (d.expires === 'forbidden') assert.equal(r.expires, undefined, at);
      if (d.expires === 'required') assert.ok(r.expires, at);
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(ALL_DEFINITIONS).sort());
});

test('All kinds lists the kinds there are, and each has a page with the fields of its definition (kinds/README.md)', () => {
  const index = read('kinds/README.md').split('\n## Making your own\n')[0]!;
  const rows = [...index.matchAll(/^\| \[`([a-z-]+)`\]\(([a-z-]+)\.md\) \| .* \| (.*) \|$/gm)];
  assert.deepEqual(rows.map((m) => m[1]), Object.keys(ALL_DEFINITIONS));
  for (const [, name, page, readers] of rows) {
    assert.equal(page, name);
    const d = ALL_DEFINITIONS[name!]!;
    const hidden = d.readers !== undefined || publishOf(d) === 'refuse' || /"type":"(encrypted|sealed|ciphertext)"/.test(JSON.stringify(d.body));
    assert.equal(readers !== 'everyone', hidden, `who reads a ${name}`);
  }
  // The site has them in the same groups.
  const groups = [...index.matchAll(/^(?:## (.+)|\| \[`([a-z-]+)`\].*)$/gm)].map((m) => m[1] ?? m[2]!);
  const site = read('site/src/site.ts');
  const contents = site.slice(site.indexOf(`{ part: '${groups[0]}'`), site.indexOf("name: 'Guides'"));
  assert.deepEqual([...contents.matchAll(/part: '([^']+)'|kind\('([a-z-]+)'/g)].map((m) => m[1] ?? m[2]!), groups);
  const own = read('spec/03-definitions.md');
  assert.deepEqual([...own.slice(own.indexOf('## 9. ')).matchAll(/^\| \[`([a-z-]+)`\]/gm)].map((m) => m[1]), Object.keys(PROTOCOL_DEFINITIONS));

  for (const [name, d] of Object.entries(ALL_DEFINITIONS)) {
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

/** What `meta` has, its work once, whatever the algorithms. */
const metaNames = [...new Set(Object.keys(CORE_META).map((m) => `meta.${m.split('.')[0]}`))].sort();

test('02 has a heading for every member of a record and path of meta, and tables that name them all', () => {
  const text = read('spec/02-records.md');
  const under = (n: string) => [...text.matchAll(/^### (\d\.\d+) `([\w.]+)`$/gm)].filter((m) => m[1]!.startsWith(n)).map((m) => [m[1]!, m[2]!] as const);
  const envelope = under('2.');
  const meta = under('4.');
  assert.deepEqual(envelope.map(([, name]) => name).sort(), MEMBERS.filter((m) => m !== 'body').sort());
  assert.deepEqual(meta.map(([, name]) => name).sort(), metaNames);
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
  same('In `meta`', metaNames);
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
  for (const f of ['ref/src/', 'ref/scripts/', 'ref/test/', 'relay/src/', 'relay/scripts/', 'relay/test/', 'push/src/', 'push/test/', 'git/src/', 'git/test/', 'containers/src/', 'containers/test/', 'site/src/'].flatMap(sources)) {
    const text = read(f);
    for (const m of text.matchAll(/(?<![\w.])((?:0\d|1\d) §[\d.]*\d)((?:(?:, and |, | and | to )§[\d.]*\d)*)/g)) {
      const more = [...m[2]!.matchAll(/§[\d.]*\d/g)].map((x) => `${m[1]!.slice(0, 2)} ${x[0]}`);
      for (const at of [m[1]!, ...more]) if (!sections.has(at)) missing.push(`${f}: ${at}`);
    }
    for (const m of text.matchAll(/(?<![\w/])kinds\/[\w-]+\.md(?:#[\w-]+)?/g)) if (!anchors.has(m[0])) missing.push(`${f}: ${m[0]}`);
  }
  assert.deepEqual(missing, []);
});

test('every CID the text shows could be one: base32, whose last character has no stray bits (05 §2)', () => {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  const wrong = [...files, ...markdown('docs/'), 'README.md'].flatMap((f) =>
    [...read(f).matchAll(/\bbafkrei([a-z0-9]*)(?:…([a-z0-9]*))?/g)]
      .filter(([whole, start, end]) => {
        const last = end || (whole.length === 59 ? start!.at(-1)! : '');
        return /[^a-z2-7]/.test(start! + (end ?? '')) || (last !== '' && alphabet.indexOf(last.at(-1)!) % 4 !== 0);
      })
      .map(([whole]) => `${f}: ${whole}`));
  assert.deepEqual(wrong, []);
});

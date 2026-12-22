// The official kinds, from the table in 04 §7, each with its definition from
// the vectors, checked against its id, and a valid record of it from the
// record vectors: the Kinds page (kindsPage) and the canonical bytes served at
// /kinds/<kind> (pages/kinds/[id].ts).

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import GithubSlugger from 'github-slugger';
import { REPO } from './paths';

/**
 * JSON in canonical form (01 §1, RFC 8785): members sorted by their names'
 * UTF-16 code units, no whitespace. Definitions hold only strings, integers,
 * booleans, arrays and objects, which JSON.stringify writes as JCS does.
 */
function canonical(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonical).join(',')}]`;
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(x);
}

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

/** The bytes of a base32 CID (01 §2), `b` and all. */
function cidBytes(cid: string): Buffer {
  if (!/^b[a-z2-7]+$/.test(cid)) throw new Error(`${cid}: not base32`);
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const c of cid.slice(1)) {
    value = (value << 5) | BASE32.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >> bits) & 0xff);
    }
  }
  return Buffer.from(out);
}

/** The heading id the site gives a heading (github-slugger, as rehypeHeadingIds does). */
const slug = (text: string) => new GithubSlugger().slug(text);

export interface Kind {
  name: string;
  id: string;
  storage: string;
  /** Where it is defined, as Markdown linked from spec/. */
  where: string;
  core: boolean;
  definition: unknown;
  /** Its definition's canonical bytes, which its id names. */
  bytes: Buffer;
  /** The first valid record of it in the record vectors, and what they call it. */
  example: { name: string; record: unknown };
}

const COUNTS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

/** The official kinds. Throws if a definition doesn't hash to its kind. */
export function officialKinds(): Kind[] {
  const records = readFileSync(join(REPO, 'spec/04-records.md'), 'utf8');
  const section = /^## \d+\. Kinds this specification defines\n([\s\S]*?)(?=^## |^### )/m.exec(records)?.[1];
  if (!section) throw new Error('spec/04-records.md: no table of kinds');
  const vectors = JSON.parse(readFileSync(join(REPO, 'ref/vectors/kinds.json'), 'utf8'));
  const byId = new Map<string, unknown>(vectors.valid.map((v: { id: string; definition: unknown }) => [v.id, v.definition]));
  const cases: { name: string; record: { kind: string }; expected: { valid: boolean } }[] = JSON.parse(
    readFileSync(join(REPO, 'ref/vectors/records.json'), 'utf8'),
  ).cases;
  // Headings in 04, by section number, for the table's bare "§8".
  const headings = new Map(
    [...records.matchAll(/^#{2,4} ((\d+(?:\.\d+)*)\.? .+)$/gm)].map(([, text, num]) => [num, slug(text)]),
  );
  const rows = [...section.matchAll(/^\| `([a-z-]+)` \| `(b[a-z2-7]+)` \| (.+?) \| (.+?) \|$/gm)];
  if (!rows.length) throw new Error('spec/04-records.md: table of kinds has no kinds');
  const core = /The first (\w+) are core/.exec(section)?.[1];
  const coreCount = (core && COUNTS[core]) || 0;
  return rows.map(([, name, id, storage, definedIn], i) => {
    const definition = byId.get(id);
    if (!definition) throw new Error(`ref/vectors/kinds.json: no definition for ${name} (${id})`);
    const bytes = Buffer.from(canonical(definition), 'utf8');
    const hash = createHash('sha256').update(bytes).digest();
    // A kind is the raw SHA-256 CID of its definition (01 §2): 0x01 0x55 0x12 0x20, then the hash.
    const expected = Buffer.concat([Buffer.from([0x01, 0x55, 0x12, 0x20]), hash]);
    if (!cidBytes(id).equals(expected)) throw new Error(`${name}: ${id} isn't the raw SHA-256 CID of its definition`);
    const example = cases.find((c) => c.expected.valid && c.record.kind === id);
    if (!example) throw new Error(`ref/vectors/records.json: no valid record of ${name} (${id})`);
    const where = definedIn.replace(/^§(\d+(?:\.\d+)*)$/, (s, num) => `[04 ${s}](04-records.md#${headings.get(num)})`);
    // The vectors' names end with what a verifier makes of the record: ": valid", and sometimes more.
    const exampleName = example.name.replace(/: valid$/, '').replace(/: valid([,;] )/, '$1');
    return { name, id, storage, where, core: i < coreCount, definition, bytes, example: { name: exampleName, record: example.record } };
  });
}

/** The page of official kinds, in Markdown, linked as if it were in spec/. */
export function kindsPage(): string {
  const sections = officialKinds().map(
    (k) => `## \`${k.name}\`

- **Id:** \`${k.id}\`
- **Storage, slot:** ${k.storage}
- **Core:** ${k.core ? 'yes, every relay has it ([04 §3.7](04-records.md#37-core-kinds))' : 'no, relays learn it when given its definition ([05 §6.2](05-relays.md#62-giving-a-relay-a-definition))'}
- **Defined in:** ${k.where}
- **Served at:** <a href="/kinds/${k.id}"><code>/kinds/${k.id}</code></a>

Its definition:

\`\`\`json
${JSON.stringify(k.definition, null, 2)}
\`\`\`

An example, from the [test vectors](../ref/vectors/): ${k.example.name}.

\`\`\`json
${JSON.stringify(k.example.record, null, 2)}
\`\`\`
`,
  );
  return `# Kinds

The kinds this specification defines
([04 §7](04-records.md#7-kinds-this-specification-defines)), each with its
definition and an example of a record of it, signed and checked as every
record in the test vectors is. A kind is the CID of its definition's
canonical form ([04 §3.1](04-records.md#31-kind-ids)), so anyone can check a
definition by hashing it, wherever it came from.

This site serves each one at the path relays do
([05 §6.1](05-relays.md#61-serving-definitions)), \`/kinds/<kind>\`: the
exact bytes the CID names, on one line, rather than indented as they are
shown here. Whatever headers the host sends with them, the bytes hash to the
kind. It is not a relay, and takes no definitions.

${sections.join('\n')}`;
}

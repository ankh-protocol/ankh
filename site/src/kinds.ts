// The kinds this repository defines, from the vectors, each with its definition
// checked against its id, and a valid record of it from the record vectors:
// what the All kinds page ends with (kindExamples), the ids that stand with the
// definitions in the text (kindOf), and the canonical bytes served at
// /files/<kind> (pages/files/[id].ts). Each is given the repository's root, as
// astro.config.mjs imports this before there's a REPO (paths.ts).

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * JSON in canonical form (05 §1, RFC 8785): members sorted by their names'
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

/** The bytes of a base32 CID (05 §2), `b` and all. */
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

export interface Kind {
  name: string;
  id: string;
  /** Its definition's canonical bytes, which its id names. */
  bytes: Buffer;
  /** The first valid record of it in the record vectors. */
  example: unknown;
}

const vectors = (root: string, name: string) => JSON.parse(readFileSync(join(root, 'ref/vectors', name), 'utf8'));

/** The kinds this repository defines. Throws if a definition doesn't hash to its kind. */
export function officialKinds(root: string): Kind[] {
  const valid: { name: string; id: string; definition: unknown }[] = vectors(root, 'kinds.json').valid;
  const cases: { record: { kind: string }; expected: { valid: boolean } }[] = vectors(root, 'records.json').cases;
  const found = valid.flatMap(({ name: title, id, definition }) => {
    const name = /^([a-z-]+) \(the spec's\)$/.exec(title)?.[1];
    if (!name) return [];
    const bytes = Buffer.from(canonical(definition), 'utf8');
    const hash = createHash('sha256').update(bytes).digest();
    // A kind is the raw SHA-256 CID of its definition (05 §2): 0x01 0x55 0x12 0x20, then the hash.
    const expected = Buffer.concat([Buffer.from([0x01, 0x55, 0x12, 0x20]), hash]);
    if (!cidBytes(id).equals(expected)) throw new Error(`${name}: ${id} isn't the raw SHA-256 CID of its definition`);
    const example = cases.find((c) => c.expected.valid && c.record.kind === id);
    if (!example) throw new Error(`ref/vectors/records.json: no valid record of ${name} (${id})`);
    return [{ name, id, bytes, example: example.record }];
  });
  if (!found.length) throw new Error('ref/vectors/kinds.json: no kinds of this repository');
  return found;
}

/** The id of the kind that JSON in the text defines, if it's one of this repository's, whole and exact. */
export function kindOf(definition: unknown, root: string): string | undefined {
  const bytes = Buffer.from(canonical(definition), 'utf8');
  return officialKinds(root).find((k) => k.bytes.equals(bytes))?.id;
}

/** What the All kinds page ends with: each kind's id, and a record of it, in Markdown. */
export function kindExamples(root: string): string {
  const each = officialKinds(root).map(
    (k) => `### \`${k.name}\`

<a href="/files/${k.id}" download="${k.name}.json"><code>${k.id}</code></a>

<details>
<summary>A signed one</summary>

\`\`\`json record
${JSON.stringify(k.example, null, 2)}
\`\`\`

</details>
`,
  );
  return `
## Ids and signed examples

Each kind's id leads to its definition: the exact bytes it's the hash of, at
the path relays serve them ([07 §4.1](../spec/07-relays.md#41-serving-definitions)).
Whatever headers this site's host sends with them, the bytes hash to the kind.
It is not a relay. The records are from the [test vectors](../ref/vectors/),
signed and checked as every one there is.

${each.join('\n')}`;
}

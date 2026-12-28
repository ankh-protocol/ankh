// What the text and the schemas say of each name: the sections, the kinds with
// their definitions, and the meanings of their fields, read from the tables on
// their pages, so that nothing is written twice.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { chapter, pages, resolveLink } from '../site';
import type { Sections } from './tip';

/** A type of a kind's definition (03 §5). */
export interface Type {
  type: string;
  min?: number;
  max?: number;
  values?: string[];
  of?: Type;
  fields?: Record<string, Type>;
  required?: string[];
  unique?: boolean;
  to?: string;
  pattern?: string;
  variants?: Record<string, Type>;
  [member: string]: unknown;
}

export interface Definition {
  name: string;
  slot?: Type;
  types?: Record<string, Type>;
  body: Type;
}

export interface Kind {
  name: string;
  id?: string;
  definition?: Definition;
  /** What it's for, from docs/index.md. */
  is?: string;
  /** The page or section that defines it, as docs/index.md links to it. */
  at?: string;
}

/** What the text says of a name, and where. */
export interface Meaning {
  words: string;
  /** The file it's in. */
  from: string;
  at: string;
}

export interface Schema {
  $ref?: string;
  title?: string;
  description?: string;
  externalDocs?: { description: string; url: string };
  type?: string | string[];
  const?: unknown;
  enum?: unknown[];
  properties?: Record<string, Schema>;
  patternProperties?: Record<string, Schema>;
  additionalProperties?: Schema | boolean;
  items?: Schema;
  oneOf?: Schema[];
  anyOf?: Schema[];
  required?: string[];
  [keyword: string]: unknown;
}

export interface Docs {
  sections: Sections;
  schemas: Record<string, Schema>;
  kinds: Map<string, Kind>;
  /** Definitions of the text's examples that pages use without defining them, by name. */
  examples: Map<string, Definition>;
  /** A kind by its id. */
  kindIds: Map<string, Kind>;
  /** What a field of a kind means, by the names on the way to it. */
  field(kind: string | undefined, path: string[]): Meaning | undefined;
}

const SCHEMAS = 'ref/schemas/ankh.schema.json';
const KINDS = 'ref/vectors/kinds.json';
const INDEX = 'docs/index.md';

/** The anchor that a heading of Markdown gets. */
const slug = (heading: string) => heading.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-');

/** Words with a period at their end. */
export const sentence = (s: string) => (/[.!?:]$/.test(s) ? s : `${s}.`);

/** The cells of a table's row, their `\|` kept whole. */
const cells = (row: string) => row.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());

/** The tables of a file whose first column names fields, each name with the last column that says what it means. */
function tables(src: string, text: string): Map<string, Map<string, Meaning>> {
  const out = new Map<string, Map<string, Meaning>>();
  let heading = '';
  let column = -1;
  for (const line of text.split('\n')) {
    const h = /^#{1,4} (.*)$/.exec(line);
    if (h) heading = slug(h[1]!);
    if (!line.startsWith('|')) {
      column = -1;
      continue;
    }
    const row = cells(line);
    if (/^(Field|Member|Variant|Limit)$/.test(row[0]!)) {
      column = row.findLastIndex((c) => /^(Meaning|Means|Is|Value)$/.test(c));
      continue;
    }
    if (column < 0 || /^-+$/.test(row[0]!)) continue;
    const names = [...row[0]!.matchAll(/`([\w$.-]+)`/g)].map((m) => m[1]!);
    // References to sections of the chapter mean nothing outside it, and the tip links to the section.
    const words = row[column]!.replace(/ ?\((?:\[[^\]]*§[^\]]*\]\([^)]*\)|§[\d.]+)(?:, §[\d.]+)*\)/g, '').replaceAll('\\|', '|').replace(/ \((?:as )?below\)|, as below/g, '').replace(/^Required\. /, '').replace('([below](', '([more](');
    const table = out.get(heading) ?? out.set(heading, new Map()).get(heading)!;
    for (const name of names) if (!table.has(name)) table.set(name, { words, from: src, at: `${src}#${heading}` });
  }
  return out;
}

/** What fields without a table are. */
const OWN: Record<string, Record<string, [string, string]>> = {
  deletion: {
    ids: ['Regular records to delete, by id.', 'spec/04-versions.md#5-deletion'],
    addresses: ['Addresses to delete, with every version at them.', 'spec/04-versions.md#5-deletion'],
    identities: ['Whose records to delete, all that are in the space. Only in a space.', 'spec/04-versions.md#52-everything-in-a-space'],
    content: ['Why, for people.', 'spec/04-versions.md#5-deletion'],
  },
  erasure: { identity: ['Whose records to delete, all of them: the author’s own.', 'spec/04-versions.md#51-deleting-everything'] },
  homes: {
    relays: ['The base URLs of the author’s homes, in the order to try them.', 'spec/11-homes.md#1-the-homes-record'],
    files: ['The base URLs of the file servers that have the author’s files, in the order to try them.', 'spec/11-homes.md#1-the-homes-record'],
  },
  member: { role: ['What the member may do: read, publish too, or remove others’ records as well.', 'spec/12-spaces.md#3-members'] },
  'encryption-key': {
    publicKey: ['The ML-KEM-768 key to encrypt to.', 'spec/06-encryption.md#1-encryption-keys'],
    revoked: ['Don’t encrypt to it any more. `retired`: nobody should; `compromised`: someone else may have what opens it.', 'spec/06-encryption.md#1-encryption-keys'],
  },
};

const LINKS: Record<string, string> = { url: 'The web page.', title: 'What to call it, if not its host.' };
const FEATURES: Record<string, string> = {
  variant: 'What the range is: a mention, a link, a topic or an emoji.',
  uri: 'Whom or what it names, by URI.',
  topic: 'The hashtag, as in `topics`.',
  cid: 'Which custom emoji, by its `cid` in `emojis`.',
};

/** Where the fields of the protocol's own kinds are described. */
const PROTOCOL: Record<string, [string, string]> = {
  key: ['spec/01-keys.md', '4-key-records'],
  auth: ['spec/09-authentication.md', '1-the-auth-record'],
  space: ['spec/12-spaces.md', '1-the-space-record'],
};

function read(root: string): Docs {
  const file = (src: string) => readFileSync(join(root, src), 'utf8');

  const chapters = new Map<string, string>();
  for (const { src } of pages.filter((p) => p.src.startsWith('spec/'))) {
    for (const [, heading, n] of file(src).matchAll(/^#{2,4} ((\d+(?:\.\d+)*)\.? .*)$/gm)) chapters.set(`${src.slice(5, 7)} §${n}`, `${src}#${slug(heading!)}`);
  }
  const names = new Map([...chapters].map(([label, path]) => [path, label]));
  const sections: Sections = (at) => {
    const path = chapters.get(at) ?? at;
    const href = resolveLink(path, '');
    if (!href) throw new Error(`no section ${at}`);
    const [src, hash] = path.split('#') as [string, string | undefined];
    const title = /^# (.*)$/m.exec(file(src))![1]!;
    const heading = hash && [...file(src).matchAll(/^#{2,4} (.*)$/gm)].map((m) => m[1]!).find((x) => slug(x) === hash);
    if (hash && !heading) throw new Error(`no section ${at}`);
    const label = heading?.replaceAll('`', '').replace(/^[\d.]+ /, '');
    return { href, label: names.has(path) ? `${names.get(path)} ${label}` : label ? `${chapter(title)[1]}: ${label}` : chapter(title)[1] };
  };

  // docs/index.md names every kind.
  const kinds = new Map<string, Kind>();
  const index = file(INDEX);
  for (const [, name, is, link] of index.slice(index.indexOf('\n## Kinds\n')).matchAll(/^\| `([a-z-]+)` \| (.*?) \| \[[^\]]*\]\(\.\.\/([^)]*)\) \|$/gm)) {
    if (!kinds.has(name!)) kinds.set(name!, { name: name!, is, at: link });
  }
  const kindIds = new Map<string, Kind>();
  const examples = new Map<string, Definition>();
  for (const v of JSON.parse(file(KINDS)).valid as { name: string; id: string; definition: Definition }[]) {
    const own = v.name.includes("(the spec's)");
    const kind = own ? kinds.get(v.definition.name) : { name: v.definition.name };
    if (!kind) throw new Error(`docs/index.md has no kind ${v.definition.name}`);
    Object.assign(kind, { id: v.id, definition: v.definition });
    kindIds.set(v.id, kind);
    if (v.definition.name.startsWith('example-')) examples.set(v.definition.name, v.definition);
  }

  const cache = new Map<string, Map<string, Map<string, Meaning>>>();
  const table = (src: string, heading: string) => {
    if (!cache.has(src)) cache.set(src, tables(src, file(src)));
    return cache.get(src)!.get(heading);
  };
  const shared = (name: string) => table('kinds/fields.md', 'all-of-them')?.get(name);
  const own = (words: string | undefined, at: string): Meaning | undefined => (words ? { words, from: at.split('#')[0]!, at } : undefined);

  function field(kind: string | undefined, path: string[]): Meaning | undefined {
    const m = find(kind, path);
    // Some say only that they're as elsewhere, which the reader isn't at.
    const as = m && /^As (?:in a (?:post|\[Post\][^ ]*)|a post's|in \[Shared fields\][^ ]*)\.? ?/.exec(m.words)?.[0];
    if (!as) return m;
    const whole = as.includes('Shared') ? shared(path.at(-1)!) : find('post', path);
    return whole ? { ...m, words: `${sentence(whole.words)} ${m.words.slice(as.length)}`.trim(), from: whole.from } : m;
  }

  function find(kind: string | undefined, path: string[]): Meaning | undefined {
    const name = path.at(-1)!;
    const inside = path.slice(0, -1);
    if (!inside.length) {
      const mine = kind && kinds.has(kind) ? OWN[kind]?.[name] : undefined;
      if (mine) return own(...mine);
      const [src, heading] = (kind && PROTOCOL[kind]) || [`kinds/${kind}.md`, 'fields'];
      return (kind && kinds.has(kind) && pages.some((p) => p.src === src) ? table(src, heading)?.get(name) : undefined) ?? shared(name);
    }
    const parent = inside.at(-1)!;
    if (kind === 'auth' && parent === 'request') return table('spec/09-authentication.md', '4-one-request')?.get(name);
    if (parent === 'refs') return table('kinds/fields.md', 'references')?.get(name);
    if (parent === 'facets' || parent === 'facet') return table('kinds/fields.md', 'facets')?.get(name);
    if (parent === 'feature') return own(FEATURES[name], 'kinds/fields.md#facets');
    if (parent === 'links') return own(LINKS[name], 'kinds/fields.md#all-of-them');
    if (kind === 'account' && parent === 'proof') return table('kinds/account.md', 'signatures')?.get(name);
    if (kind === 'site' && parent === 'manifest') return own({ cid: 'The hash of the manifest, which lists the site’s files.', size: 'The manifest’s size in bytes, exactly.' }[name], 'kinds/site.md#fields') ?? table('kinds/site.md', 'the-manifest')?.get(name);
    if (kind === 'repository-state' && parent === 'manifest') return own({ cid: 'The hash of the manifest, which lists the repository’s branches and packs.', size: 'The manifest’s size in bytes, exactly.', secret: 'What opens the manifest, if it’s encrypted.' }[name], 'kinds/repository-state.md#fields') ?? table('kinds/repository-state.md', 'the-manifest')?.get(name);
    if (kind === 'container-image' && parent === 'manifest') return own({ cid: 'The hash of the manifest, which lists the image’s layers, or an image for each platform.', size: 'The manifest’s size in bytes, exactly.', type: 'What sort of manifest it is, as a media type.' }[name], 'kinds/container-image.md#the-manifest');
    if (parent === 'packs') return table('kinds/repository-state.md', 'packs')?.get(name);
    if (parent === 'known' || (kind === 'known-accounts' && parent === 'accounts')) return table('kinds/known-accounts.md', 'fields')?.get(name);
    if (parent === 'muted') return table('kinds/muted-words.md', 'what-is-in-it')?.get(name);
    if (parent === 'builds') return table('kinds/app.md', 'builds')?.get(name);
    if (parent === 'opens') return table('kinds/app.md', 'opening-records')?.get(name);
    if (parent === 'files') return table(kind === 'site' ? 'kinds/site.md' : 'kinds/release.md', kind === 'site' ? 'the-manifest' : 'files')?.get(name);
    if (name === 'variant') return own('Which it is: an `image`, a `video`, an `audio` or a `file`.', 'kinds/media.md#what-a-record-says-of-a-file');
    if (name === 'language') return own('The language it’s in, as a BCP 47 tag.', 'kinds/media.md#what-a-record-says-of-a-file');
    if (name === 'name' && /^emojis?$/.test(parent)) return own('What to call it: letters, digits, `_` and `-`.', 'kinds/media.md#custom-emoji');
    // The members of files are the same wherever they are, and only files have a `cid` beside a `url`.
    return /^(media|image|avatar|banner|icon|video|audio|file|emojis?|poster|full|renditions|captions)$/.test(parent) ? table('kinds/media.md', 'what-a-record-says-of-a-file')?.get(name) : undefined;
  }

  return { sections, schemas: JSON.parse(file(SCHEMAS)).$defs, kinds, examples, kindIds, field };
}

let last: { stamp: string; docs: Docs } | undefined;

/** The documents as they are now: read again once one changes, as they do in dev. */
export function docsOf(root: string): Docs {
  const files = [SCHEMAS, KINDS, INDEX, ...['spec', 'kinds'].flatMap((d) => readdirSync(join(root, d)).map((f) => `${d}/${f}`))];
  const stamp = files.map((f) => statSync(join(root, f)).mtimeMs).join();
  if (last?.stamp !== stamp) last = { stamp, docs: read(root) };
  return last.docs;
}

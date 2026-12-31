// The tools, in the order /tools/ lists them. To add one, add it here and write
// src/tools/<slug>.astro, which is what its page has below its title.
//
// A tool that needs the protocol's rules asks ref/ for them (scripts/ref.ts),
// so it can't disagree with the specification.

import type { SignName } from './glyphs';
import { SECTIONS, pages } from './site';

export interface Tool {
  slug: string;
  title: string;
  sign: SignName;
  /** The slug of the tool it's a page of, which leads to it: /tools/ doesn't list it. */
  of?: string;
  /** What it does, in a line or two: under its title, and in the list. */
  about: string;
  /** The parts of the specification it follows, as links on this site. */
  rules: [string, string][];
}

export const TOOLS: Tool[] = [
  {
    slug: 'accounts',
    title: 'Accounts',
    sign: 'D28',
    about: 'Your name, your secret code, and the apps that use your account.',
    rules: [['Identities and keys', '/spec/01-keys/'], ['Signers', '/spec/14-signers/']],
  },
  {
    slug: 'sign',
    title: 'Sign a record',
    sign: 'S19',
    about: 'Write a record of any kind, sign it, change a letter and watch the seal break. Then publish it whole.',
    rules: [['Identities and keys', '/spec/01-keys/'], ['The envelope', '/spec/02-records/#2-the-envelope']],
  },
  {
    slug: 'apps',
    of: 'accounts',
    title: 'Connected apps',
    sign: 'S42',
    about: 'The other apps that use your account. Connect one, or disconnect it.',
    rules: [['Signers', '/spec/14-signers/'], ['Keys as text', '/spec/01-keys/#11-a-signing-key-as-text']],
  },
  {
    slug: 'check',
    title: 'Check a record',
    sign: 'U38',
    about: 'Weigh a record against its kind and its author’s keys, and learn what’s wrong with it.',
    rules: [['Validation', '/spec/02-records/#8-validation']],
  },
  {
    slug: 'kind',
    title: 'Name a kind',
    sign: 'V10',
    about: 'Write a definition, see whether it’s valid, and get the hash that is its name for ever.',
    rules: [['Kind definitions', '/spec/03-definitions/'], ['Designing a kind', '/guides/design/']],
  },
  {
    slug: 'relay',
    title: 'Test a relay',
    sign: 'U41',
    about: 'Give a relay’s address, and see whether it does all that the specification says, test by test.',
    rules: [['Relays', '/spec/07-relays/'], ['Queries', '/spec/08-queries/'], ['Relay policy', '/spec/10-policy/']],
  },
  {
    slug: 'cartouche',
    title: 'Write your name',
    sign: 'E23',
    about: 'Your name in hieroglyphs, spelled by sound as scribes spelled Cleopatra’s, in a ring to keep.',
    rules: [],
  },
];

/** What a path that isn't here is under (pages/404.astro). */
export const LOST: SignName = 'N25';

// Every page has a sign of its own, and a section has its first page's.
const under = new Map<SignName, string>([[LOST, 'the page for what isn’t found']]);
const all = [...pages, ...SECTIONS.filter((s) => !s.contents.length).map((s) => ({ path: s.href, sign: s.sign })), ...TOOLS.map((t) => ({ path: `/tools/${t.slug}/`, sign: t.sign }))];
for (const { path, sign } of all) {
  if (under.has(sign)) throw new Error(`${path} is under ${sign}, as is ${under.get(sign)}: give it another`);
  under.set(sign, path);
}
for (const { name, href, sign } of SECTIONS) {
  if (under.get(sign) !== href) throw new Error(`${name} is under ${sign}, which isn’t its first page’s`);
}

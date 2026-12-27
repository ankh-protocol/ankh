// The tools, in the order /tools/ lists them. To add one, add it here and write
// src/tools/<slug>.astro, which is what its page has below its title.
//
// A tool that needs the protocol's rules asks ref/ for them (scripts/ref.ts),
// so it can't disagree with the specification.

import type { SignName } from './glyphs';

export interface Tool {
  slug: string;
  title: string;
  sign: SignName;
  /** What it does, in a line or two: under its title, and in the list. */
  about: string;
  /** The parts of the specification it follows, as links on this site. */
  rules: [string, string][];
}

export const TOOLS: Tool[] = [
  {
    slug: 'sign',
    title: 'Sign a post',
    sign: 'S19',
    about: 'Make an identity, sign something with it, then change a letter and watch the seal break.',
    rules: [['Identities and keys', '/spec/01-keys/'], ['The envelope', '/spec/02-records/#2-the-envelope']],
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
    rules: [['Kind definitions', '/spec/03-definitions/'], ['Designing a kind', '/kinds/design/']],
  },
  {
    slug: 'cartouche',
    title: 'Write your name',
    sign: 'Y3',
    about: 'Your name in hieroglyphs, spelled by sound as scribes spelled Cleopatra’s, in a ring to keep.',
    rules: [],
  },
];

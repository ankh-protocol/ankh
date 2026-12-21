// What the site is made of: its name, its pages in reading order, and how a
// link in the repository's Markdown becomes a link on the site. Used by the
// Markdown plugins (from astro.config.mjs), the loader and the pages alike, so
// it imports nothing from Astro.

import { posix } from 'node:path';

export const NAME = 'Ankh Protocol';
export const TITLE = NAME;
export const STATUS = 'Draft 0';
export const DESCRIPTION =
  'Ankh is a post-quantum protocol for decentralized social media, a spiritual successor to Nostr.';

export interface Page {
  /** The source, relative to the repository root. */
  src: string;
  /** The file it becomes in dist. */
  out: string;
  /** Its name in the sidebar and pager, if not its title. */
  nav?: string;
  /** Made by the site rather than read from `src` (see kinds.ts). */
  generated?: 'kinds';
}

export interface Group {
  group: string;
}

/** Pages in reading order, with the sidebar's group headings among them. */
export const PAGES: (Page | Group)[] = [
  { src: 'README.md', out: 'index.html', nav: 'Overview' },
  { src: 'docs/from-nostr.md', out: 'from-nostr.html', nav: 'Coming from Nostr' },
  { group: 'Specification' },
  { src: 'spec/01-encoding.md', out: '01-encoding.html' },
  { src: 'spec/02-identity.md', out: '02-identity.html' },
  { src: 'spec/03-keys.md', out: '03-keys.html' },
  { src: 'spec/04-records.md', out: '04-records.html' },
  { src: 'spec/05-relays.md', out: '05-relays.html' },
  { src: 'spec/06-encryption.md', out: '06-encryption.html' },
  { src: 'spec/07-names.md', out: '07-names.html' },
  { src: 'spec/08-signers.md', out: '08-signers.html' },
  { src: 'spec/09-conventions.md', out: '09-conventions.html' },
  { src: 'spec/10-channels.md', out: '10-channels.html' },
  { src: 'spec/11-spaces.md', out: '11-spaces.html' },
  { group: 'Background' },
  // Made from 04 §10's table and the definitions in the vectors; its links are
  // written as if it were in spec/.
  { src: 'spec/kinds.md', out: 'kinds.html', nav: 'Kinds', generated: 'kinds' },
  { src: 'docs/rationale.md', out: 'rationale.html' },
  { src: 'docs/todo.md', out: 'todo.html' },
  { src: 'ref/vectors/README.md', out: 'vectors.html', nav: 'Test vectors' },
  { src: 'docs/symbolism.md', out: 'symbolism.html' },
];

export const pages = PAGES.filter((p): p is Page => 'src' in p);

/** The files a page is made from, as its footer names them. */
export const sources = (page: Page) =>
  page.generated === 'kinds' ? ['spec/04-records.md', 'ref/vectors/kinds.json'] : [page.src];

/** A page's route parameter: its file without .html, or undefined for the index. */
export const slugOf = (page: Page) => (page.out === 'index.html' ? undefined : page.out.replace(/\.html$/, ''));

/** Repository paths that aren't pages but have one that stands in for them. */
const ALIASES: Record<string, string> = { 'ref/vectors': 'vectors.html', 'ref/vectors/': 'vectors.html' };

const bySrc = new Map(pages.map((p) => [p.src, p]));

/** Where a link in `fromSrc` should point on the site, or null if it has nowhere to go. */
export function resolveLink(href: string, fromSrc: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#')) return href;
  const [path, hash] = href.split('#');
  const target = posix.normalize(posix.join(posix.dirname(fromSrc), path));
  const out = bySrc.get(target)?.out ?? ALIASES[target];
  if (!out) return null;
  return out + (hash ? `#${hash}` : '');
}

/** Splits "04 Records" into its chapter number and name. */
export const chapter = (label: string): [string | null, string] => {
  const m = /^(\d{2}) (.+)$/.exec(label);
  return m ? [m[1], m[2]] : [null, label];
};

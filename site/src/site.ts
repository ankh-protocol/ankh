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
  /** Where it is on the site: / or /<name>/, built as <name>/index.html. */
  path: string;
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
  { src: 'README.md', path: '/', nav: 'Overview' },
  { src: 'docs/from-nostr.md', path: '/from-nostr/', nav: 'Coming from Nostr' },
  { group: 'Specification' },
  { src: 'spec/01-encoding.md', path: '/01-encoding/' },
  { src: 'spec/02-identity.md', path: '/02-identity/' },
  { src: 'spec/03-keys.md', path: '/03-keys/' },
  { src: 'spec/04-records.md', path: '/04-records/' },
  { src: 'spec/05-relays.md', path: '/05-relays/' },
  { src: 'spec/06-encryption.md', path: '/06-encryption/' },
  { src: 'spec/07-signers.md', path: '/07-signers/' },
  { src: 'spec/08-conventions.md', path: '/08-conventions/' },
  { src: 'spec/09-channels.md', path: '/09-channels/' },
  { src: 'spec/10-spaces.md', path: '/10-spaces/' },
  { src: 'spec/11-sites.md', path: '/11-sites/' },
  { src: 'spec/12-http-auth.md', path: '/12-http-auth/' },
  { src: 'spec/13-social.md', path: '/13-social/' },
  { src: 'spec/14-homes.md', path: '/14-homes/' },
  { group: 'Reference' },
  // Made from 04 §7's table and the definitions in the vectors; its links are
  // written as if it were in spec/.
  { src: 'spec/kinds.md', path: '/official-kinds/', nav: 'Kinds', generated: 'kinds' },
  { src: 'docs/rationale.md', path: '/rationale/' },
  { src: 'docs/todo.md', path: '/todo/' },
  { src: 'ref/vectors/README.md', path: '/vectors/', nav: 'Test vectors' },
];

export const pages = PAGES.filter((p): p is Page => 'src' in p);

/** The files a page is made from, as its footer names them. */
export const sources = (page: Page) =>
  page.generated === 'kinds' ? ['spec/04-records.md', 'ref/vectors/kinds.json', 'ref/vectors/records.json'] : [page.src];

/** A page's route parameter: its path without slashes, or undefined for the index. */
export const slugOf = (page: Page) => page.path.replace(/^\/|\/$/g, '') || undefined;

/** Repository paths that aren't pages but have one that stands in for them. */
const ALIASES: Record<string, string> = { 'ref/vectors': '/vectors/', 'ref/vectors/': '/vectors/' };

const bySrc = new Map(pages.map((p) => [p.src, p]));

/** Where a link in `fromSrc` should point on the site, or null if it has nowhere to go. */
export function resolveLink(href: string, fromSrc: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#')) return href;
  const [path, hash] = href.split('#');
  const target = posix.normalize(posix.join(posix.dirname(fromSrc), path));
  const to = bySrc.get(target)?.path ?? ALIASES[target];
  if (!to) return null;
  return to + (hash ? `#${hash}` : '');
}

/** Splits "04 Records" into its chapter number and name. */
export const chapter = (label: string): [string | null, string] => {
  const m = /^(\d{2}) (.+)$/.exec(label);
  return m ? [m[1], m[2]] : [null, label];
};

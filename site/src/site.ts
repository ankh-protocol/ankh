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
  /** What the site adds at the end of what's in `src` (see kinds.ts). */
  adds?: 'examples';
}

/** A heading in the sidebar, of a part of the site. */
export interface Part {
  part: string;
}

/** Some pages of a part, which the sidebar shows by name alone until it's opened. */
export interface Group {
  group: string;
  pages: Page[];
}

/** Pages in reading order, as the sidebar arranges them. */
export const PAGES: (Part | Page | Group)[] = [
  { part: 'Introduction' },
  { src: 'README.md', path: '/', nav: 'Overview' },
  { src: 'docs/walkthrough.md', path: '/walkthrough/' },
  { src: 'docs/from-nostr.md', path: '/from-nostr/' },
  { part: 'Protocol' },
  { src: 'spec/01-records.md', path: '/01-records/' },
  { src: 'spec/02-definitions.md', path: '/02-definitions/' },
  { src: 'spec/03-keys.md', path: '/03-keys/' },
  { src: 'spec/04-versions.md', path: '/04-versions/' },
  { src: 'spec/05-relays.md', path: '/05-relays/' },
  { src: 'spec/06-queries.md', path: '/06-queries/' },
  { src: 'spec/07-authentication.md', path: '/07-authentication/' },
  { src: 'spec/08-policy.md', path: '/08-policy/' },
  { src: 'spec/09-homes.md', path: '/09-homes/' },
  { src: 'spec/10-spaces.md', path: '/10-spaces/' },
  { src: 'spec/11-encryption.md', path: '/11-encryption/' },
  { src: 'spec/12-signers.md', path: '/12-signers/' },
  { src: 'spec/13-encoding.md', path: '/13-encoding/' },
  { src: 'spec/14-push.md', path: '/14-push/' },
  { part: 'Kinds' },
  { src: 'kinds/README.md', path: '/kinds/', adds: 'examples' },
  { src: 'kinds/design.md', path: '/kinds/design/' },
  { src: 'kinds/fields.md', path: '/kinds/fields/' },
  { src: 'kinds/media.md', path: '/kinds/media/' },
  {
    group: 'Social',
    pages: [
      { src: 'kinds/profile.md', path: '/kinds/profile/' },
      { src: 'kinds/follow.md', path: '/kinds/follow/' },
      { src: 'kinds/post.md', path: '/kinds/post/' },
      { src: 'kinds/comment.md', path: '/kinds/comment/' },
      { src: 'kinds/reaction.md', path: '/kinds/reaction/' },
      { src: 'kinds/repost.md', path: '/kinds/repost/' },
      { src: 'kinds/payment-methods.md', path: '/kinds/payment-methods/' },
      { src: 'kinds/feeds.md', path: '/kinds/feeds/' },
    ],
  },
  {
    group: 'Private',
    pages: [
      { src: 'kinds/wrap.md', path: '/kinds/wrap/' },
      { src: 'kinds/room.md', path: '/kinds/room/' },
      { src: 'kinds/room-record.md', path: '/kinds/room-record/' },
      { src: 'kinds/message.md', path: '/kinds/message/' },
      { src: 'kinds/message-reaction.md', path: '/kinds/message-reaction/' },
      { src: 'kinds/room-leave.md', path: '/kinds/room-leave/' },
    ],
  },
  {
    group: 'Other',
    pages: [
      { src: 'kinds/site.md', path: '/kinds/site/' },
      { src: 'kinds/channel-message.md', path: '/kinds/channel-message/' },
      { src: 'kinds/channel-request.md', path: '/kinds/channel-request/' },
      { src: 'kinds/kind-info.md', path: '/kinds/kind-info/' },
    ],
  },
  { part: 'Reference' },
  { src: 'docs/index.md', path: '/names/' },
  { src: 'docs/rationale.md', path: '/rationale/' },
  { src: 'ref/vectors/README.md', path: '/vectors/' },
  { src: 'ref/schemas/README.md', path: '/schemas/' },
  { src: 'docs/todo.md', path: '/todo/' },
];

export const pages = PAGES.flatMap((p) => ('pages' in p ? p.pages : 'src' in p ? [p] : []));

/** The files a page is made from, as its footer names them. */
export const sources = (page: Page) =>
  page.adds === 'examples' ? [page.src, 'ref/vectors/kinds.json', 'ref/vectors/records.json'] : [page.src];

/** Where what a page's examples say when pointed at is (pages/tips). */
export const tipsOf = (page: Page) => `/tips/${slugOf(page) ?? 'index'}.json`;

/** A page's route parameter: its path without slashes, or undefined for the index. */
export const slugOf = (page: Page) => page.path.replace(/^\/|\/$/g, '') || undefined;

/** Repository paths that aren't pages but have one that stands in for them. */
const ALIASES: Record<string, string> = {
  'ref/vectors': '/vectors/',
  'ref/vectors/': '/vectors/',
  'ref/schemas': '/schemas/',
  'ref/schemas/': '/schemas/',
  'ref/schemas/ankh.schema.json': '/ankh.schema.json',
  'ref/schemas/openapi.json': '/openapi.json',
};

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

/** Splits "01 Records" into its chapter number and name. */
export const chapter = (label: string): [string | null, string] => {
  const m = /^(\d{2}) (.+)$/.exec(label);
  return m ? [m[1], m[2]] : [null, label];
};

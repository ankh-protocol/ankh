// What the site is made of: its name, its sections and their pages, and how a
// link in the repository's Markdown becomes a link on the site. Used by the
// Markdown plugins (from astro.config.mjs), the loader and the pages alike, so
// it imports nothing from Astro.

import { posix } from 'node:path';
import type { SignName } from './glyphs';

export const NAME = 'Ankh';
export const TITLE = 'Ankh Protocol';
export const STATUS = 'Draft 0';
export const DESCRIPTION =
  'Ankh is an open protocol for social apps: accounts you own, and signatures made to withstand quantum computers.';

export interface Page {
  /** The source, relative to the repository root. */
  src: string;
  /** Where it is on the site: /<section>/<name>/, built as an index.html there. */
  path: string;
  /** The hieroglyph it's under (glyphs.ts), which no other page has. */
  sign: SignName;
  /** What the site adds to what's in `src`: examples at its end (kinds.ts), or the Rosetta Stone (stone.ts). */
  adds?: 'examples' | 'stone';
}

/** The homepage's realms (scripts/realms.ts). A page has one of them behind its title: styles/style.css has the pictures. */
export type Realm = 'desert' | 'sea' | 'bloom' | 'north' | 'storm' | 'cosmos';

/** A heading in the sidebar, of a part of a section. */
export interface Part {
  part: string;
  /** The realm that its pages are in, if not the section's. */
  realm?: Realm;
}

/** A section of the site, as the top bar and the homepage list them. */
export interface Section {
  name: string;
  title: string;
  href: string;
  /** Its first page's. */
  sign: SignName;
  realm: Realm;
  /** What it's for, in a line. */
  about: string;
  /** Its pages from the repository's Markdown, in reading order. The tools have none: tools.ts lists them. */
  contents: (Part | Page)[];
}

const spec = (name: string, sign: SignName): Page => ({ src: `spec/${name}.md`, path: `/spec/${name}/`, sign });
const kind = (name: string, sign: SignName): Page => ({ src: `kinds/${name}.md`, path: `/kinds/${name}/`, sign });

export const SECTIONS: Section[] = [
  {
    name: 'Spec',
    title: 'Specification',
    href: '/spec/',
    sign: 'S34',
    realm: 'desert',
    about: 'The protocol itself: what every client, relay and signer has in common.',
    contents: [
      { src: 'spec/README.md', path: '/spec/', sign: 'S34' },
      spec('01-keys', 'G5'),
      spec('02-records', 'Y1'),
      spec('03-definitions', 'H6'),
      spec('04-versions', 'L1'),
      spec('05-encoding', 'V1'),
      spec('06-encryption', 'Q5'),
      spec('07-relays', 'P2'),
      spec('08-queries', 'D4'),
      spec('09-authentication', 'O32'),
      spec('10-policy', 'S38'),
      spec('11-files', 'O51'),
      spec('12-push', 'Y8'),
      spec('13-homes', 'O1'),
      spec('14-signers', 'D46'),
      { part: 'Reference', realm: 'north' },
      { src: 'docs/index.md', path: '/spec/names/', sign: 'G26' },
      { src: 'docs/rationale.md', path: '/spec/rationale/', sign: 'F34' },
      { src: 'ref/vectors/README.md', path: '/spec/vectors/', sign: 'D36' },
      { src: 'ref/schemas/README.md', path: '/spec/schemas/', sign: 'O28' },
    ],
  },
  {
    name: 'Kinds',
    title: 'Kinds',
    href: '/kinds/',
    sign: 'Y3',
    realm: 'bloom',
    about: 'What people make with it: posts, reactions, private rooms, websites. Anyone can add more.',
    contents: [
      { src: 'kinds/README.md', path: '/kinds/', sign: 'Y3', adds: 'examples' },
      { part: 'In many kinds' },
      kind('fields', 'M20'),
      kind('media', 'Y7'),
      { part: 'Core' },
      kind('signing-key', 'S20'),
      kind('encryption-key', 'O34'),
      kind('deletion', 'Z9'),
      kind('erasure', 'V29'),
      kind('auth', 'O31'),
      kind('homes', 'O49'),
      { part: 'People' },
      kind('profile', 'D2'),
      kind('follow', 'D54'),
      { part: 'Posts' },
      kind('post', 'G36'),
      kind('comment', 'D21'),
      kind('reaction', 'F35'),
      kind('repost', 'W24'),
      { part: 'Moderation' },
      kind('mute', 'D35'),
      kind('report', 'A26'),
      { part: 'Money' },
      kind('payment-methods', 'W22'),
      kind('lightning-tip', 'D37'),
      kind('bitcoin-tip', 'S12'),
      kind('monero-tip', 'A5'),
      { part: 'Private messages', realm: 'storm' },
      kind('room', 'O6'),
      kind('message', 'G39'),
      kind('room-record', 'W1'),
      kind('wrap', 'A53'),
      { part: 'Between programs', realm: 'storm' },
      kind('connection-message', 'N36'),
      kind('connection-request', 'U17'),
    ],
  },
  {
    name: 'Guides',
    title: 'Guides',
    href: '/guides/walkthrough/',
    sign: 'P3',
    realm: 'sea',
    about: 'One post followed from definition to deletion, Ankh in the words of Nostr, and how to build with it: an app in TypeScript, feeds, private messages, signing in, kinds of your own.',
    contents: [
      { part: 'Start here' },
      { src: 'docs/walkthrough.md', path: '/guides/walkthrough/', sign: 'P3' },
      { src: 'docs/from-nostr.md', path: '/guides/from-nostr/', sign: 'O26', adds: 'stone' },
      { part: 'Build' },
      { src: 'docs/typescript.md', path: '/guides/typescript/', sign: 'A35' },
      { src: 'docs/feeds.md', path: '/guides/feeds/', sign: 'N35A' },
      { src: 'docs/messages.md', path: '/guides/messages/', sign: 'N31' },
      { src: 'docs/sign-in.md', path: '/guides/sign-in/', sign: 'M18' },
      { src: 'docs/syncing.md', path: '/guides/syncing/', sign: 'E34' },
      { src: 'docs/design.md', path: '/guides/design/', sign: 'C19' },
    ],
  },
  {
    name: 'Tools',
    title: 'Tools',
    href: '/tools/',
    sign: 'U23',
    realm: 'cosmos',
    about: 'Make keys, sign a post, break it, and check anything, all in your browser.',
    contents: [],
  },
];

const pagesOf = (s: Section) => s.contents.flatMap((p) => ('src' in p ? [p] : []));

export const pages = SECTIONS.flatMap(pagesOf);

/** The section a path is in, if any. */
export const sectionOf = (path: string) => SECTIONS.find((s) => path.startsWith(`/${s.href.split('/')[1]}/`));

/** The part of its section that a page is in, if any. */
export function partOf(page: Page): Part | undefined {
  const { contents } = sectionOf(page.path)!;
  return contents.slice(0, contents.findIndex((p) => 'path' in p && p.path === page.path)).findLast((p) => 'part' in p);
}

/** The realm that a page is in: its part's, or its section's. */
export const realmOf = (page: Page): Realm => partOf(page)?.realm ?? sectionOf(page.path)!.realm;

/** The size of the picture that goes with a link to a page (cards.ts): what apps show whole. */
export const CARD = { width: 1200, height: 630 };

/** Where that picture is, for the page at a path (pages/cards). */
export const cardOf = (path: string) => `/cards/${path.replace(/^\/|\/$/g, '') || 'home'}.jpg`;

/** What a page says it's about, from its HTML: the sentences of its first paragraph that fit in a preview, without the links in parentheses. */
export function summaryOf(html: string): string {
  const first = /<p>(.*?)<\/p>/s.exec(html)?.[1];
  if (!first) return DESCRIPTION;
  const text = first
    .replace(/\s*\((?:<a [^>]*>[^<]*<\/a>|§[^)]*)\)/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/:$/, '.');
  let summary = '';
  for (const sentence of text.split(/(?<=[.?!]) (?=[A-Z])/)) {
    if (summary && summary.length + sentence.length > 200) break;
    summary += (summary && ' ') + sentence;
  }
  return summary;
}

/** Where what a page's examples say when pointed at is (pages/tips). */
export const tipsOf = (page: Page) => `/tips/${slugOf(page)}.json`;

/** A page's route parameter: its path without slashes. */
export const slugOf = (page: Page) => page.path.replace(/^\/|\/$/g, '');

/** Repository paths that aren't pages but have one that stands in for them. */
const ALIASES: Record<string, string> = {
  'ref/vectors': '/spec/vectors/',
  'ref/vectors/': '/spec/vectors/',
  'ref/schemas': '/spec/schemas/',
  'ref/schemas/': '/spec/schemas/',
  'ref/schemas/ankh.schema.json': '/ankh.schema.json',
  'ref/schemas/openapi.json': '/openapi.json',
};

const bySrc = new Map(pages.map((p) => [p.src, p]));

/** Where a link in `fromSrc` should point on the site, or null if it has nowhere to go. */
export function resolveLink(href: string, fromSrc: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#')) return href;
  const [path, hash] = href.split('#');
  const target = posix.normalize(posix.join(posix.dirname(fromSrc), path));
  const to = bySrc.get(target)?.path ?? ALIASES[target] ?? /^ref(\/vectors\/\w+\.json)$/.exec(target)?.[1];
  if (!to) return null;
  return to + (hash ? `#${hash}` : '');
}

/** Splits "01 Records" into its chapter number and name. */
export const chapter = (label: string): [string | null, string] => {
  const m = /^(\d{2}) (.+)$/.exec(label);
  return m ? [m[1], m[2]] : [null, label];
};

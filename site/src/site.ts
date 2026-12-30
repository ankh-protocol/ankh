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
      { part: 'What a record is' },
      spec('01-keys', 'G5'),
      spec('02-records', 'Y1'),
      spec('03-definitions', 'H6'),
      spec('04-versions', 'L1'),
      spec('05-encoding', 'V1'),
      spec('06-encryption', 'Q5'),
      { part: 'Relays' },
      spec('07-relays', 'P2'),
      spec('08-queries', 'D4'),
      spec('09-authentication', 'O32'),
      spec('10-policy', 'S38'),
      spec('11-homes', 'O1'),
      { part: 'Built on top' },
      spec('12-signers', 'D46'),
      spec('13-push', 'Y8'),
      spec('14-files', 'O51'),
      { part: 'Reference', realm: 'north' },
      { src: 'docs/index.md', path: '/spec/names/', sign: 'G26' },
      { src: 'docs/rationale.md', path: '/spec/rationale/', sign: 'F34' },
      { src: 'ref/vectors/README.md', path: '/spec/vectors/', sign: 'D36' },
      { src: 'ref/schemas/README.md', path: '/spec/schemas/', sign: 'O28' },
      { src: 'docs/todo.md', path: '/spec/todo/', sign: 'U13' },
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
      kind('design', 'C19'),
      kind('fields', 'M20'),
      kind('media', 'Y7'),
      kind('feeds', 'N35A'),
      { part: 'Part of the protocol' },
      kind('signing-key', 'S20'),
      kind('encryption-key', 'O34'),
      kind('deletion', 'Z9'),
      kind('erasure', 'V29'),
      kind('auth', 'O31'),
      kind('homes', 'O49'),
      { part: 'People' },
      kind('profile', 'D2'),
      kind('user-status', 'N5'),
      kind('follow', 'D54'),
      kind('private-follow', 'M18'),
      kind('topic-follow', 'M8'),
      kind('linked-account', 'F36'),
      kind('account-check', 'D10'),
      kind('known-accounts', 'E14'),
      { part: 'Posts' },
      kind('post', 'G36'),
      kind('article', 'M16'),
      kind('highlight', 'N8'),
      kind('comment', 'D21'),
      kind('reaction', 'F35'),
      kind('repost', 'W24'),
      kind('poll', 'M12'),
      kind('poll-vote', 'U21'),
      kind('draft', 'H8'),
      kind('emoji-pack', 'V33'),
      kind('quick-reactions', 'A28'),
      { part: 'Lists and badges' },
      kind('list', 'V12'),
      kind('list-item', 'D50'),
      kind('private-bookmark', 'S24'),
      kind('badge', 'S5'),
      kind('badge-award', 'D45'),
      { part: 'Moderation' },
      kind('mute', 'D35'),
      kind('muted-words', 'A2'),
      kind('report', 'A26'),
      kind('label', 'R8'),
      kind('standing', 'P6'),
      { part: 'Events and live' },
      kind('calendar-event', 'W3'),
      kind('rsvp', 'Q1'),
      kind('live-stream', 'Q7'),
      kind('live-chat-message', 'I8'),
      { part: 'Music, podcasts and books' },
      kind('music-track', 'F21'),
      kind('podcast', 'F20'),
      kind('podcast-episode', 'N14'),
      kind('publication', 'M13'),
      kind('torrent', 'N33'),
      kind('review', 'E17'),
      { part: 'Money and trade' },
      kind('payment-methods', 'S12'),
      kind('tip', 'D37'),
      kind('tip-receipt', 'U9'),
      kind('fundraiser', 'R4'),
      kind('classified-ad', 'E1'),
      { part: 'Private messages', realm: 'storm' },
      kind('room', 'O6'),
      kind('message', 'G39'),
      kind('message-reaction', 'A32'),
      kind('room-record', 'W1'),
      kind('wrap', 'A53'),
      { part: 'Apps and websites' },
      kind('app', 'Y5'),
      kind('app-release', 'N28'),
      kind('site', 'O24'),
      kind('container-image', 'W22'),
      { part: 'Code' },
      kind('repository', 'M1'),
      kind('repository-state', 'M4'),
      kind('issue', 'L3'),
      kind('pull-request', 'U15'),
      kind('issue-status', 'N11'),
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
    about: 'One post followed from definition to deletion, Ankh in the words of Nostr, how to add messages to an app, moderate it and make it fast, and accounts kept as a picture.',
    contents: [
      { src: 'docs/walkthrough.md', path: '/guides/walkthrough/', sign: 'P3' },
      { src: 'docs/from-nostr.md', path: '/guides/from-nostr/', sign: 'O26', adds: 'stone' },
      { src: 'docs/messages.md', path: '/guides/messages/', sign: 'N31' },
      { src: 'docs/moderation.md', path: '/guides/moderation/', sign: 'V17' },
      { src: 'docs/several-relays.md', path: '/guides/several-relays/', sign: 'E34' },
      { src: 'docs/secret-ankh.md', path: '/guides/secret-ankh/', sign: 'V39' },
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
  ...Object.fromEntries(['template.svg', 'example.svg', 'cells.svg', 'signs.svg', 'signs.json', 'cells.json'].map((f) => [`ref/picture/${f}`, `/secret-ankh/${f}`])),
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

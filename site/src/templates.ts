// What the sign tool starts a record of each kind with: a body to change. The
// build fails if one isn't valid, or if a kind that people can sign has none.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatAddress } from '../../ref/src/address.ts';
import { kemKeyPair } from '../../ref/src/algs.ts';
import { ALL_DEFINITIONS, APP_KIND, ARTICLE_KIND, BADGE_KIND, CALENDAR_EVENT_KIND, ISSUE_KIND, kindOf, LIST_KIND, LIVE_STREAM_KIND, MESSAGE_KIND, PODCAST_KIND, POST_KIND, publishOf, REPOSITORY_KIND } from '../../ref/src/kinds.ts';
import { draft, encryptedFields, randomSlot, type SlotIs, slotIs } from './draft';
import { REPO } from './paths';

/** Stands in a template for whoever signs it. */
export const YOU = '<you>';

const { keyRecords }: { keyRecords: { author: string }[] } = JSON.parse(readFileSync(join(REPO, 'ref/vectors/keys.json'), 'utf8'));
/** Two of the test vectors' identities. */
const [HEIDI, IVY] = [...new Set(keyRecords.map((k) => k.author))] as [string, string];
const POST = formatAddress(IVY, POST_KIND, 'dl4h5ttapvxwb');
/** As a room's secret or its locator is: 32 bytes. */
const SECRET = 'oX9sPvstYP4GgJVwaj4oecRgmtRco2d9B3fTSHQcIvw';
const LOCATOR = '53SizFze3LfV2QN8FBtb2LDSYvEUF2OiDqkUKSnDgaM';
/** The CID of a file that isn't anywhere. */
const FILE = 'bafkreiaphusb7eqgk7cxq6b62cqetdlfb3372pwk2ta6rwblwikxz3shxy';
/** A cover, a sound and a custom emoji that aren't anywhere either. */
const COVER = { url: 'https://files.example.com/cover.webp', type: 'image/webp', cid: FILE, size: 120_344, width: 1000, height: 1000, thumbhash: '3OcRJYB4d3h_iIeHeEh3eIhw-j3A', alt: 'Mountains at sunset' };
const SOUND = { url: 'https://files.example.com/snow.ogg', type: 'audio/ogg', cid: FILE, size: 4_210_688, durationMs: 252_000 };
const EMOJI = { name: 'blobcat', url: 'https://emoji.example/blobcat.webp', type: 'image/webp', cid: FILE, size: 8412, width: 128, height: 128 };
const ISBN = 'urn:isbn:9783161484100';
/** A repository of someone else's, and a commit. */
const REPOSITORY = formatAddress(IVY, REPOSITORY_KIND, 'lantern');
const COMMIT = 'b2b4e840bee180905ea2b64f2be46f91e47ba6e9';

interface Start {
  body: Record<string, unknown>;
  slot?: string;
}

const GROUPS: Record<string, Record<string, Start>> = {
  Social: {
    post: { body: { content: 'Life, prosperity, health.' } },
    article: { slot: 'why-ankh', body: { title: 'Why Ankh uses Falcon', summary: 'Signatures that last, and what they cost.', content: 'A signature has to outlive the machine that made it.\n\n## The sizes\n\nThey’re **larger** than before.', topics: ['cryptography'] } },
    profile: { body: { name: 'Heidi', content: 'Reads on trains.', links: [{ url: 'https://heidi.example', title: 'Notes' }] } },
    follow: { body: { subject: IVY, protocol: 'ankh' } },
    comment: { body: { content: 'Good read.', parent: 'https://example.com/why-ankh', ancestors: ['https://example.com/why-ankh'], depth: 1 } },
    reaction: { body: { subject: POST, reactions: ['❤️'], mentions: [IVY] } },
    repost: { body: { subject: POST, mentions: [IVY] } },
    poll: { body: { content: 'Tea or coffee?', options: ['Tea', 'Coffee', 'Neither'] } },
    'poll-vote': { body: { subject: `ankh:${IVY}/${FILE}`, choices: [0] } },
    'calendar-event': { body: { title: 'Signatures and soup', content: 'There is soup.', start: '2027-01-16T17:00:00.000Z', end: '2027-01-16T20:00:00.000Z', timezone: 'Europe/Zurich', location: 'Town library, Chur', topics: ['quantum'] } },
    rsvp: { body: { subject: formatAddress(IVY, CALENDAR_EVENT_KIND, 'k7wq2mzhx4tna'), status: 'accepted', start: '2027-01-16T17:00:00.000Z', mentions: [IVY] } },
    'user-status': { slot: 'general', body: { content: 'At the lake until Friday' } },
    highlight: { body: { quote: formatAddress(IVY, ARTICLE_KIND, 'why-ankh'), passage: 'A signature has to outlive the machine that made it.', content: 'The whole argument, in one line.', mentions: [IVY] } },
    'live-stream': { body: { title: 'Sunset from the ridge', summary: 'A camera, a thermos, and whoever walks by.', start: '2027-01-20T15:30:00.000Z', streams: [{ url: 'https://live.example/heidi/index.m3u8', type: 'application/vnd.apple.mpegurl' }], topics: ['mountains'] } },
    'live-chat-message': { body: { stream: formatAddress(IVY, LIVE_STREAM_KIND, 'm4xqz7wtk2rna'), content: 'Is that a fox?' } },
    'music-track': { body: { title: 'Snow on the line', credits: [{ name: 'Ivy Moss', role: 'artist', uri: IVY }], audio: SOUND, image: COVER, topics: ['folk'] } },
    podcast: { slot: 'above-the-trees', body: { title: 'Above the trees', summary: 'People who live where nothing grows, and why.', image: COVER, credits: [{ name: 'Heidi', role: 'host', uri: YOU }], languages: ['en'] } },
    'podcast-episode': { body: { podcast: `ankh:${YOU}/${PODCAST_KIND}/above-the-trees`, title: 'The last hut before the pass', season: 1, number: 7, audio: SOUND } },
    publication: { slot: 'huts-of-the-high-alps', body: { title: 'Huts of the high Alps', credits: [{ name: 'Heidi', role: 'author', uri: YOU }], files: [{ name: 'huts.epub', url: 'https://files.example.com/huts.epub', type: 'application/epub+zip', cid: FILE, size: 6_291_456 }], identifiers: [ISBN], languages: ['en'] } },
    torrent: { body: { title: 'Maps of the Alps, 1870 to 1920', infoHashes: ['f7a1c3e95b2d4860a9ce17f3052b8d64e1f09a7c'], size: 5_368_709_120, trackers: ['udp://tracker.example:6969/announce'], topics: ['maps'] } },
    review: { body: { subject: ISBN, rating: 9, content: 'I packed it, and then I packed for half of the huts in it.', refs: [{ uri: ISBN, title: 'Huts of the high Alps' }] } },
    'classified-ad': { body: { title: 'Touring skis, 170 cm', type: 'sale', content: 'Two winters old.', amount: 18_000, currency: 'CHF', condition: 'used', location: 'Chur', topics: ['skiing'] } },
    fundraiser: { slot: 'a-roof-for-the-hut', body: { title: 'A roof for the hut', summary: 'The storm took it.', goal: 1_200_000, currency: 'CHF', end: '2027-03-01T00:00:00.000Z', topics: ['mountains'] } },
    'emoji-pack': { slot: 'blobcats', body: { name: 'Blobcats', emojis: [EMOJI], topics: ['cats'] } },
    badge: { slot: 'first-light', body: { name: 'First light', summary: 'Was there when Lantern was first lit.', icon: { ...COVER, size: 14_208, width: 256, height: 256, alt: 'A small flame' } } },
    'badge-award': { body: { badge: `ankh:${YOU}/${BADGE_KIND}/first-light`, recipient: IVY, content: 'For the matches.', mentions: [IVY] } },
    list: { slot: 'cryptographers', body: { name: 'Cryptographers', type: 'people', summary: 'Who to read on post-quantum signatures.' } },
    'list-item': { body: { list: `ankh:${YOU}/${LIST_KIND}/cryptographers`, subject: IVY, position: 1_000_000 } },
    mute: { body: { subject: IVY } },
    'muted-words': { body: { muted: { words: ['spider', 'season finale'], topics: ['football'] } } },
    report: { body: { to: [HEIDI], subject: POST, reason: 'spam', content: 'The same thing, forty times.' } },
    label: { body: { subject: POST, words: ['explainer'], content: 'A good place to start.' } },
    standing: { slot: IVY, body: { standing: 'member' } },
    'linked-account': { body: { subject: 'https://github.com/heidi' } },
    'account-check': { body: { identity: IVY, subject: 'https://github.com/ivy', linked: true } },
    'known-accounts': { body: { known: { identity: IVY, accounts: [{ subject: 'https://github.com/ivy', seen: '2026-12-14T18:09:58.412Z' }] } } },
    'payment-methods': { body: { methods: ['lightning:heidi@getalby.com'] } },
    tip: { body: { subject: formatAddress(IVY, ARTICLE_KIND, 'why-ankh'), recipient: IVY, amount: 21_000_000, currency: 'msat', method: 'lightning', content: 'I finally get lattices.', mentions: [IVY] } },
    'tip-receipt': { body: { subject: `ankh:${IVY}/${FILE}`, mentions: [IVY] } },
  },
  Private: {
    'private-follow': { body: { subject: IVY, protocol: 'ankh' } },
    'topic-follow': { body: { topic: 'quantum' } },
    'quick-reactions': { body: { quick: { reactions: ['❤️', '🔥', '😂'] } } },
    'private-bookmark': { body: { bookmark: { subject: 'https://example.com/why-ankh', folder: 'To read', title: 'Why Ankh' } } },
    draft: { body: { draft: { kind: POST_KIND, body: { content: 'Life, prosperity,' } } } },
    room: { body: { secret: SECRET, members: [YOU], relays: ['https://relay.example.com'] } },
    message: { body: { locator: LOCATOR, content: 'Lunch on Friday?' } },
    'message-reaction': { body: { locator: LOCATOR, subject: formatAddress(IVY, MESSAGE_KIND, 'p6yqcueapkm3x'), reactions: ['❤️'] } },
  },
  Development: {
    site: { slot: 'my-notes', body: { manifest: { cid: FILE, size: 693 }, mirrors: ['https://files.example.com/files/{cid}'], title: 'Notes', summary: 'What I learn' } },
    app: { slot: 'lantern', body: { name: 'Lantern', summary: 'Read and write posts, by a warm light.', url: 'https://lantern.example', license: 'AGPL-3.0-or-later', builds: [{ type: 'text/html' }], opens: [{ kinds: [POST_KIND], url: 'https://lantern.example/open?uri=' }] } },
    'app-release': { body: { app: `ankh:${YOU}/${APP_KIND}/lantern`, version: '1.4.0', channel: 'stable', content: 'Starts twice as fast.', files: [{ name: 'lantern-1.4.0.zip', url: 'https://lantern.example/lantern-1.4.0.zip', type: 'application/zip', cid: FILE, size: 18_350_080 }] } },
    'container-image': { body: { name: 'lantern', tag: '1.4.0', manifest: { cid: FILE, size: 856, type: 'application/vnd.oci.image.index.v1+json' }, mirrors: ['https://files.example.com/files/{cid}'], summary: 'Read and write posts, by a warm light.' } },
    repository: { slot: 'lantern', body: { name: 'Lantern', summary: 'Read and write posts, by a warm light.', topics: ['social'], license: 'AGPL-3.0-or-later', firstCommit: COMMIT } },
    'repository-state': { slot: 'lantern', body: { manifest: { cid: FILE, size: 1874 }, mirrors: ['https://files.example.com/files/{cid}'], commit: COMMIT } },
    issue: { body: { repository: REPOSITORY, title: 'The light goes out', content: 'When the window is small.', topics: ['bug'], mentions: [IVY] } },
    'pull-request': { body: { repository: REPOSITORY, title: 'Draw the lantern in small windows', content: 'Scales it down.', branch: 'main', base: COMMIT, commit: 'e4d1c7a90b3f5826d7c1e0a94b8f63d25c7a1e08', packs: [{ cid: FILE, size: 2418 }], mirrors: ['https://files.example.com/files/{cid}'], mentions: [IVY] } },
    'issue-status': { body: { subject: formatAddress(IVY, ISSUE_KIND, 't4m2kqzvwx7ha'), repository: `ankh:${YOU}/${REPOSITORY_KIND}/lantern`, status: 'closed', commit: COMMIT, mentions: [IVY] } },
  },
  'The protocol’s own': {
    homes: { body: { relays: ['https://relay.example.com', 'https://ankh.example.org'] } },
    deletion: { body: { addresses: [`ankh:${YOU}/${POST_KIND}/p6yqcueapkm3x`] } },
    auth: { body: { url: 'https://relay.example.com' } },
  },
};

export interface Template extends Start {
  name: string;
  id: string;
  group: string;
  slotIs: SlotIs;
  /** Its fields that only the author can read. */
  encrypted: string[];
  /** Where the site says what it is. */
  page: string;
  /** Whether relays take it as it is. */
  published: boolean;
}

/** What nobody signs with a signing key, or only programs do: keys, which the root signs; what's by nobody; and what goes over connections. */
const NONE = new Set(['key', 'encryption-key', 'erasure', 'wrap', 'room-record', 'connection-message', 'connection-request']);

/** Kinds with no page of their own are in the specification. */
const PAGES: Record<string, string> = {
  homes: '/spec/11-homes/',
  deletion: '/spec/04-versions/#5-deletion',
  auth: '/spec/09-authentication/#1-the-auth-record',
};

export const TEMPLATES: Template[] = Object.entries(GROUPS).flatMap(([group, kinds]) =>
  Object.entries(kinds).map(([name, start]) => {
    const d = ALL_DEFINITIONS[name];
    if (!d) throw new Error(`src/templates.ts: no kind ${name}`);
    return { ...start, name, id: kindOf(d), group, slotIs: slotIs(d), encrypted: encryptedFields(d), page: PAGES[name] ?? `/kinds/${name}/`, published: publishOf(d) !== 'refuse' };
  }),
);

/** A template's text or values, signed by `author`. */
const by = <T>(x: T, author: string): T => (x === undefined ? x : (JSON.parse(JSON.stringify(x).replaceAll(YOU, author)) as T));

const encryptionKey = kemKeyPair().key;
for (const t of TEMPLATES) {
  try {
    draft({ author: HEIDI, kind: t.name, slot: t.slotIs === 'random' ? randomSlot() : by(t.slot, HEIDI), body: by(t.body, HEIDI), now: Date.now(), encryptionKey });
  } catch (e) {
    throw new Error(`src/templates.ts: ${t.name}: ${(e as Error).message}`);
  }
}
for (const name of Object.keys(ALL_DEFINITIONS)) {
  if (NONE.has(name) === TEMPLATES.some((t) => t.name === name)) throw new Error(`src/templates.ts: ${name} needs a template, or to be among those with none`);
}

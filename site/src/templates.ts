// What the sign tool starts a record of each kind with: a body to change. The
// build fails if one isn't valid, or if a kind that people can sign has none.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatAddress } from '../../ref/src/address.ts';
import { kemKeyPair } from '../../ref/src/algs.ts';
import { ALL_DEFINITIONS, APP_KIND, ARTICLE_KIND, ISSUE_KIND, kindOf, LIST_KIND, MESSAGE_KIND, POST_KIND, publishOf, REPOSITORY_KIND, SPACE_KIND } from '../../ref/src/kinds.ts';
import { draft, encryptedFields, randomSlot, type SlotIs, slotIs } from './draft';
import { REPO } from './paths';

/** Stands in a template for whoever signs it. */
export const YOU = '<you>';
/** Stands for an invitation's code, which has to be new each time: one from a page would let in all its readers. */
export const CODE = '<code>';

const { keyRecords }: { keyRecords: { author: string }[] } = JSON.parse(readFileSync(join(REPO, 'ref/vectors/keys.json'), 'utf8'));
/** Two of the test vectors' identities. */
const [HEIDI, IVY] = [...new Set(keyRecords.map((k) => k.author))] as [string, string];
const POST = formatAddress(IVY, POST_KIND, 'dl4h5ttapvxwb');
/** As a room's secret or its locator is: 32 bytes. */
const SECRET = 'oX9sPvstYP4GgJVwaj4oecRgmtRco2d9B3fTSHQcIvw';
const LOCATOR = '53SizFze3LfV2QN8FBtb2LDSYvEUF2OiDqkUKSnDgaM';
/** The CID of a file that isn't anywhere. */
const FILE = 'bafkreiaphusb7eqgk7cxq6b62cqetdlfb3372pwk2ta6rwblwikxz3shxy';
/** A repository of someone else's, and a commit. */
const REPOSITORY = formatAddress(IVY, REPOSITORY_KIND, 'lantern');
const COMMIT = 'b2b4e840bee180905ea2b64f2be46f91e47ba6e9';
const SPACE = `ankh:${YOU}/${SPACE_KIND}/book-club`;

interface Start {
  body: Record<string, unknown>;
  slot?: string;
  space?: string;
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
    vote: { body: { subject: `ankh:${IVY}/${FILE}`, choices: [0] } },
    list: { slot: 'cryptographers', body: { name: 'Cryptographers', type: 'people', summary: 'Who to read on post-quantum signatures.' } },
    'list-item': { body: { list: `ankh:${YOU}/${LIST_KIND}/cryptographers`, subject: IVY, position: 1_000_000 } },
    mute: { body: { subject: IVY } },
    'muted-words': { body: { muted: { words: ['spider', 'season finale'], topics: ['football'] } } },
    report: { body: { to: [HEIDI], subject: POST, reason: 'spam', content: 'The same thing, forty times.' } },
    label: { body: { subject: POST, words: ['explainer'], content: 'A good place to start.' } },
    standing: { slot: IVY, body: { standing: 'member' } },
    account: { body: { subject: 'https://github.com/heidi' } },
    'account-check': { body: { identity: IVY, subject: 'https://github.com/ivy', linked: true } },
    'known-accounts': { slot: IVY, body: { known: { accounts: [{ subject: 'https://github.com/ivy', seen: '2026-12-14T18:09:58.412Z' }] } } },
    'payment-methods': { body: { methods: ['lightning:heidi@getalby.com'] } },
    tip: { body: { subject: formatAddress(IVY, ARTICLE_KIND, 'why-ankh'), recipient: IVY, amount: 21_000_000, currency: 'msat', method: 'lightning', content: 'I finally get lattices.', mentions: [IVY] } },
    'tip-receipt': { body: { subject: `ankh:${IVY}/${FILE}`, mentions: [IVY] } },
  },
  Private: {
    room: { slot: IVY, body: { secret: SECRET, members: [YOU, IVY], relays: ['https://relay.example.com'] } },
    message: { body: { locator: LOCATOR, content: 'Lunch on Friday?' } },
    'message-reaction': { body: { locator: LOCATOR, subject: formatAddress(IVY, MESSAGE_KIND, 'p6yqcueapkm3x'), reactions: ['❤️'] } },
    'room-leave': { body: { locator: LOCATOR } },
  },
  Spaces: {
    space: { slot: 'book-club', body: { name: 'Book Club', relays: ['https://relay.example.com'] } },
    member: { slot: IVY, space: SPACE, body: { role: 'writer' } },
    invitation: { space: SPACE, body: { to: YOU, code: CODE, role: 'writer', content: 'For the reading group' } },
    'join-request': { body: { to: IVY, subject: formatAddress(IVY, SPACE_KIND, 'book-club'), content: 'Heidi sent me.' } },
  },
  Development: {
    site: { slot: 'my-notes', body: { manifest: { cid: FILE, size: 693 }, mirrors: ['https://files.example.com/files/{cid}'], title: 'Notes', summary: 'What I learn' } },
    app: { slot: 'lantern', body: { name: 'Lantern', summary: 'Read and write posts, by a warm light.', url: 'https://lantern.example', license: 'AGPL-3.0-or-later', builds: [{ type: 'text/html' }], opens: [{ kinds: [POST_KIND], url: 'https://lantern.example/open?uri=' }] } },
    release: { body: { app: `ankh:${YOU}/${APP_KIND}/lantern`, version: '1.4.0', channel: 'stable', content: 'Starts twice as fast.', files: [{ name: 'lantern-1.4.0.zip', url: 'https://lantern.example/lantern-1.4.0.zip', type: 'application/zip', cid: FILE, size: 18_350_080 }] } },
    'container-image': { body: { name: 'lantern', tag: '1.4.0', manifest: { cid: FILE, size: 856, type: 'application/vnd.oci.image.index.v1+json' }, mirrors: ['https://files.example.com/files/{cid}'], summary: 'Read and write posts, by a warm light.' } },
    repository: { slot: 'lantern', body: { name: 'Lantern', summary: 'Read and write posts, by a warm light.', topics: ['social'], license: 'AGPL-3.0-or-later', firstCommit: COMMIT } },
    'repository-state': { slot: 'lantern', body: { manifest: { cid: FILE, size: 1874 }, mirrors: ['https://files.example.com/files/{cid}'], commit: COMMIT } },
    issue: { body: { repository: REPOSITORY, title: 'The light goes out', content: 'When the window is small.', topics: ['bug'], mentions: [IVY] } },
    'pull-request': { body: { repository: REPOSITORY, title: 'Draw the lantern in small windows', content: 'Scales it down.', branch: 'main', base: COMMIT, commit: 'e4d1c7a90b3f5826d7c1e0a94b8f63d25c7a1e08', packs: [{ cid: FILE, size: 2418 }], mirrors: ['https://files.example.com/files/{cid}'], mentions: [IVY] } },
    'issue-status': { body: { subject: formatAddress(IVY, ISSUE_KIND, 't4m2kqzvwx7ha'), repository: `ankh:${YOU}/${REPOSITORY_KIND}/lantern`, status: 'closed', commit: COMMIT, mentions: [IVY] } },
  },
  'The protocol’s own': {
    homes: { body: { relays: ['https://relay.example.com', 'https://ankh.example.org'], files: ['https://files.example.com'] } },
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

/** What nobody signs with a signing key, or only programs do: keys, which the root signs; what's by nobody; and what goes over channels. */
const NONE = new Set(['key', 'encryption-key', 'erasure', 'wrap', 'room-record', 'channel-message', 'channel-request']);

/** Kinds with no page of their own are in the specification. */
const PAGES: Record<string, string> = {
  homes: '/spec/11-homes/',
  deletion: '/spec/04-versions/#5-deletion',
  space: '/spec/12-spaces/#1-the-space-record',
  member: '/spec/12-spaces/',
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
const by = <T>(x: T, author: string): T => (x === undefined ? x : (JSON.parse(JSON.stringify(x).replaceAll(YOU, author).replaceAll(CODE, SECRET.slice(0, 22))) as T));

const encryptionKey = kemKeyPair().key;
for (const t of TEMPLATES) {
  try {
    draft({ author: HEIDI, kind: t.name, slot: t.slotIs === 'random' ? randomSlot() : by(t.slot, HEIDI), space: by(t.space, HEIDI), body: by(t.body, HEIDI), now: Date.now(), encryptionKey });
  } catch (e) {
    throw new Error(`src/templates.ts: ${t.name}: ${(e as Error).message}`);
  }
}
for (const name of Object.keys(ALL_DEFINITIONS)) {
  if (NONE.has(name) === TEMPLATES.some((t) => t.name === name)) throw new Error(`src/templates.ts: ${name} needs a template, or to be among those with none`);
}

// What the sign tool starts a record of each kind with: a body to change. The
// build fails if one isn't valid, or if a kind that people can sign has none.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatAddress } from '../../ref/src/address.ts';
import { kemKeyPair } from '../../ref/src/algs.ts';
import { ALL_DEFINITIONS, APP_KIND, ARTICLE_KIND, ISSUE_KIND, kindOf, LIST_KIND, MESSAGE_KIND, POST_KIND, publishOf, REPOSITORY_KIND } from '../../ref/src/kinds.ts';
import { draft, encryptedFields, randomSlot, type SlotIs, slotIs } from './draft';
import { REPO } from './paths';
import { pages, partOf } from './site';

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
/** A custom emoji that isn't anywhere either. */
const EMOJI = { name: 'blobcat', url: 'https://emoji.example/blobcat.webp', type: 'image/webp', cid: FILE, size: 8412, width: 128, height: 128 };
/** A repository of someone else's, and a commit. */
const REPOSITORY = formatAddress(IVY, REPOSITORY_KIND, 'lantern');
const COMMIT = 'b2b4e840bee180905ea2b64f2be46f91e47ba6e9';

interface Start {
  body: Record<string, unknown>;
  slot?: string;
}

/** By kind, in the order of the groups on All kinds, but for the protocol’s own, which come last: few sign those by hand. */
const STARTS: Record<string, Start> = {
  profile: { body: { name: 'Heidi', content: 'Reads on trains.', links: [{ url: 'https://heidi.example', title: 'Notes' }] } },
  follow: { body: { subject: IVY } },
  'private-follow': { body: { subject: IVY } },
  'topic-follow': { body: { topic: 'quantum' } },
  'linked-account': { body: { subject: 'https://github.com/heidi' } },
  'account-check': { body: { identity: IVY, subject: 'https://github.com/ivy', linked: true } },
  post: { body: { content: 'Life, prosperity, health.' } },
  article: { slot: 'why-ankh', body: { title: 'Why Ankh uses Falcon', summary: 'Signatures that last, and what they cost.', content: 'A signature has to outlive the machine that made it.\n\n## The sizes\n\nThey’re **larger** than before.', topics: ['cryptography'] } },
  comment: { body: { content: 'Good read.', parent: 'https://example.com/why-ankh', ancestors: ['https://example.com/why-ankh'], depth: 1 } },
  reaction: { body: { subject: POST, reactions: ['❤️'], mentions: [IVY] } },
  repost: { body: { subject: POST, mentions: [IVY] } },
  poll: { body: { content: 'Tea or coffee?', options: ['Tea', 'Coffee', 'Neither'] } },
  'poll-vote': { body: { subject: `ankh:${IVY}/${FILE}`, choices: [0] } },
  draft: { body: { draft: { kind: POST_KIND, body: '{"content":"Life, prosperity,"}' } } },
  'emoji-pack': { slot: 'blobcats', body: { name: 'Blobcats', emojis: [EMOJI], topics: ['cats'] } },
  list: { slot: 'cryptographers', body: { name: 'Cryptographers', type: 'people', summary: 'Who to read on post-quantum signatures.', items: [{ subject: IVY, content: 'Explains lattices with pictures.' }] } },
  'private-bookmark': { body: { bookmark: { subject: 'https://example.com/why-ankh', folder: 'To read', title: 'Why Ankh' } } },
  mute: { body: { subject: IVY } },
  'muted-words': { body: { muted: { words: ['spider', 'season finale'], topics: ['football'] } } },
  report: { body: { to: [HEIDI], subject: POST, reason: 'spam', content: 'The same thing, forty times.' } },
  label: { body: { subject: POST, words: ['explainer'], content: 'A good place to start.' } },
  standing: { body: { place: YOU, subject: IVY, standing: 'member' } },
  'payment-methods': { body: { methods: ['lightning:heidi@getalby.com'] } },
  tip: { body: { subject: formatAddress(IVY, ARTICLE_KIND, 'why-ankh'), recipient: IVY, paid: { amount: 21_000_000, currency: 'msat' }, method: 'lightning', content: 'I finally get lattices.', mentions: [IVY] } },
  room: { body: { secret: SECRET, members: [YOU], relays: ['https://relay.example.com'] } },
  message: { body: { locator: LOCATOR, content: 'Lunch on Friday?' } },
  'message-reaction': { body: { locator: LOCATOR, subject: formatAddress(IVY, MESSAGE_KIND, 'p6yqcueapkm3x'), reactions: ['❤️'] } },
  app: { slot: 'lantern', body: { name: 'Lantern', summary: 'Read and write posts, by a warm light.', url: 'https://lantern.example', license: 'AGPL-3.0-or-later', builds: [{ type: 'text/html' }], opens: [{ kinds: [POST_KIND], url: 'https://lantern.example/open?uri=' }] } },
  'app-release': { body: { app: `ankh:${YOU}/${APP_KIND}/lantern`, version: '1.4.0', channel: 'stable', content: 'Starts twice as fast.', files: [{ name: 'lantern-1.4.0.zip', url: 'https://lantern.example/lantern-1.4.0.zip', type: 'application/zip', cid: FILE, size: 18_350_080 }] } },
  site: { slot: 'my-notes', body: { manifest: { cid: FILE, size: 693 }, mirrors: ['https://files.example.com/files/{cid}'], title: 'Notes', summary: 'What I learn' } },
  'container-image': { body: { name: 'lantern', tag: '1.4.0', manifest: { cid: FILE, size: 856, type: 'application/vnd.oci.image.index.v1+json' }, mirrors: ['https://files.example.com/files/{cid}'], summary: 'Read and write posts, by a warm light.' } },
  repository: { slot: 'lantern', body: { name: 'Lantern', summary: 'Read and write posts, by a warm light.', topics: ['social'], license: 'AGPL-3.0-or-later', firstCommit: COMMIT } },
  'repository-state': { slot: 'lantern', body: { manifest: { cid: FILE, size: 1874 }, mirrors: ['https://files.example.com/files/{cid}'], commit: COMMIT } },
  issue: { body: { repository: REPOSITORY, title: 'The light goes out', content: 'When the window is small.', topics: ['bug'], mentions: [IVY] } },
  'pull-request': { body: { repository: REPOSITORY, title: 'Draw the lantern in small windows', content: 'Scales it down.', branch: 'main', base: COMMIT, commit: 'e4d1c7a90b3f5826d7c1e0a94b8f63d25c7a1e08', packs: [{ cid: FILE, size: 2418 }], mirrors: ['https://files.example.com/files/{cid}'], mentions: [IVY] } },
  'issue-status': { body: { subject: formatAddress(IVY, ISSUE_KIND, 't4m2kqzvwx7ha'), repository: `ankh:${YOU}/${REPOSITORY_KIND}/lantern`, status: 'closed', commit: COMMIT, mentions: [IVY] } },
  homes: { body: { relays: ['https://relay.example.com', 'https://ankh.example.org'] } },
  deletion: { body: { addresses: [`ankh:${YOU}/${POST_KIND}/p6yqcueapkm3x`] } },
  auth: { body: { url: 'https://relay.example.com' } },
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
const NONE = new Set(['signing-key', 'encryption-key', 'erasure', 'wrap', 'room-record', 'connection-message', 'connection-request']);

export const TEMPLATES: Template[] = Object.entries(STARTS).map(([name, start]) => {
  const d = ALL_DEFINITIONS[name];
  if (!d) throw new Error(`src/templates.ts: no kind ${name}`);
  const page = pages.find((p) => p.path === `/kinds/${name}/`)!;
  return { ...start, name, id: kindOf(d), group: partOf(page)!.part, slotIs: slotIs(d), encrypted: encryptedFields(d), page: page.path, published: publishOf(d) !== 'refuse' };
});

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

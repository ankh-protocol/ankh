// Builds the test vectors in ref/vectors deterministically. See ref/vectors/README.md.

import { formatAddress, formatRecordUri } from '../src/address.ts';
import { CIPHERTEXT_TYPE, CONTEXT, didMethod, formatKey, isIdentity, isWellFormedIdentity, isWellFormedKey, kemKeyPair, keySlot, keyTypeName, MULTICODEC, parseKey, signer as createSigner, type Alg } from '../src/algs.ts';
import { base58 } from '@scure/base';
import { AnkhError, b32, b64u, canonical, cidHash, cidOf, cidType, concat, encodeSlot, H, hex, isCid, isTimestamp, isWellFormedCid, parseQueryJson, rawCid, timestamp, utf8, varint } from '../src/codec.ts';
import { createKeyRecord, createNobodyRecord, createRecord, refOf, timeOf, uriOf, type Body, type AnkhRecord } from '../src/record.ts';
import { facetsOf, facetText } from '../src/facets.ts';
import { shownMarkdown } from '../src/markdown.ts';
import { parseMarkdown } from './parse-markdown.ts';
import { encodeManifest, fileUrl, parseManifest, parseRedirects, REDIRECTS_PATH, resolveSitePath, type Manifest } from '../src/sites.ts';
import { encodeRepositoryManifest, gitFile, isRefName, issueState, packsToMerge, parseRepositoryManifest, type RepositoryManifest } from '../src/git.ts';
import { cidOfDigest, digestOf, IMAGE_INDEX_TYPES, IMAGE_MANIFEST_TYPES, parseImageManifest, parseImageName, type ImageRef } from '../src/containers.ts';
import { endsPiece, fingerprint } from '../src/sync.ts';
import { errorResponse, percentEncode, publishResponse, queryTarget } from '../src/http.ts';
import { authHeader, authToken, bindRequest, checkAuth, checkBoundBody, checkToken, createAuth, operationKind, RELAY_OPERATIONS, ServiceKeys } from '../src/auth.ts';
import { resolveKey } from '../src/keys.ts';
import {
  AUTH_KIND,
  checkDefinition,
  definitionBytes,
  DELETION_KIND,
  ERASURE_KIND,
  HOMES_KIND,
  SIGNING_KEY_KIND,
  kindOf,
  kinds,
  slotFrom,
  ALL_DEFINITIONS,
  type Definition,
  CONTAINER_IMAGE_DEFINITION,
  APP_RELEASE_DEFINITION,
} from '../src/kinds.ts';
import { compilePattern } from '../src/iregexp.ts';
import { Store } from '../src/store.ts';
import { withWork, workOf, type Proofs } from '../src/work.ts';
import { accountStatement, bip322TaprootHash, bip322WpkhHash, checkAccountProof, ethereumAddress, ethereumMessageHash, identitiesOf, nostrAccountEventId, parseAccount, type AccountProof } from '../src/accounts.ts';
import { schnorr, secp256k1 } from '@noble/curves/secp256k1.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { base64, bech32, bech32m } from '@scure/base';
import { validateRecord } from '../src/validate.ts';
import { publishRequest } from '../src/publish.ts';
import { decryptRecord, encryptRecord, encryptValue } from '../src/encrypted.ts';
import { derivationKey, deriveSecret, keySeeds, nostrKeyPair } from '../src/derive.ts';
import { inscribe } from '../src/picture/code.ts';
import { formatSecret, SEED_BYTES } from '../src/seed.ts';
import { EXAMPLE } from './build-picture.ts';
import { decryptFile, encryptedFileSize, encryptFile, FILE_CHUNK } from '../src/files.ts';
import { box, createWrap, padded, sealRecord } from '../src/sealed.ts';
import { Connection, connectionRequestLocator, createConnectionRequest, formatPairing, openConnectionRequest, type ConnectionState } from '../src/connections.ts';
import { createRoomRecord, openRoomRecord, roomKey, roomLocator, roomMembers } from '../src/rooms.ts';
import { FILE_OPERATIONS, FILE_EXTENSIONS, fileAt, readFileName, readKeepRequest, takesType } from '../src/uploads.ts';
import { checkRegistration, encryptPush, PUSH_BODY_BYTES, pushMessage, registrationId, vapidHeader, vapidPublicKey, type PushTarget } from '../src/push.ts';
import { p256 } from '@noble/curves/nist.js';
import { at, DEFINITIONS, following, kem, key, makeIdentity, reacting, root, seed, signingSecret, membersSlot, subjectSlot, T0 } from '../test/helpers.ts';

type Who = ReturnType<typeof makeIdentity>;

/** The kinds records.json lists, for verifiers that don't have them built in (07 §4). */
const VECTOR_KINDS = ['post', 'comment', 'statement', 'note', 'essay', 'profile', 'follow', 'nickname', 'mute', 'muted-words', 'report', 'standing', 'reaction', 'repost', 'bookmark', 'ticket', 'offer', 'card', 'correction', 'linked-account', 'account-check', 'known-accounts', 'private-follow', 'private-bookmark', 'draft', 'payment-methods', 'encryption-key', 'connection-message', 'connection-request', 'wrap', 'room', 'room-record', 'message', 'message-reaction', 'site', 'app', 'app-release', 'container-image', 'repository', 'repository-state', 'issue', 'pull-request', 'issue-status', 'homes', 'notes', 'article', 'list', 'label', 'poll', 'poll-vote', 'calendar-event', 'rsvp', 'tip', 'user-status', 'topic-follow', 'highlight', 'emoji-pack', 'quick-reactions', 'badge', 'badge-award', 'live-stream', 'live-chat-message', 'music-track', 'music-album', 'podcast', 'podcast-episode', 'publication', 'torrent', 'review', 'classified-ad', 'fundraiser'] as const;
/** Their definitions: the tests' kinds, and the rest of the spec's that the records use. */
const VECTOR_DEFINITIONS: Readonly<Record<(typeof VECTOR_KINDS)[number], Definition>> = {
  ...(DEFINITIONS as Record<keyof typeof DEFINITIONS, Definition>),
  'linked-account': ALL_DEFINITIONS['linked-account']!,
  'account-check': ALL_DEFINITIONS['account-check']!,
  'known-accounts': ALL_DEFINITIONS['known-accounts']!,
  'private-follow': ALL_DEFINITIONS['private-follow']!,
  'private-bookmark': ALL_DEFINITIONS['private-bookmark']!,
  draft: ALL_DEFINITIONS.draft!,
  'payment-methods': ALL_DEFINITIONS['payment-methods']!,
  'encryption-key': ALL_DEFINITIONS['encryption-key']!,
  'connection-message': ALL_DEFINITIONS['connection-message']!,
  'connection-request': ALL_DEFINITIONS['connection-request']!,
  wrap: ALL_DEFINITIONS.wrap!,
  room: ALL_DEFINITIONS.room!,
  'room-record': ALL_DEFINITIONS['room-record']!,
  message: ALL_DEFINITIONS.message!,
  'message-reaction': ALL_DEFINITIONS['message-reaction']!,
  'muted-words': ALL_DEFINITIONS['muted-words']!,
  report: ALL_DEFINITIONS.report!,
  standing: ALL_DEFINITIONS.standing!,
  site: ALL_DEFINITIONS.site!,
  app: ALL_DEFINITIONS.app!,
  'app-release': ALL_DEFINITIONS['app-release']!,
  'container-image': ALL_DEFINITIONS['container-image']!,
  repository: ALL_DEFINITIONS.repository!,
  'repository-state': ALL_DEFINITIONS['repository-state']!,
  issue: ALL_DEFINITIONS.issue!,
  'pull-request': ALL_DEFINITIONS['pull-request']!,
  'issue-status': ALL_DEFINITIONS['issue-status']!,
  homes: ALL_DEFINITIONS.homes!,
  article: ALL_DEFINITIONS.article!,
  list: ALL_DEFINITIONS.list!,
  label: ALL_DEFINITIONS.label!,
  poll: ALL_DEFINITIONS.poll!,
  'poll-vote': ALL_DEFINITIONS['poll-vote']!,
  'calendar-event': ALL_DEFINITIONS['calendar-event']!,
  rsvp: ALL_DEFINITIONS.rsvp!,
  tip: ALL_DEFINITIONS.tip!,
  'user-status': ALL_DEFINITIONS['user-status']!,
  'topic-follow': ALL_DEFINITIONS['topic-follow']!,
  highlight: ALL_DEFINITIONS.highlight!,
  'emoji-pack': ALL_DEFINITIONS['emoji-pack']!,
  'quick-reactions': ALL_DEFINITIONS['quick-reactions']!,
  badge: ALL_DEFINITIONS.badge!,
  'badge-award': ALL_DEFINITIONS['badge-award']!,
  'live-stream': ALL_DEFINITIONS['live-stream']!,
  'live-chat-message': ALL_DEFINITIONS['live-chat-message']!,
  'music-track': ALL_DEFINITIONS['music-track']!,
  'music-album': ALL_DEFINITIONS['music-album']!,
  podcast: ALL_DEFINITIONS.podcast!,
  'podcast-episode': ALL_DEFINITIONS['podcast-episode']!,
  publication: ALL_DEFINITIONS.publication!,
  torrent: ALL_DEFINITIONS.torrent!,
  review: ALL_DEFINITIONS.review!,
  'classified-ad': ALL_DEFINITIONS['classified-ad']!,
  fundraiser: ALL_DEFINITIONS.fundraiser!,
};
const K = Object.fromEntries(VECTOR_KINDS.map((n) => [n, kindOf(VECTOR_DEFINITIONS[n])])) as Record<(typeof VECTOR_KINDS)[number], string>;

// Media (kinds/media.md).
/** What every file says: where it is, its type, its hash and its size. */
const mediaFile = (name: string, type: string, size: number) => ({ url: `https://heidi.example/${name}`, type, cid: cidOf({ file: name }), size });
const heidiAvatar = { ...mediaFile('avatar.jpg', 'image/jpeg', 24_310), width: 400, height: 400, thumbhash: '1QcSHQRnh493V4dIh4eXh1h4kJUI', alt: 'Heidi, smiling' };
const photo = { variant: 'image', ...mediaFile('cat.webp', 'image/webp', 183_412), width: 1600, height: 1200, thumbhash: '1QcSHQRnh493V4dIh4eXh1h4kJUI' };
const clip = {
  variant: 'video', ...mediaFile('cat.mp4', 'video/mp4', 31_457_280), width: 1920, height: 1080, durationMs: 42_000,
  poster: { ...mediaFile('cat.jpg', 'image/jpeg', 96_120), width: 1280, height: 720, thumbhash: '3OcRJYB4d3h_iIeHeEh3eIhw-j3A' },
};
/** A file's secret (06 §3), and one of a type a later version may add, AES-256-GCM's. */
const secretOf = (name: string) => formatKey('chacha20poly1305', seed(`vector/file/${name}`, 32));
const LATER_SECRET = `u${b64u.encode(concat(varint(0x2000), seed('vector/file/later', 32)))}`;
/** A custom emoji. */
const blobcat = { name: 'blobcat', ...mediaFile('blobcat.webp', 'image/webp', 8_412), width: 128, height: 128 };
const without = (o: object, member: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== member));

// Accounts elsewhere (kinds/linked-account.md).
const ACCOUNT_SIGNED = at(500_000);
const ACCOUNT_UNTIL = at(500_000 + 365 * 86_400_000);
const secret = (name: string) => seed(`vector/account/${name}`, 32);
/** Accounts that are keys, by what each is on, with how each signs a text (kinds/linked-account.md#signatures). */
const KEY_ACCOUNTS = (() => {
  const nostrKey = hex(schnorr.getPublicKey(secret('nostr')));
  const address = ethereumAddress(secp256k1.getPublicKey(secret('ethereum')));
  const bitcoinKey = secp256k1.getPublicKey(secret('bitcoin'));
  const keyHash = ripemd160(sha256(bitcoinKey));
  const taproot = schnorr.getPublicKey(secret('taproot'));
  const chain = 'did:pkh:bip122:000000000019d6689c085ae165831e93';
  const none = new Uint8Array(32);
  return {
    nostr: {
      subject: `nostr:${bech32.encodeFromBytes('npub', schnorr.getPublicKey(secret('nostr')))}`,
      sign: (text: string) => hex(schnorr.sign(nostrAccountEventId(nostrKey, text, Date.parse(ACCOUNT_SIGNED) / 1000), secret('nostr'), none)),
    },
    ethereum: {
      subject: `did:pkh:eip155:1:${address}`,
      sign: (text: string) => {
        const [recovery, ...rs] = secp256k1.sign(ethereumMessageHash(text), secret('ethereum'), { prehash: false, format: 'recovered' });
        return `0x${hex(Uint8Array.of(...rs, 27 + recovery!))}`;
      },
    },
    bitcoin: {
      subject: `${chain}:${bech32.encode('bc', [0, ...bech32.toWords(keyHash)])}`,
      sign: (text: string) => {
        const sig = secp256k1.sign(bip322WpkhHash(keyHash, text), secret('bitcoin'), { prehash: false, format: 'der' });
        return `smp${base64.encode(concat(Uint8Array.of(2, sig.length + 1), sig, Uint8Array.of(1, 33), bitcoinKey))}`;
      },
    },
    taproot: {
      subject: `${chain}:${bech32m.encode('bc', [1, ...bech32m.toWords(taproot)])}`,
      sign: (text: string) => `smp${base64.encode(concat(Uint8Array.of(1, 64), schnorr.sign(bip322TaprootHash(taproot, text, 0), secret('taproot'), none)))}`,
    },
  };
})();
type KeyAccount = keyof typeof KEY_ACCOUNTS;
/** What an account's key signs to say that it's `identity`'s, and until when. */
function accountProof(name: KeyAccount, identity: string, { signed = ACCOUNT_SIGNED, until = ACCOUNT_UNTIL } = {}): AccountProof {
  const { subject, sign } = KEY_ACCOUNTS[name];
  return { signature: sign(accountStatement(identity, subject, { signed, until })), signed, until };
}

function accountVectors() {
  const heidi = makeIdentity('vector/heidi').identity;
  const ivy = makeIdentity('vector/ivy').identity;
  const relays = ['https://relay.example.com'];
  const name = 'acct:heidi@heidi.example';
  const github = 'https://github.com/heidi';
  const actor = 'https://social.example/users/heidi';
  const document = (title: string, subject: string, document: unknown) => {
    const identities = identitiesOf(parseAccount(subject)!, document);
    return { name: title, subject, document, valid: identities !== undefined, ...(identities ? { identities } : {}) };
  };
  const proof = (title: string, account: KeyAccount, p: AccountProof | undefined, o: { identity?: string; subject?: string; now?: string } = {}) => {
    const { identity = heidi, subject = KEY_ACCOUNTS[account].subject, now = at(600_000) } = o;
    return { name: title, identity, subject, ...(p ? { proof: p } : {}), now, expected: checkAccountProof(identity, subject, p, Date.parse(now)) };
  };
  const all = Object.keys(KEY_ACCOUNTS) as KeyAccount[];
  /** Heidi's proof with its signature's witness changed, on Bitcoin. */
  const altered = (account: 'bitcoin' | 'taproot', change: (witness: Uint8Array) => Uint8Array): AccountProof => {
    const p = accountProof(account, heidi);
    return { ...p, signature: `smp${base64.encode(change(base64.decode(p.signature.slice(3))))}` };
  };
  const bitcoinText = accountStatement(heidi, KEY_ACCOUNTS.bitcoin.subject, { signed: ACCOUNT_SIGNED, until: ACCOUNT_UNTIL });
  const taprootText = accountStatement(heidi, KEY_ACCOUNTS.taproot.subject, { signed: ACCOUNT_SIGNED, until: ACCOUNT_UNTIL });
  const program = (n: 'bitcoin' | 'taproot') => (parseAccount(KEY_ACCOUNTS[n].subject) as { program: Uint8Array }).program;
  const wpkh = (sig: Uint8Array, key: Uint8Array) => `smp${base64.encode(concat(Uint8Array.of(2, sig.length + 1), sig, Uint8Array.of(1, key.length), key))}`;
  const compact = secp256k1.sign(bip322WpkhHash(program('bitcoin'), bitcoinText), secret('bitcoin'), { prehash: false });
  const { r, s } = secp256k1.Signature.fromBytes(compact, 'compact');
  const highS = new secp256k1.Signature(r, secp256k1.Point.Fn.ORDER - s).toBytes('der');
  const thiefs = secp256k1.sign(bip322WpkhHash(program('bitcoin'), bitcoinText), secret('taproot'), { prehash: false, format: 'der' });
  const onPolygon = KEY_ACCOUNTS.ethereum.subject.replace('eip155:1:', 'eip155:137:');
  const uris = [
    name, 'acct:_@heidi.example', 'acct:h.e-i_d1@a.b.xn--p1ai', github, actor, ...all.map((n) => KEY_ACCOUNTS[n].subject), `did:pkh:eip155:137:0x${'0a'.repeat(20)}`,
    'acct:Heidi@heidi.example', 'acct:heidi@Heidi.example', 'acct:heidi@localhost', 'acct:heidi@127.0.0.1', 'acct:heidi@heidi.example:8080', 'acct:heidi@-heidi.example', 'acct:heidi@heidi.example.', 'acct:@heidi.example', 'acct:heidi@heidi.example/x',
    'https://github.com/Heidi', 'https://github.com/heidi/', 'https://github.com/heidi/notes', 'https://github.com/heidi?tab=stars', 'http://social.example/users/heidi', 'https://Social.example/users/heidi',
    KEY_ACCOUNTS.nostr.subject.toUpperCase().replace('NOSTR', 'nostr'), `${KEY_ACCOUNTS.nostr.subject.slice(0, -1)}q`, `did:pkh:eip155:1:0x${'0A'.repeat(20)}`, `did:pkh:eip155:1:0x${'0a'.repeat(19)}`, `${KEY_ACCOUNTS.bitcoin.subject.slice(0, -1)}b`, 'did:pkh:bip122:000000000019d6689c085ae165831e93:128Lkh3S7CkDTBZ8W7BbpsN3YYizJMp8p6',
  ];
  return {
    description: 'Accounts elsewhere (kinds/linked-account.md). subjects: URIs, and whether each is an account in its one form. documents: what a name\'s domain, GitHub or an ActivityPub server answers, whether it is that account\'s document, and the identities it names. statement: what an account\'s key signs. proofs: a record\'s author, subject and proof, and what a client without access to a blockchain finds at now.',
    subjects: uris.map((uri) => ({ uri, valid: parseAccount(uri) !== undefined })),
    documents: [
      document('a names file', name, { names: { heidi, ivy }, relays: { [heidi]: relays } }),
      document('a names file with a member a later version added', name, { names: { heidi }, later: 1 }),
      document('a names file that gives the name to another', name, { names: { heidi: ivy } }),
      document('a names file without the name', name, { names: { ivy } }),
      document('a names file, asked for a name that objects have in JavaScript', 'acct:constructor@heidi.example', { names: { heidi } }),
      document('a names file without names', name, { relays: {} }),
      document('a GitHub user whose bio says that the identity is theirs', github, { login: 'Heidi', bio: `ankh=${heidi}` }),
      document('a GitHub user whose bio says so in a sentence', github, { login: 'heidi', bio: `Mountains (ankh=${heidi}).` }),
      document('a GitHub user whose bio only mentions someone', github, { login: 'heidi', bio: `Working with ${ivy} on Ankh` }),
      document('a GitHub user whose bio has a letter before it', github, { login: 'heidi', bio: `xankh=${heidi}` }),
      document('a GitHub user whose bio has a letter after it: another string', github, { login: 'heidi', bio: `ankh=${heidi}x` }),
      document('a GitHub user whose bio has letters around it that aren\'t ASCII', github, { login: 'heidi', bio: `éankh=${heidi}é` }),
      document('a GitHub user whose bio has two', github, { login: 'heidi', bio: `ankh=${heidi}, ankh=${ivy}` }),
      document('a GitHub user who says so only as their company', github, { login: 'heidi', bio: null, company: `ankh=${heidi}` }),
      document('another GitHub user', github, { login: 'ivy', bio: `ankh=${heidi}` }),
      document('an ActivityPub actor whose summary has it', actor, { id: actor, type: 'Person', summary: `<p>Mountains. ankh=${heidi}</p>` }),
      document('an ActivityPub actor with it in a field', actor, { id: actor, type: 'Person', attachment: [{ type: 'PropertyValue', name: 'Ankh', value: `ankh=${heidi}` }] }),
      document('an ActivityPub actor with it only in what it was sent', actor, { id: actor, type: 'Person', summary: '', replies: [{ content: `ankh=${heidi}` }] }),
      document('a note at an actor\'s URL', actor, { id: actor, type: 'Note', summary: `ankh=${heidi}` }),
      document('an ActivityPub object without a type', actor, { id: actor, summary: `ankh=${heidi}` }),
      document('another ActivityPub actor', actor, { id: `${actor}2`, type: 'Person', summary: `ankh=${heidi}` }),
    ],
    statement: { identity: heidi, subject: KEY_ACCOUNTS.ethereum.subject, signed: ACCOUNT_SIGNED, until: ACCOUNT_UNTIL, text: accountStatement(heidi, KEY_ACCOUNTS.ethereum.subject, { signed: ACCOUNT_SIGNED, until: ACCOUNT_UNTIL }) },
    proofs: [
      ...all.map((n) => proof(`${n}: signed`, n, accountProof(n, heidi))),
      ...all.map((n) => proof(`${n}: signed for another identity, and copied`, n, accountProof(n, ivy))),
      ...all.map((n) => proof(`${n}: its until changed after it was signed`, n, { ...accountProof(n, heidi), until: at(2 * 365 * 86_400_000) })),
      ...all.map((n) => proof(`${n}: at its until`, n, accountProof(n, heidi), { now: ACCOUNT_UNTIL })),
      ...all.map((n) => proof(`${n}: no proof`, n, undefined)),
      proof('ethereum: the key\'s signature for another chain, where only a contract is an account', 'ethereum', { ...accountProof('ethereum', heidi), signature: KEY_ACCOUNTS.ethereum.sign(accountStatement(heidi, onPolygon, { signed: ACCOUNT_SIGNED, until: ACCOUNT_UNTIL })) }, { subject: onPolygon }),
      proof('ethereum: a signature that isn\'t hex', 'ethereum', { ...accountProof('ethereum', heidi), signature: '0xzz' }),
      proof('ethereum: no signature of a key\'s, so perhaps a contract\'s', 'ethereum', { ...accountProof('ethereum', heidi), signature: '0x1234' }),
      proof('bitcoin: a Taproot address\'s signature', 'bitcoin', accountProof('taproot', heidi)),
      proof('bitcoin: another key\'s signature for this address, with that key', 'bitcoin', { ...accountProof('bitcoin', heidi), signature: wpkh(thiefs, secp256k1.getPublicKey(secret('taproot'))) }),
      proof('bitcoin: a signature with a high S', 'bitcoin', { ...accountProof('bitcoin', heidi), signature: wpkh(highS, secp256k1.getPublicKey(secret('bitcoin'))) }),
      proof('bitcoin: another sighash type', 'bitcoin', altered('bitcoin', (w) => w.map((b, i) => (i === w[1]! + 1 ? 2 : b)))),
      proof('bitcoin: a byte after the witness', 'bitcoin', altered('bitcoin', (w) => concat(w, Uint8Array.of(0)))),
      proof('bitcoin: without its prefix', 'bitcoin', { ...accountProof('bitcoin', heidi), signature: accountProof('bitcoin', heidi).signature.slice(3) }),
      proof('taproot: another sighash type', 'taproot', { ...accountProof('taproot', heidi), signature: `smp${base64.encode(concat(Uint8Array.of(1, 65), schnorr.sign(bip322TaprootHash(program('taproot'), taprootText, 2), secret('taproot'), new Uint8Array(32)), Uint8Array.of(2)))}` }),
      proof('taproot: SIGHASH_ALL, written out', 'taproot', { ...accountProof('taproot', heidi), signature: `smp${base64.encode(concat(Uint8Array.of(1, 65), schnorr.sign(bip322TaprootHash(program('taproot'), taprootText, 1), secret('taproot'), new Uint8Array(32)), Uint8Array.of(1)))}` }),
      proof('a sort of account that isn\'t listed', 'nostr', accountProof('nostr', heidi), { subject: 'did:pkh:solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp:x' }),
    ],
  };
}

// Sites (kinds/site.md).
const siteFile = (text: string, type = 'text/html') => ({ cid: rawCid(utf8(text)), size: utf8(text).length, type });
const SITE: Manifest = {
  files: {
    '/index.html': siteFile('<!doctype html><title>Heidi</title>'),
    '/about': siteFile('<!doctype html><title>About</title>'),
    '/blog/index.html': siteFile('<!doctype html><title>Blog</title>'),
    '/über uns.html': siteFile('<!doctype html><title>Über uns</title>'),
    '/app.js': siteFile('export {};\n', 'text/javascript'),
    '/404.html': siteFile('<!doctype html><title>Not found</title>'),
  },
};
const siteBody = { manifest: encodeManifest(SITE).manifest, mirrors: ['https://blossom.example/{sha256}', 'https://ipfs.example/ipfs/{cid}'], title: 'Heidi\'s notes' };

// Apps and their releases (kinds/app.md, kinds/app-release.md).
const APK = 'application/vnd.android.package-archive';
const FLATPAK = 'application/vnd.flatpak';
const appBody: Body = {
  name: 'Lantern',
  summary: 'Read and write posts, by a warm light.',
  url: 'https://lantern.example',
  license: 'AGPL-3.0-or-later',
  builds: [{ type: 'text/html' }, { type: APK, os: 'android', arches: ['aarch64'] }, { type: FLATPAK, os: 'linux', arches: ['x86_64', 'aarch64'] }],
  opens: [{ kinds: [K.post, K.profile], url: 'https://lantern.example/open?uri=' }],
};
const releaseBody = (app: string, version: string) => ({
  app,
  version,
  channel: 'stable',
  content: 'Starts twice as fast.',
  commit: 'b2b4e840bee180905ea2b64f2be46f91e47ba6e9',
  files: [
    { name: `lantern-${version}.apk`, ...mediaFile(`lantern-${version}.apk`, APK, 18_350_080), os: 'android', arches: ['aarch64'], minOs: '26', appId: 'example.lantern', versionCode: 10_400, certificates: [cidOf({ file: 'lantern.der' })] },
    { name: `lantern-${version}.flatpak`, ...mediaFile(`lantern-${version}.flatpak`, FLATPAK, 24_117_248), os: 'linux', arches: ['x86_64'] },
  ],
});

// Container images (kinds/container-image.md).
const ociFile = (name: string, mediaType: string, size: number) => ({ mediaType, digest: `sha256:${hex(H(utf8(`vector/image/${name}`)))}`, size });
const [OCI_INDEX, DOCKER_LIST] = IMAGE_INDEX_TYPES as [string, string];
const [OCI_MANIFEST, DOCKER_MANIFEST] = IMAGE_MANIFEST_TYPES as [string, string];
const ociImage = (architecture: string) => ({
  schemaVersion: 2,
  mediaType: OCI_MANIFEST,
  config: ociFile(`${architecture}/config`, 'application/vnd.oci.image.config.v1+json', 1_469),
  layers: [ociFile(`${architecture}/base`, 'application/vnd.oci.image.layer.v1.tar+gzip', 3_642_247), ociFile(`${architecture}/lantern`, 'application/vnd.oci.image.layer.v1.tar+zstd', 18_350_080)],
});
/** A manifest's text, as tools write it: it isn't canonical JSON. */
const ociText = (x: unknown) => JSON.stringify(x, null, 2);
const imageRef = (text: string, type: string): ImageRef => ({ cid: rawCid(utf8(text)), size: utf8(text).length, type });
const OCI_IMAGES = ['amd64', 'arm64'].map((architecture) => {
  const { cid, size, type } = imageRef(ociText(ociImage(architecture)), OCI_MANIFEST);
  return { mediaType: type, digest: digestOf(cid), size, platform: { architecture, os: 'linux' } };
});
const IMAGE = { schemaVersion: 2, mediaType: OCI_INDEX, manifests: OCI_IMAGES };
const imageBody = (tag: string) => ({
  name: 'lantern', tag, manifest: imageRef(ociText(IMAGE), OCI_INDEX), mirrors: ['https://files.example.com/files/{cid}'],
  summary: 'Read and write posts, by a warm light.', source: 'https://git.example/lantern',
});

function containerVectors() {
  const manifest = (name: string, text: string, type: string, other: Partial<ImageRef> = {}) => {
    const named = { ...imageRef(text, type), ...other };
    try {
      return { name, text, manifest: named, expected: parseImageManifest(utf8(text), named) };
    } catch (e) {
      const { code, message } = e as AnkhError;
      return { name, text, manifest: named, error: code, reason: message.slice(code.length + 2) };
    }
  };
  const one = ociImage('amd64');
  const of = (name: string, more: object) => manifest(name, ociText({ ...one, ...more }), OCI_MANIFEST);
  const digest = (digest: string) => {
    try {
      return { digest, cid: cidOfDigest(digest) };
    } catch (e) {
      return { digest, error: (e as AnkhError).code };
    }
  };
  const { cid } = imageBody('1.4.0').manifest;
  const pinned = digestOf(cid);
  const sha512 = `sha512:${'ab'.repeat(64)}`;
  return {
    description: 'Container images. digests: the CID of what has an OCI digest (kinds/container-image.md#digests-and-cids), or the error. manifests: the text whose UTF-8 bytes were fetched, what names it, and the files it names in turn, or why it is refused (kinds/container-image.md#the-manifest). names: images as people write them, with what each names, or null (kinds/container-image.md#naming-an-image).',
    digests: [pinned, `sha256:${hex(H(utf8('')))}`, pinned.toUpperCase(), pinned.slice(0, -1), pinned.slice('sha256:'.length), sha512].map(digest),
    manifests: [
      manifest('the image in Heidi\'s record in records.json, for two platforms', ociText(IMAGE), OCI_INDEX),
      manifest('one of the two', ociText(one), OCI_MANIFEST),
      manifest('one of Docker\'s own format', ociText({ ...one, mediaType: DOCKER_MANIFEST }), DOCKER_MANIFEST),
      manifest('a list of Docker\'s own format', ociText({ ...IMAGE, mediaType: DOCKER_LIST }), DOCKER_LIST),
      manifest('one that doesn\'t say its type', ociText(without(one, 'mediaType')), OCI_MANIFEST),
      of('one with members that OCI may add', { annotations: { 'org.opencontainers.image.version': '1.4.0' }, later: 1 }),
      manifest('an index that names something else too', ociText({ ...IMAGE, manifests: [...OCI_IMAGES, ociFile('notes', 'application/xml', 12)] }), OCI_INDEX),
      manifest('another size', ociText(one), OCI_MANIFEST, { size: 1 }),
      manifest('other bytes', ociText(one), OCI_MANIFEST, { cid }),
      manifest('one that is named as an index', ociText(one), OCI_INDEX),
      manifest('an index that also has layers', ociText({ ...IMAGE, layers: one.layers }), OCI_INDEX),
      manifest('one that also has manifests', ociText({ ...one, manifests: OCI_IMAGES }), OCI_MANIFEST),
      of('one of an older schema', { schemaVersion: 1 }),
      of('one without layers', { layers: undefined }),
      of('a layer named by SHA-512', { layers: [{ ...one.layers[0], digest: sha512 }] }),
      of('a layer without its size', { layers: [without(one.layers[0]!, 'size')] }),
      manifest('a type that isn\'t a manifest\'s', '{"schemaVersion":2}', 'application/json'),
      manifest('not JSON', '<!doctype html>', OCI_MANIFEST),
    ],
    names: [
      'ankh://heidi@heidi.example/lantern:1.4.0', 'ankh://heidi@heidi.example/lantern', 'ankh://heidi.example/tools/lantern:v1.4.0-rc.1', `ankh://heidi@heidi.example/lantern@${pinned}`, `ankh://heidi@heidi.example/lantern:1.4.0@${pinned}`,
      'heidi.example/lantern:1.4.0', 'ankh://heidi@heidi.example', 'ankh://heidi@heidi.example/Lantern', 'ankh://heidi@heidi.example/lantern:', 'ankh://heidi@heidi.example/lantern:-x', 'ankh://heidi@heidi.example/lantern/', 'ankh://heidi@heidi.example/lantern@sha256:7c02',
    ].map((text) => ({ text, names: parseImageName(text) ?? null })),
  };
}

// Repositories (kinds/repository-state.md).
const gitObject = (name: string) => hex(H(utf8(`vector/git/${name}`))).slice(0, 40);
const gitPack = (name: string, size: number, ...tips: string[]) => ({ cid: cidOf({ file: `${name}.pack` }), size, tips: tips.map(gitObject) });
const REPOSITORY: RepositoryManifest = {
  head: 'refs/heads/main',
  refs: { 'refs/heads/main': gitObject('second'), 'refs/heads/feature/größer': gitObject('feature'), 'refs/tags/v1.0.0': gitObject('v1.0.0') },
  packs: [gitPack('first', 48_213, 'v1.0.0'), gitPack('second', 1_204, 'second', 'feature')],
};
const repositoryStateBody = { manifest: encodeRepositoryManifest(REPOSITORY).manifest, mirrors: ['https://files.example.com/files/{cid}'], commit: gitObject('second') };

function gitVectors(cases: { name: string; record: AnkhRecord; expected: { valid: boolean } }[]) {
  const text = canonical(REPOSITORY);
  const [pack] = REPOSITORY.packs;
  const main = gitObject('second');
  /** A manifest that a server sent, as text. */
  const written = (name: string, text: string) => {
    const manifest = gitFile(utf8(text));
    try {
      parseRepositoryManifest(utf8(text), manifest);
      return { name, text, manifest, valid: true };
    } catch (e) {
      return { name, text, manifest, valid: false, reason: (e as Error).message.replace(/^invalid: /, '') };
    }
  };
  const of = (name: string, more: object) => written(name, canonical({ ...REPOSITORY, ...more }));
  const names = ['refs/heads/main', 'refs/heads/feature/x', 'refs/tags/v1.0.0', 'refs/heads/größer', 'refs/heads/a@b', 'refs/heads/@', 'refs/heads/-x', 'refs/notes/commits', 'HEAD', 'main', 'refs/', 'refs/heads/', 'refs//heads', 'refs/heads/.x', 'refs/heads/a..b', 'refs/heads/a.lock', 'refs/heads/a.lock/b', 'refs/heads/a.', 'refs/heads/a./b', 'refs/heads/a b', 'refs/heads/a~1', 'refs/heads/a^', 'refs/heads/a:b', 'refs/heads/a?', 'refs/heads/a*', 'refs/heads/a[b', 'refs/heads/a\\b', 'refs/heads/a@{b', 'refs/heads/a\u007f'];
  const merging = (name: string, sizes: number[]) => ({ name, sizes, merge: packsToMerge(sizes.map((size) => ({ size }))) ?? null });
  const times = (n: number, size: number) => Array.from({ length: n }, () => size);
  const byName = (part: string) => cases.find((c) => c.name.includes(part) && c.expected.valid)!.record;
  const statuses = cases.filter((c) => c.expected.valid && c.record.kind === K['issue-status']).map((c) => c.record);
  const issue = byName('an issue of the repository');
  const state = (name: string, issue: AnkhRecord, statuses: AnkhRecord[]) => ({ name, issue: issue.id, statuses: statuses.map((s) => s.id), expected: issueState(issue, statuses) });
  return {
    description: 'Git repositories. manifests: what a server sent for a manifest (kinds/repository-state.md#the-manifest), as text, what the repository\'s state says of it, and whether it is a valid manifest. refNames: whether a manifest may have a ref of that name. merges: the sizes of a repository\'s packs, and which to merge (kinds/repository-state.md#merging-packs), from the one at start to before the one at end, or null for none. states: what became of an issue or a pull request, given these statuses, all by their ids in records.json (kinds/issue-status.md#whose-word-counts).',
    manifests: [
      written('the repository in Heidi\'s record in records.json', text),
      written('one with nothing pushed yet', '{"packs":[],"refs":{}}'),
      of('one with members a later version added', { later: ['x'], packs: [{ ...pack, later: 1 }, REPOSITORY.packs[1]] }),
      of('a main branch with no commits yet', { head: 'refs/heads/trunk' }),
      written('one of SHA-256\'s objects', canonical({ refs: { 'refs/heads/main': main + main.slice(0, 24) }, packs: [{ ...pack, tips: [main + main.slice(0, 24)] }] })),
      written('not in canonical form: a space', text.replace(':', ': ')),
      written('no packs', '{"refs":{}}'),
      of('refs but no packs', { packs: [] }),
      of('a main branch that is a tag', { head: 'refs/tags/v1.0.0' }),
      of('a ref that isn\'t by its full name', { refs: { main } }),
      of('a ref whose name could be an option of Git\'s', { refs: { '--upload-pack=x': main } }),
      of('a ref at a short name of a commit', { refs: { 'refs/heads/main': main.slice(0, 7) } }),
      of('a ref in capitals', { refs: { 'refs/heads/main': main.toUpperCase() } }),
      of('objects by SHA-1 and SHA-256', { refs: { 'refs/heads/main': main, 'refs/heads/other': main + main.slice(0, 24) } }),
      of('a pack twice', { packs: [pack, pack] }),
      of('a pack without tips', { packs: [without(pack!, 'tips')] }),
      of('a pack with no tips', { packs: [{ ...pack, tips: [] }] }),
      of('an empty pack', { packs: [{ ...pack, size: 0 }] }),
    ],
    refNames: names.map((name) => ({ name, valid: isRefName(name) })),
    merges: [
      merging('100: none', times(100, 1_000)),
      merging('101 as large: the first 51', times(101, 1_000)),
      merging('each a little larger than the next: the first 51', Array.from({ length: 101 }, (_, i) => 1_101 - i)),
      merging('a large one first, which stays', [1_000_000, ...times(100, 1_000)]),
      merging('one no larger than those after it together, which doesn\'t', [50_000, ...times(100, 1_000)]),
      merging('each larger than all after it: only two', Array.from({ length: 101 }, (_, i) => Math.ceil(2 ** (50 - i)))),
    ],
    states: [
      state('no status: open', issue, []),
      state('closed by the repository\'s author, among other statuses', issue, statuses),
      state('closed only by someone else: open', issue, statuses.filter((s) => s.author !== statuses[0]!.author)),
      state('a pull request that was merged', byName('a pull request with its commits'), statuses),
      state('withdrawn by its author', byName('an issue its author withdrew'), statuses),
    ],
  };
}

function siteVectors() {
  const text = canonical(SITE);
  const page = SITE.files['/index.html']!;
  const manifestCase = (name: string, text: string) => {
    const bytes = utf8(text);
    const manifest = { cid: rawCid(bytes), size: bytes.length };
    try {
      parseManifest(bytes, manifest);
      return { name, text, manifest, valid: true };
    } catch (e) {
      return { name, text, manifest, valid: false, reason: (e as Error).message.replace(/^invalid: /, '') };
    }
  };
  const of = (name: string, x: unknown) => manifestCase(name, canonical(x));
  const at = (path: string) => of(`a file at ${JSON.stringify(path)}`, { files: { [path]: page } });
  /** Requests to the site, with a redirects file if given. */
  const requests = (name: string, targets: string[], redirects?: string) => {
    const manifest = redirects === undefined ? SITE : { files: { ...SITE.files, [REDIRECTS_PATH]: siteFile(redirects, 'text/plain') } };
    const bytes = redirects === undefined ? undefined : utf8(redirects);
    return { name, manifest, ...(redirects === undefined ? {} : { redirects }), requests: targets.map((target) => ({ target, expected: resolveSitePath(manifest, target, bytes) })) };
  };
  const badRedirects = (name: string, text: string) => {
    try {
      parseRedirects(utf8(text));
    } catch (e) {
      return { name, text, reason: (e as Error).message.replace(/^invalid: /, '') };
    }
    throw new Error(`${name}: should be refused`);
  };
  return {
    description: 'Manifests of sites (kinds/site.md#the-manifest): the text whose UTF-8 bytes were fetched, what the site\'s record says of them, and whether they are a valid manifest. And requests for paths in sites (kinds/site.md#paths), as they are in a URL, with the status and the path of the file each is answered with, or where it redirects; redirects is the text of the site\'s /_redirects (kinds/site.md#redirects). And texts that are no valid /_redirects. And where a mirror has the file with a CID (kinds/site.md#mirrors).',
    fileUrls: siteBody.mirrors.map((mirror) => ({ mirror, cid: page.cid, url: fileUrl(mirror, page.cid) })),
    manifests: [
      manifestCase('the site in Heidi\'s record in records.json', text),
      of('one with members a later version added', { files: { '/index.html': { ...page, later: 1 } }, later: ['x'] }),
      of('an empty file', { files: { '/empty.txt': siteFile('', 'text/plain') } }),
      of('a file whose CID is of a type this version doesn\'t support', { files: { '/index.html': { ...page, cid: SHA3_CID } } }),
      at('/.well-known/ankh'),
      at('/100%.html'),
      manifestCase('not in canonical form: a space', text.replace(':', ': ')),
      manifestCase('a path twice', `{"files":{"/a":${canonical(page)},"/a":${canonical(page)}}}`),
      manifestCase('not JSON', '<!doctype html>'),
      of('no files', { files: {} }),
      of('files as an array', { files: [page] }),
      at('index.html'), at('/'), at('/blog/'), at('//index.html'), at('/../index.html'), at('/a\\b'), at('/a\nb'),
      of('a file without its size', { files: { '/index.html': without(page, 'size') } }),
      of('a file without its type', { files: { '/index.html': without(page, 'type') } }),
      of('a type with a parameter', { files: { '/index.html': { ...page, type: 'text/html; charset=utf-8' } } }),
      of('a CID in hex', { files: { '/index.html': { ...page, cid: hex(cidHash(page.cid)) } } }),
    ],
    paths: [
      requests('with no redirects: a /404.html is only a file', ['/', '/index.html', '/about', '/about/', '/about?x=1', '/blog', '/blog?page=2', '/blog/', '/%C3%BCber%20uns.html', '/%61bout', '/About', '/none', '/404.html', '/%ff', '/%']),
      requests('that routes in the browser', ['/about', '/blog', '/none', '/none/deeper?x=1', '/%ff', '/_redirects'], '/* /index.html 200\n'),
      requests('with a page for paths not found', ['/', '/about', '/none', '/none/deeper'], '/* /404.html 404\n'),
      requests('with every kind of rule, the first that matches used', [
        '/old', '/old/', '/old?x=1', '/Old', '/temporary', '/other', '/post', '/kept',
        '/posts/2026/hello', '/posts/2026/hello%20world', '/posts/2026', '/posts/2026/a/b', '/posts/2026/a%2Fb',
        '/docs', '/docs/', '/docs/a', '/docs/a/b%3F?q=1', '/gone', '/law', '/lost', '/to-blog', '/%C3%BC', '/u', '/nothing',
      ], [
        '# from to status', '', '/old /about', '/old /never 302', '\t/temporary   /about\t302  ', '/other /about 303', '/post /about 307', '/kept /about 308\r',
        '/posts/:year/:slug /articles/:slug-:year/:none', '/docs/* https://docs.example/en/:splat 302',
        '/gone /404.html 410', '/law /missing.html 451', '/lost /missing.html 200', '/to-blog /blog/?x=1 200', '/%C3%BC /über', '/u /%C3%BCber%20uns.html 200',
      ].join('\n')),
      requests('with queries in its rules', ['/s', '/s?q=ankh', '/s?lang=de&q=a%20b', '/c/42?ref=x', '/f?a=1'], '/s /search?lang=en&all=1\n/c/:id https://shop.example/item?id=:id 302\n/f /about?b=2#top 302\n'),
      requests('whose rule can\'t be made to go to another site', ['/x/evil.example', '/x//evil.example', '/x/%5Cevil.example', '/x/%2F%2Fevil.example', '/x/%2e%2e%2f%2fevil.example', '/x/a%3Fb%23c', '/y/evil.example'], '/x/* /:splat\n/y/* /:splat 200\n'),
      requests('with a redirects file that isn\'t valid: an error, but not for files it has', ['/', '/about', '/blog', '/none'], '/* /index.html 200!\n'),
      requests('with an empty redirects file', ['/', '/none'], ''),
    ],
    invalidRedirects: [
      badRedirects('a rule with only a path', '/a\n'),
      badRedirects('a rule with four parts, on the second line', '/a /b\n/a /b 301 x\n'),
      badRedirects('a forced redirect', '/a /b 301!\n'),
      badRedirects('a status rules can\'t have', '/a /b 500\n'),
      badRedirects('a rule for something other than a path', 'a /b\n'),
      badRedirects('a * before the end', '/a/*/b /c\n'),
      badRedirects('a * that isn\'t a whole segment', '/a/b* /c\n'),
      badRedirects('a name given twice', '/:a/:a /b\n'),
      badRedirects('a name with a hyphen', '/:a-b /b\n'),
      badRedirects('a segment named splat', '/:splat /b\n'),
      badRedirects('bad percent-encoding', '/%zz /b\n'),
      badRedirects('a URL with status 200', '/a https://example.com/ 200\n'),
      badRedirects('a URL of another scheme', '/a javascript:alert(1)\n'),
      badRedirects('a relative path to go to', '/a b\n'),
    ],
  };
}

// Forms a later version may add (05 §2, §4, 01 §1), which this one reads as values and can't check.
/** A well-formed CID of these prefix bytes and a hash of 32 bytes of 7. */
const later = (...prefix: number[]) => 'b' + b32.encode(new Uint8Array([...prefix, ...new Array(32).fill(7)]));
/** A CID SHA3-256 made: raw, sha3-256 (0x16), 32 bytes. */
const SHA3_CID = later(0x01, 0x55, 0x16, 0x20);
/** The CID of the json codec (0x0200) of some bytes, which this version doesn't support. */
const jsonCidOf = (bytes: Uint8Array) => 'b' + b32.encode(new Uint8Array([0x01, 0x80, 0x04, 0x12, 0x20, ...H(bytes)]));
/** A CID of the json codec, SHA-256. */
/** The relay auth records in the vectors of challenges name (09 §7). */
const VECTOR_RELAY = 'https://relay.example.com';
const JSON_CID = later(0x01, 0x80, 0x04, 0x12, 0x20);
/** A did:web identity, with a port and a path, as DIDs write them: no /. */
const WEB_ALICE = 'did:web:alice.example%3A8443:users:alice';
/** An ML-DSA-44 public key (mldsa-44-pub, 0x1210), 1,312 bytes of SHA-256("vector/mldsa:<i>") blocks: a type this version doesn't support. */
const MLDSA_KEY = `u${b64u.encode(concat(varint(0x1210), ...Array.from({ length: 41 }, (_, i) => H(utf8(`vector/mldsa:${i}`)))))}`;

function encodingVectors() {
  const canonicalCases = [
    { b: 2, a: 1 },
    { body: { topics: ['x'], content: 'é 🦀 "quoted" \\  ' }, n: 9007199254740991 },
    { nested: { z: [], y: {}, x: null, w: true } },
  ].map((input) => ({ input, canonical: canonical(input), cid: cidOf(input) }));

  const timestamps = [
    '2026-12-11T21:13:20.123Z',
    '2024-02-29T00:00:00.000Z',
    '2026-12-11T21:13:20Z',
    '2026-12-11T21:13:20.123+00:00',
    '2026-12-11t21:13:20.123z',
    '2025-02-29T00:00:00.000Z',
    '2026-12-31T23:59:60.000Z',
  ].map((input) => ({ input, valid: isTimestamp(input) }));

  const message = rawCid(utf8('ankh test message'));
  const r = root('vector/root');
  const f = key('vector/falcon512');
  const prefix = (alg: Alg) => hex(varint(MULTICODEC[alg]));
  const signatures = [
    {
      alg: 'slh128s',
      multicodecVarintHex: prefix('slh128s'),
      label: 'vector/root',
      key: r.key,
      cid: message,
      context: CONTEXT.record,
      deterministicSig: r.sign(message, CONTEXT.record),
    },
    {
      alg: 'falcon512',
      multicodecVarintHex: prefix('falcon512'),
      label: 'vector/falcon512',
      secretKeyHex: hex(signingSecret('vector/falcon512')),
      key: f.key,
      slot: keySlot(r.identity, f.key),
      cid: message,
      context: CONTEXT.record,
      deterministicSig: f.sign(message, CONTEXT.record),
    },
  ];
  const k = kem('vector');

  const essay = formatAddress(r.identity, K.essay, 'why-ankh');
  const address = (name: string, kind: string, slot: string) => ({
    name,
    valid: true,
    author: r.identity,
    kind,
    slot,
    uri: formatAddress(r.identity, kind, slot),
  });
  const invalid = (name: string, uri: string) => ({ name, valid: false, uri });
  const base = `ankh:${r.identity}`;
  const post = K.post;
  const addresses = [
    address('an essay, its slot a name', K.essay, 'why-ankh'),
    address('a profile: the empty slot', K.profile, ''),
    address('a key record: the slot is the CID that names its key', SIGNING_KEY_KIND, keySlot(r.identity, f.key)),
    address('a nickname: an identity in the slot, whose colons stay as they are', K.nickname, r.identity),
    address('a bookmark of an essay: an address in the slot', K.bookmark, essay),
    address('a slot with a space, a slash and non-ASCII', K.essay, 'a b/é🦀'),
    address('a slot of 512 bytes, in 256 characters', K.essay, 'é'.repeat(256)),
    invalid('four segments: no address has more than three', `${base}/${K.essay}/why-ankh/x`),
    invalid('an address in an address', `${essay}/${r.identity}/${K.essay}/x`),
    invalid('no slot: a regular record\'s URI, not an address', `${base}/${post}`),
    invalid('a kind\'s name instead of its id', `${base}/essay/why-ankh`),
    invalid('a kind in uppercase base32', `${base}/${K.essay.toUpperCase()}/why-ankh`),
    invalid('lowercase hex in an escape', `${base}/${K.essay}/a%2fb`),
    invalid('an unreserved character escaped', `${base}/${K.essay}/%61`),
    invalid('a character that must be escaped, unescaped', `${base}/${K.essay}/a b`),
    invalid('escapes that are not UTF-8', `${base}/${K.essay}/%C3`),
    invalid('a slot of 513 bytes', `${base}/${K.essay}/${'a'.repeat(513)}`),
    invalid('a slot of 514 bytes, in 257 characters', `${base}/${K.essay}/${'%C3%A9'.repeat(257)}`),
    invalid('a signing key as the author', `ankh:${f.key}/${K.essay}/x`),
    invalid('the old <author>:<kind>:<slot> form', `${r.identity}:${K.essay}:x`),
    invalid('the old ankh:// form, with a //', `ankh://${r.identity}/${K.essay}/x`),
    // Well-formed forms a later version may add (02 §5.1): addresses all the same.
    { name: 'a did:web identity with a port and a path, which DIDs write without a /', valid: true, author: WEB_ALICE, kind: K.post, slot: 'nhtbebcwhozq4', uri: formatAddress(WEB_ALICE, K.post, 'nhtbebcwhozq4') },
    { name: 'a kind SHA3-256 made', valid: true, author: r.identity, kind: SHA3_CID, slot: 'x', uri: formatAddress(r.identity, SHA3_CID, 'x') },
    { name: 'a kind of the json codec, which this version doesn\'t support', valid: true, author: r.identity, kind: JSON_CID, slot: 'x', uri: formatAddress(r.identity, JSON_CID, 'x') },
    invalid('a DID method in uppercase', `ankh:did:Web:alice.example/${K.post}/x`),
  ];

  // Regular records' URIs (02 §5.1): an identity and an id.
  const someId = cidOf({ example: 'statement' });
  const recordUri = (name: string, author: string, id: string) => ({ name, valid: true, author, id, uri: formatRecordUri(author, id) });
  const recordUris = [
    recordUri('a regular record: its author and id', r.identity, someId),
    recordUri('a regular record by a did:web identity, whose id SHA3-256 made: well-formed', WEB_ALICE, SHA3_CID),
    invalid('an address: three segments', essay),
    invalid('a signing key as the author', `ankh:${f.key}/${someId}`),
    invalid('an id in uppercase base32', `${base}/${someId.toUpperCase()}`),
    invalid('after an address', `${essay}/${r.identity}/${someId}`),
    invalid('the id alone', `ankh:${someId}`),
  ];

  // Links (02 §5.3): a URI, or a person's DID after `ankh:`, with relays to find it on.
  const link = (name: string, link: string, uri: string, relays: string[] = [], parameters: Record<string, string> = {}) => ({ name, valid: true, link, uri, relays, parameters });
  const relay = 'https://relay.example.com';
  const links = [
    link('an address, with two relays', `${essay}?relay=${relay}&relay=https://ankh.example.org`, essay, [relay, 'https://ankh.example.org']),
    link('a regular record, with none', formatRecordUri(r.identity, someId), formatRecordUri(r.identity, someId)),
    link('a person: their DID is their URI', `${base}?relay=${relay}`, r.identity, [relay]),
    link('an address, with a parameter of a kind\'s own', `${essay}?relay=${relay}&at=1m20s`, essay, [relay], { at: '1m20s' }),
    link('a relay with a path, percent-encoded whole', `${essay}?relay=https%3A%2F%2Fexample.com%2Fankh`, essay, ['https://example.com/ankh']),
    link('relays that aren\'t https base URLs, which are ignored, and one given twice', `${essay}?relay=http://a.example&relay=wss://b.example&relay=https://c.example/&relay=${relay}&relay=${relay}`, essay, [relay]),
    link('five relays: the first four', `${essay}?${[1, 2, 3, 4, 5].map((n) => `relay=https://r${n}.example`).join('&')}`, essay, [1, 2, 3, 4].map((n) => `https://r${n}.example`)),
    link('four relays that are ignored, which don\'t count towards the four', `${essay}?${[1, 2, 3, 4].map((n) => `relay=http://r${n}.example`).join('&')}&relay=${relay}`, essay, [relay]),
    link('a parameter nobody knows, given twice: the first', `${essay}?later=a%2Bb&later=c`, essay, [], { later: 'a+b' }),
    link('a fragment, which is ignored', `${essay}?relay=${relay}#top`, essay, [relay]),
    { name: 'a DID alone, without ankh:', valid: false, link: `${r.identity}?relay=${relay}` },
    { name: 'a kind\'s name instead of its id', valid: false, link: `${base}/essay/why-ankh?relay=${relay}` },
    { name: 'relays, and nothing to find on them', valid: false, link: `ankh:?relay=${relay}` },
  ];

  // CIDs (05 §2): supported, well-formed in forms a later version may add, and malformed.
  const cidCase = (name: string, cid: string) => ({ name, cid, wellFormed: isWellFormedCid(cid), supported: isCid(cid), type: cidType(cid) ?? null });
  const someHash = H(utf8('ankh'));
  const cids = [
    cidCase('a CID of an object: raw, sha2-256', cidOf({ example: 'record' })),
    cidCase('a CID of other bytes: raw, sha2-256', message),
    cidCase('raw, sha3-256', SHA3_CID),
    cidCase('json, sha2-256', JSON_CID),
    cidCase('dag-cbor, sha2-256', 'b' + b32.encode(new Uint8Array([0x01, 0x71, 0x12, 0x20, ...someHash]))),
    cidCase('raw, sha2-512, a function this implementation has no name for', 'b' + b32.encode(new Uint8Array([0x01, 0x55, 0x13, 0x40, ...someHash, ...someHash]))),
    cidCase('raw, sha2-256 truncated to 20 bytes', 'b' + b32.encode(new Uint8Array([0x01, 0x55, 0x12, 0x14, ...someHash.slice(0, 20)]))),
    cidCase('a CIDv0, a bare multihash: malformed', base58.encode(new Uint8Array([0x12, 0x20, ...someHash]))),
    cidCase('base58btc, as Ankh wrote CIDs before: malformed', 'z' + base58.encode(new Uint8Array([0x01, 0x55, 0x12, 0x20, ...someHash]))),
    cidCase('base32 in uppercase: malformed', 'B' + b32.encode(new Uint8Array([0x01, 0x55, 0x12, 0x20, ...someHash])).toUpperCase()),
    cidCase('base32 with padding: malformed', 'b' + b32.encode(new Uint8Array([0x01, 0x55, 0x12, 0x20, ...someHash])) + '======'),
    cidCase('a length the hash doesn\'t have: malformed', 'b' + b32.encode(new Uint8Array([0x01, 0x55, 0x12, 0x21, ...someHash]))),
    cidCase('a codec written in a longer varint than it needs: malformed', 'b' + b32.encode(new Uint8Array([0x01, 0xd5, 0x00, 0x12, 0x20, ...someHash]))),
    cidCase('a hash of 65 bytes: malformed', 'b' + b32.encode(new Uint8Array([0x01, 0x55, 0x12, 0x41, ...someHash, ...someHash, 0]))),
  ];
  // Identities (01 §1): supported, well-formed in forms a later version may add, and malformed.
  const identityCase = (name: string, identity: string) => ({
    name,
    identity,
    wellFormed: isWellFormedIdentity(identity),
    supported: isIdentity(identity),
    ...(isWellFormedIdentity(identity) ? { method: didMethod(identity) } : {}),
  });
  const identities = [
    identityCase('a did:key of an SLH-DSA-SHA2-128s key', r.identity),
    identityCase('a did:web', 'did:web:alice.example'),
    identityCase('a did:web with a port and a path', WEB_ALICE),
    identityCase('a did:plc', 'did:plc:ewvi7nxzyoun6zhxrhs64oiz'),
    identityCase('a did:key of a type this version doesn\'t support (Ed25519), which a later version could make a root, in base58btc as did:key writes it', `did:key:z${base58.encode(new Uint8Array([0xed, 0x01, ...someHash]))}`),
    identityCase('a did:key of a Falcon-512 key: malformed, as longer than 256 characters', `did:key:${f.key}`),
    identityCase('a root key without did:key:, where an identity goes: malformed', r.key),
    identityCase('a method in uppercase: malformed', 'did:Web:alice.example'),
    identityCase('a path: malformed', 'did:web:alice.example/users/alice'),
    identityCase('an empty last segment: malformed', 'did:web:alice.example:'),
    identityCase('257 characters: malformed', `did:web:${'a'.repeat(249)}`),
  ];
  // Keys (05 §4, §5): of the types 05 §4 lists, of types a later version may add, and malformed.
  const keyCase = (name: string, k: string) => ({ name, key: k, wellFormed: isWellFormedKey(k), type: keyTypeName(k) ?? null });
  const keys = [
    keyCase('a Falcon-512 key', f.key),
    keyCase('an ML-DSA-44 key, mldsa-44-pub, a type this version doesn\'t support', MLDSA_KEY),
    keyCase('an Ed25519 key, a type this version doesn\'t support, in base58btc as did:key writes it after its prefix', `z${base58.encode(new Uint8Array([0xed, 0x01, ...someHash]))}`),
    keyCase('an Ed25519 key in base64url, the other multibase allowed', `u${b64u.encode(new Uint8Array([0xed, 0x01, ...someHash]))}`),
    keyCase('a file\'s secret, a ChaCha20-Poly1305 key', secretOf('cat.webp')),
    keyCase('a ChaCha20-Poly1305 key of 31 bytes: malformed', `u${b64u.encode(new Uint8Array([0x80, 0xc0, 0x02, ...someHash.slice(1)]))}`),
    keyCase('a code and no key: malformed', `u${b64u.encode(new Uint8Array([0xed, 0x01]))}`),
    keyCase('an SLH-DSA-SHA2-128s key of 31 bytes: malformed', `u${b64u.encode(new Uint8Array([0xa0, 0x24, ...someHash.slice(1)]))}`),
    keyCase('an SLH-DSA-SHA2-128s key in base58btc, not as did:key writes it after its prefix: malformed', `z${base58.encode(new Uint8Array([0xa0, 0x24, ...someHash]))}`),
    keyCase('a key in base32: malformed', `b${b32.encode(new Uint8Array([0xa0, 0x24, ...someHash]))}`),
    keyCase('an identity, a did:key, where a key goes: malformed', r.identity),
  ];

  // The one URL of each query (08 §1), as the query string after `/query?`.
  const queryUrl = (name: string, query: unknown, after?: string) => ({ name, valid: true, query, ...(after ? { after } : {}), target: queryTarget('/query', query, after) });
  const badUrl = (name: string, search: string) => ({ name, valid: false, search });
  const topics = { where: { kind: post, 'body.topics': 'ankh' }, limit: 20 };
  const queryUrls = [
    queryUrl('members sorted, no whitespace, and only unreserved characters left as they are', topics),
    queryUrl('a record by id, any version', { where: { id: cidOf({ example: 'record' }) }, versions: 'all' }),
    queryUrl('an address: the slot is itself an address, so its colons and slashes are escaped', { where: { author: r.identity, kind: K.bookmark, slot: essay } }),
    queryUrl('non-ASCII text and a space', { where: { $text: 'café 🦀' } }),
    queryUrl('the next page', topics, 'c2FtcGxl'),
    queryUrl('a descending sort, whose -1 is the one negative number allowed', { ...topics, sort: { published: -1 } }),
    badUrl('members out of order', `q=${percentEncode(`{"where":{"kind":"${post}","body.topics":"ankh"},"limit":20}`)}`),
    badUrl('whitespace outside strings', `q=${percentEncode(`{"limit": 20,"where":{"body.topics":"ankh","kind":"${post}"}}`)}`),
    badUrl('a colon left unescaped', `q=${percentEncode(canonical(topics)).replaceAll('%3A', ':')}`),
    badUrl('lowercase hex in an escape', `q=${percentEncode(canonical(topics)).replaceAll('%7B', '%7b')}`),
    badUrl('an unreserved character escaped', `q=${percentEncode(canonical(topics)).replace('limit', '%6Cimit')}`),
    badUrl('a space as +', `q=${percentEncode(canonical({ where: { $text: 'a b' } })).replace('%20', '+')}`),
    badUrl('after before q', `after=c2FtcGxl&q=${percentEncode(canonical(topics))}`),
    badUrl('another parameter', `q=${percentEncode(canonical(topics))}&limit=5`),
  ];
  // Queries as the body of a POST, in any form, and the one URL each has (08 §1).
  const queryBody = (name: string, body: string) => {
    try {
      return { name, valid: true, body, target: queryTarget('/query', parseQueryJson(body)) };
    } catch (e) {
      return { name, valid: false, body, reason: (e as Error).message.replace(/^invalid: /, '') };
    }
  };
  const queryBodies = [
    queryBody('without spaces', JSON.stringify(topics)),
    queryBody('the same in another order, with spaces: the same URL', `{ "limit": 20, "where": { "body.topics": "ankh", "kind": "${post}" } }`),
    queryBody('a descending sort', JSON.stringify({ ...topics, sort: { published: -1 } })),
    queryBody('not JSON', '{'),
    queryBody('a member twice', '{"where":{},"where":{"author":"x"}}'),
    queryBody('a member twice, once with an escape', '{"where":{},"\\u0077here":{"author":"x"}}'),
    queryBody('a lone surrogate in a member\'s name', '{"where":{},"accept":{"\\ud800":["x"]}}'),
    queryBody('a lone surrogate in the name of what to sort by', '{"where":{},"sort":{"\\ud800":-1}}'),
    queryBody('a fraction', '{"where":{},"limit":1.5}'),
    queryBody('a negative number outside sort', '{"where":{},"limit":-1}'),
    queryBody('a negative number in sort other than -1', '{"where":{},"sort":{"published":-2}}'),
  ];
  // Real ids, some of which end a piece (08 §11.1).
  const cut: string[] = [];
  const uncut: string[] = [];
  for (let i = 0; cut.length < 3 || uncut.length < 5; i++) {
    const id = rawCid(utf8('fingerprint ' + i));
    if (endsPiece(id)) cut.push(id);
    else if (uncut.length < 5) uncut.push(id);
  }
  const fingerprints = [
    { name: 'one id', ids: [uncut[0]!] },
    { name: 'none that ends a piece', ids: uncut.slice(0, 3) },
    { name: 'one that ends a piece, among others', ids: [uncut[0]!, uncut[1]!, cut[0]!, uncut[2]!] },
    { name: 'the last ends a piece, so nothing is left', ids: [uncut[0]!, cut[0]!] },
    { name: 'pieces of one id', ids: cut.slice(0, 3) },
    { name: 'several pieces', ids: [uncut[0]!, cut[0]!, uncut[1]!, uncut[2]!, cut[1]!, cut[2]!, uncut[3]!, uncut[4]!] },
  ].map((x) => ({ ...x, fingerprint: fingerprint(x.ids.map((id) => ({ id, updated: '' }))) }));
  return {
    description:
      'Canonical form, timestamps, keys, the slots of key records issuing them, signatures with fixed randomness, one with the private key that made it, an identity, addresses, and with an identity and a kind of forms a later version may add, regular records\' URIs (01, 02), CIDs, identities and keys, each well-formed or not, and if so supported or not, with its type of CID, DID method or type of key (05 §2, §4, 05 §5, 01 §1), query URLs, and queries as bodies in any form, with the one URL each has (08 §1), and fingerprints of ids in order (08 §11.1).',
    seedDerivation: 'seed(label, n) = first n bytes of SHA-256("<label>:0") || SHA-256("<label>:1") ...; keys use label "<alg>/<label>"',
    canonical: canonicalCases,
    timestamps,
    signatures,
    kem: { label: 'vector', multicodecVarintHex: prefix('mlkem768'), key: k.key },
    identity: {
      identity: r.identity,
      publicKeyHex: hex(parseKey(r.key, 'root').publicKey),
    },
    addresses,
    recordUris,
    links,
    cids,
    identities,
    keys,
    queryUrls: queryUrls,
    queryBodies,
    fingerprints,
  };
}

/** Definitions and their ids (03), and definitions that aren't valid, with why (03 §8.2). */
function kindVectors() {
  const route: Definition = {
    name: 'route',
    slot: { type: 'string', min: 1, max: 128 },
    body: {
      type: 'object',
      fields: {
        title: { type: 'string', max: 200, index: ['prefix', 'text'] },
        region: { type: 'string', max: 64, index: ['exact'] },
        distanceM: { type: 'integer', index: ['exact', 'sort'] },
        elevationM: { type: 'array', of: { type: 'integer' } },
        content: { type: 'string', index: ['text'] },
      },
      required: ['title'],
    },
  };
  const place: Definition = {
    name: 'place',
    body: {
      type: 'object',
      fields: { title: { type: 'string', max: 200, index: ['prefix', 'text'] }, geohash: { type: 'string', max: 12, index: ['exact', 'geo'] } },
      required: ['geohash'],
    },
  };
  const valid = [
    ...Object.entries(ALL_DEFINITIONS).map(([name, d]) => ({ name: `${name} (the spec's)`, definition: d })),
    { name: 'route (the spec\'s example, 03 §7)', definition: route },
    { name: 'place: a mode no document defines yet, geo, which stores leave out', definition: place },
    {
      name: 'presence: not stored, only passed to live subscribers (publish pass)',
      definition: { name: 'presence', publish: 'pass', expires: 'required', maxLifetime: 300, body: { type: 'object', fields: { status: { type: 'string', values: ['online', 'away'] } } } } as Definition,
    },
    {
      name: 'badge: addressable, never deleted (deleters empty)',
      definition: { name: 'badge', slot: { type: 'string', pattern: '[a-z0-9]+(-[a-z0-9]+)*' }, deleters: [], body: { type: 'object', fields: { title: { type: 'string', max: 128 } } } } as Definition,
    },
    {
      name: 'invoice: read and deleted by its author and whom it is to (readers, deleters)',
      definition: { name: 'invoice', readers: ['author', 'body.to'], deleters: ['author', 'body.to'], body: { type: 'object', fields: { to: { type: 'array', of: { type: 'identity' }, min: 1, max: 16, unique: true, index: ['exact'] }, amount: { type: 'integer' } }, required: ['to', 'amount'] } } as Definition,
    },
    ...VECTOR_KINDS.filter((n) => !(n in ALL_DEFINITIONS)).map((n) => ({ name: `${n} (the vectors')`, definition: VECTOR_DEFINITIONS[n] })),
  ].map((v) => ({ ...v, id: kindOf(v.definition), indexes: Object.fromEntries([...checkDefinition(v.definition)].map(([path, modes]) => [`body.${path}`, modes])) }));

  /** A regular kind of these fields, the body's own members, if any, and the definition's others. */
  const regular = (fields: Record<string, unknown>, { required, requiredAny, open, ...more }: Record<string, unknown> = {}) => ({
    name: 'example',
    body: { type: 'object', fields, ...(required === undefined ? {} : { required }), ...(requiredAny === undefined ? {} : { requiredAny }), ...(open === undefined ? {} : { open }) },
    ...more,
  });
  const addressable = (fields: Record<string, unknown>, slot: Record<string, unknown>, more: Record<string, unknown> = {}) => ({ ...regular(fields, more), slot });
  const many = Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`f${i}`, { type: 'string', index: ['exact'] }]));
  const invalid = [
    { name: 'no body', definition: { name: 'example' } },
    { name: 'a body that isn\'t an object', definition: { name: 'example', body: { type: 'map', of: { type: 'string' } } } },
    { name: 'fields outside the body', definition: { name: 'example', fields: {}, body: { type: 'object', fields: {} } } },
    { name: 'a name with an uppercase letter', definition: { ...regular({}), name: 'Example' } },
    { name: 'a name with two hyphens in a row', definition: { ...regular({}), name: 'two--words' } },
    { name: 'an unknown member', definition: regular({}, { title: 'Example' }) },
    { name: 'a slot of a type a slot can\'t hold', definition: { name: 'example', slot: { type: 'integer' }, body: { type: 'object', fields: {} } } },
    { name: 'an unknown type', definition: regular({ f: { type: 'float' } }) },
    { name: 'a member its type doesn\'t take: max on a boolean', definition: regular({ f: { type: 'boolean', max: 1 } }) },
    { name: 'values on an integer', definition: regular({ f: { type: 'integer', values: ['1'] } }) },
    { name: 'min greater than max', definition: regular({ f: { type: 'string', min: 3, max: 2 } }) },
    { name: 'an array without of', definition: regular({ f: { type: 'array' } }) },
    { name: 'a ref to a type not in types', definition: regular({ f: { type: 'ref', to: 'node' } }) },
    { name: 'a named type that is only a ref', definition: regular({}, { types: { a: { type: 'ref', to: 'a' } } }) },
    { name: 'required naming a field not in fields', definition: regular({ a: { type: 'string' } }, { required: ['b'] }) },
    { name: 'an object type\'s required naming a member not in its fields', definition: regular({ o: { type: 'object', fields: {}, required: ['a'] } }) },
    { name: 'requiredAny naming a field not in fields', definition: regular({ a: { type: 'string' } }, { requiredAny: [['a', 'b']] }) },
    { name: 'requiredAny with a group of one, which required is for', definition: regular({ a: { type: 'string' } }, { requiredAny: [['a']] }) },
    { name: 'scope naming a field that isn\'t a string, a url or an array', definition: regular({ n: { type: 'integer' } }, { scope: ['body.n'] }) },
    { name: 'scope naming an array of strings', definition: regular({ a: { type: 'array', of: { type: 'string' } } }, { scope: ['body.a'] }) },
    { name: 'scope naming a field without body.', definition: regular({ relay: { type: 'url' } }, { scope: ['relay'] }) },
    { name: 'scope naming the slot in a regular kind', definition: regular({}, { scope: ['slot'] }) },
    { name: 'from naming a field without body.', definition: addressable({ a: { type: 'string' } }, { type: 'cid', from: ['a'] }) },
    { name: 'from naming a field not in fields', definition: addressable({ a: { type: 'string' } }, { type: 'cid', from: ['author', 'body.b'] }) },
    { name: 'from naming the slot itself', definition: addressable({}, { type: 'cid', from: ['slot'] }) },
    { name: 'a role that isn\'t in an array', definition: regular({ k: { type: 'key', role: 'signing' } }) },
    { name: 'expires optional, the default', definition: regular({}, { expires: 'optional' }) },
    { name: 'publish store, the default', definition: regular({}, { publish: 'store' }) },
    { name: 'deleters that are the author alone, the default', definition: regular({}, { deleters: ['author'] }) },
    { name: 'types that are empty', definition: regular({}, { types: {} }) },
    { name: 'scope that is empty', definition: regular({}, { scope: [] }) },
    { name: 'required that is empty', definition: regular({}, { required: [] }) },
    { name: 'open false, the default', definition: regular({}, { open: false }) },
    { name: 'unique false, the default', definition: regular({ a: { type: 'array', of: { type: 'string' }, unique: false } }) },
    { name: 'ratchet false, the default', definition: addressable({ s: { type: 'string', values: ['a', 'b'], ratchet: false } }, { type: 'string' }) },
    { name: 'min 0, the default', definition: regular({ s: { type: 'string', min: 0 } }) },
    { name: 'an integer of at most 2^53 - 1, the default', definition: regular({ n: { type: 'integer', max: Number.MAX_SAFE_INTEGER } }) },
    { name: 'a default in a named type', definition: regular({ r: { type: 'ref', to: 't' } }, { types: { t: { type: 'integer', min: 0 } } }) },
    { name: 'space, which definitions no longer have', definition: regular({}, { space: 'optional' }) },
    { name: 'maxLifetime with expires forbidden', definition: regular({}, { expires: 'forbidden', maxLifetime: 60 }) },
    { name: 'editable, which definitions no longer have', definition: { name: 'example', slot: { type: 'string' }, editable: false, body: { type: 'object', fields: {} } } },
    { name: 'publish that isn\'t store, pass or refuse', definition: regular({}, { publish: 'no' }) },
    { name: 'store, which publish replaced', definition: regular({}, { store: false }) },
    { name: 'exact on an object', definition: regular({ o: { type: 'object', fields: {}, index: ['exact'] } }) },
    { name: 'exact on an array of arrays', definition: regular({ a: { type: 'array', of: { type: 'array', of: { type: 'string' } }, index: ['exact'] } }) },
    { name: 'exact on base64url', definition: regular({ b: { type: 'base64url', index: ['exact'] } }) },
    { name: 'text on an integer', definition: regular({ n: { type: 'integer', index: ['text'] } }) },
    { name: 'sort on an array, which holds several values', definition: regular({ a: { type: 'array', of: { type: 'integer' }, index: ['sort'] } }) },
    { name: 'sort on a field of the objects in an array', definition: regular({ a: { type: 'array', of: { type: 'object', fields: { n: { type: 'integer', index: ['sort'] } } } } }) },
    { name: 'sort on a boolean', definition: regular({ b: { type: 'boolean', index: ['sort'] } }) },
    { name: 'a mode that isn\'t a lowercase word', definition: regular({ s: { type: 'string', index: ['Geo'] } }) },
    { name: 'a mode twice', definition: regular({ s: { type: 'string', index: ['text', 'text'] } }) },
    { name: 'index on an array\'s of', definition: regular({ a: { type: 'array', of: { type: 'string', index: ['exact'] } } }) },
    { name: 'index inside a map, which paths don\'t reach', definition: regular({ m: { type: 'map', of: { type: 'object', fields: { a: { type: 'string', index: ['exact'] } } } } }) },
    { name: 'index on a named type', definition: regular({ r: { type: 'ref', to: 't' } }, { types: { t: { type: 'string', index: ['exact'] } } }) },
    { name: 'index on a slot', definition: { name: 'example', slot: { type: 'string', index: ['exact'] }, body: { type: 'object', fields: {} } } },
    { name: '33 indexed paths', definition: regular(many) },
    { name: 'a pattern on a type that isn\'t a string', definition: regular({ u: { type: 'url', pattern: 'https://.*' } }) },
    { name: 'a pattern with \\d, which isn\'t an I-Regexp', definition: regular({ s: { type: 'string', pattern: '\\d+' } }) },
    { name: 'a pattern with a range quantifier inside another', definition: regular({ s: { type: 'string', pattern: '([0-9]{3}-){2}' } }) },
    { name: 'a pattern of more than 256 atoms, written out', definition: regular({ s: { type: 'string', pattern: '[a-z]{1,128}-[a-z]{1,128}' } }) },
    { name: 'a pattern of [^]', definition: regular({ s: { type: 'string', pattern: '[^]' } }) },
    { name: 'a slot whose pattern doesn\'t parse', definition: { name: 'example', slot: { type: 'string', pattern: '(a' }, body: { type: 'object', fields: {} } } },
    { name: 'exact on a filter, which isn\'t a scalar', definition: regular({ f: { type: 'filter', index: ['exact'] } }) },
    { name: 'open on a string', definition: regular({ s: { type: 'string', open: true } }) },
    { name: 'open on a map, which always is', definition: regular({ m: { type: 'map', of: { type: 'string' }, open: true } }) },
    { name: 'open that isn\'t a boolean', definition: regular({}, { open: 'no' }) },
    { name: 'a union without variants', definition: regular({ u: { type: 'union' } }) },
    { name: 'a union with no variants', definition: regular({ u: { type: 'union', variants: {} } }) },
    { name: 'a union with a variant that isn\'t an object', definition: regular({ u: { type: 'union', variants: { n: { type: 'integer' } } } }) },
    { name: 'a union with a variant that has a field variant', definition: regular({ u: { type: 'union', variants: { a: { type: 'object', fields: { variant: { type: 'string' } } } } } }) },
    { name: 'index on a variant', definition: regular({ u: { type: 'union', variants: { n: { type: 'object', fields: {}, index: ['exact'] } } } }) },
    { name: 'tag, as a union\'s member is always variant', definition: regular({ u: { type: 'union', tag: 'type', variants: { a: { type: 'object', fields: {} } } } }) },
    { name: 'sort on a union that is an array\'s of', definition: regular({ a: { type: 'array', of: { type: 'union', index: ['sort'], variants: { x: { type: 'object', fields: {} } } } } }) },
    {
      name: 'a path indexed in one variant and not in another',
      definition: regular({ u: { type: 'union', variants: { a: { type: 'object', fields: { url: { type: 'url', index: ['exact'] } } }, b: { type: 'object', fields: { url: { type: 'url' } } } } } }),
    },
    {
      name: 'a path sorted as an integer in one variant and as a string in another',
      definition: regular({ u: { type: 'union', variants: { a: { type: 'object', fields: { n: { type: 'integer', index: ['sort'] } } }, b: { type: 'object', fields: { n: { type: 'string', index: ['sort'] } } } } } }),
    },
    // Encrypted fields (03 §5).
    { name: 'encrypted in an array', definition: regular({ key: { type: 'cid' }, x: { type: 'array', of: { type: 'encrypted', key: 'body.key', of: { type: 'string' } } } }, { required: ['key'] }) },
    { name: 'encrypted without key', definition: regular({ x: { type: 'encrypted', of: { type: 'string' } } }) },
    { name: 'encrypted whose key isn\'t required', definition: regular({ key: { type: 'cid' }, x: { type: 'encrypted', key: 'body.key', of: { type: 'string' } } }) },
    { name: 'encrypted without of', definition: regular({ key: { type: 'cid' }, x: { type: 'encrypted', key: 'body.key' } }, { required: ['key'] }) },
    { name: 'an index in what\'s encrypted', definition: regular({ key: { type: 'cid' }, x: { type: 'encrypted', key: 'body.key', of: { type: 'string', index: ['exact'] } } }, { required: ['key'] }) },
    { name: 'encrypted in a kind with key null', definition: regular({ key: { type: 'cid' }, x: { type: 'encrypted', key: 'body.key', of: { type: 'string' } } }, { key: 'null', deleters: [], required: ['key'] }) },
    // Sealed fields (03 §5).
    { name: 'sealed without key', definition: regular({ to: { type: 'identity' }, x: { type: 'sealed', to: 'body.to' } }, { required: ['to'] }) },
    { name: 'sealed to a field that isn\'t required', definition: regular({ to: { type: 'identity' }, key: { type: 'cid' }, x: { type: 'sealed', to: 'body.to', key: 'body.key' } }, { required: ['key'] }) },
    { name: 'sealed to a field that isn\'t an identity', definition: regular({ to: { type: 'string' }, key: { type: 'cid' }, x: { type: 'sealed', to: 'body.to', key: 'body.key' } }, { required: ['to', 'key'] }) },
    { name: 'sealed to a field named without body.', definition: regular({ to: { type: 'identity' }, key: { type: 'cid' }, x: { type: 'sealed', to: 'to', key: 'key' } }, { required: ['to', 'key'] }) },
    { name: 'sealed in an array', definition: regular({ to: { type: 'identity' }, key: { type: 'cid' }, x: { type: 'array', of: { type: 'sealed', to: 'body.to', key: 'body.key' } } }, { required: ['to', 'key'] }) },
    // By nobody (02 §6), readers (08 §12) and deleters (04 §5).
    { name: 'key null in an addressable kind', definition: { name: 'example', slot: { type: 'string' }, key: 'null', deleters: [], body: { type: 'object', fields: {} } } },
    { name: 'key null without deleters', definition: regular({}, { key: 'null' }) },
    { name: 'key null with a scope', definition: regular({ relay: { type: 'url' } }, { key: 'null', deleters: [], scope: ['body.relay'] }) },
    { name: 'key that isn\'t root or null', definition: regular({}, { key: 'signing', deleters: [] }) },
    { name: 'key root without deleters, so a signing key could delete what it can\'t make', definition: regular({}, { key: 'root' }) },
    { name: 'key root with deleters naming the author', definition: regular({}, { key: 'root', deleters: ['author'] }) },
    { name: 'key root with a scope', definition: regular({ note: { type: 'string' } }, { key: 'root', deleters: [], scope: ['body.note'] }) },
    { name: 'readers naming a field that isn\'t required', definition: regular({ to: { type: 'identity', index: ['exact'] } }, { readers: ['body.to'] }) },
    { name: 'readers naming a field of URLs', definition: regular({ to: { type: 'url', index: ['exact'] } }, { readers: ['body.to'], required: ['to'] }) },
    { name: 'readers naming a field not indexed exact', definition: regular({ to: { type: 'identity' } }, { readers: ['body.to'], required: ['to'] }) },
    { name: 'key null with deleters naming the author', definition: regular({}, { key: 'null', deleters: ['author'] }) },
    { name: 'unlisted naming a field that isn\'t required', definition: regular({ at: { type: 'string', index: ['exact'] } }, { unlisted: 'body.at' }) },
    { name: 'unlisted naming a field not indexed exact', definition: regular({ at: { type: 'string' } }, { unlisted: 'body.at', required: ['at'] }) },
    { name: 'unlisted in a kind with readers', definition: regular({ at: { type: 'string', index: ['exact'] } }, { readers: ['author'], unlisted: 'body.at', required: ['at'] }) },
    { name: 'readers naming no one', definition: regular({}, { readers: [] }) },
    { name: 'deleters naming a field without body.', definition: regular({ to: { type: 'identity' } }, { deleters: ['to'] }) },
    { name: 'deleters naming a string field', definition: regular({ note: { type: 'string' } }, { deleters: ['body.note'] }) },
    { name: 'deleters naming a body field in an addressable kind', definition: { name: 'example', slot: { type: 'string' }, deleters: ['author', 'body.to'], body: { type: 'object', fields: { to: { type: 'identity' } } } } },
    { name: 'deleters naming a slot that isn\'t an identity', definition: addressable({}, { type: 'string' }, { deleters: ['author', 'slot'] }) },
    { name: 'readers naming a slot that isn\'t an identity', definition: addressable({}, { type: 'address' }, { readers: ['author', 'slot'] }) },
    // Fields that delete (03 §6.2).
    { name: 'deletes in an addressable kind', definition: { name: 'example', slot: { type: 'string' }, expires: 'forbidden', deleters: [], body: { type: 'object', fields: { id: { type: 'id', deletes: true } } } } },
    { name: 'deletes without deleters []', definition: regular({ id: { type: 'id', deletes: true } }, { expires: 'forbidden' }) },
    { name: 'deletes without expires forbidden', definition: regular({ id: { type: 'id', deletes: true } }, { deleters: [] }) },
    { name: 'deletes in a kind that isn\'t stored', definition: regular({ id: { type: 'id', deletes: true } }, { deleters: [], expires: 'forbidden', publish: 'pass' }) },
    { name: 'deletes in a kind with readers', definition: regular({ id: { type: 'id', deletes: true } }, { deleters: [], expires: 'forbidden', readers: ['author'] }) },
    { name: 'deletes on a cid', definition: regular({ id: { type: 'cid', deletes: true } }, { deleters: [], expires: 'forbidden' }) },
    { name: 'deletes on an identity that isn\'t a field or its array\'s elements', definition: regular({ o: { type: 'object', fields: { who: { type: 'identity', deletes: true } } } }, { deleters: [], expires: 'forbidden' }) },
    { name: 'the old boolean deletable', definition: regular({}, { deletable: false }) },
  ].map((c) => {
    try {
      checkDefinition(c.definition);
    } catch (e) {
      return { ...c, reason: (e as Error).message.replace(/^invalid: /, '') };
    }
    throw new Error(`${c.name}: valid`);
  });
  // Patterns (03 §5.1): I-Regexps (RFC 9485) that match whole strings, within Ankh's limits.
  const pattern = (source: string, strings: string[]) => {
    try {
      const p = compilePattern(source);
      return { pattern: source, valid: true, atoms: p.atoms, matches: strings.map((s) => ({ string: s, match: p.matches(s) })) };
    } catch (e) {
      return { pattern: source, valid: false, reason: (e as Error).message.replace(/^invalid: /, '') };
    }
  };
  const patterns = [
    pattern('[a-z0-9]+(-[a-z0-9]+)*', ['why-ankh', 'Why-ankh', 'why-', '']),
    pattern('[0-9a-f]{40}', ['a94a8fe5ccb19ba61c4c0873d391e987982fbbd3', 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd']),
    pattern('b', ['b', 'abc']),
    pattern('a|bc', ['a', 'bc', 'abc']),
    pattern('.', ['x', '🦀', '\n', '\r', '\u2028']),
    pattern('[^a-c]+', ['xyz', 'xbz', '\n']),
    pattern('[-a]+|[a-]', ['-a-', '-']),
    pattern('\\p{Lu}\\p{Ll}+', ['Ånkh', 'ånkh']),
    pattern('\\P{L}+', ['123', 'a1']),
    pattern('\\p{Nd}+', ['٣٤٥', '12']),
    pattern('[\\p{So}\\p{Zs}]+', ['🦀 🦉', '🦀a']),
    pattern('\\.\\*\\+\\?\\(\\)\\[\\]\\{\\}\\|\\\\\\^\\-\\t', ['.*+?()[]{}|\\^-\t']),
    pattern('^a$', ['^a$', 'a']),
    pattern('a{2,3}', ['a', 'aa', 'aaa', 'aaaa']),
    pattern('a{2,}', ['a', 'aa', 'aaaaaaaa']),
    pattern('(a+)+b', ['a'.repeat(5_000), `${'a'.repeat(5_000)}b`]),
    pattern('\\d', []),
    pattern('\\w+', []),
    pattern('\\s', []),
    pattern('[^]', []),
    pattern('[]', []),
    pattern('[a-b-c]', []),
    pattern('[z-a]', []),
    pattern('\\p{IsBasicLatin}', []),
    pattern('(?:a)', []),
    pattern('a{3,2}', []),
    pattern('a{257}', []),
    pattern('.{0,256}a', []),
    pattern('a{256,}', []),
    pattern('(ab|cd){0,65}', []),
    pattern('(.{0,256})'.repeat(2), []),
    pattern('(){300}', []),
    pattern('a{3}b{4}c{248,}', ['aaabbbb' + 'c'.repeat(248), 'aaabbbb' + 'c'.repeat(247)]),
    pattern('.{0,256}', ['', 'x'.repeat(256), 'x'.repeat(257)]),
    pattern('[0-9a-f]{128}', ['0'.repeat(128), '0'.repeat(127)]),
    pattern('(){5}', ['', 'a']),
    pattern('(x){0}', ['', 'x']),
    pattern('(a{2}){3}', []),
    pattern('x'.repeat(257), []),
  ];
  return {
    description:
      'Kind definitions (03): each valid definition with its id, the CID of its canonical form (03 §2), and the paths it indexes with their modes (03 §7); definitions that are invalid (03 §8.2), each with the reason this implementation gives; and patterns (03 §5.1), I-Regexps (RFC 9485) that are and aren\'t allowed, each allowed one with how many atoms it has written out and strings it matches as a whole or doesn\'t, each refused one with the reason.',
    valid,
    invalid,
    patterns,
  };
}

function keyVectors() {
  const heidi = makeIdentity('vector/heidi');
  const id = heidi.identity;

  // Key 0 (phone) is issued, then revoked as compromised, and renewed later by a
  // device that hadn't seen the revocation, which stays current (04 §1). Key 1
  // (laptop) is issued with an until time and renewed. Key 2 (tablet) is issued,
  // and retired by an until time.
  const phone = heidi.issue(0, { at: 0 });
  const laptop = heidi.issue(1, { at: 1_000, until: 7_776_000_000 });
  const tablet = heidi.issue(2, { at: 2_000 });
  const phoneLost = heidi.issue(0, { at: 120_000, edits: phone, revoked: 'compromised' });
  const phoneRenewed = heidi.issue(0, { at: 130_000, edits: phone, until: 7_776_000_000 });
  const laptopRenewed = heidi.issue(1, { at: 7_000_000_000, edits: laptop, until: 14_776_000_000 });
  const tabletRetired = heidi.issue(2, { at: 300_000, edits: tablet, until: 300_000 });
  const ivy = makeIdentity('vector/ivy');
  const ivyKey = ivy.issue(0);
  // Key 4 is a chess app's, limited to notes tagged chess, and go if they like (01 §4.1). Key 3 is never issued.
  const chessAllow = [{ kind: K.note, 'body.topics': { $all: ['chess'], $only: ['chess', 'go'] } }];
  const chessKey = heidi.issue(4, { at: 3_000, allow: chessAllow });
  const chess = heidi.limited(4, chessAllow);
  const chessNote = (ms: number, topics: string[], kind = K.note) => createRecord({ author: id, signer: chess, kind, published: at(ms), body: { content: '1. e4', topics } });
  // A key of a type this version doesn't support, ML-DSA-44, issued all the same (01 §4): what it signs is unsupported.
  const mldsaKeyRecord = createKeyRecord({ root: heidi.root, key: MLDSA_KEY, updated: at(3_500) });
  const mldsa = { key: MLDSA_KEY, sign: () => b64u.encode(new Uint8Array(2420)) };
  // An app and a signer, each with a connection identity of its own for one connection (kinds/connection-message.md#connection-identities).
  const app = makeIdentity('vector/app');
  const appKey = app.issue(0, { at: 700_000 });
  const signer = makeIdentity('vector/signer');
  const signerKey = signer.issue(0, { at: 700_000 });
  const keyRecords = [phone, laptop, tablet, phoneLost, phoneRenewed, laptopRenewed, tabletRetired, ivyKey, chessKey, mldsaKeyRecord, appKey, signerKey];

  /** A regular record, by Heidi with signing key n, or her root. */
  const regular = (n: number | 'root', o: { at: number; body: Body; kind?: string }): AnkhRecord =>
    createRecord({ author: id, signer: n === 'root' ? heidi.root : heidi.signing(n), kind: o.kind ?? K.statement, published: at(o.at), body: o.body });
  /** An addressable record, by Heidi with signing key n, or her root. */
  const addressable = (n: number | 'root', o: { at: number; kind: string; slot: string; body: Body; edits?: AnkhRecord; published?: string; expires?: string }): AnkhRecord =>
    createRecord({
      author: id,
      signer: n === 'root' ? heidi.root : heidi.signing(n),
      kind: o.kind,
      published: o.published ?? o.edits?.published,
      updated: at(o.at),
      slot: o.slot,
      body: o.body,
      ...(o.expires ? { expires: o.expires } : {}),
    });

  /** Teach a store the kinds the vectors use, as a client does with definitions it fetched (07 §4). */
  const teach = (s: Store) => {
    for (const n of VECTOR_KINDS) s.addDefinition(K[n], definitionBytes(VECTOR_DEFINITIONS[n]));
  };

  const slot = 'g243da44qftve';
  const fromLaptop = addressable(1, { at: 180_000, kind: K.essay, slot, body: { title: 'Helo', content: 'Helo from my laptop.', topics: ['ankh'] } });
  const fromTablet = regular(2, { at: 200_000, body: { content: 'Written on the tablet before I retired it.' } });
  const mistaken = regular(1, { at: 360_500, body: { content: 'It is on Thursday.' } });
  const laptopEdit = addressable(1, { at: 200_000, kind: K.essay, slot, edits: fromLaptop, body: { title: 'Hello', content: 'Hello from my laptop.', topics: ['ankh'] } });
  const laptopFork = addressable(1, { at: 190_000, kind: K.essay, slot, edits: fromLaptop, body: { title: 'Helo', content: 'Helo from my laptop.', topics: ['ankh', 'pq'] } });
  const wrongKey = regular(1, { at: 410_000, body: { content: 'Wrong key.' } });
  // Facets (kinds/fields.md#facets): offsets in code points, so the emoji before them counts one.
  const FIATJAF = 'nostr:npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6';
  /** A note on Nostr, by its URI. */
  const NOSTR_NOTE = 'nostr:note1w4rtufgajx5wdn5vyrqzllyhlgtslrxu8sdeqeu7kegjwuqwzx7qlqj5a2';
  const GARGRON = 'https://mastodon.social/users/Gargron';
  const facetedContent = '🚀 Thanks @ivy, @fiatjaf and @Gargron@mastodon.social: ankh.dev/why #Quantum';
  const facetAt = (text: string) => { const i = [...facetedContent.slice(0, facetedContent.indexOf(text))].length; return { start: i, end: i + [...text].length }; };
  const facetedBody: Body = {
    content: facetedContent,
    mentions: [ivy.identity, FIATJAF, GARGRON],
    topics: ['quantum'],
    facets: [
      { ...facetAt('@ivy'), feature: { variant: 'mention', uri: ivy.identity } },
      { ...facetAt('@fiatjaf'), feature: { variant: 'mention', uri: FIATJAF } },
      { ...facetAt('@Gargron@mastodon.social'), feature: { variant: 'mention', uri: GARGRON } },
      { ...facetAt('ankh.dev/why'), feature: { variant: 'link', uri: 'https://ankh.dev/why-ankh-uses-falcon' } },
      { ...facetAt('#Quantum'), feature: { variant: 'topic', topic: 'quantum' } },
    ],
    refs: [
      { uri: FIATJAF, relays: ['wss://relay.example.com'] },
      { uri: GARGRON, protocol: 'activitypub' },
    ],
  };
  const droppedBody: Body = {
    content: 'hi @ivy',
    topics: [],
    facets: [
      { start: 0, end: 2, feature: { variant: 'link', uri: 'https://example.com' } },
      { start: 1, end: 3, feature: { variant: 'link', uri: 'https://example.com' } },
      { start: 3, end: 7, feature: { variant: 'mention', uri: ivy.identity } },
      { start: 5, end: 40, feature: { variant: 'link', uri: 'https://example.com' } },
    ],
  };
  const facetCase = (name: string, body: Body) => ({ name, body, expected: facetsOf(body).map((f) => ({ ...f, text: facetText(body.content as string, f) })) });
  const facetCases = [
    facetCase('all kept: mentions in mentions, a topic in topics, in order and within the text', facetedBody),
    facetCase('one kept: the next overlaps it, the mention isn\'t in mentions, the last ends past the text', droppedBody),
    facetCase('one kept: the other custom emoji isn\'t in emojis', {
      content: ':blobcat: :parrot:',
      emojis: [blobcat],
      facets: [{ start: 0, end: 9, feature: { variant: 'emoji', cid: blobcat.cid } }, { start: 10, end: 18, feature: { variant: 'emoji', cid: cidOf({ file: 'parrot.webp' }) } }],
    }),
    facetCase('none: a topic not in topics', { content: '#ankh', facets: [{ start: 0, end: 5, feature: { variant: 'topic', topic: 'ankh' } }] }),
    facetCase('two in the wrong order: the second starts before the first ends, so is dropped', { content: 'a b', facets: [{ start: 2, end: 3, feature: { variant: 'link', uri: 'https://b.example' } }, { start: 0, end: 1, feature: { variant: 'link', uri: 'https://a.example' } }] }),
    facetCase('styles, alone and beside a link: all kept', { content: 'bold link code', facets: [{ start: 0, end: 4, styles: ['bold'] }, { start: 5, end: 9, styles: ['bold', 'italic'], feature: { variant: 'link', uri: 'https://example.com' } }, { start: 10, end: 14, styles: ['code'] }] }),
    facetCase('a style and a feature kinds/fields.md#facets doesn\'t name: left out, and the rest kept', { content: 'one two three', facets: [{ start: 0, end: 3, styles: ['small-caps', 'bold'], feature: { variant: 'date', on: '2026-12-24' } }, { start: 4, end: 7, styles: ['small-caps'], feature: { variant: 'link', uri: 'https://example.com' } }, { start: 8, end: 13, styles: ['small-caps'] }] }),
    facetCase('a bold topic not in topics: only bold', { content: '#ankh', facets: [{ start: 0, end: 5, styles: ['bold'], feature: { variant: 'topic', topic: 'ankh' } }] }),
    facetCase('none: the first shows nothing, but the second overlaps it all the same', { content: 'abcd', facets: [{ start: 0, end: 3, feature: { variant: 'date' } }, { start: 2, end: 4, feature: { variant: 'link', uri: 'https://example.com' } }] }),
    facetCase('empty: a facet ending where it starts is dropped', { content: 'ab', facets: [{ start: 1, end: 1, feature: { variant: 'link', uri: 'https://example.com' } }] }),
  ];
  const ivyPost = createRecord({ author: ivy.identity, signer: ivy.signing(0), kind: K.post, published: at(), updated: at(), slot: 'dl4h5ttapvxwb', body: { content: 'Hi from Ivy.', topics: ['ankh'] } });
  const ivyPostAddress = formatAddress(ivy.identity, K.post, ivyPost.slot!);
  // A post with 16 bits of work (02 §7), and statements with proofs of some form, signed as they are.
  const worked = createRecord({ author: id, signer: heidi.signing(1), kind: K.post, published: at(404_000), updated: at(404_000), slot: 'p6cqveylwlvmb', bits: { hashwx: 16 }, body: { content: 'Worth 16 bits.' } });
  const proving = regular(1, { at: 404_500, body: { content: 'With a proof of work.' } });
  const proved = (work: unknown) => ({ ...proving, work }) as AnkhRecord;
  // Statements that name the app that made them (02 §2.9).
  const madeWith = (ms: number, client: string) =>
    createRecord({ author: id, signer: heidi.signing(1), kind: K.statement, published: at(ms), client, body: { content: 'Which app made this?' } });
  // Statements that say what they're a copy of (02 §2.10).
  const copyOf = (ms: number, source: string) =>
    createRecord({ author: id, signer: heidi.signing(1), kind: K.statement, published: at(ms), source, body: { content: 'I said this elsewhere first.' } });
  // Statements with a member of no version (02 §8), covered by the id or not.
  const extended = (ms: number, more: Record<string, unknown>, hashed = true) => {
    const { id: was, sig: _s, ...rest } = regular(1, { at: ms, body: { content: 'With another member.' } });
    const all = { ...rest, ...more };
    const recordId = hashed ? cidOf(all) : was;
    return { id: recordId, ...all, sig: heidi.signing(1).sign(recordId, CONTEXT.record) } as AnkhRecord;
  };
  const unknownKind: Definition = { name: 'riddle', body: { type: 'object', fields: { question: { type: 'string' } } } };

  // An app of Heidi's, and two of its releases (kinds/app.md, kinds/app-release.md).
  const lantern = formatAddress(id, K.app, 'lantern');
  const releaseSlot = (version: string) => slotFrom(APP_RELEASE_DEFINITION, { author: id, body: { app: lantern, version } })!;
  const release13 = addressable(1, { at: 402_100, kind: K['app-release'], slot: releaseSlot('1.3.0'), body: releaseBody(lantern, '1.3.0') });
  const release14 = addressable(1, { at: 402_200, kind: K['app-release'], slot: releaseSlot('1.4.0'), body: releaseBody(lantern, '1.4.0') });
  // Two tags of an image of Heidi's (kinds/container-image.md).
  const imageSlot = (name: string, tag: string) => slotFrom(CONTAINER_IMAGE_DEFINITION, { author: id, body: { name, tag } })!;
  const image = (at: number, body: object, slot = imageSlot('lantern', '1.4.0')) => addressable(1, { at, kind: K['container-image'], slot, body: body as Body });
  // A repository of Heidi's, with issues and a pull request by Ivy (kinds/repository.md).
  const ivyWrote = (o: { at: number; kind: string; slot: string; body: Body }) => createRecord({ author: ivy.identity, signer: ivy.signing(0), kind: o.kind, published: at(o.at), updated: at(o.at), slot: o.slot, body: o.body });
  const repository = formatAddress(id, K.repository, 'lantern');
  const ivyIssue = ivyWrote({ at: 402_730, kind: K.issue, slot: 't4m2kqzvwx7ha', body: { repository, title: 'The light goes out when the window is small', content: 'Below 320 pixels, the lantern isn\'t drawn.', topics: ['bug'], mentions: [id] } });
  const ivyWithdrawn = ivyWrote({ at: 402_732, kind: K.issue, slot: 'q2n5yxr7kd3ma', body: { repository, title: 'It doesn\'t start', content: 'It does now.', withdrawn: true } });
  const ivyOpen = ivyWrote({ at: 402_734, kind: K.issue, slot: 'b3x6wq2mzt5fa', body: { repository, title: 'A colder light', content: '' } });
  const pullBody: Body = {
    repository, title: 'Draw the lantern in small windows', content: 'Scales it down to 200 pixels.', branch: 'main', base: gitObject('v1.0.0'), commit: gitObject('small'),
    packs: [{ cid: cidOf({ file: 'small.pack' }), size: 2_418 }], mirrors: ['https://files.example.org/files/{cid}'], mentions: [id],
  };
  const ivyPull = ivyWrote({ at: 402_740, kind: K['pull-request'], slot: 'h6w2rjx5bqk3n', body: pullBody });
  const statusOf = (r: AnkhRecord, body: Body) => ({ kind: K['issue-status'], slot: subjectSlot(uriOf(r)), body: { subject: uriOf(r), repository, ...body } });
  const issueClosed = addressable(1, { at: 402_750, ...statusOf(ivyIssue, { status: 'closed', commit: gitObject('second'), mentions: [ivy.identity] }) });
  const pullMerged = addressable(1, { at: 402_752, ...statusOf(ivyPull, { status: 'merged', commit: gitObject('merge'), topics: ['accessibility'] }) });
  const ivyCloses = ivyWrote({ at: 402_754, ...statusOf(ivyOpen, { status: 'closed' }) });
  const ivyMerges = ivyWrote({ at: 402_756, ...statusOf(ivyIssue, { status: 'merged' }) });
  const ivyPublicPost = formatAddress(ivy.identity, K.post, ivyPost.slot!);
  /** Who runs a relay, whom reports are to (kinds/report.md). */
  const operator = makeIdentity('vector/operator').identity;
  // The app's first message on its connection, sealed to the signer (kinds/connection-message.md#encryption).
  const connectionMessage = connectionVectors().messages[0]!.record;
  // A poll of Heidi's, and a tip of hers to Ivy.
  const poll = regular(1, { at: 403_730, kind: K.poll, body: { content: 'Which signature?', options: ['Falcon-512', 'ML-DSA-44'], end: at(700_000), languages: ['en'] } });
  const preimage = seed('vector/tip/preimage', 32);
  const tip = regular(1, { at: 403_740, kind: K.tip, body: { subject: ivyPostAddress, recipient: ivy.identity, paid: { amount: 21_000_000, currency: 'msat' }, method: 'lightning', transaction: hex(H(preimage)), proof: `https://wallet.example/verify/${hex(H(preimage))}`, content: 'Thanks!', mentions: [ivy.identity] } });
  /** A record of Heidi's at the slot its kind makes from its body. */
  const from = (kind: 'linked-account' | 'account-check' | 'label' | 'poll-vote' | 'rsvp' | 'standing' | 'badge-award' | 'torrent' | 'review', ms: number, body: Body, expires?: string) =>
    addressable(1, { at: ms, kind: K[kind], slot: slotFrom(VECTOR_DEFINITIONS[kind], { author: id, body })!, body, expires });
  /** A record that Heidi encrypts for herself, at a random slot. */
  const toSelf = (ms: number, kind: 'known-accounts' | 'private-bookmark' | 'draft' | 'quick-reactions', slot: string, fields: Record<string, unknown>) =>
    addressable(1, { at: ms, kind: K[kind], slot, body: encryptRecord({ kind: K[kind], body: {} as Record<string, unknown> }, fields, VECTOR_DEFINITIONS[kind], id, kem('vector/heidi').key, () => randomness(kind)).body as Body });
  /** An event of Heidi's (kinds/calendar-event.md). */
  const event = (ms: number, slot: string, body: Body) => addressable(1, { at: ms, kind: K['calendar-event'], slot, body });
  const soup = event(403_750, 'k7wq2mzhx4tna', { title: 'Signatures and soup', content: 'There is **soup**.', start: '2027-01-16T17:00:00.000Z', end: '2027-01-16T20:00:00.000Z', timezone: 'Europe/Zurich', location: 'Town library, Chur', geohash: 'u0qf8bs70', links: [{ url: 'https://heidi.example/soup' }], mentions: [ivy.identity] });
  /** A record of Heidi's at a slot she chose, or a random one. */
  const own = (kind: (typeof VECTOR_KINDS)[number], ms: number, slot: string, body: Body, expires?: string) => addressable(1, { at: ms, kind: K[kind], slot, body, expires });
  // What people listen to, watch and read, sell and give for (kinds/README.md).
  const cover = without(photo, 'variant');
  const sound = { ...mediaFile('snow.ogg', 'audio/ogg', 4_210_688), durationMs: 252_000 };
  const track = own('music-track', 403_800, 'r5mkw3ztq2yha', { title: 'Snow on the line', credits: [{ name: 'Ivy Moss', role: 'artist', uri: ivy.identity }, { name: 'Traditional', role: 'composer' }], audio: sound, image: cover, released: '2026-12-11T00:00:00.000Z', license: 'CC-BY-4.0', topics: ['folk'], mentions: [ivy.identity] });
  const podcast = own('podcast', 403_801, 'above-the-trees', { title: 'Above the trees', image: cover, credits: [{ name: 'Heidi', role: 'host', uri: id }], identifiers: ['https://heidi.example/podcast.xml'], languages: ['en'] });
  const episode = (ms: number, slot: string, body: object) => own('podcast-episode', ms, slot, { podcast: uriOf(podcast), title: 'The last hut', ...body } as Body);
  const badge = own('badge', 403_810, 'first-light', { name: 'First light', summary: 'Was there.', icon: heidiAvatar });
  const stream = (ms: number, slot: string, body: object) => own('live-stream', ms, slot, { title: 'Sunset from the ridge', start: '2027-01-20T15:30:00.000Z', ...body } as Body);
  const sunset = stream(403_820, 'm4xqz7wtk2rna', { liveUntil: '2027-01-20T17:30:00.000Z', streams: [{ url: 'https://live.example/heidi/index.m3u8', type: 'application/vnd.apple.mpegurl' }], viewers: 41 });
  const ISBN = 'urn:isbn:9783161484100';
  const offered = (ms: number, slot: string, body: object) => own('classified-ad', ms, slot, { title: 'Touring skis', type: 'sale', ...body } as Body);
  const roof = own('fundraiser', 403_860, 'a-roof-for-the-hut', { title: 'A roof for the hut', goal: { amount: 1_200_000, currency: 'CHF' }, end: '2027-03-01T00:00:00.000Z', topics: ['mountains'] });
  const { room, locator, message, reaction, wrapToIvy, wrapToHeidi, roomRecord, roomRecordFromIvy } = lunch();
  /** A message of Heidi's in the room. */
  const said = (ms: number, body: Body) => addressable(1, { at: ms, kind: K.message, slot: `m${ms}`, body: { locator, ...body } });
  const cases = [
    {
      name: 'phone note, with topics its kind doesn\'t index: valid, but the key was later revoked as compromised, so only those who had it, or relays that did, show it',
      record: regular(0, { at: 60_000, kind: K.note, body: { content: 'Written before my phone was stolen.', topics: ['ankh'] } }),
    },
    { name: 'laptop essay, addressable: valid', record: fromLaptop },
    { name: 'an edit of the laptop essay (the same published): valid', record: laptopEdit },
    { name: 'another edit of the laptop essay, made without seeing the first and dated before it, so an old version: valid', record: laptopFork },
    {
      name: 'a version that takes in both edits: valid, and current',
      record: addressable(1, { at: 210_000, kind: K.essay, slot, edits: laptopEdit, body: { title: 'Hello', content: 'Hello from my laptop.', topics: ['ankh', 'pq'] } }),
    },
    { name: 'tablet statement, regular: valid; the key was retired, so no warning', record: fromTablet },
    { name: 'deletion of the tablet statement by its id, from the laptop: valid', record: regular(1, { at: 360_000, kind: DELETION_KIND, body: { ids: [fromTablet.id] } }) },
    { name: 'a statement with a mistake: valid', record: mistaken },
    { name: 'a correction, a kind with a field that deletes, naming that statement, which it deletes: valid', record: regular(1, { at: 360_600, kind: K.correction, body: { content: 'It is on Friday.', replaces: mistaken.id } }) },
    { name: 'a correction naming nothing to delete: valid', record: regular(1, { at: 360_700, kind: K.correction, body: { content: 'It is at noon.' } }) },
    { name: 'a deletion naming an identity among its addresses: invalid', record: regular(1, { at: 361_000, kind: DELETION_KIND, body: { addresses: [ivy.identity] } }) },
    { name: 'an erasure of all its author\'s records, signed by the root, dated before any of them: valid', record: regular('root', { at: -1_000, kind: ERASURE_KIND, body: { identity: id } }) },
    { name: 'an erasure signed by a signing key, not the root: invalid', record: regular(1, { at: 361_050, kind: ERASURE_KIND, body: { identity: id } }) },
    { name: 'an erasure of all Ivy\'s records, by another author: invalid', record: regular('root', { at: 361_100, kind: ERASURE_KIND, body: { identity: ivy.identity } }) },
    { name: 'a deletion naming its author among identities: invalid, as only an erasure deletes everything', record: regular(1, { at: 361_200, kind: DELETION_KIND, body: { identities: [id] } }) },
    { name: 'a deletion signed by the root, which its kind doesn\'t say: invalid', record: regular('root', { at: 361_300, kind: DELETION_KIND, body: { ids: [fromTablet.id] } }) },
    { name: 'a deletion naming an address among its ids: invalid', record: regular(1, { at: 361_500, kind: DELETION_KIND, body: { ids: [formatAddress(id, K.essay, slot)] } }) },
    { name: 'a deletion naming nothing: invalid', record: regular(1, { at: 361_600, kind: DELETION_KIND, body: { content: 'Nothing.' } }) },
    { name: 'a deletion naming Ivy\'s post: invalid, since it isn\'t its author\'s', record: regular(1, { at: 361_700, kind: DELETION_KIND, body: { addresses: [ivyPostAddress] } }) },
    {
      name: 'a deletion of a key record\'s address: invalid',
      record: regular(1, { at: 362_000, kind: DELETION_KIND, body: { addresses: [formatAddress(id, SIGNING_KEY_KIND, phone.slot!)] } }),
    },
    {
      name: 'profile, from the laptop: valid',
      record: addressable(1, { at: 400_000, kind: K.profile, slot: '', body: {
          name: 'Heidi',
          avatar: heidiAvatar,
          content: 'Testing #Ankh.',
          topics: ['ankh'],
          facets: [{ start: 8, end: 13, feature: { variant: 'topic', topic: 'ankh' } }],
          links: [{ url: 'https://heidi.example', title: 'Notes' }, { url: 'https://git.example/heidi' }],
          account: 'acct:heidi@heidi.example',
          location: 'Zürich',
        },
      }),
    },
    { name: 'a repost with a field its kind doesn\'t name: invalid', record: addressable(1, { at: 401_000, kind: K.repost, slot: subjectSlot(ivy.identity), body: { subject: ivy.identity, about: 'Testing Ankh.' } }) },
    {
      name: 'a profile whose avatar is a URL rather than an image: invalid',
      record: addressable(1, { at: 401_500, kind: K.profile, slot: '', body: { name: 'Heidi', avatar: 'https://heidi.example/avatar.jpg' } as unknown as Body }),
    },
    { name: 'a profile whose avatar is of 131,073 bytes: invalid, though a post\'s image could be', record: addressable(1, { at: 401_550, kind: K.profile, slot: '', body: { name: 'Heidi', avatar: { ...heidiAvatar, size: 131_073 } } }) },
    { name: 'a profile with a link to no absolute URL: invalid', record: addressable(1, { at: 401_600, kind: K.profile, slot: '', body: { name: 'Heidi', links: [{ url: 'heidi.example' }] } }) },
    {
      name: 'payment methods, a Lightning address first, then a silent-payment address and a Monero one: valid',
      record: addressable(1, { at: 401_700, kind: K['payment-methods'], slot: '', body: { methods: [
        'lightning:heidi@getalby.com',
        'bitcoin:sp1qqgste7k9hx0qftg6qmwlkqtwuy6cycyavzmzj85c6qdfhjdpdjtdgqjuexzk6murw56suy3e0rd2cgqvycxttddwsvgxe2usfpxumr70xc9pkqwv',
        'monero:4AdUndXHHZ6cfufTMvppY6JwXNouMBzSkbLYfpAV5Usx3skxNgYeYTRj5UzqtReoS44qo9mtmXCqY45DJ852K5Jv2684Rge',
      ] } }),
    },
    { name: 'payment methods with a Lightning address that is no URI: invalid', record: addressable(1, { at: 401_800, kind: K['payment-methods'], slot: '', body: { methods: ['heidi@getalby.com'] } }) },
    { name: 'payment methods with none: invalid', record: addressable(1, { at: 401_900, kind: K['payment-methods'], slot: '', body: { methods: [] } }) },
    { name: 'a site, its manifest in sites.json, at the slot "": valid', record: addressable(1, { at: 401_910, kind: K.site, slot: '', body: siteBody }) },
    { name: 'a site by name, copied from another site, with where its source is: valid', record: addressable(1, { at: 401_920, kind: K.site, slot: 'my-notes', body: { ...siteBody, summary: 'What I learn', source: 'https://git.example/notes', copiedFrom: 'https://ivy.example' } }) },
    { name: 'a site whose name has a capital: invalid', record: addressable(1, { at: 401_930, kind: K.site, slot: 'Notes', body: siteBody }) },
    { name: 'a site that gives only its manifest\'s CID: invalid, as it needs a size too', record: addressable(1, { at: 401_940, kind: K.site, slot: 'notes', body: { ...siteBody, manifest: { cid: siteBody.manifest.cid } } }) },
    { name: 'an app, with what it\'s made for and which kinds it opens: valid', record: addressable(1, { at: 402_010, kind: K.app, slot: 'lantern', body: appBody }) },
    { name: 'an app whose slot is empty: invalid', record: addressable(1, { at: 402_020, kind: K.app, slot: '', body: appBody }) },
    { name: 'an app with a build that says no type: invalid', record: addressable(1, { at: 402_030, kind: K.app, slot: 'torch', body: { ...appBody, builds: [{ os: 'linux' }] } }) },
    { name: 'a release of the app, its slot made from the app and version: valid', record: release14 },
    { name: 'the release before it, edited after it came out, which keeps its place in time: valid', record: addressable(1, { at: 402_300, kind: K['app-release'], slot: releaseSlot('1.3.0'), body: { ...releaseBody(lantern, '1.3.0'), state: 'withdrawn', content: 'Withdrawn: it loses drafts.' }, edits: release13 }) },
    { name: 'the withdrawn release again, without its state: valid, but the withdrawn version stays current', record: addressable(1, { at: 402_350, kind: K['app-release'], slot: releaseSlot('1.3.0'), body: releaseBody(lantern, '1.3.0'), edits: release13 }) },
    { name: 'a release at the slot of another version: invalid', record: addressable(1, { at: 402_400, kind: K['app-release'], slot: releaseSlot('1.4.0'), body: releaseBody(lantern, '1.5.0') }) },
    { name: 'a release without files: invalid', record: addressable(1, { at: 402_500, kind: K['app-release'], slot: releaseSlot('1.5.0'), body: { ...releaseBody(lantern, '1.5.0'), files: [] } }) },
    { name: 'a release that names a processor as others do, with a hyphen: invalid', record: addressable(1, { at: 402_600, kind: K['app-release'], slot: releaseSlot('1.5.0'), body: { ...releaseBody(lantern, '1.5.0'), files: [{ ...releaseBody(lantern, '1.5.0').files[0]!, arches: ['arm64-v8a'] }] } }) },
    { name: 'a container image, its manifest in containers.json, at the slot made from its name and tag: valid', record: image(402_650, imageBody('1.4.0')) },
    { name: 'the same image by another tag: valid', record: image(402_652, imageBody('latest'), imageSlot('lantern', 'latest')) },
    { name: 'a container image at the slot of another tag: invalid', record: image(402_654, imageBody('1.5.0')) },
    { name: 'a container image whose name has a capital: invalid', record: image(402_656, { ...imageBody('1.4.0'), name: 'Lantern' }, imageSlot('Lantern', '1.4.0')) },
    { name: 'a container image whose tag starts with a hyphen: invalid', record: image(402_658, imageBody('-x'), imageSlot('lantern', '-x')) },
    { name: 'a container image that doesn\'t say its manifest\'s type: invalid', record: image(402_660, { ...imageBody('1.4.0'), manifest: without(imageBody('1.4.0').manifest, 'type') }) },
    { name: 'a repository, with where else to clone it: valid', record: addressable(1, { at: 402_700, kind: K.repository, slot: 'lantern', body: { name: 'Lantern', summary: 'Read and write posts, by a warm light.', topics: ['social', 'typescript'], license: 'AGPL-3.0-or-later', clone: ['https://git.example/lantern.git'], firstCommit: gitObject('first') } }) },
    { name: 'a repository whose slot has a capital: invalid', record: addressable(1, { at: 402_702, kind: K.repository, slot: 'Lantern', body: { name: 'Lantern' } }) },
    { name: 'a repository\'s state, its manifest in git.json: valid', record: addressable(1, { at: 402_710, kind: K['repository-state'], slot: 'lantern', body: repositoryStateBody }) },
    { name: 'a repository\'s state that shortens its commit: invalid', record: addressable(1, { at: 402_712, kind: K['repository-state'], slot: 'lantern', body: { ...repositoryStateBody, commit: gitObject('second').slice(0, 7) } }) },
    { name: 'a repository\'s state with no mirrors: invalid', record: addressable(1, { at: 402_714, kind: K['repository-state'], slot: 'lantern', body: without(repositoryStateBody, 'mirrors') as Body }) },
    { name: 'an issue of the repository, by Ivy: valid', record: ivyIssue },
    { name: 'an issue its author withdrew: valid', record: ivyWithdrawn },
    { name: 'an issue that says it all in its title: valid', record: ivyOpen },
    { name: 'an issue that doesn\'t say of which repository: invalid', record: ivyWrote({ at: 402_736, kind: K.issue, slot: 'c4y7xr3nau6gb', body: { title: 'Help', content: '' } }) },
    { name: 'a pull request with its commits in a pack: valid', record: ivyPull },
    { name: 'a pull request that doesn\'t say where its commits begin: invalid', record: ivyWrote({ at: 402_742, kind: K['pull-request'], slot: 'd5z2ys4obv7hc', body: without(pullBody, 'base') as Body }) },
    { name: 'that the issue is closed, by the repository\'s author: valid', record: issueClosed },
    { name: 'that the pull request was merged: valid', record: pullMerged },
    { name: 'that an issue is closed, by Ivy, whose repository it isn\'t: valid, but clients ignore it', record: ivyCloses },
    { name: 'that the issue was merged, by Ivy: valid, but clients ignore it', record: ivyMerges },
    { name: 'a status at the slot of another issue: invalid', record: addressable(1, { at: 402_758, ...statusOf(ivyOpen, { status: 'closed' }), slot: issueClosed.slot! }) },
    { name: 'a status that isn\'t one: invalid', record: addressable(1, { at: 402_760, ...statusOf(ivyOpen, { status: 'done' }) }) },
    { name: 'a site with no mirrors: invalid', record: addressable(1, { at: 401_950, kind: K.site, slot: 'notes', body: { ...siteBody, mirrors: [] } }) },
    { name: 'a site whose mirror has nowhere to put a hash: invalid', record: addressable(1, { at: 401_952, kind: K.site, slot: 'notes', body: { ...siteBody, mirrors: ['https://blossom.example'] } }) },
    { name: 'an account that signed, on Ethereum (accounts.json checks more): valid', record: from('linked-account', 401_951, { subject: KEY_ACCOUNTS.ethereum.subject, proof: { ...accountProof('ethereum', id) } }) },
    { name: 'an account by its URL, without a proof: valid', record: from('linked-account', 401_952, { subject: 'https://github.com/heidi' }) },
    { name: 'an account at another\'s slot: invalid', record: addressable(1, { at: 401_953, kind: K['linked-account'], slot: from('linked-account', 401_952, { subject: 'https://github.com/heidi' }).slot!, body: { subject: 'https://github.com/ivy' } }) },
    { name: 'an account whose proof never ends: invalid', record: from('linked-account', 401_954, { subject: KEY_ACCOUNTS.nostr.subject, proof: { signature: accountProof('nostr', id).signature, signed: ACCOUNT_SIGNED } }) },
    { name: 'a check of Ivy\'s account: valid', record: from('account-check', 401_955, { identity: ivy.identity, subject: 'https://github.com/ivy', linked: true }, at(401_955 + 7 * 86_400_000)) },
    { name: 'a check of an account that doesn\'t expire: invalid', record: from('account-check', 401_956, { identity: ivy.identity, subject: 'https://github.com/ivy', linked: true }) },
    { name: 'a check of an account that expires after more than 90 days: invalid', record: from('account-check', 401_956, { identity: ivy.identity, subject: 'https://github.com/ivy', linked: true }, at(401_957 + 90 * 86_400_000)) },
    { name: 'the accounts Heidi found to be Ivy\'s, encrypted for herself, at a slot that doesn\'t tell whose: valid', record: toSelf(401_957, 'known-accounts', 'w4zq7mtc2nkxa', { known: { identity: ivy.identity, accounts: [{ subject: 'https://github.com/ivy', seen: at(401_957) }] } }) },
    { name: 'a private follow of Ivy, which only Heidi may read: valid', record: addressable(1, { at: 401_960, kind: K['private-follow'], slot: 'k3vqy6tkc2wna', body: { subject: ivy.identity } }) },
    { name: 'a private follow of a blog, with a preview: invalid, as only a public one has those', record: addressable(1, { at: 401_961, kind: K['private-follow'], slot: 'p7xnd2wqm5rka', body: { subject: 'https://heidi.example/feed.xml', refs: [{ uri: 'https://heidi.example/feed.xml', protocol: 'rss', title: 'Notes' }] } }) },
    { name: 'a private bookmark of a web page, in a folder: valid', record: toSelf(401_962, 'private-bookmark', 'z5hmt8bqw3cxa', { bookmark: { subject: 'https://example.com/why-ankh', folder: 'To read' } }) },
    { name: 'a draft of an essay, at the slot the essay is to have: valid', record: toSelf(401_963, 'draft', 'c2rgn6vkp9sja', { draft: { kind: K.essay, slot: 'on-keys', body: { title: 'On keys', content: 'Not done.' } } }) },
    { name: 'a draft that isn\'t encrypted: invalid', record: addressable(1, { at: 401_964, kind: K.draft, slot: 'f8wqj3xhm6tza', body: { key: kem('vector/heidi').key, draft: { kind: K.essay, body: {} } } as unknown as Body }) },
    { name: 'Ivy\'s standing with Heidi, in all that\'s hers: valid', record: from('standing', 401_958, { place: id, subject: ivy.identity, standing: 'member' }) },
    { name: 'a standing written with a capital: invalid', record: from('standing', 401_959, { place: id, subject: ivy.identity, standing: 'Member' }) },
    { name: 'a standing that doesn\'t say where: invalid', record: from('standing', 401_959, { subject: ivy.identity, standing: 'member' }) },
    // Texts, lists, labels, polls and tips.
    { name: 'an article, in Markdown, mentioning Ivy by a link: valid', record: addressable(1, { at: 403_700, kind: K.article, slot: 'Falcon_1.0', body: { title: 'Why Falcon', summary: 'Small signatures.', content: '## Sizes\n\nThanks, [Ivy](' + ivy.identity + ').', mentions: [ivy.identity], topics: ['quantum'], languages: ['en'] } }) },
    { name: 'an article without a title: invalid', record: addressable(1, { at: 403_701, kind: K.article, slot: 'untitled', body: { content: 'x' } }) },
    { name: 'an article whose slot has a /: invalid', record: addressable(1, { at: 403_702, kind: K.article, slot: 'a/b', body: { title: 'x', content: 'x' } }) },
    { name: 'a list of people, in its order: valid', record: addressable(1, { at: 403_710, kind: K.list, slot: 'cryptographers', body: { name: 'Cryptographers', type: 'people', items: [{ subject: ivy.identity, content: 'Explains lattices with pictures.' }, { subject: id }] } }) },
    { name: 'a list that doesn\'t say what it\'s of: invalid', record: addressable(1, { at: 403_711, kind: K.list, slot: 'things', body: { name: 'Things', items: [] } }) },
    { name: 'a list with nothing on it yet: valid', record: addressable(1, { at: 403_712, kind: K.list, slot: 'books-to-read', body: { name: 'To read', type: 'books', items: [] } }) },
    { name: 'a list that doesn\'t say what\'s on it: invalid', record: addressable(1, { at: 403_713, kind: K.list, slot: 'nothing', body: { name: 'Nothing', type: 'books' } }) },
    { name: 'a playlist with a song on it twice, once by its page elsewhere: valid', record: addressable(1, { at: 403_801, kind: K.list, slot: 'road-trip', body: { name: 'Road trip', type: 'playlist', items: [{ subject: uriOf(track) }, { subject: 'https://musicbrainz.org/recording/3ab07ea4-22fa-4b2c-8a2a-2a4b3f9f1d11' }, { subject: uriOf(track) }] } }) },
    { name: 'a label of Ivy\'s post, with the version seen: valid', record: from('label', 403_720, { subject: ivyPostAddress, words: ['spoiler', 'long-read'], refs: [refOf(ivyPost)] }) },
    { name: 'a label without words: invalid, as it\'s deleted instead', record: from('label', 403_721, { subject: ivyPostAddress, words: [] }) },
    { name: 'a label with a capital: invalid', record: from('label', 403_722, { subject: ivyPostAddress, words: ['Spoiler'] }) },
    { name: 'a label that mentions whom it\'s of: invalid', record: from('label', 403_723, { subject: ivy.identity, words: ['bot'], mentions: [ivy.identity] }) },
    { name: 'a poll: valid', record: poll },
    { name: 'a poll with one option: invalid', record: regular(1, { at: 403_731, kind: K.poll, body: { content: 'Tea?', options: ['Yes'] } }) },
    { name: 'a poll with the same option twice: invalid', record: regular(1, { at: 403_732, kind: K.poll, body: { content: 'Tea?', options: ['Yes', 'Yes'] } }) },
    { name: 'a poll with a slot: invalid, as it can\'t be edited', record: addressable(1, { at: 403_733, kind: K.poll, slot: 'tea', body: { content: 'Tea?', options: ['Yes', 'No'] } }) },
    { name: 'a vote for a third option, which the poll hasn\'t: valid, but clients ignore it', record: from('poll-vote', 403_733, { subject: uriOf(poll), choices: [2] }) },
    { name: 'a vote for its second option, in its place: valid', record: from('poll-vote', 403_734, { subject: uriOf(poll), choices: [1] }) },
    { name: 'a vote for a 21st option: invalid, as no poll has so many', record: from('poll-vote', 403_735, { subject: uriOf(poll), choices: [20] }) },
    { name: 'a vote for none: invalid, as it\'s deleted instead', record: from('poll-vote', 403_736, { subject: uriOf(poll), choices: [] }) },
    { name: 'an event at a place and a time, with Ivy invited: valid', record: soup },
    { name: 'an event of two whole days: valid', record: event(403_751, 'n3cx8rjw5qmha', { title: 'Snow festival', allDay: true, start: '2027-01-24T00:00:00.000Z', end: '2027-01-26T00:00:00.000Z' }) },
    { name: 'an event that doesn\'t say when it ends, and is cancelled: valid', record: event(403_752, 'v6td2kpz7bwfa', { title: 'A walk', start: '2027-01-17T09:00:00.000Z', cancelled: true }) },
    { name: 'an event that ends before it starts: valid, but clients ignore its end', record: event(403_753, 'h9sm4yqe3xgra', { title: 'Backwards', start: '2027-03-02T09:00:00.000Z', end: '2027-03-01T09:00:00.000Z' }) },
    { name: 'an event on a date that isn\'t a timestamp: invalid', record: event(403_754, 'b2zf7ncu6lpda', { title: 'Snow festival', allDay: true, start: '2027-01-24' }) },
    { name: 'an event without a start: invalid', record: event(403_755, 'j5rk3vgm8tyna', { title: 'Some day' }) },
    { name: 'an event with an a in its geohash, which none has: invalid', record: event(403_756, 'w4xe6hbq2sida', { title: 'Nowhere', start: '2027-01-24T00:00:00.000Z', geohash: 'u0qa' }) },
    { name: 'an RSVP to the event, for the time it\'s at: valid', record: from('rsvp', 403_757, { subject: uriOf(soup), status: 'accepted', start: '2027-01-16T17:00:00.000Z', content: 'I\'ll bring bread.' }) },
    { name: 'an RSVP with an answer that isn\'t one of the three: invalid', record: from('rsvp', 403_758, { subject: uriOf(soup), status: 'maybe' }) },
    { name: 'an RSVP that doesn\'t say what to: invalid', record: from('rsvp', 403_759, { status: 'accepted' }) },
    { name: 'a tip to Ivy for her post, by Lightning, with where to ask whether it was paid: valid', record: tip },
    { name: 'a tip that doesn\'t say by what means: valid', record: regular(1, { at: 403_741, kind: K.tip, body: { subject: ivy.identity, recipient: ivy.identity, paid: { amount: 2_000, currency: 'CHF' } } }) },
    { name: 'a tip that doesn\'t say how much: invalid', record: regular(1, { at: 403_745, kind: K.tip, body: { subject: ivy.identity, recipient: ivy.identity } }) },
    { name: 'a tip of an amount of nothing in particular: invalid', record: regular(1, { at: 403_746, kind: K.tip, body: { subject: ivy.identity, recipient: ivy.identity, paid: { amount: 500 } } }) },
    { name: 'a tip of a token, by its CAIP-19 id: valid', record: regular(1, { at: 403_742, kind: K.tip, body: { subject: ivy.identity, recipient: ivy.identity, paid: { amount: 5_000_000, currency: 'eip155:1/erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' }, method: 'ethereum' } }) },
    { name: 'a tip of nothing: invalid', record: regular(1, { at: 403_743, kind: K.tip, body: { subject: ivy.identity, recipient: ivy.identity, paid: { amount: 0, currency: 'USD' } } }) },
    { name: 'a tip that doesn\'t say to whom: invalid', record: regular(1, { at: 403_744, kind: K.tip, body: { subject: ivyPostAddress, paid: { amount: 500, currency: 'USD' } } }) },
    // To hear, watch and read.
    { name: 'a track, with who made it and what it may be used for: valid', record: track },
    { name: 'an album, with a track that nobody has any more: valid', record: own('music-album', 403_808, 'snow', { title: 'Snow', credits: [{ name: 'Ivy Moss', role: 'artist', uri: ivy.identity }], tracks: [uriOf(track), formatAddress(id, K['music-track'], 'p4hvz6yjc2rna')], image: cover, topics: ['folk'] }) },
    { name: 'an album with a track on it twice: invalid', record: own('music-album', 403_808, 'twice', { title: 'Twice', credits: [{ name: 'Heidi' }], tracks: [uriOf(track), uriOf(track)] }) },
    { name: 'an album with nothing on it: invalid', record: own('music-album', 403_809, 'silence', { title: 'Silence', credits: [{ name: 'Heidi' }], tracks: [] }) },
    { name: 'a track whose credits are empty: invalid', record: own('music-track', 403_802, 't2nocreditsxa', { title: 'Hum', credits: [], audio: sound }) },
    { name: 'a track whose audio is only a URL: invalid', record: own('music-track', 403_803, 't2nohashxyzab', { title: 'Hum', credits: [{ name: 'Heidi' }], audio: { url: 'https://files.example.com/hum.ogg' } }) },
    { name: 'a podcast: valid', record: podcast },
    { name: 'its seventh episode, with chapters: valid', record: episode(403_804, 'w7tkq3xzm5cna', { season: 1, number: 7, audio: sound, chapters: [{ startMs: 0, title: 'Up by sledge' }, { startMs: 75_400, title: 'Wind' }], credits: [{ name: 'Ivy Moss', role: 'guest', uri: ivy.identity }] }) },
    { name: 'its trailer: valid', record: episode(403_805, 'w7trailerxyza', { title: 'Soon', type: 'trailer', audio: sound }) },
    { name: 'an episode of Ivy\'s podcast by Heidi: valid, but clients ignore it', record: episode(403_806, 'w7notherpodca', { podcast: formatAddress(ivy.identity, K.podcast, 'lattices'), audio: sound }) },
    { name: 'an episode with nothing to hear or to watch: invalid', record: episode(403_807, 'w7silentxyzab', {}) },
    { name: 'a book, with its ISBN and a file: valid', record: own('publication', 403_808, 'huts-of-the-high-alps', { title: 'Huts of the high Alps', credits: [{ name: 'Heidi', role: 'author', uri: id }], files: [{ name: 'huts.epub', ...mediaFile('huts.epub', 'application/epub+zip', 6_291_456) }], identifiers: [ISBN], released: '2026-12-03T00:00:00.000Z' }) },
    { name: 'a book whose identifier isn\'t a URI: invalid', record: own('publication', 403_809, 'huts', { title: 'Huts', identifiers: ['978-3-16-148410-0'] }) },
    { name: 'a torrent of both versions, the first one\'s hash first: valid', record: from('torrent', 403_830, { title: 'Maps of the Alps', infoHashes: ['f7a1c3e95b2d4860a9ce17f3052b8d64e1f09a7c', hex(H(utf8('maps')))], size: 5_368_709_120, files: [{ path: 'Maps/1870.tif', size: 5_368_709_120 }], trackers: ['udp://tracker.example:6969/announce'] }) },
    { name: 'a torrent with a hash in capitals: invalid', record: from('torrent', 403_831, { title: 'Maps', infoHashes: ['F7A1C3E95B2D4860A9CE17F3052B8D64E1F09A7C'] }) },
    { name: 'a stream that\'s live for ten more minutes: valid', record: sunset },
    { name: 'a stream that hasn\'t started: valid', record: stream(403_821, 'm4tomorrowxya', { start: '2027-01-21T15:30:00.000Z' }) },
    { name: 'a stream that\'s over, with its recording: valid', record: stream(403_822, 'm4yesterdayxa', { start: '2027-01-19T15:30:00.000Z', end: '2027-01-19T17:02:00.000Z', recording: 'https://live.example/heidi/19.mp4' }) },
    { name: 'said beside the stream: valid', record: own('live-chat-message', 403_823, 'y2wkx5zqm7tda', { stream: uriOf(sunset), content: 'Is that a fox?' }) },
    { name: 'one message kept out of the stream\'s chat for ten minutes, by its host: valid', record: from('standing', 403_825, { place: uriOf(sunset), subject: `ankh:${ivy.identity}/${K['live-chat-message']}/y2wkx5zqm7tda`, standing: 'excluded' }, at(1_003_825)) },
    { name: 'the same without words: invalid', record: own('live-chat-message', 403_824, 'y2emptyxyzabc', { stream: uriOf(sunset), content: '' }) },
    // What people think, make and give.
    { name: 'a badge: valid', record: badge },
    { name: 'a badge without an icon: invalid', record: own('badge', 403_811, 'plain', { name: 'Plain' }) },
    { name: 'the badge awarded to Ivy: valid', record: from('badge-award', 403_812, { badge: uriOf(badge), recipient: ivy.identity, content: 'For the matches.', mentions: [ivy.identity] }) },
    { name: 'a badge of Ivy\'s that Heidi awards herself: valid, but clients ignore it', record: from('badge-award', 403_813, { badge: formatAddress(ivy.identity, K.badge, 'champion'), recipient: id }) },
    { name: 'a badge awarded at a slot that isn\'t made from it: invalid', record: own('badge-award', 403_814, 'ivy', { badge: uriOf(badge), recipient: ivy.identity }) },
    { name: 'a pack of one emoji: valid', record: own('emoji-pack', 403_840, 'blobcats', { name: 'Blobcats', emojis: [blobcat], topics: ['cats'] }) },
    { name: 'a pack of none: invalid', record: own('emoji-pack', 403_841, 'none', { name: 'None', emojis: [] }) },
    { name: 'the reactions Heidi wants at hand, encrypted: valid', record: toSelf(403_842, 'quick-reactions', '', { quick: { reactions: ['❤️', blobcat.cid], emojis: [blobcat] } }) },
    { name: 'the same at another slot: invalid, as there\'s one', record: toSelf(403_843, 'quick-reactions', 'more', { quick: { reactions: ['❤️'] } }) },
    { name: 'a highlight of an article, with what follows it there: valid', record: own('highlight', 403_844, 'c6tzq4mwx2kfa', { quote: formatAddress(ivy.identity, K.article, 'why-ankh'), passage: 'A signature has to outlive the machine that made it.', after: 'The sizes', mentions: [ivy.identity] }) },
    { name: 'a highlight of part of an episode, by its time: valid', record: own('highlight', 403_845, 'c6bytimexyzab', { quote: formatAddress(id, K['podcast-episode'], 'w7tkq3xzm5cna'), startMs: 75_400, endMs: 90_000 }) },
    { name: 'a highlight that doesn\'t say of what part: invalid', record: own('highlight', 403_846, 'c6nothingxyza', { quote: 'https://example.com/why-ankh', content: 'All of it.' }) },
    { name: 'a topic that Heidi follows: valid', record: own('topic-follow', 403_847, 'z3kq7wmvt5xna', { topic: 'cats' }) },
    { name: 'a topic with a # before it: invalid', record: own('topic-follow', 403_848, 'z3withhashxya', { topic: '#cats' }) },
    { name: 'what Heidi is listening to, until the song ends: valid', record: own('user-status', 403_849, 'listening', { content: 'Snow on the line', quote: uriOf(track) }, at(655_849)) },
    { name: 'a status without an end: invalid', record: own('user-status', 403_850, 'general', { content: 'Away' }) },
    { name: 'a status that ends in 31 days: invalid', record: own('user-status', 403_851, 'general', { content: 'Away' }, at(403_851 + 31 * 86_400_000)) },
    { name: 'a review of a book, by its ISBN: valid', record: from('review', 403_852, { subject: ISBN, rating: 9, content: 'I packed it.', refs: [{ uri: ISBN, title: 'Huts of the high Alps' }] }) },
    { name: 'a review with a rating alone: valid', record: from('review', 403_853, { subject: uriOf(podcast), rating: 1 }) },
    { name: 'a review with neither a rating nor a text: invalid', record: from('review', 403_854, { subject: 'https://relay.example.com' }) },
    { name: 'a review with a rating of 11: invalid', record: from('review', 403_855, { subject: 'https://relay.example.com', rating: 11 }) },
    { name: 'skis for sale: valid', record: offered(403_856, 'q5zmt2xwk7ypa', { amount: 18_000, currency: 'CHF', condition: 'used', geohash: 'u0qf8', topics: ['skiing'] }) },
    { name: 'a cheaper pair, reserved: valid', record: offered(403_857, 'q5cheaperxyza', { amount: 9_000, currency: 'CHF', state: 'reserved', topics: ['skiing'] }) },
    { name: 'a room by the week: valid', record: offered(403_858, 'q5roomxyzabca', { title: 'A room in Chur', type: 'rent', price: { amount: 35_000, currency: 'CHF', per: 'week' }, geohash: 'u0qf8' }) },
    { name: 'a classified ad that doesn\'t say what sort it is: invalid', record: own('classified-ad', 403_859, 'q5notypexyzab', { title: 'Skis' }) },
    { name: 'a fundraiser, with what has come in: valid', record: roof },
    { name: 'a fundraiser for a goal of nothing: invalid', record: own('fundraiser', 403_861, 'nothing', { title: 'A roof', goal: { amount: 0, currency: 'CHF' } }) },
    { name: 'homes, two relays: valid', record: addressable(1, { at: 401_941, kind: K.homes, slot: '', body: { relays: ['https://relay.example.com', 'https://ankh.example.org'] } }) },
    { name: 'homes, four relays: invalid', record: addressable(1, { at: 401_942, kind: K.homes, slot: '', body: { relays: ['https://a.example', 'https://b.example', 'https://c.example', 'https://d.example'] } }) },
    { name: 'homes with none: invalid', record: addressable(1, { at: 401_943, kind: K.homes, slot: '', body: { relays: [] } }) },
    { name: 'notes, encrypted by their author for herself (06 §2.2; encryption.json opens them): valid', record: addressable(1, { at: 401_950, kind: K.notes, slot: '', body: heidisNotes().body as Body }) },
    { name: 'notes not encrypted: invalid', record: addressable(1, { at: 401_960, kind: K.notes, slot: '', body: { key: keySlot(id, kem('vector/heidi').key), notes: { text: 'x' } } }) },
    { name: 'notes too short to be encrypted: invalid', record: addressable(1, { at: 401_970, kind: K.notes, slot: '', body: { key: keySlot(id, kem('vector/heidi').key), notes: b64u.encode(concat(CIPHERTEXT_TYPE, new Uint8Array(1104))) } }) },
    { name: 'a statement with a slot, though its kind is regular: invalid', record: addressable(1, { at: 402_000, kind: K.statement, slot: 'x', body: { content: 'x' } }) },
    { name: 'a statement without its required content: invalid', record: regular(1, { at: 403_000, body: { topics: ['ankh'] } }) },
    {
      name: 'a comment on Ivy\'s post, addressable at a random slot, by its address, with the version it saw and a relay in refs: valid',
      record: addressable(1, { at: 403_500, kind: K.comment, slot: 'c5tpicofjxfrj', body: { content: 'Hi, Ivy.', topics: ['ankh'], mentions: [ivy.identity], parent: ivyPostAddress, ancestors: [ivyPostAddress], depth: 1, refs: [refOf(ivyPost, ['https://relay.example.com'])] } }),
    },
    { name: 'a comment without ancestors: invalid', record: addressable(1, { at: 403_560, kind: K.comment, slot: 'ylb6bfxw2vqmo', body: { content: 'Hi, Ivy.', parent: ivyPostAddress, depth: 1 } }) },
    { name: 'a comment without its depth: invalid', record: addressable(1, { at: 403_562, kind: K.comment, slot: 'oz3jvmw4pqdkr', body: { content: 'Hi, Ivy.', parent: ivyPostAddress, ancestors: [ivyPostAddress] } }) },
    { name: 'a comment at depth 0: invalid, as one answering the first of its thread is at 1', record: addressable(1, { at: 403_564, kind: K.comment, slot: 'w6hk2nfbyc7ta', body: { content: 'Hi, Ivy.', parent: ivyPostAddress, ancestors: [ivyPostAddress], depth: 0 } }) },
    {
      name: 'a comment on a web page, by its URL, its one ancestor: valid',
      record: addressable(1, { at: 403_570, kind: K.comment, slot: 'mhlyb7qkmzmjd', body: { content: 'Good read.', parent: 'https://example.com/why-ankh', ancestors: ['https://example.com/why-ankh'], depth: 1 } }),
    },
    {
      name: 'a comment on a book, by its URN: valid, as a URI with a scheme is a URL',
      record: addressable(1, { at: 403_580, kind: K.comment, slot: 'rbx5c4ejwsd2p', body: { content: 'Chapter 3!', parent: 'urn:isbn:9780765382030', ancestors: ['urn:isbn:9780765382030'], depth: 1 } }),
    },
    {
      name: 'a comment on a comment, its ancestors the page and the first comment: valid',
      record: addressable(1, { at: 403_585, kind: K.comment, slot: 'qcgdf5l3x4tbo', body: { content: 'Agreed.', parent: formatAddress(id, K.comment, 'mhlyb7qkmzmjd'), ancestors: ['https://example.com/why-ankh', formatAddress(id, K.comment, 'mhlyb7qkmzmjd')], depth: 2 } }),
    },
    { name: 'a comment on a web page by a URL without a scheme: invalid', record: addressable(1, { at: 403_590, kind: K.comment, slot: 'gvcxb7x2mlvnq', body: { content: 'Good read.', parent: 'example.com/why-ankh', ancestors: ['example.com/why-ankh'], depth: 1 } }) },
    { name: `a post with a proof by hashwx that gives it at least 16 bits of work (${workOf(worked, 'hashwx')}): valid`, record: worked },
    { name: 'the same with another proof, that gives it less work: valid, as neither its id nor its signature covers it', record: { ...worked, work: { hashwx: 7 } } },
    { name: 'a statement with a proof of work by an algorithm that no version has yet: valid, as such a proof is ignored', record: proved({ later: 'c29tZSBwcm9vZg' }) },
    { name: 'a statement whose proof by hashwx is a string: invalid', record: proved({ hashwx: '7' }) },
    { name: 'a statement whose work is a number, not proofs by algorithm: invalid', record: proved(7) },
    { name: 'a statement whose work has no proof: invalid, as it has no work then', record: proved({}) },
    { name: 'a statement with a proof of more than 1,024 characters: invalid', record: proved({ later: 'x'.repeat(1_025) }) },
    { name: 'a statement naming the app that made it, by its address: valid', record: madeWith(404_600, formatAddress(id, K.app, 'lantern')) },
    { name: 'a statement naming an app at an address of an identity this version doesn\'t support: valid, as only its form is checked', record: madeWith(404_610, `ankh:did:web:example.com/${K.app}/lantern`) },
    { name: 'a statement naming an app by its website: invalid, as a client is an address', record: madeWith(404_620, 'https://lantern.example') },
    { name: 'a statement that is a copy of a Nostr note, by its URI: valid', record: copyOf(404_630, NOSTR_NOTE) },
    { name: 'a statement that is a copy of a web page: valid', record: copyOf(404_640, 'https://heidi.example/notes/1') },
    { name: 'a statement whose source has no scheme: invalid, as it\'s no URI', record: copyOf(404_650, 'heidi.example/notes/1') },
    { name: 'a statement whose source has more than 2,048 characters: invalid', record: copyOf(404_660, `https://heidi.example/${'x'.repeat(2_048)}`) },
    { name: 'a post without a slot: invalid', record: regular(1, { at: 403_600, kind: K.post, body: { content: 'x' } }) },
    { name: 'a post with a mention facet giving its protocol: invalid, as a protocol goes in refs', record: addressable(1, { at: 403_612, kind: K.post, slot: 'pr6tocolfacet', body: { content: '@Gargron', mentions: [GARGRON], facets: [{ start: 0, end: 8, feature: { variant: 'mention', uri: GARGRON, protocol: 'activitypub' } }] } }) },
    { name: 'a post with facets: an emoji, a mention of Ivy, of a Nostr account with a relay in refs and of an ActivityPub actor, its protocol in refs, a link and a topic: valid', record: addressable(1, { at: 403_610, kind: K.post, slot: 'f4cetsk7wq2ma', body: facetedBody }) },
    { name: 'a post mentioning a Nostr account by its nostr: URI, with no facet: valid, as a mention is a URI', record: addressable(1, { at: 403_615, kind: K.post, slot: 'n6strmzq3xkfa', body: { content: 'Thanks, fiatjaf.', mentions: [FIATJAF] } }) },
    { name: 'a post with a facet whose feature is of a variant its kind doesn\'t name: valid, as the union is open; clients leave it out', record: addressable(1, { at: 403_620, kind: K.post, slot: 'b6oldfacetxyz', body: { content: 'hi', facets: [{ start: 0, end: 2, feature: { variant: 'date', on: '2026-12-24' } }] } }) },
    { name: 'a post with styles, alone and beside a link: valid', record: addressable(1, { at: 403_621, kind: K.post, slot: 'styl3dfacetsx', body: { content: 'bold link', facets: [{ start: 0, end: 4, styles: ['bold'] }, { start: 5, end: 9, styles: ['bold', 'italic'], feature: { variant: 'link', uri: 'https://example.com' } }] } }) },
    { name: 'a post with a topic that has a capital: invalid', record: addressable(1, { at: 403_622, kind: K.post, slot: 't4piccapitalx', body: { content: '#Quantum', topics: ['Quantum'] } }) },
    { name: 'a post with topics written with more than letters and digits, a zero-width non-joiner and middle dots: valid', record: addressable(1, { at: 403_627, kind: K.post, slot: 't4picjoinersx', body: { content: '#می\u200cخواهم #スター・ウォーズ #paral·lel', topics: ['می\u200cخواهم', 'スター・ウォーズ', 'paral·lel'] } }) },
    { name: 'a post with a field of an app\'s own, as its body is open: valid', record: addressable(1, { at: 403_628, kind: K.post, slot: '4ppsownfieldx', body: { content: 'Hi from Lantern.', exampleVia: { app: 'Lantern' } } }) },
    { name: 'a post whose own field has a name that isn\'t a member name: invalid, open or not', record: addressable(1, { at: 403_629, kind: K.post, slot: 'b4downfieldxy', body: { content: 'x', 'example-via': 'Lantern' } }) },
    { name: 'a post in a language not in its usual case: invalid', record: addressable(1, { at: 403_630, kind: K.post, slot: 'l4nguagecasex', body: { content: 'Olá.', languages: ['pt-br'] } }) },
    { name: 'a post quoting an origin with a / after it: invalid, as its one form has none', record: addressable(1, { at: 403_631, kind: K.post, slot: 'q4oteoriginxy', body: { content: 'x', quote: 'https://example.com/' } }) },
    { name: 'a post quoting a URL whose host has capitals: invalid, as the URL Standard doesn\'t serialize it so', record: addressable(1, { at: 403_632, kind: K.post, slot: 'q4otecapitals', body: { content: 'x', quote: 'https://Example.com/a' } }) },
    { name: 'a post whose slot has a space: invalid', record: addressable(1, { at: 403_633, kind: K.post, slot: 'two words', body: { content: 'x' } }) },
    { name: 'a post with labels, in two languages: valid', record: addressable(1, { at: 403_623, kind: K.post, slot: 'l4belledpostx', body: { content: 'Olá. Hello.', languages: ['pt-BR', 'en'], labels: ['spoiler', 'ai-generated'] } }) },
    { name: 'a post quoting a web page, with its preview in refs: valid', record: addressable(1, { at: 403_624, kind: K.post, slot: 'pr3viewofpage', body: { content: 'Good read.', quote: 'https://example.com/why-ankh', refs: [{ uri: 'https://example.com/why-ankh', title: 'Why Ankh', summary: 'Signatures that last.', image: without(photo, 'variant') as Body }] } }) },
    { name: 'a post with a preview whose image is of 524,289 bytes: invalid', record: addressable(1, { at: 403_625, kind: K.post, slot: 'pr3viewtoobig', body: { content: 'Good read.', quote: 'https://example.com/why-ankh', refs: [{ uri: 'https://example.com/why-ankh', title: 'Why Ankh', image: { ...without(photo, 'variant'), size: 524_289 } as Body }] } }) },
    { name: 'a post with a video that loops, with captions: valid', record: addressable(1, { at: 403_626, kind: K.post, slot: 'l2opcaptionsx', body: { content: 'Look.', media: [{ ...clip, loop: true, captions: [{ language: 'en', ...mediaFile('cat.en.vtt', 'text/vtt', 1_204) }] }] } }) },
    { name: 'a post with a facet with neither a feature nor styles: invalid', record: addressable(1, { at: 403_630, kind: K.post, slot: 'nofeaturefact', body: { content: 'hi', facets: [{ start: 0, end: 2 }] } }) },
    {
      name: 'a post with a custom emoji, in emojis and placed by a facet: valid',
      record: addressable(1, { at: 403_616, kind: K.post, slot: 'em4jifacetxyz', body: { content: 'Hi :blobcat:', emojis: [blobcat], facets: [{ start: 3, end: 12, feature: { variant: 'emoji', cid: blobcat.cid } }] } }),
    },
    { name: 'a post with a custom emoji of 131,073 bytes: invalid', record: addressable(1, { at: 403_617, kind: K.post, slot: 'em4jibigxyzab', body: { content: 'x', emojis: [{ ...blobcat, size: 131_073 }] } }) },
    { name: 'a post with a custom emoji whose name has colons: invalid', record: addressable(1, { at: 403_618, kind: K.post, slot: 'em4jicolonsab', body: { content: 'x', emojis: [{ ...blobcat, name: ':blobcat:' }] } }) },
    { name: 'a post with files of any type and size, a PDF and a picture sent as a file: valid', record: addressable(1, { at: 403_640, kind: K.post, slot: 'f2lesanytype3', body: { content: 'The minutes.', media: [{ variant: 'file', ...mediaFile('minutes.pdf', 'application/pdf', 183_204), name: 'minutes.pdf' }, { variant: 'file', ...mediaFile('scan.png', 'image/png', 12_400_318), name: 'scan.png' }] } }) },
    { name: 'a post with a file that has a width: invalid, as only images and videos do', record: addressable(1, { at: 403_645, kind: K.post, slot: 'f2lewidthxyz4', body: { content: 'x', media: [{ variant: 'file', ...mediaFile('scan.png', 'image/png', 12_400_318), name: 'scan.png', width: 800 }] } }) },
    { name: 'a post with an image of 524,288 bytes, the most, and a larger copy, a video with its poster and a smaller copy, and a sound: valid', record: addressable(1, { at: 403_650, kind: K.post, slot: 'm3diaofeach2k', body: { content: 'Look.', media: [
      { ...photo, size: 524_288, alt: 'A cat', full: { ...mediaFile('cat-full.jpg', 'image/jpeg', 9_400_000), width: 6000, height: 4000 } },
      { ...clip, renditions: [{ ...mediaFile('cat-480.mp4', 'video/mp4', 900_000), width: 854, height: 480 }] },
      { variant: 'audio', ...mediaFile('purr.opus', 'audio/ogg', 290_000), durationMs: 18_000 },
    ] } }) },
    { name: 'a post with an image that has a secret: invalid, as a post\'s files are for everyone', record: addressable(1, { at: 403_641, kind: K.post, slot: 's3cretimage2k', body: { content: 'Look.', media: [{ ...photo, secret: secretOf('cat.webp') }] } }) },
    ...([
      ['an image of 524,289 bytes: invalid, as it is one over the most', 'm3diatoolarge', { ...photo, size: 524_289 }],
      ['an image without its size: invalid', 'm3dianosizexy', without(photo, 'size')],
      ['an image without its cid: invalid', 'm3dianocidxyz', without(photo, 'cid')],
      ['an image without its thumbhash: invalid', 'm3dianothumbx', without(photo, 'thumbhash')],
      ['an image whose thumbhash is empty: invalid', 'm3diaemptythu', { ...photo, thumbhash: '' }],
      ['a video without its poster: invalid', 'm3dianoposter', without(clip, 'poster')],
      ['a video whose poster is of 524,289 bytes: invalid, as a poster is an image', 'm3diabigposte', { ...clip, poster: { ...clip.poster, size: 524_289 } }],
      ['a file without its size: invalid', 'm3diafilenosi', { variant: 'file', ...without(mediaFile('scan.png', 'image/png', 1), 'size'), name: 'scan.png' }],
    ] as const).map(([name, slot, media], i) => ({ name: `a post with ${name}`, record: addressable(1, { at: 403_651 + i, kind: K.post, slot, body: { content: 'x', media: [media] } as unknown as Body }) })),
    { name: 'a post with a facet past its text, overlapping another: valid, as a relay can\'t check facets against content; clients drop them', record: addressable(1, { at: 403_635, kind: K.post, slot: 'pastendfacets', body: droppedBody }) },
    { name: 'a follow of Ivy, the slot made from the subject: valid', record: addressable(1, { at: 405_000, ...following(ivy.identity) }) },
    { name: 'a follow of a thread, by the URI of its first post: valid', record: addressable(1, { at: 405_010, ...following(ivyPublicPost) }) },
    { name: 'a follow of someone on Nostr, with a relay of theirs: valid', record: addressable(1, { at: 405_020, ...following('nostr:npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6', { relays: ['wss://relay.example.com'] }) }) },
    { name: 'a follow of someone on the fediverse, by their actor\'s id, and the protocol in refs: valid', record: addressable(1, { at: 405_030, ...following('https://mastodon.social/users/Gargron', { protocol: 'activitypub' }) }) },
    { name: 'a follow of a blog, by the URL of its feed, with its title: valid', record: addressable(1, { at: 405_040, ...following('https://heidi.example/feed.xml', { protocol: 'rss', title: 'Notes' }) }) },
    { name: 'a follow by a protocol the kind\'s page doesn\'t list: valid', record: addressable(1, { at: 405_050, ...following('gemini://heidi.example/', { protocol: 'gemini' }) }) },
    { name: 'a follow with a protocol beside its subject: invalid, as a protocol goes in refs', record: addressable(1, { at: 405_060, kind: K.follow, slot: subjectSlot(id), body: { subject: id, protocol: 'ankh' } }) },
    { name: 'a follow at the slot of another subject: invalid', record: addressable(1, { at: 405_070, ...following(ivy.identity), slot: subjectSlot(id) }) },
    {
      name: 'a ticket whose slot and fields match their patterns: valid',
      record: addressable(1, { at: 407_000, kind: K.ticket, slot: 'ANKH-42', body: { title: 'Patterns', commit: 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3', labels: ['spec', 'linear-time'] } }),
    },
    { name: 'a ticket whose slot doesn\'t match its pattern: invalid', record: addressable(1, { at: 407_100, kind: K.ticket, slot: 'ankh-42', body: { title: 'Patterns' } }) },
    {
      name: 'a ticket whose title has a line feed, which . doesn\'t match: invalid',
      record: addressable(1, { at: 407_200, kind: K.ticket, slot: 'ANKH-43', body: { title: 'Two\nlines' } }),
    },
    {
      name: 'a ticket with a label in uppercase, against \\p{Ll}: invalid',
      record: addressable(1, { at: 407_300, kind: K.ticket, slot: 'ANKH-44', body: { title: 'Labels', labels: ['spec', 'Spec'] } }),
    },
    { name: 'a mute of Ivy, at a random slot, as deletions show it: valid', record: addressable(1, { at: 405_100, kind: K.mute, slot: 'x4mzq7ctn2wkd', body: { subject: ivy.identity } }) },
    { name: 'a mute of a thread, by the URI of its first post: valid', record: addressable(1, { at: 405_200, kind: K.mute, slot: 'b2ykfw6sgv3pa', body: { subject: ivyPublicPost } }) },
    { name: 'a mute that doesn\'t say of what: invalid', record: addressable(1, { at: 405_300, kind: K.mute, slot: 'n5hdr3qpt7jcu', body: {} }) },
    { name: 'muted words, encrypted (encryption.json opens them): valid', record: addressable(1, { at: 405_400, kind: K['muted-words'], slot: '', body: heidisMutedWords().body as Body }) },
    { name: 'muted words not encrypted: invalid', record: addressable(1, { at: 405_450, kind: K['muted-words'], slot: '', body: { key: keySlot(id, kem('vector/heidi').key), muted: { words: ['spider'] } } }) },
    { name: 'a report of Ivy\'s post to a relay\'s operator, at a random slot, as deletions show it: valid', record: addressable(1, { at: 405_460, kind: K.report, slot: 'h3vqy6tkc2wna', body: { to: [operator], subject: ivyPublicPost, reason: 'scam', content: 'Promises to send back twice what it\'s sent.' } }) },
    { name: 'a report for a reason the kind\'s page doesn\'t list: valid', record: addressable(1, { at: 405_465, kind: K.report, slot: 'c6pwz2ynr4gte', body: { to: [operator], subject: ivy.identity, reason: 'off-topic' } }) },
    { name: 'a report to nobody: invalid', record: addressable(1, { at: 405_470, kind: K.report, slot: 'k5tjb7xqm3fud', body: { to: [], subject: ivy.identity, reason: 'spam' } }) },
    { name: 'a report without a reason: invalid', record: addressable(1, { at: 405_475, kind: K.report, slot: 'w2shg4vpa6nrl', body: { to: [operator], subject: ivy.identity } }) },
    { name: 'a report that mentions whom it\'s of, which would tell them: invalid', record: addressable(1, { at: 405_480, kind: K.report, slot: 'q7ycd3kme5zuj', body: { to: [operator], subject: ivy.identity, reason: 'spam', mentions: [ivy.identity] } }) },
    { name: 'a nickname for Ivy, at the slot that is her identity: valid', record: addressable(1, { at: 405_490, kind: K.nickname, slot: ivy.identity, body: { name: 'Ives' } }) },
    { name: 'a nickname whose slot isn\'t an identity: invalid', record: addressable(1, { at: 405_500, kind: K.nickname, slot: 'ivy', body: { name: 'Ives' } }) },
    { name: 'a bookmark of Ivy\'s post: the slot is its address: valid', record: addressable(1, { at: 405_900, kind: K.bookmark, slot: ivyPostAddress, body: {} }) },
    {
      name: 'a reaction to Ivy\'s post, an emoji and a custom one by its cid, the slot made from the subject: valid',
      record: addressable(1, { at: 406_000, kind: K.reaction, slot: subjectSlot(ivyPostAddress), body: { subject: ivyPostAddress, reactions: ['❤️', blobcat.cid], emojis: [blobcat], mentions: [ivy.identity], refs: [refOf(ivyPost)] } }),
    },
    { name: 'a reaction to a web page: valid', record: addressable(1, { at: 406_010, ...reacting('https://example.com/why-ankh', '🔥') }) },
    { name: 'a reaction at its subject\'s address: invalid, as the slot is made from it', record: addressable(1, { at: 406_020, ...reacting(ivyPostAddress, '🔥'), slot: ivyPostAddress }) },
    { name: 'a reaction at the slot of another subject: invalid', record: addressable(1, { at: 406_030, ...reacting(ivyPostAddress, '🔥'), slot: subjectSlot(ivy.identity) }) },
    { name: 'a reaction with the same emoji twice: invalid', record: addressable(1, { at: 406_040, ...reacting(ivyPostAddress, '🔥', '🔥') }) },
    { name: 'a reaction with none: invalid, as it\'s deleted instead', record: addressable(1, { at: 406_050, ...reacting(ivyPostAddress) }) },
    { name: 'a repost of Ivy\'s post, at the same slot as the reaction, in another kind: valid', record: addressable(1, { at: 406_100, kind: K.repost, slot: subjectSlot(ivyPostAddress), body: { subject: ivyPostAddress, mentions: [ivy.identity], refs: [refOf(ivyPost)] } }) },
    { name: 'a repost of Ivy herself: valid', record: addressable(1, { at: 406_110, kind: K.repost, slot: subjectSlot(ivy.identity), body: { subject: ivy.identity, mentions: [ivy.identity] } }) },
    { name: 'names the laptop key but is signed by the phone key: invalid', record: { ...wrongKey, sig: heidi.signing(0).sign(wrongKey.id, CONTEXT.record) } },
    { name: 'names a key the verifier has no key record for: unresolved', record: regular(3, { at: 420_000, body: { content: 'From a key nobody has seen.' } }) },
    { name: 'of a kind the verifier has no definition for: unresolved', record: regular(1, { at: 430_000, kind: kindOf(unknownKind), body: { question: 'Tea or coffee?' } }) },
    {
      name: 'an auth record for a service\'s bare base URL, expiring ten minutes after it was made: valid',
      record: createRecord({ author: id, signer: heidi.signing(1), kind: AUTH_KIND, published: at(500_000), expires: at(1_100_000), body: { url: 'https://relay.example.com' } }),
    },
    {
      name: 'an auth record expiring more than ten minutes after it was made: invalid',
      record: createRecord({ author: id, signer: heidi.signing(1), kind: AUTH_KIND, published: at(500_000), expires: at(1_100_001), body: { url: 'https://relay.example.com' } }),
    },
    {
      name: 'an auth record for queries alone: valid',
      record: createRecord({ author: id, signer: heidi.signing(1), kind: AUTH_KIND, published: at(500_000), expires: at(1_100_000), body: { url: 'https://relay.example.com', kinds: [RELAY_OPERATIONS.query] } }),
    },
    {
      name: 'an auth record with an empty list of operations: invalid, rather than for none or all',
      record: createRecord({ author: id, signer: heidi.signing(1), kind: AUTH_KIND, published: at(500_000), expires: at(1_100_000), body: { url: 'https://relay.example.com', kinds: [] } }),
    },
    { name: 'a note by the chess key, tagged chess and go, which its allow matches: valid', record: chessNote(440_000, ['go', 'chess']) },
    { name: 'a note by the chess key without the chess tag: invalid', record: chessNote(441_000, ['go']) },
    { name: 'a note by the chess key with a tag its allow doesn\'t list: invalid', record: chessNote(442_000, ['chess', 'news']) },
    { name: 'a statement by the chess key, a kind its allow doesn\'t name: invalid', record: chessNote(443_000, ['chess'], K.statement) },
    { name: 'a key record: valid, signed by the root', record: laptopRenewed },
    { name: 'the chess key\'s key record, its slot the CID of its allow and key: valid', record: chessKey },
    { name: 'another identity: valid', record: ivyPost },
    { name: 'a deletion naming someone else\'s address: invalid', record: regular(1, { at: 502_200, kind: DELETION_KIND, body: { addresses: [ivyPublicPost] } }) },
    { name: 'an offer priced 1200: valid', record: addressable(1, { at: 610_000, kind: K.offer, slot: 'bike', body: { title: 'A bike', price: 1200 } }) },
    { name: 'an offer priced 300: valid', record: addressable(1, { at: 611_000, kind: K.offer, slot: 'lamp', body: { title: 'A lamp', price: 300 } }) },
    { name: 'an offer with no price: valid', record: addressable(1, { at: 612_000, kind: K.offer, slot: 'free', body: { title: 'Free to a good home' } }) },
    { name: 'a statement made at the same moment as the next: valid', record: regular(1, { at: 600_000, kind: K.statement, body: { content: 'At the same moment, one.' } }) },
    { name: 'a statement made at the same moment as the last: valid', record: regular(1, { at: 600_000, kind: K.statement, body: { content: 'At the same moment, two.' } }) },
    // Kinds that relays treat as anyone's: an encryption key, a connection message.
    { name: 'an encryption key, signed by the root, at its CID, which the wrap to Heidi names: valid', record: addressable('root', { at: 680_000, kind: K['encryption-key'], slot: keySlot(id, kem('vector/heidi').key), body: { publicKey: kem('vector/heidi').key } }) },
    { name: 'an encryption key at another key\'s CID: invalid', record: addressable('root', { at: 681_000, kind: K['encryption-key'], slot: keySlot(id, kem('vector/ivy').key), body: { publicKey: kem('vector/heidi').key } }) },
    { name: 'an encryption key at the CID of the same key as another author\'s: invalid', record: addressable('root', { at: 681_500, kind: K['encryption-key'], slot: keySlot(ivy.identity, kem('vector/heidi').key), body: { publicKey: kem('vector/heidi').key } }) },
    { name: 'an encryption key signed by a signing key, not the root: invalid', record: addressable(1, { at: 681_800, kind: K['encryption-key'], slot: keySlot(id, kem('vector/heidi').key), body: { publicKey: kem('vector/heidi').key } }) },
    { name: 'a profile signed by the root, which its kind doesn\'t say: invalid', record: addressable('root', { at: 681_900, kind: K.profile, slot: '', body: { name: 'Heidi' } }) },
    { name: 'a signing key as an encryption key: invalid', record: addressable('root', { at: 682_000, kind: K['encryption-key'], slot: keySlot(id, heidi.signing(1).key), body: { publicKey: heidi.signing(1).key } }) },
    {
      name: 'a connection message from an app\'s connection identity to a signer\'s, expiring ten minutes after it was made, naming the encryption key it\'s sealed to (encryption.json opens it): valid',
      record: connectionMessage,
    },
    { name: 'what the app asks for in its pairing URI, encrypted with the URI\'s secret (encryption.json opens it): valid', record: pairing().record },
    // Records by nobody (02 §6), the room wraps carry (kinds/wrap.md, kinds/room.md), and what is said in it.
    { name: `a wrap to Ivy, by nobody, its key and sig null, naming the kind it carries and the key it's sealed to, sealed (encryption.json opens it): valid`, record: wrapToIvy },
    { name: 'a wrap to Heidi of the same room, for her other devices: valid', record: wrapToHeidi },
    { name: 'a wrap to Ivy that doesn\'t name the kind it carries: invalid', record: createNobodyRecord({ kind: K.wrap, published: wrapToIvy.published, body: { to: ivy.identity, key: wrapToIvy.body.key!, ciphertext: wrapToIvy.body.ciphertext! } }) },
    { name: 'a wrap to Ivy that doesn\'t name the key it\'s sealed to: invalid', record: createNobodyRecord({ kind: K.wrap, published: wrapToIvy.published, body: { to: ivy.identity, kind: K.room, ciphertext: wrapToIvy.body.ciphertext! } }) },
    {
      name: 'a wrap to Ivy that names the app that made it: invalid, as a record by nobody has no client',
      record: (({ id: _i, sig: _s, ...rest }) => {
        const named = { ...rest, client: formatAddress(id, K.app, 'lantern') };
        return { id: cidOf(named), ...named, sig: null };
      })(wrapToIvy),
    },
    {
      name: 'a wrap to Ivy that says what it\'s a copy of: invalid, as a record by nobody has no source',
      record: (({ id: _i, sig: _s, ...rest }) => {
        const copied = { ...rest, source: NOSTR_NOTE };
        return { id: cidOf(copied), ...copied, sig: null };
      })(wrapToIvy),
    },
    { name: 'a wrap to Ivy with a sig: invalid, as a record by nobody\'s is null', record: { ...wrapToIvy, sig: heidi.signing(1).sign(wrapToIvy.id, CONTEXT.record) } },
    { name: 'a wrap to Ivy whose sig is an empty string: invalid, as it is null', record: { ...wrapToIvy, sig: '' } },
    { name: 'a wrap to Ivy without key and sig: invalid, as every record has both', record: (({ key: _k, sig: _s, ...rest }) => rest)(wrapToIvy) },
    { name: 'a statement whose sig is null: invalid, as only a record by nobody\'s is', record: { ...regular(1, { at: 711_400, body: { content: 'Unsigned?' } }), sig: null } },
    {
      name: 'a wrap to Ivy signed by Heidi: invalid, as a wrap is by nobody',
      record: createRecord({ author: id, signer: heidi.signing(1), kind: K.wrap, published: at(711_000), body: wrapToIvy.body }),
    },
    { name: 'a statement by nobody: invalid, as only kinds with key null are', record: createNobodyRecord({ kind: K.statement, published: at(711_100), body: { content: 'Who wrote this?' } }) },
    { name: 'a deletion by nobody, naming the wrap: invalid', record: createNobodyRecord({ kind: DELETION_KIND, published: at(711_200), body: { ids: [wrapToIvy.id] } }) },
    { name: 'the room the wraps carry, of Heidi and Ivy, signed by Heidi: valid; relays refuse it published', record: room },
    { name: 'a room of no one: invalid', record: createRecord({ author: id, signer: heidi.signing(1), kind: K.room, slot: membersSlot([]), updated: at(711_300), body: { ...room.body, members: [] } }) },
    { name: 'a room whose slot isn\'t made from its members: invalid', record: createRecord({ author: id, signer: heidi.signing(1), kind: K.room, slot: membersSlot([id]), updated: at(711_300), body: room.body }) },
    { name: 'a room without a secret: invalid', record: createRecord({ author: id, signer: heidi.signing(1), kind: K.room, slot: room.slot, updated: at(711_300), body: without(room.body, 'secret') as Body }) },
    { name: 'a room record, by nobody, holding a message from Heidi (encryption.json opens it): valid', record: roomRecord },
    { name: 'a room record holding Ivy\'s reaction, with a deleter: valid', record: roomRecordFromIvy },
    { name: 'a room record whose locator is a byte short: invalid', record: createNobodyRecord({ kind: K['room-record'], published: roomRecord.published, body: { ...roomRecord.body, locator: locator.slice(0, -1) } }) },
    { name: 'a room record whose ciphertext is of a type this version doesn\'t support: valid, as only who opens it needs to', record: createNobodyRecord({ kind: K['room-record'], published: roomRecord.published, body: { ...roomRecord.body, ciphertext: laterType(roomRecord.body.ciphertext) } }) },
    { name: 'a room record whose ciphertext has no type: invalid', record: createNobodyRecord({ kind: K['room-record'], published: roomRecord.published, body: { ...roomRecord.body, ciphertext: b64u.encode(b64u.decode(roomRecord.body.ciphertext, 'ciphertext').fill(0xff, 0, 9)) } }) },
    { name: 'a room record whose ciphertext has the type of a signing key: invalid', record: createNobodyRecord({ kind: K['room-record'], published: roomRecord.published, body: { ...roomRecord.body, ciphertext: b64u.encode(concat(varint(0x1230), b64u.decode(roomRecord.body.ciphertext, 'ciphertext').slice(3))) } }) },
    { name: 'the message in it, from Heidi, signed: valid; relays refuse it published', record: message },
    { name: 'Ivy\'s reaction to it, its slot made from its subject: valid; relays refuse it published', record: reaction },
    { name: 'the last version of a message, which deletes it: valid', record: said(711_306, { state: 'deleted', content: '' }) },
    { name: 'a message in a state there isn\'t: invalid', record: said(711_307, { state: 'edited', content: 'Look.' }) },
    { name: 'a message with an encrypted image and an encrypted file: valid', record: said(711_300, { content: 'Look.', media: [{ ...photo, secret: secretOf('cat.webp') }, { variant: 'file', ...mediaFile('minutes.pdf', 'application/pdf', 183_204), secret: secretOf('minutes.pdf'), name: 'minutes.pdf' }] }) },
    {
      name: 'a message with a link and an encrypted custom emoji, placed by facets: valid',
      record: said(711_303, { content: ':blobcat: ankh.dev', emojis: [{ ...blobcat, secret: secretOf('blobcat.webp') }], facets: [{ start: 0, end: 9, feature: { variant: 'emoji', cid: blobcat.cid } }, { start: 10, end: 18, feature: { variant: 'link', uri: 'https://ankh.dev' } }] }),
    },
    { name: 'a message with a custom emoji without a secret: invalid', record: said(711_304, { content: ':blobcat:', emojis: [blobcat] }) },
    { name: 'a message with an image without a secret: invalid, as a message\'s files are encrypted', record: said(711_301, { content: 'Look.', media: [photo] }) },
    { name: 'a message with an image whose larger copy has no secret: invalid', record: said(711_306, { content: 'Look.', media: [{ ...photo, secret: secretOf('cat.webp'), full: { ...mediaFile('cat-full.jpg', 'image/jpeg', 9_400_000), width: 6000, height: 4000 } }] }) },
    { name: 'a message with an image whose secret is of a type this version doesn\'t support: valid, though the image can\'t be opened', record: said(711_307, { content: 'Look.', media: [{ ...photo, secret: LATER_SECRET }] }) },
    { name: 'a message with an image whose secret is bytes without a type: invalid', record: said(711_308, { content: 'Look.', media: [{ ...photo, secret: b64u.encode(seed('vector/file/cat.webp', 32)) }] }) },
    { name: 'a message with an image whose secret is an ML-KEM-768 key: invalid, as that is for encrypting to someone', record: said(711_309, { content: 'Look.', media: [{ ...photo, secret: kem('vector/ivy').key }] }) },
    { name: 'a message with an encrypted video whose poster has no secret: invalid', record: said(711_302, { content: 'Look.', media: [{ ...clip, secret: secretOf('cat.mp4') }] }) },
    { name: 'a message with a web page\'s preview, its image encrypted: valid', record: said(711_305, { content: 'https://example.com', facets: [{ start: 0, end: 20, feature: { variant: 'link', uri: 'https://example.com' } }], refs: [{ uri: 'https://example.com', title: 'Example', image: { ...without(photo, 'variant'), secret: secretOf('cat.webp') } as Body }] }) },
    { name: 'a message that doesn\'t say which room it\'s for: invalid', record: addressable(1, { at: 711_308, kind: K.message, slot: 'm9', body: { content: 'Anyone?' } }) },
    // Forms a later version may add (02 §8, 03 §5): values in a body; in a record's own members, unsupported.
    { name: 'the key record issuing an ML-DSA-44 key, a type this version doesn\'t support: valid, signed by the root', record: mldsaKeyRecord },
    {
      name: 'a reply mentioning a did:web identity, to its record, whose kind and id SHA3-256 made: valid, since what a body names is a value',
      record: addressable(1, { at: 620_000, kind: K.comment, slot: '4unqoouqxyh6y', body: { content: 'Hi, Alice.', mentions: [WEB_ALICE], parent: formatRecordUri(WEB_ALICE, SHA3_CID), ancestors: [formatRecordUri(WEB_ALICE, SHA3_CID)], depth: 1, refs: [{ uri: formatRecordUri(WEB_ALICE, SHA3_CID), id: SHA3_CID }] } }),
    },
    { name: 'a nickname for a did:web identity: valid', record: addressable(1, { at: 621_000, kind: K.nickname, slot: WEB_ALICE, body: {} }) },
    // Unions, and members a kind doesn't name (03 §5.13).
    { name: 'a card with an image, its variant named: valid', record: regular(1, { at: 640_000, kind: K.card, body: { content: 'A photo.', attachment: { variant: 'image', url: 'https://example.com/a.jpg', alt: 'A dog' } } }) },
    { name: 'a card with a poll: valid', record: regular(1, { at: 641_000, kind: K.card, body: { content: 'Which?', attachment: { variant: 'poll', options: ['tea', 'coffee'] } } }) },
    { name: 'a card with a link, a variant that is a named type: valid', record: regular(1, { at: 642_000, kind: K.card, body: { content: 'Read this.', attachment: { variant: 'link', url: 'https://example.com', title: 'Example' } } }) },
    {
      name: 'a card with members its kind doesn\'t name, in its body and in extra, which are open: valid',
      record: regular(1, { at: 645_000, kind: K.card, body: { content: 'Extras.', mood: 'happy', ratings: [{ stars: 5 }], extra: { source: 'https://example.com', clientVersion: 3 } } }),
    },
    { name: 'a card embedding a variant embed doesn\'t name, as it is open: valid', record: regular(1, { at: 646_000, kind: K.card, body: { content: 'Embedded.', embed: { variant: 'song', title: 'Ankh', durationMs: 180000 } } }) },
    { name: 'a card with an attachment of a variant attachment doesn\'t name: invalid, as it isn\'t open', record: regular(1, { at: 647_000, kind: K.card, body: { content: 'x', attachment: { variant: 'audio', url: 'https://example.com/a.mp3' } } }) },
    { name: 'a card with an attachment without its variant: invalid', record: regular(1, { at: 648_000, kind: K.card, body: { content: 'x', attachment: { url: 'https://example.com/a.jpg' } } }) },
    { name: 'a card with a poll that has a member of an image: invalid, as no variant is open', record: regular(1, { at: 649_000, kind: K.card, body: { content: 'x', attachment: { variant: 'poll', options: ['a', 'b'], url: 'https://example.com' } } }) },
    { name: 'a card with a member its kind doesn\'t name, in snake_case: invalid, as it isn\'t a member name', record: regular(1, { at: 652_000, kind: K.card, body: { content: 'x', client_version: 3 } }) },
    { name: 'a card with a member its kind doesn\'t name, holding a name that starts with $: invalid', record: regular(1, { at: 653_000, kind: K.card, body: { content: 'x', extra: { query: { $gt: 1 } } } }) },
    { name: 'a card with a member its kind doesn\'t name, holding null: invalid', record: regular(1, { at: 654_000, kind: K.card, body: { content: 'x', note: null } as unknown as Body }) },
    { name: 'a card embedding a record: valid', record: regular(1, { at: 655_000, kind: K.card, body: { content: 'Quoting.', embed: { variant: 'record', id: cidOf({ example: 'embedded' }) } } }) },
    {
      name: 'a card embedding a variant embed doesn\'t name, with an id that is no CID: valid, and nothing indexes its id, as no type names it',
      record: regular(1, { at: 656_000, kind: K.card, body: { content: 'Later.', embed: { variant: 'later', id: 'not a cid' } } }),
    },
    { name: 'a card embedding a variant whose name isn\'t a member name: invalid, as even a variant the kind doesn\'t name has one', record: regular(1, { at: 657_000, kind: K.card, body: { content: 'x', embed: { variant: 'Later!' } } }) },
    {
      name: 'a card with an image and a video in media, an array of a union: valid',
      record: regular(1, { at: 658_000, kind: K.card, body: { content: 'Two.', media: [{ variant: 'image', url: 'https://example.com/b.jpg' }, { variant: 'video', url: 'https://example.com/b.mp4', durationMs: 4000 }] } }),
    },
    { name: 'a nickname for a DID whose method is in uppercase: invalid, as it isn\'t well-formed', record: addressable(1, { at: 622_000, kind: K.nickname, slot: 'did:Web:alice.example', body: {} }) },
    { name: 'a statement whose author is a did:web identity: unsupported', record: createRecord({ author: WEB_ALICE, signer: heidi.signing(1), kind: K.statement, published: at(623_000), body: { content: 'From the web.' } }) },
    { name: 'a statement of a kind SHA3-256 made: unsupported', record: regular(1, { at: 624_000, kind: SHA3_CID, body: { content: 'A later kind.' } }) },
    {
      name: 'a statement whose key is a key record slot SHA3-256 made: unsupported',
      record: (() => {
        const { id: _, sig: __, ...rest } = regular(1, { at: 625_000, body: { content: 'A later slot.' } });
        const keyed = { ...rest, key: SHA3_CID };
        const recordId = cidOf(keyed);
        return { id: recordId, ...keyed, sig: heidi.signing(1).sign(recordId, CONTEXT.record) } as AnkhRecord;
      })(),
    },
    {
      name: 'a statement whose id is a CID SHA3-256 made: unsupported',
      record: { ...regular(1, { at: 626_000, body: { content: 'A later id.' } }), id: SHA3_CID },
    },
    { name: 'a statement with a member a later version may add: unsupported', record: extended(626_100, { later: 'x' }) },
    { name: 'a statement with a member a later version may add, which its id doesn\'t cover: unsupported, not invalid, as this version can\'t know that', record: extended(626_200, { later: 'x' }, false) },
    { name: 'a statement with a member whose name is in no form for one: invalid', record: extended(626_300, { _later: 'x' }) },
    { name: 'a statement signed with meta in it: invalid, as meta is never part of a record', record: extended(626_400, { meta: { seq: 1 } }) },
    { name: 'a statement with a relay\'s meta left on it, which its id doesn\'t cover: invalid', record: extended(626_500, { meta: { seq: 1 } }, false) },
    { name: 'a statement signed by the ML-DSA-44 key: unsupported', record: createRecord({ author: id, signer: mldsa, kind: K.statement, published: at(627_000), body: { content: 'Signed with ML-DSA.' } }) },
  ];
  const lookup = kinds(...VECTOR_KINDS.map((n) => VECTOR_DEFINITIONS[n]));
  const checked = cases.map((c) => ({ ...c, expected: validateRecord(c.record, keyRecords, lookup) }));

  const states = [heidi.signing(0), heidi.signing(1), heidi.signing(2), chess].map((k) => resolveKey(id, k.id, keyRecords)!);

  // Queries over the valid records above, as a store holds them (08).
  const store = new Store(() => T0 + 20_000_000_000);
  teach(store);
  const stored = [...keyRecords, ...checked.filter((c) => c.expected.valid).map((c) => c.record as AnkhRecord)];
  for (const e of stored) store.put(e);
  const follows = { $from: { kind: K.follow, author: id, 'body.subject': { $gte: 'did:key:', $lt: 'did:key;' } }, $select: 'body.subject' };
  const mutes = { $from: { kind: K.mute, author: id }, $select: 'body.subject' };
  const privately = { $from: { kind: K['private-follow'], author: id, 'body.subject': { $gte: 'did:key:', $lt: 'did:key;' } }, $select: 'body.subject' };
  /** Someone else, for queries asked as them. */
  const outsider = makeIdentity('vector/judy').identity;
  const queries = [
    { name: 'current posts, newest published first', query: { where: { kind: K.post } } },
    { name: 'current statements, newest published first', query: { where: { kind: K.statement } } },
    { name: 'every version of the laptop essay', query: { where: { kind: K.essay, slot }, versions: 'all' } },
    { name: 'the laptop essay\'s address: its current version, the one with the latest updated', query: { where: { author: id, kind: K.essay, slot } } },
    { name: 'a body array field: only records whose kinds index it, so not the phone note', query: { where: { 'body.topics': 'ankh' } } },
    { name: 'a negation on a body path: still only records whose kinds index it', query: { where: { kind: { $in: [K.post, K.note] }, 'body.topics': { $ne: 'nostr' } } } },
    { name: 'a range on an array: both bounds met by one element, so not ["ankh", "pq"], whose elements each meet only one', query: { where: { 'body.topics': { $gt: 'b', $lt: 'p' } } } },
    { name: 'the same bounds as separate conditions: each finds its own element', query: { where: { $and: [{ 'body.topics': { $gt: 'b' } }, { 'body.topics': { $lt: 'p' } }] } } },
    { name: 'a path indexed only text: conditions on it are never decided', query: { where: { 'body.content': 'Hi from Ivy.' } } },
    { name: 'several authors and kinds', query: { where: { author: { $in: [id, ivy.identity] }, kind: { $in: [K.post, K.profile] } }, sort: { published: 1 } } },
    { name: 'every version of every kind but keys, by updated: a regular record\'s is its published', query: { where: { kind: { $nin: [SIGNING_KEY_KIND] } }, versions: 'all', limit: 100 } },
    { name: 'updated in a window: regular records by their published, addressable ones by their updated', query: { where: { kind: { $nin: [SIGNING_KEY_KIND] }, updated: { $gte: at(195_000), $lt: at(390_000) } }, versions: 'all' } },
    { name: 'records published at the same moment: ties go by id, in the direction of the sort, the greatest first here', query: { where: { kind: K.statement, published: at(600_000) } } },
    { name: 'the same, oldest first: ties by id, the least first', query: { where: { kind: K.statement, published: at(600_000) }, sort: { published: 1 } } },
    { name: 'statements in the order the store took them, that of the key records in keys.json and then the valid records in records.json: meta.seq', query: { where: { kind: K.statement }, sort: { 'meta.seq': 1 } } },
    { name: 'sorted by a body path its kind indexes sort, the cheapest first; an offer with no price is left out', query: { where: { kind: K.offer }, sort: { 'body.price': 1 } } },
    { name: 'published in a window', query: { where: { kind: { $nin: [SIGNING_KEY_KIND] }, published: { $gte: at(150_000), $lt: at(390_000) } } } },
    { name: 'autocomplete on a profile name', query: { where: { kind: K.profile, 'body.name': { $prefix: 'hei' } } } },
    { name: 'topics that are there: an empty array is as if it were absent', query: { where: { 'body.topics': { $exists: true } } } },
    { name: 'a home feed: posts by the identities Heidi follows', query: { where: { kind: K.post, author: { $in: follows } } } },
    { name: 'posts by anyone but those Heidi mutes, asked by her: a mute\'s subject joined with the author', query: { where: { kind: K.post, author: { $nin: mutes } } }, as: id },
    { name: 'the same asked by Ivy, who can\'t read Heidi\'s mutes: every post', query: { where: { kind: K.post, author: { $nin: mutes } } }, as: ivy.identity },
    { name: 'comments not under a thread Heidi mutes, asked by her: the same mutes joined with their ancestors', query: { where: { kind: K.comment, 'body.ancestors': { $nin: mutes } } }, as: id },
    { name: 'Heidi\'s mutes, asked by Ivy: nothing', query: { where: { kind: K.mute } }, as: ivy.identity },
    { name: 'reports to a relay\'s operator, asked by them', query: { where: { kind: K.report, 'body.to': operator } }, as: operator },
    { name: 'those of one post, asked by whoever made them', query: { where: { kind: K.report, 'body.subject': ivyPublicPost } }, as: id },
    { name: 'reports of Ivy, asked by her: nothing', query: { where: { kind: K.report, 'body.subject': ivy.identity } }, as: ivy.identity },
    { name: 'the same from all she follows: what isn\'t an identity is no author\'s', query: { where: { kind: K.post, author: { $in: { $from: { kind: K.follow, author: id }, $select: 'body.subject' } } } } },
    { name: 'all Heidi follows, wherever it is', query: { where: { kind: K.follow, author: id } } },
    { name: 'whom Heidi follows on Nostr: a range on how the URI begins, as ; comes after :', query: { where: { kind: K.follow, author: id, 'body.subject': { $gte: 'nostr:', $lt: 'nostr;' } } } },
    { name: 'the threads she follows on Ankh', query: { where: { kind: K.follow, author: id, 'body.subject': { $gte: 'ankh:', $lt: 'ankh;' } } } },
    { name: 'Ivy\'s followers', query: { where: { kind: K.follow, 'body.subject': ivy.identity } } },
    { name: 'Ivy\'s notifications: what mentions her, and follows of her', query: { where: { $or: [{ 'body.mentions': ivy.identity }, { kind: K.follow, 'body.subject': ivy.identity }] } } },
    { name: 'full text over every kind\'s text paths: words in a profile\'s bio', query: { where: { $text: 'testing ankh' } } },
    { name: 'full text: a quoted phrase, its words together and in order', query: { where: { $text: '"testing ankh"' } } },
    { name: 'full text: the same words in another order are not the phrase', query: { where: { $text: '"ankh testing"' } } },
    { name: 'full text: a word excluded with -, here the typo of an earlier version', query: { where: { $text: 'laptop -helo' } } },
    { name: 'full text: a phrase excluded', query: { where: { $text: 'laptop -"hello from"' } } },
    { name: 'records with at least 16 bits of work by hashwx: meta.work.hashwx, worked out from the record', query: { where: { 'meta.work.hashwx': { $gte: 16 } } } },
    { name: 'posts with less than 16 bits of work', query: { where: { kind: K.post, 'meta.work.hashwx': { $lt: 16 } } } },
    { name: 'full text, with an exact condition, best matches first', query: { where: { 'body.topics': 'ankh', $text: 'laptop hello' }, sort: { 'meta.score': -1 } } },
    { name: 'records of at most 2,000 bytes in canonical form, signature and all: meta.bytes', query: { where: { 'meta.bytes': { $lte: 2_000 } }, limit: 100 } },
    { name: 'posts mentioning a did:web identity, a value like any other identity', query: { where: { kind: K.post, 'body.mentions': WEB_ALICE } } },
    { name: 'cards with a poll: a union\'s variant, indexed exact', query: { where: { kind: K.card, 'body.attachment.variant': 'poll' } } },
    { name: 'cards whose attachment is at a URL: a path through the variants that have it', query: { where: { kind: K.card, 'body.attachment.url': 'https://example.com/a.jpg' } } },
    { name: 'cards by a member their kind doesn\'t name: never decided, as nothing indexes it', query: { where: { author: id, 'body.mood': 'happy' } } },
    { name: 'cards whose attachment is at the URL of a link, a variant that is a ref: none, as a path doesn\'t go through a ref', query: { where: { kind: K.card, 'body.attachment.url': 'https://example.com' } } },
    { name: 'cards embedding a variant: it is indexed, of a variant the kind doesn\'t name too', query: { where: { kind: K.card, 'body.embed.variant': { $in: ['record', 'later'] } } } },
    { name: 'cards by an embed\'s id: only the variant that names it, not one the kind doesn\'t name', query: { where: { kind: K.card, 'body.embed.id': { $exists: true } } } },
    { name: 'cards with a video in media: the variants of an array of a union', query: { where: { kind: K.card, 'body.media.variant': 'video' } } },
    { name: 'posts with a video', query: { where: { kind: K.post, 'body.media.variant': 'video' } } },
    { name: 'cards by a URL in media: a path through an array of a union', query: { where: { kind: K.card, 'body.media.url': 'https://example.com/b.jpg' } } },
    // What a client can check (08 §7).
    { name: 'accept with the defaults written out: the same as without', query: { where: { kind: K.post }, accept: { did: ['key'], root: ['slhdsa-sha2-128s-pub'], signing: ['falcon-512-pub'], encryption: ['mlkem-768-pub'], cid: ['raw/sha2-256'] } } },
    {
      name: 'accept with values and a member the relay doesn\'t know: ignored, so the same again',
      query: { where: { kind: K.post }, accept: { signing: ['falcon-512-pub', 'mldsa-44-pub'], cid: ['raw/sha2-256', 'raw/sha3-256'], enc: ['mlkem-1024-pub'] } },
    },
    { name: 'accept naming only a type of signing key the relay doesn\'t know: of Heidi\'s, only her key records and encryption key, which her root signs', query: { where: { author: id }, accept: { signing: ['mldsa-44-pub'] } } },
    { name: 'Heidi\'s encryption key, asked with a type the relay doesn\'t know beside its own: hers', query: { where: { author: id, kind: K['encryption-key'] }, accept: { encryption: ['mlkem-1024-pub', 'mlkem-768-pub'] }, limit: 1 } },
    { name: 'accept naming only a type of encryption key the relay doesn\'t know: of Heidi\'s key records and encryption key, only the key records', query: { where: { author: id, kind: { $in: [SIGNING_KEY_KIND, K['encryption-key']] } }, accept: { encryption: ['mlkem-1024-pub'] } } },
    { name: 'accept naming only did:web: nothing', query: { where: { kind: K.post }, accept: { did: ['web'] } } },
    { name: 'accept naming only raw CIDs of SHA3-256: nothing, as every record has CIDs of SHA-256', query: { where: { author: id }, accept: { cid: ['raw/sha3-256'] } } },
    { name: 'a home feed asked with an accept that lets no record a signing key signed through: nothing', query: { where: { kind: K.post, author: { $in: follows } }, accept: { signing: [] } } },
    { name: 'every record that deletes others, of any kind: meta.deletes', query: { where: { 'meta.deletes': { $exists: true } } } },
    { name: 'what deleted a record, and all it deletes', query: { where: { 'meta.deletes': mistaken.id }, fields: { kind: 1, 'meta.deletes': 1 } } },
    { name: 'corrections that delete nothing', query: { where: { kind: K.correction, 'meta.deletes': { $exists: false } } } },
    { name: 'an essay by its address, its one URI: meta.uri', query: { where: { 'meta.uri': formatAddress(id, K.essay, slot) } } },
    { name: 'posts with reactions: their URIs joined with the reactions\' subjects', query: { where: { kind: K.post, 'meta.uri': { $in: { $from: { kind: K.reaction }, $select: 'body.subject' } } } } },
    { name: 'bookmarked records: their URIs joined with the bookmarks\' slots', query: { where: { 'meta.uri': { $in: { $from: { kind: K.bookmark }, $select: 'slot' } } } } },
    { name: 'reactions with one custom emoji, by its cid', query: { where: { kind: K.reaction, 'body.reactions': blobcat.cid } } },
    { name: 'reactions and reposts mentioning Ivy, as comments answering her do', query: { where: { kind: { $in: [K.reaction, K.repost] }, 'body.mentions': ivy.identity } } },
    { name: 'apps with a build for Android on AArch64, whether it says so or runs on any processor', query: { where: { kind: K.app, 'body.builds': { $elemMatch: { os: 'android', $or: [{ arches: 'aarch64' }, { arches: { $exists: false } }] } } } } },
    { name: 'apps with a Flatpak for Android, which no one build is: nothing', query: { where: { kind: K.app, 'body.builds': { $elemMatch: { os: 'android', type: FLATPAK } } } } },
    { name: 'apps that open posts', query: { where: { kind: K.app, 'body.opens.kinds': K.post } } },
    { name: 'what was made with an app, as each record says: client', query: { where: { client: lantern } } },
    { name: 'copies of a Nostr note, as each says: source', query: { where: { source: NOSTR_NOTE } } },
    { name: 'statements that are a copy of nothing', query: { where: { kind: K.statement, source: { $exists: false } } } },
    { name: 'an app\'s releases, the latest first, though the one before was edited since', query: { where: { kind: K['app-release'], author: id, 'body.app': lantern } } },
    { name: 'its withdrawn releases: one stays so, whatever is published after', query: { where: { kind: K['app-release'], author: id, 'body.app': lantern, 'body.state': 'withdrawn' } } },
    { name: 'the latest release that an updater on Linux takes, none withdrawn', query: { where: { kind: K['app-release'], author: id, 'body.app': lantern, 'body.channel': 'stable', 'body.state': { $ne: 'withdrawn' }, 'body.files': { $elemMatch: { type: FLATPAK, arches: 'x86_64' } } }, limit: 1 } },
    { name: 'an image\'s tags, the last pushed first', query: { where: { kind: K['container-image'], author: id, 'body.name': 'lantern' }, sort: { updated: -1 } } },
    { name: 'every tag that names one manifest now', query: { where: { kind: K['container-image'], 'body.manifest.cid': imageBody('latest').manifest.cid } } },
    { name: 'issues that are open: neither withdrawn, nor closed by the repository\'s author, whatever others say', query: { where: { kind: K.issue, 'body.repository': repository, 'body.withdrawn': { $ne: true }, 'meta.uri': { $nin: { $from: { kind: K['issue-status'], author: id, 'body.repository': repository, 'body.status': { $in: ['closed', 'merged'] } }, $select: 'body.subject' } } } } },
    { name: 'pull requests for a branch', query: { where: { kind: K['pull-request'], 'body.repository': repository, 'body.branch': 'main' } } },
    { name: 'copies of a project, by the first commit', query: { where: { kind: K.repository, 'body.firstCommit': gitObject('first') } } },
    { name: 'posts by those Heidi follows in private, asked by her', query: { where: { kind: K.post, author: { $in: privately } } }, as: id },
    { name: 'the same, asked by someone else: none', query: { where: { kind: K.post, author: { $in: privately } } }, as: outsider },
    { name: 'who follows Ivy in private, asked by Ivy: none, as only a follow\'s author reads it', query: { where: { kind: K['private-follow'], 'body.subject': ivy.identity } }, as: ivy.identity },
    { name: 'all that Heidi encrypts for herself, asked by her', query: { where: { kind: { $in: [K.draft, K['private-bookmark'], K['known-accounts']] } }, sort: { updated: -1 } }, as: id },
    { name: 'the thread under a web page: comments with its URL among their ancestors', query: { where: { kind: K.comment, 'body.ancestors': 'https://example.com/why-ankh' } } },
    { name: 'direct replies to a web page: its URL as their parent', query: { where: { kind: K.comment, 'body.parent': 'https://example.com/why-ankh' } } },
    { name: 'the thread under a web page to depth 1: its replies alone, by depth', query: { where: { kind: K.comment, 'body.ancestors': 'https://example.com/why-ankh', 'body.depth': { $lte: 1 } } } },
    { name: 'the thread under a web page, a level at a time: sorted by depth', query: { where: { kind: K.comment, 'body.ancestors': 'https://example.com/why-ankh' }, sort: { 'body.depth': 1 } } },
    { name: 'what is under a comment, however deep: its address among their ancestors', query: { where: { kind: K.comment, 'body.ancestors': formatAddress(id, K.comment, 'mhlyb7qkmzmjd') } } },
    { name: 'comments on Ivy\'s posts: their parents joined with her posts\' URIs', query: { where: { kind: K.comment, 'body.parent': { $in: { $from: { kind: K.post, author: ivy.identity }, $select: 'meta.uri' } } } } },
    { name: 'posts mentioning a Nostr account, by its nostr: URI', query: { where: { kind: K.post, 'body.mentions': FIATJAF } } },
    { name: 'comments mentioning Ivy, as those answering her do', query: { where: { kind: K.comment, 'body.mentions': ivy.identity } } },
    // Kinds that others' records are joined to.
    { name: 'the lists that Ivy is on', query: { where: { kind: K.list, 'body.items.subject': ivy.identity } } },
    { name: 'a playlist with the tracks on it', query: { where: { kind: K.list, author: id, slot: 'road-trip' }, include: [{ where: { 'meta.uri': { $in: { $select: 'body.items.subject' } } } }] } },
    { name: 'the albums that a track is on', query: { where: { kind: K['music-album'], 'body.tracks': formatAddress(id, K['music-track'], 'r5mkw3ztq2yha') } } },
    { name: 'an album with its tracks', query: { where: { kind: K['music-album'], author: id, slot: 'snow' }, include: [{ where: { 'meta.uri': { $in: { $select: 'body.tracks' } } } }] } },
    { name: 'posts by the people on a list', query: { where: { kind: K.post, author: { $in: { $from: { kind: K.list, author: id, slot: 'cryptographers' }, $select: 'body.items.subject' } } } } },
    { name: 'votes for a poll\'s second option', query: { where: { kind: K['poll-vote'], 'body.choices': 1 } } },
    { name: 'events on from the 17th up to the 26th, the first first: one without an end too, but not one over by then', query: { where: { kind: K['calendar-event'], 'body.start': { $lt: '2027-01-26T00:00:00.000Z' }, $or: [{ 'body.end': { $gt: '2027-01-17T00:00:00.000Z' } }, { 'body.start': { $gte: '2027-01-17T00:00:00.000Z' } }] }, sort: { 'body.start': 1 } } },
    { name: 'events on the 25th: the one that started the day before', query: { where: { kind: K['calendar-event'], 'body.start': { $lt: '2027-01-26T00:00:00.000Z' }, $or: [{ 'body.end': { $gt: '2027-01-25T00:00:00.000Z' } }, { 'body.start': { $gte: '2027-01-25T00:00:00.000Z' } }] } } },
    { name: 'events near a place, by the start of their geohash', query: { where: { kind: K['calendar-event'], 'body.geohash': { $prefix: 'u0qf' } } } },
    { name: 'events not cancelled', query: { where: { kind: K['calendar-event'], 'body.cancelled': { $ne: true } } } },
    { name: 'events that Heidi said she\'s coming to', query: { where: { kind: K['calendar-event'], 'meta.uri': { $in: { $from: { kind: K.rsvp, author: id, 'body.status': 'accepted' }, $select: 'body.subject' } } } } },
    { name: 'tips in one currency, the largest first', query: { where: { kind: K.tip, 'body.paid.currency': 'msat' }, sort: { 'body.paid.amount': -1 } } },
    { name: 'tips to Ivy that may be checked, as they name a payment', query: { where: { kind: K.tip, 'body.recipient': ivy.identity, 'body.transaction': { $exists: true } } } },
    // To hear, watch and read, and what people say of it.
    { name: 'all that Ivy is credited in, of every kind', query: { where: { kind: { $in: [K['music-track'], K['podcast-episode'], K.podcast, K.publication] }, 'body.credits.uri': ivy.identity } } },
    { name: 'tracks as someone types a name: the start of their title, or of anyone\'s in their credits', query: { where: { kind: K['music-track'], $or: [{ 'body.title': { $prefix: 'trad' } }, { 'body.credits.name': { $prefix: 'trad' } }] } } },
    { name: 'a podcast\'s episodes, without its trailers', query: { where: { kind: K['podcast-episode'], author: id, 'body.podcast': formatAddress(id, K.podcast, 'above-the-trees'), 'body.type': { $ne: 'trailer' } } } },
    { name: 'the podcast that has a feed', query: { where: { kind: K.podcast, 'body.identifiers': 'https://heidi.example/podcast.xml' } } },
    { name: 'what\'s live at a time: neither what\'s over nor what\'s to come', query: { where: { kind: K['live-stream'], 'body.liveUntil': { $gt: '2027-01-20T17:20:00.000Z' } } } },
    { name: 'the same, once its program has stopped for that long: none', query: { where: { kind: K['live-stream'], 'body.liveUntil': { $gt: '2027-01-20T17:30:00.000Z' } } } },
    { name: 'packs with an emoji', query: { where: { kind: K['emoji-pack'], 'body.emojis.cid': blobcat.cid } } },
    { name: 'who has earned a badge', query: { where: { kind: K['badge-award'], author: id, 'body.badge': formatAddress(id, K.badge, 'first-light') } } },
    { name: 'records with a topic that Heidi follows, asked by her', query: { where: { 'body.topics': { $in: { $from: { kind: K['topic-follow'], author: id }, $select: 'body.topic' } }, kind: { $in: [K.post, K['emoji-pack']] } } }, as: id },
    { name: 'the same topics, asked for by someone else: none, as only a topic follow\'s author reads it', query: { where: { 'body.topics': { $in: { $from: { kind: K['topic-follow'], author: id }, $select: 'body.topic' } }, kind: { $in: [K.post, K['emoji-pack']] } } }, as: outsider },
    { name: 'reviews of a book that gave it 9, whichever app they\'re by', query: { where: { kind: K.review, 'body.subject': 'urn:isbn:9783161484100', 'body.rating': 9 } } },
    { name: 'what\'s for sale in a currency up to an amount, the cheapest first', query: { where: { kind: K['classified-ad'], 'body.type': 'sale', 'body.price.currency': 'CHF', 'body.price.amount': { $lte: 20_000 }, 'body.state': { $ne: 'closed' } }, sort: { 'body.price.amount': 1 } } },
    { name: 'classified ads near a place, still to be had', query: { where: { kind: K['classified-ad'], 'body.geohash': { $prefix: 'u0qf' }, 'body.state': { $exists: false } } } },
    // One of each author (08 §5.1).
    { name: 'the latest post of each author', query: { where: { kind: K.post }, distinct: 'author' } },
    { name: 'the first post of each author', query: { where: { kind: K.post }, sort: { published: 1 }, distinct: 'author' } },
    { name: 'the latest statement, essay or wrap of each author, asked by Ivy: none by nobody', query: { where: { kind: { $in: [K.statement, K.essay, K.wrap] } }, distinct: 'author' }, as: ivy.identity },
    // Readers (08 §12).
    { name: 'wraps to Ivy, asked by Ivy', query: { where: { kind: K.wrap, 'body.to': ivy.identity } }, as: ivy.identity },
    { name: 'wraps carrying rooms, asked by Ivy: hers', query: { where: { kind: K.wrap, 'body.kind': K.room } }, as: ivy.identity },
    { name: 'wraps carrying statements, asked by Ivy: none', query: { where: { kind: K.wrap, 'body.kind': K.statement } }, as: ivy.identity },
    { name: 'wraps sealed to Ivy\'s encryption key, asked by Ivy', query: { where: { kind: K.wrap, 'body.key': keySlot(ivy.identity, kem('vector/ivy').key) } }, as: ivy.identity },
    { name: 'what is said in a room, asked anonymously by its locator', query: { where: { kind: K['room-record'], 'body.locator': locator } } },
    { name: 'the same, by $in', query: { where: { kind: { $in: [K['room-record'], K.post] }, 'body.locator': { $in: [locator, roomLocator({ slot: room.slot, body: { secret: b64u.encode(seed('vector/room/other', 32)) } })] } } } },
    { name: 'what an app asks for, asked anonymously by its pairing URI\'s identity and the locator its secret gives', query: { where: { kind: K['connection-request'], author: app.identity, 'body.locator': connectionRequestLocator(pairing().secret) } } },
    { name: 'the same without the locator: none', query: { where: { kind: K['connection-request'], author: app.identity } } },
    { name: 'every room record: none, as an unlisted kind\'s are found only by the value they\'re at', query: { where: { kind: K['room-record'] } } },
    { name: 'room records by whether they have a locator: none, as that names no value', query: { where: { kind: K['room-record'], 'body.locator': { $exists: true } } } },
    { name: 'a room record by its id: none', query: { where: { id: roomRecord.id } } },
    { name: 'records by a room\'s locator, by a filter that names no kind: none', query: { where: { 'body.locator': locator } } },
    { name: 'every wrap, asked by Ivy: only hers', query: { where: { kind: K.wrap } }, as: ivy.identity },
    { name: 'wraps to Ivy, asked by someone else: nothing', query: { where: { kind: K.wrap, 'body.to': ivy.identity } }, as: outsider },
    { name: 'records to Ivy by nobody, asked by Ivy, by a filter that names no kind: nothing, as a kind with readers must be named', query: { where: { author: 'did:null:null', 'body.to': ivy.identity } }, as: ivy.identity },
    { name: 'wraps to Ivy, asked by Ivy with an accept that names no DID method, root or signing key: hers, as a record by nobody has none of them', query: { where: { kind: K.wrap }, accept: { did: [], root: [], signing: [] } }, as: ivy.identity },
    { name: 'the key records of the keys that signed the current posts, by slot (07 §3)', query: { where: { kind: SIGNING_KEY_KIND, slot: { $in: [...new Set(store.query({ where: { kind: K.post } }).map((e) => e.key!))].sort() } } } },
  ].map((q) => ({ ...q, expected: store.query(q.query, undefined, q.as).map((e) => e.id) }));
  // What a relay sends for queries with fields (08 §6).
  const answers = [
    { name: 'posts without their signatures', query: { where: { kind: K.post }, fields: { sig: 0 } } },
    { name: 'the titles of articles, with their URIs', query: { where: { kind: K.essay }, fields: { published: 1, 'body.title': 1, 'meta.uri': 1 } } },
    { name: 'whole records with meta values: their size and work', query: { where: { kind: K.post }, fields: { 'meta.bytes': 1, 'meta.work.hashwx': 1 } } },
    { name: 'ids and relevance of a full-text search, best first', query: { where: { $text: 'laptop hello' }, sort: { 'meta.score': -1 }, fields: { id: 1, 'meta.score': 1 } } },
  ].map((q) => ({ ...q, expected: store.answer(q.query) }));
  // Pages with what their includes find (08 §9), as ids: the records', and the included ones', in the order sent.
  const profiles = { where: { kind: K.profile, slot: '', author: { $in: { $select: 'author' } } } };
  const keys = { where: { kind: SIGNING_KEY_KIND, slot: { $in: { $select: 'key' } } } };
  const parents = { where: { 'meta.uri': { $in: { $select: 'body.parent' } } } };
  const pages = [
    { name: 'posts with their authors\' profiles, and the keys of both', query: { where: { kind: K.post }, include: [profiles, keys] } },
    { name: 'issues with their statuses, by the repository\'s author', query: { where: { kind: { $in: [K.issue, K['pull-request']] }, 'body.repository': repository }, include: [{ where: { kind: K['issue-status'], author: id, 'body.subject': { $in: { $select: 'meta.uri' } } } }] } },
    { name: 'comments with what they answer, by its URI, if a record, and then the keys of both', query: { where: { kind: K.comment }, include: [parents, keys] } },
    { name: 'the same, the keys first: only those of the page, as an include sees only what is before it', query: { where: { kind: K.comment }, include: [keys, parents] } },
    { name: 'posts with Heidi\'s reactions to them: a field the slot is made from, by one author', query: { where: { kind: K.post }, include: [{ where: { kind: K.reaction, author: id, 'body.subject': { $in: { $select: 'meta.uri' } } } }] } },
    { name: 'posts with Heidi\'s bookmarks of them: slots, by one author', query: { where: { kind: K.post }, include: [{ where: { kind: K.bookmark, author: id, slot: { $in: { $select: 'meta.uri' } } } }] } },
    { name: 'posts and reposts by one author, with what was reposted and its author\'s profile', query: { where: { kind: { $in: [K.post, K.repost] }, author: id }, include: [{ where: { 'meta.uri': { $in: { $select: 'body.subject' } } } }, profiles] } },
    { name: 'Heidi\'s key records with their keys: none, as her root signed them', query: { where: { kind: SIGNING_KEY_KIND, author: id }, include: [keys] } },
    { name: 'wraps to Ivy with their keys, asked by Ivy: none, as the key of a record by nobody is null', query: { where: { kind: K.wrap }, include: [keys] }, as: ivy.identity },
  ].map((q: { name: string; query: Record<string, unknown>; as?: string }) => {
    const page = store.page(q.query, { viewer: q.as });
    return { ...q, expected: { records: page.records.map((e) => e.id), included: page.included!.map((e) => e.id) } };
  });
  // Queries with a sort there isn't (08 §1), or whose includes aren't lookups, or are malformed (08 §9); and anonymous ones that name a kind with readers (08 §12).
  const refused = [
    { name: 'an include of the comments on each post: any number of them', query: { where: { kind: K.post }, include: [{ where: { kind: K.comment, 'body.parent': { $in: { $select: 'meta.uri' } } } }] } },
    { name: 'an include by author without a slot', query: { where: { kind: K.post }, include: [{ where: { kind: K.profile, author: { $in: { $select: 'author' } } } }] } },
    { name: 'an include by slot without an author, in a kind whose slots aren\'t made from theirs', query: { where: { kind: K.post }, include: [{ where: { kind: K.bookmark, slot: { $in: { $select: 'meta.uri' } } } }] } },
    { name: 'an include by the field a slot is made from, without an author', query: { where: { kind: K.post }, include: [{ where: { kind: K.reaction, 'body.subject': { $in: { $select: 'meta.uri' } } } }] } },
    { name: 'an include by a field the kind\'s slots aren\'t made from, though it names an author', query: { where: { kind: K.post }, include: [{ where: { kind: K.comment, author: id, 'body.parent': { $in: { $select: 'meta.uri' } } } }] } },
    { name: 'an include that selects nothing', query: { where: { kind: K.post }, include: [{ where: { kind: K.profile, slot: '', author: id } }] } },
    { name: 'an include that selects inside $and', query: { where: { kind: K.post }, include: [{ where: { $and: [{ id: { $in: { $select: 'body.quote' } } }] } }] } },
    { name: 'an include with a limit', query: { where: { kind: K.post }, include: [{ ...profiles, limit: 1 }] } },
    { name: 'a sort by meta.work.hashwx, which relays don\'t read in order', query: { where: { kind: K.post }, sort: { 'meta.work.hashwx': -1 } } },
    { name: 'a sort by meta.received, which isn\'t an order: meta.seq is', query: { where: { kind: K.post }, sort: { 'meta.received': 1 } } },
    { name: 'a sort by a field of a relay\'s own that this one doesn\'t give', query: { where: { kind: K.post }, sort: { 'meta.hot': -1 } } },
    { name: 'one record of each kind: only author can be distinct', query: { where: {}, distinct: 'kind' } },
    { name: 'one of each author, by relevance', query: { where: { $text: 'laptop hello' }, sort: { 'meta.score': -1 }, distinct: 'author' } },
    { name: 'no includes', query: { where: { kind: K.post }, include: [] } },
    { name: '$select without $from in a query\'s own where', query: { where: { author: { $in: { $select: 'author' } } } } },
    { name: 'a page of none', query: { where: { kind: K.post }, limit: 0 } },
    { name: 'cards by a member their kind doesn\'t name, so nothing could match', query: { where: { kind: K.card, 'body.mood': 'happy' } } },
    { name: 'the same, in $or, beside what could match', query: { where: { kind: K.card, $or: [{ 'body.mood': 'happy' }, { author: id }] } } },
    { name: 'a sort by a path that no kind it names indexes sort', query: { where: { kind: K.post }, sort: { 'body.topics': 1 } } },
    { name: 'a subquery on a path that the kind it names doesn\'t index', query: { where: { author: { $in: { $from: { kind: K.follow, 'body.name': 'x' }, $select: 'body.subject' } } } } },
    { name: 'wraps named only in $or, where no filter finds them', query: { where: { $or: [{ kind: K.post }, { kind: K.wrap }] } } },
    { name: 'wraps to Ivy, asked anonymously', query: { where: { kind: K.wrap, 'body.to': ivy.identity } } },
    { name: 'who Heidi follows in private, asked anonymously', query: { where: { kind: K['private-follow'], author: id } } },
    { name: 'posts and wraps, asked anonymously', query: { where: { kind: { $in: [K.post, K.wrap] } } } },
    { name: 'posts by those wraps are to, asked anonymously', query: { where: { kind: K.post, author: { $in: { $from: { kind: K.wrap }, $select: 'body.to' } } } } },
  ].map((q) => {
    try {
      store.page(q.query);
    } catch (err) {
      if (err instanceof AnkhError) return { ...q, error: err.code };
      throw err;
    }
    throw new Error('should be refused: ' + q.name);
  });
  // Counts over the same store (08 §11).
  const counts = [
    { name: 'current posts: one per address', query: { where: { kind: K.post } } },
    { name: 'current statements: one per regular record', query: { where: { kind: K.statement } } },
    { name: 'articles: one per address, though it has several versions', query: { where: { kind: K.essay } } },
    { name: 'every version of the laptop essay', query: { where: { kind: K.essay, slot }, versions: 'all' } },
    { name: 'reactions to Ivy\'s post', query: { where: { kind: K.reaction, 'body.subject': ivyPostAddress } } },
    { name: 'people who reacted to Ivy\'s post with one emoji', query: { where: { kind: K.reaction, 'body.subject': ivyPostAddress, 'body.reactions': '❤️' } } },
    { name: 'records with the topic ankh: regular records and addresses together', query: { where: { 'body.topics': 'ankh' } } },
    { name: 'posts by the identities Heidi follows', query: { where: { kind: K.post, author: { $in: follows } } } },
    { name: 'Heidi\'s drafts, counted for her', query: { where: { kind: K.draft } }, as: id },
    { name: 'Heidi\'s drafts, counted for someone else: none', query: { where: { kind: K.draft, author: id } }, as: outsider },
    { name: 'posts, counted with an accept that lets no record a signing key signed through: none', query: { where: { kind: K.post }, accept: { signing: [] } } },
    { name: 'notes, counted with an accept naming only raw CIDs of SHA3-256: none', query: { where: { kind: K.note }, accept: { cid: ['raw/sha3-256'] } } },
    { name: 'what is said in a room, counted anonymously by its locator', query: { where: { kind: K['room-record'], 'body.locator': locator } } },
    { name: 'every room record, counted: none', query: { where: { kind: K['room-record'] } } },
    { name: 'wraps, counted for Ivy: hers', query: { where: { kind: K.wrap } }, as: ivy.identity },
    { name: 'the authors of current posts', query: { where: { kind: K.post }, distinct: 'author' } },
    { name: 'the authors of every version of every essay', query: { where: { kind: K.essay }, versions: 'all', distinct: 'author' } },
    { name: 'the authors of wraps, counted for Ivy: none, as nobody is no author', query: { where: { kind: K.wrap }, distinct: 'author' }, as: ivy.identity },
  ].map((q: { name: string; query: { where: Record<string, unknown>; versions?: string; distinct?: string; accept?: Record<string, string[] | undefined> }; as?: string }) => {
    return { ...q, expected: store.count(q.query, undefined, q.as) };
  });
  // Counts in ranges of time (08 §11.1), over the same store.
  const everyPost = store.query({ where: { kind: K.post }, sort: { updated: 1 } });
  // Counts by value, over the same store (08 §11.2).
  const countsBy = [
    { name: 'posts and notes by each of two people', query: { where: { kind: { $in: [K.post, K.note] }, author: { $in: [ivy.identity, id] } }, by: 'author' } },
    { name: 'what Heidi wrote, by kind', query: { where: { author: id, kind: { $in: [K.card, K.post, K.reaction] } }, by: 'kind' } },
    { name: 'by topic, one of which nobody wrote on; a post on both is in each, and once in the count', query: { where: { kind: K.post, 'body.topics': { $in: ['ankh', 'nothing', 'quantum'] } }, by: 'body.topics' } },
    { name: 'the same, of who wrote them', query: { where: { kind: K.post, 'body.topics': { $in: ['ankh', 'nothing', 'quantum'] } }, by: 'body.topics', distinct: 'author' } },
  ].map((q) => ({ ...q, expected: store.countBy(q.query) }));
  const splits = [
    { name: 'posts, in at most four ranges', query: { where: { kind: K.post }, split: 4 } },
    { name: 'posts, in more ranges than there are posts: one for each time', query: { where: { kind: K.post }, split: 256 } },
    { name: 'posts from one range alone, as whoever compares them asks next', query: { where: { kind: K.post, $and: [{ updated: { $gte: timeOf(everyPost[4]!), $lt: timeOf(everyPost[8]!) } }] }, split: 2 } },
    { name: 'everything public, by updated, or published if it has none', query: { where: {}, split: 3 } },
    { name: 'every version of the laptop essay', query: { where: { kind: K.essay, slot }, versions: 'all', split: 2 } },
    { name: 'private follows, split for their author', query: { where: { kind: K['private-follow'] }, split: 2 }, as: id },
    { name: 'private follows, split for someone else: nothing, so no ranges', query: { where: { kind: K['private-follow'] }, split: 2 }, as: outsider },
  ].map((q: { name: string; query: unknown; as?: string }) => ({ ...q, expected: store.split(q.query, undefined, q.as) }));
  // Publishing versions, private records and deletions (07 §2, 04 §5), step by
  // step, to a store holding the key records above, Judy's, and the vectors' kinds.
  const judy = makeIdentity('vector/judy');
  const judyKey = judy.issue(0);
  const byIvy = (ms: number, kind: string, slot: string, body: Body, edits?: AnkhRecord) =>
    createRecord({ author: ivy.identity, signer: ivy.signing(0), kind, published: edits?.published, updated: at(ms), slot, body });
  const v1 = byIvy(600_600, K.post, '4pp53btbahumd', { content: 'First.' });
  const v2a = byIvy(600_700, K.post, v1.slot!, { content: 'First, edited.' }, v1);
  const v2b = byIvy(600_800, K.post, v1.slot!, { content: 'First, edited elsewhere.' }, v1);
  const v2c = byIvy(600_900, K.post, v1.slot!, { content: 'First, edited a third time.' }, v1);
  const v2d = byIvy(600_650, K.post, v1.slot!, { content: 'First, edited on a slow clock.' }, v1);
  const mute1 = byIvy(601_000, K.mute, 'gc5mzyuas22nx', { subject: judy.identity });
  const mute2 = byIvy(601_100, K.mute, mute1.slot!, { subject: 'https://example.com/why-ankh' }, mute1);
  const judyNote = createRecord({ author: judy.identity, signer: judy.signing(0), kind: K.note, published: at(601_200), body: { content: 'Never mind.' } });
  const judyDeletes = createRecord({ author: judy.identity, signer: judy.signing(0), kind: DELETION_KIND, published: at(601_300), body: { ids: [judyNote.id, v1.id] } });
  const ivyDeletes = createRecord({ author: ivy.identity, signer: ivy.signing(0), kind: DELETION_KIND, published: at(601_400), body: { addresses: [uriOf(v1)] } });
  const publisher = new Store(() => T0 + 20_000_000_000);
  for (const e of [...keyRecords, judyKey]) publisher.put(e);
  const step = (name: string, record: AnkhRecord, as?: string, replaces?: string | null) => ({
    name,
    record,
    ...(as === undefined ? {} : { as }),
    ...(replaces === undefined ? {} : { replaces }),
    expected: publishResponse(record.id, publisher.receive(publishRequest(record, lookup, replaces), as)),
  });
  const publishing = [
    step('a post of Ivy\'s, sent anonymously', v1),
    step('the same: duplicate', v1, judy.identity),
    step('an edit of it, which says what it replaces', v2a, ivy.identity, v1.id),
    step('another edit of the first version, made without seeing the first: taken, as it doesn\'t say what it replaces', v2b),
    step('a third edit of the first version, which says it replaces that: conflict, with the current version', v2c, undefined, v1.id),
    step('the same, saying there is nothing there: conflict', v2c, ivy.identity, null),
    step('the same, saying it replaces the current version: taken', v2c, ivy.identity, v2b.id),
    step('the same again: duplicate, though what it says it replaces is no longer current', v2c, ivy.identity, v2b.id),
    step('an edit dated before the current one, which it says it replaces: conflict, as it wouldn\'t become current', v2d, ivy.identity, v2c.id),
    step('the same, saying nothing of what it replaces: kept as history, and current names the current version', v2d),
    step('a mute of Ivy\'s, which only Ivy may read, sent anonymously: taken', mute1),
    step('an edit of it, which says what it replaces, sent anonymously: auth-required, as the answer would tell what is there', mute2, undefined, mute1.id),
    step('the same, sent by Judy, who may not read it: restricted', mute2, judy.identity, mute1.id),
    step('the same, sent by Ivy: taken', mute2, ivy.identity, mute1.id),
    step('the first version of it again, sent by Judy: duplicate, without the current version', mute1, judy.identity),
    step('a deletion by Judy of a note of Judy\'s that the relay never had, and of a version of Ivy\'s post: taken', judyDeletes),
    step('that note: deleted', judyNote, judy.identity),
    step('Ivy\'s post again: duplicate, as nobody else\'s deletion reaches it', v2c),
    step('a deletion of the post by Ivy', ivyDeletes),
    step('the latest of its edits again: deleted', v2c, ivy.identity),
    step('a version of it published after the deletion: taken', byIvy(601_500, K.post, v1.slot!, { content: 'Again.' })),
    step('an erasure of all Ivy\'s records, everywhere, signed by Ivy\'s root', createRecord({ author: ivy.identity, signer: ivy.root, kind: ERASURE_KIND, published: at(601_600), body: { identity: ivy.identity } })),
    step('Ivy\'s mute again: deleted', mute2, ivy.identity),
    step('a post of Ivy\'s that the relay never had, published before the erasure: deleted', ivyPost),
  ];

  // Requests to publish (07 §2), in order, to a store that knows only the protocol's own kinds.
  const requester = new Store(() => T0 + 20_000_000_000);
  for (const e of [...keyRecords, judyKey]) requester.put(e);
  const byJudy = (ms: number, kind: string, body: Body) => createRecord({ author: judy.identity, signer: judy.signing(0), kind, published: at(ms), body });
  const note = VECTOR_DEFINITIONS.note;
  const noted = byJudy(602_000, K.note, { content: 'With my definition.' });
  const reordered = Object.fromEntries(Object.entries(note).reverse());
  const place: Definition = { name: 'place', body: { type: 'object', fields: { title: { type: 'string', index: ['text'] }, region: { type: 'string', index: ['exact', 'geo'] } } } };
  const cafe = byJudy(602_100, kindOf(place), { title: 'Café', region: 'u4pruy' });
  const indexesText = { name: 'example', body: { type: 'object', fields: { n: { type: 'integer', index: ['text'] } } } } as Definition;
  const ofInvalid = byJudy(602_200, kindOf(indexesText), { n: 1 });
  const diary: Definition = { name: 'diary', slot: { type: 'string' }, body: { type: 'object', fields: {} } };
  const deletesDiary = byJudy(602_300, DELETION_KIND, { addresses: [formatAddress(judy.identity, kindOf(diary), 'monday')] });
  const deletion = ALL_DEFINITIONS.deletion!;
  const monday = createRecord({ author: judy.identity, signer: judy.signing(0), kind: kindOf(diary), updated: at(602_400), slot: 'monday', body: {} });
  const sent = (name: string, body: Record<string, unknown>) => ({
    name,
    body,
    expected: publishResponse((body.record as AnkhRecord | undefined)?.id ?? '', requester.receive(body)),
  });
  const requests = [
    sent('a note without its definition, which the relay doesn\'t have: refused', { record: noted, definitions: [] }),
    sent('a note with it: taken', { record: noted, definitions: [note] }),
    sent('the same again: duplicate', { record: noted, definitions: [note] }),
    sent('the same without it: refused, though the relay has the definition, and the record', { record: noted, definitions: [] }),
    sent('another note without it: refused, though the relay has it', { record: byJudy(602_001, K.note, { content: 'Without it.' }), definitions: [] }),
    sent('a note with its definition\'s members in another order, which is the same definition: taken', { record: byJudy(602_002, K.note, { content: 'Backwards.' }), definitions: [reordered] }),
    sent('a note with another definition in its place: refused', { record: byJudy(602_003, K.note, { content: 'Mistaken.' }), definitions: [{ ...note, name: 'remark' }] }),
    sent('a note with its definition and one it doesn\'t need: refused', { record: byJudy(602_004, K.note, { content: 'Too many.' }), definitions: [note, place] }),
    sent('a note with its definition twice: refused', { record: byJudy(602_005, K.note, { content: 'Twice.' }), definitions: [note, note] }),
    sent('a key record without the definition of key, one of the protocol\'s own kinds: refused, though every relay has it and the record', { record: judyKey, definitions: [] }),
    sent('a place, whose definition has a mode no document defines: taken, with what is left out of its indexes', { record: cafe, definitions: [place] }),
    sent('a record of an invalid definition: refused', { record: ofInvalid, definitions: [indexesText] }),
    sent('a deletion of an address, without the definition of the address\'s kind: refused', { record: deletesDiary, definitions: [deletion] }),
    sent('the deletion with that one alone: refused', { record: deletesDiary, definitions: [diary] }),
    sent('the deletion with both: taken', { record: deletesDiary, definitions: [deletion, diary] }),
    sent('a regular record that says what it replaces: refused', { record: byJudy(602_006, K.note, { content: 'Instead.' }), definitions: [note], replaces: noted.id }),
    sent('an addressable record that replaces something other than a version\'s id: refused', { record: monday, definitions: [diary], replaces: 'monday' }),
    sent('the same, saying there is nothing there: taken', { record: monday, definitions: [diary], replaces: null }),
    sent('a record alone, not in a request: refused', noted as unknown as Record<string, unknown>),
    sent('a request with no definitions member: refused', { record: noted }),
    sent('a request with a member no document defines: refused', { record: noted, definitions: [note], relays: [] }),
  ];

  // Challenges (10 §2): a relay asking 16 bits of posts, and 8 of requests, as auth records' work.
  const gatedNow = T0 + 20_000_000_000;
  const gatedInfo = { auth: { work: { hashwx: 8 } }, publish: [{ where: { kind: K.post }, work: { hashwx: 16 }, maxBytes: 4_096 }, { where: { kind: { $in: [SIGNING_KEY_KIND, K.essay] } } }] };
  const gated = new Store(() => gatedNow, { auth: gatedInfo.auth, rules: gatedInfo.publish });
  for (const e of [...keyRecords, judyKey]) gated.put(e);
  const judyPost = (o: { work?: Proofs }) =>
    createRecord({ author: judy.identity, signer: judy.signing(0), kind: K.post, updated: at(19_999_000_000), slot: 'wx4qp7bnm2ckd', ...o, body: { content: 'Worth the wait.' } });
  const lazyAuth = createAuth({ author: judy.identity, signer: judy.signing(0), url: VECTOR_RELAY, now: gatedNow - 60_000 });
  let lazyPost = judyPost({ work: { hashwx: 1 } });
  for (let n = 2; workOf(lazyPost, 'hashwx') === 0 || workOf(lazyPost, 'hashwx') >= 16; n++) lazyPost = judyPost({ work: { hashwx: n } });
  const judyDeletesLazily = createRecord({ author: judy.identity, signer: judy.signing(0), kind: DELETION_KIND, published: at(19_999_500_000), body: { ids: [lazyPost.id] } });
  const publishStep = (name: string, record: AnkhRecord) => ({ name, request: 'publish', record, expected: publishResponse(record.id, gated.receive(publishRequest(record, lookup))) });
  const authStep = (name: string, record: AnkhRecord) => {
    const r = checkAuth(authHeader(record), gated, VECTOR_RELAY, { method: 'GET', target: '' }, RELAY_OPERATIONS.query)!;
    return { name, request: 'auth', record, expected: r.ok ? { author: r.author } : errorResponse(r.code, r.message, 'challenges' in r ? { challenges: r.challenges } : {}) };
  };
  const challenges = [
    publishStep(`a post with ${workOf(lazyPost, 'hashwx')} bits of work, to a relay asking 16 of posts: a work challenge naming it`, lazyPost),
    publishStep(`the same post, with a proof that gives it ${workOf(withWork(lazyPost, { hashwx: 16 }), 'hashwx')} bits: taken`, withWork(lazyPost, { hashwx: 16 })),
    publishStep('the first again: duplicate, as the relay has it, and it keeps the proof with more work', lazyPost),
    publishStep('the same with a proof by an algorithm that no version has yet, and no other: duplicate too', { ...lazyPost, work: { later: 7 } }),
    publishStep(`a deletion with ${workOf(judyDeletesLazily, 'hashwx')} bits: taken, whatever the rules say, and not challenged`, judyDeletesLazily),
    publishStep('a profile, which no rule takes: refused', createRecord({ author: judy.identity, signer: judy.signing(0), kind: K.profile, slot: '', updated: at(19_999_100_000), body: { name: 'Judy' } })),
    publishStep('a post over the 4,096 bytes its rule allows: too large, before any challenge', createRecord({ author: judy.identity, signer: judy.signing(0), kind: K.post, updated: at(19_999_200_000), slot: 'wx4qp7bnm2cke', body: { content: 'Long. '.repeat(500) } })),
    authStep(`an auth record with ${workOf(lazyAuth, 'hashwx')} bits of work, to a relay asking 8 of requests: a work challenge naming it`, lazyAuth),
    authStep(`the same auth record, with a proof that gives it ${workOf(withWork(lazyAuth, { hashwx: 8 }), 'hashwx')} bits: the request is Judy's`, withWork(lazyAuth, { hashwx: 8 })),
  ];

  // Scheduling (07 §7), in order, to a store that knows only the protocol's own kinds.
  let clock = T0 + 20_000_000_000;
  const holder = new Store(() => clock);
  for (const e of [...keyRecords, judyKey]) holder.put(e);
  const DAY = 86_400_000;
  const [NOON, EVENING] = [20_000_000_000 + DAY / 2, 20_000_000_000 + DAY];
  const byJudyLater = (kind: string, ms: number, body: Body, more: { slot?: string; edits?: AnkhRecord; expires?: string } = {}) =>
    createRecord({ author: judy.identity, signer: judy.signing(0), kind, ...(more.slot === undefined ? { published: at(ms) } : { slot: more.slot, published: more.edits?.published ?? at(ms), updated: at(ms) }), expires: more.expires, body });
  const scheduling = (name: string, request: 'schedule' | 'due' | 'publish', ms: number, record: AnkhRecord, as?: string, replaces?: string | null) => {
    clock = T0 + ms;
    const body = publishRequest(record, lookup, replaces);
    const result = request === 'publish' ? holder.receive(body, as) : request === 'schedule' ? holder.hold(body, as!) : holder.release(body, as!);
    return { name, request, now: at(ms), ...(as === undefined ? {} : { as }), record, ...(replaces === undefined ? {} : { replaces }), expected: publishResponse(record.id, result) };
  };
  const START = 20_000_000_000;
  const [me, other] = [judy.identity, ivy.identity];
  const atNoon = byJudyLater(K.post, NOON, { content: 'Good afternoon.' }, { slot: 'n5m2kq8wz4xtr' });
  const profile = byJudyLater(K.profile, START, { name: 'Judy' }, { slot: '' });
  const renamed = byJudyLater(K.profile, START + 1_000, { name: 'Judy B.' }, { slot: '', edits: profile });
  const festive = byJudyLater(K.profile, NOON, { name: 'Judy 🎄' }, { slot: '', edits: profile });
  const wrapLater = createNobodyRecord({ kind: K.wrap, published: at(NOON), body: lunch().wrapToIvy.body });
  const revokedLater = judy.issue(0, { at: NOON + 1_000, edits: judyKey, revoked: 'compromised' });
  const tonight = byJudyLater(K.note, EVENING, { content: 'Good night.' });
  const scheduled = [
    scheduling('a post dated half a day ahead, published: future', 'publish', START, atNoon, me),
    scheduling('the post, scheduled by its author', 'schedule', START, atNoon, me),
    scheduling('the post, scheduled by someone else: restricted', 'schedule', START, atNoon, other),
    scheduling('a post whose time has come: invalid, as it can be published', 'schedule', START, byJudyLater(K.post, START, { content: 'Now.' }, { slot: 'h3v9tq6pd2ycb' }), me),
    scheduling('a note 90 days ahead', 'schedule', START, byJudyLater(K.note, START + 90 * DAY, { content: 'In spring.' }), me),
    scheduling('a note a millisecond later than that: future', 'schedule', START, byJudyLater(K.note, START + 90 * DAY + 1, { content: 'Too late.' }), me),
    scheduling('a wrap, which is by nobody, scheduled by anyone', 'schedule', START, wrapLater, other),
    scheduling('a profile, published now', 'publish', START, profile, me, null),
    scheduling('an edit of it for later, which says what it replaces', 'schedule', START, festive, me, profile.id),
    scheduling('another edit of it, published meanwhile', 'publish', START + 2_000, renamed, me, profile.id),
    scheduling('noon: the post is due', 'due', NOON, atNoon, me),
    scheduling('the edit is due: conflict, as the profile was changed since', 'due', NOON, festive, me, profile.id),
    scheduling('the wrap is due', 'due', NOON, wrapLater, other),
    scheduling('the post again, scheduled: duplicate, as it\'s published', 'schedule', NOON + 500, atNoon, me),
    scheduling('a note for the evening', 'schedule', NOON + 500, tonight, me),
    scheduling('Judy\'s key, revoked', 'publish', NOON + 1_000, revokedLater),
    scheduling('evening: the note is due, but the key that signed it is revoked', 'due', EVENING, tonight, me),
  ];

  return {
    keysFile: {
      description: 'An slh128s identity with four falcon512 keys: one revoked as compromised, and renewed later all the same, which changes nothing (04 §1), one with an until time that is renewed, one retired by its until time, and one limited by allow to notes tagged chess (01 §4.1), and a key of a type this version doesn\'t support, ML-DSA-44, which what it signs can\'t be checked by (01 §4); and another identity with one key (02, 03); and the connection identities of an app and a signer, with one key each (kinds/connection-message.md#connection-identities).',
      identity: id,
      keyRecords: keyRecords,
      resolved: states,
    },
    recordsFile: {
      description: `Records validated against the key records in keys.json (02), knowing the protocol's own kinds (03 §9) and these kinds from kinds.json: ${VECTOR_KINDS.join(', ')}. In facets, bodies with the facets a client shows of them (kinds/fields.md#facets), each with the text it covers.`,
      kinds: Object.fromEntries(VECTOR_KINDS.map((n) => [n, K[n]])),
      cases: checked,
      facets: facetCases,
    },
    queriesFile: {
      description:
        'Queries (08) over a store holding the key records in keys.json, the definitions of the kinds records.json lists, from kinds.json, and the valid records in records.json, with the ids each returns, in order; answers to queries with fields, as a relay sends them; pages of queries with include (08 §9), as the ids of their records and of those included, in order; queries that are refused, asked anonymously, with the error; and counts (08 §11) over the same store; countsBy, with a count for each of several values (08 §11.2); and splits, counts in ranges of time (08 §11.1), with what a relay answers; and requests to publish (07 §2): bodies of POST /records sent in order, anonymously, to a fresh store holding the key records in keys.json and judyKey, that knows only the protocol\'s own kinds (03 §9) and the index modes 03 §7 defines, with what the relay answers; and publishing versions, private records and deletions (07 §2.1, 04 §5): steps published in order to another fresh store holding the same, each record sent with the definitions it needs, from kinds.json, and with replaces if the step has it (07 §2.1), and as the identity in as (authenticated, 09 §7) or anonymously, with what the relay answers; and challenges (10 §2) and rules (10 §1.1): steps sent in order to another fresh store holding the same, of a relay whose information document is relayInfo, as a record published, with the definitions it needs (what the relay answers) or as the auth record of a request to the relay at relay (the identity it authenticates, or the refusal); and scheduling (07 §7): steps taken in order, each at its now, by another fresh store holding the same as the one for requests: a record, with the definitions it needs, from kinds.json, and with replaces if the step has it, published, scheduled, or due, which is when the relay publishes one it was sent before, as the identity in as, with what it answers, or for one that is due, would answer. A query, page or count with as is asked by that identity, authenticated (09 §7), which decides what it may read of kinds with readers (08 §12); one without is anonymous.',
      now: at(20_000_000_000),
      queries,
      answers,
      pages,
      refused,
      counts,
      countsBy,
      splits,
      judyKey,
      requests,
      publishing,
      relay: VECTOR_RELAY,
      relayInfo: gatedInfo,
      challenges,
      scheduled,
    },
  };
}

/** A ciphertext with another type (06 §2), one no version has yet: a code for private use. */
const laterType = (ciphertext: unknown) => b64u.encode(concat(varint(0x300000), b64u.decode(ciphertext, 'ciphertext').slice(CIPHERTEXT_TYPE.length)));

/** Randomness for sealing, by label (06 §2). */
const randomness = (label: string) => seed(`vector/sealed/${label}/encapsulation`, 32);

/** Notes Heidi keeps for herself, their one field sealed to her encryption key (06 §2.2). */
function heidisNotes(text = 'Buy milk. Call Ivy.') {
  const author = makeIdentity('vector/heidi').identity;
  return { author, ...encryptRecord({ kind: K.notes, body: {} as Record<string, unknown> }, { notes: { text, color: 'yellow' } }, VECTOR_DEFINITIONS.notes, author, kem('vector/heidi').key, () => randomness('notes')) };
}

/** The words and topics Heidi mutes (kinds/muted-words.md). */
function heidisMutedWords() {
  const author = makeIdentity('vector/heidi').identity;
  return { author, ...encryptRecord({ kind: K['muted-words'], body: {} as Record<string, unknown> }, { muted: { words: ['spider', 'season finale'], topics: ['football'] } }, VECTOR_DEFINITIONS['muted-words'], author, kem('vector/heidi').key, () => randomness('muted-words')) };
}

/**
 * Heidi's room with Ivy (kinds/room.md), the wraps that carry it, to Ivy and
 * to Heidi (kinds/wrap.md), and what they say in it, as relays keep it
 * (kinds/room-record.md).
 */
function lunch() {
  const heidi = makeIdentity('vector/heidi');
  const ivy = makeIdentity('vector/ivy');
  const secret = b64u.encode(seed('vector/room/lunch', 32));
  const members = roomMembers([heidi.identity, ivy.identity]);
  const room = createRecord({ author: heidi.identity, signer: heidi.signing(1), kind: K.room, slot: membersSlot(members), updated: at(709_000), body: { secret, members, relays: ['https://relay.example.com'] } });
  const locator = roomLocator(room);
  const message = createRecord({ author: heidi.identity, signer: heidi.signing(1), kind: K.message, slot: 'p6yqcueapkm3x', updated: at(710_000), body: { locator, content: 'Lunch on Friday?' } });
  const subject = uriOf(message);
  const reaction = createRecord({ author: ivy.identity, signer: ivy.signing(0), kind: K['message-reaction'], slot: subjectSlot(subject), updated: at(710_500), body: { locator, subject, reactions: ['❤️'] } });
  // Dated up to 48 hours before the room, so they don't date it.
  const wrapToIvy = createWrap(room, ivy.identity, kem('vector/ivy').key, at(709_000 - 37_000_000), randomness('ivy'));
  const wrapToHeidi = createWrap(room, heidi.identity, kem('vector/heidi').key, at(709_000 - 5_000_000), randomness('heidi'));
  const roomRecord = createRoomRecord(message, room, { salt: seed('vector/room/salt/1', 24) });
  // An identity Ivy made for this room, so she can take what she says off its relays.
  const deleter = makeIdentity('vector/signer').identity;
  const roomRecordFromIvy = createRoomRecord(reaction, room, { deleter, salt: seed('vector/room/salt/2', 24) });
  return { room, locator, message, reaction, wrapToIvy, wrapToHeidi, roomRecord, roomRecordFromIvy };
}

/** What a signer and an app say to each other once the signer has taken the app's pairing URI, `pairing`'s (kinds/connection-message.md#encryption). */
function connectionVectors() {
  const { secret, request } = pairing();
  const heidi = makeIdentity('vector/heidi');
  const side = (role: 'client' | 'service', name: string, other: string) => {
    const [me, them] = [makeIdentity(name), makeIdentity(other)];
    const state: ConnectionState = { role, me: { root: '', signing: '', encryption: '', keyRecord: me.issue(0, { at: 700_000 }), encryptionKeyRecord: me.issue(0, { at: 700_000 }) }, relays: [], them: them.identity, theirKey: kem(other).key };
    return new Connection(state, { identity: me.identity, root: me.root, signer: me.signing(0), kem: kem(name) });
  };
  const client = side('client', 'vector/app', 'vector/signer');
  const service = side('service', 'vector/signer', 'vector/app');
  const messages: { name: string; from: 'client' | 'service'; holds: unknown; record: AnkhRecord }[] = [];
  const say = (from: 'client' | 'service', name: string, holds: unknown) => {
    const n = messages.length;
    const [me, them] = from === 'client' ? [client, service] : [service, client];
    const record = me.send(holds, T0 + 700_100 + 1_000 * n, { random: randomness(`connection/${n}`), salt: seed(`vector/connection/message/${n}`, 24) });
    if (them.receive(record).length !== 1) throw new Error(`${name}: doesn't open`);
    messages.push({ name, from, holds, record });
    return record;
  };
  say('service', 'the signer\'s first, sealed: what it answers to the app\'s connect, with the secret of the app\'s URI beside its result', { id: request.id, result: { identity: heidi.identity, keyRecord: heidi.issue(1, { at: 1_000 }), methods: [] }, secret });
  const first = say('client', 'the app\'s first, sealed', { id: '2', method: 'disconnect', params: { identity: heidi.identity } });
  say('service', 'the signer\'s next, in a box', { id: '2', result: true });
  const boxed = say('client', 'the app\'s next, in a box: it connects again, which takes no secret', { id: '3', method: 'connect', params: { client: { name: 'Example' } } });
  const ivy = makeIdentity('vector/ivy');
  const app = makeIdentity('vector/app');
  const copied = (e: AnkhRecord, who = ivy, body = e.body) => createRecord({ author: who.identity, signer: who.signing(0), kind: e.kind, published: at(710_000), expires: at(1_310_000), body });
  const { key: _, ...unnamed } = first.body;
  const hexOf = (s: string) => hex(b64u.decode(s));
  return {
    client: { identity: client.keys.identity, encryptionSeedHex: hex(seed('mlkem768/vector/app', 64)), sharedSecretHex: hexOf(client.state.sent!.ss) },
    service: { identity: service.keys.identity, encryptionSeedHex: hex(seed('mlkem768/vector/signer', 64)), sharedSecretHex: hexOf(service.state.sent!.ss) },
    messages,
    refused: [
      { name: 'the app\'s first, sent again by another identity as its own', record: copied(first) },
      { name: 'the app\'s next, the same', record: copied(boxed) },
      { name: 'the app\'s first without key, so it\'s no box either', record: copied(first, app, unnamed) },
    ],
  };
}

/** An app's pairing URI, and what it asks a signer for (kinds/connection-request.md). */
function pairing() {
  const app = makeIdentity('vector/app');
  const secret = b64u.encode(seed('vector/connection/secret', 32));
  const request = {
    id: '1',
    method: 'connect',
    params: {
      client: { name: 'Example', url: 'https://app.example' },
      permissions: [{ method: 'sign', kind: K.note }, { method: 'decrypt', kind: K.notes }],
      definitions: [VECTOR_DEFINITIONS.note, VECTOR_DEFINITIONS.notes],
    },
  };
  const make = (holds: unknown) => createConnectionRequest(holds as typeof request, { author: app.identity, signer: app.signing(0), secret, published: at(700_050), expires: at(1_300_050), salt: seed('vector/connection/salt', 24) });
  const uri = formatPairing({ protocol: 'signer', identity: app.identity, relays: ['https://relay.example.com'], secret });
  return { uri, identity: app.identity, secret, request, make, record: make(request) };
}

/** kinds/connection-request.md: requests that open with a pairing URI's secret, or don't. */
function connectionRequestVectors() {
  const { uri, identity, secret, request, make, record } = pairing();
  const fails = (name: string, e: AnkhRecord, by = secret, from = identity) => {
    try {
      openConnectionRequest(e, from, by);
    } catch (err) {
      if (!(err as Error).message.startsWith('invalid: ')) throw err;
      return { name, valid: false, identity: from, secret: by, record: e };
    }
    throw new Error(`${name}: should be refused`);
  };
  const ivy = makeIdentity('vector/ivy');
  return {
    uri,
    locator: connectionRequestLocator(secret),
    cases: [
      { name: 'an app\'s connect, with the definitions of the kinds it wants', valid: true, identity, secret, record, holds: openConnectionRequest(record, identity, secret) },
      fails('with another secret', record, b64u.encode(seed('vector/connection/other', 32))),
      fails('by another identity than the URI has', createRecord({ author: ivy.identity, signer: ivy.signing(0), kind: K['connection-request'], published: record.published, expires: record.expires!, body: record.body })),
      fails('the same, by a URI with that identity: it was encrypted for another author', createRecord({ author: ivy.identity, signer: ivy.signing(0), kind: K['connection-request'], published: record.published, expires: record.expires!, body: record.body }), secret, ivy.identity),
      fails('one that holds no request, as it has no id', make({ method: request.method, params: request.params })),
    ],
  };
}

/** kinds/room.md, kinds/room-record.md: a group's rooms, and a room without one of them, and records in them that open, or don't. */
function roomVectors() {
  const [heidi, ivy, judy] = ['heidi', 'ivy', 'judy'].map((n) => makeIdentity(`vector/${n}`)) as [Who, Who, Who];
  const by = (who: Who) => ({ author: who.identity, signer: who.signing(who === heidi ? 1 : 0) });
  const roomOf = (who: Who, n: number, ms: number, people: Who[], more: Body = {}) => {
    const members = roomMembers(people.map((m) => m.identity));
    return createRecord({ ...by(who), kind: K.room, slot: membersSlot(members), updated: at(ms), body: { secret: b64u.encode(seed(`vector/room/group/${n}`, 32)), members, relays: ['https://relay.example.com'], ...more } });
  };
  const all = [heidi, ivy, judy];
  const rooms = [
    roomOf(heidi, 0, 720_000, all, { name: 'Hiking' }),
    // Ivy gives it a new secret.
    roomOf(ivy, 1, 730_000, all, { name: 'Hiking' }),
    // Heidi and Ivy, without Judy: another conversation.
    roomOf(heidi, 2, 740_000, [heidi, ivy]),
    // The same two, with the secret of the first, as nobody should make it.
    roomOf(heidi, 0, 750_000, [heidi, ivy]),
  ];
  const salt = seed('vector/room/salt/3', 24);
  const message = (who: Who, v: number, ms: number, content: string, expires?: string) =>
    createRecord({ ...by(who), kind: K.message, slot: `s${ms}`, updated: at(ms), expires, body: { locator: roomLocator(rooms[v]!), content } });
  /** A room record that holds anything, by whoever has the secret. */
  const holding = (inner: unknown, v: number, more: { expires?: string } = {}, locator = roomLocator(rooms[v]!)) =>
    createNobodyRecord({ kind: K['room-record'], published: at(721_000), ...more, body: { locator, ciphertext: b64u.encode(box(roomKey(rooms[v]!), utf8(canonical({ locator })), padded(inner), salt)) } });
  const opens = (name: string, v: number, inner: AnkhRecord, deleter?: string) => {
    const record = createRoomRecord(inner, rooms[v]!, { deleter, salt });
    return { name, valid: true, room: v, record, holds: openRoomRecord(record, rooms[v]!, kinds()) };
  };
  const fails = (name: string, v: number, record: AnkhRecord, code: 'invalid' | 'unsupported' = 'invalid') => {
    try {
      openRoomRecord(record, rooms[v]!, kinds());
    } catch (e) {
      if (!(e as Error).message.startsWith(`${code}: `)) throw e;
      return { name, valid: false, ...(code === 'unsupported' ? { unsupported: true } : {}), room: v, record };
    }
    throw new Error(`${name}: should be refused`);
  };
  const hello = message(judy, 0, 721_000, 'Sunday?');
  const good = createRoomRecord(hello, rooms[0]!, { salt });
  const post = createRecord({ ...by(heidi), kind: K.post, slot: 'p1', updated: at(721_000), body: { content: 'Sunday?' } });
  return {
    rooms: rooms.map((room) => ({ room, locator: roomLocator(room), keyHex: hex(roomKey(room)) })),
    cases: [
      opens('a message from Judy in the first room', 0, hello),
      opens('one from Ivy that expires, as the record that holds it does', 0, message(ivy, 0, 721_500, 'I am late.', at(90_000_000))),
      opens('one with a deleter, which the encryption covers', 0, message(ivy, 0, 721_600, 'Never mind.'), makeIdentity('vector/signer').identity),
      opens('a longer one, padded to 4,096 bytes', 0, message(heidi, 0, 721_700, 'é'.repeat(600))),
      opens('one from Judy in the second, which Ivy made for the same people', 1, message(judy, 1, 731_000, 'Got the new secret.')),
      opens('one from Ivy in the third, without Judy', 2, message(ivy, 2, 741_000, 'Judy can\'t read this.')),
      fails('the message from Judy, opened with the second room\'s key', 1, good),
      fails('the message from Judy, opened with the key of a room of others with the same secret', 3, good),
      fails('one changed by one bit', 0, { ...good, body: { ...good.body, ciphertext: b64u.encode(b64u.decode(good.body.ciphertext, 'ciphertext').map((b, i) => (i === 30 ? b ^ 1 : b))) } }),
      fails('one of a type this version doesn\'t support: unsupported', 0, { ...good, body: { ...good.body, ciphertext: laterType(good.body.ciphertext) } }, 'unsupported'),
      fails('one whose deleter was put there by another', 0, { ...good, body: { ...good.body, deleter: judy.identity } }),
      fails('one from Judy in the third room, which she isn\'t in', 2, holding(message(judy, 2, 741_000, 'Hello?'), 2)),
      fails('one for the first room, moved to the second', 1, holding(message(heidi, 0, 721_000, 'Yes.'), 1)),
      fails('one holding a post, a kind that relays take bare', 0, holding(post, 0)),
      fails('one holding a record with a wrong id', 0, holding({ ...hello, body: { ...hello.body, content: 'Monday?' } }, 0)),
      fails('one that expires, holding a record that doesn\'t', 0, holding(hello, 0, { expires: at(90_000_000) })),
      fails('one holding random bytes, as opens a room on a relay', 0, createNobodyRecord({ kind: K['room-record'], published: at(720_500), body: { locator: roomLocator(rooms[0]!), ciphertext: b64u.encode(concat(CIPHERTEXT_TYPE, seed('vector/room/opening', 2_088))) } })),
    ],
  };
}

/** 06 §3: encrypted files, and what they open to. Long ones are given by the byte they repeat. */
function fileVectors() {
  const secret = secretOf('vector');
  const opens = (name: string, file: Uint8Array, fill?: number) => {
    const encrypted = encryptFile(secret, file);
    return {
      name, valid: true, secret, size: file.length,
      ...(fill === undefined ? { file: b64u.encode(file) } : { fill }),
      encryptedSize: encryptedFileSize(file.length), cid: rawCid(encrypted),
      ...(fill === undefined ? { encrypted: b64u.encode(encrypted) } : {}),
    };
  };
  const fails = (name: string, size: number, encrypted: Uint8Array, by = secret) => {
    try {
      decryptFile(by, size, encrypted);
    } catch (e) {
      const unsupported = (e as Error).message.startsWith('unsupported: ');
      if (!unsupported && !(e as Error).message.startsWith('invalid: ')) throw e;
      return { name, valid: false, ...(unsupported ? { unsupported } : {}), secret: by, size, encrypted: b64u.encode(encrypted) };
    }
    throw new Error(`${name}: should be refused`);
  };
  const note = utf8('Meet me at the fountain.');
  const encrypted = encryptFile(secret, note);
  return [
    opens('a file with nothing in it, padded to 1,024 bytes', new Uint8Array()),
    opens('a short text, padded to 1,024 bytes', note),
    opens('1,025 bytes, padded to 1,088', new Uint8Array(1025).fill(7), 7),
    opens('65,536 bytes, one whole chunk', new Uint8Array(FILE_CHUNK).fill(7), 7),
    opens('65,537 bytes, padded to 67,584, in two chunks', new Uint8Array(FILE_CHUNK + 1).fill(7), 7),
    opens('200,000 bytes, padded to 200,704, in four chunks', new Uint8Array(200_000).fill(7), 7),
    fails('a file changed by one bit', note.length, encrypted.map((b, i) => (i === 0 ? b ^ 1 : b))),
    fails('a file one byte short', note.length, encrypted.slice(0, -1)),
    fails('a file longer than its size says', note.length, concat(encrypted, new Uint8Array(1))),
    fails('another file\'s secret', note.length, encrypted, secretOf('other')),
    fails('a secret of a type this version doesn\'t support: unsupported', note.length, encrypted, LATER_SECRET),
  ];
}

/** 06 §2.1, §2.2: records with encrypted and sealed fields, and what they open to. */
function encryptionVectors() {
  const notes = VECTOR_DEFINITIONS.notes;
  const encrypted = heidisNotes();
  const drafts: Definition = { ...notes, name: 'example-drafts' };
  const wrap = VECTOR_DEFINITIONS.wrap;
  // Someone else's wrap, that doesn't say what kind is in it.
  const { kind: _kind, ...fields } = wrap.body.fields;
  const quiet: Definition = { ...wrap, name: 'quiet-wrap', expires: 'required', body: { type: 'object', fields: { ...fields, ciphertext: { type: 'sealed', to: 'body.to', key: 'body.key' } }, required: ['to', 'key', 'ciphertext'] } };
  const definitions = [notes, drafts, VECTOR_DEFINITIONS['muted-words'], wrap, quiet, VECTOR_DEFINITIONS.room, VECTOR_DEFINITIONS.statement];
  /** Those given and no others, as a signer has them (12 §2.3). */
  const only = (given: Definition[]) => {
    const map = new Map(given.map((d) => [kindOf(d), d]));
    return (kind: string) => map.get(kind);
  };
  const lookup = only(definitions);
  const names = ['vector/heidi', 'vector/ivy'];
  const keyOf = (name: string) => keySlot(makeIdentity(name).identity, kem(name).key);
  const secrets = (k: string) => names.filter((n) => keyOf(n) === k).map((n) => kem(n).secretKey)[0];
  type Given = { author: string; kind: string; body: Record<string, unknown> };
  const opens = (name: string, who: string, record: Given) => {
    const { fields, kinds: allow } = decryptRecord(record, lookup, who, secrets);
    return { name, valid: true, identity: who, encrypted: record, fields, kinds: allow };
  };
  const fails = (name: string, who: string, record: Given, code: 'invalid' | 'unsupported' = 'invalid') => {
    try {
      decryptRecord(record, lookup, who, secrets);
    } catch (e) {
      if (!(e as Error).message.startsWith(`${code}: `)) throw e;
      return { name, valid: false, ...(code === 'unsupported' ? { unsupported: true } : {}), identity: who, encrypted: record };
    }
    throw new Error(`${name}: should be refused`);
  };
  /** With other definitions than the rest: one that's needed is missing. */
  const lacks = (name: string, who: string, record: Given, given: Definition[], code: 'invalid' | 'unsupported') => {
    try {
      decryptRecord(record, only(given), who, secrets);
    } catch (e) {
      if (!(e as Error).message.startsWith(`${code}: `)) throw e;
      return { name, valid: false, ...(code === 'unsupported' ? { unsupported: true } : {}), identity: who, definitions: given, encrypted: record };
    }
    throw new Error(`${name}: should be refused`);
  };
  const flipped = (value: unknown) => {
    const bytes = b64u.decode(value, 'value');
    bytes[bytes.length - 1]! ^= 1;
    return b64u.encode(bytes);
  };

  const { room, wrapToIvy, wrapToHeidi } = lunch();
  const ivy = wrapToIvy.body.to as string;
  const heidi = room.author;
  const place = { author: heidi, kind: K.notes, field: 'notes' };
  const notesOf = (value: unknown, at: Partial<typeof place> = {}, ek = 'vector/heidi') => ({ ...encrypted, body: { key: keyOf(ek), notes: encryptValue(value, kem(ek).key, { ...place, ...at }, randomness('other')) } });
  const sealedIn = (definition: Definition, inner: AnkhRecord, to = ivy, field = 'ciphertext') => sealRecord(inner, kem('vector/ivy').key, { kind: kindOf(definition), field, to }, randomness('other'));
  const quietly = createNobodyRecord({ kind: kindOf(quiet), published: wrapToIvy.published, expires: at(90_000_000), body: { to: ivy, key: keyOf('vector/ivy'), ciphertext: sealedIn(quiet, room) } });
  const holding = (inner: AnkhRecord, kind = inner.kind) => ({ ...wrapToIvy, body: { ...wrapToIvy.body, kind, ciphertext: sealedIn(wrap, inner) } });
  const author = makeIdentity('vector/heidi');
  const bare = createRecord({ author: heidi, signer: author.signing(1), kind: K.statement, published: at(710_000), body: { content: 'Lunch on Friday?' } });
  const toHerself = createRecord({ author: heidi, signer: author.signing(1), kind: K.room, slot: membersSlot([heidi]), updated: at(709_000), body: { ...room.body, members: [heidi] } });
  return {
    description: 'Records with encrypted and sealed fields (03 §5.20), and what a signer holding identity finds in them, by field (12 §3.4), with the kinds a client must be allowed to decrypt, or that it refuses them as invalid, but where unsupported. definitions are those of the kinds they use, which a request has to come with (12 §2.3), but for a case with its own. decapsulationKeysHex are the ML-KEM-768 decapsulation keys, expanded as FIPS 203 has them, by the CID of each one\'s public key, by which records name it (06 §2). Records with encrypted fields are given only as far as opening them needs. ML-KEM\'s randomness and boxes\' salts are fixed here; real ones MUST be random. In files, encrypted files (06 §3): the secret and size a record gives, the file, or fill, the byte it repeats size times, and what it\'s encrypted to, with its length and CID; and ones that don\'t open, invalid but where unsupported. In rooms, some rooms (kinds/room.md), each with its locator and key, and records in them (kinds/room-record.md): the room each is opened with, by its place in the list, and what it holds, or that it\'s refused as invalid. In connectionRequests, a pairing URI and its request\'s locator (kinds/connection-request.md), and records opened with a URI\'s identity and secret: what each holds, or that it\'s refused as invalid. In connectionMessages, the start of a connection (kinds/connection-message.md#encryption): each side\'s connection identity, the seed of its encryption key (d ‖ z, FIPS 203) and the shared secret of its first message; what each sends, in order, and what that holds; and records after those that the service ignores.',
    decapsulationKeysHex: Object.fromEntries(names.map((n) => [keyOf(n), hex(kem(n).secretKey)])),
    definitions,
    cases: [
      opens('Heidi\'s notes, padded to 1,024 bytes', heidi, encrypted),
      opens('the words and topics Heidi mutes (kinds/muted-words.md)', heidi, heidisMutedWords()),
      opens('notes longer than 1,024 bytes, padded to 2,048', heidi, heidisNotes('é'.repeat(600))),
      fails('the notes\' ciphertext in a record of another kind: it doesn\'t open', heidi, { ...encrypted, kind: kindOf(drafts) }),
      fails('one made for another field', heidi, notesOf({ text: 'x' }, { field: 'text' })),
      fails('one made for another author', heidi, notesOf({ text: 'x' }, { author: ivy })),
      fails('one sealed to another key than the record names', heidi, { ...encrypted, body: { ...encrypted.body, key: keyOf('vector/ivy') } }),
      fails('one changed by one bit', heidi, { ...encrypted, body: { ...encrypted.body, notes: flipped(encrypted.body.notes) } }),
      fails('one that opens to a value its kind doesn\'t allow', heidi, notesOf({ color: 'yellow' })),
      fails('someone else\'s notes, which have nothing for the identity to open', ivy, encrypted),
      opens('a wrap to Ivy, holding a room of hers and Heidi\'s', ivy, wrapToIvy),
      opens('the wrap of the same room to Heidi, for her other devices', heidi, wrapToHeidi),
      opens('the room in a kind of wrap this specification doesn\'t define, that expires and doesn\'t name the kind inside', ivy, quietly),
      fails('a wrap to someone else', heidi, wrapToIvy),
      fails('a wrap changed by one bit', ivy, { ...wrapToIvy, body: { ...wrapToIvy.body, ciphertext: flipped(wrapToIvy.body.ciphertext) } }),
      fails('a wrap whose ciphertext is of a type this version doesn\'t support: unsupported', ivy, { ...wrapToIvy, body: { ...wrapToIvy.body, ciphertext: laterType(wrapToIvy.body.ciphertext) } }, 'unsupported'),
      fails('what was sealed in one kind of wrap, in another', ivy, { ...wrapToIvy, body: { ...wrapToIvy.body, ciphertext: quietly.body.ciphertext! } }),
      fails('what was sealed to Ivy\'s key for Heidi', ivy, { ...wrapToIvy, body: { ...wrapToIvy.body, ciphertext: sealedIn(wrap, room, heidi) } }),
      fails('a wrap naming another kind than the one inside', ivy, holding(room, K.notes)),
      fails('a wrap of a statement, a kind that isn\'t for sealing', ivy, holding(bare)),
      fails('a wrap to Ivy of a room she isn\'t in', ivy, holding(toHerself)),
      lacks('Heidi\'s notes, without the definition of their kind', heidi, encrypted, [drafts], 'invalid'),
      lacks('a wrap, without the definition of wrap', ivy, wrapToIvy, [VECTOR_DEFINITIONS.room], 'invalid'),
      lacks('a wrap, without the definition of the kind inside: unsupported, as a client can\'t always know it', ivy, wrapToIvy, [wrap], 'unsupported'),
      lacks('the other kind of wrap, with the definition of another kind than the one inside: unsupported', ivy, quietly, [quiet, notes], 'unsupported'),
    ],
    files: fileVectors(),
    rooms: roomVectors(),
    connectionRequests: connectionRequestVectors(),
    connectionMessages: connectionVectors(),
  };
}

/** Secrets from derivation keys: apps' (12 §3.5) and default Nostr keys (12 §6.3). */
function signerVectors() {
  const identity = (name: string) => {
    const s = name === 'example' ? EXAMPLE : seed(`vector/signer/${name}`, SEED_BYTES);
    const dk = derivationKey(s);
    const nostr = nostrKeyPair(dk);
    const derived = [
      ['https://app.example', 'settings'],
      ['https://app.example', 'drafts'],
      ['https://app.example:8443', 'settings'],
      ['android:com.example.app', 'settings'],
      ['https://app.example', 'é🦀'],
      ['https://app.example', 'ankh/v1/nostr'],
    ].map(([namespace, info]) => ({ namespace, info, secretHex: hex(deriveSecret(dk, namespace!, info)) }));
    const keys = { identity: createSigner('slh128s', keySeeds.root(s)).identity, encryption: [0, 1].map((n) => kemKeyPair(keySeeds.encryption(s, n)).key) };
    return { name, seedHex: hex(s), secret: formatSecret(s), signs: inscribe(s), keys, derivationKeyHex: hex(dk), derived, nostr: { secretKeyHex: hex(nostr.secretKey), publicKey: nostr.publicKey } };
  };
  return {
    description: 'An identity\'s seed, as text (01 §10.1), and as the signs of a picture, each by its number, from cell 1 to cell 60 (docs/secret-ankh.md): example is the one drawn there. The keys made from it (01 §10): the identity, and its first two encryption keys. And what signers derive from its derivation key, also made from the seed: the secrets derive gives clients, by the namespace the transport gives and the info the client does (12 §3.5), and the default Nostr key, its public key as Nostr writes it, 32 bytes in hex (12 §6.3).',
    identities: [identity('heidi'), identity('ivy'), identity('example')],
  };
}

/** Tokens, and requests to a service with them (09). */
function authVectors(keyRecords: AnkhRecord[]) {
  const url = 'https://api.example.com/v1';
  const ivy = makeIdentity('vector/ivy');
  const heidi = makeIdentity('vector/heidi');
  // While Ivy's key is good, and after two of Heidi's weren't.
  const now = T0 + 20_000_000_000;
  const auth = (o: Partial<Parameters<typeof createAuth>[0]> = {}) => createAuth({ author: ivy.identity, signer: ivy.signing(0), url, now: now - 60_000, ...o });
  const transfer = '{"to":"heidi","amount":5}';
  const plain = auth();
  const list = auth({ request: bindRequest('GET', '/transfers?limit=5') });
  const root = auth({ request: bindRequest('GET', '') });
  const spend = auth({ request: bindRequest('POST', '/transfers', utf8(transfer)) });
  const upload = FILE_OPERATIONS.upload;
  const remove = FILE_OPERATIONS.delete;
  const uploads = auth({ kinds: [upload] });
  const boundUpload = auth({ kinds: [upload], request: bindRequest('PUT', '/upload', utf8('a file')) });
  const header = (json: Record<string, unknown>) => `Ankh ${b64u.encode(utf8(canonical(json)))}`;
  const { id, kind, sig, ...rest } = plain;
  const changed = { ...rest, kind, expires: timestamp(now + 60_000) };
  const otherKind = createRecord({ author: ivy.identity, signer: ivy.signing(0), kind: K.statement, published: plain.published, expires: plain.expires, body: plain.body });
  const request = (name: string, authorization: string, method = 'GET', target = '/account', body?: string, operation?: string) => {
    const r = checkToken(authorization, { url, now, request: { method, target }, operation, keyRecords: (author, key) => keyRecords.filter((e) => e.author === author && e.slot === key) })!;
    const expected = !r.ok ? { error: r.code } : r.request && !checkBoundBody(r.request, utf8(body ?? '')) ? { error: 'auth-required' } : { author: r.author };
    return { name, method, target, ...(body === undefined ? {} : { body }), ...(operation === undefined ? {} : { operation }), authorization, expected };
  };
  // A service that takes key records itself (09 §3.1).
  const service = new ServiceKeys(() => now);
  const post = (name: string, record: AnkhRecord) => {
    const { id, result } = service.receive(publishRequest(record, (k) => Object.values(ALL_DEFINITIONS).find((d) => kindOf(d) === k)));
    return { name, record, expected: publishResponse(id, result) };
  };
  const signIn = (name: string, n: number) => {
    const authorization = authHeader(auth({ signer: ivy.signing(n) }));
    const r = checkToken(authorization, { url, now, request: { method: 'GET', target: '/account' }, keyRecords: service.keyRecords })!;
    return { name, method: 'GET', target: '/account', authorization, expected: r.ok ? { author: r.author } : { error: r.code, ...(r.code === 'key-missing' ? { key: r.key } : {}) } };
  };
  const issued = ivy.issue(0);
  const revoked = ivy.issue(0, { at: 1_000, edits: issued, revoked: 'compromised' });
  const steps = [
    signIn('a key the service has not been sent', 0),
    post('its key record', issued),
    post('the same again', issued),
    signIn('the key, now that the service has it', 0),
    signIn('the user\'s next key', 1),
    post('the next key\'s record', ivy.issue(1)),
    post('the revocation of the first', revoked),
    signIn('the next key, now that the service has it', 1),
    signIn('the revoked key', 0),
    post('the revoked key\'s record from before', issued),
    post('a later version that doesn\'t revoke it', ivy.issue(0, { at: 2_000, edits: issued })),
    signIn('the revoked key, still', 0),
    post('a record of another kind', plain),
  ];
  return {
    description:
      'Authentication to any HTTP service (09). In operations, the kinds of the operations named in 09 §8.1 and 14 §8. In tokens, auth records and the token each makes (09 §2). In requests, requests to the service at url, at the time now, each with its method, what follows url in its URL, its body if it has one, the kind of its operation if the service names them (09 §8) and its Authorization header; and who it is from, or the error it is refused with, by the key records in keys.json (09 §3, §4). In steps, what is sent in order to a service at the same url that takes key records itself, and has none to begin with (09 §3.1): a record published to it, with the definition of its kind, and what it answers; or a request, as in requests.',
    url,
    now: timestamp(now),
    operations: ['relay-publish', 'relay-query', 'relay-count', 'relay-schedule', 'relay-push', 'file-upload', 'file-list', 'file-delete'].map((name) => ({ name, kind: operationKind(name) })),
    tokens: [
      { name: 'for any request to the service', record: plain, token: authToken(plain) },
      { name: 'for one request without a body', record: list, token: authToken(list) },
      { name: 'for one request with a body', record: spend, token: authToken(spend) },
      { name: 'for one operation', record: uploads, token: authToken(uploads) },
    ],
    requests: [
      request('for any request', authHeader(plain)),
      request('for any request: another, with a body', authHeader(plain), 'POST', '/transfers', transfer),
      request('the scheme in lower case', authHeader(plain).replace('Ankh', 'ankh')),
      request('for one request: that one', authHeader(list), 'GET', '/transfers?limit=5'),
      request('for one request: another query', authHeader(list), 'GET', '/transfers?limit=6'),
      request('for one request: the same query, written another way', authHeader(list), 'GET', '/transfers?limit=%35'),
      request('for one request: another method', authHeader(list), 'HEAD', '/transfers?limit=5'),
      request('for one request without a body: with one', authHeader(list), 'GET', '/transfers?limit=5', '{}'),
      request('for the service\'s base URL itself: that', authHeader(root), 'GET', ''),
      request('for the service\'s base URL itself: with a slash after', authHeader(root), 'GET', '/'),
      request('for one request with a body: that one', authHeader(spend), 'POST', '/transfers', transfer),
      request('for one request with a body: another body', authHeader(spend), 'POST', '/transfers', transfer.replace('5', '500')),
      request('for one request with a body: without it', authHeader(spend), 'POST', '/transfers'),
      request('for any operation: one of them', authHeader(plain), 'PUT', '/upload', 'a file', upload),
      request('for one operation: that one', authHeader(uploads), 'PUT', '/upload', 'a file', upload),
      request('for one operation: another', authHeader(uploads), 'DELETE', '/abc', undefined, remove),
      request('for one operation: to a service that names none', authHeader(uploads), 'PUT', '/upload', 'a file'),
      request('for two operations: one of them', authHeader(auth({ kinds: [upload, remove] })), 'DELETE', '/abc', undefined, remove),
      request('for one operation and one request: both', authHeader(boundUpload), 'PUT', '/upload', 'a file', upload),
      request('for one operation and one request: another request for it', authHeader(boundUpload), 'PUT', '/upload', 'another', upload),
      request('for one operation and one request: that request, for another operation', authHeader(boundUpload), 'PUT', '/upload', 'a file', remove),
      request('for another service', authHeader(auth({ url: 'https://api.example.org/v1' }))),
      request('for a URL the service is under', authHeader(auth({ url: 'https://api.example.com' }))),
      request('expired', authHeader(auth({ now: now - 600_000 }))),
      request('dated more than ten minutes ahead', authHeader(auth({ now: now + 600_001 }))),
      request('lasting more than ten minutes', authHeader(auth({ lifetime: 600_001 }))),
      request('by a key the service finds no key record for', authHeader(auth({ signer: ivy.signing(1) }))),
      request('by a key since retired', authHeader(auth({ author: heidi.identity, signer: heidi.signing(2) }))),
      request('changed after it was signed', header({ ...changed, id: cidOf(changed), sig })),
      request('changed after it was signed, with the id it had', header({ ...changed, id, sig })),
      request('a record of another kind, for the same url', authHeader(otherKind)),
      request('without its kind', header({ ...rest, id, sig })),
      request('without its id', header({ ...rest, kind, sig })),
      request('another scheme', 'Bearer abc'),
    ],
    steps,
  };
}

/** Push notifications (13): what may be registered, and pushes of some of the records in records.json. */
function pushVectors(cases: { name: string; record: unknown; expected: { valid?: boolean } }[]) {
  const relay = 'https://relay.example.com';
  const now = T0 + 20_000_000_000;
  const ivy = makeIdentity('vector/ivy').identity;
  // A seed of 32 bytes is a P-256 private key as it is, but for one in 2^32.
  const appKey = seed('push/app', 32);
  const url = 'https://push.example.com/push/kq3v';
  const target: PushTarget = { url, p256dh: b64u.encode(p256.getPublicKey(appKey, false)), auth: b64u.encode(seed('push/auth', 16)), vapid: b64u.encode(seed('push/vapid', 32)) };
  const good = { name: "Example on Ivy's phone", target, queries: { mentions: { where: { 'body.mentions': ivy, author: { $ne: ivy } } } } };
  const registration = (name: string, change: Record<string, unknown> = {}) => {
    const input = { ...good, ...change };
    try {
      checkRegistration(input);
      return { name, registration: input, expected: { id: registrationId((input.target as PushTarget).url) } };
    } catch (err) {
      return { name, registration: input, expected: { error: (err as AnkhError).code } };
    }
  };
  const where = { 'body.mentions': ivy };
  const push = (name: string, queries: string[], record?: AnkhRecord) => {
    const message = pushMessage(relay, ivy, queries, record);
    const random = { secretKey: seed(`push/${name}/key`, 32), salt: seed(`push/${name}/salt`, 16) };
    return { name, message, senderKeyHex: hex(random.secretKey), saltHex: hex(random.salt), body: b64u.encode(encryptPush(target, message, random)) };
  };
  const valid = cases.filter((c) => c.expected.valid).map((c) => c.record as AnkhRecord);
  const bySize = [...valid].sort((a, b) => canonical(a).length - canonical(b).length);
  return {
    description:
      'Push notifications (13). In registrations, what an app sends to POST /push, and the id it gets or the error it is refused with, within the least limits (10 §1.2). In pushes, messages (13 §3.3) of records in records.json, each with the body that carries it to target, made with senderKeyHex, the P-256 private key made for that push, and saltHex, both random in real ones; appKeyHex, the private key of p256dh, opens it. In authorization, the header of a push at the time now, its signature by RFC 6979, which real ones needn\'t use, and the key that a push service is given of vapid.',
    bodyBytes: PUSH_BODY_BYTES,
    registrations: [
      registration('one query'),
      registration('several, one with accept', { queries: { ...good.queries, 'to_me-2': { where, accept: { cid: ['raw/sha2-256'] } } } }),
      registration('no queries', { queries: {} }),
      registration('eleven queries', { queries: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`q${i}`, { where }])) }),
      registration('a query with a limit', { queries: { mentions: { where, limit: 5 } } }),
      registration('a query\'s name with a space', { queries: { 'my mentions': { where } } }),
      registration('no name', { name: '' }),
      registration('a member it doesn\'t have', { sound: 'bell' }),
      registration('a target over http', { target: { ...target, url: 'http://push.example.com/push/kq3v' } }),
      registration('a target with a fragment', { target: { ...target, url: `${url}#x` } }),
      registration('a compressed public key', { target: { ...target, p256dh: b64u.encode(p256.getPublicKey(appKey, true)) } }),
      registration('a public key that isn\'t on the curve', { target: { ...target, p256dh: b64u.encode(concat(Uint8Array.of(4), new Uint8Array(64).fill(1))) } }),
      registration('an auth of 15 bytes', { target: { ...target, auth: b64u.encode(seed('push/auth', 15)) } }),
      registration('a vapid of zeros', { target: { ...target, vapid: b64u.encode(new Uint8Array(32)) } }),
    ],
    target,
    appKeyHex: hex(appKey),
    pushes: [
      push('a record that fits', ['mentions'], bySize[0]!),
      push('a record that doesn\'t fit, by its id', ['mentions', 'messages'], bySize.at(-1)!),
      push('a catch-up', ['mentions']),
    ],
    authorization: { now: timestamp(now), sub: relay, header: vapidHeader(target, relay, now), publicKey: vapidPublicKey(target.vapid) },
  };
}

/** Files on relays (14). */
function uploadVectors() {
  const files = ['a page', 'a picture', ''].map((text) => ({ cid: rawCid(utf8(text)), size: utf8(text).length }));
  const from = ['https://files.example.org/files/{cid}', 'https://blossom.example/{sha256}'];
  const unsupported = `b${b32.encode(concat(Uint8Array.of(1, 0x55, 0x16, 32), new Uint8Array(32).fill(7)))}`;
  const request = (name: string, body: unknown) => {
    try {
      readKeepRequest(body);
      return { name, request: body, valid: true };
    } catch (err) {
      return { name, request: body, valid: false, error: (err as AnkhError).code };
    }
  };
  const name = (what: string, text: string) => {
    try {
      return { name: what, text, valid: true, ...readFileName(text) };
    } catch (err) {
      return { name: what, text, valid: false, error: (err as AnkhError).code };
    }
  };
  return {
    description:
      'Relays that store files (14). In files, where the relay at a base URL has a file, with the extension of its type, if one is given that has any (14 §2.1). In names, what a GET has after /files/: valid, with the CID, and the media type if the extension says it, or the error. In requests, bodies of POST /files, valid or refused as a whole with the error (14 §4). In types, whether a relay whose types in /info are these takes an upload of a media type (14 §7).',
    files: [
      ...files.map(({ cid }) => ({ base: 'https://files.example.com/v1', cid, url: fileAt('https://files.example.com/v1', cid) })),
      ...['image/webp', 'image/jpeg', 'text/html'].map((type) => ({ base: 'https://files.example.com/v1', cid: files[1]!.cid, type, url: fileAt('https://files.example.com/v1', files[1]!.cid, type) })),
    ],
    names: [
      name('no extension', files[1]!.cid),
      ...Object.keys(FILE_EXTENSIONS).map((x) => name('an extension that\'s listed', `${files[1]!.cid}.${x}`)),
      ...['html', 'svg', 'later123'].map((x) => name('an extension that isn\'t listed, which says nothing', `${files[1]!.cid}.${x}`)),
      name('an extension in capitals', `${files[1]!.cid}.WEBP`),
      name('a dot with nothing after it', `${files[1]!.cid}.`),
      name('an extension of nine characters', `${files[1]!.cid}.extension`),
      name('two extensions', `${files[1]!.cid}.tar.zip`),
      name('an extension that\'s percent-encoded', `${files[1]!.cid}.%77ebp`),
      name('a path under the CID', `${files[1]!.cid}/picture.webp`),
      name('an extension alone', '.webp'),
      name('a CID of a type that isn\'t supported', `${unsupported}.webp`),
    ],
    requests: [
      request('files, one of them empty', { files }),
      request('files, and where to get them', { files, from }),
      request('a file by a CID of a type that isn\'t supported, which is refused by itself', { files: [{ cid: unsupported, size: 7 }] }),
      request('no files', { files: [] }),
      request('more files than 1,000', { files: Array.from({ length: 1_001 }, (_, i) => ({ cid: rawCid(utf8(`${i}`)), size: `${i}`.length })) }),
      request('a file twice', { files: [files[0], files[0]] }),
      request('a file without its size', { files: [{ cid: files[0]!.cid }] }),
      request('a file by its hash in hex', { files: [{ cid: hex(cidHash(files[0]!.cid)), size: 6 }] }),
      request('from nowhere', { files, from: [] }),
      request('from a URL with nowhere to put a hash', { files, from: ['https://files.example.org/files/'] }),
      request('from an http URL', { files, from: ['http://files.example.org/files/{cid}'] }),
      request('from nine places', { files, from: Array.from({ length: 9 }, (_, i) => `https://f${i}.example/{cid}`) }),
      request('a member it doesn\'t have', { files, urls: from }),
    ],
    types: [
      { types: ['image/*', 'application/pdf'], type: 'image/webp' },
      { types: ['image/*', 'application/pdf'], type: 'application/pdf' },
      { types: ['image/*', 'application/pdf'], type: 'application/octet-stream' },
      { types: ['image/*'], type: 'imagery/webp' },
    ].map((x) => ({ ...x, taken: takesType(x, x.type) })),
  };
}

/** Texts in Markdown, with what a client shows of them (kinds/fields.md#markdown): what's Ankh's own to say, as CommonMark has tests of its own. */
function markdownVectors() {
  const ivy = makeIdentity('markdown/ivy').identity;
  const npub = 'nostr:npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6';
  const address = formatAddress(ivy, kindOf(ALL_DEFINITIONS.article!), 'why-ankh');
  const file = (variant: string, name: string) => ({ variant, url: `https://files.example.com/${name}` });
  const shown = (name: string, content: string, body: Body = {}) => ({ name, body: { ...body, content }, expected: shownMarkdown(parseMarkdown(content), body) });
  return {
    description: 'Texts in Markdown, with what a client shows of them (kinds/fields.md#markdown), as a tree of blocks and what is in them. Of each body there is only what matters: content, mentions, and the variant and url of each of its media, which index counts from 0. A list has a start if it is numbered, and an item is checked, or not, if it is a task. What CommonMark says is in the tests that come with it, and not here.',
    cases: [
      shown('all of CommonMark but HTML', '## Sizes\n\nA *signature* is **small**, `n = 512`.\\\nNext line\n\n3. one\n4. two\n\n> quoted\n\n---\n\n```ts\nlet x = 1;\n```'),
      shown('a table', '| Key | Bytes |\n| --- | ---: |\n| Falcon | 666 |'),
      shown('strikethrough, by one tilde or two', '~one~ ~~two~~ ~~~three~~~'),
      shown('tasks', '- [x] done\n- [ ] to do\n- neither'),
      shown('links that are only written out', 'See https://ankh.dev/why, www.example.com and heidi@example.com.'),
      shown('a line break alone is a space', 'one\ntwo'),
      shown('HTML in a line is text, and what is between tags is still Markdown', 'a <b>*bold*</b><br>and <!-- a note --> all'),
      shown('a block of HTML is text, and Markdown in it is not read', '<div onclick="alert(1)">\n  *not read*\n</div>\n\n*read*'),
      shown('a script', '<script>\nalert(1)\n\nalert(2)\n</script>'),
      shown('a comment', '<!-- Describe the bug -->\n\nIt broke.'),
      shown('HTML in a quote and an item', '> <p>quoted</p>\n\n- <hr>'),
      shown('a picture in HTML is text too, even if it is in media', '<img src="https://files.example.com/a.webp">', { media: [file('image', 'a.webp')] }),
      shown('what looks like HTML but is Markdown: characters by name, and a link in brackets', '&lt;b&gt; &amp; &copy; <https://ankh.dev/why>'),
      shown('footnotes are text', 'Small.[^1]\n\n[^1]: By 90 %.'),
      shown('alerts are quotes, and formulas, emoji, names and numbers are text', '> [!NOTE]\n> Read this.\n\n$x^2$ :tada: @ivy #123'),
      shown('front matter is what Markdown makes of it', '---\ntitle: No\n---'),
      shown('links by each scheme that may be one', `[a](https://ankh.dev) [b](http://ankh.dev/) [c](mailto:heidi@example.com) [d](${address}) [e](${ivy}) [f](${npub}) [g](acct:ivy@ivy.example)`),
      shown('links that are only their text', '[a](javascript:alert(1)) [b](JavaScript:alert(1)) [c](data:text/html,hi) [d](file:///etc/passwd) [e](/about) [f](#sizes) [g](about.md) [h](//example.com) [*i*]()'),
      shown('a link is written as a url is', '[a](HTTPS://Example.com:443/ü?a=1&amp;b=2)'),
      shown('a link by a definition, of which the first counts', '[a][x]\n\n[x]: https://example.com/1\n[x]: https://example.com/2'),
      shown('people in mentions, and one who is not', `[Ivy](${ivy}) and [Alex](${npub})`, { mentions: [ivy] }),
      shown('a person in mentions, by a link that says where to find them', `[Ivy](ankh:${ivy}?relay=https://relay.example.com)`, { mentions: [ivy] }),
      shown('a person in mentions, by a web address written in another way', '[Gargron](https://Mastodon.social/users/Gargron)', { mentions: ['https://mastodon.social/users/Gargron'] }),
      shown('files in media, whatever they are', '![A chart](https://files.example.com/a.webp) ![A talk](https://files.example.com/b.mp4)', { media: [file('image', 'a.webp'), file('video', 'b.mp4')] }),
      shown('a file in media, written in another way', '![A chart](HTTPS://files.example.com/a%20b\\_c.webp)', { media: [file('image', 'a%20b_c.webp')] }),
      shown('a picture that is not in media is a link', '![A chart](https://tracker.example/a.webp) ![](https://tracker.example/b.webp)', { media: [file('image', 'a.webp')] }),
      shown('a picture that is not in media and may not be a link is text', '![A chart](data:image/png;base64,AAAA) ![](a.webp)'),
      shown('a picture in a link: in media, and not', '[![A chart](https://files.example.com/a.webp)](https://ankh.dev/why) [![A badge](https://tracker.example/b.svg)](https://ankh.dev/why)', { media: [file('image', 'a.webp')] }),
    ],
  };
}

export function buildVectors(): Record<string, unknown> {
  const { keysFile, recordsFile, queriesFile } = keyVectors();
  return {
    'encoding.json': encodingVectors(),
    'kinds.json': kindVectors(),
    'keys.json': keysFile,
    'records.json': recordsFile,
    'queries.json': queriesFile,
    'sites.json': siteVectors(),
    'containers.json': containerVectors(),
    'git.json': gitVectors(recordsFile.cases as never),
    'files.json': uploadVectors(),
    'markdown.json': markdownVectors(),
    'accounts.json': accountVectors(),
    'encryption.json': encryptionVectors(),
    'signers.json': signerVectors(),
    'auth.json': authVectors(keysFile.keyRecords),
    'push.json': pushVectors(recordsFile.cases as never),
  };
}

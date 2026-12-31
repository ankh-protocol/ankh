// Remote signers (kinds/connection-message.md#remote-signers), over a real relay:
// an app and a signer that have nothing in common but it and a pairing URI.

import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { after, test } from 'node:test';
import { AnkhSigner, ALL_DEFINITIONS, b64u, createConnectionRecord, createEncryptionKeyRecord, createKeyRecord, keySlot, POST_KIND, RelayClient, RemoteSigner, SignerError, SignerHost, validateRecord, workOf, type ConnectionOptions, type ConnectionState, type Grants, type HostState, type Permission, type Question } from '../../ref/src/index.ts';
import { at, kem, key, makeIdentity, root, seed, signingSecret } from '../../ref/test/helpers.ts';
import { createRelay } from '../src/server.ts';

const heidi = makeIdentity('heidi');
const POST = ALL_DEFINITIONS.post!;
const closing: (() => unknown)[] = [];
after(async () => {
  for (const close of closing.reverse()) await close();
});

async function relay(config: Parameters<typeof createRelay>[0] = {}) {
  const port = await new Promise<number>((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => done(p));
    });
  });
  const url = `http://127.0.0.1:${port}/`;
  const r = createRelay({ port, url, database: ':memory:', ...config });
  // As in relay.test.ts: a test signs for longer than idle connections are kept.
  r.server.keepAliveTimeout = 0;
  await r.listen();
  closing.push(() => r.close());
  return url;
}

/** A signer that holds Heidi, and what its user was asked. */
function signerFor(o: { answers?: boolean; permissions?: Permission[]; grants?: Grants } = {}) {
  const asked: Question[] = [];
  const grants: Grants = o.grants ?? new Map();
  const held = { identity: heidi.identity, signer: heidi.signing(0), keyRecords: [heidi.issue(0)], secrets: (k: string) => (k === keySlot(heidi.identity, kem('heidi').key) ? kem('heidi').secretKey : undefined) };
  const user = {
    connect: async () => (o.answers === false ? undefined : { identity: heidi.identity, permissions: o.permissions ?? [] }),
    allow: async (q: Question) => (asked.push(q), true),
  };
  return { signer: new AnkhSigner([held], user, Date.now, grants), asked, grants };
}

/** Identities for connections, the same in every run: a root takes a second to make one. The last test has real ones. */
let connections = 0;
function made(): Pick<ConnectionOptions, 'createSeeds' | 'createRecord'> {
  const label = `remote/${connections++}`;
  return {
    createSeeds: () => ({ root: b64u.encode(seed(`slh128s/${label}`, 48)), signing: b64u.encode(signingSecret(label)), encryption: b64u.encode(seed(`mlkem1024/${label}`, 64)) }),
    createRecord: ({ which }) => (which === 'keyRecord' ? createKeyRecord({ root: root(label), key: key(label).key, updated: at() }) : createEncryptionKeyRecord(root(label), kem(label).key, at())),
  };
}

const params = { client: { name: 'Example' } };
const signs = (content: string) => {
  const now = new Date().toISOString();
  return { method: 'sign', params: { identity: heidi.identity, record: { kind: POST_KIND, slot: 'p6yqcueapkm3x', published: now, updated: now, body: { content } }, definitions: [POST] } };
};
const isPost = (e: unknown, content: string) => {
  assert.equal((e as { body: { content: string } }).body.content, content);
  assert.ok(validateRecord(e, [heidi.issue(0)]).valid);
};

test('a signer takes an app\'s pairing URI, and signs its posts; both go on from what they kept', { timeout: 60_000 }, async () => {
  const relays = [await relay()];
  const { signer, asked, grants } = signerFor();
  let app: ConnectionState;
  const { uri, remote, connected } = await RemoteSigner.invite(relays, params, { ...made(), save: (s) => void (app = structuredClone(s)) });
  assert.match(uri, /^ankh\+signer:did:key:/);
  await assert.rejects(SignerHost.accept(uri.replace('ankh+signer:', 'ankh+wallet:'), signer), /not a pairing link for signers/);
  let kept: HostState;
  const host = (await SignerHost.accept(uri, signer, { ...made(), save: (s) => void (kept = structuredClone(s)) }))!;
  closing.push(() => host.stop());
  assert.equal((await connected).identity, heidi.identity);
  assert.deepEqual((await connected).methods, []);
  isPost(await remote.signer(signs('one')), 'one');
  // Two at once, each with its own answer.
  const [two, three] = await Promise.all([remote.signer(signs('two')), remote.signer(signs('three'))]);
  isPost(two, 'two');
  isPost(three, 'three');
  assert.equal(asked.length, 3);
  assert.equal(asked[0]!.record!.body.content, 'one');
  await assert.rejects(remote.signer({ method: 'dance', params: {} }), (e: SignerError) => e.code === 'unsupported');

  host.stop();
  const later = new SignerHost(kept!, signerFor({ grants }).signer);
  closing.push(() => later.stop());
  later.start();
  isPost(await new RemoteSigner(app!).signer(signs('four')), 'four');
  assert.equal(asked.length, 3, 'what was answered before isn\'t asked again');

  // The URI was for one signer: the app doesn't hear another that takes it.
  const { signer: late, asked: askedLate } = signerFor();
  const second = await SignerHost.accept(uri, late, made());
  closing.push(() => second!.stop());
  isPost(await new RemoteSigner(app!).signer(signs('five')), 'five');
  assert.equal(askedLate.length, 0);
});

test('an app gets what its user allows, until it lets go, or nothing if they decline', { timeout: 60_000 }, async () => {
  const relays = [await relay()];
  const invited = await RemoteSigner.invite(relays, { ...params, permissions: [{ method: 'sign', kind: POST_KIND }], definitions: [POST] }, made());
  const { signer, asked } = signerFor({ permissions: [{ method: 'sign', kind: POST_KIND }] });
  const host = await SignerHost.accept(invited.uri, signer, made());
  closing.push(() => host!.stop());
  assert.equal((await invited.connected).identity, heidi.identity);
  isPost(await invited.remote.signer(signs('hello')), 'hello');
  assert.equal(asked.length, 0, 'the user allowed it for good');
  assert.equal(await invited.remote.signer({ method: 'disconnect', params: { identity: heidi.identity } }), true);
  await assert.rejects(invited.remote.signer(signs('more')), (e: SignerError) => e.code === 'not-found');
  await invited.remote.end();
  await assert.rejects(invited.remote.signer(signs('more')), (e: SignerError) => e.code === 'unavailable', 'the relay refuses a key that was retired');

  const declined = await RemoteSigner.invite(relays, params, made());
  const refused = assert.rejects(declined.connected, (e: SignerError) => e.code === 'not-allowed');
  assert.equal(await SignerHost.accept(declined.uri, signerFor({ answers: false }).signer, made()), undefined);
  await refused;
});

test('it does the work a relay asks, and one relay of two is enough', { timeout: 60_000 }, async () => {
  const url = await relay({ challenges: { newIdentity: 6 } });
  const { signer } = signerFor();
  const { uri, remote, connected } = await RemoteSigner.invite(['http://127.0.0.1:9/', url], params, made());
  const host = await SignerHost.accept(uri, signer, made());
  closing.push(() => host!.stop());
  await connected;
  isPost(await remote.signer(signs('worked for')), 'worked for');
});

test('its root signs each record once, whatever work the relay asks, more than it says too', { timeout: 60_000 }, async () => {
  let signed = 0;
  const url = await relay({ challenges: { newIdentity: 4 } });
  const { remote, connected } = await RemoteSigner.invite([url], params, { createRecord: (of) => (signed++, createConnectionRecord(of)) });
  connected.catch(() => {});
  remote.close();
  assert.equal(signed, 2);
  const { keyRecord, encryptionKeyRecord } = remote.state.me;
  const found = await new RelayClient(url).query({ where: { author: keyRecord.author, kind: { $in: [keyRecord.kind, encryptionKeyRecord.kind] } } });
  assert.deepEqual(found.map((e) => e.id).sort(), [keyRecord.id, encryptionKeyRecord.id].sort());
  for (const e of found) assert.ok(workOf(e, 'hashwx') >= 8);
});

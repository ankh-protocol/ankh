// Live channels over WebTransport, from Node to a relay.

import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { after, before, test } from 'node:test';
import { WebTransport } from '@fails-components/webtransport';
import { signer, createSigningKey } from '../../ref/src/algs.ts';
import { authHeader, createAuth } from '../../ref/src/auth.ts';
import { timestamp, utf8 } from '../../ref/src/codec.ts';
import { SIGNING_KEY_DEFINITION } from '../../ref/src/kinds.ts';
import { createKeyRecord, createRecord, type AnkhRecord, type Body } from '../../ref/src/record.ts';
import { createChannelSecret } from '../../ref/src/live/keys.ts';
import { LiveSession, type Arrived, type Peer, type Track } from '../../ref/src/live/session.ts';
import { connectTransport, joinChannel, type Transport, type TransportConstructor } from '../../ref/src/live/socket.ts';
import { createRelay, type Relay } from '../../relay/src/server.ts';
import { FORMAT } from '../src/formats.ts';
import { selfSigned, serveTransport } from '../src/webtransport.ts';

const Client = WebTransport as unknown as TransportConstructor;
const PORT = 18_000 + (process.pid % 10_000);
const url = `http://127.0.0.1:${PORT}`;
const root = signer('slh128s');
const own = signer('falcon512', createSigningKey());
let relay: Relay;
let transport: { url: string; close(): void };
let auth: string;
let keyRecord: AnkhRecord;

before(async () => {
  relay = createRelay({ port: PORT, url, database: ':memory:', publish: [{ where: {} }], auth: { work: { hashwx: 0 } }, live: {} });
  await relay.listen();
  transport = await serveTransport(relay.live!, { port: 0, host: '127.0.0.1' });
  keyRecord = createKeyRecord({ root, key: own.key, updated: timestamp(Date.now()) });
  assert.equal(relay.store.receive({ record: keyRecord, definitions: [SIGNING_KEY_DEFINITION] }).ok, true);
  auth = authHeader(createAuth({ author: root.identity, signer: own, url, now: Date.now() }));
});
after(async () => {
  transport.close();
  await relay.close();
});

async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 1_000 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
}

const TRACKS: Track[] = [
  { track: 1, kind: FORMAT.ship, delivery: 'datagram' },
  { track: 2, kind: FORMAT.event, delivery: 'reliable' },
  { track: 3, kind: FORMAT.video, delivery: 'group' },
];

async function enter(secret: string, transports?: Transport[]) {
  const { carrier } = await joinChannel(url, secret, { auth, transports, WebTransport: Client });
  const got: { peer: Peer; track: Track; arrived: Arrived }[] = [];
  let ended: string | undefined;
  carrier.onclose = (r) => (ended = r);
  const session: LiveSession = new LiveSession({
    secret,
    carrier,
    sign: (o) => createRecord({ author: root.identity, signer: own, kind: o.kind, published: timestamp(Date.now()), body: o.body as Body }),
    keyRecords: async () => [keyRecord],
    ontracks: (p) => p.tracks.forEach((t) => session.want(p, t.track)),
    ondata: (peer, track, arrived) => got.push({ peer, track, arrived }),
  });
  session.publish(TRACKS);
  await session.start();
  return { session, got, on: (track: number) => got.filter((g) => g.track.track === track).map((g) => g.arrived), ended: () => ended };
}

test('its own certificate is one that browsers take by its hash', () => {
  const { cert, hash } = selfSigned('relay.example');
  const x = new X509Certificate(cert);
  assert.ok(x.verify(x.publicKey) && x.checkHost('relay.example'));
  assert.equal(x.publicKey.asymmetricKeyDetails!.namedCurve, 'prime256v1');
  assert.ok(Date.parse(x.validTo) - Date.parse(x.validFrom) <= 14 * 86_400_000);
  assert.equal(Buffer.from(hash, 'base64url').toString('hex'), x.fingerprint256.replaceAll(':', '').toLowerCase());
});

test('people talk over WebTransport, and with someone on a WebSocket', async () => {
  const secret = createChannelSecret();
  const people = [await enter(secret), await enter(secret), await enter(secret, ['websocket'])];
  const [a, b, c] = people as [typeof people[0], typeof people[0], typeof people[0]];
  assert.deepEqual(people.map((p) => p!.session.transport), ['webtransport', 'webtransport', 'websocket']);
  await until(() => people.every((p) => p!.session.peers.length === 2 && p!.session.peers.every((x) => x.tracks.length === 3)));
  await new Promise((r) => setTimeout(r, 50));
  // Some of what was sent before they had each other's keys isn't theirs to read.
  const refused = (p: typeof a) => p!.session.peers.reduce((n, x) => n + x.stats.refused, 0);
  const before = people.map(refused);
  const frame = new Uint8Array(200_000).map((_, i) => i * 7);
  for (let i = 0; i < 20; i++) {
    a!.session.send(1, utf8(`datagram ${i}`));
    a!.session.send(2, utf8(`event ${i}`));
    await new Promise((r) => setTimeout(r, 10));
  }
  a!.session.send(1, frame.subarray(0, 5_000));
  for (let i = 0; i < 6; i++) a!.session.send(3, frame.subarray(0, i === 0 ? 200_000 : 900), { start: i === 0 });
  c!.session.send(2, utf8('from a socket'));
  for (const p of [b!, c!]) {
    await until(() => p.on(3).length === 6 && p.on(2).filter((x) => x.payload.length < 9).length === 20 && p.on(1).some((x) => x.payload.length === 5_000));
    assert.deepEqual(p.on(2).map((x) => new TextDecoder().decode(x.payload)).filter((t) => t.startsWith('event')), Array.from({ length: 20 }, (_, i) => `event ${i}`));
    assert.ok(p.on(1).some((x) => x.payload.length === 5_000), 'what is too long for a datagram comes too');
    // QUIC drops those that wait for some milliseconds, as they may on a busy machine.
    assert.ok(p.on(1).length > 10 && p.on(1).length <= 21, `${p.on(1).length} datagrams`);
    assert.deepEqual(p.on(3).map((x) => x.header.sequence), [0, 1, 2, 3, 4, 5]);
    assert.deepEqual(p.on(3)[0]!.payload, frame);
    assert.equal(refused(p), before[people.indexOf(p)]);
  }
  await until(() => a!.on(2).length === 1);
  assert.equal(a!.on(2).length, 1);
  a!.session.close();
  await until(() => b!.session.peers.length === 1 && c!.session.peers.length === 1);
  assert.deepEqual([b!.session.peers.length, c!.session.peers.length], [1, 1], 'they hear who goes');
  for (const p of [b!, c!]) p.session.close();
  await until(() => relay.live!.stats.channels === 0);
  assert.equal(relay.live!.stats.channels, 0);
});

test('a ticket is for one connection, and one that isn\'t good is for none', async () => {
  const { ticket, carrier } = await joinChannel(url, createChannelSecret(), { auth, WebTransport: Client });
  for (const at of [ticket.webtransport!.url, ticket.webtransport!.url.replace(/ticket=.*/, 'ticket=other')]) {
    const again = await connectTransport({ ...ticket.webtransport!, url: at }, Client).catch(() => undefined);
    let ended = again === undefined;
    if (again) again.onclose = () => (ended = true);
    await until(() => ended);
    assert.ok(ended);
  }
  assert.equal(relay.live!.stats.people, 1);
  carrier.close();
});

test('where UDP doesn\'t get through, it takes a WebSocket', async () => {
  class Nowhere extends (WebTransport as unknown as new (url: string, o?: object) => object) {
    constructor(at: string, o?: object) {
      super(at.replace(/:\d+\//, ':9/'), o);
    }
  }
  const { carrier } = await joinChannel(url, createChannelSecret(), { auth, WebTransport: Nowhere as unknown as TransportConstructor });
  assert.equal(carrier.transport, 'websocket');
  carrier.close();
});

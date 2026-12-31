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
import { channelOf, createChannelSecret } from '../../ref/src/live/keys.ts';
import { LiveChannel, type How } from '../../ref/src/live/channel.ts';
import { encodeJoin } from '../../ref/src/live/messages.ts';
import { connectLive, type Transport, type TransportConstructor } from '../../ref/src/live/socket.ts';
import { createRelay, type Relay } from '../../relay/src/server.ts';
import { selfSigned, serveTransport } from '../src/webtransport.ts';

const Client = WebTransport as unknown as TransportConstructor;
const PORT = 18_000 + (process.pid % 10_000);
const url = `http://127.0.0.1:${PORT}/`;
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

async function enter(secret: string, transports?: Transport[]) {
  const got: { data: Uint8Array; how: How }[] = [];
  let ended: string | undefined;
  const channel = new LiveChannel({
    secret,
    connect: () => connectLive(url, { transports, WebTransport: Client }),
    token: () => auth,
    sign: (o) => createRecord({ author: root.identity, signer: own, kind: o.kind, published: timestamp(Date.now()), body: o.body as Body }),
    keyRecords: async () => [keyRecord],
    ondata: (_, data, how) => got.push({ data, how }),
    onend: (r) => (ended = r),
  });
  await channel.join();
  return { channel, got, on: (lane?: number) => got.filter((g) => g.how.lane === lane).map((g) => g.data), ended: () => ended };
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
  const [a, b, c] = [await enter(secret), await enter(secret), await enter(secret, ['websocket'])];
  const people = [a, b, c];
  assert.deepEqual(people.map((p) => p.channel.transport), ['webtransport', 'webtransport', 'websocket']);
  await until(() => people.every((p) => p.channel.people.length === 2));
  const text = (d: Uint8Array) => new TextDecoder().decode(d);
  const large = new Uint8Array(200_000).map((_, i) => i * 7);
  for (let i = 0; i < 20; i++) {
    a.channel.send(utf8(`position ${i}`));
    for (const lane of [1, 2]) a.channel.send(utf8(`event ${i}`), { reliable: true, lane });
    await new Promise((r) => setTimeout(r, 10));
  }
  a.channel.send(large.subarray(0, 50_000));
  for (let i = 0; i < 3; i++) a.channel.send(large, { reliable: true, lane: 3 });
  a.channel.send(utf8('after them'), { reliable: true, lane: 3 });
  c.channel.send(utf8('from a socket'), { reliable: true });
  for (const p of [b, c]) {
    await until(() => p.on(3).length === 4 && p.on(2).length === 20 && p.on().some((x) => x.length === 50_000));
    for (const lane of [1, 2]) assert.deepEqual(p.on(lane).map(text).filter((t) => t.startsWith('event')), Array.from({ length: 20 }, (_, i) => `event ${i}`));
    assert.deepEqual(p.on(3).map((x) => x.length), [200_000, 200_000, 200_000, 10]);
    assert.deepEqual(p.on(3)[0], large);
    assert.ok(p.on().some((x) => x.length === 50_000), 'what is too long for a datagram comes too');
    // QUIC drops those that wait for some milliseconds, as they may on a busy machine.
    assert.ok(p.on().length > 10 && p.on().length <= 21, `${p.on().length} datagrams`);
    assert.equal(p.channel.people.reduce((n, x) => n + x.stats.refused, 0), 0);
  }
  await until(() => a.on(1).length === 1);
  assert.deepEqual(a.on(1).map(text), ['from a socket']);
  a.channel.leave();
  await until(() => b.channel.people.length === 1 && c.channel.people.length === 1);
  assert.deepEqual([b.channel.people.length, c.channel.people.length], [1, 1], 'they hear who goes');
  for (const p of [b, c]) p.channel.leave();
  await until(() => relay.live!.stats.channels === 0);
  assert.equal(relay.live!.stats.channels, 0);
});

test('whoever says anything else than a channel\'s messages is let go', async () => {
  const secret = createChannelSecret();
  const a = await enter(secret);
  for (const wrong of [[Uint8Array.of(99)], [encodeJoin(channelOf(secret).locator), Uint8Array.of(2, 65, 0)]]) {
    const carrier = await connectLive(url, { WebTransport: Client });
    let ended = false;
    carrier.onclose = () => (ended = true);
    for (const m of wrong) carrier.send(m);
    await until(() => ended);
    assert.ok(ended);
  }
  await until(() => relay.live!.stats.people === 1);
  assert.equal(relay.live!.stats.people, 1);
  assert.equal(a.ended(), undefined);
  a.channel.leave();
});

test('where UDP doesn\'t get through, it takes a WebSocket', async () => {
  class Nowhere extends (WebTransport as unknown as new (url: string, o?: object) => object) {
    constructor(at: string, o?: object) {
      super(at.replace(/:\d+\//, ':9/'), o);
    }
  }
  const carrier = await connectLive(url, { WebTransport: Nowhere as unknown as TransportConstructor });
  assert.equal(carrier.transport, 'websocket');
  carrier.close();
});

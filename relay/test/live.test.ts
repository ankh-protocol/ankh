// Live channels, a prototype (live/README.md), at a relay: over HTTP and WebSockets.

import assert from 'node:assert/strict';
import { createServer, connect as dial } from 'node:net';
import { after, test } from 'node:test';
import { authHeader, concat, createAuth, createRecord, DEFAULT_RULES, RelayClient, SIGNING_KEY_KIND, utf8, type Body } from '../../ref/src/index.ts';
import { channelOf, createChannelSecret } from '../../ref/src/live/keys.ts';
import { encodeDirect, encodeHeader, encodeHello, encodeWant, readFrom, readHeader, TYPE } from '../../ref/src/live/packet.ts';
import { LiveSession, type Carrier, type Peer } from '../../ref/src/live/session.ts';
import { connect, joinChannel, LIVE_INFO, type LiveTicket } from '../../ref/src/live/socket.ts';
import { makeIdentity, T0, type TestIdentity } from '../../ref/test/helpers.ts';
import type { LiveConfig } from '../src/live.ts';
import { createRelay, type Relay } from '../src/server.ts';

const ivy = makeIdentity('live/ivy');
const sam = makeIdentity('live/sam');
const NOW = T0 + 1_000;
const FORMAT = 'bafkreie6kau56jhuwamv4yj3byppmby4pfhrprojacpwvlhnffvaaawhwy';

const relays: Relay[] = [];
after(() => Promise.all(relays.map((r) => r.close())));

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

async function start(live: Partial<LiveConfig> | false = {}, path = '', clock = () => NOW) {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}${path}`;
  const relay = createRelay({ port, url, database: ':memory:', publish: DEFAULT_RULES, auth: { work: { hashwx: 0 } }, live }, clock);
  relays.push(relay);
  await relay.listen();
  for (const p of [ivy, sam]) assert.equal(relay.store.receive({ record: p.issue(0), definitions: [(await import('../../ref/src/kinds.ts')).SIGNING_KEY_DEFINITION] }).ok, true);
  return { relay, url, port };
}

const tokenOf = (who: TestIdentity, url: string) => authHeader(createAuth({ author: who.identity, signer: who.signing(0), url, now: NOW }));
const post = (url: string, body: unknown, auth?: string) => fetch(`${url}/live`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) } });
const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
/** Waits for something to be so. If it never is, the assertion after says what's wrong. */
async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 2_000 && !ok(); i++) await settle(5);
}

/** A connection that only passes bytes, and what it got. */
async function raw(url: string, secret: string, auth?: string) {
  const { carrier, ticket } = await joinChannel(url, secret, { auth });
  const got: Uint8Array[] = [];
  let closed: string | undefined;
  carrier.onmessage = (m) => got.push(m);
  carrier.onclose = (r) => (closed = r);
  return { carrier, got, number: ticket.sender, closed: () => closed };
}

const packet = (h: Partial<Parameters<typeof encodeHeader>[0]>, size = 16) => concat(encodeHeader({ delivery: 'datagram', track: 1, key: 1, group: 0, sequence: 0, tags: 0, ...h }), new Uint8Array(size));

test('a relay has live channels only if it\'s told to, and says so', async () => {
  const [off, on] = [await start(false), await start({ maxPeople: 5 })];
  assert.equal(LIVE_INFO in (await new RelayClient(off.url).info()), false);
  assert.equal((await post(off.url, {})).status, 404);
  const info = (await new RelayClient(on.url).info()) as unknown as Record<string, unknown>;
  assert.deepEqual(info[LIVE_INFO], { url: `${on.url}/live`, transports: ['websocket'], maxPeople: 5, maxBitsPerSecond: 4_000_000, maxMinutes: 240 });
});

test('opening takes a token, and joining only knowing where it is', async () => {
  const { url, relay } = await start({ maxPeople: 2 }, '/ankh');
  const { locator } = channelOf(createChannelSecret());
  const refused = await post(url, { locator });
  assert.deepEqual([refused.status, refused.headers.get('www-authenticate')], [401, 'Ankh']);
  for (const body of [{}, { locator: 'short' }, []]) assert.equal((await post(url, body, tokenOf(ivy, url))).status, 400);
  const opened = await post(url, { locator }, tokenOf(ivy, url));
  assert.equal(opened.status, 201);
  const first = (await opened.json()) as LiveTicket;
  assert.equal(first.sender, 1);
  const joined = await post(url, { locator });
  assert.equal(joined.status, 200);
  assert.equal(((await joined.json()) as LiveTicket).sender, 2);
  assert.equal((await post(url, { locator })).status, 429, 'it\'s full, with those on their way');
  // A ticket works once.
  const c = await connect(first.websocket);
  await assert.rejects(connect(first.websocket));
  await assert.rejects(connect(first.websocket.replace(/ticket=.*/, 'ticket=other')));
  assert.equal(relay.live!.stats.people, 1);
  c.close();
});

test('people meet at a relay, and what they say goes only to those who asked', async () => {
  const { url, relay } = await start();
  const client = new RelayClient(url);
  const secret = createChannelSecret();
  const enter = async (who: TestIdentity) => {
    const { carrier } = await joinChannel(url, secret, { auth: tokenOf(who, url) });
    const got: string[] = [];
    const session = new LiveSession({
      secret,
      carrier,
      sign: (o) => createRecord({ author: who.identity, signer: who.signing(0), kind: o.kind, published: new Date(NOW).toISOString(), body: o.body as Body }),
      keyRecords: (author, key) => client.query({ where: { author, slot: key, kind: SIGNING_KEY_KIND } }),
      ontracks: (p) => p.tracks.some((t) => t.track === 1) && session.want(p, 1),
      ondata: (_, t, a) => got.push(`${t.track}: ${new TextDecoder().decode(a.payload)}`),
    });
    session.publish([1, 2].map((track) => ({ track, kind: FORMAT, delivery: 'reliable' })));
    await session.start();
    return { session, got };
  };
  const i = await enter(ivy);
  const s = await enter(sam);
  await until(() => [i, s].every(({ session }) => session.peers[0]?.tracks.length === 2));
  // What they asked for has to get to the relay.
  await settle();
  assert.deepEqual(i.session.peers.map((p: Peer) => p.identity), [sam.identity]);
  i.session.send(1, utf8('asked for'));
  i.session.send(2, utf8('not'));
  await until(() => s.got.length > 0);
  await settle();
  assert.deepEqual(s.got, ['1: asked for']);
  s.session.want(s.session.peers[0]!, 2);
  await settle();
  i.session.send(2, utf8('now it is'));
  await until(() => s.got.length > 1);
  assert.deepEqual(s.got, ['1: asked for', '2: now it is']);
  // Everyone goes, and so does the channel.
  i.session.close();
  await until(() => s.session.peers.length === 0);
  assert.deepEqual(s.session.peers, []);
  s.session.close();
  await until(() => relay.live!.stats.channels === 0);
  assert.deepEqual([relay.live!.stats.channels, relay.live!.stats.people], [0, 0]);
});

test('whoever joins gets the hellos of those who are there, and hears who goes', async () => {
  const { url } = await start();
  const secret = createChannelSecret();
  const a = await raw(url, secret, tokenOf(ivy, url));
  a.carrier.send(encodeHello(utf8('a')));
  const b = await raw(url, secret);
  b.carrier.send(encodeDirect(a.number, utf8('psst')));
  await until(() => a.got.length > 0 && b.got.length > 0);
  assert.deepEqual(b.got.map((m) => readFrom(m)), [{ sender: a.number, message: encodeHello(utf8('a')) }]);
  assert.deepEqual(readFrom(a.got[0]!), { sender: b.number, message: concat(Uint8Array.of(TYPE.direct), utf8('psst')) });
  a.carrier.close();
  await until(() => b.got.length > 1);
  assert.deepEqual([...b.got.at(-1)!], [TYPE.left, 0, a.number]);
  b.carrier.close();
});

test('nobody sends more than they may, nor anything else', async () => {
  let clock = NOW;
  const { url, relay } = await start({ maxBitsPerSecond: 80_000 }, '', () => clock);
  const secret = createChannelSecret();
  const [a, b] = [await raw(url, secret, tokenOf(ivy, url)), await raw(url, secret)];
  b.carrier.send(encodeWant(a.number, 1, true));
  await settle();
  // 20,000 bytes at once are allowed.
  for (let i = 0; i < 10; i++) a.carrier.send(packet({ sequence: i }, 4_000));
  await until(() => relay.live!.stats.dropped === 6 && b.got.length === 4);
  assert.equal(b.got.length, 4);
  assert.equal(relay.live!.stats.dropped, 6);
  // As much again a second later, but not at once.
  clock += 1_000;
  for (let i = 10; i < 14; i++) a.carrier.send(packet({ sequence: i }, 4_000));
  await until(() => relay.live!.stats.dropped === 7 && b.got.length === 7);
  assert.deepEqual([b.got.length, relay.live!.stats.dropped], [7, 7]);
  a.carrier.send(packet({ delivery: 'reliable' }, 10_000));
  await until(() => a.closed() !== undefined);
  assert.equal(a.closed(), 'too much at once');
  for (const wrong of [new Uint8Array(), Uint8Array.of(99), Uint8Array.of(TYPE.want), Uint8Array.of(TYPE.datagram, 1), concat(Uint8Array.of(TYPE.direct), new Uint8Array(5_000))]) {
    const c = await raw(url, secret);
    c.carrier.send(wrong);
    await until(() => c.closed() !== undefined);
    assert.equal(c.closed(), 'not a message of a live channel');
  }
  b.carrier.close();
});

test('who falls behind misses whole groups, and nothing reliable', async () => {
  const { url, relay } = await start({ maxBitsPerSecond: 8_000_000_000, dropGroups: 200_000, dropDatagrams: 400_000, maxWaiting: 500_000_000 });
  const secret = createChannelSecret();
  const a = await raw(url, secret, tokenOf(ivy, url));
  // One who reads nothing for a while: a plain socket that is paused.
  const { websocket } = (await (await post(url, { locator: channelOf(secret).locator })).json()) as LiveTicket;
  const u = new URL(websocket);
  const slow = dial(Number(u.port), u.hostname);
  slow.write(`GET ${u.pathname}${u.search} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${Buffer.alloc(16).toString('base64')}\r\n\r\n`);
  const chunks: Buffer[] = [];
  slow.on('data', (c: Buffer) => chunks.push(c));
  await settle();
  const masked = (m: Uint8Array) => Buffer.concat([Buffer.of(0x82, 0x80 | m.length, 0, 0, 0, 0), m]);
  for (const t of [1, 2]) slow.write(masked(encodeWant(a.number, t, true)));
  await settle();
  chunks.length = 0;
  slow.pause();
  let more = 0;
  slow.on('data', () => more++);
  for (let group = 0; group < 60; group++) {
    for (let sequence = 0; sequence < 4; sequence++) a.carrier.send(packet({ delivery: 'group', group, sequence }, 60_000));
    a.carrier.send(packet({ delivery: 'reliable', track: 2, sequence: group }));
    await settle(2);
  }
  await settle();
  slow.resume();
  for (let was = -1; was !== more; ) {
    was = more;
    await settle(300);
  }
  // One more, now that they keep up.
  a.carrier.send(packet({ delivery: 'group', group: 60 }));
  await settle();
  let bytes = Buffer.concat(chunks);
  const groups = new Map<number, number[]>();
  let reliable = 0;
  while (bytes.length > 2) {
    const short = bytes[1]!;
    const [at, n] = short < 126 ? [2, short] : short === 126 ? [4, bytes.readUInt16BE(2)] : [10, Number(bytes.readBigUInt64BE(2))];
    if ((bytes[0]! & 15) === 2) {
      const { header } = readHeader(readFrom(bytes.subarray(at, at + n))!.message)!;
      if (header.delivery === 'reliable') assert.equal(header.sequence, reliable++);
      else groups.set(header.group, [...(groups.get(header.group) ?? []), header.sequence]);
    }
    bytes = bytes.subarray(at + n);
  }
  assert.equal(reliable, 60);
  assert.ok(relay.live!.stats.dropped > 0 && groups.size < 61, 'some were left out');
  assert.ok(groups.has(60), 'and then it goes on');
  for (const [g, s] of groups) assert.deepEqual(s, s.map((_, i) => i), `group ${g} has its start, and no gap`);
  slow.destroy();
  a.carrier.close();
});

test('messages in pieces are put together, and frames that break the rules end it', async () => {
  const { url, port } = await start();
  const secret = createChannelSecret();
  const a = await raw(url, secret, tokenOf(ivy, url));
  const open = async () => {
    const { websocket } = (await (await post(url, { locator: channelOf(secret).locator })).json()) as LiveTicket;
    const u = new URL(websocket);
    const s = dial(port, '127.0.0.1');
    let text = '';
    let ended = false;
    s.on('data', (c: Buffer) => (text += c.toString('latin1'))).on('close', () => (ended = true));
    s.write(`GET ${u.pathname}${u.search} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`);
    await until(() => text.includes('\r\n\r\n'));
    // The example of RFC 6455 §1.3.
    assert.match(text, /^HTTP\/1\.1 101 [\s\S]*Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=/);
    return { s, ended: () => ended, text: () => text };
  };
  const mask = [1, 2, 3, 4];
  const frame = (first: number, payload: Uint8Array) => Buffer.from([first, 0x80 | payload.length, ...mask, ...payload.map((b, i) => b ^ mask[i & 3]!)]);
  const x = await open();
  const hello = encodeHello(utf8('in pieces'));
  const whole = Buffer.concat([frame(0x02, hello.subarray(0, 4)), frame(0x89, utf8('ping')), frame(0x80, hello.subarray(4))]);
  for (const byte of whole) x.s.write(Buffer.of(byte));
  await until(() => a.got.length > 0 && x.text().includes('ping'));
  assert.deepEqual(readFrom(a.got[0]!)!.message, hello);
  assert.match(x.text(), /\x8a\x04ping/);
  x.s.destroy();
  for (const bad of [Buffer.of(0x82, 1, 0), frame(0x81, utf8('text')), frame(0xc2, hello), frame(0x80, hello), frame(0x09, hello)]) {
    const y = await open();
    y.s.write(bad);
    await until(y.ended);
    assert.equal(y.ended(), true);
  }
  // What isn't for a channel isn't a WebSocket.
  const res = dial(port, '127.0.0.1');
  let answer = '';
  res.on('data', (c: Buffer) => (answer += c));
  res.write('GET /elsewhere HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
  await until(() => answer !== '');
  assert.match(answer, /^HTTP\/1\.1 404/);
  a.carrier.close();
});

// Live channels (15) at a relay: over HTTP and WebSockets.

import assert from 'node:assert/strict';
import { createServer, connect as dial } from 'node:net';
import { after, test } from 'node:test';
import { atRelay, authHeader, bindRequest, createAuth, createRecord, DEFAULT_RULES, publishRequest, RelayClient, RELAY_OPERATIONS, SIGNING_KEY_DEFINITION, SIGNING_KEY_KIND, utf8, type Body } from '../../ref/src/index.ts';
import { LiveChannel, type Carrier } from '../../ref/src/live/channel.ts';
import { channelOf, createChannelSecret } from '../../ref/src/live/keys.ts';
import { encodeJoin, encodeSend, readFromRelay, TYPE, type FromRelay, type Sent } from '../../ref/src/live/messages.ts';
import { connect } from '../../ref/src/live/socket.ts';
import { makeIdentity, T0, type TestIdentity } from '../../ref/test/helpers.ts';
import type { LiveConfig } from '../src/live.ts';
import { createRelay, type Relay } from '../src/server.ts';

const ivy = makeIdentity('live/ivy');
const sam = makeIdentity('live/sam');
const NOW = T0 + 1_000;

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
  const url = `http://127.0.0.1:${port}/`;
  const relay = createRelay({ port, url, path, database: ':memory:', publish: DEFAULT_RULES, auth: { work: { hashwx: 0 } }, live }, clock);
  relays.push(relay);
  await relay.listen();
  for (const p of [ivy, sam]) assert.equal(relay.store.receive(publishRequest(p.issue(0), () => SIGNING_KEY_DEFINITION)).ok, true);
  return { relay, url, base: atRelay(url, path), port };
}

const tokenOf = (who: TestIdentity, url: string, more = {}) => authHeader(createAuth({ author: who.identity, signer: who.signing(0), url, now: NOW, ...more }));
const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
/** Waits for something to be so. If it never is, the assertion after says what's wrong. */
async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 2_000 && !ok(); i++) await settle(5);
}

/** A connection that only passes bytes, and what it got. */
async function raw(url: string) {
  const carrier: Carrier = await connect(url);
  const got: FromRelay[] = [];
  let closed: string | undefined;
  carrier.onmessage = (m) => got.push(readFromRelay(m)!);
  carrier.onclose = (r) => (closed = r);
  /** Tries to join, and gives the number it got or the code of the refusal. */
  const join = async (secret: string, token?: string) => {
    const n = got.length;
    carrier.send(encodeJoin(channelOf(secret).locator, token));
    await until(() => got.length > n);
    const said = got.splice(n, 1)[0]!;
    return said.type === 'welcome' ? said.you : (said as { body: { error: { code: string } } }).body.error.code;
  };
  return { carrier, got, join, closed: () => closed, send: (s: Sent) => carrier.send(encodeSend(s)) };
}
const lossy = (size: number, priority = 0, to: number[] = []): Sent => ({ reliable: false, priority, to, sealed: new Uint8Array(size) });
const reliable = (sealed: Uint8Array, lane = 1, to: number[] = []): Sent => ({ reliable: true, lane, to, sealed });

test('a relay has live channels only if it\'s told to, and says so', async () => {
  const [off, on] = [await start(false), await start({ maxPeople: 5 })];
  assert.equal('live' in (await new RelayClient(off.url).info()), false);
  assert.equal((await fetch(`${off.base}/live`)).status, 422);
  await assert.rejects(connect(off.base));
  const plain = await fetch(`${on.base}/live`);
  assert.deepEqual([plain.status, plain.headers.get('upgrade')], [426, 'websocket']);
  assert.equal((await fetch(`${on.base}/live`, { method: 'POST' })).status, 405);
  assert.deepEqual((await new RelayClient(on.url).info()).live, { maxPeople: 5, maxBitsPerSecond: 4_000_000, maxMinutes: 240 });
});

test('opening takes a token, and joining only knowing where it is', async () => {
  const { url, base, relay } = await start({ maxPeople: 2, maxChannels: 1 }, '/ankh');
  const secret = createChannelSecret();
  const a = await raw(base);
  assert.equal(await a.join(secret), 'auth-required');
  assert.equal(await a.join(secret, tokenOf(ivy, url, { kinds: [RELAY_OPERATIONS.query] })), 'restricted');
  assert.equal(await a.join(secret, tokenOf(ivy, url, { kinds: [RELAY_OPERATIONS.live], request: bindRequest('GET', '/ankh/live') })), 1);
  const [b, c] = [await raw(base), await raw(base)];
  assert.equal(await b.join(secret), 2);
  assert.deepEqual(a.got, [{ type: 'joined', who: 2 }]);
  assert.equal(await c.join(secret), 'rate-limited', 'it\'s full');
  assert.equal(await c.join(createChannelSecret(), tokenOf(sam, url)), 'rate-limited', 'there are as many channels as it takes');
  assert.equal(await c.join(createChannelSecret(), tokenOf(sam, url, { request: bindRequest('GET', '/ankh/query') })), 'auth-required');
  // It takes no more tries than that.
  await c.join(createChannelSecret());
  await until(() => c.closed() !== undefined);
  assert.equal(c.closed(), 'it can\'t join');
  assert.deepEqual([relay.live!.stats.people, relay.live!.stats.channels], [2, 1]);
  a.carrier.close();
  await until(() => b.got.length > 0);
  assert.deepEqual(b.got, [{ type: 'left', who: 1 }]);
  const d = await raw(base);
  assert.equal(await d.join(secret), 3, 'no number is given twice');
  b.carrier.close();
  d.carrier.close();
  await until(() => relay.live!.stats.channels === 0);
  assert.equal(relay.live!.stats.channels, 0);
});

test('people meet at a relay, and what they say goes only to those it\'s for', async () => {
  const { url, base, relay } = await start();
  const client = new RelayClient(url);
  const secret = createChannelSecret();
  const enter = async (who: TestIdentity) => {
    const got: string[] = [];
    const channel = new LiveChannel({
      secret,
      connect: () => connect(base),
      token: () => tokenOf(who, url),
      sign: (o) => createRecord({ author: who.identity, signer: who.signing(0), kind: o.kind, published: new Date(NOW).toISOString(), body: o.body as Body }),
      keyRecords: (author, key) => client.query({ where: { author, slot: key, kind: SIGNING_KEY_KIND } }),
      ondata: (_, data, how) => got.push(`${how.alone ? 'alone' : 'all'}: ${new TextDecoder().decode(data)}`),
    });
    await channel.join();
    return { channel, got };
  };
  const [i, s, other] = [await enter(ivy), await enter(sam), await enter(sam)];
  await until(() => [i, s, other].every((x) => x.channel.people.length === 2));
  assert.deepEqual(i.channel.people.map((p) => p.identity), [sam.identity, sam.identity]);
  const to = i.channel.people.filter((p) => p.number === s.channel.number);
  i.channel.send(utf8('hers'), { to, reliable: true });
  i.channel.send(utf8('theirs'), { reliable: true });
  await until(() => s.got.length === 2 && other.got.length === 1);
  assert.deepEqual([s.got, other.got], [['alone: hers', 'all: theirs'], ['all: theirs']]);
  for (const x of [i, s, other]) x.channel.leave();
  await until(() => relay.live!.stats.channels === 0);
  assert.deepEqual([relay.live!.stats.channels, relay.live!.stats.people], [0, 0]);
});

test('nobody sends more than they may, nor anything else', async () => {
  let clock = NOW;
  const { url, base, relay } = await start({ maxBitsPerSecond: 800_000 }, '', () => clock);
  const secret = createChannelSecret();
  const [a, b] = [await raw(base), await raw(base)];
  await a.join(secret, tokenOf(ivy, url));
  await b.join(secret);
  // One of the largest at once is allowed, whatever the rate.
  a.send(reliable(new Uint8Array(1_048_576 - 3)));
  await until(() => b.got.length === 1);
  assert.equal(b.got.length, 1);
  // 100,000 bytes more, a second later.
  clock += 1_000;
  for (let i = 0; i < 4; i++) a.send(lossy(30_000));
  await until(() => b.got.length === 4 && relay.live!.stats.dropped === 1);
  assert.deepEqual([b.got.length, relay.live!.stats.dropped], [4, 1]);
  a.send(reliable(new Uint8Array(20_000)));
  await until(() => a.closed() !== undefined);
  assert.equal(a.closed(), 'too much at once');
  for (const wrong of [new Uint8Array(), Uint8Array.of(99), Uint8Array.of(TYPE.reliable, 65, 0), Uint8Array.of(TYPE.lossy, 1), encodeSend(reliable(new Uint8Array(20_000), 0)), encodeJoin(channelOf(secret).locator)]) {
    const c = await raw(base);
    await c.join(secret);
    c.carrier.send(wrong);
    await until(() => c.closed() !== undefined);
    assert.equal(c.closed(), 'not a message of a live channel');
  }
  const early = await raw(base);
  early.send(lossy(1));
  await until(() => early.closed() !== undefined);
  assert.equal(early.closed(), 'not a message of a live channel', 'it hasn\'t joined');
  b.carrier.close();
});

test('who falls behind misses what may be lost, the least important first, and nothing reliable', async () => {
  const { url, base, port, relay } = await start({ maxBitsPerSecond: 8_000_000_000, dropAt: 400_000, maxWaiting: 500_000_000 });
  const secret = createChannelSecret();
  const a = await raw(base);
  await a.join(secret, tokenOf(ivy, url));
  // One who reads nothing for a while: a plain socket that is paused.
  const slow = dial(port, '127.0.0.1');
  slow.write(`GET /live HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${Buffer.alloc(16).toString('base64')}\r\n\r\n`);
  const chunks: Buffer[] = [];
  let more = 0;
  slow.on('data', (c: Buffer) => (chunks.push(c), more++));
  await until(() => more > 0);
  const join = encodeJoin(channelOf(secret).locator);
  slow.write(Buffer.concat([Buffer.of(0x82, 0x80 | join.length, 0, 0, 0, 0), join]));
  await until(() => a.got.length > 0);
  await settle();
  chunks.length = 0;
  slow.pause();
  for (let i = 0; i < 200; i++) {
    a.send(lossy(60_000, 0));
    a.send(lossy(100, 7));
    a.send(reliable(Uint8Array.of(i)));
    if (i % 10 === 0) await settle(2);
  }
  await settle();
  slow.resume();
  for (let was = -1; was !== more; ) {
    was = more;
    await settle(300);
  }
  // One more, now that they keep up.
  a.send(lossy(60_001, 0));
  await settle();
  let bytes = Buffer.concat(chunks);
  const sizes: number[] = [];
  const all: number[] = [];
  while (bytes.length > 2) {
    const short = bytes[1]!;
    const [at, n] = short < 126 ? [2, short] : short === 126 ? [4, bytes.readUInt16BE(2)] : [10, Number(bytes.readBigUInt64BE(2))];
    if ((bytes[0]! & 15) === 2) {
      const m = readFromRelay(bytes.subarray(at, at + n)) as Extract<FromRelay, { type: 'passed' }>;
      if (m.lane === undefined) sizes.push(m.sealed.length);
      else all.push(m.sealed[0]!);
    }
    bytes = bytes.subarray(at + n);
  }
  assert.deepEqual(all, Array.from({ length: 200 }, (_, i) => i));
  const count = (size: number) => sizes.filter((s) => s === size).length;
  assert.ok(relay.live!.stats.dropped > 0 && count(60_000) < 200, 'some were left out');
  assert.equal(count(100), 200, 'but not those that matter more');
  assert.equal(count(60_001), 1, 'and then it goes on');
  slow.destroy();
  a.carrier.close();
});

test('messages in pieces are put together, and frames that break the rules end it', async () => {
  const { url, base, port } = await start();
  const secret = createChannelSecret();
  const a = await raw(base);
  await a.join(secret, tokenOf(ivy, url));
  const open = async () => {
    const s = dial(port, '127.0.0.1');
    let text = '';
    let ended = false;
    s.on('data', (c: Buffer) => (text += c.toString('latin1'))).on('close', () => (ended = true));
    s.write('GET /live HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n');
    await until(() => text.includes('\r\n\r\n'));
    // The example of RFC 6455 §1.3.
    assert.match(text, /^HTTP\/1\.1 101 [\s\S]*Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=/);
    return { s, ended: () => ended, text: () => text };
  };
  const mask = [1, 2, 3, 4];
  const frame = (first: number, payload: Uint8Array) => Buffer.from([first, 0x80 | payload.length, ...mask, ...payload.map((b, i) => b ^ mask[i & 3]!)]);
  const x = await open();
  const join = encodeJoin(channelOf(secret).locator);
  const whole = Buffer.concat([frame(0x02, join.subarray(0, 4)), frame(0x89, utf8('ping')), frame(0x80, join.subarray(4))]);
  for (const byte of whole) x.s.write(Buffer.of(byte));
  await until(() => a.got.length > 0 && x.text().includes('ping'));
  assert.deepEqual(a.got[0], { type: 'joined', who: 2 });
  assert.match(x.text(), /\x8a\x04ping/);
  x.s.destroy();
  for (const bad of [Buffer.of(0x82, 1, 0), frame(0x81, utf8('text')), frame(0xc2, join), frame(0x80, join), frame(0x09, join)]) {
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

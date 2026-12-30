// Live channels, a prototype (live/README.md): packets, keys and sessions, with
// a relay that passes messages on in memory, and may be dishonest.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from '@noble/hashes/utils.js';
import { kemKeyPair, mlkem768 } from '../src/algs.ts';
import { concat, utf8 } from '../src/codec.ts';
import { createRecord, type AnkhRecord, type Body } from '../src/record.ts';
import { checkDefinition } from '../src/kinds.ts';
import { channelOf, createChannelSecret, encapsulate, LIVE_HELLO_DEFINITION, NO_TAG, openPacket, pairKeys, sealPacket, trackKey } from '../src/live/keys.ts';
import { encodeHeader, encodeLeft, encodeWant, from, PERSON_TAG, readDirect, readHeader, readWant, TYPE } from '../src/live/packet.ts';
import { LiveSession, type Arrived, type Carrier, type Peer, type SessionOptions } from '../src/live/session.ts';
import { at, makeIdentity, type TestIdentity } from './helpers.ts';

const ivy = makeIdentity('live/ivy');
const sam = makeIdentity('live/sam');
const heidi = makeIdentity('live/heidi');
const FORMAT = 'bafkreie6kau56jhuwamv4yj3byppmby4pfhrprojacpwvlhnffvaaawhwy';

const text = (b: Uint8Array) => new TextDecoder().decode(b);
const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));

/** A relay in memory. `meddle` sees each message as it's passed on, and gives what is instead. */
class Hub {
  readonly links = new Map<number, Carrier>();
  readonly hellos = new Map<number, Uint8Array>();
  readonly seen: Uint8Array[] = [];
  meddle: (from: number, to: number, message: Uint8Array) => Uint8Array[] = (_, __, m) => [m];
  private count = 0;

  carrier(): Carrier & { number: number } {
    const number = ++this.count;
    const carrier = {
      number,
      waiting: 0,
      send: (m: Uint8Array) => this.take(number, m),
      onmessage: () => {},
      onclose: () => {},
      close: () => {
        this.links.delete(number);
        this.hellos.delete(number);
        for (const to of this.links.keys()) this.deliver(to, encodeLeft(number));
      },
    };
    this.links.set(number, carrier);
    queueMicrotask(() => {
      for (const [n, hello] of this.hellos) if (n !== number) this.pass(n, number, hello);
    });
    return carrier;
  }

  deliver(to: number, bytes: Uint8Array): void {
    queueMicrotask(() => this.links.get(to)?.onmessage(bytes));
  }

  pass(sender: number, to: number, message: Uint8Array): void {
    for (const m of this.meddle(sender, to, message)) this.deliver(to, from(sender, m));
  }

  private take(number: number, message: Uint8Array): void {
    this.seen.push(message);
    if (message[0] === TYPE.want) return;
    if (message[0] === TYPE.direct) return this.pass(number, readDirect(message)!.to, concat(message.subarray(0, 1), readDirect(message)!.bytes));
    if (message[0] === TYPE.hello) this.hellos.set(number, message);
    for (const to of this.links.keys()) if (to !== number) this.pass(number, to, message);
  }
}

const people = [ivy, sam, heidi];
const keyRecords = async (author: string) => people.filter((p) => p.identity === author).map((p) => p.issue(0));
const signAs = (who: TestIdentity) => (o: { kind: string; body: Record<string, unknown> }) => createRecord({ author: who.identity, signer: who.signing(0), kind: o.kind, published: at(), body: o.body as Body });

/** Someone in a channel, who sends text on track 1, and what they got. */
async function join(hub: Hub, secret: string, who: TestIdentity, o: Partial<SessionOptions> = {}) {
  const got: string[] = [];
  const arrived: Arrived[] = [];
  const left: string[] = [];
  const carrier = hub.carrier();
  const session = new LiveSession({ secret, carrier, sign: signAs(who), keyRecords, ondata: (p, _, a) => void (got.push(`${name(p)}: ${text(a.payload)}`), arrived.push(a)), onleft: (p) => left.push(name(p)), ...o });
  session.publish([{ track: 1, kind: FORMAT, delivery: 'datagram' }, { track: 2, kind: FORMAT, delivery: 'group' }]);
  await session.start();
  return { session, got, arrived, left, number: carrier.number, say: (s: string) => session.send(1, utf8(s)) };
}
const name = (p: Peer) => people.find((x) => x.identity === p.identity)!.name.slice(5);
const names = (s: LiveSession) => s.peers.map(name).sort();

test('the kind of hello is a valid definition', () => {
  checkDefinition(LIVE_HELLO_DEFINITION);
});

test('a header is as short as its numbers, and read back', () => {
  const h = { delivery: 'group', track: 2, key: 300, group: 70_000, sequence: 5, tags: 0 } as const;
  const bytes = encodeHeader(h);
  assert.equal(bytes.length, 1 + 1 + 2 + 3 + 1 + 1);
  assert.deepEqual(readHeader(concat(bytes, new Uint8Array(16)))!.header, h);
  assert.equal(readHeader(bytes), undefined, 'without its tag');
  assert.equal(readHeader(new Uint8Array()), undefined);
  assert.equal(readHeader(Uint8Array.of(TYPE.datagram, 1, 1, 1, 0, 0, ...new Uint8Array(16))), undefined, 'only groups have a group');
  assert.deepEqual(readWant(encodeWant(513, 300, true)), { sender: 513, track: 300, on: true });
  assert.equal(readWant(encodeWant(513, 300, true).subarray(0, 4)), undefined);
});

test('a packet opens as it was made, and with nothing changed', () => {
  const [key, mine, other] = [randomBytes(32), randomBytes(32), randomBytes(32)];
  const packet = sealPacket(key, { delivery: 'datagram', track: 1, key: 1, group: 0, sequence: 9 }, utf8('hello'), [other, mine]);
  assert.equal(text(openPacket(key, packet, { key: mine, position: 1 })!), 'hello');
  assert.equal(openPacket(key, packet, { key: mine, position: 0 }), undefined);
  assert.equal(openPacket(key, packet, { key: mine, position: 2 }), undefined);
  for (let i = 0; i < packet.length - 2 * PERSON_TAG; i++) {
    const changed = packet.slice();
    changed[i]! ^= 1;
    assert.equal(openPacket(key, changed, { key: mine, position: 1 }), undefined, `byte ${i}`);
    assert.equal(openPacket(key, changed), undefined, `byte ${i}, without a tag`);
  }
});

test('a pair has the same keys on both sides, and takes both of their private keys', () => {
  const [a, b] = [kemKeyPair(), kemKeyPair()];
  const [idA, idB] = ['bafkreie6kau56jhuwamv4yj3byppmby4pfhrprojacpwvlhnffvaaawhwy', 'bafkreiamd4ndlah753jr4vlfh3yxmk6uk4auyd2x32vkwaizywn7wjqpd4'];
  const [toB, toA] = [encapsulate(b.key), encapsulate(a.key)];
  const ofA = pairKeys({ hello: idA, ...toB }, { hello: idB, ciphertext: toA.ciphertext, secret: mlkem768.decapsulate(toA.ciphertext, a.secretKey) });
  const ofB = pairKeys({ hello: idB, ...toA }, { hello: idA, ciphertext: toB.ciphertext, secret: mlkem768.decapsulate(toB.ciphertext, b.secretKey) });
  assert.deepEqual(ofA.send, ofB.receive);
  assert.deepEqual(ofA.receive, ofB.send);
  assert.notDeepEqual(ofA.send, ofA.receive);
  // Whoever shows A's hello as their own can make a secret for B, but not read B's for A.
  const impostor = pairKeys({ hello: idA, ...toB }, { hello: idB, ciphertext: toA.ciphertext, secret: randomBytes(32) });
  assert.notDeepEqual(impostor.send, ofA.send);
});

test('three people talk, each known by who they are', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const [i, s] = [await join(hub, secret, ivy), await join(hub, secret, sam)];
  await settle();
  assert.deepEqual([names(i.session), names(s.session)], [['sam'], ['ivy']]);
  assert.equal(i.session.tagged, false, 'with one other, there is nobody else to fake a packet');
  i.say('one');
  await settle(5);
  assert.deepEqual(s.got, ['ivy: one']);

  const h = await join(hub, secret, heidi);
  await settle();
  assert.deepEqual([names(i.session), names(s.session), names(h.session)], [['heidi', 'sam'], ['heidi', 'ivy'], ['ivy', 'sam']]);
  assert.equal(i.session.tagged, true);
  i.say('two');
  h.say('three');
  await settle(5);
  assert.deepEqual(s.got.sort(), ['heidi: three', 'ivy: one', 'ivy: two']);
  assert.deepEqual(h.got, ['ivy: two']);

  // The relay sees none of it, nor who they are.
  const all = text(concat(...hub.seen));
  for (const secretly of ['one', 'two', 'three', ivy.identity.slice(8), 'encryptionKey', FORMAT]) assert.equal(all.includes(secretly), false, secretly);
  for (const x of [i, s, h]) x.session.close();
});

test('who comes can\'t read what was before, and who goes can\'t read what follows', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const [i, s] = [await join(hub, secret, ivy), await join(hub, secret, sam)];
  await settle();
  const before = s.session.peers[0] as unknown as { keys: Map<number, unknown> };
  const first = [...before.keys.keys()];
  const h = await join(hub, secret, heidi);
  await settle();
  const later = h.session.peers.find((p) => name(p) === 'ivy') as unknown as { keys: Map<number, unknown> };
  assert.equal([...later.keys.keys()].some((k) => first.includes(k)), false);
  const had = Math.max(...later.keys.keys());
  h.session.close();
  await settle();
  assert.deepEqual([i.left, s.left], [['heidi'], ['heidi']]);
  assert.ok(Math.max(...before.keys.keys()) > had);
  i.say('without heidi');
  await settle(5);
  assert.deepEqual(s.got, ['ivy: without heidi']);
  for (const x of [i, s]) x.session.close();
});

test('a relay that changes, repeats or moves packets gets nothing taken', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const [i, s, h] = [await join(hub, secret, ivy), await join(hub, secret, sam), await join(hub, secret, heidi)];
  await settle();
  hub.meddle = (_, __, m) => {
    const flipped = m.slice();
    flipped[8]! ^= 1;
    return [flipped, m, m];
  };
  i.say('once');
  await settle(5);
  assert.deepEqual(s.got, ['ivy: once']);
  assert.equal(s.session.peers.find((p) => name(p) === 'ivy')!.stats.refused, 2);
  // Ivy's packet, as if it were Heidi's.
  hub.meddle = (_, __, m) => [m];
  hub.deliver(s.number, from(h.number, i.session.sent.last!));
  await settle(5);
  assert.deepEqual(s.got, ['ivy: once']);
  for (const x of [i, s, h]) x.session.close();
});

test('datagrams come in any order, each once, and what\'s missing is counted', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const [i, s] = [await join(hub, secret, ivy), await join(hub, secret, sam)];
  await settle();
  const kept: Uint8Array[] = [];
  hub.meddle = (from, _, m) => (from === i.number && readHeader(m)?.header.track === 1 ? (kept.push(m), []) : [m]);
  for (const w of ['a', 'b', 'c', 'd']) i.say(w);
  for (const n of [0, 3, 1, 1]) hub.deliver(s.number, from(i.number, kept[n]!));
  await settle(5);
  assert.deepEqual(s.got, ['ivy: a', 'ivy: d', 'ivy: b']);
  assert.equal(s.session.peers[0]!.stats.missed, 1);
  for (const x of [i, s]) x.session.close();
});

test('someone in the channel can\'t speak as another, though the relay helps them', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const [i, s, h] = [await join(hub, secret, ivy), await join(hub, secret, sam), await join(hub, secret, heidi)];
  await settle();
  // Heidi has Ivy's key, as all here do, and the relay sends what she makes as Ivy's.
  const known = h.session.peers.find((p) => name(p) === 'ivy') as unknown as { hello: AnkhRecord; keys: Map<number, { key: Uint8Array; number: number; position: number }> };
  const key = [...known.keys.values()].at(-1)!;
  assert.notEqual(key.position, NO_TAG);
  const fake = (tags: Uint8Array[]) => sealPacket(trackKey(key.key, known.hello.id, 1), { delivery: 'datagram', track: 1, key: key.number, group: 0, sequence: 50 }, utf8('I owe Heidi money'), tags);
  for (const tags of [[], [randomBytes(32), randomBytes(32)]]) hub.deliver(s.number, from(i.number, fake(tags)));
  await settle(5);
  assert.deepEqual(s.got, []);
  assert.equal(s.session.peers.find((p) => name(p) === 'ivy')!.stats.refused, 2);
  for (const x of [i, s, h]) x.session.close();
});

test('showing someone\'s hello doesn\'t make one them', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const s = await join(hub, secret, sam);
  const i = await join(hub, secret, ivy);
  await settle();
  const copied = hub.hellos.get(i.number)!;
  const thief = hub.carrier();
  thief.send(copied);
  await settle(20);
  thief.send(concat(Uint8Array.of(TYPE.direct, 0, s.number, 1), randomBytes(1088)));
  thief.send(concat(Uint8Array.of(TYPE.direct, 0, s.number, 2), randomBytes(80)));
  await settle();
  assert.deepEqual(names(s.session), ['ivy']);
  assert.equal(s.session.peers[0]!.number, i.number);
  for (const x of [i, s]) x.session.close();
});

test('only whom the app admits is let in, and nobody with a hello for another channel or a revoked key', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const s = await join(hub, secret, sam, { admit: (h) => h.author !== heidi.identity });
  const h = await join(hub, secret, heidi);
  await settle();
  assert.deepEqual([names(s.session), names(h.session)], [[], []]);

  const other = channelOf(createChannelSecret()).locator;
  const moved = await join(hub, secret, ivy, { sign: (o) => signAs(ivy)({ ...o, body: { ...o.body, channel: other } }) });
  await settle();
  assert.deepEqual(names(s.session), []);
  moved.session.close();

  const wary = await join(hub, secret, sam, { keyRecords: async (a) => (a === ivy.identity ? [ivy.issue(0, { at: 1, revoked: 'compromised', edits: ivy.issue(0) })] : keyRecords(a)) });
  const i = await join(hub, secret, ivy);
  await settle();
  assert.deepEqual([names(s.session), names(wary.session)], [['ivy', 'sam'], ['heidi', 'sam']]);
  for (const x of [s, h, wary, i]) x.session.close();
});

test('with many people there are no tags', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const all = await Promise.all(Array.from({ length: 9 }, (_, n) => join(hub, secret, people[n % 3]!)));
  await settle(300);
  assert.deepEqual(all.map((x) => x.session.peers.length), Array(9).fill(8));
  assert.equal(all[0]!.session.tagged, false);
  all[0]!.say('to all');
  await settle(20);
  assert.deepEqual(all.slice(1).map((x) => x.got), Array(8).fill(['ivy: to all']));
  // One goes, and there are.
  all[8]!.session.close();
  await settle(200);
  assert.equal(all[0]!.session.tagged, true);
  all[0]!.say('to fewer');
  await settle(20);
  assert.deepEqual(all[3]!.got, ['ivy: to all', 'ivy: to fewer']);
  for (const x of all) x.session.close();
});

test('packets of a group come in order, and a group starts anew', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const [i, s] = [await join(hub, secret, ivy), await join(hub, secret, sam)];
  await settle();
  i.session.send(2, utf8('key'), { start: true });
  i.session.send(2, utf8('delta'));
  i.session.send(2, utf8('key'), { start: true });
  await settle(5);
  assert.deepEqual(s.arrived.map(({ header: { group, sequence } }) => [group, sequence]), [[0, 0], [0, 1], [1, 0]]);
  for (const x of [i, s]) x.session.close();
});

// Live channels (15): messages, keys and those in a channel, with a relay that
// passes messages on in memory, and may be dishonest.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from '@noble/hashes/utils.js';
import { kemKeyPair, mlkem1024 } from '../src/algs.ts';
import { concat, utf8 } from '../src/codec.ts';
import { createRecord, type AnkhRecord, type Body } from '../src/record.ts';
import { LiveChannel, type Carrier, type ChannelOptions, type How, type Person } from '../src/live/channel.ts';
import { channelOf, createChannelSecret, encapsulate, open, pairKeys, readSealed, seal, senderKeyOf } from '../src/live/keys.ts';
import { encodeJoin, encodeJoined, encodeLeft, encodePassed, encodeRefused, encodeSend, encodeWelcome, KEYS_LANE, readFromRelay, readJoin, readSend, TYPE, type Passed, type Sent } from '../src/live/messages.ts';
import { at, makeIdentity, type TestIdentity } from './helpers.ts';

const ivy = makeIdentity('live/ivy');
const sam = makeIdentity('live/sam');
const heidi = makeIdentity('live/heidi');

const text = (b: Uint8Array) => new TextDecoder().decode(b);
/** How many messages any relay here has delivered. */
let delivered = 0;
/** Waits until nothing more was delivered for a while, however long that takes on a busy machine. */
async function settle(ms = 80): Promise<void> {
  for (let before = -1; before !== delivered; ) {
    before = delivered;
    await new Promise((r) => setTimeout(r, ms));
  }
}

/** A relay in memory. `meddle` sees each message as it's passed on, and gives what is instead. */
class Hub {
  readonly links = new Map<number, Carrier>();
  readonly hellos = new Map<number, Uint8Array>();
  readonly seen: Uint8Array[] = [];
  meddle: (p: Passed, to: number) => Passed[] = (p) => [p];
  /** The token it wants, if it does. */
  wants?: string;
  private count = 0;

  /** The number is given once they've joined. */
  carrier(): Carrier & { number: number } {
    const carrier = {
      number: 0,
      waiting: 0,
      send: (m: Uint8Array) => this.take(carrier, m),
      onmessage: (_: Uint8Array) => {},
      onclose: () => {},
      close: () => {
        this.links.delete(carrier.number);
        for (const to of this.links.keys()) this.deliver(to, encodeLeft(carrier.number));
      },
    };
    return carrier;
  }

  deliver(to: number, bytes: Uint8Array): void {
    delivered++;
    queueMicrotask(() => this.links.get(to)?.onmessage(bytes));
  }

  pass(to: number, p: Passed): void {
    this.deliver(to, encodePassed(p));
  }

  private take(by: Carrier & { number: number }, message: Uint8Array): void {
    this.seen.push(message);
    if (message[0] === TYPE.join) {
      if (this.wants !== readJoin(message)!.token) return void queueMicrotask(() => by.onmessage(encodeRefused({ error: { code: 'auth-required', message: 'who are you?' } })));
      by.number = ++this.count;
      const others = [...this.links.keys()];
      this.links.set(by.number, by);
      this.deliver(by.number, encodeWelcome(by.number, others));
      for (const n of others) this.deliver(n, encodeJoined(by.number));
      return;
    }
    const s = readSend(message)!;
    const p: Passed = { from: by.number, sealed: s.sealed, ...(s.reliable ? { lane: s.lane } : {}) };
    if (p.lane === KEYS_LANE && p.sealed[0] === 1) this.hellos.set(by.number, p.sealed);
    for (const to of s.to.length > 0 ? s.to : this.links.keys()) if (to !== by.number) for (const m of this.meddle(p, to)) this.pass(to, m);
  }
}

const people = [ivy, sam, heidi];
const keyRecords = async (author: string) => people.filter((p) => p.identity === author).map((p) => p.issue(0));
const signAs = (who: TestIdentity) => (o: { kind: string; body: Record<string, unknown> }) => createRecord({ author: who.identity, signer: who.signing(0), kind: o.kind, published: at(), body: o.body as Body });
const nameOf = (p: Person) => people.find((x) => x.identity === p.identity)!.name.slice(5);
const names = (c: LiveChannel) => c.people.map(nameOf).sort();
const find = (c: LiveChannel, who: TestIdentity) => c.people.find((p) => p.identity === who.identity)!;

/** Someone in a channel, and what they got. */
async function join(hub: Hub, secret: string, who: TestIdentity, o: Partial<ChannelOptions> = {}) {
  const got: string[] = [];
  const hows: How[] = [];
  const left: string[] = [];
  const channel = new LiveChannel({ secret, connect: () => hub.carrier(), sign: signAs(who), keyRecords, ondata: (p, data, how) => void (got.push(`${nameOf(p)}: ${text(data)}`), hows.push(how)), onleave: (p) => left.push(nameOf(p)), ...o });
  await channel.join();
  return { channel, got, hows, left, number: channel.number!, say: (s: string, to?: Person[]) => channel.send(utf8(s), { to }) };
}
/** Several, once they've met. */
async function gather(hub: Hub, secret: string, ...who: TestIdentity[]) {
  const all = [];
  for (const w of who) all.push(await join(hub, secret, w));
  await settle();
  return all;
}
const over = (all: { channel: LiveChannel }[]) => all.forEach((x) => x.channel.leave());

test('messages are read back, and what isn\'t one is not', () => {
  const { locator } = channelOf(createChannelSecret());
  assert.deepEqual([readJoin(encodeJoin(locator)), readJoin(encodeJoin(locator, 'Ankh x'))], [{ locator }, { locator, token: 'Ankh x' }]);
  assert.equal(readJoin(encodeJoin(locator).subarray(1)), undefined);
  const sealed = utf8('sealed');
  const sent: Sent[] = [{ reliable: true, lane: 64, to: [], sealed }, { reliable: false, priority: 7, to: [1, 513], sealed }];
  for (const s of sent) assert.deepEqual(readSend(encodeSend(s)), s);
  for (const bad of [[], [TYPE.reliable], [TYPE.reliable, 65, 0], [TYPE.lossy, 8, 0], [TYPE.lossy, 0, 2, 0, 1, 0], [9, 0, 0]]) assert.equal(readSend(Uint8Array.from(bad)), undefined, String(bad));
  for (const bad of [{ lane: 65 }, { lane: -1 }, { lane: 1.5 }]) assert.throws(() => encodeSend({ reliable: true, to: [], sealed, ...bad }));
  assert.throws(() => encodeSend({ reliable: false, priority: 8, to: [], sealed }));
  for (const p of [{ from: 513, sealed }, { from: 2, lane: 0, sealed }]) assert.deepEqual(readFromRelay(encodePassed(p)), { type: 'passed', ...p });
  assert.deepEqual(readFromRelay(encodeWelcome(3, [1, 513])), { type: 'welcome', you: 3, others: [1, 513] });
  assert.deepEqual([readFromRelay(encodeJoined(4)), readFromRelay(encodeLeft(4))], [{ type: 'joined', who: 4 }, { type: 'left', who: 4 }]);
  assert.deepEqual(readFromRelay(encodeRefused({ error: { code: 'blocked' } })), { type: 'refused', body: { error: { code: 'blocked' } } });
  for (const bad of [[], [1], [1, 0, 1, 0], [2, 65, 0, 1], [3, 0], [4, 0], [6, 123], [7]]) assert.equal(readFromRelay(Uint8Array.from(bad)), undefined, String(bad));
});

test('a message opens as it was made, with nothing changed, and where it was sent', () => {
  const key = randomBytes(32);
  const sealed = seal(key, 1, { lane: 2, sequence: 9 }, utf8('hello'));
  const { number, sequence, body } = readSealed(sealed)!;
  assert.deepEqual([number, sequence, text(open(key, { lane: 2, sequence }, body)!)], [1, 9, 'hello']);
  for (const place of [{ lane: 1, sequence }, { sequence }, { lane: 2, sequence: 8 }]) assert.equal(open(key, place, body), undefined);
  for (let i = 1; i < sealed.length; i++) {
    const changed = sealed.slice();
    changed[i]! ^= 1;
    const r = readSealed(changed)!;
    assert.equal(open(key, { lane: 2, sequence: r.sequence }, r.body), undefined, `byte ${i}`);
  }
});

test('a pair has the same keys on both sides, and takes both of their private keys', () => {
  const [a, b] = [kemKeyPair(), kemKeyPair()];
  const [idA, idB] = ['bafkreie6kau56jhuwamv4yj3byppmby4pfhrprojacpwvlhnffvaaawhwy', 'bafkreiamd4ndlah753jr4vlfh3yxmk6uk4auyd2x32vkwaizywn7wjqpd4'];
  const [toB, toA] = [encapsulate(b.key), encapsulate(a.key)];
  const ofA = pairKeys({ hello: idA, ...toB }, { hello: idB, ciphertext: toA.ciphertext, secret: mlkem1024.decapsulate(toA.ciphertext, a.secretKey) });
  const ofB = pairKeys({ hello: idB, ...toA }, { hello: idA, ciphertext: toB.ciphertext, secret: mlkem1024.decapsulate(toB.ciphertext, b.secretKey) });
  assert.deepEqual([ofA.send, ofA.receive], [ofB.receive, ofB.send]);
  assert.notDeepEqual(ofA.send, ofA.receive);
  // Whoever shows A's hello as their own can make a secret for B, but not read B's for A.
  const impostor = pairKeys({ hello: idA, ...toB }, { hello: idB, ciphertext: toA.ciphertext, secret: randomBytes(32) });
  assert.notDeepEqual(impostor.send, ofA.send);
});

test('three people talk, each known by who they are', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const [i, s] = await gather(hub, secret, ivy, sam) as [Awaited<ReturnType<typeof join>>, Awaited<ReturnType<typeof join>>];
  assert.deepEqual([names(i.channel), names(s.channel)], [['sam'], ['ivy']]);
  i.say('one');
  await settle(5);
  assert.deepEqual(s.got, ['ivy: one']);

  const h = await join(hub, secret, heidi);
  await settle();
  assert.deepEqual([names(i.channel), names(s.channel), names(h.channel)], [['heidi', 'sam'], ['heidi', 'ivy'], ['ivy', 'sam']]);
  i.say('two');
  h.say('three');
  await settle(5);
  assert.deepEqual(s.got.sort(), ['heidi: three', 'ivy: one', 'ivy: two']);
  assert.deepEqual(h.got, ['ivy: two']);

  // The relay sees none of it, nor who they are.
  const all = text(concat(...hub.seen));
  for (const secretly of ['one', 'two', 'three', ivy.identity.slice(8), 'publicKey']) assert.equal(all.includes(secretly), false, secretly);
  over([i, s, h]);
});

test('what\'s for one person only they can read, and what\'s for some the others don\'t get', async () => {
  const hub = new Hub();
  const [i, s, h] = await gather(hub, createChannelSecret(), ivy, sam, heidi) as Awaited<ReturnType<typeof join>>[];
  // The relay gives it to all, whoever it's for.
  hub.meddle = (p, to) => {
    if (to === s!.number) hub.pass(h!.number, p);
    return [p];
  };
  i!.say('for Sam', [find(i!.channel, sam)]);
  await settle(5);
  assert.deepEqual([s!.got, h!.got, s!.hows[0]!.alone], [['ivy: for Sam'], [], true]);
  assert.equal(find(h!.channel, ivy).stats.refused, 1);
  hub.meddle = (p) => [p];
  i!.say('for both', [find(i!.channel, sam), find(i!.channel, heidi)]);
  i!.say('for nobody', []);
  await settle(5);
  assert.deepEqual([s!.got, h!.got, h!.hows[0]!.alone], [['ivy: for Sam', 'ivy: for both'], ['ivy: for both'], false]);
  over([i!, s!, h!]);
});

test('whoever hears that someone has come can be read by them at once', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const greeting = async (who: TestIdentity) => {
    const x: Awaited<ReturnType<typeof join>> = await join(hub, secret, who, { onjoin: () => x.channel.send(utf8('welcome'), { reliable: true }) });
    return x;
  };
  const all = [await greeting(ivy), await greeting(sam)];
  await settle();
  assert.deepEqual(all.map((x) => x.got), [['sam: welcome'], ['ivy: welcome']]);
  over(all);
});

test('a token is asked for only if the relay wants one, and a refusal says why', async () => {
  const hub = new Hub();
  let asked = 0;
  const token = () => (asked++, 'Ankh token');
  const secret = createChannelSecret();
  const i = await join(hub, secret, ivy, { token });
  assert.equal(asked, 0);
  hub.wants = 'Ankh token';
  const s = await join(hub, secret, sam, { token });
  assert.equal(asked, 1);
  await assert.rejects(join(hub, secret, heidi), { code: 'auth-required' });
  await assert.rejects(join(hub, secret, heidi, { token: () => 'Ankh other' }), { code: 'auth-required' });
  over([i, s]);
});

test('who comes can\'t read what was before, and who goes can\'t read what follows', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const [i, s] = await gather(hub, secret, ivy, sam) as Awaited<ReturnType<typeof join>>[];
  const before = find(s!.channel, ivy) as unknown as { keys: Map<number, unknown> };
  const first = [...before.keys.keys()];
  const h = await join(hub, secret, heidi);
  await settle();
  const later = find(h.channel, ivy) as unknown as { keys: Map<number, unknown> };
  assert.equal([...later.keys.keys()].some((k) => first.includes(k)), false);
  const had = Math.max(...later.keys.keys());
  h.channel.leave();
  await settle();
  assert.deepEqual([i!.left, s!.left], [['heidi'], ['heidi']]);
  assert.ok(Math.max(...before.keys.keys()) > had);
  i!.say('without heidi');
  await settle(5);
  assert.deepEqual(s!.got, ['ivy: without heidi']);
  over([i!, s!]);
});

test('a relay that changes, repeats or moves messages gets nothing taken', async () => {
  const hub = new Hub();
  const [i, s, h] = await gather(hub, createChannelSecret(), ivy, sam, heidi) as Awaited<ReturnType<typeof join>>[];
  let last: Passed;
  hub.meddle = (p) => {
    last = p;
    const flipped = p.sealed.slice();
    flipped[8]! ^= 1;
    return [{ ...p, sealed: flipped }, p, p, { ...p, lane: 1 }];
  };
  i!.say('once');
  await settle(5);
  assert.deepEqual(s!.got, ['ivy: once']);
  assert.equal(find(s!.channel, ivy).stats.refused, 3);
  // Ivy's message, as if it were Heidi's.
  hub.pass(s!.number, { ...last!, from: h!.number });
  await settle(5);
  assert.deepEqual(s!.got, ['ivy: once']);
  over([i!, s!, h!]);
});

test('someone\'s key, given out by another as their own, reads nothing of theirs', () => {
  const [mine, theirs] = ['bafkreie6kau56jhuwamv4yj3byppmby4pfhrprojacpwvlhnffvaaawhwy', 'bafkreiamd4ndlah753jr4vlfh3yxmk6uk4auyd2x32vkwaizywn7wjqpd4'];
  const secret = randomBytes(32);
  const { sequence, body } = readSealed(seal(senderKeyOf(secret, theirs), 1, { sequence: 0 }, utf8('I owe you')))!;
  assert.equal(open(senderKeyOf(secret, mine), { sequence }, body), undefined);
  assert.equal(text(open(senderKeyOf(secret, theirs), { sequence }, body)!), 'I owe you');
});

test('what may be lost comes in any order, each once, and what\'s reliable only in its lane\'s', async () => {
  const hub = new Hub();
  const [i, s] = await gather(hub, createChannelSecret(), ivy, sam) as Awaited<ReturnType<typeof join>>[];
  const kept: Passed[] = [];
  hub.meddle = (p) => (kept.push(p), []);
  for (const w of ['a', 'b', 'c', 'd']) i!.say(w);
  for (const n of [0, 3, 1, 1]) hub.pass(s!.number, kept[n]!);
  await settle(5);
  assert.deepEqual(s!.got.splice(0), ['ivy: a', 'ivy: d', 'ivy: b']);
  kept.length = 0;
  for (const [w, lane] of [['e', 1], ['f', 1], ['g', 2]] as const) i!.channel.send(utf8(w), { reliable: true, lane });
  for (const n of [2, 1, 0]) hub.pass(s!.number, kept[n]!);
  await settle(5);
  assert.deepEqual([s!.got, s!.hows.slice(-2).map((h) => h.lane)], [['ivy: g', 'ivy: f'], [2, 1]]);
  assert.throws(() => i!.channel.send(utf8('x'), { reliable: true, lane: KEYS_LANE }), RangeError);
  over([i!, s!]);
});

test('a message that overtakes its key waits for it', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const [i, s] = await gather(hub, secret, ivy, sam) as Awaited<ReturnType<typeof join>>[];
  const late: Passed[] = [];
  // Lanes don't wait for each other: that of keys is slow.
  hub.meddle = (p, to) => (p.from === i!.number && to === s!.number && p.lane === KEYS_LANE ? (late.push(p), []) : [p]);
  const h = await join(hub, secret, heidi);
  await settle();
  i!.channel.send(utf8('first'), { reliable: true });
  i!.say('second');
  await settle(5);
  assert.deepEqual([h.got, s!.got], [['ivy: first', 'ivy: second'], []]);
  for (const p of late) hub.pass(s!.number, p);
  await settle(5);
  assert.deepEqual(s!.got, ['ivy: first', 'ivy: second']);
  over([i!, s!, h]);
});

test('showing someone\'s hello doesn\'t make one them', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const [s, i] = await gather(hub, secret, sam, ivy) as Awaited<ReturnType<typeof join>>[];
  const thief = hub.carrier();
  thief.send(encodeJoin(channelOf(secret).locator));
  const step = (bytes: Uint8Array) => thief.send(encodeSend({ reliable: true, lane: KEYS_LANE, to: [s!.number], sealed: bytes }));
  step(hub.hellos.get(i!.number)!);
  await settle(20);
  step(concat(Uint8Array.of(2), randomBytes(1568)));
  step(concat(Uint8Array.of(3), randomBytes(80)));
  await settle();
  assert.deepEqual(names(s!.channel), ['ivy']);
  assert.equal(s!.channel.people[0]!.number, i!.number);
  over([s!, i!]);
});

test('only whom the app admits is let in, and nobody with a hello for another channel or a revoked key', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const s = await join(hub, secret, sam, { admit: (h: AnkhRecord) => h.author !== heidi.identity });
  const h = await join(hub, secret, heidi);
  await settle();
  assert.deepEqual([names(s.channel), names(h.channel)], [[], []]);

  const other = channelOf(createChannelSecret()).locator;
  const moved = await join(hub, secret, ivy, { sign: (o) => signAs(ivy)({ ...o, body: { ...o.body, channel: other } }) });
  await settle();
  assert.deepEqual(names(s.channel), []);
  moved.channel.leave();

  const wary = await join(hub, secret, sam, { keyRecords: async (a) => (a === ivy.identity ? [ivy.issue(0, { at: 1, revoked: 'compromised', edits: ivy.issue(0) })] : keyRecords(a)) });
  const i = await join(hub, secret, ivy);
  await settle();
  assert.deepEqual([names(s.channel), names(wary.channel)], [['ivy', 'sam'], ['heidi', 'sam']]);
  over([s, h, wary, i]);
});

test('many people who come at once all meet', async () => {
  const hub = new Hub();
  const secret = createChannelSecret();
  const all = await Promise.all(Array.from({ length: 9 }, (_, n) => join(hub, secret, people[n % 3]!)));
  await settle(300);
  assert.deepEqual(all.map((x) => x.channel.people.length), Array(9).fill(8));
  all[0]!.say('to all');
  await settle(20);
  assert.deepEqual(all.slice(1).map((x) => x.got), Array(8).fill(['ivy: to all']));
  over(all);
});

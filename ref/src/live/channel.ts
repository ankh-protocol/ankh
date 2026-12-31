// Live channels (15): one participant in a channel. They say who they are,
// learn who the others are, agree on keys with each, and then send and get
// bytes. How those get to the relay is a `Carrier`'s.

import { randomBytes } from '@noble/hashes/utils.js';
import { kemKeyPair, mlkem768, type KemKeyPair } from '../algs.ts';
import { RelayError } from '../client.ts';
import { concat, isObject, parseJson } from '../codec.ts';
import { LIVE_HELLO_KIND, standardKinds } from '../kinds.ts';
import type { AnkhRecord } from '../record.ts';
import { validateRecord } from '../validate.ts';
import { channelOf, encapsulate, encodeSenderKey, open, openHello, PAIR, pairKeys, readSealed, readSenderKey, seal, sealHello, senderKeyOf, type PairKeys, type Side } from './keys.ts';
import { encodeJoin, encodeSend, KEYS_LANE, MAX_MESSAGE, MAX_NAMED, readFromRelay, type Passed, type Way } from './messages.ts';

/** What takes messages to a relay, and brings its own. */
export interface Carrier {
  /** What it goes over, for whoever wants to know. */
  readonly transport?: string;
  send(message: Uint8Array): void;
  /** The bytes that wait to be sent. */
  readonly waiting: number;
  onmessage: (message: Uint8Array) => void;
  /** Once, however it ended. */
  onclose: (reason: string) => void;
  close(reason?: string): void;
}

/** Someone else in the channel, once they've shown who they are. */
export interface Person {
  /** Their number in the channel, which the relay gave them. */
  readonly number: number;
  readonly identity: string;
  readonly hello: AnkhRecord;
  readonly stats: { messages: number; bytes: number; refused: number };
}

export interface SendOptions {
  /** Whom it's for, and nobody else gets: everyone, if absent. What's for one person, only they can read. */
  to?: readonly Person[];
  /** It arrives, and in order. Otherwise it may be lost, or come after what was sent later. */
  reliable?: boolean;
  /** Of what's reliable: 1 to 64, each in an order of its own. */
  lane?: number;
  /** Of what may be lost: 0 to 7. When someone can't keep up, the lowest is left out first. */
  priority?: number;
}

/** How a message came. */
export interface How {
  /** It was for this participant alone. */
  alone: boolean;
  /** Which lane it came by, or none if it may have been lost. */
  lane?: number;
  /** What the relay passed on. */
  sealed: Uint8Array;
}

export interface ChannelOptions {
  secret: string;
  /** Connects to the relay. It's called once the hello is signed, however long that takes. */
  connect: () => Carrier | Promise<Carrier>;
  /** Signs the hello, once: a signer's `sign`. */
  sign: (o: { kind: string; body: Record<string, unknown> }) => AnkhRecord | Promise<AnkhRecord>;
  /** What an Authorization header would have. It's asked for only if the relay wants it, as it does to open a channel. */
  token?: () => string | Promise<string>;
  /** The key records of the author's key, from their homes or wherever they are. */
  keyRecords: (author: string, key: string) => Promise<AnkhRecord[]>;
  /** Is this someone who may be here? Anyone, if absent. */
  admit?: (hello: AnkhRecord) => boolean;
  onjoin?: (person: Person) => void;
  onleave?: (person: Person) => void;
  ondata?: (from: Person, data: Uint8Array, how: How) => void;
  /** The connection ended, if `leave` didn't end it. */
  onend?: (reason: string) => void;
}

/** Steps of agreeing on keys (15 §4). */
const STEP = { hello: 1, secret: 2, key: 3 } as const;
/** The lane and priority of a message that has none. */
const DEFAULT_LANE = 1;
const DEFAULT_PRIORITY = 4;
/** How long someone's old key still opens messages, once they have a new one: what's reliable may come late, by a lane of its own. */
const OLD_KEY_MS = 60_000;
/** How long to wait for others to come or go too, before making a new key. */
const REKEY_MS = 20;
/** How far back a message that may be lost can come, and still be taken. */
const WINDOW = 1_024;
/** The most that's kept of someone's until it can be read. */
const MAX_EARLY = 2 * MAX_MESSAGE;

/** Which messages of a lane were taken. */
class Taken {
  private highest = -1;
  private readonly recent = new Set<number>();

  /** Is this one new? It's then taken. Only for one that opened. */
  take(sequence: number, ordered: boolean): boolean {
    if (sequence <= this.highest && (ordered || sequence <= this.highest - WINDOW || this.recent.has(sequence))) return false;
    this.highest = Math.max(this.highest, sequence);
    if (ordered) return true;
    this.recent.add(sequence);
    if (this.recent.size > WINDOW * 2) for (const s of this.recent) if (s <= this.highest - WINDOW) this.recent.delete(s);
    return true;
  }
}

/** The next sequence of each lane. */
class Counter {
  private readonly next = new Map<number | undefined, number>();
  of(lane: number | undefined): { lane?: number; sequence: number } {
    const sequence = this.next.get(lane) ?? 0;
    this.next.set(lane, sequence + 1);
    return { ...(lane === undefined ? {} : { lane }), sequence };
  }
}

class Other implements Person {
  readonly number: number;
  hello!: AnkhRecord;
  mine?: Side;
  pair?: PairKeys;
  /** What was sent to them alone. */
  readonly sent = new Counter();
  /** They have a key of ours. */
  given = false;
  /** So have we of theirs: they are who they say, and each can read the other. */
  there = false;
  /** Their hello isn't one to take: nothing of theirs is. */
  refused = false;
  readonly keys = new Map<number, Uint8Array>();
  newest = 0;
  /** What can't be read yet: their hello is being checked, or their key isn't here. */
  private early: Passed[] = [];
  private earlyBytes = 0;
  private readonly taken = new Map<string, Taken>();
  readonly stats = { messages: 0, bytes: 0, refused: 0 };

  constructor(number: number) {
    this.number = number;
  }

  get identity(): string {
    return this.hello.author;
  }

  keep(p: Passed): void {
    if (this.earlyBytes + p.sealed.length > MAX_EARLY) return void this.stats.refused++;
    this.early.push(p);
    this.earlyBytes += p.sealed.length;
  }

  kept(): Passed[] {
    const early = this.early;
    [this.early, this.earlyBytes] = [[], 0];
    return early;
  }

  take(alone: boolean, lane: number | undefined, sequence: number): boolean {
    const name = `${alone} ${lane}`;
    let taken = this.taken.get(name);
    if (!taken) this.taken.set(name, (taken = new Taken()));
    return taken.take(sequence, lane !== undefined);
  }
}

/** A live channel, for one who's in it. */
export class LiveChannel {
  readonly secret: string;
  /** Their own hello, once it's signed. */
  hello?: AnkhRecord;
  /** Their number in the channel, once they're in it. */
  number?: number;
  /** What the app sent: `data` is what it gave, and `bytes` what that became. */
  readonly sent = { messages: 0, bytes: 0, data: 0, last: undefined as Uint8Array | undefined };
  private readonly o: ChannelOptions;
  private readonly channel: { locator: string; key: Uint8Array };
  private readonly kem: KemKeyPair = kemKeyPair();
  private carrier?: Carrier;
  private readonly others = new Map<number, Other>();
  private key: { number: number; bytes: Uint8Array; people: Set<number> } = { number: 0, bytes: new Uint8Array(), people: new Set() };
  /** What was sent under sender keys. It goes on from one key to the next, so that a reader knows what's new. */
  private readonly counter = new Counter();
  private rekeying: ReturnType<typeof setTimeout> | undefined;
  private closed = false;
  private entered?: { resolve: () => void; reject: (e: unknown) => void };

  constructor(o: ChannelOptions) {
    this.o = o;
    this.secret = o.secret;
    this.channel = channelOf(o.secret);
  }

  /** Those who have shown who they are, and can read what's sent. */
  get people(): Person[] {
    return [...this.others.values()].filter((p) => p.there);
  }

  /** Which of their keys they send under now. */
  get keyNumber(): number {
    return this.key.number;
  }

  /** What it goes over. */
  get transport(): string | undefined {
    return this.carrier?.transport;
  }

  /** The bytes that wait to be sent. */
  get waiting(): number {
    return this.carrier?.waiting ?? 0;
  }

  /** Signs the hello, and joins. It's done once the relay has let them in. */
  async join(): Promise<void> {
    this.hello = await this.o.sign({ kind: LIVE_HELLO_KIND, body: { channel: this.channel.locator, encryptionKey: this.kem.key } });
    if (this.closed) return;
    const carrier = await this.o.connect();
    if (this.closed) return carrier.close();
    this.carrier = carrier;
    carrier.onmessage = (m) => this.receive(m);
    carrier.onclose = (reason) => {
      if (this.closed) return;
      this.entered?.reject(new Error(reason));
      const was = this.number !== undefined;
      this.end();
      if (was) this.o.onend?.(reason);
    };
    try {
      try {
        await this.enter();
      } catch (e) {
        // Whoever opens a channel signs in. Those who join needn't, so they don't say who they are unless they're asked.
        if (!(e instanceof RelayError && e.code === 'auth-required' && this.o.token)) throw e;
        await this.enter(await this.o.token());
      }
    } catch (e) {
      this.leave();
      throw e;
    }
  }

  leave(): void {
    if (this.closed) return;
    this.end();
    this.carrier?.close();
  }

  /** Sends bytes to everyone, or to some. Nobody is there to read them: nothing is sent. */
  send(data: Uint8Array, { to, reliable = false, lane = DEFAULT_LANE, priority = DEFAULT_PRIORITY }: SendOptions = {}): void {
    if (reliable && lane === KEYS_LANE) throw new RangeError('lane 0 is for keys');
    const way: Way = reliable ? { reliable, lane } : { reliable, priority };
    if (to?.length === 1) return this.sendAlone(this.others.get(to[0]!.number), way, data);
    const people = to?.map((p) => p.number).filter((n) => this.key.people.has(n));
    if (this.closed || (people ?? [...this.key.people]).length === 0) return;
    // One message names so many. For more, there's another.
    for (let i = 0; i < (people?.length ?? 1); i += MAX_NAMED) {
      const place = this.counter.of(reliable ? lane : undefined);
      this.pass(way, people?.slice(i, i + MAX_NAMED) ?? [], seal(this.key.bytes, this.key.number, place, data), data);
    }
  }

  private sendAlone(to: Other | undefined, way: Way, data: Uint8Array): void {
    if (this.closed || !to?.pair) return;
    this.pass(way, [to.number], seal(to.pair.send, PAIR, to.sent.of(way.reliable ? way.lane : undefined), data), data);
  }

  private pass(way: Way, to: number[], sealed: Uint8Array, data: Uint8Array): void {
    const message = encodeSend({ ...way, to, sealed });
    this.carrier!.send(message);
    this.sent.messages++;
    this.sent.bytes += message.length;
    this.sent.data += data.length;
    this.sent.last = sealed;
  }

  // -------------------------------------------------------------------------
  // Coming and going.

  private enter(token?: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.entered = { resolve, reject };
      this.carrier!.send(encodeJoin(this.channel.locator, token));
    }).finally(() => (this.entered = undefined));
  }

  private end(): void {
    this.closed = true;
    clearTimeout(this.rekeying);
    this.others.clear();
    this.key.bytes.fill(0);
    this.kem.secretKey.fill(0);
    this.entered?.reject(new Error('it was closed'));
  }

  private receive(bytes: Uint8Array): void {
    const m = readFromRelay(bytes);
    if (!m || this.closed) return;
    if (m.type === 'refused') return this.entered?.reject(RelayError.from('the relay', m.body, 'the relay lets nobody in'));
    if (m.type === 'welcome') {
      this.number = m.you;
      // Before anything else, as whatever follows is worth nothing to who hasn't got it.
      if (m.others.length > 0) this.greet();
      return this.entered?.resolve();
    }
    if (m.type === 'joined') return this.greet(m.who);
    if (m.type === 'left') return this.left(m.who);
    if (m.lane === KEYS_LANE && m.sealed[0] === STEP.hello) return void this.greeted(m.from, m.sealed.subarray(1));
    const other = this.others.get(m.from);
    if (other && !other.refused) this.arrived(other, m);
  }

  private left(number: number): void {
    const other = this.others.get(number);
    this.others.delete(number);
    if (other?.there) this.o.onleave?.(other);
    if (this.key.people.has(number)) this.rekey();
  }

  // -------------------------------------------------------------------------
  // Agreeing on keys.

  private step(step: number, to: number[], bytes: Uint8Array): void {
    this.carrier!.send(encodeSend({ reliable: true, lane: KEYS_LANE, to, sealed: concat(Uint8Array.of(step), bytes) }));
  }

  /** Shows someone who has come this one's hello, or everyone who's there. */
  private greet(to?: number): void {
    this.step(STEP.hello, to === undefined ? [] : [to], sealHello(this.channel.key, this.hello!));
  }

  /** Someone's hello. Showing one proves nothing yet: anyone here can show another's. */
  private async greeted(number: number, sealed: Uint8Array): Promise<void> {
    // Each has one, for as long as they're connected.
    if (this.others.has(number)) return;
    const other = new Other(number);
    this.others.set(number, other);
    let hello: AnkhRecord | undefined;
    try {
      hello = await this.checked(sealed);
    } catch {
      // One that can't be checked is as one that's wrong.
    }
    // They may have gone meanwhile.
    if (this.closed || this.others.get(number) !== other) return;
    if (!hello) {
      other.refused = true;
      return void other.kept();
    }
    const { ciphertext, secret } = encapsulate(hello.body.encryptionKey as string);
    other.hello = hello;
    other.mine = { hello: this.hello!.id, secret, ciphertext };
    this.step(STEP.secret, [number], ciphertext);
    this.again(other);
  }

  private async checked(sealed: Uint8Array): Promise<AnkhRecord | undefined> {
    const bytes = openHello(this.channel.key, sealed);
    if (!bytes) return undefined;
    const hello = parseJson(bytes) as AnkhRecord;
    // It's shown their own by a relay that tries things.
    if (!isObject(hello) || hello.kind !== LIVE_HELLO_KIND || typeof hello.key !== 'string' || hello.id === this.hello!.id) return undefined;
    const v = validateRecord(hello, await this.o.keyRecords(hello.author, hello.key), standardKinds);
    if (!v.valid || 'revoked' in v || hello.body.channel !== this.channel.locator) return undefined;
    return (this.o.admit?.(hello) ?? true) ? hello : undefined;
  }

  /** Someone's secret for the key of the two, or a sender key of theirs. */
  private stepped(other: Other, bytes: Uint8Array): void {
    const [step, rest] = [bytes[0], bytes.slice(1)];
    if (step === STEP.secret && !other.pair && rest.length === 1088) {
      const secret = mlkem768.decapsulate(rest, this.kem.secretKey);
      other.pair = pairKeys(other.mine!, { hello: other.hello.id, secret, ciphertext: rest });
      this.rekey();
    } else if (step === STEP.key && other.pair) {
      const read = readSealed(rest);
      const data = read && read.number === PAIR ? open(other.pair.receive, { lane: KEYS_LANE, sequence: read.sequence }, read.body) : undefined;
      const key = data && readSenderKey(data);
      if (!key || !other.take(true, KEYS_LANE, read!.sequence) || key.number <= other.newest) return void other.stats.refused++;
      const old = other.newest;
      other.newest = key.number;
      // Only who made the hello could send this.
      other.keys.set(key.number, senderKeyOf(key.secret, other.hello.id));
      const timer = setTimeout(() => other.keys.delete(old), OLD_KEY_MS) as unknown as { unref?: () => void };
      timer.unref?.();
      this.meet(other);
      if (other.there) this.again(other);
    } else other.stats.refused++;
  }

  /** Each has the other's key, so whatever's sent from now on is read. */
  private meet(other: Other): void {
    if (other.there || !other.given || other.newest === 0) return;
    other.there = true;
    this.o.onjoin?.(other);
    this.again(other);
  }

  /** A new key, for those who are here now: who came can't read what was before, nor who left what follows. */
  private rekey(): void {
    this.rekeying ??= setTimeout(() => {
      this.rekeying = undefined;
      if (this.closed) return;
      const people = [...this.others.values()].filter((p) => p.pair);
      const secret = randomBytes(32);
      const number = this.key.number + 1;
      this.key = { number, bytes: senderKeyOf(secret, this.hello!.id), people: new Set(people.map((p) => p.number)) };
      for (const p of people) {
        this.step(STEP.key, [p.number], seal(p.pair!.send, PAIR, p.sent.of(KEYS_LANE), encodeSenderKey(number, secret)));
        p.given = true;
      }
      for (const p of people) this.meet(p);
    }, REKEY_MS);
  }

  // -------------------------------------------------------------------------
  // What the others send.

  /** Reads what waited, now that something has changed. */
  private again(other: Other): void {
    for (const p of other.kept()) this.arrived(other, p);
  }

  private arrived(other: Other, p: Passed): void {
    if (!other.mine) return other.keep(p);
    if (p.lane === KEYS_LANE) return this.stepped(other, p.sealed);
    if (!other.there) return other.keep(p);
    const read = readSealed(p.sealed);
    if (!read) return void other.stats.refused++;
    const alone = read.number === PAIR;
    const key = alone ? other.pair!.receive : other.keys.get(read.number);
    // Lanes don't wait for each other, so it may be here before its key.
    if (!key && read.number > other.newest) return other.keep(p);
    const { lane, sealed } = p;
    const data = key && open(key, { lane, sequence: read.sequence }, read.body);
    if (!data || !other.take(alone, lane, read.sequence)) return void other.stats.refused++;
    other.stats.messages++;
    other.stats.bytes += sealed.length;
    this.o.ondata?.(other, data, { alone, ...(lane === undefined ? {} : { lane }), sealed });
  }
}

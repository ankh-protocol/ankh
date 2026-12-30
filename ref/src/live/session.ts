// Live channels, a prototype (live/README.md): one participant in a channel.
// It says who they are, learns who the others are, exchanges keys with each,
// and then sends and takes packets. How bytes get to the relay is a `Carrier`'s.

import { randomBytes } from '@noble/hashes/utils.js';
import { kemKeyPair, mlkem768, type KemKeyPair } from '../algs.ts';
import { concat, isObject, parseJson, utf8 } from '../codec.ts';
import { kinds, standardKinds, type KindLookup } from '../kinds.ts';
import type { AnkhRecord } from '../record.ts';
import { validateRecord } from '../validate.ts';
import { channelOf, encapsulate, LIVE_HELLO_DEFINITION, LIVE_HELLO_KIND, NO_TAG, openHello, openKey, openPacket, pairKeys, sealHello, sealKey, sealPacket, trackKey, type PairKeys, type SenderKey, type Side } from './keys.ts';
import { encodeDirect, encodeHello, encodeWant, readFrom, readHeader, TRACKS_TRACK, TYPE, type Delivery, type Header } from './packet.ts';

/** What takes messages to a relay, and brings its own. */
export interface Carrier {
  /** What it goes over, for whoever wants to know. */
  readonly transport?: string;
  send(message: Uint8Array): void;
  /** The bytes that wait to be sent. */
  readonly waiting: number;
  onmessage: (message: Uint8Array) => void;
  onclose: (reason: string) => void;
  close(reason?: string): void;
}

/** What someone sends, and how. Whatever else a track's kind says of it is there too. */
export interface Track {
  track: number;
  /** The format of what's in its packets. */
  kind: string;
  delivery: Delivery;
  [more: string]: unknown;
}

/** Someone else in the channel, once they've shown who they are. */
export interface Peer {
  /** Their number in the channel, which the relay gave them. */
  readonly number: number;
  readonly identity: string;
  readonly hello: AnkhRecord;
  readonly tracks: readonly Track[];
  readonly stats: { packets: number; bytes: number; refused: number; missed: number };
}

export interface Arrived {
  payload: Uint8Array;
  header: Header;
  /** The whole packet, as the relay sent it but for its sender's number. */
  packet: Uint8Array;
}

export interface SessionOptions {
  secret: string;
  carrier: Carrier;
  /** Signs the hello, once: a signer's `sign`. */
  sign: (o: { kind: string; body: Record<string, unknown> }) => AnkhRecord | Promise<AnkhRecord>;
  /** The key records of the author's key, from their homes or wherever they are. */
  keyRecords: (author: string, key: string) => Promise<AnkhRecord[]>;
  /** Is this someone who may be here? Anyone, if absent. */
  admit?: (hello: AnkhRecord) => boolean;
  /** The most people with whom each packet has a tag for each of the others. */
  maxTagged?: number;
  onpeer?: (peer: Peer) => void;
  onleft?: (peer: Peer) => void;
  ontracks?: (peer: Peer) => void;
  ondata?: (peer: Peer, track: Track, arrived: Arrived) => void;
}

/** With more people than this, packets have no tags for each of them. */
export const MAX_TAGGED = 8;
/** How long someone's old key still opens packets, once they have a new one. */
const OLD_KEY_MS = 2_000;
/** How long to wait for others to come or go too, before making a new key. */
const REKEY_MS = 20;
/** The fewest packets that may come after one and still leave it taken. */
const WINDOW = 64;
/** What waits for a hello to be checked. */
const MAX_HELD = 64;
/** How many groups of a track may be under way at once. */
const GROUPS = 8;

const lookup: KindLookup = ((own) => (kind) => own(kind) ?? standardKinds(kind))(kinds(LIVE_HELLO_DEFINITION));

interface Order {
  /** The highest sequence taken, and which of those before it were. */
  highest: number;
  taken: Set<number>;
}

class PeerState implements Peer {
  readonly number: number;
  readonly hello: AnkhRecord;
  readonly mine: Side;
  pair?: PairKeys;
  shown = false;
  keys = new Map<number, SenderKey & { tracks: Map<number, Uint8Array> }>();
  newest = -1;
  /** Packets under a key of theirs that isn't here yet, as datagrams and streams don't wait for each other. */
  early: Uint8Array[] = [];
  tracks: Track[] = [];
  /** By track, and group. */
  groups = new Map<number, Map<number, Order>>();
  stats = { packets: 0, bytes: 0, refused: 0, missed: 0 };

  constructor(number: number, hello: AnkhRecord, mine: Side) {
    this.number = number;
    this.hello = hello;
    this.mine = mine;
  }

  get identity(): string {
    return this.hello.author;
  }

  /** Is this packet new? It's marked as taken. Only for one that opened. */
  take(h: Header): boolean {
    let groups = this.groups.get(h.track);
    if (!groups) this.groups.set(h.track, (groups = new Map()));
    let order = groups.get(h.group);
    if (!order) {
      // Only a track with groups ever has a second.
      if (groups.size >= GROUPS) {
        const oldest = Math.min(...groups.keys());
        if (h.group < oldest) return false;
        groups.delete(oldest);
      }
      groups.set(h.group, (order = { highest: h.sequence - 1, taken: new Set() }));
    }
    if (h.sequence > order.highest) {
      this.stats.missed += h.sequence - order.highest - 1;
      order.highest = h.sequence;
    } else if (h.delivery !== 'datagram' || h.sequence <= order.highest - WINDOW || order.taken.has(h.sequence)) {
      return false;
    } else {
      this.stats.missed--;
    }
    order.taken.add(h.sequence);
    if (order.taken.size > WINDOW * 2) for (const s of order.taken) if (s <= order.highest - WINDOW) order.taken.delete(s);
    return true;
  }
}

/** One participant in a channel. */
export class LiveSession {
  readonly secret: string;
  /** Their own hello, once it's signed. */
  hello?: AnkhRecord;
  /** What was sent, and how much of it wasn't what the app gave. */
  readonly sent = { packets: 0, bytes: 0, payload: 0, last: undefined as Uint8Array | undefined };
  private readonly o: SessionOptions;
  private readonly channel: { locator: string; key: Uint8Array };
  private readonly kem: KemKeyPair = kemKeyPair();
  /** By number: who has shown a hello that's theirs, or `undefined` while it's checked. */
  private readonly states = new Map<number, PeerState | undefined>();
  private readonly held = new Map<number, Uint8Array[]>();
  private tracks: Track[] = [];
  private key = { number: 0, bytes: randomBytes(32), tagged: [] as Uint8Array[], people: new Set<number>(), tracks: new Map<number, Uint8Array>() };
  private readonly next = new Map<number, { group: number; sequence: number }>();
  private rekeying: ReturnType<typeof setTimeout> | undefined;
  private closed = false;

  constructor(o: SessionOptions) {
    this.o = o;
    this.secret = o.secret;
    this.channel = channelOf(o.secret);
    o.carrier.onmessage = (m) => this.receive(m);
  }

  /** Those who have shown who they are, and given their key. */
  get peers(): Peer[] {
    return [...this.states.values()].filter((p): p is PeerState => p !== undefined && p.shown);
  }

  /** Whether each packet now has a tag for each of the others. */
  get tagged(): boolean {
    return this.key.tagged.length > 0;
  }

  /** Which of their keys they send under now. */
  get keyNumber(): number {
    return this.key.number;
  }

  /** What it goes over. */
  get transport(): string | undefined {
    return this.o.carrier.transport;
  }

  /** The bytes that wait to be sent. */
  get waiting(): number {
    return this.o.carrier.waiting;
  }

  /** Signs the hello, and sends it. */
  async start(): Promise<void> {
    const hello = await this.o.sign({ kind: LIVE_HELLO_KIND, body: { channel: this.channel.locator, encryptionKey: this.kem.key } });
    if (this.closed) return;
    this.hello = hello;
    this.o.carrier.send(encodeHello(sealHello(this.channel.key, hello)));
    // What came before then waited, as pairs are of two hellos.
    for (const [number, messages] of [...this.held]) {
      this.held.delete(number);
      for (const m of messages) this.receiveFrom(number, m);
    }
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.rekeying);
    this.states.clear();
    this.held.clear();
    this.key.bytes.fill(0);
    this.kem.secretKey.fill(0);
    this.o.carrier.close();
  }

  /** Says what this sends, instead of what it said before. */
  publish(tracks: Track[]): void {
    this.tracks = tracks;
    if (this.key.people.size > 0) this.announce();
  }

  /** Asks for one of someone's tracks, or not to be sent it any more. */
  want(peer: Peer, track: number, on = true): void {
    this.o.carrier.send(encodeWant(peer.number, track, on));
  }

  /** Sends a packet. `start` begins a new group, on a track that has them. Nobody is there to read it: nothing is sent. */
  send(track: number, payload: Uint8Array, { start = false } = {}): void {
    const t = this.tracks.find((x) => x.track === track);
    if (!t) throw new Error(`no track ${track} was published`);
    this.packet(track, t.delivery, payload, start);
  }

  private packet(track: number, delivery: Delivery, payload: Uint8Array, start = false): void {
    if (this.closed || !this.hello || this.key.people.size === 0) return;
    let at = this.next.get(track);
    if (!at) this.next.set(track, (at = { group: 0, sequence: 0 }));
    else if (start && delivery === 'group') {
      at.group++;
      at.sequence = 0;
    }
    let key = this.key.tracks.get(track);
    if (!key) this.key.tracks.set(track, (key = trackKey(this.key.bytes, this.hello.id, track)));
    const packet = sealPacket(key, { delivery, track, key: this.key.number, group: at.group, sequence: at.sequence }, payload, this.key.tagged);
    at.sequence++;
    this.o.carrier.send(packet);
    this.sent.packets++;
    this.sent.bytes += packet.length;
    this.sent.payload += payload.length;
    this.sent.last = packet;
  }

  private announce(): void {
    this.packet(TRACKS_TRACK, 'reliable', utf8(JSON.stringify({ tracks: this.tracks })));
  }

  // -------------------------------------------------------------------------
  // What comes from the relay.

  private receive(bytes: Uint8Array): void {
    const read = readFrom(bytes);
    if (!read || this.closed) return;
    this.receiveFrom(read.sender, read.message);
  }

  private receiveFrom(number: number, message: Uint8Array): void {
    const type = message[0];
    if (type === TYPE.left) return this.left(number);
    if (!this.hello) return this.hold(number, message);
    if (type === TYPE.hello) return void this.greeted(number, message.subarray(1));
    const known = this.states.has(number);
    const peer = this.states.get(number);
    if (known && !peer) return this.hold(number, message);
    if (!peer) return;
    if (type === TYPE.direct) return this.directed(peer, message.subarray(1));
    this.arrived(peer, message);
  }

  private hold(number: number, message: Uint8Array): void {
    const held = this.held.get(number) ?? [];
    this.held.set(number, held);
    if (held.length < MAX_HELD) held.push(message);
  }

  /** Someone's hello. Showing one proves nothing yet: anyone here can show another's. */
  private async greeted(number: number, sealed: Uint8Array): Promise<void> {
    // Each has one, for as long as they're connected.
    if (this.states.has(number)) return;
    this.states.set(number, undefined);
    let hello: AnkhRecord | undefined;
    try {
      hello = await this.checked(sealed);
    } catch {
      // One that can't be checked is as one that's wrong.
    }
    // They may have gone meanwhile.
    if (this.closed || !this.states.has(number)) return;
    if (!hello) {
      this.states.delete(number);
      this.held.delete(number);
      return;
    }
    const { ciphertext, secret } = encapsulate(hello.body.encryptionKey as string);
    const peer = new PeerState(number, hello, { hello: this.hello!.id, secret, ciphertext });
    this.states.set(number, peer);
    this.o.carrier.send(encodeDirect(number, concat(Uint8Array.of(1), ciphertext)));
    const held = this.held.get(number) ?? [];
    this.held.delete(number);
    for (const m of held) this.receiveFrom(number, m);
  }

  private async checked(sealed: Uint8Array): Promise<AnkhRecord | undefined> {
    const bytes = openHello(this.channel.key, sealed);
    if (!bytes) return undefined;
    const hello = parseJson(bytes) as AnkhRecord;
    // It's shown their own by a relay that tries things.
    if (!isObject(hello) || hello.kind !== LIVE_HELLO_KIND || typeof hello.key !== 'string' || hello.id === this.hello!.id) return undefined;
    const v = validateRecord(hello, await this.o.keyRecords(hello.author, hello.key), lookup);
    if (!v.valid || 'revoked' in v || hello.body.channel !== this.channel.locator) return undefined;
    return (this.o.admit?.(hello) ?? true) ? hello : undefined;
  }

  /** A step of the exchange with someone: their secret for the pair's keys, or a key of theirs. */
  private directed(peer: PeerState, bytes: Uint8Array): void {
    const [step, rest] = [bytes[0], bytes.slice(1)];
    if (step === 1 && !peer.pair && rest.length === 1088) {
      const secret = mlkem768.decapsulate(rest, this.kem.secretKey);
      peer.pair = pairKeys(peer.mine, { hello: peer.hello.id, secret, ciphertext: rest });
      this.rekey();
    } else if (step === 2 && peer.pair) {
      const key = openKey(peer.pair, rest);
      if (!key || key.number <= peer.newest) return void peer.stats.refused++;
      const old = peer.newest;
      peer.newest = key.number;
      peer.keys.set(key.number, { ...key, tracks: new Map() });
      if (old >= 0) setTimeout(() => peer.keys.delete(old), OLD_KEY_MS);
      if (!peer.shown) {
        // Only who made the hello could send this.
        peer.shown = true;
        this.o.onpeer?.(peer);
      }
      for (const packet of peer.early.splice(0)) this.arrived(peer, packet);
    }
  }

  /** A new key, for those who are here now: who came can't read what was before, nor who left what follows. */
  private rekey(): void {
    this.rekeying ??= setTimeout(() => {
      this.rekeying = undefined;
      if (this.closed) return;
      const people = [...this.states.values()].filter((p): p is PeerState => p?.pair !== undefined);
      // Only one other has the key: no one else could have made what it opens.
      const tagged = people.length > 1 && people.length < (this.o.maxTagged ?? MAX_TAGGED);
      this.key = { number: this.key.number + 1, bytes: randomBytes(32), tagged: tagged ? people.map((p) => p.pair!.send.tag) : [], people: new Set(people.map((p) => p.number)), tracks: new Map() };
      people.forEach((p, i) => this.o.carrier.send(encodeDirect(p.number, concat(Uint8Array.of(2), sealKey(p.pair!, { number: this.key.number, position: tagged ? i : NO_TAG, key: this.key.bytes })))));
      if (people.length > 0) this.announce();
    }, REKEY_MS);
  }

  private left(number: number): void {
    const peer = this.states.get(number);
    this.states.delete(number);
    this.held.delete(number);
    if (!peer) return;
    if (peer.shown) this.o.onleft?.(peer);
    if (this.key.people.has(number)) this.rekey();
  }

  private arrived(peer: PeerState, packet: Uint8Array): void {
    const read = readHeader(packet);
    const key = read && peer.keys.get(read.header.key);
    if (read && !key && read.header.key > peer.newest && peer.early.length < MAX_HELD) return void peer.early.push(packet);
    if (!read || !key || !peer.pair) return void peer.stats.refused++;
    const { header } = read;
    let k = key.tracks.get(header.track);
    if (!k) {
      k = trackKey(key.key, peer.hello.id, header.track);
      // Anyone could name any track, but only its sender makes one that opens.
      if (key.tracks.size < 256) key.tracks.set(header.track, k);
    }
    const payload = openPacket(k, packet, key.position === NO_TAG ? undefined : { key: peer.pair.receive.tag, position: key.position });
    if (!payload || !peer.take(header)) return void peer.stats.refused++;
    peer.stats.packets++;
    peer.stats.bytes += packet.length;
    if (header.track === TRACKS_TRACK) return this.announced(peer, payload);
    const track = peer.tracks.find((t) => t.track === header.track);
    if (!track || track.delivery !== header.delivery) return;
    this.o.ondata?.(peer, track, { payload, header, packet });
  }

  private announced(peer: PeerState, payload: Uint8Array): void {
    let tracks: unknown;
    try {
      const m = parseJson(payload);
      tracks = isObject(m) ? m.tracks : undefined;
    } catch {
      return;
    }
    if (!Array.isArray(tracks) || tracks.length > 64) return;
    peer.tracks = tracks.filter((t): t is Track => isObject(t) && Number.isSafeInteger(t.track) && t.track !== TRACKS_TRACK && typeof t.kind === 'string' && ['datagram', 'group', 'reliable'].includes(t.delivery as string));
    this.o.ontracks?.(peer);
  }
}

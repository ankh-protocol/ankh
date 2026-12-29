// kinds/channel-message.md: an encrypted pipe between two programs over relays:
// each side's identity for it, the URI that pairs them, and what they send. And
// kinds/channel-request.md: what an app that shows a pairing URI asks for,
// left on the channel's relays, encrypted under the URI's secret. Nothing here
// talks to a relay: remote.ts does.

import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { createSigningKey, isIdentity, KEM_SEED_LENGTH, kemKeyPair, keySlot, ROOT_SEED_LENGTH, signer, type KemKeyPair, type RootSigner, type Signer } from './algs.ts';
import { AnkhError, b64u, canonical, concat, encodeSlot, fail, isObject, parseJson, timestamp, utf8 } from './codec.ts';
import { CHANNEL_MESSAGE_KIND, CHANNEL_REQUEST_KIND, ENCRYPTION_KEY_KIND, urlForm } from './kinds.ts';
import { createKeyRecord, createRecord, type AnkhRecord, type Body } from './record.ts';
import { box, padded, sealShared, unbox, unpadded, unsealShared } from './sealed.ts';

/** 13 §2.1: the longest message over a channel, in bytes. */
export const MAX_CHANNEL_MESSAGE_BYTES = 32_768;
/** kinds/channel-message.md: how long a message lasts, in milliseconds. */
export const CHANNEL_MESSAGE_MS = 10 * 60 * 1000;

/** 13 §2.1: a request, as signers' and channels' messages have it. */
export interface ChannelRequest {
  id: string;
  method: string;
  params: Record<string, unknown>;
}

function secretBytes(secret: string): Uint8Array {
  const bytes = b64u.decode(secret, 'secret');
  if (bytes.length !== 32) fail('invalid', 'secret: a pairing URI\'s is 32 bytes');
  return bytes;
}

const derived = (secret: string, what: 'locator' | 'key') =>
  hkdf(sha256, secretBytes(secret), undefined, utf8(`ankh/v1/channel/request/${what}`), 32);

/** kinds/channel-request.md: where the request of the pairing URI with this secret is. */
export function channelRequestLocator(secret: string): string {
  return b64u.encode(derived(secret, 'locator'));
}

const aadOf = (author: string, locator: string) => utf8(canonical({ author, locator }));

/** kinds/channel-request.md: a client's opening request, for whoever has its pairing URI. `salt` is for test vectors only. */
export function createChannelRequest(request: ChannelRequest, o: { author: string; signer: Signer; secret: string; published: string; expires: string; salt?: Uint8Array }): AnkhRecord {
  const locator = channelRequestLocator(o.secret);
  return createRecord({
    author: o.author,
    signer: o.signer,
    kind: CHANNEL_REQUEST_KIND,
    published: o.published,
    expires: o.expires,
    body: { locator, ciphertext: b64u.encode(box(derived(o.secret, 'key'), aadOf(o.author, locator), padded(request), o.salt)) },
  });
}

/**
 * kinds/channel-request.md: the request in a record found by a pairing URI,
 * whose identity and secret these are. The record is validated as any other
 * (02 §8), and its `expires` checked, by whoever calls this.
 */
export function openChannelRequest(e: AnkhRecord, identity: string, secret: string): ChannelRequest {
  if (e.kind !== CHANNEL_REQUEST_KIND) fail('invalid', 'not a channel request');
  if (e.author !== identity) fail('invalid', 'author: not the identity in the pairing URI');
  const locator = channelRequestLocator(secret);
  const path = 'body.ciphertext';
  const plaintext = e.body.locator === locator ? unbox(derived(secret, 'key'), aadOf(e.author, locator), b64u.decode(e.body.ciphertext, path)) : undefined;
  if (plaintext === undefined) return fail('invalid', `${path}: doesn't open with this pairing URI's secret`);
  const r = unpadded(plaintext, path);
  if (!isObject(r) || typeof r.id !== 'string' || typeof r.method !== 'string' || !isObject(r.params)) return fail('invalid', `${path}: holds no request`);
  return r as unknown as ChannelRequest;
}

// ---------------------------------------------------------------------------
// Pairing (kinds/channel-message.md#pairing)

/** A pairing URI's parts. */
export interface Pairing {
  /** What the client that shows it needs a service of. */
  protocol: string;
  /** The client's connection identity. */
  identity: string;
  relays: string[];
  secret: string;
}

/** 07 §1.1: a relay's base URL that a client may use: `https`, or `http` on loopback. */
export function isRelayUrl(x: unknown): x is string {
  if (typeof x !== 'string' || urlForm(x) !== x || x.endsWith('/')) return false;
  const u = new URL(x);
  if (u.username || u.password || x.includes('?') || x.includes('#')) return false;
  return u.protocol === 'https:' || (u.protocol === 'http:' && /^(127\.\d+\.\d+\.\d+|localhost|\[::1\])$/.test(u.hostname));
}

export function formatPairing({ protocol, identity, relays, secret }: Pairing): string {
  const parameters = [...relays.map((r) => `relay=${encodeSlot(r)}`), `secret=${secret}`];
  return `ankh+${protocol}:${identity}?${parameters.join('&')}`;
}

/** In any encoding, as what a link passes through may write it anew. */
function percentDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return fail('invalid', 'the pairing link isn\'t percent-encoded');
  }
}

/** The parts of a pairing URI. Throws `invalid:` for anything else. */
export function parsePairing(uri: string): Pairing {
  const m = /^ankh\+([a-z0-9-]+):([^?]+)\?(.*)$/s.exec(uri.trim());
  if (!m) return fail('invalid', 'not a pairing link: one starts with ankh+');
  const [, protocol, identity, search] = m as unknown as [string, string, string, string];
  if (!isIdentity(identity)) fail('invalid', 'the pairing link names no identity');
  const values = (name: string) =>
    search.split('&').flatMap((p) => (p.startsWith(`${name}=`) ? [percentDecode(p.slice(name.length + 1))] : []));
  const relays = [...new Set(values('relay'))];
  if (relays.length === 0 || !relays.every(isRelayUrl)) fail('invalid', 'the pairing link has no relay, or one that isn\'t a base URL');
  const secret = values('secret')[0] ?? fail('invalid', 'the pairing link has no secret');
  secretBytes(secret);
  return { protocol, identity, relays, secret };
}

/** A pairing URI's secret. */
export const createPairingSecret = () => b64u.encode(randomBytes(32));

// ---------------------------------------------------------------------------
// Connection identities (kinds/channel-message.md#connection-identities)

/** One side's identity for one channel, as it's kept: the seeds of its root and encryption key and its private signing key, in base64url, and the records it publishes. */
export interface Connection {
  root: string;
  signing: string;
  encryption: string;
  keyRecord: AnkhRecord;
  encryptionKeyRecord: AnkhRecord;
}

/** A connection's keys. */
export interface ConnectionKeys {
  identity: string;
  root: RootSigner;
  signer: Signer;
  kem: KemKeyPair;
}

export function connectionKeys(c: ConnectionSeeds): ConnectionKeys {
  const root = signer('slh128s', b64u.decode(c.root));
  return { identity: root.identity, root, signer: signer('falcon512', b64u.decode(c.signing)), kem: kemKeyPair(b64u.decode(c.encryption)) };
}

/** A record of an encryption key (06 §1), signed by the root. */
export function createEncryptionKeyRecord(root: RootSigner, key: string, updated: string, work?: number): AnkhRecord {
  return createRecord({ author: root.identity, signer: root, kind: ENCRYPTION_KEY_KIND, slot: keySlot(root.identity, key), updated, work, body: { publicKey: key } });
}

/** The seeds of a connection, which its records are made from. */
export type ConnectionSeeds = Pick<Connection, 'root' | 'signing' | 'encryption'>;

export const createConnectionSeeds = (): ConnectionSeeds => ({ root: b64u.encode(randomBytes(ROOT_SEED_LENGTH)), signing: b64u.encode(createSigningKey()), encryption: b64u.encode(randomBytes(KEM_SEED_LENGTH)) });

/** One of the records that a connection publishes. */
export interface ConnectionRecordOf {
  seeds: ConnectionSeeds;
  which: 'keyRecord' | 'encryptionKeyRecord';
  updated: string;
  /** Bits of work to give it (02 §7). */
  work?: number;
}

/** Makes one of a connection's records. It takes a second or more, as its root signs. `sign: false` leaves out the signature, to see what work it needs. */
export function createConnectionRecord({ seeds, which, updated, work }: ConnectionRecordOf, { sign = true } = {}): AnkhRecord {
  const { root, signer: { key }, kem } = connectionKeys(seeds);
  const by = sign ? root : { ...root, sign: () => '' };
  return which === 'keyRecord' ? createKeyRecord({ root: by, key, updated, work }) : createEncryptionKeyRecord(by, kem.key, updated, work);
}

/** A new identity, for one channel alone. It takes seconds, as its root signs twice. */
export function createConnection(now: number): Connection {
  const seeds = createConnectionSeeds();
  const updated = timestamp(now);
  return { ...seeds, keyRecord: createConnectionRecord({ seeds, which: 'keyRecord', updated }), encryptionKeyRecord: createConnectionRecord({ seeds, which: 'encryptionKeyRecord', updated }) };
}

// ---------------------------------------------------------------------------
// What goes over a channel (kinds/channel-message.md#encryption)

/** A channel as one side keeps it, as JSON. */
export interface ChannelState {
  role: 'client' | 'service';
  me: Connection;
  relays: string[];
  /** The other side's connection identity, once it's known. */
  them?: string;
  /** The other side's encryption key, once it's fetched. */
  theirKey?: string;
  /** This side's last sealed message: its shared secret, when it expires, and whether the other side has been heard from since. */
  sent?: { ss: string; expires: string; heard?: true };
  /** The other side's last sealed message: its shared secret, and when it was made. */
  received?: { ss: string; at: string };
}

const CHANNEL_CONTEXT = 'ankh/v1/channel';

/** Encrypts and decrypts one side of a channel, and keeps `state` up to date. */
export class Channel {
  readonly state: ChannelState;
  readonly keys: ConnectionKeys;
  /** Boxes that came before the sealed message they need. */
  private held: AnkhRecord[] = [];

  constructor(state: ChannelState, keys: ConnectionKeys = connectionKeys(state.me)) {
    this.state = state;
    this.keys = keys;
  }

  /** Each side's half of the session key. */
  private half(of: 'client' | 'service'): Uint8Array | undefined {
    const { role, sent, received } = this.state;
    if (!sent || !received) return undefined;
    const [client, service] = role === 'client' ? [sent, received] : [received, sent];
    const k = hkdf(sha256, concat(b64u.decode(client.ss), b64u.decode(service.ss)), undefined, utf8('ankh/v1/channel/session'), 64);
    return of === 'client' ? k.slice(0, 32) : k.slice(32);
  }

  /** The record that carries a message. It's sealed if it's this side's first, or if the last sealed one expired unanswered. `random` and `salt` are for test vectors only. */
  send(message: unknown, now: number, o: { random?: Uint8Array; salt?: Uint8Array } = {}): AnkhRecord {
    const m = utf8(JSON.stringify(message));
    if (m.length > MAX_CHANNEL_MESSAGE_BYTES) fail('invalid', `a message over a channel is at most ${MAX_CHANNEL_MESSAGE_BYTES} bytes`);
    // The other side ignores what 05 §1 doesn't allow, so it's refused here, where it can be told.
    parseJson(m);
    const { state, keys } = this;
    const [author, to] = [keys.identity, state.them ?? fail('invalid', 'the other side isn\'t known yet')];
    const [published, expires] = [timestamp(now), timestamp(now + CHANNEL_MESSAGE_MS)];
    const { sent } = state;
    let body: Body;
    if (!sent || (!sent.heard && sent.expires <= published)) {
      const ek = state.theirKey ?? fail('invalid', 'the other side\'s encryption key isn\'t known yet');
      const key = keySlot(to, ek);
      const { bytes, ss } = sealShared(ek, CHANNEL_CONTEXT, utf8(canonical({ author, key, to })), m, o.random);
      state.sent = { ss: b64u.encode(ss), expires };
      body = { to, key, ciphertext: b64u.encode(bytes) };
    } else {
      const k = this.half(state.role) ?? fail('unavailable', 'the other side hasn\'t answered yet');
      body = { to, ciphertext: b64u.encode(box(k, utf8(canonical({ author, to })), m, o.salt)) };
    }
    return createRecord({ author, signer: keys.signer, kind: CHANNEL_MESSAGE_KIND, published, expires, body });
  }

  /**
   * The messages that a record brings: none if it isn't for this side or
   * won't open, and more than one if others waited for it. The record is
   * validated as any other (02 §8), and its `expires` checked, by whoever
   * calls this. Until `them` is known, a sealed message may be from anyone:
   * `accept` says whether it's from the other side, which it then is.
   */
  receive(e: AnkhRecord, accept: (message: unknown) => boolean = () => false): unknown[] {
    const { state, keys } = this;
    const { author } = e;
    const { to, key, ciphertext } = e.body as { to: string; key?: string; ciphertext: string };
    if (e.kind !== CHANNEL_MESSAGE_KIND || to !== keys.identity || (state.them !== undefined && author !== state.them)) return [];
    if (key === undefined) {
      const message = this.unboxed(e);
      if (message === undefined && !this.held.some((x) => x.id === e.id)) this.held = [...this.held, e].slice(-32);
      return message === undefined ? [] : [message];
    }
    // The last sealed one counts, so one from before that comes again changes nothing.
    if (key !== keySlot(to, keys.kem.key) || (state.received && e.published <= state.received.at)) return [];
    const opened = quietly(() => unsealShared(keys.kem.secretKey, CHANNEL_CONTEXT, utf8(canonical({ author, key, to })), b64u.decode(ciphertext)));
    const message = opened && parsed(opened.m);
    if (!opened || message === undefined || (state.them === undefined && !accept(message))) return [];
    state.them = author;
    state.received = { ss: b64u.encode(opened.ss), at: e.published };
    if (state.sent) state.sent.heard = true;
    const held = this.held;
    this.held = [];
    return [message, ...held.flatMap((x) => this.receive(x))];
  }

  private unboxed(e: AnkhRecord): unknown {
    const k = this.half(this.state.role === 'client' ? 'service' : 'client');
    if (!k) return undefined;
    const { to, ciphertext } = e.body as { to: string; ciphertext: string };
    const m = quietly(() => unbox(k, utf8(canonical({ author: e.author, to })), b64u.decode(ciphertext)));
    if (m) this.state.sent!.heard = true;
    return m && parsed(m);
  }
}

/** What `f` gives, or undefined if it's of a form this version can't open. */
function quietly<T>(f: () => T): T | undefined {
  try {
    return f();
  } catch (e) {
    if (e instanceof AnkhError) return undefined;
    throw e;
  }
}

/** A message's JSON, or undefined if it's none that 05 §1 allows. */
function parsed(m: Uint8Array): unknown {
  try {
    return parseJson(m);
  } catch {
    return undefined;
  }
}

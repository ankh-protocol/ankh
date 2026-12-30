// Live channels, a prototype (live/README.md): the keys. A channel has a secret,
// each two of its participants a pair of keys, and each participant a key for
// what they send, which they give to the others under those.

import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { mlkem768, parseKey } from '../algs.ts';
import { b64u, canonical, cidBytes, concat, H, readVarint, utf8, varint } from '../codec.ts';
import { kindOf, type Definition } from '../kinds.ts';
import type { AnkhRecord } from '../record.ts';
import { box, unbox } from '../sealed.ts';
import { encodeHeader, PACKET_TAG, PERSON_TAG, readHeader, type Header } from './packet.ts';

const ZERO = Uint8Array.of(0);
const derive = (ikm: Uint8Array, name: string, length = 32, ...info: Uint8Array[]) => hkdf(sha256, ikm, undefined, concat(utf8(`ankh/v1/live/${name}`), ZERO, ...info), length);

/** Who someone is, for one session: the one thing they sign. */
export const LIVE_HELLO_DEFINITION: Definition = {
  name: 'live-hello',
  publish: 'refuse',
  expires: 'forbidden',
  scope: ['body.channel'],
  body: {
    type: 'object',
    fields: {
      channel: { type: 'string', pattern: '[A-Za-z0-9_\\-]{43}' },
      encryptionKey: { type: 'key', role: ['encryption'] },
    },
    required: ['channel', 'encryptionKey'],
  },
};
export const LIVE_HELLO_KIND = kindOf(LIVE_HELLO_DEFINITION);

/** A new channel's secret. Whoever has it can join. */
export const createChannelSecret = (): string => b64u.encode(randomBytes(32));

/** Where a channel is, which the relay knows, and the key of its hellos, which it doesn't. */
export function channelOf(secret: string): { locator: string; key: Uint8Array } {
  const ikm = b64u.decode(secret, 'secret');
  return { locator: b64u.encode(derive(ikm, 'locator')), key: derive(ikm, 'channel') };
}

/** What's in a box, or undefined: also for a type of ciphertext this version doesn't have, as anyone may send anything. */
function opened(key: Uint8Array, aad: Uint8Array, sealed: Uint8Array): Uint8Array | undefined {
  try {
    return unbox(key, aad, sealed);
  } catch {
    return undefined;
  }
}

const HELLO_AAD = utf8('ankh/v1/live/hello');
export const sealHello = (channelKey: Uint8Array, hello: AnkhRecord): Uint8Array => box(channelKey, HELLO_AAD, utf8(canonical(hello)));
/** The bytes of a hello, still to be parsed and checked, or undefined if it isn't of this channel. */
export const openHello = (channelKey: Uint8Array, sealed: Uint8Array): Uint8Array | undefined => opened(channelKey, HELLO_AAD, sealed);

/** A secret for the owner of an encryption key, and what tells it to them. */
export function encapsulate(encryptionKey: string): { ciphertext: Uint8Array; secret: Uint8Array } {
  const { cipherText, sharedSecret } = mlkem768.encapsulate(parseKey(encryptionKey, 'encryption').publicKey);
  return { ciphertext: cipherText, secret: sharedSecret };
}

/** One side of a pair: its hello, and the secret it made for the other. */
export interface Side {
  hello: string;
  secret: Uint8Array;
  ciphertext: Uint8Array;
}

/** The keys of two participants, as one of them has them. */
export interface PairKeys {
  /** For what is sent to the other: boxes, and tags. */
  send: { box: Uint8Array; tag: Uint8Array };
  receive: { box: Uint8Array; tag: Uint8Array };
}

/**
 * Each made a secret for the key in the other's hello, and it takes both. So
 * whoever has these has the private keys of one of the two hellos, and only
 * showing someone's hello gives nothing.
 */
export function pairKeys(mine: Side, theirs: Side): PairKeys {
  const [first, second] = mine.hello < theirs.hello ? [mine, theirs] : [theirs, mine];
  const keys = derive(concat(first.secret, second.secret), 'pair', 128, cidBytes(first.hello), cidBytes(second.hello), H(concat(first.ciphertext, second.ciphertext)));
  const of = (i: number) => ({ box: keys.slice(i * 64, i * 64 + 32), tag: keys.slice(i * 64 + 32, i * 64 + 64) });
  return mine === first ? { send: of(0), receive: of(1) } : { send: of(1), receive: of(0) };
}

/** Of a key whose packets have no tags for one person. */
export const NO_TAG = 255;

/** A sender's key, as they give it to one other. */
export interface SenderKey {
  number: number;
  /** Which of the tags after its packets is for whoever gets this, or `NO_TAG`. */
  position: number;
  key: Uint8Array;
}

const KEY_AAD = utf8('ankh/v1/live/key');
export const sealKey = (pair: PairKeys, k: SenderKey): Uint8Array => box(pair.send.box, KEY_AAD, concat(varint(k.number), Uint8Array.of(k.position), k.key));

export function openKey(pair: PairKeys, sealed: Uint8Array): SenderKey | undefined {
  const m = opened(pair.receive.box, KEY_AAD, sealed);
  const number = m && readVarint(m, 0);
  if (!number || m.length !== number.next + 33) return undefined;
  return { number: number.n, position: m[number.next]!, key: m.slice(number.next + 1) };
}

/** The key of one track, of a sender's key. */
export const trackKey = (senderKey: Uint8Array, hello: string, track: number): Uint8Array => derive(senderKey, 'track', 32, cidBytes(hello), varint(track));

/** A packet's nonce: its group and sequence, which no other has under the same key. */
function nonceOf({ group, sequence }: Header): Uint8Array {
  const nonce = new Uint8Array(12);
  const view = new DataView(nonce.buffer);
  view.setBigUint64(0, BigInt(group));
  view.setUint32(8, sequence);
  return nonce;
}

const personTag = (key: Uint8Array, packet: Uint8Array) => hmac(sha256, key, packet).subarray(0, PERSON_TAG);

/** A packet: its header, what it holds, encrypted, and a tag for each of `tagKeys`, in order. */
export function sealPacket(key: Uint8Array, h: Omit<Header, 'tags'>, payload: Uint8Array, tagKeys: readonly Uint8Array[]): Uint8Array {
  const header = { ...h, tags: tagKeys.length };
  const head = encodeHeader(header);
  const packet = concat(head, chacha20poly1305(key, nonceOf(header), head).encrypt(payload));
  return tagKeys.length === 0 ? packet : concat(packet, ...tagKeys.map((k) => personTag(k, packet)));
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  let different = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) different |= a[i]! ^ (b[i] ?? 0);
  return different === 0;
}

/** What a packet holds, or undefined if it isn't by who it should be. `tag` says that it must have one for whoever reads it, and where. */
export function openPacket(key: Uint8Array, packet: Uint8Array, tag?: { key: Uint8Array; position: number }): Uint8Array | undefined {
  const read = readHeader(packet);
  if (!read) return undefined;
  const { header, length } = read;
  const end = packet.length - header.tags * PERSON_TAG;
  if (end < length + PACKET_TAG) return undefined;
  const body = packet.subarray(0, end);
  if (tag) {
    if (tag.position >= header.tags) return undefined;
    const at = end + tag.position * PERSON_TAG;
    if (!sameBytes(personTag(tag.key, body), packet.subarray(at, at + PERSON_TAG))) return undefined;
  }
  try {
    return chacha20poly1305(key, nonceOf(header), body.subarray(0, length)).decrypt(body.subarray(length));
  } catch {
    return undefined;
  }
}

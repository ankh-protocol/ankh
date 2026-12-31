// Live channels (15): the keys (15 §4) and what's under them (15 §5). A channel
// has a secret, each two of its participants a pair of keys, and each
// participant a key for what they send to several, which they give to the
// others under those.

import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { mlkem768, parseKey } from '../algs.ts';
import { b64u, canonical, cidBytes, concat, H, readVarint, utf8, varint } from '../codec.ts';
import type { AnkhRecord } from '../record.ts';
import { box, unbox } from '../sealed.ts';

const ZERO = Uint8Array.of(0);
const derive = (ikm: Uint8Array, name: string, length = 32, ...info: Uint8Array[]) => hkdf(sha256, ikm, undefined, concat(utf8(`ankh/v1/live/${name}`), ZERO, ...info), length);

/** A new channel's secret. Whoever has it can join. */
export const createChannelSecret = (): string => b64u.encode(randomBytes(32));

/** Where a channel is, which the relay knows, and the key of its hellos, which it doesn't. */
export function channelOf(secret: string): { locator: string; key: Uint8Array } {
  const ikm = b64u.decode(secret, 'secret');
  return { locator: b64u.encode(derive(ikm, 'locator')), key: derive(ikm, 'channel') };
}

const HELLO_AAD = utf8('ankh/v1/live/hello');
export const sealHello = (channelKey: Uint8Array, hello: AnkhRecord, salt?: Uint8Array): Uint8Array => box(channelKey, HELLO_AAD, utf8(canonical(hello)), salt);

/** The bytes of a hello, still to be parsed and checked, or undefined if it isn't of this channel. */
export function openHello(channelKey: Uint8Array, sealed: Uint8Array): Uint8Array | undefined {
  try {
    return unbox(channelKey, HELLO_AAD, sealed);
  } catch {
    // Of a type of ciphertext that this version doesn't have, as anyone may send anything.
    return undefined;
  }
}

/** A secret for the owner of an encryption key, and what tells it to them. `random` is only for test vectors. */
export function encapsulate(encryptionKey: string, random?: Uint8Array): { ciphertext: Uint8Array; secret: Uint8Array } {
  const { cipherText, sharedSecret } = mlkem768.encapsulate(parseKey(encryptionKey, 'encryption').publicKey, random);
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
  send: Uint8Array;
  receive: Uint8Array;
}

/**
 * Each made a secret for the key in the other's hello, and it takes both. So
 * whoever has these has the private keys of one of the two hellos, and only
 * showing someone's hello gives nothing.
 */
export function pairKeys(mine: Side, theirs: Side): PairKeys {
  const [first, second] = mine.hello < theirs.hello ? [mine, theirs] : [theirs, mine];
  const keys = derive(concat(first.secret, second.secret), 'pair', 64, cidBytes(first.hello), cidBytes(second.hello), H(concat(first.ciphertext, second.ciphertext)));
  const [ofFirst, ofSecond] = [keys.slice(0, 32), keys.slice(32)];
  return mine === first ? { send: ofFirst, receive: ofSecond } : { send: ofSecond, receive: ofFirst };
}

/** The key that someone's messages to several are under. It's bound to who they are, so that nobody can give it out as theirs. */
export const senderKeyOf = (secret: Uint8Array, hello: string): Uint8Array => derive(secret, 'sender', 32, cidBytes(hello));

/** What's in a message that gives someone a sender key: its number, and the secret it's made from. */
export const encodeSenderKey = (number: number, secret: Uint8Array): Uint8Array => concat(varint(number), secret);

export function readSenderKey(bytes: Uint8Array): { number: number; secret: Uint8Array } | undefined {
  const number = readVarint(bytes, 0);
  if (!number || number.n < 1 || !Number.isSafeInteger(number.n) || bytes.length !== number.next + 32) return undefined;
  return { number: number.n, secret: bytes.slice(number.next) };
}

/** The number that a message under the key of two has for its key. */
export const PAIR = 0;
/** What counts as the lane of what may be lost. */
const NO_LANE = 255;

/** Which message it is of all under its key: no two have the same. */
export interface Place {
  /** None for what may be lost. */
  lane?: number;
  sequence: number;
}

function nonceOf({ lane = NO_LANE, sequence }: Place): Uint8Array {
  const nonce = new Uint8Array(12);
  const view = new DataView(nonce.buffer);
  view.setUint32(0, lane);
  view.setBigUint64(4, BigInt(sequence));
  return nonce;
}

/** A message under a key, whose number is `PAIR` for that of two. */
export function seal(key: Uint8Array, number: number, place: Place, data: Uint8Array): Uint8Array {
  return concat(varint(number), varint(place.sequence), chacha20poly1305(key, nonceOf(place)).encrypt(data));
}

/** What a sealed message says of itself, before it's opened. */
export function readSealed(sealed: Uint8Array): { number: number; sequence: number; body: Uint8Array } | undefined {
  const number = readVarint(sealed, 0);
  const sequence = number && readVarint(sealed, number.next);
  if (!sequence || !Number.isSafeInteger(number.n) || !Number.isSafeInteger(sequence.n)) return undefined;
  return { number: number.n, sequence: sequence.n, body: sealed.subarray(sequence.next) };
}

/** What a message holds, or undefined if it isn't one under this key, at this place. */
export function open(key: Uint8Array, place: Place, body: Uint8Array): Uint8Array | undefined {
  try {
    return chacha20poly1305(key, nonceOf(place)).decrypt(body);
  } catch {
    return undefined;
  }
}

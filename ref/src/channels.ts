// kinds/channel-request.md and kinds/channel-message.md: pairing requests and
// encrypted messages between two programs on a channel.

import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { keySlot, type Signer } from './algs.ts';
import { b64u, canonical, concat, fail, isObject, utf8 } from './codec.ts';
import { CHANNEL_MESSAGE_KIND, CHANNEL_REQUEST_KIND } from './kinds.ts';
import { createRecord, type AnkhRecord } from './record.ts';
import { box, padded, sealWithSecret, unbox, unpadded, unsealWithSecret } from './sealed.ts';

/** 13 §2.1: a request, as signers' and channels' messages have it. */
export interface ChannelRequest {
  id: string;
  method: string;
  params: Record<string, unknown>;
}

const CHANNEL_CONTEXT = 'ankh/v1/channel';
const CHANNEL_SESSION_INFO = 'ankh/v1/channel/session';

const derived = (secret: string, what: 'locator' | 'key') => {
  const ikm = b64u.decode(secret, 'secret');
  if (ikm.length !== 32) fail('invalid', 'secret: a pairing URI\'s is 32 bytes');
  return hkdf(sha256, ikm, undefined, utf8(`ankh/v1/channel/request/${what}`), 32);
};

/** kinds/channel-request.md: where the request of the pairing URI with this secret is. */
export function channelRequestLocator(secret: string): string {
  return b64u.encode(derived(secret, 'locator'));
}

const aadOf = (author: string, locator: string) => utf8(canonical({ author, locator }));
const messageAad = (author: string, to: string, key?: string) => utf8(canonical(key === undefined ? { author, to } : { author, key, to }));

function parseMessage(plaintext: Uint8Array, path: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(plaintext));
  } catch {
    fail('invalid', `${path}: holds no UTF-8 JSON`);
  }
  if (!isObject(value)) fail('invalid', `${path}: holds no JSON object`);
  canonical(value);
  return value;
}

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

/** kinds/channel-message.md#encryption: each side's first message, sealed to the other's encryption key. `random` is for test vectors only. */
export function sealChannelMessage(
  message: Record<string, unknown>,
  o: { author: string; signer: Signer; to: string; ek: string; published: string; expires: string; random?: Uint8Array },
): { record: AnkhRecord; secret: Uint8Array } {
  const key = keySlot(o.to, o.ek);
  const { ciphertext, secret } = sealWithSecret(o.ek, CHANNEL_CONTEXT, messageAad(o.author, o.to, key), utf8(canonical(message)), o.random);
  const record = createRecord({
    author: o.author,
    signer: o.signer,
    kind: CHANNEL_MESSAGE_KIND,
    published: o.published,
    expires: o.expires,
    body: { to: o.to, key, ciphertext: b64u.encode(ciphertext) },
  });
  return { record, secret };
}

/**
 * kinds/channel-message.md#encryption: open a side's first (sealed) message,
 * returning its JSON message and ML-KEM shared secret. Validate the record as
 * any other (02 §8), and check `expires`, before trusting what it holds.
 */
export function openChannelSeal(
  e: AnkhRecord,
  o: { identity: string; key: string; decapsulationKey: Uint8Array; author?: string },
): { message: Record<string, unknown>; secret: Uint8Array } {
  if (e.kind !== CHANNEL_MESSAGE_KIND) fail('invalid', 'not a channel message');
  if (e.body.to !== o.identity) fail('invalid', 'body.to: not for this connection identity');
  if (o.author !== undefined && e.author !== o.author) fail('invalid', 'author: not the other side\'s connection identity');
  if (typeof e.body.key !== 'string' || e.body.key !== o.key) fail('invalid', 'body.key: not sealed to this encryption key');
  const path = 'body.ciphertext';
  const opened = unsealWithSecret(o.decapsulationKey, CHANNEL_CONTEXT, messageAad(e.author, o.identity, o.key), b64u.decode(e.body.ciphertext, path));
  if (opened === undefined) fail('invalid', `${path}: doesn't open as a first message from this author to this key`);
  return { message: parseMessage(opened.plaintext, path), secret: opened.secret };
}

/** kinds/channel-message.md#encryption: the two halves of a channel's session key, from each side's first message's shared secret. */
export function channelSessionKeys(clientSecret: Uint8Array, serviceSecret: Uint8Array): { client: Uint8Array; service: Uint8Array } {
  if (clientSecret.length !== 32 || serviceSecret.length !== 32) fail('invalid', 'shared secrets are 32 bytes each');
  const out = hkdf(sha256, concat(clientSecret, serviceSecret), undefined, utf8(CHANNEL_SESSION_INFO), 64);
  return { client: out.slice(0, 32), service: out.slice(32) };
}

/** kinds/channel-message.md#encryption: a later channel message, boxed with the sender's half of the session key. `salt` is for test vectors only. */
export function boxChannelMessage(
  message: Record<string, unknown>,
  o: { author: string; signer: Signer; to: string; key: Uint8Array; published: string; expires: string; salt?: Uint8Array },
): AnkhRecord {
  if (o.key.length !== 32) fail('invalid', 'session key is 32 bytes');
  return createRecord({
    author: o.author,
    signer: o.signer,
    kind: CHANNEL_MESSAGE_KIND,
    published: o.published,
    expires: o.expires,
    body: { to: o.to, ciphertext: b64u.encode(box(o.key, messageAad(o.author, o.to), utf8(canonical(message)), o.salt)) },
  });
}

/**
 * kinds/channel-message.md#encryption: open a later (boxed) channel message
 * with the sender's half of the session key. Validate the record as any other
 * (02 §8), and check `expires`, before trusting what it holds.
 */
export function openChannelBox(
  e: AnkhRecord,
  o: { identity: string; key: Uint8Array; author?: string },
): Record<string, unknown> {
  if (e.kind !== CHANNEL_MESSAGE_KIND) fail('invalid', 'not a channel message');
  if (e.body.to !== o.identity) fail('invalid', 'body.to: not for this connection identity');
  if (o.author !== undefined && e.author !== o.author) fail('invalid', 'author: not the other side\'s connection identity');
  if (e.body.key !== undefined) fail('invalid', 'body.key: a boxed message has no key');
  if (o.key.length !== 32) fail('invalid', 'session key is 32 bytes');
  const path = 'body.ciphertext';
  const plaintext = unbox(o.key, messageAad(e.author, o.identity), b64u.decode(e.body.ciphertext, path));
  if (plaintext === undefined) fail('invalid', `${path}: doesn't open with this session key for this author`);
  return parseMessage(plaintext, path);
}

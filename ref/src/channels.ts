// kinds/channel-request.md: what an app that shows a pairing URI asks for,
// left on the channel's relays, encrypted under the URI's secret.

import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import type { Signer } from './algs.ts';
import { b64u, canonical, fail, isObject, utf8 } from './codec.ts';
import { CHANNEL_REQUEST_KIND } from './kinds.ts';
import { createRecord, type AnkhRecord } from './record.ts';
import { box, padded, unbox, unpadded } from './sealed.ts';

/** 12 §2.1: a request, as signers' and channels' messages have it. */
export interface ChannelRequest {
  id: string;
  method: string;
  params: Record<string, unknown>;
}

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

/** kinds/channel-request.md: a client's opening request, for whoever has its pairing URI. `nonce` is for test vectors only. */
export function createChannelRequest(request: ChannelRequest, o: { author: string; signer: Signer; secret: string; published: string; expires: string; nonce?: Uint8Array }): AnkhRecord {
  const locator = channelRequestLocator(o.secret);
  return createRecord({
    author: o.author,
    signer: o.signer,
    kind: CHANNEL_REQUEST_KIND,
    published: o.published,
    expires: o.expires,
    body: { locator, ciphertext: b64u.encode(box(derived(o.secret, 'key'), aadOf(o.author, locator), padded(request), o.nonce)) },
  });
}

/**
 * kinds/channel-request.md: the request in a record found by a pairing URI,
 * whose identity and secret these are. The record is validated as any other
 * (01 §8), and its `expires` checked, by whoever calls this.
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

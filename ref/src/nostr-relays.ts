// 07 §5.2: relays that are on Nostr too, at the same URL, and how each side's
// document says so: `nostr` in `/info`, and `ankh` in NIP-11's.

import { isObject } from './codec.ts';
import { isRelayUrl } from './connections.ts';

/** The Nostr URL of the relay at a base URL, if its `/info` says that it's on Nostr. */
export function nostrRelayOf(base: string, info: unknown): string | undefined {
  return isRelayUrl(base) && isObject(info) && isObject(info.nostr) ? base.replace(/^http/, 'ws') : undefined;
}

/**
 * The base URL of the Ankh relay at a Nostr relay's URL, if its NIP-11 document
 * says that there's one. It's only a hint: `/info` there is what counts.
 */
export function ankhRelayOf(url: string, nip11: unknown): string | undefined {
  if (!isObject(nip11) || !isObject(nip11.ankh) || !/^wss?:\/\//i.test(url) || !URL.canParse(url)) return undefined;
  // People and apps write Nostr URLs in many forms, and a base URL has one.
  const base = new URL(url.replace(/^ws/i, 'http')).href.replace(/\/$/, '');
  return isRelayUrl(base) ? base : undefined;
}

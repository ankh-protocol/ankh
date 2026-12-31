// Which addresses a server may connect to when someone else says where: those on
// the internet, and none on its own network (11 §6, 13 §6, 14 §4).

import { lookup } from 'node:dns';
import { BlockList, isIP, type LookupFunction } from 'node:net';

const PRIVATE = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) PRIVATE.addSubnet(net, bits, 'ipv4');
// Of IPv6, only what's assigned for the internet is let in: 2000::/3, but for what holds an IPv4 address (6to4 and Teredo).
const GLOBAL6 = new BlockList();
GLOBAL6.addSubnet('2000::', 3, 'ipv6');
for (const [net, bits] of [['2001::', 32], ['2002::', 16]] as const) PRIVATE.addSubnet(net, bits, 'ipv6');

/** Is this an address on the internet, not a private or loopback one? */
export function isPublicAddress(address: string): boolean {
  const v = isIP(address);
  if (v === 4) return !PRIVATE.check(address, 'ipv4');
  return v === 6 && GLOBAL6.check(address, 'ipv6') && !PRIVATE.check(address, 'ipv6');
}

/** Is a URL's host an address that isn't public? It's connected to without looking it up, so `publicLookup` never sees it. */
export function namesPrivateAddress(url: URL): boolean {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  return isIP(host) !== 0 && !isPublicAddress(host);
}

export class NotPublic extends Error {}

/** Resolves a name to connect to, refusing it if any of its addresses isn't public: what's checked is what's connected to. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (err, found) => {
    if (err) return callback(err, '', 0);
    if (found.length === 0 || !found.every((a) => isPublicAddress(a.address))) return callback(new NotPublic(`${hostname} isn't on the internet`), '', 0);
    if (options.all) callback(null, found);
    else callback(null, found[0]!.address, found[0]!.family);
  });
};

/** A relay's URL in its one form (07 §1.1). */
export function relayUrl(s: string): string {
  const { origin, href } = new URL(s);
  if (href !== `${origin}/`) throw new Error(`a relay's URL ends with its host, and where its endpoints are is its path: ${s}`);
  return href;
}

// Measures what proof of work costs (04 §1.3; rationale, "Proof of work on
// the id"): tries per second hashing from SHA-256's saved state, in pure
// JavaScript (@noble/hashes, as a browser runs it) and in Node's native
// SHA-256, against rehashing the whole record each try; how many bytes each
// try hashes with `nonce` where it sorts and with a member that would sort
// last; and the time for 16, 20 and 24 bits next to a Falcon signature.
//
//   node scripts/measure-work.ts

import { createHash } from 'node:crypto';
import { sha256 } from '@noble/hashes/sha2.js';
import { CONTEXT, signer } from '../src/algs.ts';
import { canonical, cidOf, utf8 } from '../src/codec.ts';
import { formatAddress } from '../src/address.ts';
import { at, K, makeIdentity } from '../test/helpers.ts';

const ivy = makeIdentity('measure/ivy');

/** A comment on a post, as 04 §1 shows it, at a random slot, without id and sig. */
function post(content: string): Record<string, unknown> {
  const to = formatAddress(ivy.identity, K.post, 'nhtbebcwhozq4');
  return {
    author: ivy.identity,
    key: ivy.signing(0).id,
    kind: K.comment,
    published: at(1),
    updated: at(1),
    slot: 'p6yqcueapkm3x',
    body: { content, topics: ['quantum'], parent: to, ancestors: [to], depth: 1, refs: [{ uri: to, id: cidOf({ x: 1 }) }] },
  };
}

/** The canonical form split around a member's value, as `mine` does for `nonce`. */
function split(fields: Record<string, unknown>, member: string): { prefix: Uint8Array; suffix: Uint8Array } {
  const c = canonical({ ...fields, [member]: 0 });
  const marker = `"${member}":`;
  const i = c.lastIndexOf(marker) + marker.length;
  return { prefix: utf8(c.slice(0, i)), suffix: utf8(c.slice(i + 1)) };
}

/** SHA-256 compressions per try: the bytes after the last whole block of the prefix, the nonce's digits, the suffix and padding. */
function blocksPerTry(prefix: Uint8Array, suffix: Uint8Array, digits = 7): number {
  return Math.ceil(((prefix.length % 64) + digits + suffix.length + 9) / 64);
}

function rate(f: (n: number) => void, ms = 1500): number {
  for (let n = 0; n < 2000; n++) f(n); // warm up
  let n = 0;
  const start = performance.now();
  let now = start;
  while (now - start < ms) {
    for (let i = 0; i < 1000; i++) f(1_000_000 + n++);
    now = performance.now();
  }
  return (n / (now - start)) * 1000;
}

function measure(name: string, fields: Record<string, unknown>) {
  const full = utf8(canonical({ ...fields, nonce: 0 }));
  const { prefix, suffix } = split(fields, 'nonce');
  const last = split(fields, 'zz');
  const noble = sha256.create().update(prefix);
  const native = createHash('sha256').update(prefix);
  const nobleLast = sha256.create().update(last.prefix);
  const rates = {
    'noble, whole record': rate((n) => sha256(utf8(canonical({ ...fields, nonce: n })))),
    'noble, from saved state': rate((n) => noble.clone().update(utf8(String(n))).update(suffix).digest()),
    'noble, member sorting last': rate((n) => nobleLast.clone().update(utf8(String(n))).update(last.suffix).digest()),
    'native, from saved state': rate((n) => native.copy().update(String(n)).update(suffix).digest()),
  };
  console.log(`\n${name}: ${full.length} bytes`);
  console.log(`  per try: ${blocksPerTry(prefix, suffix)} blocks with nonce where it sorts (${suffix.length} bytes after it), ${blocksPerTry(last.prefix, last.suffix)} with a member sorting last`);
  for (const [k, v] of Object.entries(rates)) {
    const t = (bits: number) => (2 ** bits / v).toFixed(bits < 20 ? 2 : 1).padStart(6) + ' s';
    console.log(`  ${k.padEnd(26)} ${Math.round(v).toLocaleString('en').padStart(11)} tries/s   16 bits ${t(16)}   20 bits ${t(20)}   24 bits ${t(24)}`);
  }
}

measure('a short post', post('Falcon signatures are 666 bytes. Worth it.'));
measure('a post of 10,000 characters', post('x'.repeat(10_000)));

const falcon = signer('falcon512');
const id = cidOf(post('x'));
const signs = rate(() => falcon.sign(id, CONTEXT.record), 1500);
console.log(`\nFalcon-512 signature: ${(1000 / signs).toFixed(2)} ms`);

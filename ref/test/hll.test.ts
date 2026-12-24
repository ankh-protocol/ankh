import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { hllAdd, hllAddHash, hllCount, hllDecode, hllEncode, hllEstimate, hllMerge, hllNew, hllOf } from '../src/hll.ts';
import { record, K, makeIdentity, storeWith, T0, text } from './helpers.ts';

const query = { where: { kind: 'reaction', slot: 'ankh:did:key:uoC/post/x' } };
const addresses = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `ankh:did:key:u${from + i}/reaction/x`);

test('a register keeps the most leading zero bits plus one, of the bytes after the first', () => {
  const r = hllNew();
  hllAddHash(r, Uint8Array.from([7, 0b0010_0000, ...new Array(30).fill(0xff)]));
  assert.equal(r[7], 3);
  hllAddHash(r, Uint8Array.from([7, 0, 0b0100_0000, ...new Array(29).fill(0xff)]));
  assert.equal(r[7], 10);
  hllAddHash(r, Uint8Array.from([7, 0xff, ...new Array(30).fill(0xff)]));
  assert.equal(r[7], 10, 'a smaller value never lowers a register');
});

test('estimates are close at every size', () => {
  for (const n of [0, 1, 10, 100, 1_000, 20_000]) {
    const r = hllNew();
    for (const a of addresses(n)) hllAdd(r, query, a);
    const e = hllEstimate(r);
    // The standard error with 256 registers is 1.04 / 16, about 6.5%; allow three of it.
    assert.ok(Math.abs(e - n) <= Math.max(1, n * 0.2), `${n} estimated as ${e}`);
  }
});

test('merging two relays\' registers counts the union, nothing twice', () => {
  const a = hllNew();
  const b = hllNew();
  for (const x of addresses(3_000)) hllAdd(a, query, x);
  for (const x of addresses(3_000, 2_000)) hllAdd(b, query, x);
  const union = hllNew();
  for (const x of addresses(5_000)) hllAdd(union, query, x);
  assert.deepEqual(hllMerge(a, b), union, 'the merge is exactly the registers of the union');
  const e = hllEstimate(hllMerge(a, b));
  assert.ok(Math.abs(e - 5_000) < 1_000, `estimated ${e}, not the 6,000 a sum would give`);
});

test('a merged count is the estimate, kept between the largest count and their sum', () => {
  const counted = (items: string[]) => ({ count: items.length, hll: hllOf(query, items) });
  const a = counted(addresses(3_000));
  const b = counted(addresses(3_000, 2_000));
  assert.equal(hllCount([a, b]), hllEstimate(hllMerge(a.hll, b.hll)), 'within them, it is the estimate');
  assert.equal(hllCount([]), 0);
  // One relay's count is exact, whatever its registers estimate.
  for (const n of [0, 1, 300, 3_000]) assert.equal(hllCount([counted(addresses(n))]), n);
  // Relays with the same records, whose registers estimate less than each counted.
  const low = { count: 3_000, hll: hllOf(query, addresses(2_000)) };
  assert.equal(hllCount([low, low]), 3_000);
});

test('addresses chosen for their hashes count for no more than there are', () => {
  // The address with the largest value for each register, out of many tried.
  const best = new Map<number, { value: number; address: string }>();
  for (const address of addresses(50_000)) {
    const r = hllNew();
    hllAdd(r, query, address);
    const i = r.findIndex((v) => v > 0);
    if (r[i]! > (best.get(i)?.value ?? 0)) best.set(i, { value: r[i]!, address });
  }
  const chosen = [...best.values()].map((b) => b.address);
  assert.equal(chosen.length, 256);
  const relay = { count: chosen.length, hll: hllOf(query, chosen) };
  assert.ok(hllEstimate(relay.hll) > 30_000, 'the registers alone are fooled');
  assert.equal(hllCount([relay]), 256);
  assert.equal(hllCount([relay, relay, relay]), 768);
});

test('each query has registers of its own', () => {
  const other = { where: { kind: 'reaction', slot: 'ankh:did:key:uoC/post/y' } };
  const a = hllNew();
  const b = hllNew();
  for (const x of addresses(100)) {
    hllAdd(a, query, x);
    hllAdd(b, other, x);
  }
  assert.notDeepEqual(a, b);
});

test('registers are 342 characters of base64url, decoded strictly', () => {
  const r = hllNew();
  for (const x of addresses(50)) hllAdd(r, query, x);
  const s = hllEncode(r);
  assert.equal(s.length, 342);
  assert.deepEqual(hllDecode(s), r);
  assert.throws(() => hllDecode(s.slice(0, 340)), /invalid: hll/);
  assert.throws(() => hllDecode(`${s}==`), /invalid: hll/);
});

test('a store\'s registers match its count: an address with several versions counts once, a regular record by its id', () => {
  const zoe = makeIdentity('zoe');
  const s = storeWith(T0 + 1_000_000, [zoe]);
  const post = record(zoe, { body: text('p') });
  s.publish(post);
  const target = formatAddress(zoe.identity, K.article, 'reacted-to');
  const v1 = record(zoe, { kind: K.reaction, slot: target, body: { content: '+' } });
  const a = record(zoe, { kind: K.reaction, slot: target, at: 5, prev: v1, body: { content: 'a' } });
  const b = record(zoe, { kind: K.reaction, slot: target, at: 6, prev: v1, body: { content: 'b' } });
  for (const e of [v1, a, b]) assert.equal(s.publish(e).ok, true);
  const q = { where: { kind: K.reaction, slot: target } };
  const expected = hllNew();
  hllAdd(expected, q, formatAddress(zoe.identity, K.reaction, target));
  assert.deepEqual(s.hll(q), expected);
  assert.equal(hllEstimate(s.hll(q)), s.count(q));
  assert.throws(() => s.hll({ ...q, versions: 'all' }), /invalid: hll counts addresses and regular records/);
  const posts = { where: { kind: K.statement } };
  const byId = hllNew();
  hllAdd(byId, posts, post.id);
  assert.deepEqual(s.hll(posts), byId);
});

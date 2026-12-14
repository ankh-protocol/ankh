import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress } from '../src/event.ts';
import { hllAdd, hllAddHash, hllDecode, hllEncode, hllEstimate, hllMerge, hllNew } from '../src/hll.ts';
import { Store } from '../src/store.ts';
import { event, makeIdentity, T0, text } from './helpers.ts';

const query = { where: { kind: 'reaction', slot: 'ankh://did:key:z4cy/note/x' } };
const addresses = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `ankh://did:key:z${from + i}/reaction/x`);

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

test('each query has registers of its own', () => {
  const other = { where: { kind: 'reaction', slot: 'ankh://did:key:z4cy/note/y' } };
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

test('a store\'s registers match its count, and a forked address counts once', () => {
  const zoe = makeIdentity('zoe');
  const s = new Store(() => T0 + 1_000_000);
  s.publish(zoe.issue(0));
  const post = formatAddress(zoe.identity, 'note', 'p');
  const v1 = event(zoe, { kind: 'reaction', slot: post, body: text('+') });
  const a = event(zoe, { kind: 'reaction', slot: post, at: 5, prev: v1, body: text('a') });
  const b = event(zoe, { kind: 'reaction', slot: post, at: 6, prev: v1, body: text('b') });
  for (const e of [v1, a, b]) s.publish(e);
  const q = { where: { kind: 'reaction', slot: post } };
  const expected = hllNew();
  hllAdd(expected, q, formatAddress(zoe.identity, 'reaction', post));
  assert.deepEqual(s.hll(q), expected);
  assert.equal(hllEstimate(s.hll(q)), s.count(q));
  assert.throws(() => s.hll({ ...q, versions: 'all' }), /invalid: hll counts addresses/);
});

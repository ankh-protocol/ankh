// 04 §1.3 and 05 §1.6, §2.2, §5: proof of work.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canonical, digestOf } from '../src/codec.ts';
import { checkEnvelope } from '../src/record.ts';
import { checkQuery } from '../src/query.ts';
import { ERROR_STATUS, publishResponse, type ErrorBody } from '../src/http.ts';
import { mine, splitAtNonce, workBound, workOf } from '../src/work.ts';
import { at, K, makeIdentity, record, storeWith, T0, text } from './helpers.ts';

const ivy = makeIdentity('work/ivy');
const zero = (n: number) => '0'.repeat(n);

const err = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as Error).message;
  }
  return 'no error';
};

test('work is the leading zero bits of the hash in the id, after 1220', () => {
  assert.equal(workOf('1220' + 'f' + zero(63)), 0);
  assert.equal(workOf('1220' + '8' + zero(63)), 0);
  assert.equal(workOf('1220' + '4' + zero(63)), 1);
  assert.equal(workOf('1220' + '1' + zero(63)), 3);
  assert.equal(workOf('1220' + '00007' + zero(59)), 17);
  // The spec's example: 12200000071f… is 21 bits.
  assert.equal(workOf('1220' + '0000071f' + zero(56)), 21);
  assert.equal(workOf('1220' + zero(64)), 256);
  assert.throws(() => workOf('12' + zero(66)), /not a digest/);
});

test('mining finds a nonce whose id has the work, and the record is signed after', () => {
  const r = record(ivy, { at: 1, body: text('worth it'), work: 12 });
  assert.ok(workOf(r.id) >= 12, r.id);
  assert.equal(typeof r.nonce, 'number');
  assert.equal(r.id, digestOf(r as unknown as Record<string, unknown>, 'id', 'sig'));
  assert.deepEqual(storeWith(T0 + 1_000_000, [ivy]).publish(r), { ok: true }, 'valid, signature and all');
});

test('the midstate split puts the nonce\'s digits exactly where the canonical form has them, even with a body member called nonce', () => {
  const fields = { author: ivy.identity, key: '1220' + zero(64), kind: K.statement, published: at(1), body: { nonce: 'not this one', z: { nonce: 7 } }, nonce: 12345 };
  const { prefix, suffix } = splitAtNonce(fields);
  const dec = new TextDecoder();
  assert.equal(dec.decode(prefix) + '0' + dec.decode(suffix), canonical({ ...fields, nonce: 0 }));
  assert.match(dec.decode(prefix), /"body":\{.*\}.*"nonce":$/);
  // A record with prev, a slot and updated, which come after the nonce.
  const addressable = { ...fields, updated: at(2), slot: 'a"nonce":1', prev: ['1220' + zero(64)] };
  const split = splitAtNonce(addressable);
  assert.equal(dec.decode(split.prefix) + '0' + dec.decode(split.suffix), canonical({ ...addressable, nonce: 0 }));
  const found = mine(addressable, 8);
  assert.equal(found.id, digestOf({ ...addressable, nonce: found.nonce }));
  assert.ok(workOf(found.id) >= 8);
});

test('mining gives up after the tries allowed', () => {
  const fields = { author: ivy.identity, kind: K.statement, published: at(1), body: {} };
  assert.match(err(() => mine(fields, 64, { limit: 100 })), /^unsupported: no nonce gives 64 bits/);
  assert.match(err(() => mine(fields, 257)), /^invalid: work is from 0 to 256 bits/);
  assert.equal(mine(fields, 0).nonce, 0);
});

test('nonce is an integer from 0 to 2^53 - 1, covered by the id', () => {
  const r = record(ivy, { at: 1, body: text('hi'), nonce: 0 });
  assert.equal(checkEnvelope(r).nonce, 0);
  assert.equal(checkEnvelope(record(ivy, { at: 1, body: text('hi'), nonce: Number.MAX_SAFE_INTEGER })).nonce, Number.MAX_SAFE_INTEGER);
  for (const nonce of [-1, 1.5, '1', 2 ** 53]) {
    // Checked before the id, which a number outside 01 §1's range has none of.
    const fields = { ...r, nonce } as Record<string, unknown>;
    assert.match(err(() => checkEnvelope(fields)), /nonce must be an integer/, String(nonce));
  }
  // Changing the nonce changes the id.
  assert.match(err(() => checkEnvelope({ ...r, nonce: 1 })), /wrong id/);
});

test('a relay that asks for work refuses records with less, says how much, and takes them once done', () => {
  const s = storeWith(T0 + 1_000_000, [ivy], { work: { default: 0, kinds: { [K.statement]: 10 } } });
  let lazy = record(ivy, { at: 1, body: text('cheap') });
  for (let n = 0; workOf(lazy.id) >= 10; n++) lazy = record(ivy, { at: 1, body: text('cheap'), nonce: n });
  const { status, body } = publishResponse(lazy.id, s.publish(lazy));
  assert.equal(status, ERROR_STATUS['work-required']);
  assert.equal(status, 403);
  assert.deepEqual(body, { error: 'work-required', message: 'this relay asks for 10 bits of work', work: 10 } satisfies ErrorBody);
  assert.deepEqual(s.publish(record(ivy, { at: 1, body: text('cheap'), work: (body as ErrorBody).work })), { ok: true });
  // Kinds it doesn't name get the default: none here.
  assert.deepEqual(s.publish(record(ivy, { slot: 'a', at: 2 })), { ok: true });
  assert.equal(s.workFor(K.article), 0);
});

test('the id bound for b bits is 2^(256 - b) in hex without trailing zeros, as the spec\'s table gives', () => {
  const table: [number, string][] = [[8, '122001'], [16, '12200001'], [17, '122000008'], [18, '122000004'], [19, '122000002'], [20, '122000001'], [24, '1220000001']];
  for (const [bits, bound] of table) assert.equal(workBound(bits), bound, `${bits} bits`);
  assert.equal(workBound(256), '1220' + zero(63) + '1');
  assert.equal(workBound(1), '12208');
  // Every id with b bits is below the bound, and every id with fewer is not.
  for (let bits = 1; bits <= 64; bits++) {
    const at = '1220' + ((1n << BigInt(256 - bits)) - 1n).toString(16).padStart(64, '0'); // the largest id with `bits` bits
    const below = workBound(bits);
    assert.equal(workOf(at), bits, at);
    assert.ok(at < below, `${at} < ${below}`);
    const fewer = workBound(bits).padEnd(68, '0'); // 2^(256 - bits) itself, with one bit fewer
    assert.equal(workOf(fewer), bits - 1);
    assert.ok(!(fewer < below));
  }
  assert.match(err(() => workBound(257)), /work is from 0 to 256 bits/);
  assert.ok('1220' + 'f'.repeat(64) < workBound(0));
});

test('a range on id finds records by their work, and the nonce can\'t be queried', () => {
  const s = storeWith(T0 + 1_000_000, [ivy]);
  const cheap = [1, 2, 3].map((i) => record(ivy, { at: i, body: text(`cheap ${i}`), nonce: 0 })).filter((r) => workOf(r.id) < 8);
  const costly = record(ivy, { at: 4, body: text('costly'), work: 8 });
  for (const r of [...cheap, costly]) assert.deepEqual(s.publish(r), { ok: true });
  assert.deepEqual(s.query({ where: { kind: K.statement, id: { $lt: workBound(8) } } }).map((r) => r.id), [costly.id]);
  assert.deepEqual(s.query({ where: { kind: K.statement, id: { $gte: workBound(8) } } }).map((r) => r.id).sort(), cheap.map((r) => r.id).sort());
  assert.match(err(() => checkQuery({ where: { nonce: 1 } })), /unknown field nonce/);
  assert.match(err(() => checkQuery({ where: { work: { $gte: 8 } } })), /unknown field work/);
});

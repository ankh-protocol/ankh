// 02 §7 and 07 §1.6, 08 §1, 10 §1: proof of work.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { cidBytes, cidOf } from '../src/codec.ts';
import { interpretHashWX, makeHashWX } from '../src/hashwx.ts';
import { checkEnvelope } from '../src/record.ts';
import { checkQuery, recordMeta } from '../src/query.ts';
import { ERROR_STATUS, publishResponse, type ErrorBody } from '../src/http.ts';
import { mine, NONCES_PER_FUNCTION, withWork, workOf } from '../src/work.ts';
import { at, K, makeIdentity, record, storeWith, T0, text } from './helpers.ts';

const ivy = makeIdentity('work/ivy');

const err = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as Error).message;
  }
  return 'no error';
};

/** The id of some record. */
const id = cidOf({ author: ivy.identity, kind: K.statement, published: at(1), body: { content: 'worth it' } });

test('work is the leading zero bits of HashWX of the nonce, by a function made from the record\'s id', () => {
  const sha256 = (...parts: Uint8Array[]) => new Uint8Array(createHash('sha256').update(Buffer.concat(parts)).digest());
  for (const [nonce, of] of [[0, 0], [65_535, 0], [65_536, 1], [Number.MAX_SAFE_INTEGER, 2 ** 37 - 1]] as const) {
    const number = Buffer.alloc(8);
    number.writeBigUInt64LE(BigInt(of));
    const hash = interpretHashWX(makeHashWX(sha256(cidBytes(id), number)), BigInt(nonce));
    const bits = 64 - hash.toString(2).length;
    assert.equal(workOf({ id, nonce }), bits);
    assert.equal(workOf({ id, nonce, sig: 'any' } as { id: string; nonce: number }), bits, 'whatever its sig');
  }
  assert.equal(workOf({ id }), 0, 'none without a nonce');
  assert.throws(() => workOf({ id, nonce: -1 }), /nonce must be an integer/);
});

test('mining finds a nonce that has the work, and the record is the same one', () => {
  const plain = record(ivy, { at: 1, body: text('worth it') });
  const r = withWork(plain, 12);
  assert.ok(workOf(r) >= 12);
  assert.deepEqual({ ...r, nonce: undefined }, { ...plain, nonce: undefined }, 'its id and signature too');
  assert.equal(withWork(r, 5), r, 'one that has enough is left as it is');
  assert.deepEqual(storeWith(T0 + 1_000_000, [ivy]).publish(r), { ok: true }, 'valid, signature and all');
});

test('mining goes on from one hash function to the next, and counts its tries', () => {
  const start = NONCES_PER_FUNCTION - 3;
  const works = Array.from({ length: 2_000 }, (_, i) => workOf({ id, nonce: start + i }));
  const best = Math.max(...works.slice(3));
  const first = works.findIndex((w) => w >= best);
  assert.ok(first >= 3, 'past the first function');
  assert.deepEqual(mine(id, best, { start }), { nonce: start + first, tries: first + 1 });
});

test('threads that share the hash functions out try every nonce once between them', () => {
  const alone = mine(id, 17);
  const shares = [0, 1, 2].map((of) => mine(id, 17, { share: { of, among: 3 } }));
  for (const [of, { nonce }] of shares.entries()) {
    assert.equal(Math.floor(nonce / NONCES_PER_FUNCTION) % 3, of);
    assert.ok(workOf({ id, nonce }) >= 17);
  }
  assert.equal(Math.min(...shares.map((s) => s.nonce)), alone.nonce);
  assert.match(err(() => mine(id, 64, { limit: 100, share: { of: 1, among: 3 } })), /within the tries allowed/);
});

test('where WebAssembly isn\'t allowed, mining finds the same without it', () => {
  const found = mine(id, 6);
  const real = WebAssembly.Module;
  WebAssembly.Module = class { constructor() { throw new Error('refused by the page\'s policy'); } } as unknown as typeof real;
  try {
    assert.deepEqual(mine(id, 6), found);
  } finally {
    WebAssembly.Module = real;
  }
});

test('mining gives up after the tries allowed', () => {
  assert.match(err(() => mine(id, 64, { limit: 100 })), /^unsupported: no nonce gives 64 bits/);
  assert.match(err(() => mine(id, 65)), /^invalid: work is from 0 to 64 bits/);
  assert.equal(mine(id, 0).nonce, 0);
});

test('nonce is an integer from 0 to 2^53 - 1, which neither the id nor the size takes in', () => {
  const r = record(ivy, { at: 1, body: text('hi') });
  for (const nonce of [0, 1, Number.MAX_SAFE_INTEGER]) {
    const other = checkEnvelope({ ...r, nonce });
    assert.equal(other.nonce, nonce);
    assert.equal(recordMeta(other, 'bytes'), recordMeta(r, 'bytes'));
  }
  for (const nonce of [-1, 1.5, '1', 2 ** 53]) assert.match(err(() => checkEnvelope({ ...r, nonce })), /nonce must be an integer/, String(nonce));
});

test('a relay keeps the nonce with the most work it was sent, whoever sent it, and nothing else of the record changes', () => {
  const s = storeWith(T0 + 1_000_000, [ivy], { rules: [{ where: { kind: K.statement }, work: 4 }, { where: {} }], keepCountsFrom: 1 });
  const plain = record(ivy, { at: 1, body: text('an old one') });
  const [low, high] = [withWork(plain, 4), withWork(plain, workOf(withWork(plain, 4)) + 1)];
  const held = () => s.query({ where: { id: plain.id } })[0]!;
  const count = () => s.count({ where: { kind: K.statement, 'meta.work': { $gte: workOf(high) } } });
  assert.equal(s.publish(plain).ok, false, 'none, so it\'s refused');
  assert.deepEqual(s.publish(low), { ok: true });
  const { seq, received } = s.backend.arrival(plain.id)!;
  assert.equal(count(), 0);
  assert.deepEqual(s.publish(high), { ok: true, duplicate: true });
  assert.deepEqual(held(), high);
  assert.equal(count(), 1, 'a count by work isn\'t one that was kept');
  for (const less of [low, plain]) assert.deepEqual(s.publish(less), { ok: true, duplicate: true });
  assert.deepEqual(held(), high);
  // Another signature with a better nonce isn't checked, so it isn't kept.
  const better = withWork(plain, workOf(high) + 1);
  s.publish({ ...better, sig: 'AAAA' });
  assert.deepEqual(held(), better);
  assert.deepEqual({ ...s.backend.arrival(plain.id), work: 0 }, { seq, received, work: 0 }, 'its place in the order stays');
});

test('a relay that asks for work refuses records with less, says how much, and takes them once done', () => {
  const s = storeWith(T0 + 1_000_000, [ivy], { rules: [{ where: { kind: K.statement }, work: 10 }, { where: {} }] });
  let lazy = record(ivy, { at: 1, body: text('cheap') });
  for (let n = 0; workOf(lazy) >= 10; n++) lazy = record(ivy, { at: 1, body: text('cheap'), nonce: n });
  const { status, body } = publishResponse(lazy.id, s.publish(lazy));
  assert.equal(status, ERROR_STATUS['challenge-required']);
  assert.equal(status, 403);
  const challenges = [{ type: 'work' as const, id: lazy.id, bits: 10 }];
  assert.deepEqual(body, { error: 'challenge-required', message: 'this relay asks for 10 bits of work', challenges } satisfies ErrorBody);
  assert.deepEqual(s.publish(withWork(lazy, challenges[0]!.bits)), { ok: true }, 'the same record, not signed again');
  // The next rule asks none.
  assert.deepEqual(s.publish(record(ivy, { slot: 'a', at: 2 })), { ok: true });
});

test('meta.work finds records by their work, worked out from each; the nonce can\'t be queried', () => {
  const s = storeWith(T0 + 1_000_000, [ivy]);
  const cheap = [1, 2, 3].map((i) => record(ivy, { at: i, body: text(`cheap ${i}`), nonce: 0 })).filter((r) => workOf(r) < 8);
  const costly = record(ivy, { at: 4, body: text('costly'), work: 8 });
  for (const r of [...cheap, costly]) assert.deepEqual(s.publish(r), { ok: true });
  assert.deepEqual(s.query({ where: { kind: K.statement, 'meta.work': { $gte: 8 } } }).map((r) => r.id), [costly.id]);
  assert.deepEqual(s.query({ where: { kind: K.statement, 'meta.work': { $lt: 8 } } }).map((r) => r.id).sort(), cheap.map((r) => r.id).sort());
  assert.deepEqual(s.query({ where: { kind: K.statement, 'meta.work': { $not: { $gte: 8 } } } }).map((r) => r.id).sort(), cheap.map((r) => r.id).sort());
  const first = cheap.filter((r) => r.published === at(1));
  assert.deepEqual(s.query({ where: { kind: K.statement, $or: [{ 'meta.work': { $gte: 8 } }, { published: at(1) }] } }).map((r) => r.id).sort(), [costly, ...first].map((r) => r.id).sort());
  assert.equal(s.query({ where: { kind: K.statement, 'meta.work': { $gte: 0 } } }).length, cheap.length + 1);
  assert.deepEqual(s.answer({ where: { id: costly.id }, fields: { id: 1, 'meta.work': 1 } }), [{ id: costly.id, meta: { work: workOf(costly) } }]);
  assert.match(err(() => checkQuery({ where: { id: { $work: 8 } } })), /unknown operator \$work/);
  assert.match(err(() => checkQuery({ where: { nonce: 1 } })), /unknown field nonce/);
  assert.match(err(() => checkQuery({ where: { work: { $gte: 8 } } })), /unknown field work/);
});

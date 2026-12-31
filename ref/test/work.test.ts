// 02 §7 and 07 §1.6, 08 §1, 10 §1: proof of work.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { cidBytes, cidOf } from '../src/codec.ts';
import { interpretHashWX, makeHashWX } from '../src/hashwx.ts';
import { checkEnvelope } from '../src/record.ts';
import { checkQuery, recordMeta } from '../src/query.ts';
import { ERROR_STATUS, publishResponse, type ErrorBody } from '../src/http.ts';
import { leastWork, MAX_PROOF_LENGTH, MAX_PROOFS, mine, mostWork, NONCES_PER_FUNCTION, WORK_ALGORITHMS, withKnownWork, withProof, withWork, workOf, type WorkAlgorithm } from '../src/work.ts';
import { RelayError, workFor, type RelayClient } from '../src/client.ts';
import { standardKinds } from '../src/kinds.ts';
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
        assert.equal(workOf(withProof({ id, sig: 'any' }, 'hashwx', nonce), 'hashwx'), bits, 'whatever its sig');
  }
  assert.equal(workOf({ id }, 'hashwx'), 0, 'none without a proof');
  assert.throws(() => workOf({ id, work: { hashwx: -1 } }, 'hashwx'), /hashwx is an integer/);
  assert.throws(() => workOf({ id, work: { later: 1 } }, 'later'), /unsupported: this version has no proof of work by later/);
});

test('mining finds a nonce that has the work, and the record is the same one', () => {
  const plain = record(ivy, { at: 1, body: text('worth it') });
  const r = withWork(plain, { hashwx: 12 });
  assert.ok(workOf(r, 'hashwx') >= 12);
  assert.deepEqual({ ...r, work: undefined }, { ...plain, work: undefined }, 'its id and signature too');
  assert.equal(withWork(r, { hashwx: 5 }), r, 'one that has enough is left as it is');
  assert.deepEqual(storeWith(T0 + 1_000_000, [ivy]).publish(r), { ok: true }, 'valid, signature and all');
});

test('mining goes on from one hash function to the next, and counts its tries', () => {
  const start = NONCES_PER_FUNCTION - 3;
  const works = Array.from({ length: 2_000 }, (_, i) => workOf({ id, work: { hashwx: start + i } }, 'hashwx'));
  const best = Math.max(...works.slice(3));
  const first = works.findIndex((w) => w >= best);
  assert.ok(first >= 3, 'past the first function');
  assert.deepEqual(mine('hashwx', id, best, { start }), { proof: start + first, tries: first + 1 });
});

test('threads that share the hash functions out try every nonce once between them', () => {
  const alone = mine('hashwx', id, 17);
  const shares = [0, 1, 2].map((of) => mine('hashwx', id, 17, { share: { of, among: 3 } }));
  const nonces = shares.map((s) => s.proof as number);
  for (const [of, nonce] of nonces.entries()) {
    assert.equal(Math.floor(nonce / NONCES_PER_FUNCTION) % 3, of);
    assert.ok(workOf({ id, work: { hashwx: nonce } }, 'hashwx') >= 17);
  }
  assert.equal(Math.min(...nonces), alone.proof);
  assert.match(err(() => mine('hashwx', id, 64, { limit: 100, share: { of: 1, among: 3 } })), /within the tries allowed/);
});

test('where WebAssembly isn\'t allowed, mining finds the same without it', () => {
  const found = mine('hashwx', id, 6);
  const real = WebAssembly.Module;
  WebAssembly.Module = class { constructor() { throw new Error('refused by the page\'s policy'); } } as unknown as typeof real;
  try {
    assert.deepEqual(mine('hashwx', id, 6), found);
  } finally {
    WebAssembly.Module = real;
  }
});

test('mining gives up after the tries allowed', () => {
  assert.match(err(() => mine('hashwx', id, 64, { limit: 100 })), /^unsupported: no nonce gives 64 bits/);
  assert.match(err(() => mine('hashwx', id, 65)), /^invalid: work by hashwx is from 0 to 64 bits/);
  assert.equal(mine('hashwx', id, 0).proof, 0);
});

test('a proof by hashwx is an integer from 0 to 2^53 - 1, and neither the id nor the size takes work in', () => {
  const r = record(ivy, { at: 1, body: text('hi') });
  for (const nonce of [0, 1, Number.MAX_SAFE_INTEGER]) {
    const other = checkEnvelope({ ...r, work: { hashwx: nonce } });
    assert.deepEqual(other.work, { hashwx: nonce });
    assert.equal(recordMeta(other, 'bytes'), recordMeta(r, 'bytes'));
  }
  for (const nonce of [-1, 1.5, '1', 2 ** 53, null, [1]]) assert.match(err(() => checkEnvelope({ ...r, work: { hashwx: nonce } })), /^invalid: work: a proof/, String(nonce));
});

test('a proof by an algorithm this version doesn\'t have is an integer or a short string, and the record is valid', () => {
  const r = record(ivy, { at: 1, body: text('hi') });
  for (const later of [7, '', 'x'.repeat(MAX_PROOF_LENGTH)]) assert.deepEqual(checkEnvelope({ ...r, work: { later } }).work, { later });
  for (const work of [7, null, [], {}, { later: 1.5 }, { later: { a: 1 } }, { later: 'x'.repeat(MAX_PROOF_LENGTH + 1) }, { 'no-name': 1 }, Object.fromEntries(Array.from({ length: MAX_PROOFS + 1 }, (_, i) => [`a${i}`, 1]))]) {
    assert.match(err(() => checkEnvelope({ ...r, work })), /^invalid: work/, JSON.stringify(work));
  }
});

test('a relay takes a record with work by an algorithm it doesn\'t have, and leaves that out of what it keeps', () => {
  const s = storeWith(T0 + 1_000_000, [ivy]);
  const held = (r: { id: string }) => s.query({ where: { id: r.id } })[0]!;
  const [a, b] = [1, 2].map((n) => record(ivy, { at: n, body: text(`later ${n}`) })) as [ReturnType<typeof record>, ReturnType<typeof record>];
  assert.deepEqual(s.publish({ ...a, work: { later: 'proof' } }), { ok: true });
  assert.deepEqual(held(a), a);
  assert.deepEqual(s.publish({ ...b, work: { later: 'proof', hashwx: 7 } }), { ok: true });
  assert.deepEqual(held(b), { ...b, work: { hashwx: 7 } });
  assert.deepEqual(s.publish({ ...a, work: { later: 'proof' } }), { ok: true, duplicate: true });
  assert.deepEqual(held(a), a);
  assert.equal(withKnownWork(a), a);
  assert.match(err(() => s.query({ where: { 'meta.work.later': 1 } })), /^unsupported: this relay doesn't give meta.work.later/);
});

/** Another algorithm, for as long as `f` runs: its proof is a string, of as many characters as it has bits. */
const withAnother = (f: () => void) => {
  const all = WORK_ALGORITHMS as Record<string, WorkAlgorithm>;
  all.tally = { problem: (p) => (typeof p === 'string' ? undefined : 'a proof by tally is a string'), bits: (_, p) => (p as string).length, most: 100, mine: (_, bits) => ({ proof: '|'.repeat(bits), tries: bits }) };
  try {
    f();
  } finally {
    delete all.tally;
  }
};

test('with two algorithms, enough by any one is enough, and the most by each is kept', () => {
  withAnother(() => {
    const s = storeWith(T0 + 1_000_000, [ivy], { rules: [{ where: { kind: K.statement }, work: { hashwx: 60, tally: 5 } }, { where: {} }] });
    const plain = record(ivy, { at: 1, body: text('either') });
    const refused = s.publish(withWork(plain, { hashwx: 4, tally: 4 }));
    assert.ok(!refused.ok && refused.code === 'challenge-required');
    assert.deepEqual(refused.challenges, [{ type: 'work', alg: 'hashwx', id: plain.id, bits: 60 }, { type: 'work', alg: 'tally', id: plain.id, bits: 5 }], '4 and 4 aren\'t 8 of anything');
    assert.equal(refused.message, 'this relay asks for 60 bits of work by hashwx, or 5 bits of work by tally');
    // A client does the one it can.
    const work = new RelayError('https://relay.example/', { code: refused.code, challenges: refused.challenges }).work({ hashwx: 24, tally: 10 });
    assert.deepEqual(work, { tally: 5 });
    const done = withWork(plain, work!);
    assert.deepEqual(s.publish(done), { ok: true });
    // Each has its own best, from whichever copy brought it.
    const more = withWork(plain, { hashwx: 3, tally: 2 });
    assert.deepEqual(s.publish(more), { ok: true, duplicate: true });
    assert.deepEqual(s.query({ where: { id: plain.id } })[0]!.work, { tally: '|||||', hashwx: more.work!.hashwx });
    assert.match(err(() => checkEnvelope({ ...plain, work: { tally: 5 } })), /a proof by tally is a string/);
  });
});

test('a client does the least of what a relay takes, by an algorithm that it has, and enough for every relay', async () => {
  const most = { hashwx: 24, tally: 100 };
  assert.deepEqual(leastWork({ hashwx: 16, later: 1 }, most), { hashwx: 16 });
  assert.equal(leastWork({ hashwx: 25 }, most), undefined);
  assert.equal(leastWork({ later: 1 }, { ...most, later: 9 }), undefined);
  withAnother(() => {
    assert.deepEqual(leastWork({ hashwx: 16, tally: 50 }, most), { tally: 50 }, 'half of what it does, not two thirds');
    assert.deepEqual(leastWork({ hashwx: 16, tally: 90 }, most), { hashwx: 16 });
  });
  assert.deepEqual(mostWork([{ hashwx: 8 }, undefined, { hashwx: 16, tally: 1 }, { tally: 3 }]), { hashwx: 16, tally: 3 });
  const relay = (work: Record<string, number>) => ({ info: async () => ({ publish: [{ where: {}, work }] }) }) as unknown as RelayClient;
  const r = record(ivy, { at: 1, body: text('to all') });
  const kinds = (kind: string) => standardKinds(kind) ?? { name: 'any', body: { type: 'object' as const, fields: {} } };
  assert.deepEqual(await workFor(r, [relay({ hashwx: 8 }), relay({ hashwx: 12, later: 1 }), relay({ later: 1 }), relay({ hashwx: 40 })], kinds), { hashwx: 12 });
});

test('a relay keeps the proof with the most work it was sent, whoever sent it, and nothing else of the record changes', () => {
  const s = storeWith(T0 + 1_000_000, [ivy], { rules: [{ where: { kind: K.statement }, work: { hashwx: 4 } }, { where: {} }], keepCountsFrom: 1 });
  const plain = record(ivy, { at: 1, body: text('an old one') });
  const [low, high] = [withWork(plain, { hashwx: 4 }), withWork(plain, { hashwx: workOf(withWork(plain, { hashwx: 4 }), 'hashwx') + 1 })];
  const held = () => s.query({ where: { id: plain.id } })[0]!;
  const count = () => s.count({ where: { kind: K.statement, 'meta.work.hashwx': { $gte: workOf(high, 'hashwx') } } });
  assert.equal(s.publish(plain).ok, false, 'none, so it\'s refused');
  assert.deepEqual(s.publish(low), { ok: true });
  const { seq, received } = s.backend.arrival(plain.id)!;
  assert.equal(count(), 0);
  assert.deepEqual(s.publish(high), { ok: true, duplicate: true });
  assert.deepEqual(held(), high);
  assert.equal(count(), 1, 'a count by work isn\'t one that was kept');
  for (const less of [low, plain]) assert.deepEqual(s.publish(less), { ok: true, duplicate: true });
  assert.deepEqual(held(), high);
  // Another signature with a better proof isn't checked, so it isn't kept.
  const better = withWork(plain, { hashwx: workOf(high, 'hashwx') + 1 });
  s.publish({ ...better, sig: 'AAAA' });
  assert.deepEqual(held(), better);
  assert.deepEqual({ ...s.backend.arrival(plain.id) }, { seq, received }, 'its place in the order stays');
});

test('a relay that asks for work refuses records with less, says how much, and takes them once done', () => {
  const s = storeWith(T0 + 1_000_000, [ivy], { rules: [{ where: { kind: K.statement }, work: { hashwx: 10 } }, { where: {} }] });
  let lazy = record(ivy, { at: 1, body: text('cheap') });
  for (let n = 0; workOf(lazy, 'hashwx') >= 10; n++) lazy = record(ivy, { at: 1, body: text('cheap'), work: { hashwx: n } });
  const { status, body } = publishResponse(lazy.id, s.publish(lazy));
  assert.equal(status, ERROR_STATUS['challenge-required']);
  assert.equal(status, 403);
  const challenges = [{ type: 'work' as const, alg: 'hashwx', id: lazy.id, bits: 10 }];
  assert.deepEqual(body, { error: { code: 'challenge-required', message: 'this relay asks for 10 bits of work by hashwx', challenges } } satisfies ErrorBody);
  assert.deepEqual(s.publish(withWork(lazy, { hashwx: challenges[0]!.bits })), { ok: true }, 'the same record, not signed again');
  // The next rule asks none.
  assert.deepEqual(s.publish(record(ivy, { slot: 'a', at: 2 })), { ok: true });
});

test('meta.work finds records by their work, worked out from each; the proofs can\'t be queried', () => {
  const s = storeWith(T0 + 1_000_000, [ivy]);
  const cheap = [1, 2, 3].map((i) => record(ivy, { at: i, body: text(`cheap ${i}`), work: { hashwx: 0 } })).filter((r) => workOf(r, 'hashwx') < 8);
  const costly = record(ivy, { at: 4, body: text('costly'), bits: { hashwx: 8 } });
  for (const r of [...cheap, costly]) assert.deepEqual(s.publish(r), { ok: true });
  assert.deepEqual(s.query({ where: { kind: K.statement, 'meta.work.hashwx': { $gte: 8 } } }).map((r) => r.id), [costly.id]);
  assert.deepEqual(s.query({ where: { kind: K.statement, 'meta.work.hashwx': { $lt: 8 } } }).map((r) => r.id).sort(), cheap.map((r) => r.id).sort());
  assert.deepEqual(s.query({ where: { kind: K.statement, 'meta.work.hashwx': { $not: { $gte: 8 } } } }).map((r) => r.id).sort(), cheap.map((r) => r.id).sort());
  const first = cheap.filter((r) => r.published === at(1));
  assert.deepEqual(s.query({ where: { kind: K.statement, $or: [{ 'meta.work.hashwx': { $gte: 8 } }, { published: at(1) }] } }).map((r) => r.id).sort(), [costly, ...first].map((r) => r.id).sort());
  assert.equal(s.query({ where: { kind: K.statement, 'meta.work.hashwx': { $gte: 0 } } }).length, cheap.length + 1);
  assert.deepEqual(s.answer({ where: { id: costly.id }, fields: { id: 1, 'meta.work.hashwx': 1 } }), [{ id: costly.id, meta: { work: { hashwx: workOf(costly, 'hashwx') } } }]);
  assert.match(err(() => checkQuery({ where: { id: { $work: 8 } } })), /unknown operator \$work/);
  assert.match(err(() => checkQuery({ where: { 'work.hashwx': 1 } })), /unknown field work.hashwx/);
  assert.match(err(() => checkQuery({ where: { work: { $gte: 8 } } })), /unknown field work/);
});

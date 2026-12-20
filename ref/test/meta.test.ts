import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AnkhError, byteLength, timestamp } from '../src/codec.ts';
import { DEF_KIND, KEY_KIND } from '../src/kinds.ts';
import { addressOf, type AnkhRecord } from '../src/record.ts';
import { checkCountQuery, checkQuery, checkRecordFilter, CORE_META, DEFAULT_LIMITS, project } from '../src/query.ts';
import { record, K, makeIdentity, storeWith, T0, text } from './helpers.ts';

const ana = makeIdentity('m/ana');
const ben = makeIdentity('m/ben');

const err = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as AnkhError).message;
  }
  return 'no error';
};
const ids = (es: { id: string }[]) => es.map((e) => e.id).sort();

function world() {
  let now = T0 + 10_000_000;
  const s = storeWith(() => now, [ana, ben]);
  return { s, later: (ms: number) => (now += ms), now: () => now };
}

test('meta.bytes is a record\'s size in canonical form, signature and all', () => {
  const { s } = world();
  const short = record(ana, { at: 1, body: text('hi') });
  const long = record(ana, { at: 2, body: text('x'.repeat(5_000)) });
  for (const e of [short, long]) assert.deepEqual(s.publish(e), { ok: true });
  const cap = byteLength(short) + 100;
  assert.deepEqual(ids(s.query({ where: { kind: K.statement, 'meta.bytes': { $lte: cap } } })), ids([short]));
  assert.deepEqual(ids(s.query({ where: { kind: K.statement, 'meta.bytes': { $gt: cap } } })), ids([long]));
  // Let the people one follows through whatever their size, and strangers only when small.
  assert.deepEqual(ids(s.query({ where: { kind: K.statement, $or: [{ author: ana.identity }, { 'meta.bytes': { $lte: cap } }] } })), ids([short, long]));
  // The size of the whole record, whatever fields sends of it.
  assert.deepEqual(s.answer({ where: { id: long.id }, fields: { sig: 0, 'body.content': 0, 'meta.bytes': 1 } })[0]!.meta, { bytes: byteLength(long) });
});

test('meta.alg is the multicodec name of the key that signed a record; meta.hash its id\'s hash function', () => {
  const { s } = world();
  const e = record(ana, { at: 1, body: text('hi') });
  assert.deepEqual(s.publish(e), { ok: true });
  const falcon = { kind: { $nin: [KEY_KIND, DEF_KIND] }, 'meta.alg': { $in: ['falcon-512-pub'] } };
  assert.deepEqual(ids(s.query({ where: falcon })), ids([e]));
  // Key records are signed by the root.
  assert.equal(s.query({ where: { kind: KEY_KIND, 'meta.alg': 'slhdsa-sha2-128s-pub' } }).length, 2);
  assert.equal(s.query({ where: { kind: KEY_KIND, 'meta.alg': { $ne: 'slhdsa-sha2-128s-pub' } } }).length, 0);
  assert.equal(s.query({ where: { 'meta.hash': { $nin: ['sha2-256'] } } }).length, 0);
  assert.deepEqual(s.answer({ where: { id: e.id }, fields: { id: 1, 'meta.alg': 1, 'meta.hash': 1 } }), [{ id: e.id, meta: { alg: 'falcon-512-pub', hash: 'sha2-256' } }]);
});

test('meta.received is when the store took a record, which conditions compare, but not a sort', () => {
  const { s, later, now } = world();
  // Made first, received last: a backdated record can't place itself.
  const late = record(ana, { at: 1, body: text('backdated') });
  const early = record(ben, { at: 2, body: text('on time') });
  assert.deepEqual(s.publish(early), { ok: true });
  later(5_000);
  assert.deepEqual(s.publish(late), { ok: true });
  const where = { kind: K.statement };
  assert.deepEqual(s.query({ where }).map((e) => e.id), [early.id, late.id]);
  assert.match(err(() => checkQuery({ where, sort: { 'meta.received': -1 } })), /sort is by published, updated, a body path/);
  assert.deepEqual(ids(s.query({ where: { ...where, 'meta.received': { $gte: timestamp(now()) } } })), ids([late]));
  assert.match(err(() => checkQuery({ where: { 'meta.received': { $gt: 5 } } })), /compare it with a timestamp/);
});

test('meta.address is an addressable record\'s address, and absent in a regular record', () => {
  const { s } = world();
  const art = record(ana, { slot: 'why', at: 1 });
  const st = record(ana, { at: 2, body: text('hi') });
  for (const e of [art, st]) assert.deepEqual(s.publish(e), { ok: true });
  assert.deepEqual(ids(s.query({ where: { 'meta.address': addressOf(art) } })), ids([art]));
  assert.deepEqual(s.answer({ where: { author: ana.identity, kind: { $in: [K.article, K.statement] } }, fields: { id: 1, 'meta.address': 1 } }), [
    { id: st.id, meta: {} },
    { id: art.id, meta: { address: addressOf(art) } },
  ]);
});

test('meta paths: relays refuse those they don\'t give, and filters on one record have none', () => {
  const { bytes: _, ...withoutBytes } = CORE_META;
  assert.match(err(() => checkQuery({ where: { 'meta.bytes': { $lt: 10 } } }, DEFAULT_LIMITS, withoutBytes)), /^unsupported: this relay doesn't give meta.bytes/);
  assert.match(err(() => checkQuery({ where: {}, fields: { 'meta.bytes': 1 } }, DEFAULT_LIMITS, withoutBytes)), /^unsupported: /);
  assert.equal(err(() => checkQuery({ where: { 'meta.lang': 'en' } }, DEFAULT_LIMITS, { ...CORE_META, lang: 'string' })), 'no error');
  assert.match(err(() => checkQuery({ where: { 'meta.lang': 'en' } })), /^unsupported: /);
  assert.match(err(() => checkQuery({ where: { 'meta.Lang': 'en' } })), /^invalid: not a meta field/);
  assert.match(err(() => checkQuery({ where: { 'meta.bytes.x': 1 } })), /^invalid: not a meta field/);
  assert.match(err(() => checkQuery({ where: { meta: 1 } })), /^invalid: unknown field meta/);
  assert.match(err(() => checkQuery({ where: { $text: 'x', 'meta.score': { $gt: 1 } } })), /only sorted on and sent/);
  assert.match(err(() => checkQuery({ where: { 'meta.alg': { $all: ['a', 'b'] } } })), /could never match/);
  assert.match(err(() => checkRecordFilter({ 'meta.bytes': { $lt: 10 } })), /a filter on one record has no meta/);
});

test('fields: the record without them; its id and only the paths given 1; all but those given 0', () => {
  const { s } = world();
  const split = record(ana, { kind: K['zap-goal'], at: 1, body: { zap: [{ to: ben.identity, weight: 1 }, { to: ana.identity, weight: 3 }] } });
  assert.deepEqual(s.publish(split), { ok: true });
  const where = { id: split.id };
  const one = (fields?: Record<string, 0 | 1>) => s.answer(fields ? { where, fields } : { where })[0];
  assert.deepEqual(one(), split);
  const { sig: _, ...unsigned } = split;
  assert.deepEqual(one({ sig: 0 }), unsigned);
  assert.deepEqual(one({ published: 1, 'body.zap': 1 }), { id: split.id, published: split.published, body: split.body });
  // Through an array of objects, from each element.
  assert.deepEqual(one({ 'body.zap.to': 1 }), { id: split.id, body: { zap: [{ to: ben.identity }, { to: ana.identity }] } });
  assert.deepEqual(one({ 'body.zap.weight': 0, sig: 0 })!.body, { zap: [{ to: ben.identity }, { to: ana.identity }] });
  // What the record doesn't have is left out.
  assert.deepEqual(one({ expires: 1, 'body.title': 1 }), { id: split.id });
  assert.deepEqual(one({ id: 1 }), { id: split.id });
  // meta values go with either mode.
  assert.deepEqual(one({ sig: 0, 'meta.hash': 1 }), { ...unsigned, meta: { hash: 'sha2-256' } });
  assert.deepEqual(one({ 'meta.hash': 1 }), { ...split, meta: { hash: 'sha2-256' } });
  // query() finds the whole records, whatever fields says.
  assert.deepEqual(s.query({ where, fields: { id: 1 } }), [split]);
});

test('fields: what is refused', () => {
  const bad = (fields: unknown, where: object = {}) => err(() => checkQuery({ where, fields }));
  assert.match(bad({}), /at least one path/);
  assert.match(bad([]), /at least one path/);
  assert.match(bad({ sig: 0, 'body.title': 1 }), /all 1, to send only them, or all 0/);
  assert.match(bad({ id: 1, sig: 0 }), /all 1, to send only them, or all 0/);
  assert.match(bad({ id: 0 }), /id is always sent/);
  assert.match(bad({ 'meta.bytes': 0 }), /meta is only sent when asked for/);
  assert.match(bad({ sig: true }), /is 1 \(send it\) or 0/);
  assert.match(bad({ body: 1, 'body.title': 1 }), /body and body.title overlap/);
  assert.match(bad({ address: 1 }), /unknown path address/);
  assert.match(bad({ 'sig.x': 0 }), /unknown path sig.x/);
  assert.match(bad({ 'body.Title': 1 }), /unknown path/);
  assert.match(bad({ 'meta.score': 1 }), /needs \$text/);
  assert.equal(bad({ 'meta.score': 1 }, { $text: 'x' }), 'no error');
  assert.equal(bad({ nonce: 0, sig: 0, 'body.content': 0, 'meta.bytes': 1 }), 'no error');
  assert.match(err(() => checkCountQuery({ where: {}, fields: { id: 1 } })), /a count has no fields/);
});

test('project without a store reads meta from the record alone', () => {
  const e: AnkhRecord = record(ana, { slot: 's', at: 1 });
  assert.deepEqual(project(e, { id: 1, 'meta.address': 1, 'meta.alg': 1 }), { id: e.id, meta: { address: addressOf(e) } });
});

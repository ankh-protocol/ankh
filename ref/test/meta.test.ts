import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AnkhError, b32, byteLength, timestamp } from '../src/codec.ts';
import { DELETION_KIND, KEY_KIND, SPACE_KIND } from '../src/kinds.ts';
import { addressOf, uriOf, type AnkhRecord } from '../src/record.ts';
import { acceptOf, checkCountQuery, checkQuery, checkRecordFilter, CORE_META, DEFAULT_LIMITS, project } from '../src/query.ts';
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

test('a record\'s forms are for accept, not meta: no meta.did, meta.root, meta.alg, meta.cid or meta.hash (01 §4)', () => {
  for (const name of ['did', 'root', 'alg', 'cid', 'hash']) {
    assert.match(err(() => checkQuery({ where: { ['meta.' + name]: 'x' } })), new RegExp('^unsupported: this relay doesn\'t give meta\\.' + name));
  }
});

test('accept: what a client can check, the defaults what this version defines (06 §7)', () => {
  const { s } = world();
  const e = record(ana, { at: 1, body: text('hi') });
  assert.deepEqual(s.publish(e), { ok: true });
  const all = ids(s.query({ where: {} }));
  assert.equal(all.length, 3, 'a statement and two key records');
  const defaults = { did: ['key'], root: ['slhdsa-sha2-128s-pub'], alg: ['falcon-512-pub'], cid: ['raw/sha2-256'] };
  const q = (accept: unknown, where: object = {}) => ids(s.query({ where, accept }));
  assert.deepEqual(q(defaults), all, 'the defaults written out are no accept at all');
  assert.deepEqual(q({}), all);
  // Values the relay doesn't know are dropped, and members it doesn't know ignored.
  assert.deepEqual(q({ ...defaults, alg: ['falcon-512-pub', 'mldsa-44-pub'], enc: ['mlkem-1024-pub'], later: { any: 'thing' } }), all);
  // Only names it doesn't know: no record signed by a signing key, but key records, which the root signs.
  assert.deepEqual(q({ alg: ['mldsa-44-pub'] }), ids(s.query({ where: { kind: KEY_KIND } })));
  assert.deepEqual(q({ alg: [] }), ids(s.query({ where: { kind: KEY_KIND } })));
  assert.deepEqual(q({ root: ['slhdsa-sha2-256s-pub'] }), []);
  assert.deepEqual(q({ did: ['web'] }), []);
  // Every CID here is raw, of SHA-256: a client that reads only another type checks none of these.
  assert.deepEqual(q({ cid: ['raw/sha3-256'] }), []);
  assert.deepEqual(q({ cid: ['json/sha2-256'] }), [], 'the json codec\'s, which this version doesn\'t support');
  // What else makes a record unsupported (01 §8) is accept's too: each version it replaces, its space's kind
  // and its space's owner. These records are no store's, only what accept is asked of.
  const sha3 = 'b' + b32.encode(new Uint8Array([0x01, 0x55, 0x16, 0x20, ...new Array(32).fill(7)]));
  const space = (owner: string, kind: string) => `ankh:${owner}/${kind}/qk4ftwz7hd2ne`;
  const sees = (x: Partial<AnkhRecord>, accept: Record<string, string[]> = {}) => s.accepts({ ...e, ...x } as AnkhRecord, acceptOf({ accept }));
  assert.ok(sees({ prev: [e.id] }) && sees({ space: space(ben.identity, SPACE_KIND) }));
  assert.ok(!sees({ prev: [e.id, sha3] }), 'a version it replaces whose id is of SHA3-256');
  assert.ok(sees({ prev: [e.id, sha3] }, { cid: ['raw/sha2-256', 'raw/sha3-256'] }));
  assert.ok(!sees({ space: space(ben.identity, sha3) }), 'a space of a kind of SHA3-256');
  assert.ok(!sees({ space: space('did:web:example.com', SPACE_KIND) }), 'a space whose owner is of another DID method');
  assert.ok(!sees({ space: space(ben.identity, SPACE_KIND) }, { root: [] }), 'a space whose owner\'s root it can\'t check');
  // Counts count what accept lets through.
  assert.equal(s.count({ where: {}, accept: { alg: [] } }), 2);
  assert.equal(s.count({ where: {}, accept: { did: ['web'] } }), 0);
  assert.equal(s.count({ where: {} }), 3);
  // Subqueries select only from what accept lets through. Every record here is in this version's forms, so
  // pretend the client can't check key records, and nothing else, to see a join lose what it selects from.
  const joined = { kind: K.statement, key: { $in: { $from: { kind: KEY_KIND }, $select: 'slot' } } };
  assert.deepEqual(ids(s.query({ where: joined })), ids([e]));
  const accepts = s.accepts.bind(s);
  s.accepts = (x, a) => (a.alg.has('pretend') ? x.kind !== KEY_KIND : true) && accepts(x, a);
  const pretend = { alg: ['falcon-512-pub', 'pretend'] };
  assert.deepEqual(ids(s.query({ where: { kind: K.statement }, accept: pretend })), ids([e]));
  assert.deepEqual(ids(s.query({ where: joined, accept: pretend })), []);
  s.accepts = accepts;
  // So do subscriptions.
  const live = s.live({ where: { kind: K.statement }, accept: { alg: ['mldsa-44-pub'] } });
  assert.equal(live.matches(e), false);
  assert.equal(s.live({ where: { kind: K.statement } }).matches(e), true);
});

test('accept: what is refused', () => {
  assert.equal(err(() => checkQuery({ where: {}, accept: { did: ['key'], later: 5 } })), 'no error', 'a member a later version adds');
  assert.equal(err(() => checkCountQuery({ where: {}, accept: { alg: [] } })), 'no error');
  assert.match(err(() => checkQuery({ where: {}, accept: ['key'] })), /^invalid: accept is an object/);
  assert.match(err(() => checkQuery({ where: {}, accept: { did: 'key' } })), /^invalid: accept: did is an array of strings/);
  assert.match(err(() => checkQuery({ where: {}, accept: { cid: [1] } })), /^invalid: accept: cid is an array of strings/);
});

test('meta.received is when the store took a record, by its clock, which conditions compare', () => {
  const { s, later, now } = world();
  const early = record(ben, { at: 2, body: text('on time') });
  const late = record(ana, { at: 1, body: text('backdated') });
  const back = record(ana, { at: 3, body: text('the clock was set back') });
  assert.deepEqual(s.publish(early), { ok: true });
  later(5_000);
  assert.deepEqual(s.publish(late), { ok: true });
  const where = { kind: K.statement };
  assert.deepEqual(ids(s.query({ where: { ...where, 'meta.received': { $gte: timestamp(now()) } } })), ids([late]));
  later(-60_000);
  assert.deepEqual(s.publish(back), { ok: true });
  assert.deepEqual(s.answer({ where: { id: back.id }, fields: { id: 1, 'meta.received': 1 } }), [{ id: back.id, meta: { received: timestamp(now()) } }]);
  assert.match(err(() => checkQuery({ where: { 'meta.received': { $gt: 5 } } })), /compare it with a timestamp/);
  // It isn't an order, so nothing sorts by it.
  for (const m of ['meta.received', 'meta.bytes']) assert.match(err(() => checkQuery({ where, sort: { [m]: 1 } })), /sort is by published, updated, meta.seq, a body path/);
});

test('meta.seq is the order the store took records in, whatever their dates, the clock and deletions do', () => {
  const { s, later } = world();
  const where = { kind: K.statement };
  const all = () => s.answer({ where, sort: { 'meta.seq': 1 }, fields: { id: 1, 'meta.seq': 1 } }).map((e) => ({ id: e.id, seq: e.meta!.seq as number }));
  const took: string[] = [];
  const take = (n: number) => {
    const e = record(ana, { at: 100 - n, body: text(`arrival ${n}`) });
    assert.deepEqual(s.publish(e), { ok: true });
    took.push(e.id);
    return e;
  };
  // All in one millisecond, then with the clock set back, then past where it was.
  for (let i = 0; i < 5; i++) take(i);
  later(-60_000);
  for (let i = 5; i < 7; i++) take(i);
  later(120_000);
  take(7);
  const before = all();
  assert.deepEqual(before.map((e) => e.id), took);
  assert.ok(before.every((e, i) => i === 0 || e.seq > before[i - 1]!.seq));
  assert.deepEqual(s.query({ where, sort: { 'meta.seq': -1 } }).map((e) => e.id), [...took].reverse());
  // The last one is deleted, and still nothing takes its number.
  const { id, seq } = before.at(-1)!;
  s.backend.delete(id);
  take(9);
  assert.ok(all().at(-1)!.seq > seq);
  // Taken again, a record keeps its place.
  const third = before[2]!;
  assert.equal((s.put(s.get(third.id)!) as { duplicate?: boolean }).duplicate, true);
  assert.deepEqual(all()[2], third);
  // Reading a log a page at a time, as it grows, finds each record once, in order.
  const read: string[] = [];
  let since = 0;
  for (let i = 10; i < 20; i++) {
    const page = s.answer({ where: { ...where, 'meta.seq': { $gt: since } }, sort: { 'meta.seq': 1 }, limit: 2, fields: { id: 1, 'meta.seq': 1 } });
    read.push(...page.map((e) => e.id));
    since = (page.at(-1)?.meta?.seq as number | undefined) ?? since;
    take(i);
  }
  assert.deepEqual(read, all().map((e) => e.id).slice(0, read.length));
  assert.equal(read.length, 17, 'all that had arrived by the last page');
});

test('a store restored from a backup gives no meta.seq it gave since the backup was made (01 §4.2)', () => {
  let now = T0 + 10_000_000;
  const seqs = (s: ReturnType<typeof storeWith>) => s.answer({ where: { kind: K.statement }, sort: { 'meta.seq': 1 }, fields: { id: 1, 'meta.seq': 1 } }).map((e) => e.meta!.seq as number);
  const [lost, restored] = [storeWith(() => now, [ana]), storeWith(() => now, [ana])];
  now += 10;
  for (let i = 0; i < 5; i++) assert.deepEqual(lost.publish(record(ana, { at: i, body: text(`lost ${i}`) })), { ok: true });
  now += 10;
  assert.deepEqual(restored.publish(record(ana, { at: 9, body: text('after') })), { ok: true });
  assert.ok(seqs(restored)[0]! > seqs(lost).at(-1)!);
});

test('meta.uri is a record\'s one URI: its address if addressable, or its author and id', () => {
  const { s } = world();
  const art = record(ana, { slot: 'why', at: 1 });
  const st = record(ana, { at: 2, body: text('hi') });
  for (const e of [art, st]) assert.deepEqual(s.publish(e), { ok: true });
  for (const e of [art, st]) assert.deepEqual(ids(s.query({ where: { 'meta.uri': uriOf(e) } })), ids([e]));
  const kinds = { author: ana.identity, kind: { $in: [K.article, K.statement] } };
  assert.deepEqual(s.answer({ where: kinds, fields: { id: 1, 'meta.uri': 1 } }), [
    { id: st.id, meta: { uri: `ankh:${ana.identity}/${st.id}` } },
    { id: art.id, meta: { uri: addressOf(art) } },
  ]);
  assert.deepEqual(ids(s.query({ where: { ...kinds, slot: { $exists: true } } })), ids([art]), 'the addressable ones have a slot');
});

test('meta paths: relays refuse those they don\'t give, and filters on one record have none', () => {
  assert.match(err(() => checkQuery({ where: { 'meta.address': 'x' } })), /^unsupported: this relay doesn't give meta.address/);
  const { bytes: _, ...withoutBytes } = CORE_META;
  assert.match(err(() => checkQuery({ where: { 'meta.bytes': { $lt: 10 } } }, DEFAULT_LIMITS, withoutBytes)), /^unsupported: this relay doesn't give meta.bytes/);
  assert.match(err(() => checkQuery({ where: {}, fields: { 'meta.bytes': 1 } }, DEFAULT_LIMITS, withoutBytes)), /^unsupported: /);
  assert.equal(err(() => checkQuery({ where: { 'meta.lang': 'en' } }, DEFAULT_LIMITS, { ...CORE_META, lang: 'string' })), 'no error');
  assert.match(err(() => checkQuery({ where: { 'meta.lang': 'en' } })), /^unsupported: /);
  assert.match(err(() => checkQuery({ where: { 'meta.Lang': 'en' } })), /^invalid: not a meta field/);
  assert.match(err(() => checkQuery({ where: { 'meta.bytes.x': 1 } })), /^invalid: not a meta field/);
  assert.match(err(() => checkQuery({ where: { meta: 1 } })), /^invalid: unknown field meta/);
  assert.match(err(() => checkQuery({ where: { $text: 'x', 'meta.score': { $gt: 1 } } })), /only sorted on and sent/);
  assert.match(err(() => checkQuery({ where: { 'meta.uri': { $all: ['a', 'b'] } } })), /could never match/);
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
  assert.deepEqual(one({ sig: 0, 'meta.bytes': 1 }), { ...unsigned, meta: { bytes: byteLength(split) } });
  assert.deepEqual(one({ 'meta.bytes': 1 }), { ...split, meta: { bytes: byteLength(split) } });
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
  assert.deepEqual(project(e, { id: 1, 'meta.uri': 1, 'meta.received': 1 }), { id: e.id, meta: { uri: uriOf(e) } });
});

// 01 §4.1: keys limited by `allow`, a filter that every record they sign must match.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAuth, RELAY_OPERATIONS } from '../src/auth.ts';
import { canonical, cidOf } from '../src/codec.ts';
import { formatAddress } from '../src/address.ts';
import { checkRecord, createRecord, keySlot, limitedSigner } from '../src/record.ts';
import { AUTH_KIND, checkDefinition, DELETION_KIND } from '../src/kinds.ts';
import { resolveKey } from '../src/keys.ts';
import { checkRecordFilter, type Filter } from '../src/query.ts';
import { validateRecord } from '../src/validate.ts';
import { at, record, K, makeIdentity, storeWith, T0, testKinds } from './helpers.ts';

const app = makeIdentity('allow');
const chessArticle = formatAddress(app.identity, K.essay, 'chess');
/**
 * New notes tagged chess, and go if they like; the essay at slot `chess`;
 * and deleting that essay. `note` indexes nothing, so this also checks that
 * a key's allow is decided from the record itself.
 */
const allow: Filter = {
  $or: [
    { kind: K.note, 'body.topics': { $all: ['chess'], $only: ['chess', 'go'] } },
    { kind: K.essay, slot: 'chess' },
    { kind: DELETION_KIND, 'body.ids': { $exists: false }, 'body.addresses': { $only: [chessArticle] } },
  ],
};
const grant = app.issue(1, { allow });
const chess = app.limited(1, allow);
const note = (topics: string[], ms = 1) => record(app, { kind: K.note, at: ms, body: { content: 'e4', topics }, signer: chess });
const code = (e: unknown, keyRecords: unknown[] = [grant]) => {
  const v = validateRecord(e, keyRecords, testKinds);
  return v.valid ? 'valid' : v.code;
};
/** A copy of the grant with another allow, at the slot that allow gives, re-hashed but not re-signed. */
const withAllow = (a: unknown) => {
  const e = { ...grant, body: { ...grant.body, allow: a } } as Record<string, unknown>;
  e.slot = cidOf({ author: app.identity, body: { allow: a, publicKey: grant.body.publicKey } });
  e.id = cidOf(e, 'id', 'sig');
  return () => checkRecord(e, testKinds);
};

test('a limited key\'s key record is at the CID of its author, allow and key, which its records name', () => {
  const key = app.signing(1).key;
  assert.equal(grant.slot, cidOf({ author: app.identity, body: { allow, publicKey: key } }));
  assert.equal(grant.slot, keySlot(app.identity, key, allow));
  assert.notEqual(grant.slot, keySlot(app.identity, key));
  assert.equal(chess.id, grant.slot);
  assert.equal(note(['chess']).key, grant.slot);
  assert.deepEqual(resolveKey(app.identity, grant.slot, [grant])?.allow, allow);
});

test('a limited key signs only what its allow matches, indexed or not', () => {
  assert.equal(code(note(['chess'])), 'valid');
  assert.equal(code(note(['go', 'chess'])), 'valid');
  assert.equal(code(note(['go'])), 'invalid', 'missing chess');
  assert.equal(code(note(['chess', 'news'])), 'invalid', 'news is not allowed');
  assert.equal(code(record(app, { kind: K.note, body: { content: 'e4' }, signer: chess })), 'invalid', 'no topics');
  assert.equal(code(record(app, { kind: K.statement, body: { content: 'hi', topics: ['chess'] }, signer: chess })), 'invalid', 'another kind');

  const first = record(app, { slot: 'chess', at: 1, signer: chess });
  assert.equal(code(first), 'valid');
  assert.equal(code(record(app, { slot: 'chess', at: 2, edits: first, signer: chess })), 'valid', 'edits at its slot');
  assert.equal(code(record(app, { slot: 'other', at: 1, signer: chess })), 'invalid');

  const deletion = (targets: string[]) => createRecord({ author: app.identity, signer: chess, kind: DELETION_KIND, published: at(3), body: { addresses: targets } });
  assert.equal(code(deletion([chessArticle])), 'valid');
  assert.equal(code(deletion([chessArticle, formatAddress(app.identity, K.essay, 'other')])), 'invalid', 'every target must be allowed');
});

test('a key limited to signing in for queries can\'t add operations, or leave them out (01 §4.1, 09 §8)', () => {
  const url = 'https://relay.example.com/';
  const { query, publish } = RELAY_OPERATIONS;
  const allow = { kind: AUTH_KIND, 'body.url': url, 'body.kinds': { $only: [query] } };
  const signer = app.limited(1, allow);
  const signIn = (kinds?: string[]) => code(createAuth({ author: app.identity, signer, url, kinds, now: T0 }), [app.issue(1, { allow })]);
  assert.equal(signIn([query]), 'valid');
  assert.equal(signIn([query, publish]), 'invalid');
  assert.equal(signIn([publish]), 'invalid');
  assert.equal(signIn(), 'invalid');
});

test('the same key issued without allow is another grant, at the CID of its author and key alone', () => {
  assert.equal(code(record(app, { kind: K.note, body: { content: 'e4', topics: ['news'] } }), [app.issue(0)]), 'valid');
  const plain = app.issue(1);
  assert.equal(plain.slot, cidOf({ author: app.identity, body: { publicKey: app.signing(1).key } }));
  assert.equal(plain.slot, keySlot(app.identity, app.signing(1).key));
  assert.equal(code(record(app, { kind: K.note, body: { content: 'e4', topics: ['news'] }, n: 1 }), [grant, plain]), 'valid');
  assert.equal(code(note(['news']), [grant, plain]), 'invalid', 'naming the limited grant');
});

test('allow can\'t change between versions, since the slot covers it', () => {
  // The same slot with another allow, or none, breaks the slot rule.
  const forged = { ...grant, body: { ...grant.body, allow: { kind: K.note } } };
  forged.id = cidOf(forged, 'id', 'sig');
  assert.throws(() => checkRecord(forged, testKinds), /slot/);
  const dropped = { ...grant, body: { publicKey: grant.body.publicKey } };
  dropped.id = cidOf(dropped, 'id', 'sig');
  assert.throws(() => checkRecord(dropped, testKinds), /slot/);

  // Renewing keeps it.
  const renewed = app.issue(1, { at: 5, edits: grant, until: 1_000_000, allow });
  assert.equal(renewed.slot, grant.slot);
  assert.equal(code(note(['chess']), [grant, renewed]), 'valid');
});

test('a key can be limited to records that name one client (02 §2.9)', () => {
  const lantern = formatAddress(app.identity, K.essay, 'lantern');
  const only: Filter = { client: lantern };
  const by = (client?: string) => validateRecord(record(app, { signer: limitedSigner(app.signing(1), only), client }), [app.issue(1, { allow: only })], testKinds).valid;
  assert.equal(by(lantern), true);
  assert.equal(by(), false);
  assert.equal(by(formatAddress(app.identity, K.essay, 'torch')), false);
});

test('allow is a filter on one record, of at most 8,192 bytes, whose operators take what they take', () => {
  assert.doesNotThrow(withAllow({ kind: K.note, expires: { $exists: false } }));
  assert.throws(withAllow({ author: { $in: { $from: { kind: K.follow }, $select: 'body.subject' } } }), /no subqueries/);
  for (const bad of [
    { 'body.topics': { $in: 'chess' } },
    { 'body.topics': {} },
    { 'body.topics': { $not: 1, chess: 2 } },
    { 'body.topics': { $and: [] } },
    { 'body.topics': { $Not: 1 } },
    { 'body.topics': { '$a.b': 1 } },
    { $eq: 1 },
    { $or: [] },
    { sig: 'x' },
    { work: { $exists: true } },
    { body: 'x' },
    { 'author.x': 1 },
    { 'body.$x': 1 },
    { 'Topics': 1 },
  ]) assert.throws(withAllow(bad), { code: 'invalid' }, JSON.stringify(bad));
  assert.throws(withAllow('chess'), /must be a filter/);
  assert.throws(withAllow([{ kind: K.note }]), /must be a filter/);
  const big = { 'body.topics': { $in: Array.from({ length: 900 }, (_, i) => 'topic-' + i) } };
  assert.ok(canonical(big).length > 8192);
  assert.throws(withAllow(big), /8192 bytes/);
});

test('allow can have ranges, all of whose bounds one value meets (03 §5.17)', () => {
  const by = (a: Filter, topics: string[] = ['go']) =>
    code(record(app, { kind: K.note, at: 1, body: { content: 'e4', topics }, signer: app.limited(1, a) }), [app.issue(1, { allow: a })]);
  assert.equal(by({ published: { $gte: at(1) } }), 'valid');
  assert.equal(by({ published: { $gt: at(1) } }), 'invalid');
  assert.equal(by({ published: { $lte: at(1) } }), 'valid');
  assert.equal(by({ published: { $lt: at(1) } }), 'invalid');
  assert.equal(by({ 'body.topics': { $gte: 'f', $lt: 'h' } }), 'valid');
  assert.equal(by({ 'body.topics': { $gte: 'f', $lt: 'h' } }, ['chess', 'news']), 'invalid', 'each bound is met, but not by one value');
  assert.equal(by({ 'body.topics': { $gte: 1 } }), 'invalid', 'a value of another type');
  // What's unknown beside a range stays so, whatever it's called.
  assert.equal(by({ 'body.topics': { $gte: 'f', $unheardOf: 1 } }), 'unsupported');
  assert.equal(by({ 'body.topics': { $gte: 'h', $unheardOf: 1 } }), 'invalid');
  assert.equal(by({ 'body.topics': { $range: 1 } }), 'unsupported');
});

test('what a later version may define in allow is well-formed, and what depends on it is unsupported (03 §5.17)', () => {
  /** What a note on go, or a record of another kind, is by a key with this allow. */
  const by = (a: Filter, kind = K.note) => code(record(app, { kind, at: 1, body: { content: 'e4', topics: ['go'] }, signer: app.limited(1, a) }), [app.issue(1, { allow: a })]);
  const later: Filter[] = [
    { 'body.topics': { $not: { $eq: 'chess' } } },
    { 'body.topics': { $elemMatch: { $eq: 'go' } } },
    { 'body.topics': { $autocomplete: 'g' } },
    { 'body.topics': { $unheardOf: { any: ['thing'] } } },
    { $text: 'e4' },
    { $unheardOf: 1 },
    { license: { $exists: false } },
    { 'meta.bytes': { $lt: 1000 } },
  ];
  for (const x of later) {
    const what = JSON.stringify(x);
    assert.throws(() => checkRecordFilter(x, true), { code: 'unsupported' }, what);
    assert.equal(by(x), 'unsupported', what);
    // What is known decides, where that's enough, in whatever order.
    assert.equal(by({ kind: K.note, ...x }), 'unsupported', what);
    assert.equal(by({ kind: K.note, ...x }, K.statement), 'invalid', what);
    assert.equal(by({ $and: [x, { kind: K.statement }] }), 'invalid', what);
    assert.equal(by({ $or: [x, { kind: K.note }] }), 'valid', what);
    assert.equal(by({ $or: [x, { kind: K.statement }] }), 'unsupported', what);
  }
  assert.equal(by({ 'body.topics': { $eq: 'chess', $unheardOf: 1 } }), 'invalid');

  const s = storeWith(T0 + 10_000, [app]);
  const a: Filter = { kind: K.note, 'body.topics': { $unheardOf: 'go' } };
  assert.ok(s.publish(app.issue(1, { allow: a })).ok, 'a relay keeps the key');
  const refused = s.publish(record(app, { kind: K.note, at: 1, body: { content: 'e4', topics: ['go'] }, signer: app.limited(1, a) }));
  assert.ok(!refused.ok && refused.code === 'unsupported', JSON.stringify(refused));
});

test('names in a filter are exempt from the rule on member names, and nowhere else', () => {
  const k0 = [app.issue(0)];
  // Outside a filter, the definition decides: a name with $ or . is no field of it.
  assert.equal(code(record(app, { kind: K.note, body: { content: 'x', $or: 'y' } as never }), k0), 'invalid');
  assert.equal(code(record(app, { kind: K.note, body: { content: 'x', 'a.b': 'y' } as never }), k0), 'invalid');
  // Nor is a name inherited from Object.prototype.
  assert.equal(code(record(app, { kind: K.note, body: { content: 'x', constructor: 'y' } as never }), k0), 'invalid');
});

test('a definition can give a field the type filter, with max, but not index it exact', () => {
  assert.doesNotThrow(() => checkDefinition({ name: 'x', body: { type: 'object', fields: { rule: { type: 'filter', max: 512 } } } }));
  assert.throws(() => checkDefinition({ name: 'x', body: { type: 'object', fields: { rule: { type: 'filter', min: 1 } } } }), /takes no min/);
  assert.throws(() => checkDefinition({ name: 'x', body: { type: 'object', fields: { rule: { type: 'filter', index: ['exact'] } } } }), /exact indexes/);
});

test('meta.deletes limits what a key deletes, whichever kind it deletes by (01 §4.1)', () => {
  const statement = record(app, { body: { content: 'e4' } });
  const other = record(app, { at: 1, body: { content: 'e5' } });
  /** The record's validity, signed by a key with this allow. */
  const by = (a: Filter, kind: string, body: Record<string, unknown>) =>
    code(record(app, { kind, at: 3, body: body as never, signer: app.limited(1, a) }), [app.issue(1, { allow: a })]);

  const nothing: Filter = { 'meta.deletes': { $exists: false } };
  assert.equal(by(nothing, K.statement, { content: 'hi' }), 'valid');
  assert.equal(by(nothing, K.correction, { content: 'hi' }), 'valid', 'a kind that can delete, not deleting');
  assert.equal(by(nothing, K.correction, { content: 'hi', replaces: statement.id }), 'invalid');
  assert.equal(by(nothing, DELETION_KIND, { ids: [statement.id] }), 'invalid');

  const only: Filter = { 'meta.deletes': { $only: [statement.id, chessArticle] } };
  assert.equal(by(only, DELETION_KIND, { ids: [statement.id], addresses: [chessArticle] }), 'valid');
  assert.equal(by(only, K.correction, { content: 'hi', replaces: statement.id }), 'valid');
  assert.equal(by(only, DELETION_KIND, { ids: [statement.id, other.id] }), 'invalid', 'every one must be allowed');
  assert.equal(by(only, K.statement, { content: 'hi' }), 'invalid');

});

test('a relay refuses what a limited key\'s allow doesn\'t match with invalid', () => {
  const s = storeWith(T0 + 10_000, [app]);
  const early = s.publish(note(['chess']));
  assert.ok(!early.ok && early.code === 'key-missing');
  assert.ok(s.publish(grant).ok);
  assert.ok(s.publish(note(['chess'])).ok);
  const refused = s.publish(note(['news']));
  assert.ok(!refused.ok && refused.code === 'invalid', JSON.stringify(refused));
});

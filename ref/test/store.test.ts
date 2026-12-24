import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { b32, canonical, rawCid, cidFromHash, cidOf, H, utf8 } from '../src/codec.ts';
import { addressOf, createRecord, type Body, type AnkhRecord } from '../src/record.ts';
import { ERROR_STATUS, publishResponse, type ErrorBody, type ErrorCode } from '../src/http.ts';
import { definitionBytes, DELETION_KIND, KEY_DEFINITION, KEY_KIND, kindOf, STANDARD_DEFINITIONS, type Definition } from '../src/kinds.ts';
import { publishRequest } from '../src/publish.ts';
import { currentOf, type DefinitionResult, type PutResult } from '../src/store.ts';
import { at, DEFINITIONS, record, K, makeIdentity, newStore, on, storeWith, T0, teach, testKinds, text } from './helpers.ts';

const erin = makeIdentity('erin');
const fred = makeIdentity('fred');
const me = erin.identity;

function ev(o: Parameters<typeof record>[1]): AnkhRecord {
  return record(erin, o);
}

/** A store that already has Erin's and Fred's first key records, and the test kinds. */
function store(now = T0 + 1_000_000) {
  return storeWith(now, [erin, fred]);
}

const contents = (es: AnkhRecord[]) => es.map((e) => e.body.content);
const code = (r: PutResult) => (r.ok ? 'ok' : r.code);

/** Assert that a relay answers a publish with an error, its code's status and, if given, a message. */
function refused(r: PutResult, code: ErrorCode, message?: RegExp) {
  const { status, body } = publishResponse('x', r);
  assert.equal((body as ErrorBody).error, code);
  assert.equal(status, ERROR_STATUS[code]);
  if (message) assert.match((body as ErrorBody).message ?? '', message);
  return body as ErrorBody;
}

test('a request to publish carries the definition of its record\'s kind, always, and the store learns the kind with the record', () => {
  const s = newStore(() => T0 + 1_000_000);
  const post = ev({ body: text('hi') });
  const request = publishRequest(post, testKinds);
  assert.deepEqual(request, { record: post, definitions: [DEFINITIONS.statement] });
  // Refused for want of the key record, it teaches the store nothing.
  refused(s.receive(request), 'key-missing');
  assert.equal(s.definition(K.statement), undefined);
  assert.equal(s.kindBytes(K.statement), undefined);
  // The kinds 04 §7 lists are no exception, though every store has them.
  refused(s.receive({ record: erin.issue(0), definitions: [] }), 'invalid', /definitions lacks that of/);
  assert.deepEqual(s.receive(publishRequest(erin.issue(0), testKinds)), { ok: true });
  refused(s.receive({ record: post, definitions: [] }), 'invalid', new RegExp(`definitions lacks that of ${K.statement}, which must be sent whether or not`));
  assert.deepEqual(s.receive(request), { ok: true });
  assert.equal(new TextDecoder().decode(s.kindBytes(K.statement)), canonical(DEFINITIONS.statement));
  assert.deepEqual(s.receive(request), { ok: true, duplicate: true });
  // It has the kind, and the very record, and still the definition must come.
  for (const record of [post, ev({ at: 1, body: text('again') })]) refused(s.receive({ record, definitions: [] }), 'invalid', /definitions lacks/);
});

test('a request to publish has exactly the definitions its record needs, in any form and order, and nothing else', () => {
  const s = store();
  const post = ev({ body: text('hi') });
  const no = (body: unknown, message: RegExp) => refused(s.receive(body), 'invalid', message);
  no(post, /has record and definitions, not id/);
  no([post], /is an object/);
  no({ definitions: [DEFINITIONS.statement] }, /record is missing/);
  no({ record: post }, /definitions must be an array/);
  no({ record: post, definitions: DEFINITIONS.statement }, /definitions must be an array/);
  no({ record: post, definitions: [DEFINITIONS.statement], relay: 'x' }, /not relay/);
  no({ record: post, definitions: [K.statement] }, /each must be an object/);
  no({ record: post, definitions: [DEFINITIONS.statement, DEFINITIONS.note] }, new RegExp(`doesn't need that of ${K.note}`));
  no({ record: post, definitions: [DEFINITIONS.statement, DEFINITIONS.statement] }, /is there twice/);
  no({ record: post, definitions: [{ ...DEFINITIONS.statement, name: 'remark' }] }, /definitions lacks/);
  // An invalid definition is refused, though the kind is its CID.
  const bad = { name: 'bad', storage: 'regular', body: { type: 'object', fields: { n: { type: 'integer', index: ['text'] } } } } as Definition;
  no({ record: ev({ kind: kindOf(bad), body: { n: 1 } }), definitions: [bad] }, /text indexes strings/);
  // A definition with its members in another order is the same definition.
  const reordered = Object.fromEntries(Object.entries(DEFINITIONS.statement).reverse());
  assert.deepEqual(s.receive({ record: post, definitions: [reordered] }), { ok: true });
});

test('a deletion comes with the definitions of the kinds of the addresses it deletes, which the store keeps too', () => {
  const s = store();
  const diary: Definition = { name: 'diary', storage: 'addressable', slot: { type: 'string' }, body: { type: 'object', fields: {} } };
  const deletion = ev({ kind: DELETION_KIND, at: 10, body: { addresses: [formatAddress(me, kindOf(diary), 'x'), formatAddress(me, K.article, 'y')] } });
  const known = (kind: string) => (kind === kindOf(diary) ? diary : testKinds(kind));
  const request = publishRequest(deletion, known);
  assert.deepEqual(request.definitions.map((d) => d.name).sort(), ['article', 'deletion', 'diary']);
  // Whichever is missing, whether the store has it or not.
  for (const d of request.definitions) refused(s.receive({ ...request, definitions: request.definitions.filter((x) => x !== d) }), 'invalid', new RegExp(`definitions lacks that of ${kindOf(d)}`));
  assert.equal(s.definition(kindOf(diary)), undefined);
  assert.deepEqual(s.receive(request), { ok: true });
  assert.equal(s.definition(kindOf(diary))?.name, 'diary', 'to pass the deletion on takes it');
  assert.throws(() => publishRequest(deletion, testKinds), /need the definition of/);
});

test('a refused record leaves no trace of its kind, even refused as it is stored', () => {
  const s = store();
  const memo: Definition = { name: 'memo', storage: 'regular', body: { type: 'object', fields: { content: { type: 'string', index: ['exact'] } } } };
  const lookup = (kind: string) => (kind === kindOf(memo) ? memo : testKinds(kind));
  const old = ev({ kind: kindOf(memo), at: 1, expires: 2, body: { content: 'gone' } });
  assert.equal(code(s.receive(publishRequest(old, lookup))), 'expired');
  assert.equal(s.definition(kindOf(memo)), undefined);
  const fresh = ev({ kind: kindOf(memo), at: 3, body: { content: 'here' } });
  assert.deepEqual(s.receive(publishRequest(fresh, lookup)), { ok: true });
  assert.deepEqual(s.query({ where: { 'body.content': 'here' } }).map((x) => x.id), [fresh.id], 'and is indexed once it is taken');
});

test('a store learns a kind from its definition\'s bytes, given by its kind', () => {
  const s = newStore(() => T0 + 1_000_000);
  assert.deepEqual(s.publish(erin.issue(0)), { ok: true });
  const post = ev({ body: text('hi') });
  refused(s.publish(post), 'invalid', /need the definition of/);
  assert.equal(s.kindBytes(K.statement), undefined, 'nothing to serve yet');
  const r = teach(s, DEFINITIONS.statement);
  assert.deepEqual(r, { ok: true });
  assert.equal(s.definition(K.statement)?.name, 'statement');
  assert.deepEqual(s.publish(post), { ok: true });
  // Given again, it is the same kind.
  assert.deepEqual(teach(s, DEFINITIONS.statement), { ok: true, duplicate: true });
  // Every kind 04 §7 lists is built in.
  for (const d of Object.values(STANDARD_DEFINITIONS)) assert.equal(s.definition(kindOf(d))?.name, d.name);
});

test('a store serves the bytes of every definition it has, built in or learned, at its kind', () => {
  const s = store();
  for (const d of [KEY_DEFINITION, DEFINITIONS.statement]) {
    const bytes = s.kindBytes(kindOf(d))!;
    assert.equal(new TextDecoder().decode(bytes), canonical(d));
    assert.equal(rawCid(bytes), kindOf(d), 'the bytes are what the CID names');
  }
  // A CID of other bytes, or of an object that isn't a definition it has, or of the json codec, names nothing it serves.
  assert.equal(s.kindBytes(rawCid(utf8('hello'))), undefined);
  assert.equal(s.kindBytes('b' + b32.encode(new Uint8Array([0x01, 0x80, 0x04, 0x12, 0x20, ...H(definitionBytes(KEY_DEFINITION))]))), undefined);
  assert.equal(s.kindBytes(cidOf({ a: 1 })), undefined);
  assert.equal(s.kindBytes('not a cid'), undefined);
});

test('a definition is refused unless its bytes hash to the kind and are a valid definition', () => {
  const s = store();
  const put = (kind: string, bytes: Uint8Array) => s.addDefinition(kind, bytes);
  const error = (r: DefinitionResult) => (r.ok ? [] : [r.code, r.message]);
  const note = definitionBytes(DEFINITIONS.note);
  assert.deepEqual(error(put(K.statement, note)), ['invalid', 'the bytes don\'t hash to the CID']);
  // The same definition, not in canonical form, has other bytes, so another CID.
  const loose = utf8(JSON.stringify(DEFINITIONS.statement, null, 2));
  assert.deepEqual(error(put(K.statement, loose)), ['invalid', 'the bytes don\'t hash to the CID']);
  assert.deepEqual(error(put('nope', note)), ['invalid', 'not a CID in the form 01 §2 allows']);
  // A CID of a codec or hash function it doesn't support is one it can't check the bytes against.
  const json = 'b' + b32.encode(new Uint8Array([0x01, 0x80, 0x04, 0x12, 0x20, ...H(note)]));
  assert.deepEqual(error(put(json, note)), ['unsupported', 'this relay supports only raw CIDs of SHA-256, which it can check the bytes against']);
  const sha3 = 'b' + b32.encode(new Uint8Array([0x01, 0x55, 0x16, 0x20, ...H(note)]));
  assert.deepEqual(error(put(sha3, note)), ['unsupported', 'this relay supports only raw CIDs of SHA-256, which it can check the bytes against']);
  // Bytes at their CID that aren't JSON are no definition.
  assert.deepEqual(error(put(rawCid(utf8('hello')), utf8('hello'))), ['invalid', 'the bytes aren\'t JSON']);
  const invalid = (d: unknown) => {
    const bytes = utf8(canonical(d));
    return error(put(cidOf(d as Record<string, unknown>), bytes));
  };
  const bad = { ...DEFINITIONS.statement, body: { ...DEFINITIONS.statement.body, fields: { ...DEFINITIONS.statement.body.fields, n: { type: 'integer', index: ['text'] } } } };
  assert.match(String(invalid(bad)[1]), /text indexes strings/);
  assert.match(String(invalid({ name: 'x', storage: 'regular' })[1]), /missing body/);
  assert.equal(s.definition(cidOf(bad)), undefined);
  // JSON that hashes to its CID but isn't an object, or isn't UTF-8, is no definition either.
  const array = utf8('[1]');
  assert.deepEqual(error(put(rawCid(array), array))[0], 'invalid');
  const latin1 = new Uint8Array([0x22, 0xe9, 0x22]);
  assert.deepEqual(error(put(rawCid(latin1), latin1)), ['invalid', 'the bytes aren\'t JSON']);
});

test('a store may refuse kinds it doesn\'t want, with kind-refused', () => {
  const s = storeWith(T0 + 1_000_000, [erin], { takesKind: (kind) => kind !== kindOf(widget) });
  const widget: Definition = { name: 'widget', storage: 'regular', body: { type: 'object', fields: { content: { type: 'string' } } } };
  const e = ev({ kind: kindOf(widget), body: { content: 'x' } });
  assert.deepEqual(publishResponse(e.id, s.receive({ record: e, definitions: [widget] })), { status: 403, body: { error: 'kind-refused', message: 'this relay doesn\'t take this kind' } });
  assert.equal(s.definition(kindOf(widget)), undefined);
  assert.deepEqual(s.receive(publishRequest(ev({ body: text('hi') }), testKinds)), { ok: true });
});

test('modes the store doesn\'t support are left out of a kind\'s indexes, and the answers to its records say so', () => {
  const s = storeWith(T0 + 1_000_000, [erin], { indexModes: ['exact', 'text'] });
  const place: Definition = {
    name: 'place',
    storage: 'regular',
    body: { type: 'object', fields: { title: { type: 'string', index: ['prefix', 'text'] }, region: { type: 'string', index: ['exact', 'geo'] } } },
  };
  // geo is a mode no document defines yet: the definition is valid, and the store leaves it out too.
  const unindexed = { 'body.title': ['prefix'], 'body.region': ['geo'] };
  const cafe = ev({ kind: kindOf(place), body: { title: 'Café on the corner', region: 'u4pruy' } });
  const answer = () => publishResponse(cafe.id, s.receive({ record: cafe, definitions: [place] }));
  assert.deepEqual(answer(), { status: 201, body: { id: cafe.id, unindexed } });
  assert.deepEqual(answer(), { status: 200, body: { id: cafe.id, duplicate: true, unindexed } });
  // What it does support is indexed; a $prefix is never decided.
  assert.deepEqual(s.query({ where: { 'body.region': 'u4pruy' } }).map((x) => x.id), [cafe.id]);
  assert.deepEqual(s.query({ where: { $text: 'corner' } }).map((x) => x.id), [cafe.id]);
  assert.deepEqual(s.query({ where: { 'body.title': { $prefix: 'caf' } } }), []);
});

test('regular records are named by their ids, with no versions', () => {
  const s = store();
  const a = ev({ body: text('a') });
  const b = ev({ at: 5, body: text('b') });
  assert.deepEqual(s.publish(a), { ok: true });
  assert.deepEqual(s.publish(b), { ok: true }, 'no address, so nothing forks');
  assert.deepEqual(contents(s.query({ where: { kind: K.statement } })), ['b', 'a']);
  assert.deepEqual(contents(s.query({ where: { kind: K.statement }, versions: 'all' })).sort(), ['a', 'b']);
  assert.equal(s.count({ where: { kind: K.statement } }), 2);
});

test('the latest updated is current; an edit that didn\'t name it says what it overwrote, and one that names both takes them in', () => {
  const s = store();
  const v1 = ev({ kind: K.profile, slot: '', body: { name: 'Erin' } });
  assert.deepEqual(s.publish(v1), { ok: true });
  assert.deepEqual(s.publish(v1), { ok: true, duplicate: true });
  const address = formatAddress(me, K.profile, '');

  // The phone edits; the laptop edits the same version without seeing it.
  const phoneEdit = ev({ kind: K.profile, slot: '', at: 10, prev: v1, body: { name: 'Erin', content: 'hi' } });
  const laptopEdit = ev({ kind: K.profile, slot: '', at: 11, prev: v1, body: { name: 'Erin G.' } });
  assert.deepEqual(s.publish(phoneEdit), { ok: true });
  // The later one is current, and the answer names the version it replaced unseen.
  const r = s.publish(laptopEdit);
  assert.deepEqual(r, { ok: true, overwrote: phoneEdit.id });
  assert.deepEqual(publishResponse(laptopEdit.id, r), { status: 201, body: { id: laptopEdit.id, overwrote: phoneEdit.id } });
  assert.equal(s.current(address)?.id, laptopEdit.id);
  // Publishing it again says nothing more.
  assert.deepEqual(s.publish(laptopEdit), { ok: true, duplicate: true });

  // The laptop takes in the phone's change, naming both.
  const both = ev({ kind: K.profile, slot: '', at: 12, prev: [phoneEdit, laptopEdit], body: { name: 'Erin G.', content: 'hi' } });
  assert.deepEqual(s.publish(both), { ok: true });
  assert.equal(s.current(address)?.id, both.id);
  assert.equal(s.query({ where: { kind: K.profile }, versions: 'all' }).length, 4, 'every version is kept, as history');
});

test('a version dated before the current one is kept as history, and the answer names the current one', () => {
  const s = store();
  const v1 = ev({ slot: 'x', body: text('v1') });
  const late = ev({ slot: 'x', at: 20, prev: v1, body: text('late') });
  const early = ev({ slot: 'x', at: 10, prev: v1, body: text('early') });
  for (const e of [v1, late]) s.publish(e);
  const r = s.publish(early);
  assert.deepEqual(r, { ok: true, current: late.id });
  assert.deepEqual(publishResponse(early.id, r), { status: 201, body: { id: early.id, current: late.id } });
  assert.deepEqual(contents(s.query({ where: { slot: 'x' } })), ['late']);
  // The same time breaks by id, so every store has the same current version.
  const a = ev({ slot: 'tie', at: 5, body: text('a') });
  const b = ev({ slot: 'tie', at: 5, body: text('b') });
  const [first, second] = [a, b].sort((x, y) => (x.id < y.id ? -1 : 1));
  for (const order of [[a, b], [b, a]]) {
    const t = store();
    for (const e of order) t.publish(e);
    assert.equal(t.current(addressOf(a))?.id, first!.id);
  }
  assert.notEqual(first!.id, second!.id);
});

test('prev is optional: a version that names nothing replaces the current one, and says so', () => {
  const s = store();
  const v1 = ev({ slot: 'x', body: text('v1') });
  s.publish(v1);
  // A client that doesn't care what's there writes anyway, keeping the published it had.
  const blind = ev({ slot: 'x', at: 30, published: 0, body: text('blind') });
  assert.equal(blind.prev, undefined);
  assert.deepEqual(s.publish(blind), { ok: true, overwrote: v1.id });
  assert.deepEqual(contents(s.query({ where: { slot: 'x' } })), ['blind']);
  // A second record at a slot, such as a repeated random slot, replaces the first and says so.
  const again = ev({ slot: 'x', at: 40, body: text('again') });
  assert.deepEqual(s.publish(again), { ok: true, overwrote: blind.id });
});

test('a version is taken without the versions its prev names, and a store given them later agrees', () => {
  const v1 = ev({ slot: 'a', body: text('v1') });
  const v2 = ev({ slot: 'a', at: 1, prev: v1, body: text('v2') });
  const s = store();
  assert.deepEqual(s.publish(v2), { ok: true });
  assert.deepEqual(s.publish(v1), { ok: true, current: v2.id });
  const t = store();
  for (const e of [v1, v2]) t.publish(e);
  assert.equal(s.current(addressOf(v1))?.id, t.current(addressOf(v1))?.id);
});

test('prev names versions at the same address, each once, dated before it, and published no earlier', () => {
  const s = store();
  const a = ev({ slot: 'a', at: 5 });
  const b = ev({ slot: 'b' });
  const post = ev({ body: text('regular') });
  for (const e of [a, b, post]) s.publish(e);
  refused(s.publish(ev({ slot: 'a', at: 6, prev: b })), 'invalid', /^prev names a version at another address/);
  refused(s.publish(ev({ slot: 'a', at: 6, prev: post })), 'invalid', /^prev names a version at another address/);
  refused(s.publish(ev({ slot: 'a', at: 6, prev: [a, a] })), 'invalid', /^prev names each version once/);
  // A version dated at or before one it replaces could never be current.
  refused(s.publish(ev({ slot: 'a', at: 5, published: 5, prev: a })), 'invalid', /^updated must be later than that of every version prev names/);
  // It keeps the earlier published, never a later one.
  refused(s.publish(ev({ slot: 'a', at: 60, published: 30, prev: a })), 'invalid', /^published must not be later than that of the versions prev names/);
  assert.deepEqual(s.publish(ev({ slot: 'a', at: 60, published: 0, prev: a })), { ok: true }, 'earlier is allowed, as when it takes in an older first version');
});

test('queries return current versions by default, ordered by published', () => {
  const s = store();
  const old = ev({ slot: '01a', body: text('old') });
  const newer = ev({ slot: '01b', at: 100, body: text('newer') });
  const oldEdited = ev({ slot: '01a', at: 200, prev: old, body: text('old, edited') });
  for (const e of [old, newer, oldEdited]) assert.equal(s.publish(e).ok, true);

  assert.deepEqual(contents(s.query({ where: { author: me, kind: K.article } })), ['newer', 'old, edited']);
  assert.deepEqual(contents(s.query({ where: { kind: K.article, slot: '01a' }, versions: 'all' })), ['old, edited', 'old']);
  assert.deepEqual(contents(s.query({ where: { kind: K.article, published: { $gte: at(50) } } })), ['newer']);
  assert.deepEqual(contents(s.query({ where: { kind: K.article }, limit: 1 })), ['newer']);
  assert.deepEqual(contents(s.query({ where: { kind: K.article }, sort: { updated: -1 } })), ['old, edited', 'newer']);
  assert.deepEqual(contents(s.query({ where: { kind: K.article }, sort: { published: 1 } })), ['old, edited', 'newer']);
});

test('follows are slots, so "who follows" and "whom do I follow" need no body', () => {
  const s = store();
  const follow = ev({ kind: K.follow, slot: fred.identity });
  s.publish(follow);
  assert.deepEqual(follow.body, {});
  assert.deepEqual(s.query({ where: { kind: K.follow, slot: fred.identity } }).map((e) => e.id), [follow.id]);
  // A second follow from a device that hadn't synced is the same address, so it replaces the first.
  const again = ev({ kind: K.follow, slot: fred.identity, at: 5 });
  assert.deepEqual(s.publish(again), { ok: true, overwrote: follow.id });
  assert.equal(s.count({ where: { kind: K.follow, slot: fred.identity } }), 1);
});

test('counts are of regular records and addresses, so an edited address counts once, and of versions with versions: "all"', () => {
  const s = store();
  const post = ev({ kind: K.post, slot: 'u5j4prqazvigh', body: text('a post') });
  const reply = record(fred, { kind: K.comment, slot: '54dcbsar33igy', body: text('a reply', on(post)) });
  const statement = ev({ body: text('a statement') });
  for (const e of [post, reply, statement]) assert.equal(s.publish(e).ok, true);
  const target = addressOf(post);
  const v1 = ev({ kind: K.reaction, slot: target, body: { content: '+' } });
  // Two devices edit the same reaction without syncing: one address, one current version.
  const a = ev({ kind: K.reaction, slot: target, at: 5, prev: v1, body: { content: '🔥' } });
  const b = ev({ kind: K.reaction, slot: target, at: 6, prev: v1, body: { content: '❤️' } });
  for (const e of [v1, a, b]) s.publish(e);
  s.publish(record(fred, { kind: K.reaction, slot: target, body: { content: '+' } }));
  s.publish(ev({ kind: K.reaction, slot: addressOf(reply), body: { content: '+' } }));

  assert.equal(s.count({ where: { kind: K.reaction, slot: target } }), 2, 'one per person reacting');
  assert.equal(s.count({ where: { kind: K.reaction, slot: target }, versions: 'all' }), 4);
  assert.equal(s.count({ where: { kind: K.reaction } }), 3);
  assert.equal(s.count({ where: { kind: K.comment, 'body.parent': target } }), 1, 'replies to the address, whatever version they saw');
  assert.equal(s.count({ where: { kind: K.statement } }), 1, 'regular records, one each');
  assert.equal(s.count({ where: { kind: cidOf({ nothing: true }) } }), 0);
  // A count is of everything that matches: it has no sort or limit.
  assert.throws(() => s.count({ where: {}, limit: 1 }), /a count has no limit/);
  assert.throws(() => s.count({ where: {}, sort: { published: -1 } }), /a count has no sort/);
});

test('deleting an address removes every version, refuses them again, and allows a later restart', () => {
  const s = store();
  const v1 = ev({ slot: 'gone', body: text('v1') });
  const v2 = ev({ slot: 'gone', at: 1, prev: v1, body: text('v2') });
  for (const e of [v1, v2]) s.publish(e);
  const del = ev({ kind: DELETION_KIND, at: 10, body: { addresses: [formatAddress(me, K.article, 'gone')] } });
  assert.deepEqual(s.publish(del), { ok: true });

  assert.deepEqual(s.query({ where: { kind: K.article }, versions: 'all' }), []);
  assert.equal(s.get(v1.id), undefined);
  assert.equal(code(s.publish(v1)), 'deleted');
  assert.equal(code(s.publish(v2)), 'deleted');
  // An edit made after the deletion, by a device that hadn't seen it, keeps the address's published, so it can't come back either, with prev or without.
  assert.equal(code(s.publish(ev({ slot: 'gone', at: 20, prev: v2, body: text('v3') }))), 'deleted');
  assert.equal(code(s.publish(ev({ slot: 'gone', at: 20, published: 0, body: text('v3, blind') }))), 'deleted');
  assert.deepEqual(s.query({ where: { kind: DELETION_KIND } }).map((e) => e.id), [del.id], 'the tombstone stays');
  // An address first published at the deletion's time is deleted with it; one published after starts the address again.
  assert.equal(code(s.publish(ev({ slot: 'gone', at: 10, body: text('same time') }))), 'deleted');
  assert.equal(code(s.publish(ev({ slot: 'gone', at: 20, body: text('new start') }))), 'ok');
});

test('deleting by id removes a regular record, and refuses it again, even before it arrives', () => {
  const s = store();
  const post = ev({ body: text('oops') });
  const later = ev({ at: 1, body: text('not yet here') });
  s.publish(post);
  const del = ev({ kind: DELETION_KIND, at: 10, body: { ids: [post.id, later.id], content: 'Posted by mistake.' } });
  assert.deepEqual(s.publish(del), { ok: true });
  assert.equal(s.get(post.id), undefined);
  assert.deepEqual(s.query({ where: { kind: K.statement } }), []);
  refused(s.publish(post), 'deleted', /was deleted/);
  refused(s.publish(later), 'deleted', /was deleted/);
  assert.equal(s.count({ where: { kind: K.statement } }), 0);
});

test('a deletion by id never removes another author\'s record or a deletion, and ids of key records, which are addressable, delete nothing', () => {
  const s = store();
  const fredsPost = record(fred, { body: text('Fred\'s') });
  const fredsLater = record(fred, { at: 1, body: text('Fred\'s, later') });
  s.publish(fredsPost);
  const first = ev({ kind: DELETION_KIND, at: 5, body: { ids: [ev({ body: text('x') }).id] } });
  s.publish(first);
  const ids = [fredsPost.id, fredsLater.id, erin.issue(0).id, first.id];
  const del = ev({ kind: DELETION_KIND, at: 10, body: { ids } });
  assert.equal(code(s.publish(del)), 'ok', 'valid: the ids name records the deletion\'s rules don\'t let it remove');
  assert.equal(s.get(fredsPost.id)?.id, fredsPost.id);
  assert.equal(code(s.publish(fredsLater)), 'ok');
  for (const id of [erin.issue(0).id, first.id]) assert.equal(s.get(id)?.id, id);
  // Key records can't be deleted by address either.
  refused(s.publish(ev({ kind: DELETION_KIND, at: 11, body: { addresses: [formatAddress(me, KEY_KIND, erin.signing(0).id)] } })), 'invalid', /records of kind key can't be deleted/);
});

/** Kinds whose definitions set deleters or publish (04 §3.2). */
const RECEIPT: Definition = { name: 'receipt', storage: 'regular', deleters: [], body: { type: 'object', fields: { content: { type: 'string' } } } };
const BADGE: Definition = { name: 'badge', storage: 'addressable', slot: { type: 'string' }, deleters: [], body: { type: 'object', fields: { content: { type: 'string' } } } };
const PRESENCE: Definition = { name: 'presence', storage: 'regular', publish: 'pass', body: { type: 'object', fields: { status: { type: 'string', values: ['online', 'away'] } } } };
const RECEIPT_KIND = kindOf(RECEIPT);
const BADGE_KIND = kindOf(BADGE);
const PRESENCE_KIND = kindOf(PRESENCE);
function flagged() {
  const s = store();
  for (const d of [RECEIPT, BADGE, PRESENCE]) assert.deepEqual(teach(s, d), { ok: true });
  return s;
}

test('a kind that isn\'t deletable: deletions can\'t name its addresses, and its ids delete nothing', () => {
  const s = flagged();
  const badge = ev({ kind: BADGE_KIND, slot: 'early-adopter', body: { content: '🏅' } });
  const receipt = ev({ kind: RECEIPT_KIND, body: { content: 'paid' } });
  const later = ev({ kind: RECEIPT_KIND, at: 1, body: { content: 'paid again' } });
  for (const e of [badge, receipt]) assert.deepEqual(s.publish(e), { ok: true });
  refused(s.publish(ev({ kind: DELETION_KIND, at: 10, body: { addresses: [formatAddress(me, BADGE_KIND, 'early-adopter')] } })), 'invalid', /records of kind badge can't be deleted/);
  // By id, the deletion is valid, since the verifier may not have the record, but it removes nothing, now or when it arrives.
  assert.equal(code(s.publish(ev({ kind: DELETION_KIND, at: 11, body: { ids: [receipt.id, later.id] } }))), 'ok');
  assert.equal(s.get(receipt.id)?.id, receipt.id);
  assert.equal(code(s.publish(later)), 'ok');
  // Deletions themselves aren't deletable.
  const first = ev({ kind: DELETION_KIND, at: 12, body: { ids: [ev({ body: text('x') }).id] } });
  s.publish(first);
  s.publish(ev({ kind: DELETION_KIND, at: 13, body: { ids: [first.id] } }));
  assert.equal(s.get(first.id)?.id, first.id);
});

test('a kind that isn\'t stored: validated and accepted, but never stored or returned', () => {
  const s = flagged();
  const online = ev({ kind: PRESENCE_KIND, body: { status: 'online' } });
  const r = s.publish(online);
  assert.deepEqual(r, { ok: true, stored: false });
  assert.deepEqual(publishResponse(online.id, r), { status: 202, body: { id: online.id } });
  assert.deepEqual(s.query({ where: { kind: PRESENCE_KIND } }), []);
  assert.deepEqual(s.query({ where: { kind: PRESENCE_KIND }, versions: 'all' }), []);
  assert.equal(s.count({ where: { kind: PRESENCE_KIND } }), 0);
  assert.equal(s.get(online.id), undefined);
  // It is still checked like any record.
  refused(s.publish(ev({ kind: PRESENCE_KIND, body: { status: 'busy' } })), 'invalid', /body.status: must be one of/);
  // Sent again, it is accepted again, not a duplicate: nothing was kept.
  assert.deepEqual(s.publish(online), { ok: true, stored: false });
});

test('expired records are refused and stop being served', () => {
  let now = T0 + 10_000;
  const live = storeWith(() => now, [erin]);
  const typing = ev({ kind: K.typing, expires: 30_000, body: {} });
  assert.equal(live.publish(typing).ok, true);
  assert.equal(live.query({ where: { kind: K.typing } }).length, 1);
  now = T0 + 30_000;
  assert.equal(live.query({ where: { kind: K.typing } }).length, 0);
  assert.equal(live.get(typing.id), undefined);
  assert.equal(code(live.publish(ev({ kind: K.typing, at: 1, expires: 20_000, body: {} }))), 'expired');
});

test('records dated more than ten minutes after the store\'s clock are refused until their time comes', () => {
  let now = T0 + 10_000;
  const s = storeWith(() => now, [erin]);
  const soon = ev({ at: 10_000 + 10 * 60_000, body: text('just in time') });
  const later = ev({ at: 10_000 + 10 * 60_000 + 1, body: text('too early') });
  assert.equal(code(s.publish(soon)), 'ok');
  refused(s.publish(later), 'future', /more than ten minutes from now/);
  // Nothing is wrong with the record: once its time is near, it is taken.
  now += 1;
  assert.equal(code(s.publish(later)), 'ok');
});

test('key records: needed before the records they sign, and revocation stops records made after it', () => {
  let now = T0 + 1_000;
  const s = newStore(() => now);
  const k1 = erin.issue(1, { at: 50 });
  const post = ev({ at: 60, n: 1, body: text('after') });
  refused(s.publish(post), 'invalid', /need the definition of/);
  // Key 0, and the test kinds.
  s.publish(erin.issue(0));
  for (const d of Object.values(DEFINITIONS)) teach(s, d);
  assert.equal(refused(s.publish(post), 'key-missing').key, post.key);

  assert.equal(s.publish(k1).ok, true);
  assert.equal(s.publish(post).ok, true);
  assert.deepEqual(s.query({ where: { author: me, kind: KEY_KIND, slot: k1.slot } }).map((e) => e.id), [k1.id]);

  // The root retires the key: records the relay already has stay, and ones made since are refused.
  const retired = erin.issue(1, { at: 70, prev: k1, until: 70 });
  assert.equal(s.publish(retired).ok, true);
  assert.equal(s.get(post.id)?.id, post.id);
  const late = ev({ at: 80, n: 1, body: text('late') });
  refused(s.publish(late), 'key-expired');
  // One made before, copied from another relay, is taken whenever it arrives, by its time.
  assert.equal(s.publish(ev({ at: 65, n: 1, body: text('copied') })).ok, true);
  assert.equal(s.publish(ev({ slot: 'article', at: 65, n: 1 })).ok, true);
  refused(s.publish(ev({ slot: 'article', at: 80, n: 1, prev: ev({ slot: 'article', at: 65, n: 1 }) })), 'key-expired');

  // Once the key is compromised it is frozen: what the relay has stays, and nothing more is taken, whatever its date.
  const compromised = erin.issue(1, { at: 75, prev: retired, revoked: 'compromised' });
  assert.equal(s.publish(compromised).ok, true);
  const older = ev({ at: 55, n: 1, body: text('older') });
  refused(s.publish(older), 'key-revoked');
  assert.equal(s.get(post.id)?.id, post.id);
  assert.deepEqual(s.publish(post), { ok: true, duplicate: true });

  // A revocation can't be withdrawn: versions without it are taken, but whatever their dates, none is current.
  const revoked = s.current(formatAddress(me, KEY_KIND, k1.slot!))!.id;
  assert.deepEqual(s.publish(erin.issue(1, { at: 90, prev: compromised })), { ok: true, current: revoked });
  assert.deepEqual(s.publish(erin.issue(1, { at: 91 })), { ok: true, current: revoked }, 'nor without prev');
  assert.deepEqual(s.publish(erin.issue(1, { at: 60, prev: k1, name: 'Laptop' })), { ok: true, current: revoked });
  assert.deepEqual(s.query({ where: { kind: KEY_KIND, slot: k1.slot } }).map((e) => e.id), [revoked]);
  // Nor can key records be deleted.
  assert.equal(s.keyState(me, k1.slot!)?.revoked, 'compromised');
  const del = ev({ kind: DELETION_KIND, at: 95, body: { addresses: [formatAddress(me, KEY_KIND, k1.slot!)] } });
  assert.equal(code(s.publish(del)), 'invalid');

  // A key past its until time is refused too.
  const k2 = erin.issue(2, { at: 100, until: 2_000 });
  assert.equal(s.publish(k2).ok, true);
  assert.equal(s.publish(ev({ at: 110, n: 2, body: text('k2 a') })).ok, true);
  now = T0 + 2_001;
  // Past its until, the relay still takes records made before it, but none made after.
  assert.equal(s.publish(ev({ at: 120, n: 2, body: text('k2 b') })).ok, true);
  refused(s.publish(ev({ at: 2_001, n: 2, body: text('k2 c') })), 'key-expired');
});

test('relays given an address\'s versions in different orders agree on its current version', () => {
  const v1 = ev({ slot: 'fork' });
  const a = ev({ slot: 'fork', at: 10, prev: v1, body: text('phone') });
  const b = ev({ slot: 'fork', at: 11, prev: v1, body: text('laptop') });
  const relay1 = store();
  const relay2 = store();
  for (const e of [v1, a]) relay1.publish(e);
  for (const e of [v1, b]) relay2.publish(e);
  // Each relay is given what the other had; neither needs anything first.
  assert.deepEqual(relay1.publish(b), { ok: true, overwrote: a.id });
  assert.deepEqual(relay2.publish(a), { ok: true, current: b.id });
  for (const relay of [relay1, relay2]) assert.deepEqual(contents(relay.query({ where: { slot: 'fork' } })), ['laptop']);
  // A client that reads both picks the same version from their versions.
  const seen = [...relay1.query({ where: { slot: 'fork' }, versions: 'all' }), ...relay2.query({ where: { slot: 'fork' }, versions: 'all' })];
  assert.equal(currentOf(seen, DEFINITIONS.article)!.id, b.id);
});

test('the version furthest along its kind\'s ratchet is current, whatever its date and in whatever order they arrive (04 §4.1)', () => {
  const k = erin.issue(3);
  const revoked = erin.issue(3, { at: 9, prev: k, revoked: 'compromised' });
  // Made on a device that hadn't seen the revocation, and whose clock is ahead.
  const renewed = erin.issue(3, { at: 10, prev: k, until: 10_000 });
  const again = erin.issue(3, { at: 8, prev: k, name: 'Lost', revoked: 'compromised' });
  for (const order of [[k, revoked, renewed, again], [again, renewed, revoked, k], [renewed, again, k, revoked]]) {
    const s = store();
    for (const e of order) assert.equal(s.publish(e).ok, true);
    assert.deepEqual(s.query({ where: { kind: KEY_KIND, slot: k.slot } }).map((e) => e.id), [revoked.id]);
    assert.equal(s.keyState(me, k.slot!)?.revoked, 'compromised');
  }
  const s = store();
  s.publish(renewed);
  assert.deepEqual(s.publish(revoked), { ok: true, overwrote: renewed.id }, 'though dated before it');
});

test('a record in forms a later version adds is refused as unsupported, not invalid; one that only names them is taken (05 §2.1)', () => {
  const s = store();
  const web = 'did:web:alice.example';
  const sha3 = 'b' + b32.encode(new Uint8Array([0x01, 0x55, 0x16, 0x20, ...new Array(32).fill(7)]));
  const byWeb = createRecord({ author: web, signer: erin.signing(0), kind: K.statement, published: at(), body: text('hi') });
  refused(s.publish(byWeb), 'unsupported', /did:web:alice\.example/);
  assert.equal(publishResponse(byWeb.id, s.publish(byWeb)).status, 422);
  refused(s.publish(ev({ kind: sha3, body: text('hi') })), 'unsupported', /raw\/sha3-256/);
  const mentions = ev({ body: text('hi', { mentions: [web], ...on(`ankh:${web}/${sha3}`) }) });
  assert.deepEqual(s.publish(mentions), { ok: true });
  assert.deepEqual(s.query({ where: { 'body.mentions': web } }), [mentions], 'queried by as any other identity');
});

test('after a compromise, another key repairs what it can: it signs again, replaces and deletes (03 §5.1)', () => {
  const laptop = erin.issue(1);
  const revoked = erin.issue(0, { at: 600, prev: erin.issue(0), revoked: 'compromised' });
  const old = ev({ slot: 'kept', at: 10, body: { title: 'Mine' } });
  const forged = ev({ slot: 'forged', at: 400, body: { title: 'A thief\'s' } });
  const again = ev({ slot: 'kept', at: 700, prev: old, n: 1, body: { title: 'Mine' } });
  assert.equal(again.published, old.published);
  assert.equal(addressOf(again), addressOf(old));

  // A relay that had them keeps both, and finds them by their key.
  const had = store();
  for (const r of [laptop, old, forged, revoked]) assert.equal(had.publish(r).ok, true);
  assert.equal(had.query({ where: { author: me, key: old.key } }).length, 2);
  assert.deepEqual(had.publish(again), { ok: true });
  assert.equal(had.publish(ev({ kind: DELETION_KIND, at: 710, n: 1, body: { addresses: [addressOf(forged)] } })).ok, true);

  // A new one takes only what the other key signed, and both then have the same.
  const fresh = store();
  for (const r of [laptop, revoked]) assert.equal(fresh.publish(r).ok, true);
  refused(fresh.publish(old), 'key-revoked');
  assert.deepEqual(fresh.publish(again), { ok: true });
  for (const s of [had, fresh]) assert.deepEqual(s.query({ where: { kind: K.article } }).map((e) => e.id), [again.id]);

  // What a thief deleted starts over at its address, but not with its old date.
  const wiped = store();
  for (const r of [laptop, old, ev({ kind: DELETION_KIND, at: 500, body: { identities: [me] } }), revoked]) assert.equal(wiped.publish(r).ok, true);
  assert.equal(wiped.query({ where: { kind: K.article } }).length, 0);
  refused(wiped.publish(again), 'deleted');
  assert.equal(wiped.publish(ev({ slot: 'kept', at: 700, n: 1, body: { title: 'Mine' } })).ok, true);
});

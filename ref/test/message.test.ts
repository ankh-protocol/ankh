import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cbor, concat, fromCbor, identifierBytes, utf8 } from '../src/codec.ts';
import { encodeEvent } from '../src/event.ts';
import { decodeMessage, encodeMessage, messageFromJson, messageToJson, type Message } from '../src/message.ts';
import { checkQuery, DEFAULT_LIMITS } from '../src/query.ts';
import { createEnvelope, encodeEnvelope } from '../src/seal.ts';
import { at, event, kem, makeIdentity, seed } from './helpers.ts';

const alice = makeIdentity('relay/alice');
const note = event(alice, { slot: 'one', body: { content: 'hello' } });
const to = alice.identity;
const epoch = '1970-01-01T00:00:00.000Z';

function roundTrip(m: Message) {
  assert.deepEqual(decodeMessage(encodeMessage(m)), m);
  assert.deepEqual(messageFromJson(messageToJson(m)), m);
}

test('events travel as bytes, including subscription deliveries and auth responses', () => {
  const auth = event(alice, { kind: 'auth', slot: 'login', expires: 60_000, body: { relay: 'wss://example.org', challenge: 'abc' } });
  roundTrip(['EVENT', note]);
  roundTrip(['EVENT', 'feed', note]);
  roundTrip(['AUTH', auth]);
  roundTrip(['AUTH', 'abc']);
  assert.deepEqual(encodeMessage(['EVENT', 'feed', note]), cbor(['EVENT', 'feed', encodeEvent(note)]));
  assert.deepEqual(encodeMessage(['AUTH', auth]), cbor(['AUTH', encodeEvent(auth)]));
});

test('OK carries a raw id and preserves optional indexing details', () => {
  roundTrip(['OK', note.id, false, 'invalid: expired']);
  const ok: Message = ['OK', note.id, true, '', { unindexed: ['body.content'] }];
  roundTrip(ok);
  assert.deepEqual(encodeMessage(ok), cbor(['OK', identifierBytes('aevt', note.id), true, '', { unindexed: ['body.content'] }]));
});

test('REQ and SEALED filters keep identifiers as text and show dates only in JSON', () => {
  const req: Message = ['REQ', 'feed', { where: { author: to, updated: { $gte: 0 } } }];
  const inbox: Message = ['SEALED', 'inbox', { to, since: -1, until: 0, limit: 10 }];
  roundTrip(req);
  roundTrip(inbox);
  assert.deepEqual(fromCbor(encodeMessage(req)), req);
  assert.deepEqual(fromCbor(encodeMessage(inbox)), inbox);
  assert.deepEqual(messageToJson(req), ['REQ', 'feed', { where: { author: to, updated: { $gte: epoch } } }]);
  assert.deepEqual(messageToJson(inbox), ['SEALED', 'inbox', { to, since: '1969-12-31T23:59:59.999Z', until: epoch, limit: 10 }]);
  assert.throws(() => messageFromJson(inbox), /invalid:/);
});

test('REQ framing leaves subquery limits to the relay', () => {
  const follows = { $from: { kind: 'follow' }, $select: 'slot' };
  const q = { where: { $or: Array.from({ length: 5 }, () => ({ author: { $in: follows } })) } };
  roundTrip(['REQ', 'feed', q]);
  assert.throws(() => checkQuery(q), /unsupported:/);
  assert.deepEqual(checkQuery(q, { ...DEFAULT_LIMITS, maxSubqueries: 5 }), q);
});

test('SEAL and SEALED embed the envelope map directly', () => {
  const env = createEnvelope(to, note, [kem('relay/phone').key], at(), {
    contentKey: seed('content', 32), encaps: [seed('encaps', 32)],
  });
  roundTrip(['SEAL', env]);
  roundTrip(['SEALED', 'inbox', env]);
  const map = fromCbor(encodeEnvelope(env));
  assert.deepEqual(fromCbor(encodeMessage(['SEALED', 'inbox', env])), ['SEALED', 'inbox', map]);
  assert.throws(() => decodeMessage(cbor(['SEAL', encodeEnvelope(env)])), /invalid:/);
});

test('one binary array per message, with the correct shape and wire types', () => {
  roundTrip(['CLOSE', 'feed']);
  roundTrip(['CLOSED', 'feed', 'unsupported: field not indexed']);
  roundTrip(['EOSE', 'feed']);
  roundTrip(['NOTICE', 'text']);
  const close = cbor(['CLOSE', 'feed']);
  assert.throws(() => decodeMessage(concat(close, close)), /invalid:/);
  assert.throws(() => decodeMessage(utf8('["CLOSE","feed"]')), /invalid:/);
  for (const bad of [
    {}, ['UNKNOWN', 'feed'], ['EOSE', 1], ['NOTICE', 'text', 'extra'], ['CLOSED', 'feed'],
    ['EVENT', note], ['AUTH', encodeEvent(note)], ['OK', note.id, true, ''], ['OK', new Uint8Array(31), false, ''],
    ['REQ', 'feed', { where: { published: epoch } }], ['REQ', 'feed', { where: { kind: { $regex: 'a' } } }],
    ['REQ', 'feed', { where: { 'body.price': { $gt: -1 } } }], ['REQ', 'feed', { where: { sig: 'abc' } }],
    ['SEALED', 'inbox', { since: 0 }], ['SEALED', 'inbox', { to, until: epoch }], ['SEALED', 'inbox', { to, limit: -1 }],
  ]) {
    const bytes = cbor(bad);
    assert.throws(() => decodeMessage(bytes), /invalid:/);
  }
});

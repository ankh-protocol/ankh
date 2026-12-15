import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fromCbor, hex, identifierBytes } from '../src/codec.ts';
import { encodeEvent, eventFromJson, eventToJson, type Event } from '../src/event.ts';
import { decodeMessage, encodeMessage } from '../src/message.ts';
import { queryFromJson, queryToJson } from '../src/query.ts';
import { headsOf, Store } from '../src/store.ts';
import { validateEvent } from '../src/validate.ts';
import { at, event, makeIdentity } from './helpers.ts';

function readVector(name: string) {
  return JSON.parse(readFileSync(new URL(`../vectors/${name}.json`, import.meta.url), 'utf8'));
}

// Exercise the representation boundary, not a particular HTTP route or server.
test('HTTP JSON and a WebSocket EVENT preserve the same signed event', () => {
  const fixture = readVector('events').cases.find((c: { wire_hex?: string }) => c.wire_hex);
  assert.ok(fixture, 'the signed binary event vector is required');
  const keyEvents = readVector('keys').key_events.map(eventFromJson);

  // The HTTP client submits a signed event as JSON; no signer runs on the relay.
  const httpBody = JSON.stringify(fixture.event, null, 2);
  const published = eventFromJson(JSON.parse(httpBody));
  const validity = validateEvent(published, keyEvents);
  assert.equal(validity.valid, true);
  assert.equal(hex(encodeEvent(published)), fixture.wire_hex);

  // The relay delivers the same event as an EVENT subscription message.
  const payload = encodeMessage(['EVENT', 'feed', published]);
  assert.deepEqual(fromCbor(payload), ['EVENT', 'feed', Uint8Array.from(Buffer.from(fixture.wire_hex, 'hex'))]);

  const message = decodeMessage(payload);
  if (message[0] !== 'EVENT' || message.length !== 3) assert.fail('expected a subscription EVENT');
  const [, subscription, received] = message;
  assert.equal(subscription, 'feed');
  assert.equal(received.id, fixture.event.id);
  assert.equal(received.sig, fixture.event.sig);
  assert.deepEqual(validateEvent(received, keyEvents), validity);
  assert.deepEqual(eventToJson(received), fixture.event);
});

function viaJson(event: Event): Event {
  return eventFromJson(JSON.parse(JSON.stringify(eventToJson(event))));
}

function viaWebSocket(event: Event): Event {
  const decoded = decodeMessage(encodeMessage(['EVENT', 'feed', event]));
  if (decoded[0] !== 'EVENT' || decoded.length !== 3) assert.fail('expected a subscription EVENT');
  return decoded[2];
}

// Sanity-check the fixture without using the comparator under test.
function assertOppositeOrders(first: Event, second: Event) {
  assert.ok(Buffer.compare(identifierBytes('aevt', first.id), identifierBytes('aevt', second.id)) < 0);
  assert.ok(first.id > second.id, 'lexical ID comparison must pick the other event');
}

const author = makeIdentity('transport/ties');

test('both representations preserve all concurrent edit heads', () => {
  const original = event(author, { slot: 'fork', body: { content: 'original' } });
  const a = event(author, { slot: 'fork', at: 10, prev: original, body: { content: 'edit 0' } });
  const b = event(author, { slot: 'fork', at: 10, prev: original, body: { content: 'edit 2' } });
  assert.equal(a.updated, b.updated);
  assertOppositeOrders(b, a);

  const keys = [author.issue(0)];
  // Compare the signed graph after each codec round-trip. The #13 store rejects
  // concurrent writes and its wire format carries only one predecessor, so this
  // does not test retaining forks or merging their heads through that store.
  for (const [inputs, roundTrip] of [
    [[original, a, b], viaJson],
    [[original, b, a], viaWebSocket],
  ] as const) {
    const versions = inputs.map((input) => {
      const decoded = roundTrip(input);
      assert.equal(decoded.id, input.id);
      assert.equal(decoded.sig, input.sig);
      assert.equal(decoded.prev, input.prev);
      assert.deepEqual(encodeEvent(decoded), encodeEvent(input));
      assert.equal(validateEvent(decoded, keys).valid, true);
      return decoded;
    });
    const heads = headsOf(versions);
    assert.equal(heads.length, 2);
    assert.deepEqual(new Set(heads.map((e) => e.id)), new Set([a.id, b.id]));
  }
});

test('tied queries use ascending raw IDs even when the primary sort is descending', () => {
  const a = event(author, { slot: 'note-0', at: 20, body: { content: 'note 0' } });
  const b = event(author, { slot: 'note-1', at: 20, body: { content: 'note 1' } });
  assert.equal(a.published, b.published);
  assertOppositeOrders(a, b);

  const json = new Store(() => at(30));
  const binary = new Store(() => at(30));
  const key = author.issue(0);
  assert.equal(json.publish(viaJson(key)).ok, true);
  assert.equal(binary.publish(viaWebSocket(key)).ok, true);
  for (const e of [b, a]) assert.equal(json.publish(viaJson(e)).ok, true);
  for (const e of [a, b]) assert.equal(binary.publish(viaWebSocket(e)).ok, true);

  for (const direction of [1, -1] as const) {
    for (const limit of [1, 2]) {
      const query = { where: { kind: 'note' }, sort: { published: direction }, limit };
      const jsonQuery = queryFromJson(JSON.parse(JSON.stringify(queryToJson(query))));
      const request = decodeMessage(encodeMessage(['REQ', 'feed', query]));
      if (request[0] !== 'REQ') assert.fail('expected a REQ');
      const expected = [a.id, b.id].slice(0, limit);
      assert.deepEqual(json.query(jsonQuery).map((e) => e.id), expected);
      assert.deepEqual(binary.query(request[2]).map((e) => e.id), expected);
    }
  }
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fromCbor, hex } from '../src/codec.ts';
import { encodeEvent, eventFromJson, eventToJson } from '../src/event.ts';
import { decodeMessage, encodeMessage } from '../src/message.ts';
import { validateEvent } from '../src/validate.ts';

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

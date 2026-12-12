import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { keyDigest, verify, type Context } from '../src/algs.ts';
import { b64u, canonical, cbor, fromCbor, hex, identifierBytes, parseTimestamp, timestamp } from '../src/codec.ts';
import { decodeEvent, eventFromJson, eventToJson } from '../src/event.ts';
import { resolveKey } from '../src/keys.ts';
import { queryFromJson } from '../src/query.ts';
import { decodeEnvelope, envelopeFromJson, open, openEnvelope } from '../src/seal.ts';
import { Store } from '../src/store.ts';
import { validateEvent } from '../src/validate.ts';
import { buildVectors } from '../scripts/build-vectors.ts';
import { kem } from './helpers.ts';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../vectors/${name}`, import.meta.url), 'utf8'));

test('vectors reproduce byte for byte', () => {
  for (const [name, data] of Object.entries(buildVectors())) {
    assert.deepEqual(JSON.parse(JSON.stringify(data)), read(name), `${name} is stale: run npm run vectors`);
  }
});

test('encoding vectors verify', () => {
  const v = read('encoding.json');
  for (const c of v.canonical) {
    assert.equal(canonical(c.input), c.canonical);
    assert.equal(hex(cbor(c.input)), c.cbor_hex);
    assert.deepEqual(fromCbor(Buffer.from(c.cbor_hex, 'hex')), c.input);
  }
  for (const t of v.timestamps) {
    if (!t.valid) {
      assert.throws(() => parseTimestamp(t.input), t.input);
      continue;
    }
    assert.equal(parseTimestamp(t.input), t.unix_ms);
    assert.equal(timestamp(t.unix_ms), t.input);
  }
  for (const k of [...v.signatures, v.kem]) assert.equal(keyDigest(k.key), k.key_digest);
  for (const s of v.signatures) assert.ok(verify(s.key, s.deterministic_sig, s.digest, s.context as Context), s.alg);
  assert.equal(v.identity.root_key, `slh128s:${b64u.encode(identifierBytes('ankh', v.identity.identity))}`);
});

test('key and event vectors verify', () => {
  const kv = read('keys.json');
  const keys = kv.key_events.map(eventFromJson);
  for (const s of kv.resolved) {
    const state = s.until === undefined ? s : { ...s, until: parseTimestamp(s.until) };
    assert.deepEqual(resolveKey(kv.identity, s.id, keys), state);
  }
  for (const c of read('events.json').cases) {
    assert.deepEqual(validateEvent(eventFromJson(c.event), keys), c.expected, c.name);
  }
});

test('the binary note decodes to the event in events.json', () => {
  const { event, wire_hex } = read('events.json').cases.find((c: { wire_hex?: string }) => c.wire_hex);
  assert.deepEqual(eventToJson(decodeEvent(Buffer.from(wire_hex, 'hex'))), event);
});

test('query vectors return the same events, in the same order', () => {
  const kv = read('keys.json');
  const { now, queries } = read('queries.json');
  const clock = parseTimestamp(now);
  const store = new Store(() => clock);
  for (const e of kv.key_events) store.put(eventFromJson(e));
  for (const c of read('events.json').cases) if (c.expected.valid) store.put(eventFromJson(c.event));
  for (const q of queries) assert.deepEqual(store.query(queryFromJson(q.query)).map((e) => e.id), q.expected, q.name);
});

test('seal vectors open, and the letter checks out', () => {
  const v = read('seal.json');
  const envelope = decodeEnvelope(Buffer.from(v.envelope_hex, 'hex'));
  assert.deepEqual(envelope, envelopeFromJson(v.envelope));
  const letter = eventFromJson(v.letter);
  for (const recipient of v.recipients) {
    const k = kem(recipient.label);
    assert.equal(new TextDecoder().decode(open(v.sealed, k)), v.plaintext);
    assert.deepEqual(openEnvelope(envelope, k), letter);
  }
  assert.equal(validateEvent(letter, [eventFromJson(v.letter_key_event)]).valid, true);
});

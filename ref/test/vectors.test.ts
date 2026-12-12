import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { verify, type Context } from '../src/algs.ts';
import { canonical, decodeIdentity, digestOf, isTimestamp } from '../src/codec.ts';
import { resolveKey } from '../src/keys.ts';
import { open } from '../src/seal.ts';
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
    assert.equal(digestOf(c.input), c.digest);
  }
  for (const t of v.timestamps) assert.equal(isTimestamp(t.input), t.valid, t.input);
  for (const s of v.signatures) assert.ok(verify(s.key, s.deterministic_sig, s.digest, s.context as Context), s.alg);
  assert.equal(v.identity.root_key, `slh128s:${Buffer.from(v.identity.identity, 'hex').toString('base64url')}`);
  assert.equal(decodeIdentity(v.identity.bech32m), v.identity.identity);
});

test('key and event vectors verify', () => {
  const kv = read('keys.json');
  for (const s of kv.resolved) assert.deepEqual(resolveKey(kv.identity, s.id, kv.key_events), s);
  for (const c of read('events.json').cases) {
    assert.deepEqual(validateEvent(c.event, kv.key_events), c.expected, c.name);
  }
});

test('query vectors return the same events, in the same order', () => {
  const kv = read('keys.json');
  const store = new Store(() => Date.parse(read('queries.json').now));
  for (const e of kv.key_events) store.put(e);
  for (const c of read('events.json').cases) if (c.expected.valid) store.put(c.event);
  for (const q of read('queries.json').queries) assert.deepEqual(store.query(q.query).map((e) => e.id), q.expected, q.name);
});

test('seal vectors open, and the letter checks out', () => {
  const v = read('seal.json');
  assert.equal(new TextDecoder().decode(open(v.sealed, kem('vector/ivan-phone'))), v.plaintext);
  assert.equal(validateEvent(v.letter, [v.letter_key_event]).valid, true);
});

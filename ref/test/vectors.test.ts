import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hexToBytes } from '@noble/hashes/utils.js';
import { verify, type Context } from '../src/algs.ts';
import { canonical, decodeIdentity, digestOf } from '../src/codec.ts';
import { validateEvent } from '../src/event.ts';
import { open } from '../src/seal.ts';
import { resolveKel } from '../src/witness.ts';
import { buildVectors } from '../scripts/build-vectors.ts';
import { kem } from './helpers.ts';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../vectors/${name}`, import.meta.url), 'utf8'));

test('vectors reproduce byte for byte', () => {
  const built = buildVectors();
  for (const [name, data] of Object.entries(built)) {
    assert.deepEqual(JSON.parse(JSON.stringify(data)), read(name), `${name} is stale: run npm run vectors`);
  }
});

test('encoding vectors verify', () => {
  const v = read('encoding.json');
  for (const c of v.canonical) {
    assert.equal(canonical(c.input), c.canonical);
    assert.equal(digestOf(c.input), c.digest);
  }
  for (const s of v.signatures) assert.ok(verify(s.key, s.deterministic_sig, s.digest, s.context as Context));
  assert.equal(decodeIdentity(v.identity_display.bech32m), v.identity_display.hex);
});

test('KEL and event vectors verify', () => {
  const kel = read('kel.json');
  const resolved = resolveKel(kel.identity, kel.entries);
  assert.equal(resolved.states.length, kel.states.length);
  assert.deepEqual(resolved.states.map((s) => s.digest), kel.states.map((s: { digest: string }) => s.digest));

  const ev = read('events.json');
  const blob = hexToBytes(ev.checkpoint_blob_hex);
  for (const c of ev.cases) {
    assert.deepEqual(validateEvent(c.event, resolved, () => blob), c.expected, c.name);
  }
});

test('seal vectors open', () => {
  const v = read('seal.json');
  const phone = kem('vector/ivan-phone');
  assert.equal(new TextDecoder().decode(open(v.sealed, phone)), v.plaintext);
});

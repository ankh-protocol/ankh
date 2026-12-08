import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hexToBytes } from '@noble/hashes/utils.js';
import { verify, type Context } from '../src/algs.ts';
import { canonical, decodeIdentity, digestOf } from '../src/codec.ts';
import { identityOf, resolveRotations } from '../src/identity.ts';
import { open } from '../src/seal.ts';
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
  for (const s of v.signatures) assert.ok(verify(s.key, s.deterministic_sig, s.digest, s.context as Context));
  assert.equal(identityOf(v.identity.signing_key_digest, v.identity.commitment), v.identity.identity);
  assert.equal(decodeIdentity(v.identity.bech32m), v.identity.identity);
});

test('identity and event vectors verify', () => {
  const idv = read('identity.json');
  const rotations = resolveRotations(idv.identity, idv.rotations);
  assert.equal(rotations.generations.length, idv.resolved.generations.length);
  assert.deepEqual(rotations.checkpoints, idv.resolved.checkpoints);

  const ev = read('events.json');
  const blob = hexToBytes(ev.checkpoint_blob_hex);
  for (const c of ev.cases) {
    const rot = c.event.author === idv.identity ? rotations : undefined;
    assert.deepEqual(validateEvent(c.event, rot, () => blob), c.expected, c.name);
  }
});

test('seal vectors open', () => {
  const v = read('seal.json');
  assert.equal(new TextDecoder().decode(open(v.sealed, kem('vector/ivan-phone'))), v.plaintext);
});

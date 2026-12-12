import assert from 'node:assert/strict';
import { test } from 'node:test';
import { b64u, canonical, cbor, compareIds, fromCbor, hex, identifier, identifierBytes } from '../src/codec.ts';
import { keyDigest, parseKey } from '../src/algs.ts';
import { key, root } from './helpers.ts';

test('canonical form sorts members and strips whitespace (RFC 8785)', () => {
  assert.equal(canonical({ b: 1, a: [true, null, 'x'], c: { z: '', y: 0 } }), '{"a":[true,null,"x"],"b":1,"c":{"y":0,"z":""}}');
  assert.equal(canonical({ s: 'é "\\' }), '{"s":"é \\"\\\\"}');
});

test('canonical JSON permits descending sorts and rejects non-integers and lone surrogates', () => {
  assert.throws(() => canonical({ n: 1.5 }), /integers/);
  assert.equal(canonical({ sort: { updated: -1 } }), '{"sort":{"updated":-1}}');
  assert.throws(() => canonical({ n: 2 ** 53 }), /integers/);
  assert.throws(() => canonical({ s: '\ud800' }), /surrogate/);
});

test('CBOR uses encoded key order, shortest integers and definite lengths', () => {
  assert.equal(hex(cbor({ aa: 24, z: 1 })), 'a2617a016261611818');
  for (const data of ['a26261611818617a01', '1817', 'bf616101ff', 'a2616101616102', '61ff', 'f93c00', 'a000']) {
    assert.throws(() => fromCbor(Buffer.from(data, 'hex')), /CBOR/, data);
  }
});

test('base64url decoding is strict', () => {
  assert.deepEqual(b64u.decode('AAE'), new Uint8Array([0, 1]));
  assert.throws(() => b64u.decode('AAE='), /base64url/);
  assert.throws(() => b64u.decode('AAF'), /base64url/); // unused low bits set
  assert.throws(() => b64u.decode('AA+'), /base64url/);
});

test('Bech32m binds the identifier type, length, case and checksum', () => {
  const bytes = new Uint8Array(32);
  for (const prefix of ['ankh', 'akey', 'aevt'] as const) {
    const s = identifier(prefix, bytes);
    assert.deepEqual(identifierBytes(prefix, s), bytes);
    assert.throws(() => identifierBytes(prefix, s.toUpperCase()), /bech32m/);
    assert.throws(() => identifierBytes(prefix, s.slice(0, -1) + (s.endsWith('q') ? 'p' : 'q')), /bech32m/);
  }
  assert.throws(() => identifier('akey', bytes.subarray(1)), /32 bytes/);
  assert.throws(() => identifierBytes('ankh', identifier('akey', bytes)), /bech32m/);
  const low = identifier('aevt', bytes);
  const high = identifier('aevt', bytes.fill(255));
  assert.ok(low > high && compareIds(low, high) < 0);
});

test('typed keys are checked for length and role', () => {
  const d = key('codec');
  assert.equal(parseKey(d.key, 'signing').publicKey.length, 897);
  assert.throws(() => parseKey(d.key, 'root'), /not allowed/);
  assert.equal(parseKey(root('codec').key, 'root').publicKey.length, 32);
  assert.throws(() => parseKey(root('codec').key, 'signing'), /not allowed/);
  assert.throws(() => parseKey('slh128s:AAAA'), /32 bytes/);
  assert.throws(() => parseKey('slh256s:AAAA'), /unknown key type/);
  assert.throws(() => parseKey('mldsa44:AAAA'), /unknown key type/);
  assert.throws(() => parseKey('rsa:AAAA'), /unknown key type/);
  assert.equal(d.id, keyDigest(d.key));
});

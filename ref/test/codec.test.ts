import assert from 'node:assert/strict';
import { test } from 'node:test';
import { b64u, canonical, decodeIdentity, digestOf, encodeIdentity } from '../src/codec.ts';
import { keyDigest, parseKey } from '../src/algs.ts';
import { key, root } from './helpers.ts';

test('canonical form sorts members and strips whitespace (RFC 8785)', () => {
  assert.equal(canonical({ b: 1, a: [true, null, 'x'], c: { z: '', y: 0 } }), '{"a":[true,null,"x"],"b":1,"c":{"y":0,"z":""}}');
  assert.equal(canonical({ s: 'é "\\' }), '{"s":"é \\"\\\\"}');
});

test('canonical form rejects non-integers, negatives and lone surrogates', () => {
  assert.throws(() => canonical({ n: 1.5 }), /integers/);
  assert.throws(() => canonical({ n: -1 }), /integers/);
  assert.throws(() => canonical({ n: 2 ** 53 }), /integers/);
  assert.throws(() => canonical({ s: '\ud800' }), /surrogate/);
});

test('digests ignore member order and leave out the named members', () => {
  assert.equal(digestOf({ a: 1, b: 2, sig: 'x' }, 'sig'), digestOf({ b: 2, a: 1 }));
  assert.match(digestOf({}), /^[0-9a-f]{64}$/);
});

test('base64url decoding is strict', () => {
  assert.deepEqual(b64u.decode('AAE'), new Uint8Array([0, 1]));
  assert.throws(() => b64u.decode('AAE='), /base64url/);
  assert.throws(() => b64u.decode('AAF'), /base64url/); // unused low bits set
  assert.throws(() => b64u.decode('AA+'), /base64url/);
});

test('bech32m identities round-trip and reject the wrong prefix', () => {
  const id = digestOf({ hello: 'world' });
  const s = encodeIdentity(id);
  assert.match(s, /^ankh1/);
  assert.equal(decodeIdentity(s), id);
  assert.throws(() => decodeIdentity(s.slice(0, -1) + (s.endsWith('q') ? 'p' : 'q')), /bech32m/);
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

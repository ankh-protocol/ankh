import assert from 'node:assert/strict';
import { test } from 'node:test';
import { b58, b64u, canonical, decodeSlot, digest, digestBytes, digestFromHash, digestHash, digestOf, encodeSlot, H, isDigest, isObjectDigest, utf8 } from '../src/codec.ts';
import { formatKey, isIdentity, keyDigest, parseKey } from '../src/algs.ts';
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
  assert.match(digestOf({}), /^z3v8Aua[1-9A-HJ-NP-Za-km-z]{44}$/);
});

test('digests are CIDv1s of SHA-256 in base58btc, json for objects and raw for other bytes, and nothing else', () => {
  const d = digestOf({ hello: 'world' });
  const hash = H(utf8(canonical({ hello: 'world' })));
  assert.equal(d, 'z' + b58.encode(new Uint8Array([0x01, 0x80, 0x04, 0x12, 0x20, ...hash])));
  assert.equal(d.length, 51);
  assert.ok(isDigest(d) && isObjectDigest(d));
  assert.deepEqual(digestBytes(d), new Uint8Array([0x01, 0x80, 0x04, 0x12, 0x20, ...hash]));
  assert.deepEqual(digestHash(d), hash);

  const r = digest(utf8('hello'));
  assert.equal(r, 'z' + b58.encode(new Uint8Array([0x01, 0x55, 0x12, 0x20, ...H(utf8('hello'))])));
  assert.match(r, /^zb2rh[1-9A-HJ-NP-Za-km-z]{44}$/);
  assert.ok(isDigest(r) && !isObjectDigest(r));
  assert.equal(digestBytes(r).length, 36);

  const cid = (...bytes: number[]) => 'z' + b58.encode(new Uint8Array(bytes));
  for (const bad of [
    d.slice(1), // no multibase prefix
    'Qm' + b58.encode(new Uint8Array([0x12, 0x20, ...hash])).slice(2), // a bare multihash, CIDv0
    cid(0x12, 0x20, ...hash), // a bare multihash with z
    cid(0x01, 0x71, 0x12, 0x20, ...hash), // dag-cbor
    cid(0x01, 0x80, 0x04, 0x13, 0x40, ...hash, ...hash), // sha2-512's code
    cid(0x01, 0x80, 0x04, 0x12, 0x1f, ...hash.slice(1)), // a shorter hash
    cid(0x00, 0x01, 0x80, 0x04, 0x12, 0x20, ...hash), // a leading zero byte
    'b' + d.slice(1), // another multibase
    `${d}1`,
    '1220' + Buffer.from(hash).toString('hex'), // hex, as before
  ]) {
    assert.equal(isDigest(bad), false, bad);
  }
});

test('every digest of a codec has the same length, so digests sort as their bytes do', () => {
  for (const codec of ['json', 'raw'] as const) {
    const lo = digestFromHash(new Uint8Array(32), codec);
    const hi = digestFromHash(new Uint8Array(32).fill(0xff), codec);
    assert.equal(lo.length, hi.length, codec);
    assert.ok(lo < hi);
  }
  const ds = Array.from({ length: 200 }, (_, i) => digestOf({ i }));
  const byString = [...ds].sort();
  const byBytes = [...ds].sort((a, b) => Buffer.compare(digestBytes(a), digestBytes(b)));
  assert.deepEqual(byString, byBytes);
});

test('base64url decoding is strict', () => {
  assert.deepEqual(b64u.decode('AAE'), new Uint8Array([0, 1]));
  assert.throws(() => b64u.decode('AAE='), /base64url/);
  assert.throws(() => b64u.decode('AAF'), /base64url/); // unused low bits set
  assert.throws(() => b64u.decode('AA+'), /base64url/);
});

test('base58btc decoding is strict', () => {
  assert.deepEqual(b58.decode('5R'), new Uint8Array([1, 0]));
  assert.throws(() => b58.decode('0OIl'), /base58btc/);
  assert.throws(() => b58.decode(''), /base58btc/);
});

test('slots are percent-encoded in exactly one way', () => {
  assert.equal(encodeSlot(''), '');
  assert.equal(encodeSlot('01kbx4m2qzc2v8d0h7w3n5r9tf'), '01kbx4m2qzc2v8d0h7w3n5r9tf');
  assert.equal(encodeSlot('did:key:z4cy'), 'did:key:z4cy');
  assert.equal(encodeSlot('a/b c%é🦀'), 'a%2Fb%20c%25%C3%A9%F0%9F%A6%80');
  for (const s of ['', 'a/b c%é🦀', 'ankh:x/y/z', '~._-:']) assert.equal(decodeSlot(encodeSlot(s)), s);
  for (const s of ['a%2fb', '%41', 'a b', '%', '%C3', 'é']) assert.equal(decodeSlot(s), undefined, s);
});

test('keys are did:keys, checked for type, length, role and canonical form', () => {
  const d = key('codec');
  const r = root('codec');
  assert.match(r.key, /^did:key:z4cy[1-9A-HJ-NP-Za-km-z]{44}$/, 'slhdsa-sha2-128s-pub, 0x1220');
  assert.equal(r.identity, r.key);
  assert.ok(isIdentity(r.identity));
  assert.equal(isIdentity(d.key), false);
  assert.equal(parseKey(d.key, 'signing').publicKey.length, 897);
  assert.throws(() => parseKey(d.key, 'root'), /not allowed/);
  assert.equal(parseKey(r.key, 'root').publicKey.length, 32);
  assert.throws(() => parseKey(r.key, 'signing'), /not allowed/);
  assert.throws(() => parseKey(formatKey('slh128s', new Uint8Array(31))), /32 bytes/);
  const did = (bytes: number[]) => `did:key:z${b58.encode(new Uint8Array(bytes))}`;
  assert.throws(() => parseKey(did([0xed, 0x01, ...new Array(32).fill(1)])), /unknown key type/, 'Ed25519');
  assert.throws(() => parseKey(did([0x90, 0x24, ...new Array(1312).fill(1)])), /unknown key type/, 'ML-DSA-44');
  assert.throws(() => parseKey(r.key.replace('did:key:z', 'did:key:u')), /did:key/);
  assert.throws(() => parseKey(r.key.replace('did:key:', 'did:web:')), /did:key/);
  assert.throws(() => parseKey(`slh128s:${b64u.encode(parseKey(r.key).publicKey)}`), /did:key/);
  assert.equal(d.id, keyDigest(d.key));
});

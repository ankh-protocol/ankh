import assert from 'node:assert/strict';
import { test } from 'node:test';
import { b58, b64u, canonical, cidPrefix, decodeSlot, rawCid, cidBytes, cidHash, cidOf, encodeSlot, H, isCid, isObjectCid, isWellFormedCid, isWellFormedObjectCid, utf8 } from '../src/codec.ts';
import { didMethod, formatKey, isIdentity, isWellFormedIdentity, isWellFormedKey, keyCid, keyTypeName, parseKey } from '../src/algs.ts';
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

test('CIDs of objects ignore member order and leave out the named members', () => {
  assert.equal(cidOf({ a: 1, b: 2, sig: 'x' }, 'sig'), cidOf({ b: 2, a: 1 }));
  assert.match(cidOf({}), /^z3v8Aua[1-9A-HJ-NP-Za-km-z]{44}$/);
});

test('CIDs are CIDv1s of SHA-256 in base58btc, json for objects and raw for other bytes, and nothing else', () => {
  const d = cidOf({ hello: 'world' });
  const hash = H(utf8(canonical({ hello: 'world' })));
  assert.equal(d, 'z' + b58.encode(new Uint8Array([0x01, 0x80, 0x04, 0x12, 0x20, ...hash])));
  assert.equal(d.length, 51);
  assert.ok(isCid(d) && isObjectCid(d));
  assert.deepEqual(cidBytes(d), new Uint8Array([0x01, 0x80, 0x04, 0x12, 0x20, ...hash]));
  assert.deepEqual(cidHash(d), hash);

  const r = rawCid(utf8('hello'));
  assert.equal(r, 'z' + b58.encode(new Uint8Array([0x01, 0x55, 0x12, 0x20, ...H(utf8('hello'))])));
  assert.match(r, /^zb2rh[1-9A-HJ-NP-Za-km-z]{44}$/);
  assert.ok(isCid(r) && !isObjectCid(r));
  assert.equal(cidBytes(r).length, 36);

  const cid = (...bytes: number[]) => 'z' + b58.encode(new Uint8Array(bytes));
  // Well-formed, of a codec, hash function or length a later version may add (01 §2): values, not supported.
  for (const [later, prefix] of [
    [cid(0x01, 0x71, 0x12, 0x20, ...hash), '01711220'], // dag-cbor
    [cid(0x01, 0x80, 0x04, 0x13, 0x40, ...hash, ...hash), '0180041340'], // sha2-512
    [cid(0x01, 0x80, 0x04, 0x16, 0x20, ...hash), '0180041620'], // sha3-256
    [cid(0x01, 0x55, 0x16, 0x20, ...hash), '01551620'], // a raw CID of sha3-256
    [cid(0x01, 0x80, 0x04, 0x12, 0x1f, ...hash.slice(1)), '018004121f'], // a shorter hash
  ] as const) {
    assert.equal(isCid(later), false, later);
    assert.ok(isWellFormedCid(later), later);
    assert.equal(cidPrefix(later), prefix);
  }
  assert.ok(isWellFormedObjectCid(cid(0x01, 0x80, 0x04, 0x16, 0x20, ...hash)));
  assert.equal(isWellFormedObjectCid(cid(0x01, 0x55, 0x16, 0x20, ...hash)), false, 'raw is never a record');
  assert.equal(cidPrefix(d), '0180041220');
  assert.equal(cidPrefix(r), '01551220');
  for (const bad of [
    d.slice(1), // no multibase prefix
    'Qm' + b58.encode(new Uint8Array([0x12, 0x20, ...hash])).slice(2), // a bare multihash, CIDv0
    cid(0x12, 0x20, ...hash), // a bare multihash with z
    cid(0x00, 0x01, 0x80, 0x04, 0x12, 0x20, ...hash), // a leading zero byte
    cid(0x01, 0x80, 0x04, 0x12, 0x21, ...hash), // a length the hash doesn't have
    cid(0x01, 0x80, 0x84, 0x00, 0x12, 0x20, ...hash), // a codec in a longer varint than it needs
    cid(0x01, 0x80, 0x04, 0x12, 0x41, ...hash, ...hash, 0), // a hash of more than 64 bytes
    cid(0x01, 0x80, 0x04, 0x12, 0x00), // an empty hash
    cid(0x02, 0x80, 0x04, 0x12, 0x20, ...hash), // CIDv2
    'b' + d.slice(1), // another multibase
    `${d}1`,
    '1220' + Buffer.from(hash).toString('hex'), // hex, as before
  ]) {
    assert.equal(isCid(bad), false, bad);
    assert.equal(isWellFormedCid(bad), false, bad);
  }
});

test('base64url decoding is strict', () => {
  assert.deepEqual(b64u.decode('AAE'), new Uint8Array([0, 1]));
  assert.throws(() => b64u.decode('AAE='), /base64url/);
  assert.throws(() => b64u.decode('AAF'), /base64url/); // unused low bits set
  assert.throws(() => b64u.decode('AA+'), /base64url/);
});

test('base58btc of long values, past what @scure/base takes, round-trips and agrees with it where it does', () => {
  for (const n of [1, 33, 897, 2048]) {
    const bytes = new Uint8Array(n).map((_, i) => (i * 37 + n) % 256);
    bytes[0] = 0; // a leading zero byte is a leading 1
    const s = b58.encode(bytes);
    assert.deepEqual(b58.decode(s), bytes);
    // 2,049 bytes and more go through the BigInt path; shift a short value past the threshold by adding zero bytes in front.
    const long = new Uint8Array([...new Array(2049).fill(0), ...bytes]);
    assert.equal(b58.encode(long), '1'.repeat(2049) + s);
    assert.deepEqual(b58.decode(b58.encode(long)), long);
  }
  const big = new Uint8Array(4096).map((_, i) => (i * 101 + 7) % 256);
  assert.deepEqual(b58.decode(b58.encode(big)), big);
});

test('base58btc decoding is strict', () => {
  assert.deepEqual(b58.decode('5R'), new Uint8Array([1, 0]));
  assert.throws(() => b58.decode('0OIl'), /base58btc/);
  assert.throws(() => b58.decode(''), /base58btc/);
});

test('slots are percent-encoded in exactly one way', () => {
  assert.equal(encodeSlot(''), '');
  assert.equal(encodeSlot('YRcbyBoonut'), 'YRcbyBoonut');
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
  // Keys of types 01 §4 doesn't list are well-formed and unsupported, not invalid: a later version may add them.
  const ed25519 = did([0xed, 0x01, ...new Array(32).fill(1)]);
  const mldsa = did([0x90, 0x24, ...new Array(1312).fill(1)]);
  assert.throws(() => parseKey(ed25519), /^Error: unsupported: /, 'Ed25519');
  assert.throws(() => parseKey(mldsa), /^Error: unsupported: /, 'ML-DSA-44');
  for (const k of [ed25519, mldsa, d.key, r.key]) assert.ok(isWellFormedKey(k), k.slice(0, 20));
  assert.equal(keyTypeName(mldsa), undefined);
  assert.equal(keyTypeName(d.key), 'falcon-512-pub');
  assert.equal(keyTypeName(r.key), 'slhdsa-sha2-128s-pub');
  assert.ok(isWellFormedKey(ed25519, 'root'), 'a type this version doesn\'t know may be any role');
  assert.equal(isWellFormedKey(d.key, 'root'), false, 'a type this version knows keeps to its role');
  for (const bad of [
    did([0xed, 0x01]), // no key
    did([0xed, 0x81, 0x00, ...new Array(32).fill(1)]), // a code in a longer varint than it needs
    did([0x90, 0x24, ...new Array(4097).fill(1)]), // more than 4,096 bytes of key
    formatKey('slh128s', new Uint8Array(31)), // a type this version knows, of another length
  ]) {
    assert.equal(isWellFormedKey(bad), false, bad.slice(0, 20));
  }
  assert.throws(() => parseKey(did([0xed, 0x01])), /^Error: invalid: /);
  assert.throws(() => parseKey(r.key.replace('did:key:z', 'did:key:u')), /did:key/);
  assert.throws(() => parseKey(r.key.replace('did:key:', 'did:web:')), /did:key/);
  assert.throws(() => parseKey(`slh128s:${b64u.encode(parseKey(r.key).publicKey)}`), /did:key/);
  assert.equal(d.id, keyCid(d.key));
});

test('identities are well-formed DIDs, and supported only as did:keys of root keys (02 §1)', () => {
  const r = root('codec');
  const d = key('codec');
  assert.ok(isIdentity(r.identity) && isWellFormedIdentity(r.identity));
  assert.equal(didMethod(r.identity), 'key');
  const ed25519 = `did:key:z${b58.encode(new Uint8Array([0xed, 0x01, ...new Array(32).fill(1)]))}`;
  for (const later of ['did:web:alice.example', 'did:web:alice.example%3A8443:users:alice', 'did:plc:ewvi7nxzyoun6zhxrhs64oiz', 'did:example:a::b', ed25519]) {
    assert.ok(isWellFormedIdentity(later), later);
    assert.equal(isIdentity(later), false, later);
  }
  assert.equal(didMethod('did:web:alice.example'), 'web');
  for (const bad of [
    d.key, // a signing key is no identity
    'did:Web:alice.example', // a method in uppercase
    'did:web:', // an empty id
    'did:web:alice.example:', // an empty last segment
    'did:web:alice.example/path', // a path
    'did:web:alice.example#key-1', // a fragment
    'did:web:a%zz', // an escape that isn't one
    `did:web:${'a'.repeat(249)}`, // 257 characters
    'alice', // not a DID
  ]) {
    assert.equal(isWellFormedIdentity(bad), false, bad.slice(0, 40));
  }
  assert.ok(isWellFormedIdentity(`did:web:${'a'.repeat(248)}`), '256 characters');
});

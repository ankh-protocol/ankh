import assert from 'node:assert/strict';
import { test } from 'node:test';
import { base58 } from '@scure/base';
import { b32, b64u, canonical, cidType, decodeSlot, rawCid, cidBytes, cidHash, cidOf, encodeSlot, H, isCid, isWellFormedCid, parseJson, utf8 } from '../src/codec.ts';
import { didMethod, formatKey, isIdentity, isWellFormedIdentity, isWellFormedKey, keySlot, keyTypeName, parseKey, rootOf } from '../src/algs.ts';
import { kem, key, root } from './helpers.ts';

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

test('JSON is read as 05 §1 allows it: no member twice, only integers and UTF-8', () => {
  assert.deepEqual(parseJson('{"a:b":"x:\\"y\\":{","c":[{"a":1},{"a":2}]}'), { 'a:b': 'x:"y":{', c: [{ a: 1 }, { a: 2 }] });
  assert.deepEqual(parseJson('{"a":"\\":","b\\\\":":"}'), { a: '":', 'b\\': ':' });
  assert.deepEqual(Object.keys(parseJson('{"__proto__":{"a":1}}') as object), ['__proto__']);
  assert.deepEqual(parseJson(utf8('{ "é": "🦀" }')), { é: '🦀' });
  for (const s of ['{"a":1,"a":1}', '{"a":1,"\\u0061":2}', '[{"b":{"a":1,"a":2}}]', '{"__proto__":1,"__proto__":2}']) assert.throws(() => parseJson(s), /twice/, s);
  assert.throws(() => parseJson('{"a":1.5}'), /integers/);
  for (const s of ['"\\ud800"', '{"\\ud800":1}', '[{"a":{"\\udc00":1}}]']) assert.throws(() => parseJson(s), /invalid: .*surrogate/, s);
  for (const s of ['', '{', '\ufeff{}']) assert.throws(() => parseJson(utf8(s)), /not JSON/, s);
  assert.throws(() => parseJson(new Uint8Array([0x22, 0xff, 0x22])), /not JSON/);
});

test('CIDs of objects ignore member order and leave out the named members', () => {
  assert.equal(cidOf({ a: 1, b: 2, sig: 'x' }, 'sig'), cidOf({ b: 2, a: 1 }));
  assert.match(cidOf({}), /^bafkrei[a-z2-7]{52}$/);
});

test('CIDs are raw CIDv1s of SHA-256 in lowercase base32, for objects and other bytes alike, and nothing else', () => {
  const d = cidOf({ hello: 'world' });
  const hash = H(utf8(canonical({ hello: 'world' })));
  assert.equal(d, 'b' + b32.encode(new Uint8Array([0x01, 0x55, 0x12, 0x20, ...hash])));
  assert.equal(d, rawCid(utf8(canonical({ hello: 'world' }))), 'the CID of an object is the CID of its canonical form\'s bytes');
  assert.equal(d.length, 59);
  assert.ok(isCid(d));
  assert.deepEqual(cidBytes(d), new Uint8Array([0x01, 0x55, 0x12, 0x20, ...hash]));
  assert.equal(cidBytes(d).length, 36);
  assert.deepEqual(cidHash(d), hash);

  const r = rawCid(utf8('hello'));
  assert.equal(r, 'b' + b32.encode(new Uint8Array([0x01, 0x55, 0x12, 0x20, ...H(utf8('hello'))])));
  // What IPFS's own tools give the bytes `hello`: `ipfs add --cid-version=1`, or `ipfs block put`.
  assert.equal(r, 'bafkreibm6jg3ux5qumhcn2b3flc3tyu6dmlb4xa7u5bf44yegnrjhc4yeq');
  assert.match(r, /^bafkrei[a-z2-7]{52}$/);
  assert.ok(isCid(r));

  const cid = (...bytes: number[]) => 'b' + b32.encode(new Uint8Array(bytes));
  // Well-formed, of a codec, hash function or length a later version may add (05 §2): values, not supported.
  for (const [later, type] of [
    [cid(0x01, 0x71, 0x12, 0x20, ...hash), undefined], // dag-cbor, a codec this implementation has no name for
    [cid(0x01, 0x80, 0x04, 0x12, 0x20, ...hash), 'json/sha2-256'],
    [cid(0x01, 0x55, 0x13, 0x40, ...hash, ...hash), undefined], // sha2-512
    [cid(0x01, 0x55, 0x16, 0x20, ...hash), 'raw/sha3-256'],
    [cid(0x01, 0x55, 0x12, 0x14, ...hash.slice(12)), 'raw/sha2-256/20'], // a hash shorter than the function gives
    [cid(0x01, 0x55, 0x12, 0x21, ...hash, 0), undefined], // a hash longer than the function gives: of no type
    [cid(0x01, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x7f, 0x12, 0x20, ...hash), undefined], // a codec of 9 bytes, 2^62 and more
  ] as const) {
    assert.equal(isCid(later), false, later);
    assert.ok(isWellFormedCid(later), later);
    assert.equal(cidType(later), type);
  }
  assert.equal(cidType(d), 'raw/sha2-256');
  assert.equal(cidType(r), 'raw/sha2-256');
  for (const bad of [
    d.slice(1), // no multibase prefix
    base58.encode(new Uint8Array([0x12, 0x20, ...hash])), // a bare multihash, CIDv0, Qm…
    cid(0x12, 0x20, ...hash), // a bare multihash with b
    cid(0x00, 0x01, 0x55, 0x12, 0x20, ...hash), // a leading zero byte
    cid(0x01, 0x55, 0x12, 0x21, ...hash), // a length the hash doesn't have
    cid(0x01, 0xd5, 0x00, 0x12, 0x20, ...hash), // a codec in a longer varint than it needs
    cid(0x01, 0x55, 0x12, 0x41, ...hash, ...hash, 0), // a hash of more than 64 bytes
    cid(0x01, 0x55, 0x12, 0x00), // an empty hash
    cid(0x02, 0x55, 0x12, 0x20, ...hash), // CIDv2
    'z' + base58.encode(cidBytes(d)), // base58btc, as before
    'B' + d.slice(1).toUpperCase(), // base32 in uppercase, another multibase
    d.slice(0, -1) + 'r', // unused low bits set
    `${d}a`,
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

test('base32 decoding is strict: lowercase, no padding, canonical trailing bits', () => {
  assert.deepEqual(b32.decode('aaaq'), new Uint8Array([0, 1]));
  assert.equal(b32.encode(new Uint8Array([0, 1])), 'aaaq');
  assert.throws(() => b32.decode('AAAQ'), /base32/);
  assert.throws(() => b32.decode('aaaq===='), /base32/);
  assert.throws(() => b32.decode('aaar'), /base32/); // unused low bits set
  assert.throws(() => b32.decode('aa1q'), /base32/);
});

test('slots are percent-encoded in exactly one way', () => {
  assert.equal(encodeSlot(''), '');
  assert.equal(encodeSlot('u5j4prqazvigh'), 'u5j4prqazvigh');
  assert.equal(encodeSlot('did:key:uoCR'), 'did:key:uoCR');
  assert.equal(encodeSlot('a/b c%é🦀'), 'a%2Fb%20c%25%C3%A9%F0%9F%A6%80');
  for (const s of ['', 'a/b c%é🦀', 'ankh:x/y/z', '~._-:', '\ufeff', '\ufeffa', 'a\ufeff']) assert.equal(decodeSlot(encodeSlot(s)), s);
  for (const s of ['a%2fb', '%41', 'a b', '%', '%C3', 'é']) assert.equal(decodeSlot(s), undefined, s);
});

test('keys are written one way, checked for type, length, role and canonical form', () => {
  const d = key('codec');
  const r = root('codec');
  assert.match(r.key, /^uoC[A-Za-z0-9_-]{44}$/, 'slhdsa-sha2-128s-pub, 0x1220');
  assert.match(d.key, /^usC/);
  assert.match(kem('codec').key, /^ujS/);
  assert.equal(parseKey(d.key, 'signing').publicKey.length, 897);
  assert.throws(() => parseKey(d.key, 'root'), /not allowed/);
  assert.equal(parseKey(r.key, 'root').publicKey.length, 32);
  assert.throws(() => parseKey(r.key, 'signing'), /not allowed/);
  assert.throws(() => parseKey(formatKey('slh128s', new Uint8Array(31))), /32 bytes/);
  const u = (bytes: number[]) => `u${b64u.encode(new Uint8Array(bytes))}`;
  const z = (bytes: number[]) => `z${base58.encode(new Uint8Array(bytes))}`;
  // Keys of types 05 §4 doesn't list are well-formed and unsupported, not invalid: a later version may add them,
  // in either multibase, as did:key writes Ed25519 in base58btc and ML-DSA in base64url.
  const ed25519 = z([0xed, 0x01, ...new Array(32).fill(1)]);
  const mldsa = u([0x90, 0x24, ...new Array(1312).fill(1)]);
  assert.throws(() => parseKey(ed25519), /^Error: unsupported: /, 'Ed25519');
  assert.throws(() => parseKey(mldsa), /^Error: unsupported: /, 'ML-DSA-44');
  const huge = u([0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x7f, ...new Array(32).fill(1)]); // a code of 9 bytes, past 2^53
  assert.equal(keyTypeName(huge), undefined);
  for (const k of [huge, ed25519, u([0xed, 0x01, ...new Array(32).fill(1)]), mldsa, u([0x90, 0x24, ...new Array(4096).fill(1)]), d.key, r.key]) {
    assert.ok(isWellFormedKey(k), k.slice(0, 20));
  }
  assert.equal(keyTypeName(mldsa), undefined);
  assert.equal(keyTypeName(d.key), 'falcon-512-pub');
  assert.equal(keyTypeName(r.key), 'slhdsa-sha2-128s-pub');
  assert.ok(isWellFormedKey(ed25519, 'root'), 'a type this version doesn\'t know may be any role');
  assert.equal(isWellFormedKey(d.key, 'root'), false, 'a type this version knows keeps to its role');
  for (const bad of [
    u([0xed, 0x01]), // no key
    u([0xed, 0x81, 0x00, ...new Array(32).fill(1)]), // a code in a longer varint than it needs
    u([0x90, 0x24, ...new Array(4097).fill(1)]), // more than 4,096 bytes of key
    z([0x90, 0x24, ...new Array(255).fill(1)]), // more than 256 bytes in base58btc
    z([0xa0, 0x24, ...parseKey(r.key).publicKey]), // a type this version knows, in base58btc rather than as did:key writes it
    formatKey('slh128s', new Uint8Array(31)), // a type this version knows, of another length
    r.key + '=', // padding
    r.identity, // an identity is no key
    `did:key:${d.key}`,
  ]) {
    assert.equal(isWellFormedKey(bad), false, bad.slice(0, 20));
  }
  assert.throws(() => parseKey(u([0xed, 0x01])), /^Error: invalid: /);
  assert.throws(() => parseKey(z([0xa0, 0x24, ...parseKey(r.key).publicKey])), /^Error: invalid: .*base64url/);
  assert.throws(() => parseKey(r.key.replace(/^u/, 'z')), /invalid/);
  assert.throws(() => parseKey(r.identity, 'root'), /^Error: invalid: .*only identities/);
  assert.throws(() => parseKey(`slh128s:${b64u.encode(parseKey(r.key).publicKey)}`), /one form/);
  // Records name a key by a CID that has whose it is, so two identities' names for one key differ (01 §4).
  assert.equal(keySlot(r.identity, d.key), cidOf({ author: r.identity, body: { publicKey: d.key } }));
  assert.notEqual(keySlot(r.identity, d.key), keySlot(root('codec-other').identity, d.key));
});

test('identities are well-formed DIDs, and supported only as did:keys of root keys (01 §1)', () => {
  const r = root('codec');
  const d = key('codec');
  assert.equal(r.identity, `did:key:${r.key}`);
  assert.equal(rootOf(r.identity), r.key);
  assert.ok(isIdentity(r.identity) && isWellFormedIdentity(r.identity));
  assert.equal(didMethod(r.identity), 'key');
  const ed25519 = `did:key:z${base58.encode(new Uint8Array([0xed, 0x01, ...new Array(32).fill(1)]))}`;
  for (const later of ['did:web:alice.example', 'did:web:alice.example%3A8443:users:alice', 'did:plc:ewvi7nxzyoun6zhxrhs64oiz', 'did:example:a::b', ed25519]) {
    assert.ok(isWellFormedIdentity(later), later);
    assert.equal(isIdentity(later), false, later);
  }
  assert.equal(didMethod('did:web:alice.example'), 'web');
  for (const bad of [
    r.key, // a key is no identity, even a root
    d.key,
    `did:key:${d.key}`, // more than 256 characters
    `did:key:${formatKey('slh128s', new Uint8Array(31))}`, // not a well-formed key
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

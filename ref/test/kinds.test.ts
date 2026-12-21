import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { b58, cidOf } from '../src/codec.ts';
import {
  AUTH_KIND,
  checkDefinition,
  checkValue,
  DEFINITION_SCHEMA,
  DELETION_KIND,
  ENCRYPTION_KEY_KIND,
  indexOf,
  KEY_KIND,
  KIND_INFO_KIND,
  kindOf,
  POST_DEFINITION,
  PROFILE_KIND,
  CHANNEL_MESSAGE_KIND,
  STANDARD_DEFINITIONS,
  textPaths,
  unindexedOf,
  type Definition,
  type Type,
} from '../src/kinds.ts';
import { kem, makeIdentity } from './helpers.ts';

const err = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as Error).message;
  }
  return 'no error';
};
const defErr = (d: unknown) => err(() => checkDefinition(d));
const regular = (fields: Record<string, unknown>, more: Record<string, unknown> = {}) => ({ name: 'x', storage: 'regular', fields, ...more });

test('the kinds the spec defines have the ids it lists (04 §5.7, §10)', () => {
  assert.equal(KEY_KIND, 'z3v8AuaeM8NX76GecCrZaUBv5h7vsf8Fk1ve8NyyHpViMpZuJfY');
  assert.equal(DELETION_KIND, 'z3v8AuafE1P5okUmLFcMdupHgboUW68CR3hUg1onaMqh1WFaaK1');
  assert.equal(AUTH_KIND, 'z3v8AuaVtCBSXGjVvgoj4JXrsQJ3SfRUB9zLMPLeGsJhzAre6Li');
  assert.equal(PROFILE_KIND, 'z3v8AuaU8yyKnPiGw9R6CJnDKzL1LKDyd6i6yQWZBZhD6jfbNiK');
  assert.equal(ENCRYPTION_KEY_KIND, 'z3v8Auaex8efdgS666hdAqRi39dJuhBi5Swfo8LuVP6kB4Vfd9B');
  assert.equal(CHANNEL_MESSAGE_KIND, 'z3v8Auag4WJcRZmQoW5nP1tTVnpBZVNK5eTcT4FpaB26CKc7U57');
  assert.equal(KIND_INFO_KIND, 'z3v8AuaeMuQo8JyhkKPEHWngPCEWhCZepZvzDCdeYBXXqFBMxxN');
  for (const [name, d] of Object.entries(STANDARD_DEFINITIONS)) {
    assert.equal(d.name, name);
    assert.equal(kindOf(d), cidOf(d as unknown as Record<string, unknown>));
    assert.equal(defErr(d), 'no error', name);
  }
});

test('the schema of definitions describes every definition the spec gives, and is in the language it describes', () => {
  for (const d of Object.values(STANDARD_DEFINITIONS)) {
    checkValue({ type: 'object', fields: DEFINITION_SCHEMA.fields, required: DEFINITION_SCHEMA.required }, d, 'definition', DEFINITION_SCHEMA.types);
  }
  // Its types are types, as a definition's are: the schema checks its own named type.
  checkValue({ type: 'ref', to: 'type' }, DEFINITION_SCHEMA.types.type, 'type', DEFINITION_SCHEMA.types);
  // A definition of a kind whose records were definitions, with the schema's fields, is valid.
  assert.equal(defErr({ name: 'definition', storage: 'regular', ...DEFINITION_SCHEMA }), 'no error');
});

test('the spec\'s example definitions are valid, and index what they say', () => {
  assert.deepEqual(Object.fromEntries(indexOf(POST_DEFINITION)), {
    content: ['text'],
    mentions: ['exact'],
    topics: ['exact'],
    'reply.author': ['exact'],
    'reply.kind': ['exact'],
    'reply.slot': ['exact'],
    'reply.space': ['exact'],
    'reply.id': ['exact'],
    'root.author': ['exact'],
    'root.kind': ['exact'],
    'root.slot': ['exact'],
    'root.space': ['exact'],
    'root.id': ['exact'],
    'quote.author': ['exact'],
    'quote.kind': ['exact'],
    'quote.slot': ['exact'],
    'quote.space': ['exact'],
    'quote.id': ['exact'],
    language: ['exact'],
  });
  assert.equal(kindOf(POST_DEFINITION), 'z3v8AuacNkpsV41DW42BD6m3Yd6hrQEGbtAzsiu1EomFcSXrF8J');
  const route: Definition = {
    name: 'route',
    storage: 'addressable',
    slot: { type: 'string', min: 1, max: 128 },
    fields: {
      title: { type: 'string', max: 200, index: ['prefix', 'text'] },
      region: { type: 'string', max: 64, index: ['exact'] },
      distanceM: { type: 'integer', index: ['exact'] },
      elevationM: { type: 'array', of: { type: 'integer' } },
      content: { type: 'string', index: ['text'] },
    },
    required: ['title'],
  };
  assert.deepEqual(Object.fromEntries(indexOf(route)), { title: ['prefix', 'text'], region: ['exact'], distanceM: ['exact'], content: ['text'] });
  assert.deepEqual(textPaths(route), ['title', 'content']);
  // A path goes through objects and arrays, into each element.
  const media = regular({ media: { type: 'array', of: { type: 'object', fields: { url: { type: 'url', index: ['exact'] }, meta: { type: 'object', fields: { w: { type: 'integer', index: ['exact'] } } } } } } });
  assert.deepEqual([...indexOf(media as Definition).keys()], ['media.url', 'media.meta.w']);
});

test('definitions: their members, name, storage and slot (04 §5.2, §5.5)', () => {
  assert.equal(defErr(regular({})), 'no error');
  assert.match(defErr([]), /a definition is an object/);
  assert.match(defErr({ name: 'x', storage: 'regular' }), /definition: missing fields/);
  assert.match(defErr(regular({}, { title: 'X' })), /unknown member title/);
  assert.match(defErr(regular({}, { max_lifetime: 60 })), /unknown member max_lifetime/, 'the old snake_case name');
  assert.match(defErr(regular({ reply_version: { type: 'id' } })), /member names/);
  assert.equal(defErr(regular({ replyVersion: { type: 'id', index: ['exact'] } })), 'no error');
  for (const name of ['Post', 'post-', '-post', 'two--words', 'a_b', 'a.b', '']) assert.match(defErr({ ...regular({}), name }), /name/, name);
  assert.match(defErr({ ...regular({}), name: 'x'.repeat(65) }), /at most 64 characters/);
  assert.equal(defErr({ ...regular({}), name: 'encryption-key2' }), 'no error');
  assert.match(defErr({ ...regular({}), storage: 'replaceable' }), /storage: must be one of/);
  assert.match(defErr({ ...regular({}), storage: 'addressable' }), /says what its slot holds/);
  assert.match(defErr(regular({}, { slot: { type: 'string' } })), /a regular kind has no slot/);
  for (const type of ['string', 'identity', 'id', 'address', 'cid']) {
    assert.equal(defErr({ name: 'x', storage: 'addressable', slot: { type }, fields: {} }), 'no error', type);
  }
  for (const type of ['integer', 'boolean', 'timestamp', 'key', 'url', 'base64url']) {
    assert.match(defErr({ name: 'x', storage: 'addressable', slot: { type }, fields: {} }), /a slot holds/, type);
  }
  assert.match(defErr({ name: 'x', storage: 'addressable', slot: { type: 'string', index: ['exact'] }, fields: {} }), /takes index/);
  assert.match(defErr({ name: 'x', storage: 'addressable', slot: { type: 'identity', max: 3 }, fields: {} }), /an identity takes no max/);
});

test('definitions: required, scope, expires and maxLifetime', () => {
  assert.equal(defErr(regular({ a: { type: 'string' } }, { required: ['a'] })), 'no error');
  assert.match(defErr(regular({ a: { type: 'string' } }, { required: ['b'] })), /required: b is not in fields/);
  assert.match(defErr(regular({ a: { type: 'string' } }, { required: ['a', 'a'] })), /twice/);
  assert.equal(defErr(regular({ a: { type: 'string' }, u: { type: 'url' } }, { scope: ['a', 'u'] })), 'no error');
  assert.match(defErr(regular({ n: { type: 'integer' } }, { scope: ['n'] })), /scope: n is not a field of type string or url/);
  assert.match(defErr(regular({}, { scope: ['missing'] })), /scope: missing is not a field/);
  assert.match(defErr(regular({ a: { type: 'string' } }, { scope: Array(9).fill('a') })), /at most 8 elements/);
  for (const expires of ['optional', 'required']) assert.equal(defErr(regular({}, { expires, maxLifetime: 60 })), 'no error');
  assert.equal(defErr(regular({}, { maxLifetime: 60 })), 'no error', 'no expires is optional');
  assert.match(defErr(regular({}, { expires: 'forbidden', maxLifetime: 60 })), /maxLifetime: not with expires forbidden/);
  assert.match(defErr(regular({}, { maxLifetime: 0 })), /maxLifetime: must be at least 1/);
  // deletable and store (04 §5.2): booleans. There is no editable: an addressable record can always be replaced.
  const addressable = (more: Record<string, unknown>) => defErr({ name: 'x', storage: 'addressable', slot: { type: 'string' }, fields: {}, ...more });
  for (const v of [true, false]) {
    assert.equal(addressable({ deletable: v, store: v }), 'no error');
    assert.equal(defErr(regular({}, { deletable: v, store: v })), 'no error');
    assert.match(addressable({ editable: v }), /unknown member editable/);
  }
  assert.match(addressable({ deletable: 'no' }), /deletable: must be true or false/);
  assert.match(defErr(regular({}, { store: 0 })), /store: must be true or false/);
  assert.match(defErr(regular({}, { expires: 'never' })), /expires: must be one of/);
});

test('types take only the members the table gives them (04 §5.3)', () => {
  const field = (t: unknown) => defErr(regular({ f: t }));
  const ok: unknown[] = [
    { type: 'string', min: 1, max: 2, values: ['a', 'bb'] },
    { type: 'integer', min: 0, max: 9 },
    { type: 'boolean' },
    { type: 'timestamp' },
    { type: 'identity' },
    { type: 'id' },
    { type: 'address' },
    { type: 'cid' },
    { type: 'key' },
    { type: 'url', max: 2000 },
    { type: 'base64url', max: 1000 },
    { type: 'array', of: { type: 'string' }, min: 0, max: 3, unique: true },
    { type: 'object', fields: { a: { type: 'string' } }, required: ['a'] },
    { type: 'map', of: { type: 'integer' }, max: 5 },
  ];
  for (const t of ok) assert.equal(field(t), 'no error', JSON.stringify(t));
  assert.match(field({ type: 'boolean', max: 1 }), /a boolean takes no max/);
  assert.equal(field({ type: 'string', max: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*' }), 'no error');
  for (const type of ['url', 'integer', 'identity', 'base64url']) assert.match(field({ type, pattern: 'a' }), /takes no pattern/, type);
  assert.match(field({ type: 'array', of: { type: 'string', pattern: '\\d+' } }), /fields.f.of.pattern: \\d isn't an I-Regexp escape/);
  assert.match(field({ type: 'string', pattern: '(a{2}){2}' }), /fields.f.pattern: a range quantifier can't quantify one inside it/);
  assert.match(field({ type: 'string', pattern: 'a{257}' }), /fields.f.pattern: written out, it has 257 atoms, more than 256/);
  assert.equal(field({ type: 'string', pattern: '.{0,256}' }), 'no error');
  assert.match(field({ type: 'string', pattern: '' }), /pattern: must be at least 1 characters/);
  assert.match(field({ type: 'string', pattern: 'x'.repeat(257) }), /pattern: must be at most 256 characters/);
  assert.match(field({ type: 'string', pattern: '[^]' }), /\[\^\] isn't allowed/);
  // A slot that's a string may take a pattern too.
  assert.equal(defErr({ name: 'x', storage: 'addressable', slot: { type: 'string', pattern: '[a-z]{2}-[0-9]{4}' }, fields: {} }), 'no error');
  assert.match(defErr({ name: 'x', storage: 'addressable', slot: { type: 'string', pattern: '\\w' }, fields: {} }), /definition.slot.pattern: \\w isn't/);
  assert.match(field({ type: 'integer', values: ['1'] }), /an? integer takes no values/);
  assert.match(field({ type: 'url', min: 1 }), /a url takes no min/);
  assert.match(field({ type: 'map', of: { type: 'string' }, unique: true }), /a map takes no unique/);
  assert.match(field({ type: 'string', min: 3, max: 2 }), /min is greater than max/);
  assert.match(field({ type: 'array' }), /an? array needs of/);
  assert.match(field({ type: 'object' }), /an? object needs fields/);
  assert.match(field({ type: 'map' }), /a map needs of/);
  assert.match(field({ type: 'ref' }), /a ref needs to/);
  assert.match(field({ type: 'float' }), /type: must be one of/);
  assert.match(field({ type: 'string', note: 'x' }), /unknown member note/);
  assert.match(field({ type: 'object', fields: { a: { type: 'string' } }, required: ['b'] }), /required names b, which is not in its fields/);
  assert.match(field({ type: 'string', values: [] }), /values: must have at least 1/);
  assert.match(field({ type: 'array', of: { type: 'array', of: { type: 'boolean', min: 1 } } }), /fields.f.of.of: a boolean takes no min/);
});

test('ref types name types in types, which may contain themselves but not be only a ref', () => {
  const tree = { node: { type: 'object', fields: { kids: { type: 'array', of: { type: 'ref', to: 'node' } }, label: { type: 'string' } } } };
  assert.equal(defErr(regular({ root: { type: 'ref', to: 'node' } }, { types: tree })), 'no error');
  assert.match(defErr(regular({ root: { type: 'ref', to: 'leaf' } }, { types: tree })), /no type named "leaf"/);
  assert.match(defErr(regular({ root: { type: 'ref', to: 'node' } })), /no type named "node"/);
  assert.match(defErr(regular({}, { types: { a: { type: 'ref', to: 'a' } } })), /can't be only a ref/);
  assert.match(defErr(regular({}, { types: { a: { type: 'object', fields: { b: { type: 'ref', to: 'nope' } } } } })), /no type named "nope"/);
  // A value of a ref type is checked against the type it names, all the way down.
  const d = { types: tree as Record<string, Type> };
  checkValue({ type: 'ref', to: 'node' }, { label: 'a', kids: [{ kids: [] }] }, 'body.root', d.types);
  assert.match(err(() => checkValue({ type: 'ref', to: 'node' }, { kids: [{ label: 1 }] }, 'body.root', d.types)), /body.root.kids\[0\].label: must be a string/);
});

test('index: only on a field\'s or an object member\'s type, on a path queries reach, in a mode its type allows (04 §5.4)', () => {
  const idx = (t: unknown, more = {}) => defErr(regular({ f: t }, more));
  for (const type of ['string', 'integer', 'boolean', 'timestamp', 'identity', 'id', 'address', 'cid', 'key', 'url']) {
    assert.equal(idx({ type, index: ['exact'] }), 'no error', type);
    assert.equal(idx({ type: 'array', of: { type }, index: ['exact'] }), 'no error', `array of ${type}`);
  }
  assert.equal(idx({ type: 'string', index: ['exact', 'text', 'prefix'] }), 'no error');
  assert.equal(idx({ type: 'array', of: { type: 'string' }, index: ['prefix', 'text'] }), 'no error');
  assert.match(idx({ type: 'base64url', index: ['exact'] }), /exact indexes/);
  assert.match(idx({ type: 'object', fields: {}, index: ['exact'] }), /exact indexes/);
  assert.match(idx({ type: 'map', of: { type: 'string' }, index: ['exact'] }), /exact indexes/);
  assert.match(idx({ type: 'array', of: { type: 'array', of: { type: 'string' } }, index: ['exact'] }), /exact indexes/);
  assert.match(idx({ type: 'array', of: { type: 'object', fields: {} }, index: ['exact'] }), /exact indexes/);
  assert.match(idx({ type: 'array', of: { type: 'base64url' }, index: ['exact'] }), /exact indexes/);
  assert.match(idx({ type: 'integer', index: ['text'] }), /text indexes strings/);
  assert.match(idx({ type: 'url', index: ['prefix'] }), /prefix indexes strings/);
  assert.match(idx({ type: 'array', of: { type: 'integer' }, index: ['prefix'] }), /prefix indexes strings/);
  // sort: one value of a type that orders, on a path through no array.
  for (const type of ['string', 'integer', 'timestamp', 'identity', 'id', 'address', 'cid', 'key', 'url']) {
    assert.equal(idx({ type, index: ['sort'] }), 'no error', type);
  }
  assert.equal(idx({ type: 'integer', index: ['exact', 'sort'] }), 'no error');
  assert.equal(idx({ type: 'object', fields: { w: { type: 'integer', index: ['sort'] } } }), 'no error');
  assert.match(idx({ type: 'boolean', index: ['sort'] }), /sort indexes one value of .*, not a boolean/);
  assert.match(idx({ type: 'array', of: { type: 'integer' }, index: ['sort'] }), /not an array/);
  assert.match(idx({ type: 'array', of: { type: 'object', fields: { w: { type: 'integer', index: ['sort'] } } } }), /a path with one value, not one through an array/);
  // Modes this document doesn't define are allowed, on any type, if they are lowercase words.
  assert.equal(idx({ type: 'string', index: ['exact', 'geo'] }), 'no error');
  assert.equal(idx({ type: 'object', fields: {}, index: ['geo'] }), 'no error');
  for (const mode of ['Geo', 'geo-hash', 'geo2', '']) assert.notEqual(idx({ type: 'string', index: [mode] }), 'no error', mode);
  assert.match(idx({ type: 'string', index: ['Geo'] }), /modes are lowercase words/);
  assert.match(idx({ type: 'string', index: ['x'.repeat(33)] }), /at most 32 characters/);
  assert.match(idx({ type: 'string', index: ['text', 'text'] }), /twice/);
  assert.match(idx({ type: 'string', index: [] }), /at least 1/);
  // Not on an array's or a map's of, nor a named type, nor anything a path can't reach.
  assert.match(idx({ type: 'array', of: { type: 'string', index: ['exact'] } }), /fields.f.of: only the type of a field/);
  assert.match(idx({ type: 'map', of: { type: 'string', index: ['exact'] } }), /only the type of a field/);
  assert.match(idx({ type: 'map', of: { type: 'object', fields: { a: { type: 'string', index: ['exact'] } } } }), /fields.f.of.fields.a: only the type of a field/);
  assert.match(idx({ type: 'ref', to: 't' }, { types: { t: { type: 'string', index: ['exact'] } } }), /types.t: only the type of a field/);
  assert.match(idx({ type: 'ref', to: 't' }, { types: { t: { type: 'object', fields: { a: { type: 'string', index: ['exact'] } } } } }), /types.t.fields.a: only the type of a field/);
  assert.match(idx({ type: 'ref', to: 't', index: ['exact'] }, { types: { t: { type: 'string' } } }), /exact indexes/);
});

test('a definition indexes at most 32 paths', () => {
  const fields = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`f${i}`, { type: 'string', index: ['exact', 'text'] }]));
  assert.equal(defErr(regular(fields(32))), 'no error');
  assert.match(defErr(regular(fields(33))), /indexes 33 paths, more than 32/);
  // Paths inside objects count too.
  assert.match(defErr(regular({ ...fields(32), o: { type: 'object', fields: { x: { type: 'integer', index: ['exact'] } } } })), /more than 32/);
});

test('what a store that supports only some modes leaves out (05 §2.4)', () => {
  const route = regular({ title: { type: 'string', index: ['prefix', 'text'] }, region: { type: 'string', index: ['exact'] } }) as Definition;
  assert.equal(unindexedOf(route), undefined);
  assert.deepEqual(unindexedOf(route, ['exact', 'text']), { title: ['prefix'] });
  assert.deepEqual(unindexedOf(route, ['exact']), { title: ['prefix', 'text'] });
  // A mode the store doesn't know is left out like one it doesn't support.
  const place = regular({ at: { type: 'string', index: ['exact', 'geo'] } }) as Definition;
  assert.deepEqual(Object.fromEntries(indexOf(place)), { at: ['exact', 'geo'] });
  assert.deepEqual(unindexedOf(place), { at: ['geo'] });
});

test('values of each type (04 §5.3)', () => {
  const ann = makeIdentity('kinds/ann');
  const id = cidOf({ x: 1 });
  const address = formatAddress(ann.identity, id, 'a b');
  const ok = (type: Type, v: unknown) => assert.equal(err(() => checkValue(type, v, 'v')), 'no error', `${type.type} ${JSON.stringify(v)?.slice(0, 40)}`);
  const bad = (type: Type, v: unknown, re: RegExp) => assert.match(err(() => checkValue(type, v, 'v')), re, `${type.type} ${JSON.stringify(v)?.slice(0, 40)}`);
  ok({ type: 'string' }, '');
  ok({ type: 'string', pattern: '[a-z]+' }, 'abc');
  bad({ type: 'string', pattern: '[a-z]+' }, 'abc1', /must match the pattern "\[a-z\]\+"/);
  bad({ type: 'string', pattern: '.+' }, 'a\nb', /must match the pattern/);
  ok({ type: 'string', min: 2, max: 2 }, '🦀é');
  bad({ type: 'string', max: 1 }, 'ab', /at most 1 characters/);
  bad({ type: 'string', min: 1 }, '', /at least 1 characters/);
  bad({ type: 'string', values: ['a'] }, 'b', /one of "a"/);
  bad({ type: 'string' }, 1, /must be a string/);
  ok({ type: 'integer', min: 1, max: 3 }, 3);
  bad({ type: 'integer', max: 3 }, 4, /at most 3/);
  bad({ type: 'integer' }, '1', /integer/);
  bad({ type: 'integer' }, true, /integer/);
  ok({ type: 'boolean' }, false);
  bad({ type: 'boolean' }, 'true', /true or false/);
  ok({ type: 'timestamp' }, '2026-12-11T21:13:20.123Z');
  bad({ type: 'timestamp' }, '2026-12-11T21:13:20Z', /timestamp/);
  ok({ type: 'identity' }, ann.identity);
  bad({ type: 'identity' }, ann.signing(0).key, /identity/);
  ok({ type: 'id' }, id);
  bad({ type: 'id' }, id.toUpperCase(), /record id/);
  ok({ type: 'cid' }, id);
  bad({ type: 'cid' }, `1620${id.slice(4)}`, /CID/);
  ok({ type: 'address' }, address);
  bad({ type: 'address' }, address.replace('%20', ' '), /address/);
  bad({ type: 'address' }, `ankh:${ann.identity}/${id}`, /address/);
  assert.match(defErr(regular({ f: { type: 'record' } })), /type: must be one of/, 'no type takes a record by URI');
  assert.match(defErr(regular({ f: { type: 'reference' } })), /type: must be one of/);
  for (const v of [ann.identity, ann.signing(0).key, kem('kinds').key]) ok({ type: 'key' }, v);
  bad({ type: 'key' }, 'did:key:z1', /key/);
  // What a later version may add, an identity of another DID method, a CID of another hash function, a key of
  // another type, need only be well-formed in a body (04 §5.3).
  const sha3 = 'z' + b58.encode(new Uint8Array([0x01, 0x80, 0x04, 0x16, 0x20, ...new Array(32).fill(7)]));
  const rawSha3 = 'z' + b58.encode(new Uint8Array([0x01, 0x55, 0x16, 0x20, ...new Array(32).fill(7)]));
  ok({ type: 'identity' }, 'did:web:alice.example');
  bad({ type: 'identity' }, 'did:Web:alice.example', /identity/);
  ok({ type: 'id' }, sha3);
  bad({ type: 'id' }, rawSha3, /record id/);
  ok({ type: 'cid' }, rawSha3);
  ok({ type: 'address' }, formatAddress('did:web:alice.example%3A8443:users:alice', id, 'a b'));
  ok({ type: 'address' }, formatAddress(ann.identity, sha3, 'a b'));
  bad({ type: 'address' }, formatAddress(ann.identity, rawSha3, 'a b'), /address/);
  ok({ type: 'key' }, `did:key:z${b58.encode(new Uint8Array([0x90, 0x24, ...new Array(1312).fill(1)]))}`);
  // Any absolute URL the URL Standard parses, whether or not it's in the form it serializes to.
  for (const v of ['https://relay.example.com', 'https://example.com/', 'https://example.com/ankh', 'mailto:a@example.com', 'https://example.com/a?b=c#d', 'HTTPS://EXAMPLE.com']) {
    ok({ type: 'url' }, v);
  }
  for (const v of ['/relative', 'example.com', 'relay.example.com/ankh', 'https://', 'https://exa mple.com/', '']) bad({ type: 'url' }, v, /absolute URL/);
  bad({ type: 'url', max: 10 }, 'https://example.com/', /at most 10/);
  ok({ type: 'base64url', max: 4 }, 'AQID');
  bad({ type: 'base64url' }, 'AQID==', /base64url/);
  bad({ type: 'base64url' }, 'AQIE+', /base64url/);
  bad({ type: 'base64url', max: 3 }, 'AQID', /at most 3/);
  ok({ type: 'array', of: { type: 'integer' }, min: 1, max: 2, unique: true }, [1, 2]);
  bad({ type: 'array', of: { type: 'integer' }, max: 1 }, [1, 2], /at most 1 elements/);
  bad({ type: 'array', of: { type: 'integer' }, unique: true }, [1, 1], /twice/);
  bad({ type: 'array', of: { type: 'object', fields: { a: { type: 'integer' } } }, unique: true }, [{ a: 1 }, { a: 1 }], /twice/);
  bad({ type: 'array', of: { type: 'integer' } }, [1, 'a'], /v\[1\]: must be an integer/);
  ok({ type: 'object', fields: { a: { type: 'integer' } } }, {});
  bad({ type: 'object', fields: { a: { type: 'integer' } }, required: ['a'] }, {}, /missing a/);
  bad({ type: 'object', fields: {} }, { a: 1 }, /unknown member a/);
  bad({ type: 'object', fields: {} }, [], /must be an object/);
  ok({ type: 'map', of: { type: 'string' }, max: 2 }, { content: 'x', kind2: 'y' });
  bad({ type: 'map', of: { type: 'string' }, max: 1 }, { a: 'x', b: 'y' }, /at most 1 members/);
  bad({ type: 'map', of: { type: 'string' } }, { a: 1 }, /v.a: must be a string/);
  bad({ type: 'map', of: { type: 'string' } }, { A: 'x' }, /member names/);
  ok({ type: 'map', of: { type: 'string' } }, { replyVersion: 'x' });
  bad({ type: 'map', of: { type: 'string' } }, { reply_version: 'x' }, /member names are a lowercase letter, then letters and digits/);
  bad({ type: 'map', of: { type: 'string' } }, { 'reply-version': 'x' }, /member names/);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MULTICODEC, parseKey, verify, type Context } from '../src/algs.ts';
import { canonical, concat, digestOf, hex, isTimestamp, varint } from '../src/codec.ts';
import { formatAddress, parseAddress } from '../src/event.ts';
import { parseQueryString, queryTarget } from '../src/http.ts';
import { resolveKey } from '../src/keys.ts';
import { Store } from '../src/store.ts';
import { validateEvent } from '../src/validate.ts';
import { buildVectors } from '../scripts/build-vectors.ts';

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
  assert.equal(hex(parseKey(v.identity.identity, 'root').publicKey), v.identity.public_key_hex);
  for (const k of [...v.signatures, v.kem]) {
    const { alg, publicKey } = parseKey(k.key);
    assert.equal(hex(concat(varint(MULTICODEC[alg]), publicKey)).slice(0, 4), k.multicodec_varint_hex, k.key.slice(0, 16));
  }
  for (const a of v.addresses) {
    if (a.valid) {
      assert.equal(formatAddress(a.author, a.kind, a.slot), a.uri, a.name);
      assert.deepEqual(parseAddress(a.uri), { author: a.author, kind: a.kind, slot: a.slot }, a.name);
    } else {
      assert.equal(parseAddress(a.uri), undefined, a.name);
    }
  }
  for (const u of v.query_urls) {
    if (u.valid) {
      assert.equal(queryTarget('/query', u.query, u.after), u.target, u.name);
      const parsed = parseQueryString(u.target.slice('/query?'.length));
      assert.deepEqual(parsed, u.after ? { query: u.query, after: u.after } : { query: u.query }, u.name);
    } else {
      assert.throws(() => parseQueryString(u.search), /^AnkhError: invalid: |invalid: /, u.name);
    }
  }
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
  for (const c of read('queries.json').counts) assert.equal(store.count(c.query), c.expected, c.name);
});

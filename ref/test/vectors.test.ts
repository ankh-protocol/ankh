import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatAddress, formatRecordUri, isRecordUri, parseAddress, parseRecordUri } from '../src/address.ts';
import { MULTICODEC, parseKey, verify, type Context } from '../src/algs.ts';
import { canonical, concat, digestOf, hex, isTimestamp, varint } from '../src/codec.ts';
import { hllAdd, hllDecode, hllEncode, hllEstimate, hllHash, hllNew } from '../src/hll.ts';
import { parseQueryString, queryTarget } from '../src/http.ts';
import { resolveKey } from '../src/keys.ts';
import { compilePattern } from '../src/iregexp.ts';
import { checkDefinition, kindOf, kinds, type Definition } from '../src/kinds.ts';
import { Store } from '../src/store.ts';
import { validateRecord } from '../src/validate.ts';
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
  for (const s of v.signatures) assert.ok(verify(s.key, s.deterministicSig, s.digest, s.context as Context), s.alg);
  assert.equal(hex(parseKey(v.identity.identity, 'root').publicKey), v.identity.publicKeyHex);
  for (const k of [...v.signatures, v.kem]) {
    const { alg, publicKey } = parseKey(k.key);
    assert.equal(hex(concat(varint(MULTICODEC[alg]), publicKey)).slice(0, 4), k.multicodecVarintHex, k.key.slice(0, 16));
  }
  for (const a of v.addresses) {
    if (a.valid) {
      assert.equal(formatAddress(a.author, a.kind, a.slot), a.uri, a.name);
      assert.deepEqual(parseAddress(a.uri), { author: a.author, kind: a.kind, slot: a.slot }, a.name);
    } else {
      assert.equal(parseAddress(a.uri), undefined, a.name);
    }
  }
  for (const u of v.recordUris) {
    if (u.valid) {
      assert.equal(formatRecordUri(u.author, u.id), u.uri, u.name);
      assert.deepEqual(parseRecordUri(u.uri), { author: u.author, id: u.id }, u.name);
    } else {
      assert.equal(isRecordUri(u.uri), false, u.name);
    }
  }
  const h = v.hll;
  const prefix = 'ankh:did:key:z0/';
  const item = (i: number) => `ankh:did:key:z${i}/${h.items[0].address.slice(prefix.length)}`;
  for (const [i, it] of h.items.entries()) {
    assert.equal(item(i), it.address);
    assert.equal(hex(hllHash(h.query, it.address)), it.hash);
  }
  for (const set of h.sets) {
    const r = hllNew();
    for (let i = 0; i < set.addresses; i++) hllAdd(r, h.query, item(i));
    assert.equal(hllEncode(r), set.hll, `${set.addresses} addresses`);
    assert.equal(hllEstimate(r), set.estimate, `${set.addresses} addresses`);
  }
  for (const it of h.regular) assert.equal(hex(hllHash(h.regularQuery, it.id)), it.hash);
  for (const u of v.queryUrls) {
    if (u.valid) {
      assert.equal(queryTarget('/query', u.query, u.after), u.target, u.name);
      const parsed = parseQueryString(u.target.slice('/query?'.length));
      assert.deepEqual(parsed, u.after ? { query: u.query, after: u.after } : { query: u.query }, u.name);
    } else {
      assert.throws(() => parseQueryString(u.search), /^AnkhError: invalid: |invalid: /, u.name);
    }
  }
});

test('kind vectors: each definition hashes to its id, and the invalid ones are refused', () => {
  const v = read('kinds.json');
  for (const k of v.valid) {
    assert.equal(kindOf(k.definition), k.id, k.name);
    assert.deepEqual(Object.fromEntries(checkDefinition(k.definition)), k.indexes, k.name);
  }
  for (const k of v.invalid) assert.throws(() => checkDefinition(k.definition), (e: Error) => e.message === `invalid: ${k.reason}`, k.name);
  for (const p of v.patterns) {
    if (!p.valid) {
      assert.throws(() => compilePattern(p.pattern), (e: Error) => e.message === `invalid: ${p.reason}`, p.pattern);
      continue;
    }
    assert.equal(compilePattern(p.pattern).atoms, p.atoms, p.pattern);
    for (const m of p.matches) assert.equal(compilePattern(p.pattern).matches(m.string), m.match, `${p.pattern} against ${JSON.stringify(m.string).slice(0, 40)}`);
  }
});

test('key and record vectors verify', () => {
  const kv = read('keys.json');
  for (const s of kv.resolved) assert.deepEqual(resolveKey(kv.identity, s.id, kv.keyRecords), s);
  const ev = read('records.json');
  const byId = new Map<string, Definition>(read('kinds.json').valid.map((k: { id: string; definition: Definition }) => [k.id, k.definition]));
  const lookup = kinds(...Object.values(ev.kinds as Record<string, string>).map((id) => byId.get(id)!));
  for (const c of ev.cases) assert.deepEqual(validateRecord(c.record, kv.keyRecords, lookup), c.expected, c.name);
});

test('query vectors return the same records, in the same order', () => {
  const kv = read('keys.json');
  const store = new Store(() => Date.parse(read('queries.json').now));
  for (const e of kv.keyRecords) store.put(e);
  for (const c of read('records.json').cases) if (c.expected.valid) store.put(c.record);
  for (const q of read('queries.json').queries) assert.deepEqual(store.query(q.query).map((e) => e.id), q.expected, q.name);
  for (const c of read('queries.json').counts) {
    assert.equal(store.count(c.query), c.expected, c.name);
    if (c.hll) {
      assert.equal(hllEncode(store.hll(c.query)), c.hll, c.name);
      assert.equal(hllEstimate(hllDecode(c.hll)), c.estimate, c.name);
    }
  }
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatAddress, formatRecordUri, parseAddress, parseRecordUri } from '../src/address.ts';
import { didMethod, isIdentity, isWellFormedIdentity, isWellFormedKey, keyTypeName, MULTICODEC, kemKeyPair, parseKey, rootOf, verify, xwing, type Context } from '../src/algs.ts';
import { b64u, canonical, cidOf, cidType, concat, hex, isCid, isTimestamp, isWellFormedCid, varint } from '../src/codec.ts';
import { hllAdd, hllCount, hllDecode, hllEncode, hllEstimate, hllHash, hllNew } from '../src/hll.ts';
import { errorResponse, parseQueryString, publishResponse, queryTarget } from '../src/http.ts';
import { authHeader, authToken, checkAuth, checkBoundBody, checkToken, operationKind, parseAuthToken, RELAY_OPERATIONS, ServiceKeys } from '../src/auth.ts';
import { resolveKey } from '../src/keys.ts';
import { compilePattern } from '../src/iregexp.ts';
import { derivationKey, deriveSecret, nostrKeyPair } from '../src/derive.ts';
import { publishRequest } from '../src/publish.ts';
import { ALL_DEFINITIONS, checkDefinition, definitionBytes, kindOf, kinds, type Definition } from '../src/kinds.ts';
import { validateRecord } from '../src/validate.ts';
import { facetsOf, facetText, type Facet } from '../src/facets.ts';
import { readInfo } from '../src/info.ts';
import type { Store, StoreRule } from '../src/store.ts';
import { checkRegistration, checkVapid, decryptPush, encryptPush, registrationId } from '../src/push.ts';
import { buildVectors } from '../scripts/build-vectors.ts';
import { newStore } from './helpers.ts';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../vectors/${name}`, import.meta.url), 'utf8'));

test('vectors reproduce byte for byte', () => {
  for (const [name, data] of Object.entries(buildVectors())) {
    assert.deepEqual(JSON.parse(JSON.stringify(data)), read(name), `${name} is stale: run npm run vectors`);
  }
});

test('X-Wing is as its draft says (05 §4): the first test vector of draft-connolly-cfrg-xwing-kem-11', () => {
  const bytes = (h: string) => Uint8Array.from(Buffer.from(h, 'hex'));
  const pair = kemKeyPair(bytes('7f9c2ba4e88f827d616045507605853ed73b8093f6efbc88eb1a6eacfa66ef26'));
  const eseed = bytes('3cb1eea988004b93103cfb0aeefd2a686e01fa4a58e8a3639ca8a1e3f9ae57e235b8cc873c23dc62b8d260169afa2f75ab916a58d974918835d25e6a435085b2');
  const { cipherText, sharedSecret } = xwing.encapsulate(parseKey(pair.key, 'encryption').publicKey, eseed);
  assert.equal(cipherText.length, 1120);
  assert.equal(hex(sharedSecret), 'd2df0522128f09dd8e2c92b1e905c793d8f57a54c3da25861f10bf4ca613e384');
  assert.deepEqual(xwing.decapsulate(cipherText, pair.secretKey), sharedSecret);
});

test('encoding vectors verify', () => {
  const v = read('encoding.json');
  for (const c of v.canonical) {
    assert.equal(canonical(c.input), c.canonical);
    assert.equal(cidOf(c.input), c.cid);
  }
  for (const t of v.timestamps) assert.equal(isTimestamp(t.input), t.valid, t.input);
  for (const s of v.signatures) assert.ok(verify(s.key, s.deterministicSig, s.cid, s.context as Context), s.alg);
  assert.equal(hex(parseKey(rootOf(v.identity.identity), 'root').publicKey), v.identity.publicKeyHex);
  for (const k of [...v.signatures, v.kem]) {
    const { alg, publicKey } = parseKey(k.key);
    assert.equal(hex(concat(varint(MULTICODEC[alg]), publicKey)).slice(0, 4), k.multicodecVarintHex, k.key.slice(0, 16));
  }
  for (const a of v.addresses) {
    if (a.valid) {
      assert.equal(formatAddress(a.author, a.kind, a.slot, a.space), a.uri, a.name);
      const parts = { author: a.author, kind: a.kind, slot: a.slot };
      assert.deepEqual(parseAddress(a.uri), a.space ? { ...parts, space: a.space } : parts, a.name);
    } else {
      assert.equal(parseAddress(a.uri), undefined, a.name);
    }
  }
  for (const u of v.recordUris) {
    if (u.valid) {
      assert.equal(formatRecordUri(u.author, u.id, u.space), u.uri, u.name);
      const parts = { author: u.author, id: u.id };
      assert.deepEqual(parseRecordUri(u.uri), u.space ? { ...parts, space: u.space } : parts, u.name);
      assert.equal(parseAddress(u.uri), undefined, `${u.name}: no address`);
    } else {
      assert.equal(parseRecordUri(u.uri), undefined, u.name);
    }
  }
  for (const c of v.cids) {
    assert.equal(isWellFormedCid(c.cid), c.wellFormed, c.name);
    assert.equal(isCid(c.cid), c.supported, c.name);
    assert.equal(cidType(c.cid) ?? null, c.type, c.name);
  }
  for (const c of v.identities) {
    assert.equal(isWellFormedIdentity(c.identity), c.wellFormed, c.name);
    assert.equal(isIdentity(c.identity), c.supported, c.name);
    if (c.wellFormed) assert.equal(didMethod(c.identity), c.method, c.name);
  }
  for (const c of v.keys) {
    assert.equal(isWellFormedKey(c.key), c.wellFormed, c.name);
    assert.equal(keyTypeName(c.key) ?? null, c.type, c.name);
  }
  const h = v.hll;
  const prefix = 'ankh:did:key:u0/';
  const item = (i: number) => `ankh:did:key:u${i}/${h.items[0].address.slice(prefix.length)}`;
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
  for (const m of h.merges) {
    assert.equal(hllCount(m.counts.map((c: { count: number; hll: string }) => ({ count: c.count, hll: hllDecode(c.hll) }))), m.merged, m.name);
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
    assert.deepEqual(Object.fromEntries([...checkDefinition(k.definition)].map(([path, modes]) => [`body.${path}`, modes])), k.indexes, k.name);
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
  for (const c of ev.facets) assert.deepEqual(facetsOf(c.body).map((f: Facet) => ({ ...f, text: facetText(c.body.content, f) })), c.expected, c.name);
});

/** The definitions in kinds.json, by kind. */
const byId = new Map<string, Definition>(read('kinds.json').valid.map((k: { id: string; definition: Definition }) => [k.id, k.definition]));

/** Teach a store the kinds records.json lists, from kinds.json. */
function teachKinds(store: Store): void {
  for (const id of Object.values(read('records.json').kinds as Record<string, string>)) assert.equal(store.addDefinition(id, definitionBytes(byId.get(id)!)).ok, true);
}

test('request vectors answer the same, step by step (07 §2)', () => {
  const kv = read('keys.json');
  const qv = read('queries.json');
  const store = newStore(() => Date.parse(qv.now));
  for (const e of [...kv.keyRecords, qv.judyKey]) store.put(e);
  assert.ok(qv.requests.length >= 15);
  for (const step of qv.requests) assert.deepEqual(publishResponse(step.body.record?.id ?? '', store.receive(step.body)), step.expected, step.name);
});

test('scheduling vectors answer the same, step by step (07 §7)', () => {
  const kv = read('keys.json');
  const qv = read('queries.json');
  let now = 0;
  const store = newStore(() => now);
  for (const e of [...kv.keyRecords, qv.judyKey]) store.put(e);
  assert.ok(qv.scheduled.length >= 15);
  for (const step of qv.scheduled) {
    now = Date.parse(step.now);
    const body = publishRequest(step.record, (k) => byId.get(k), step.replaces);
    const result = step.request === 'publish' ? store.receive(body, step.as) : step.request === 'schedule' ? store.hold(body, step.as) : store.release(body, step.as);
    assert.deepEqual(publishResponse(step.record.id, result), step.expected, step.name);
  }
});

test('publishing vectors answer the same, step by step', () => {
  const kv = read('keys.json');
  const qv = read('queries.json');
  const store = newStore(() => Date.parse(qv.now));
  for (const e of [...kv.keyRecords, qv.judyKey]) store.put(e);
  for (const step of qv.publishing) assert.deepEqual(publishResponse(step.record.id, store.receive(publishRequest(step.record, (k) => byId.get(k), step.replaces), step.as)), step.expected, step.name);
});

test('challenge vectors answer the same, step by step (10 §2)', () => {
  const kv = read('keys.json');
  const qv = read('queries.json');
  const store = newStore(() => Date.parse(qv.now), { auth: readInfo(qv.relayInfo).auth as { work: number }, rules: readInfo(qv.relayInfo).publish as StoreRule[] });
  for (const e of [...kv.keyRecords, qv.judyKey]) store.put(e);
  assert.ok(qv.challenges.length >= 5);
  for (const step of qv.challenges) {
    if (step.request === 'publish') {
      assert.deepEqual(publishResponse(step.record.id, store.receive(publishRequest(step.record, (k) => byId.get(k)))), step.expected, step.name);
      continue;
    }
    const r = checkAuth(authHeader(step.record), store, qv.relay, { method: 'GET', target: '' }, RELAY_OPERATIONS.query)!;
    const got = r.ok ? { author: r.author } : errorResponse(r.code, r.message, 'challenges' in r ? { challenges: r.challenges } : {});
    assert.deepEqual(got, step.expected, step.name);
  }
});

test('auth vectors: tokens, and what a service makes of each request (09)', () => {
  const v = read('auth.json');
  const { keyRecords } = read('keys.json');
  const find = (author: string, key: string) => keyRecords.filter((e: { author: string; slot: string }) => e.author === author && e.slot === key);
  for (const o of v.operations) assert.equal(operationKind(o.name), o.kind, o.name);
  for (const t of v.tokens) {
    assert.equal(authToken(t.record), t.token, t.name);
    assert.deepEqual(parseAuthToken(t.token), t.record, t.name);
  }
  for (const c of v.requests) {
    const r = checkToken(c.authorization, { url: v.url, now: Date.parse(v.now), request: { method: c.method, target: c.target }, operation: c.operation, keyRecords: find })!;
    const body = new TextEncoder().encode(c.body ?? '');
    const got = !r.ok ? { error: r.code } : r.request && !checkBoundBody(r.request, body) ? { error: 'auth-required' } : { author: r.author };
    assert.deepEqual(got, c.expected, c.name);
  }
  const now = Date.parse(v.now);
  const service = new ServiceKeys(() => now);
  for (const c of v.steps) {
    if (c.record) {
      const { id, result } = service.receive(publishRequest(c.record, (k) => Object.values(ALL_DEFINITIONS).find((d) => kindOf(d) === k)));
      assert.deepEqual(publishResponse(id, result), c.expected, c.name);
      continue;
    }
    const r = checkToken(c.authorization, { url: v.url, now, request: { method: c.method, target: c.target }, keyRecords: service.keyRecords })!;
    assert.deepEqual(r.ok ? { author: r.author } : { error: r.code, ...(r.code === 'key-missing' ? { key: r.key } : {}) }, c.expected, c.name);
  }
});

test('push vectors: what may be registered, and pushes that open (14)', () => {
  const v = read('push.json');
  const bytes = (h: string) => Uint8Array.from(Buffer.from(h, 'hex'));
  for (const c of v.registrations) {
    if (c.expected.error) assert.throws(() => checkRegistration(c.registration), { code: c.expected.error }, c.name);
    else assert.equal(registrationId(checkRegistration(c.registration).target.url), c.expected.id, c.name);
  }
  const own = { secretKey: bytes(v.appKeyHex), auth: b64u.decode(v.target.auth) };
  for (const p of v.pushes) {
    const body = b64u.decode(p.body);
    assert.equal(body.length, v.bodyBytes, p.name);
    assert.deepEqual(decryptPush(own, body), p.message, p.name);
    assert.deepEqual(encryptPush(v.target, p.message, { secretKey: bytes(p.senderKeyHex), salt: bytes(p.saltHex) }), body, p.name);
  }
  assert.deepEqual(v.pushes.map((p: { message: object }) => Object.keys(p.message).at(-1)), ['record', 'id', 'queries']);
  const a = v.authorization;
  assert.equal(checkVapid(a.header, new URL(v.target.url).origin, Date.parse(a.now)), a.publicKey);
});

test('query vectors return the same records, in the same order', () => {
  const kv = read('keys.json');
  const store = newStore(() => Date.parse(read('queries.json').now));
  teachKinds(store);
  for (const e of kv.keyRecords) store.put(e);
  for (const c of read('records.json').cases) if (c.expected.valid) store.put(c.record);
  for (const q of read('queries.json').queries) assert.deepEqual(store.query(q.query, undefined, q.as).map((e) => e.id), q.expected, q.name);
  for (const q of read('queries.json').answers) assert.deepEqual(store.answer(q.query), q.expected, q.name);
  for (const q of read('queries.json').pages) {
    const page = store.page(q.query, { viewer: q.as });
    assert.deepEqual({ records: page.records.map((e) => e.id), included: page.included!.map((e) => e.id) }, q.expected, q.name);
  }
  for (const q of read('queries.json').refused) assert.throws(() => store.page(q.query), { code: q.error }, q.name);
  for (const c of read('queries.json').splits) assert.deepEqual(store.split(c.query, undefined, c.as), c.expected, c.name);
  for (const c of read('queries.json').counts) {
    assert.equal(store.count(c.query, undefined, c.as), c.expected, c.name);
    if (c.hll) {
      assert.equal(hllEncode(store.hll(c.query, undefined, c.as)), c.hll, c.name);
      assert.equal(hllEstimate(hllDecode(c.hll)), c.estimate, c.name);
    }
  }
});

test('signer vectors derive the same secrets and Nostr keys (13 §3.5, §6.3)', () => {
  const bytes = (h: string) => Uint8Array.from(Buffer.from(h, 'hex'));
  for (const i of read('signers.json').identities) {
    const dk = derivationKey(bytes(i.seedHex));
    assert.equal(hex(dk), i.derivationKeyHex, i.name);
    for (const d of i.derived) assert.equal(hex(deriveSecret(dk, d.namespace, d.info)), d.secretHex, `${i.name}: ${d.namespace} ${d.info}`);
    const { secretKey, publicKey } = nostrKeyPair(dk);
    assert.deepEqual({ secretKeyHex: hex(secretKey), publicKey }, i.nostr, i.name);
  }
});

import assert from 'node:assert/strict';
import type { Bits } from '../src/work.ts';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatAddress, formatLink, formatRecordUri, parseAddress, parseLink, parseRecordUri } from '../src/address.ts';
import { didMethod, isIdentity, isWellFormedIdentity, isWellFormedKey, keyTypeName, mlkem1024, MULTICODEC, kemKeyPair, parseKey, rootOf, signer, verify, type Context } from '../src/algs.ts';
import { b64u, canonical, cidOf, cidType, concat, H, hex, isCid, isTimestamp, isWellFormedCid, parseQueryJson, varint } from '../src/codec.ts';
import { errorResponse, parseQueryString, publishResponse, queryTarget } from '../src/http.ts';
import { authHeader, authToken, checkAuth, checkBoundBody, checkToken, operationKind, parseAuthToken, RELAY_OPERATIONS, ServiceKeys } from '../src/auth.ts';
import { resolveKey } from '../src/keys.ts';
import { compilePattern } from '../src/iregexp.ts';
import { derivationKey, deriveSecret, keySeeds, nostrKeyPair } from '../src/derive.ts';
import { inscribe } from '../src/picture/code.ts';
import { formatSecret, parseSecret } from '../src/seed.ts';
import { openAnkhKey, parseAnkhKey } from '../src/ankh-key.ts';
import { publishRequest } from '../src/publish.ts';
import { fingerprint } from '../src/sync.ts';
import { ALL_DEFINITIONS, checkDefinition, definitionBytes, kindOf, kinds, type Definition } from '../src/kinds.ts';
import { validateRecord } from '../src/validate.ts';
import { facetsOf, facetText, type Facet } from '../src/facets.ts';
import { readInfo } from '../src/info.ts';
import { ankhRelayOf, nostrRelayOf } from '../src/nostr-relays.ts';
import type { Store, StoreRule } from '../src/store.ts';
import { checkRegistration, checkVapid, decryptPush, encryptPush, registrationId } from '../src/push.ts';
import { channelOf, open, openHello, PAIR, pairKeys, readSealed, readSenderKey, senderKeyOf } from '../src/live/keys.ts';
import { buildVectors } from '../scripts/build-vectors.ts';
import { newStore } from './helpers.ts';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../vectors/${name}`, import.meta.url), 'utf8'));

// They're made with the store in memory, so another backend has nothing to add.
test('vectors reproduce byte for byte', { skip: !!process.env.ANKH_BACKEND }, () => {
  for (const [name, data] of Object.entries(buildVectors())) {
    assert.deepEqual(JSON.parse(JSON.stringify(data)), read(name), `${name} is stale: run npm run vectors`);
  }
});

test('ML-KEM-1024 is as FIPS 203 says (05 §4): NIST\'s first ACVP key pair, with SHA-256 of its keys, and what is encapsulated to it', () => {
  const [d, z] = ['7c8871d318c2c067887104c7e51c86d10f91ce1ebbfdc1c05584468e878d1114', 'ef0634e59c78932b723a17fd4053a08b61ceaa9abef3b2b16e0d4babee33a2a0'];
  const pair = kemKeyPair(Uint8Array.from(Buffer.from(d + z, 'hex')));
  const { publicKey } = parseKey(pair.key, 'encryption');
  assert.equal(hex(H(publicKey)), '0dd1df69dfe2385da4c63d10126fac981f52e36658bdc95e1c718c6a34294fc7');
  assert.equal(hex(H(pair.secretKey)), 'f0b9dd13cd09c85eccf703eb9df8f5e9576d21a8c6e30225e18c0021384d043f');
  const { cipherText, sharedSecret } = mlkem1024.encapsulate(publicKey);
  assert.equal(cipherText.length, 1568);
  assert.deepEqual(mlkem1024.decapsulate(cipherText, pair.secretKey), sharedSecret);
});

test('encoding vectors verify', () => {
  const v = read('encoding.json');
  for (const c of v.canonical) {
    assert.equal(canonical(c.input), c.canonical);
    assert.equal(cidOf(c.input), c.cid);
  }
  for (const t of v.timestamps) assert.equal(isTimestamp(t.input), t.valid, t.input);
  for (const s of v.signatures) assert.ok(verify(s.key, s.deterministicSig, s.cid, s.context as Context), s.alg);
  const falcon = v.signatures.find((s: { alg: string }) => s.alg === 'falcon512');
  const kept = signer('falcon512', Uint8Array.from(Buffer.from(falcon.secretKeyHex, 'hex')));
  assert.equal(kept.key, falcon.key);
  assert.ok(verify(falcon.key, kept.sign(falcon.cid, falcon.context), falcon.cid, falcon.context));
  assert.equal(hex(parseKey(rootOf(v.identity.identity), 'root').publicKey), v.identity.publicKeyHex);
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
  for (const l of v.links) {
    const parsed = parseLink(l.link);
    if (!l.valid) {
      assert.equal(parsed, undefined, l.name);
      continue;
    }
    assert.deepEqual(parsed, { uri: l.uri, relays: l.relays, parameters: l.parameters }, l.name);
    assert.deepEqual(parseLink(formatLink(l.uri, l.relays, l.parameters)), parsed, l.name);
  }
  for (const { name, relay, info, url } of v.nostrRelays.fromInfo) assert.equal(nostrRelayOf(relay, info) ?? null, url, name);
  for (const { name, url, nip11, relay } of v.nostrRelays.fromNip11) assert.equal(ankhRelayOf(url, nip11) ?? null, relay, name);
  for (const u of v.recordUris) {
    if (u.valid) {
      assert.equal(formatRecordUri(u.author, u.id), u.uri, u.name);
      assert.deepEqual(parseRecordUri(u.uri), { author: u.author, id: u.id }, u.name);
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
  for (const f of v.fingerprints) assert.equal(fingerprint(f.ids.map((id: string) => ({ id, updated: '' }))), f.fingerprint, f.name);
  for (const u of v.queryUrls) {
    if (u.valid) {
      assert.equal(queryTarget('/query', u.query, u.after), u.target, u.name);
      const parsed = parseQueryString(u.target.slice('/query?'.length));
      assert.deepEqual(parsed, u.after ? { query: u.query, after: u.after } : { query: u.query }, u.name);
    } else {
      assert.throws(() => parseQueryString(u.search), /^AnkhError: invalid: |invalid: /, u.name);
    }
  }
  for (const u of v.queryBodies) {
    if (u.valid) assert.equal(queryTarget('/query', parseQueryJson(u.body)), u.target, u.name);
    else assert.throws(() => parseQueryJson(u.body), { code: 'invalid', message: `invalid: ${u.reason}` }, u.name);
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
  for (const k of kv.ankhKeys) {
    if (!k.valid) {
      assert.throws(() => openAnkhKey(parseAnkhKey(k.text), kv.keyRecords), /^Error: invalid: /, k.name);
      continue;
    }
    const { name, relays, ...secrets } = parseAnkhKey(k.text);
    const { identity, keyRecord, encryption } = openAnkhKey({ name, relays, ...secrets }, kv.keyRecords);
    assert.deepEqual({ key: name, identity, keyRecord: keyRecord.id, signing: signer('falcon512', secrets.signing).key, encryption: encryption.map(({ name, publicKey }) => ({ name, publicKey })), relays }, { key: k.key, identity: k.identity, keyRecord: k.keyRecord, signing: k.signing, encryption: k.encryption, relays: k.relays }, k.name);
  }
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

test('rollback vectors answer the same, and leave the same, step by step (01 §8.1)', () => {
  const qv = read('queries.json');
  let now = 0;
  const store = newStore(() => now);
  store.put(qv.judyKey);
  assert.ok(qv.rollback.length > 10);
  for (const step of qv.rollback) {
    now = Date.parse(step.received);
    assert.deepEqual(publishResponse(step.record.id, store.receive(publishRequest(step.record, (k) => byId.get(k)))), step.expected, step.name);
    assert.deepEqual(store.query({ where: { author: qv.judyKey.author, kind: { $ne: qv.judyKey.kind } } }).map((e) => e.id).sort(), step.current, step.name);
  }
});

test('challenge vectors answer the same, step by step (10 §2)', () => {
  const kv = read('keys.json');
  const qv = read('queries.json');
  const store = newStore(() => Date.parse(qv.now), { auth: readInfo(qv.relayInfo).auth as { work: Bits }, rules: readInfo(qv.relayInfo).publish as StoreRule[] });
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

test('push vectors: what may be registered, and pushes that open (13)', () => {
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
  for (const c of read('queries.json').countsBy) assert.deepEqual(store.countBy(c.query), c.expected, c.name);
  for (const c of read('queries.json').splits) assert.deepEqual(store.split(c.query, undefined, c.as), c.expected, c.name);
  for (const c of read('queries.json').counts) assert.equal(store.count(c.query, undefined, c.as), c.expected, c.name);
});

test('signer vectors have the text and the signs of a seed (01 §10.1), make the same keys from it (01 §10), and derive the same secrets and Nostr keys (12 §3.5, §6.3)', () => {
  const bytes = (h: string) => Uint8Array.from(Buffer.from(h, 'hex'));
  for (const i of read('signers.json').identities) {
    const s = bytes(i.seedHex);
    assert.equal(formatSecret(s), i.secret, i.name);
    assert.deepEqual(parseSecret(i.secret), s, i.name);
    assert.deepEqual(inscribe(s), i.signs, i.name);
    assert.equal(signer('slh128s', keySeeds.root(s)).identity, i.keys.identity, i.name);
    i.keys.encryption.forEach((k: string, n: number) => assert.equal(kemKeyPair(keySeeds.encryption(s, n)).key, k, `${i.name}: encryption ${n}`));
    const dk = derivationKey(s);
    assert.equal(hex(dk), i.derivationKeyHex, i.name);
    for (const d of i.derived) assert.equal(hex(deriveSecret(dk, d.namespace, d.info)), d.secretHex, `${i.name}: ${d.namespace} ${d.info}`);
    const { secretKey, publicKey } = nostrKeyPair(dk);
    assert.deepEqual({ secretKeyHex: hex(secretKey), publicKey }, i.nostr, i.name);
  }
});

test('live vectors: each side opens what the other sent, and nothing that was changed (15)', () => {
  const v = read('live.json');
  const bytes = (h: string) => Uint8Array.from(Buffer.from(h, 'hex'));
  const { locator, key } = channelOf(v.channel.secret);
  assert.deepEqual({ locator, keyHex: hex(key) }, { locator: v.channel.locator, keyHex: v.channel.keyHex });
  const { keyRecords } = read('keys.json');
  for (const p of v.participants) {
    assert.equal(new TextDecoder().decode(openHello(key, bytes(p.sealedHex))), canonical(p.hello), p.name);
    assert.equal(validateRecord(p.hello, keyRecords.filter((e: { author: string; slot: string }) => e.author === p.hello.author && e.slot === p.hello.key), kinds()).valid, true, p.name);
    assert.equal(kemKeyPair(bytes(p.encryptionSeedHex)).key, p.hello.body.publicKey, p.name);
  }
  // As Ivy, who made b's half, and opens a's.
  const [heidi, ivy] = v.participants;
  const ss = mlkem1024.decapsulate(bytes(v.pair.a.ciphertextHex), kemKeyPair(bytes(ivy.encryptionSeedHex)).secretKey);
  assert.equal(hex(ss), v.pair.a.secretHex);
  const keys = pairKeys({ hello: ivy.hello.id, secret: bytes(v.pair.b.secretHex), ciphertext: bytes(v.pair.b.ciphertextHex) }, { hello: heidi.hello.id, secret: ss, ciphertext: bytes(v.pair.a.ciphertextHex) });
  assert.deepEqual([hex(keys.receive), hex(keys.send)], [v.pair.aToBHex, v.pair.bToAHex]);
  let sender: Uint8Array | undefined;
  const opened = (m: { sealedHex: string; lane?: number }) => {
    const { number, sequence, body } = readSealed(bytes(m.sealedHex))!;
    const key = number === PAIR ? keys.receive : number === v.senderKey.number ? sender : undefined;
    return key && open(key, { lane: m.lane, sequence }, body);
  };
  const given = readSenderKey(opened({ lane: 0, sealedHex: v.senderKey.sealedHex })!)!;
  assert.deepEqual([given.number, hex(given.secret)], [v.senderKey.number, v.senderKey.secretHex]);
  sender = senderKeyOf(given.secret, heidi.hello.id);
  assert.equal(hex(sender), v.senderKey.keyHex);
  for (const m of v.messages) {
    const { number, sequence } = readSealed(bytes(m.sealedHex))!;
    assert.deepEqual([number, sequence], [m.key, m.sequence], m.name);
    assert.equal(hex(opened(m)!), m.dataHex, m.name);
  }
  for (const m of v.refused) assert.equal(opened(m), undefined, m.name);
});

import assert from 'node:assert/strict';
import type { Bits } from '../src/work.ts';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatAddress, formatLink, formatRecordUri, parseAddress, parseLink, parseRecordUri } from '../src/address.ts';
import { didMethod, isIdentity, isWellFormedIdentity, isWellFormedKey, keyTypeName, mlkem768, MULTICODEC, kemKeyPair, parseKey, rootOf, signer, verify, type Context } from '../src/algs.ts';
import { b64u, canonical, cidOf, cidType, concat, H, hex, isCid, isTimestamp, isWellFormedCid, parseQueryJson, varint } from '../src/codec.ts';
import { errorResponse, parseQueryString, publishResponse, queryTarget } from '../src/http.ts';
import { authHeader, authToken, checkAuth, checkBoundBody, checkToken, operationKind, parseAuthToken, RELAY_OPERATIONS, ServiceKeys } from '../src/auth.ts';
import { resolveKey } from '../src/keys.ts';
import { compilePattern } from '../src/iregexp.ts';
import { derivationKey, deriveSecret, keySeeds, nostrKeyPair } from '../src/derive.ts';
import { inscribe } from '../src/picture/code.ts';
import { formatSecret, parseSecret } from '../src/seed.ts';
import { publishRequest } from '../src/publish.ts';
import { fingerprint } from '../src/sync.ts';
import { ALL_DEFINITIONS, checkDefinition, definitionBytes, kindOf, kinds, type Definition } from '../src/kinds.ts';
import { validateRecord } from '../src/validate.ts';
import { facetsOf, facetText, type Facet } from '../src/facets.ts';
import { readInfo } from '../src/info.ts';
import { ankhRelayOf, nostrRelayOf } from '../src/nostr-relays.ts';
import type { Store, StoreRule } from '../src/store.ts';
import { checkRegistration, checkVapid, decryptPush, encryptPush, registrationId } from '../src/push.ts';
import { channelOf, NO_TAG, openHello, openKey, openPacket, pairKeys, trackKey } from '../src/live/keys.ts';
import { readHeader } from '../src/live/packet.ts';
import { buildVectors } from '../scripts/build-vectors.ts';
import { newStore } from './helpers.ts';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../vectors/${name}`, import.meta.url), 'utf8'));

// They're made with the store in memory, so another backend has nothing to add.
test('vectors reproduce byte for byte', { skip: !!process.env.ANKH_BACKEND }, () => {
  for (const [name, data] of Object.entries(buildVectors())) {
    assert.deepEqual(JSON.parse(JSON.stringify(data)), read(name), `${name} is stale: run npm run vectors`);
  }
});

test('ML-KEM-768 is as FIPS 203 says (05 §4): NIST\'s first ACVP key pair, with SHA-256 of its keys, and what is encapsulated to it', () => {
  const [d, z] = ['662f991d44c84d2580dd89393968ec2ddd33b905195c3596ec5293cd714f78cb', 'c843f5583d31b7593c28859da3a127764d124352b6a7cc5b87d74ffc22894e05'];
  const pair = kemKeyPair(Uint8Array.from(Buffer.from(d + z, 'hex')));
  const { publicKey } = parseKey(pair.key, 'encryption');
  assert.equal(hex(H(publicKey)), '1d36fae0368a910719b0a7f18524d0c4d4bad9f531a6b83d1b61ad2c37e1b165');
  assert.equal(hex(H(pair.secretKey)), 'c9080ab64d442e821563837d4212f611ee0f7cdeca271e7f9623a4c7dd2c5a6a');
  const { cipherText, sharedSecret } = mlkem768.encapsulate(publicKey);
  assert.equal(cipherText.length, 1088);
  assert.deepEqual(mlkem768.decapsulate(cipherText, pair.secretKey), sharedSecret);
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
  for (const { name, base, info, url } of v.nostrRelays.fromInfo) assert.equal(nostrRelayOf(base, info) ?? null, url, name);
  for (const { name, url, nip11, base } of v.nostrRelays.fromNip11) assert.equal(ankhRelayOf(url, nip11) ?? null, base, name);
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
    assert.equal(kemKeyPair(bytes(p.encryptionSeedHex)).key, p.hello.body.encryptionKey, p.name);
  }
  // As Ivy, who made b's half, and opens a's.
  const [heidi, ivy] = v.participants;
  const ss = mlkem768.decapsulate(bytes(v.pair.a.ciphertextHex), kemKeyPair(bytes(ivy.encryptionSeedHex)).secretKey);
  assert.equal(hex(ss), v.pair.a.secretHex);
  const keys = pairKeys({ hello: ivy.hello.id, secret: bytes(v.pair.b.secretHex), ciphertext: bytes(v.pair.b.ciphertextHex) }, { hello: heidi.hello.id, secret: ss, ciphertext: bytes(v.pair.a.ciphertextHex) });
  assert.deepEqual([hex(keys.receive.box), hex(keys.receive.tag), hex(keys.send.box), hex(keys.send.tag)], [v.pair.aToB.boxHex, v.pair.aToB.tagHex, v.pair.bToA.boxHex, v.pair.bToA.tagHex]);
  const sender = openKey(keys, bytes(v.senderKey.sealedHex))!;
  assert.deepEqual({ number: sender.number, position: sender.position, keyHex: hex(sender.key) }, { number: v.senderKey.number, position: v.senderKey.position, keyHex: v.senderKey.keyHex });
  const open = (p: { track: number; position: number; packetHex: string }) => openPacket(trackKey(sender.key, heidi.hello.id, p.track), bytes(p.packetHex), p.position === NO_TAG ? undefined : { key: keys.receive.tag, position: p.position });
  for (const p of v.packets) {
    assert.equal(hex(trackKey(sender.key, heidi.hello.id, p.track)), p.trackKeyHex, p.name);
    const { delivery, track, group, sequence } = readHeader(bytes(p.packetHex))!.header;
    assert.deepEqual({ delivery, track, group, sequence }, { delivery: p.delivery, track: p.track, group: p.group, sequence: p.sequence }, p.name);
    assert.equal(new TextDecoder().decode(open(p)), p.payload, p.name);
  }
  for (const p of v.refused) assert.equal(open(p), undefined, p.name);
});

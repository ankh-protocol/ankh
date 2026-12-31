import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authenticateHeader, authHeader, authToken, bindRequest, checkAuth, checkBoundBody, checkToken, createAuth, isOf, operationKind, parseAuthToken, RELAY_OPERATIONS, ServiceKeys } from '../src/auth.ts';
import { cidOf } from '../src/codec.ts';
import { ALL_DEFINITIONS, kindOf, PROFILE_KIND } from '../src/kinds.ts';
import { publishRequest } from '../src/publish.ts';
import { createRecord, type AnkhRecord } from '../src/record.ts';
import { FILE_OPERATIONS } from '../src/uploads.ts';
import { makeIdentity, storeWith, T0 } from './helpers.ts';

const gus = makeIdentity('auth/gus');
const hal = makeIdentity('auth/hal');
const LINE = { method: 'GET', target: '/query' };
const { publish: PUBLISH, query: QUERY } = RELAY_OPERATIONS;
const RELAY = 'https://relay.example.com/';

test('an auth record authenticates a request to the relay it names, for its lifetime', () => {
  let now = T0 + 1_000_000;
  const s = storeWith(() => now, [gus]);
  const auth = createAuth({ author: gus.identity, signer: gus.signing(0), url: RELAY, now });
  const header = authHeader(auth);
  assert.equal(checkAuth(undefined, s, RELAY, LINE, QUERY), undefined, 'no header: anonymous');
  assert.deepEqual(checkAuth(header, s, RELAY, LINE, QUERY), { ok: true, author: gus.identity, record: auth });
  assert.ok(checkAuth(header, s, RELAY, { method: 'POST', target: '/records' }, PUBLISH)!.ok, 'any request');
  const other = checkAuth(header, s, 'https://other.example.com/', LINE, QUERY);
  assert.ok(!other!.ok && other!.code === 'auth-required' && /not https:\/\/other/.test(other!.message));
  now += 10 * 60 * 1000;
  const expired = checkAuth(header, s, RELAY, LINE, QUERY);
  assert.ok(!expired!.ok && /expired/.test(expired!.message));
});

test('an auth record is refused when it is malformed, dated in the future, or its key is unknown', () => {
  const now = T0 + 1_000_000;
  const s = storeWith(() => now, [gus]);
  const no = (h: string) => {
    const r = checkAuth(h, s, RELAY, LINE, QUERY);
    assert.ok(r && !r.ok, h);
    return r;
  };
  assert.equal(no('Bearer abc').code, 'auth-required');
  assert.equal(no('Ankh !!!').code, 'auth-required');
  assert.equal(no(`Ankh ${Buffer.from('{"kind":"x"}').toString('base64url')}`).code, 'auth-required');
  // Signed for a clock an hour ahead: dated in the future, as no record may be.
  const ahead = createAuth({ author: gus.identity, signer: gus.signing(0), url: RELAY, now: now + 3_600_000 });
  assert.match(no(authHeader(ahead)).message, /ten minutes/);
  // Hal's key record isn't held here.
  const r = no(authHeader(createAuth({ author: hal.identity, signer: hal.signing(0), url: RELAY, now })));
  assert.equal(r.code, 'key-missing');
  // A lifetime longer than the kind allows makes it invalid.
  const long = createAuth({ author: gus.identity, signer: gus.signing(0), url: RELAY, now, lifetime: 3_600_000 });
  assert.equal(no(authHeader(long)).code, 'auth-required');
});

test('an auth record is a bearer token, so a relay refuses it published, and serves it to no one (03 §3.9)', () => {
  const now = T0 + 1_000_000;
  const s = storeWith(() => now, [gus]);
  const auth = createAuth({ author: gus.identity, signer: gus.signing(0), url: RELAY, now });
  const r = s.publish(auth);
  assert.ok(!r.ok && r.code === 'invalid' && /never published/.test(r.message), JSON.stringify(r));
  assert.equal(s.query({ where: { kind: auth.kind } }).length, 0);
  assert.ok(checkAuth(authHeader(auth), s, RELAY, LINE, QUERY)!.ok, 'and it still authenticates');
});

test('a token is the whole record, and only of the kind auth (09 §2, §3)', () => {
  const now = T0 + 1_000_000;
  const o = { author: gus.identity, signer: gus.signing(0) };
  const auth = createAuth({ ...o, url: RELAY, now });
  assert.deepEqual(JSON.parse(Buffer.from(authToken(auth), 'base64url').toString()), auth);
  assert.deepEqual(parseAuthToken(authToken(auth)), auth);
  const refused = (e: AnkhRecord) => {
    const r = checkToken(authHeader(e), { url: RELAY, now, request: LINE, keyRecords: () => [gus.issue(0)] })!;
    assert.ok(!r.ok && r.code === 'auth-required');
    return r.message;
  };
  // Signed by the same key, with the same body, but not to sign in: of a kind known here, and of one that isn't.
  const { published, expires, body } = auth;
  for (const kind of [PROFILE_KIND, cidOf({ name: 'unknown' })]) assert.match(refused(createRecord({ ...o, kind, published, expires, body })), /of kind/);
  assert.match(refused({ ...auth, id: cidOf({}) }), /wrong id/);
  const { kind: _, ...unnamed } = auth;
  assert.match(refused(unnamed as AnkhRecord), /not an auth token/);
});

test('any service checks a token with the key records it finds, and one bound to a request for that alone (09 §3, §4)', () => {
  const now = T0 + 1_000_000;
  const url = 'https://api.example.com/';
  const body = new TextEncoder().encode('{"amount":5}');
  const auth = createAuth({ author: gus.identity, signer: gus.signing(0), url, now, request: bindRequest('POST', '/transfers', body) });
  const check = (method: string, target: string, keys: unknown[] = [gus.issue(0)]) => checkToken(authHeader(auth), { url, now, request: { method, target }, keyRecords: () => keys })!;
  const r = check('POST', '/transfers');
  assert.ok(r.ok && r.author === gus.identity && r.request);
  assert.ok(checkBoundBody(r.request, body));
  assert.ok(!checkBoundBody(r.request, body.slice(1)));
  assert.ok(!checkBoundBody(r.request, new Uint8Array()));
  assert.ok(!check('PUT', '/transfers').ok);
  assert.ok(!check('POST', '/transfers?').ok);
  const missing = check('POST', '/transfers', []);
  assert.ok(!missing.ok && missing.code === 'key-missing' && missing.key === auth.key);
});

test('a token that lists operations is for those alone, and for none a service doesn\'t name (09 §8)', () => {
  const now = T0 + 1_000_000;
  const url = 'https://files.example.com/';
  const upload = FILE_OPERATIONS.upload;
  const remove = FILE_OPERATIONS.delete;
  const check = (operation: string | undefined, kinds?: string[], at = now) => {
    const auth = createAuth({ author: gus.identity, signer: gus.signing(0), url, kinds, now });
    const r = checkToken(authHeader(auth), { url, now: at, request: { method: 'PUT', target: '/upload' }, operation, keyRecords: () => [gus.issue(0)] })!;
    return r.ok ? 'ok' : r.code;
  };
  assert.equal(check(upload, [upload]), 'ok');
  assert.equal(check(remove, [upload]), 'restricted');
  assert.equal(check(remove, [upload, remove]), 'ok');
  assert.equal(check(undefined, [upload]), 'restricted', 'the service names no operations');
  assert.equal(check(upload, [operationKind('unknown')]), 'restricted');
  assert.equal(check(remove), 'ok', 'without a list, all of them');
  assert.equal(check(undefined), 'ok');
  assert.equal(check(remove, [upload], now + 600_000), 'auth-required', 'expired first: signing in again is what helps');
});

test('a service takes key records itself, revocations among them, and goes by the current version (09 §3.1, §3.2)', () => {
  const now = T0 + 1_000_000;
  const url = 'https://api.example.com/';
  const keys = new ServiceKeys(() => now);
  const send = (e: AnkhRecord) => keys.receive(publishRequest(e, (k) => Object.values(ALL_DEFINITIONS).find((d) => kindOf(d) === k))).result;
  const signIn = (n: number) => {
    const r = checkToken(authHeader(createAuth({ author: gus.identity, signer: gus.signing(n), url, now })), { url, now, request: LINE, keyRecords: keys.keyRecords })!;
    return r.ok ? r.author : r.code;
  };
  const issued = gus.issue(0);
  assert.equal(signIn(0), 'key-missing');
  assert.deepEqual(send(issued), { ok: true });
  assert.deepEqual(send(issued), { ok: true, duplicate: true });
  assert.equal(signIn(0), gus.identity);

  const revoked = gus.issue(0, { at: 1_000, edits: issued, revoked: 'compromised' });
  assert.deepEqual(send(revoked), { ok: true });
  assert.equal(signIn(0), 'key-revoked');
  assert.deepEqual(send(issued), { ok: true, current: revoked.id }, 'an older version changes nothing');
  assert.equal(signIn(0), 'key-revoked');
  const renewed = gus.issue(0, { at: 2_000, edits: issued });
  assert.deepEqual(send(renewed), { ok: true, current: revoked.id }, 'nor does a later one that does not revoke');
  assert.equal(signIn(0), 'key-revoked');
  assert.equal(signIn(1), 'key-missing', 'other keys are apart');

  const future = send(gus.issue(1, { at: 1_000_000 + 600_001 }));
  assert.ok(!future.ok && future.code === 'future');
  const forged = send({ ...gus.issue(1), sig: issued.sig } as AnkhRecord);
  assert.ok(!forged.ok && forged.code === 'invalid');
  const auth = createAuth({ author: gus.identity, signer: gus.signing(0), url, now });
  const other = send(auth);
  assert.ok(!other.ok && other.code === 'refused');
});

test('what a refusal says, and which URLs a client may send a token to (09 §2, §5)', () => {
  assert.equal(authenticateHeader({ url: 'https://api.example.com/', keys: 'https://api.example.com/ankh', bind: 'request' }), 'Ankh url="https://api.example.com/", keys="https://api.example.com/ankh", bind="request"');
  const url = 'https://example.com/';
  for (const u of [url, `${url}/x`, `${url}?x`, `${url}:443/`]) assert.ok(isOf(u, url), u);
  for (const u of ['https://example.com.evil.example/x', 'https://example.com@evil.example', 'https://example.com:8443/', 'http://example.com/x', '/x']) assert.ok(!isOf(u, url), u);
});

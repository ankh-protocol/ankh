import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authHeader, checkAuth, createAuth } from '../src/auth.ts';
import { makeIdentity, storeWith, T0 } from './helpers.ts';

const gus = makeIdentity('auth/gus');
const hal = makeIdentity('auth/hal');
const RELAY = 'https://relay.example.com';

test('an auth record authenticates a request to the relay it names, for its lifetime', () => {
  let now = T0 + 1_000_000;
  const s = storeWith(() => now, [gus]);
  const auth = createAuth({ author: gus.identity, signer: gus.signing(0), relay: RELAY, now });
  const header = authHeader(auth);
  assert.equal(checkAuth(undefined, s, RELAY), undefined, 'no header: anonymous');
  assert.deepEqual(checkAuth(header, s, RELAY), { ok: true, author: gus.identity, record: auth });
  const other = checkAuth(header, s, 'https://other.example.com');
  assert.ok(!other!.ok && other!.code === 'auth-required' && /not https:\/\/other/.test(other!.message));
  now += 10 * 60 * 1000;
  const expired = checkAuth(header, s, RELAY);
  assert.ok(!expired!.ok && /expired/.test(expired!.message));
});

test('an auth record is refused when it is malformed, dated in the future, or its key is unknown', () => {
  const now = T0 + 1_000_000;
  const s = storeWith(() => now, [gus]);
  const no = (h: string) => {
    const r = checkAuth(h, s, RELAY);
    assert.ok(r && !r.ok, h);
    return r;
  };
  assert.equal(no('Bearer abc').code, 'auth-required');
  assert.equal(no('Ankh !!!').code, 'auth-required');
  assert.equal(no(`Ankh ${Buffer.from('{"kind":"x"}').toString('base64url')}`).code, 'auth-required');
  // Signed for a clock an hour ahead: dated in the future, as no record may be.
  const ahead = createAuth({ author: gus.identity, signer: gus.signing(0), relay: RELAY, now: now + 3_600_000 });
  assert.match(no(authHeader(ahead)).message, /ten minutes/);
  // Hal's key record isn't held here.
  const r = no(authHeader(createAuth({ author: hal.identity, signer: hal.signing(0), relay: RELAY, now })));
  assert.equal(r.code, 'key-missing');
  // A lifetime longer than the kind allows makes it invalid.
  const long = createAuth({ author: gus.identity, signer: gus.signing(0), relay: RELAY, now, lifetime: 3_600_000 });
  assert.equal(no(authHeader(long)).code, 'auth-required');
});

test('an auth record is a bearer token, so a relay refuses it published, and serves it to no one (04 §3.2)', () => {
  const now = T0 + 1_000_000;
  const s = storeWith(() => now, [gus]);
  const auth = createAuth({ author: gus.identity, signer: gus.signing(0), relay: RELAY, now });
  const r = s.publish(auth);
  assert.ok(!r.ok && r.code === 'invalid' && /never published/.test(r.message), JSON.stringify(r));
  assert.equal(s.query({ where: { kind: auth.kind } }).length, 0);
  assert.ok(checkAuth(authHeader(auth), s, RELAY)!.ok, 'and it still authenticates');
});

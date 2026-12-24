// 05 §4.1 and §4.2: challenges, and identities made for one relay.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authHeader, checkAuth, createAuth } from '../src/auth.ts';
import { Gatekeeper, type Challenge } from '../src/challenge.ts';
import { errorResponse, publishResponse, wantsStatus } from '../src/http.ts';
import { AUTH_KIND, DELETION_KIND, HOMES_KIND, KEY_KIND } from '../src/kinds.ts';
import { createKeyRecord, createRecord } from '../src/record.ts';
import { workOf } from '../src/work.ts';
import { at, K, makeIdentity, record, storeWith, T0, text } from './helpers.ts';

const ida = makeIdentity('challenge/ida');
const jon = makeIdentity('challenge/jon');
const LINE = { method: 'GET', target: '/info' };
const RELAY = 'https://relay.example.com';
const MINUTE = 60_000;

/** An auth record for `who` at `now` with less than `bits` of work. */
function cheapAuth(who: typeof ida, now: number, bits: number) {
  for (let lifetime = 600_000; ; lifetime -= 1_000) {
    const a = createAuth({ author: who.identity, signer: who.signing(0), url: RELAY, now, lifetime });
    if (workOf(a.id) < bits) return a;
  }
}

/** A record by `who` with less than `bits` of work. */
function cheap(who: typeof ida, bits: number, content = 'cheap') {
  for (let n = 0; ; n++) {
    const r = record(who, { at: 1, body: text(content), nonce: n });
    if (workOf(r.id) < bits) return r;
  }
}

test('the auth record\'s work is the request\'s: too little gets a work challenge naming it', () => {
  const now = T0 + 1_000_000;
  const s = storeWith(() => now, [ida], { auth: { work: 8 } });
  const lazy = cheapAuth(ida, now, 8);
  const r = checkAuth(authHeader(lazy), s, RELAY, LINE);
  assert.deepEqual(r, { ok: false, code: 'challenge-required', challenges: [{ type: 'work', id: lazy.id, bits: 8 }], message: 'this relay asks for 8 bits of work' });
  const done = createAuth({ author: ida.identity, signer: ida.signing(0), url: RELAY, now, work: 8 });
  assert.ok(workOf(done.id) >= 8);
  assert.deepEqual(checkAuth(authHeader(done), s, RELAY, LINE), { ok: true, author: ida.identity, record: done });
  // Records published ask only what their kind does: none here.
  assert.deepEqual(s.publish(cheap(ida, 1)), { ok: true });
});

test('a new identity\'s key record is asked more than one the store knows, and more again from a busy address', () => {
  const now = T0 + 1_000_000;
  const made = new Map<string, number>();
  const gate = new Gatekeeper(() => now, { newIdentity: 6, extra: (a) => (a.record.kind === KEY_KIND && !a.known ? (made.get(a.address ?? '') ?? 0) : 0) });
  const s = storeWith(() => now, [], { gate });
  const plain = jon.issue(0);
  const refused = s.publish(plain, undefined, { address: '192.0.2.1' });
  if (workOf(plain.id) < 6) assert.deepEqual(refused, { ok: false, code: 'challenge-required', challenges: [{ type: 'work', id: plain.id, bits: 6 }], message: 'this relay asks for 6 bits of work' });
  made.set('192.0.2.1', 2);
  const kit = makeIdentity('challenge/kit');
  const kitKey = createKeyRecord({ root: kit.root, key: kit.signing(0).key, updated: at(1), work: 6 });
  const r = s.publish(kitKey, undefined, { address: '192.0.2.1' });
  if (workOf(kitKey.id) < 8) assert.ok(!r.ok && r.code === 'challenge-required' && (r.challenges[0] as { bits?: number }).bits === 8, 'two identities made there already: 2 bits more');
  // Jon's key record with the 6 asked of it is taken, though 8 are asked from there now (05 §4.3).
  assert.deepEqual(s.publish(createKeyRecord({ root: jon.root, key: jon.signing(0).key, updated: at(2), work: 6 }), undefined, { address: '192.0.2.1' }), { ok: true });
  // Known now: its next key asks nothing more.
  assert.ok(s.knows(jon.identity));
  assert.deepEqual(s.publish(jon.issue(1), undefined, { address: '192.0.2.1' }), { ok: true });
});

test('a url challenge is offered beside work; once its page is done, the identity gets through without work until the grant ends', () => {
  let now = T0 + 1_000_000;
  const gate = new Gatekeeper(() => now, { url: { base: `${RELAY}/challenges`, lifetime: 10 * MINUTE, grant: 60 * MINUTE } });
  const s = storeWith(() => now, [], { gate, rules: [{ where: {}, work: 12 }] });
  // Ida's key record is asked for work too.
  const key = createKeyRecord({ root: ida.root, key: ida.signing(0).key, updated: at(1), work: 12 });
  assert.deepEqual(s.publish(key), { ok: true });
  const lazy = cheap(ida, 12);
  const refused = s.publish(lazy);
  assert.ok(!refused.ok && refused.code === 'challenge-required');
  const [work, url] = refused.challenges as [Challenge & { type: 'work' }, Challenge & { type: 'url' }];
  assert.deepEqual(work, { type: 'work', id: lazy.id, bits: 12 });
  assert.equal(url.type, 'url');
  assert.match(url.url, /^https:\/\/relay\.example\.com\/challenges\/[a-z2-7]{26}$/);
  assert.equal(url.expires, new Date(now + 10 * MINUTE).toISOString());
  const token = url.url.split('/').at(-1)!;
  // Asked again, it offers the same page.
  const again = s.publish(cheap(ida, 12, 'cheap again'));
  assert.ok(!again.ok && again.code === 'challenge-required' && again.challenges[1]!.type === 'url' && again.challenges[1]!.url === url.url);
  assert.equal(gate.status(token), 'pending');
  assert.equal(gate.status('aaaaaaaaaaaaaaaaaaaaaaaaaa'), 'expired', 'one never made has expired');
  now += MINUTE;
  assert.ok(gate.complete(token));
  assert.equal(gate.status(token), 'done');
  assert.deepEqual(s.publish(lazy), { ok: true });
  assert.deepEqual(publishResponse(lazy.id, refused).body, { error: 'challenge-required', message: 'this relay asks for 12 bits of work', challenges: [work, url] });
  // An hour later the grant has ended, and the challenge with it.
  now += 60 * MINUTE;
  assert.equal(gate.status(token), 'expired');
  assert.ok(!gate.complete(token));
  const late = s.publish(cheap(ida, 12, 'late'));
  assert.ok(!late.ok && late.code === 'challenge-required');
});

test('a url challenge may take payments: the same one until it is met, pending once one is seen, and done though it is late (05 §4.1)', () => {
  let now = T0 + 1_000_000;
  const uris = (token: string) => [`monero:8Bxyz?tx_amount=0.002&tx_description=${token}`, `lightning:lnbc5u1p${token}`];
  const gate = new Gatekeeper(() => now, { url: { base: `${RELAY}/challenges`, lifetime: 10 * MINUTE, grant: 60 * MINUTE, description: 'An hour', payment: uris } });
  const s = storeWith(() => now, [ida], { gate, rules: [{ where: { kind: K.statement }, work: 12 }, { where: {} }] });
  const asked = () => {
    const r = s.publish(cheap(ida, 12));
    assert.ok(!r.ok && r.code === 'challenge-required');
    return r.challenges[1] as Challenge & { type: 'url' };
  };
  const first = asked();
  const token = first.url.split('/').at(-1)!;
  assert.deepEqual(first, { type: 'url', url: `${RELAY}/challenges/${token}`, expires: new Date(now + 10 * MINUTE).toISOString(), description: 'An hour', payment: uris(token) });
  now += 9 * MINUTE;
  assert.deepEqual(asked(), first, 'the same until it expires, so nobody pays twice');
  // A payment the relay takes long to accept keeps it open.
  gate.paid(token);
  now += 60 * MINUTE;
  assert.equal(gate.status(token), 'pending');
  assert.deepEqual(asked(), first);
  assert.ok(gate.complete(token));
  assert.equal(gate.status(token), 'done');
  assert.ok(s.publish(cheap(ida, 12)).ok);
  // What it gave ends, and doing it again gives nothing more.
  now += 30 * MINUTE;
  assert.ok(gate.complete(token));
  now += 30 * MINUTE;
  assert.equal(gate.status(token), 'expired');
  assert.ok(!gate.complete(token));
  const refused = s.publish(cheap(ida, 12, 'later'));
  assert.ok(!refused.ok && refused.code === 'challenge-required');
  // One paid after it expired, unseen until then, counts too.
  const late = (refused.challenges[1] as Challenge & { type: 'url' }).url.split('/').at(-1)!;
  assert.notEqual(late, token);
  now += 30 * MINUTE;
  assert.equal(gate.status(late), 'expired');
  assert.ok(gate.complete(late));
  assert.equal(gate.status(late), 'done');
  assert.ok(s.publish(cheap(ida, 12, 'later')).ok);
});

test('revocations by identities the store knows, and deletions, are never challenged', () => {
  const now = T0 + 1_000_000;
  const s = storeWith(() => now, [ida]);
  const rule = { where: {}, work: 0 };
  const strict = storeWith(() => now, [ida], { rules: [rule] });
  rule.work = 30;
  for (const store of [s, strict]) {
    const deletion = createRecord({ author: ida.identity, signer: ida.signing(0), kind: DELETION_KIND, published: at(2), body: { ids: [cheap(ida, 30).id] } });
    assert.deepEqual(store.publish(deletion), { ok: true });
  }
  const revoke = ida.issue(0, { at: 3, prev: ida.issue(0), revoked: 'compromised' });
  assert.deepEqual(strict.publish(revoke), { ok: true });
  // A key retired isn't, and nor is a new one: they are asked like any record.
  const retire = strict.publish(jon.issue(0, { at: 3, prev: jon.issue(0), until: 3 }));
  assert.ok(!retire.ok && retire.code === 'challenge-required');
  const next = strict.publish(ida.issue(1));
  assert.ok(!next.ok && next.code === 'challenge-required');
});

test('identities with nothing but key records, unused, are dropped, unless a key is revoked; then they publish their key record again', () => {
  let now = T0 + 1_000_000;
  const kim = makeIdentity('challenge/kim');
  const s = storeWith(() => now, [ida, jon, kim]);
  assert.deepEqual(s.publish(record(jon, { at: 1, body: text('mine') })), { ok: true });
  assert.deepEqual(s.publish(kim.issue(0, { at: 2, prev: kim.issue(0), revoked: 'compromised' })), { ok: true });
  // Homes are kept with the key records, and don't keep them.
  const homes = record(ida, { kind: HOMES_KIND, slot: '', at: 3, body: { relays: [RELAY] } });
  assert.deepEqual(s.publish(homes), { ok: true });
  now += 60 * MINUTE;
  // Ida authenticated a minute ago: not idle.
  assert.deepEqual(s.dropIdle(now - 30 * MINUTE, (a) => (a === ida.identity ? now - MINUTE : undefined)), []);
  assert.deepEqual(s.dropIdle(now - 30 * MINUTE), [ida.identity]);
  assert.ok(!s.knows(ida.identity));
  assert.equal(s.get(homes.id), undefined, 'her homes went with them');
  assert.ok(s.knows(jon.identity), 'jon has a record here');
  assert.ok(s.knows(kim.identity), 'kim\'s revocation stays');
  const r = checkAuth(authHeader(createAuth({ author: ida.identity, signer: ida.signing(0), url: RELAY, now })), s, RELAY, LINE);
  assert.equal(r && !r.ok && r.code, 'key-missing');
  assert.deepEqual(s.publish(ida.issue(0)), { ok: true });
  assert.ok(checkAuth(authHeader(createAuth({ author: ida.identity, signer: ida.signing(0), url: RELAY, now })), s, RELAY, LINE)?.ok);
});

test('under load what is asked rises a bit a minute at most, and work meeting what was asked of the identity for the kind in the last 10 minutes is taken (05 §4.3)', () => {
  let now = T0 + 1_000_000;
  const gate = new Gatekeeper(() => now, { maxSurcharge: 3 });
  const s = storeWith(() => now, [ida], { gate, auth: { work: 4 }, rules: [{ where: { kind: K.statement }, work: 4 }, { where: {} }] });
  /** A record by ida with exactly `bits` of work. */
  const exactly = (bits: number, content: string) => {
    for (let n = 0; ; n++) {
      const r = record(ida, { at: 1, body: text(content), nonce: n });
      if (workOf(r.id) === bits) return r;
    }
  };
  assert.equal(gate.adjust(true), 1);
  assert.equal(gate.adjust(true), 1, 'not again within the minute');
  now += MINUTE;
  assert.equal(gate.adjust(true), 2);
  // Asked 6 of statements, ida does the work while it rises to 7.
  const first = s.publish(exactly(0, 'asked'));
  assert.ok(!first.ok && first.code === 'challenge-required' && (first.challenges[0] as { bits?: number }).bits === 6);
  now += MINUTE;
  assert.equal(gate.adjust(true), 3);
  assert.deepEqual(s.publish(exactly(6, 'done at 6')), { ok: true }, 'taken, though 7 is asked now');
  // Not for another kind, which wasn't asked of 6.
  const auth = (() => {
    for (let lifetime = 600_000; ; lifetime -= 1_000) {
      const a = createAuth({ author: ida.identity, signer: ida.signing(0), url: RELAY, now, lifetime });
      if (workOf(a.id) === 6) return a;
    }
  })();
  const r = checkAuth(authHeader(auth), s, RELAY, LINE);
  assert.ok(r && !r.ok && r.code === 'challenge-required' && (r.challenges[0] as { bits?: number }).bits === 7);
  // Nor once 10 minutes have passed.
  now += 10 * MINUTE;
  const late = s.publish(exactly(6, 'done at 6, late'));
  assert.ok(!late.ok && late.code === 'challenge-required');
  assert.equal(gate.adjust(true), 3, 'at most maxSurcharge');
  now += MINUTE;
  assert.equal(gate.adjust(false), 2);
  assert.equal(gate.surcharge, 2);
});

test('a url challenge answers JSON for application/json, and its page for a browser', () => {
  assert.ok(wantsStatus('application/json'));
  assert.ok(wantsStatus('application/json, text/plain;q=0.5'));
  assert.ok(!wantsStatus('text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'));
  assert.ok(!wantsStatus('*/*'));
  assert.ok(!wantsStatus(undefined));
  assert.ok(!wantsStatus('application/json;q=0'));
  assert.ok(!wantsStatus('text/html, application/json;q=0.5'));
  assert.equal(errorResponse('challenge-required').status, 403);
});

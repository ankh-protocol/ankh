// 08 §2 and §3: challenges, and identities made for one relay.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authHeader, checkAuth, createAuth, RELAY_OPERATIONS } from '../src/auth.ts';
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
  const r = checkAuth(authHeader(lazy), s, RELAY, LINE, RELAY_OPERATIONS.query);
  assert.deepEqual(r, { ok: false, code: 'challenge-required', challenges: [{ type: 'work', id: lazy.id, bits: 8 }], message: 'this relay asks for 8 bits of work' });
  const done = createAuth({ author: ida.identity, signer: ida.signing(0), url: RELAY, now, work: 8 });
  assert.ok(workOf(done.id) >= 8);
  assert.deepEqual(checkAuth(authHeader(done), s, RELAY, LINE, RELAY_OPERATIONS.query), { ok: true, author: ida.identity, record: done });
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
  // Jon's key record with the 6 asked of it is taken, though 8 are asked from there now (08 §4).
  assert.deepEqual(s.publish(createKeyRecord({ root: jon.root, key: jon.signing(0).key, updated: at(2), work: 6 }), undefined, { address: '192.0.2.1' }), { ok: true });
  // Known now: its next key asks nothing more.
  assert.ok(s.knows(jon.identity));
  assert.deepEqual(s.publish(jon.issue(1), undefined, { address: '192.0.2.1' }), { ok: true });
});

test('a url challenge is offered beside work; once its page is done, the identity gets through without work until the grant ends', () => {
  let now = T0 + 1_000_000;
  const gate = new Gatekeeper(() => now, { url: { base: `${RELAY}/challenges`, lifetime: 10 * MINUTE, grant: 60 * MINUTE, description: 'An hour' } });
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
  assert.equal(url.description, 'An hour');
  assert.equal(url.expires, new Date(now + 10 * MINUTE).toISOString());
  const token = url.url.split('/').at(-1)!;
  // Asked again, it offers the same page.
  const again = s.publish(cheap(ida, 12, 'cheap again'));
  assert.ok(!again.ok && again.code === 'challenge-required' && again.challenges[1]!.type === 'url' && again.challenges[1]!.url === url.url);
  assert.deepEqual(gate.status(token), { status: 'pending', expires: url.expires, description: 'An hour' });
  assert.deepEqual(gate.status('aaaaaaaaaaaaaaaaaaaaaaaaaa'), { status: 'expired' }, 'one never made has expired');
  now += MINUTE;
  assert.ok(gate.complete(token));
  assert.deepEqual(gate.status(token), { status: 'done' });
  assert.deepEqual(s.publish(lazy), { ok: true });
  assert.deepEqual(publishResponse(lazy.id, refused).body, { error: 'challenge-required', message: 'this relay asks for 12 bits of work', challenges: [work, url] });
  // Finishing it again gives nothing more.
  now += 30 * MINUTE;
  assert.ok(gate.complete(token));
  // An hour after it was finished the grant has ended, and the challenge with it.
  now += 30 * MINUTE;
  assert.deepEqual(gate.status(token), { status: 'expired' });
  assert.ok(!gate.complete(token));
  const late = s.publish(cheap(ida, 12, 'late'));
  assert.ok(!late.ok && late.code === 'challenge-required');
});

test('an identity let through is offered another url challenge before that ends, and meeting it adds to what it has left (08 §2)', () => {
  let now = T0 + 1_000_000;
  const gate = new Gatekeeper(() => now, { url: { base: `${RELAY}/challenges`, lifetime: 10 * MINUTE, grant: 60 * MINUTE, early: 15 * MINUTE } });
  const tokenOf = (url: string) => url.split('/').at(-1)!;
  assert.equal(gate.offer(ida.identity), undefined, 'it was never asked for one');
  assert.ok(gate.complete(tokenOf(gate.issue(ida.identity).url)));
  now += 44 * MINUTE;
  assert.equal(gate.offer(ida.identity), undefined);
  now += 12 * MINUTE;
  const offered = gate.offer(ida.identity)!;
  assert.equal(gate.offer(ida.identity), offered);
  assert.equal(gate.offer(jon.identity), undefined);
  // What let it through ends first: a refusal lists the one offered.
  now += 4 * MINUTE;
  assert.equal(gate.offer(ida.identity), undefined);
  assert.equal(gate.issue(ida.identity).url, offered);
  assert.ok(gate.complete(tokenOf(offered)));
  // Met with 10 minutes left, it lasts 70.
  now += 50 * MINUTE;
  const next = gate.offer(ida.identity)!;
  assert.notEqual(next, offered);
  assert.ok(gate.complete(tokenOf(next)));
  assert.equal(gate.offer(ida.identity), undefined);
  now += 70 * MINUTE - 1;
  assert.ok(gate.granted(ida.identity));
  assert.deepEqual(gate.status(tokenOf(next)), { status: 'done' });
  now += 1;
  assert.ok(!gate.granted(ida.identity));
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
  const revoke = ida.issue(0, { at: 3, edits: ida.issue(0), revoked: 'compromised' });
  assert.deepEqual(strict.publish(revoke), { ok: true });
  // A key retired isn't, and nor is a new one: they are asked like any record.
  const retire = strict.publish(jon.issue(0, { at: 3, edits: jon.issue(0), until: 3 }));
  assert.ok(!retire.ok && retire.code === 'challenge-required');
  const next = strict.publish(ida.issue(1));
  assert.ok(!next.ok && next.code === 'challenge-required');
});

test('identities with nothing but key records, unused, are dropped, unless a key is revoked; then they publish their key record again', () => {
  let now = T0 + 1_000_000;
  const kim = makeIdentity('challenge/kim');
  const s = storeWith(() => now, [ida, jon, kim]);
  assert.deepEqual(s.publish(record(jon, { at: 1, body: text('mine') })), { ok: true });
  assert.deepEqual(s.publish(kim.issue(0, { at: 2, edits: kim.issue(0), revoked: 'compromised' })), { ok: true });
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
  const r = checkAuth(authHeader(createAuth({ author: ida.identity, signer: ida.signing(0), url: RELAY, now })), s, RELAY, LINE, RELAY_OPERATIONS.query);
  assert.equal(r && !r.ok && r.code, 'key-missing');
  assert.deepEqual(s.publish(ida.issue(0)), { ok: true });
  assert.ok(checkAuth(authHeader(createAuth({ author: ida.identity, signer: ida.signing(0), url: RELAY, now })), s, RELAY, LINE, RELAY_OPERATIONS.query)?.ok);
});

test('under load what is asked rises a bit a minute at most, and work meeting what was asked of the identity for the kind in the last 10 minutes is taken (08 §4)', () => {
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
  const r = checkAuth(authHeader(auth), s, RELAY, LINE, RELAY_OPERATIONS.query);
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

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { b64u, byteLength, rawCid, utf8 } from '../src/codec.ts';
import { LIMIT_FLOORS } from '../src/info.ts';
import { checkPushTarget, checkRegistration, checkVapid, createPushTarget, decryptPush, decryptWebPush, encryptPush, encryptWebPush, PUSH_BODY_BYTES, PUSH_MESSAGE_BYTES, pushMessage, registrationId, vapidHeader, vapidPublicKey } from '../src/push.ts';
import { K, makeIdentity, record, T0, text } from './helpers.ts';

const una = makeIdentity('push/una');
const URL_ = 'https://push.example.com/push/abc';
const RELAY = 'https://relay.example.com/';

test('encryption is RFC 8291\'s: its example, both ways', () => {
  const target = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
  const own = { secretKey: b64u.decode('q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94'), auth: b64u.decode(target.auth) };
  const message = 'When I grow up, I want to be a watermelon';
  const body = encryptWebPush(target, utf8(message), undefined, { secretKey: b64u.decode('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), salt: b64u.decode('DGv6ra1nlYgDCS1FRnbzlw') });
  assert.equal(b64u.encode(body), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  assert.equal(new TextDecoder().decode(decryptWebPush(own, body)), message);
});

test('every push is as long, with the record if it fits and its id if not (12 §3)', () => {
  const { target, own } = createPushTarget(URL_);
  const short = record(una, { kind: K.post, body: text('hi') });
  const long = record(una, { kind: K.post, body: text('x'.repeat(2_000)) });
  const messages = [pushMessage(RELAY, una.identity, ['mentions'], short), pushMessage(RELAY, una.identity, ['mentions'], long), pushMessage(RELAY, una.identity, ['a', 'b'])];
  assert.deepEqual(messages.map((m) => [m.record?.id, m.id]), [[short.id, undefined], [undefined, long.id], [undefined, undefined]]);
  for (const m of messages) {
    const body = encryptPush(target, m);
    assert.equal(body.length, PUSH_BODY_BYTES);
    assert.deepEqual(decryptPush(own, body), m);
    const bad = body.slice();
    bad[2_000]! ^= 1;
    assert.throws(() => decryptPush(own, bad), { code: 'invalid' });
  }
  // To the byte: the longest record that fits, and one longer.
  const spare = PUSH_MESSAGE_BYTES - byteLength(messages[0]);
  const at = (n: number) => pushMessage(RELAY, una.identity, ['mentions'], { ...short, body: text('hi' + 'x'.repeat(n)) } as typeof short);
  assert.ok(at(spare).record && encryptPush(target, at(spare)).length === PUSH_BODY_BYTES);
  assert.ok(at(spare + 1).id);
  assert.throws(() => decryptPush({ ...own, auth: new Uint8Array(16) }, encryptPush(target, messages[0]!)), { code: 'invalid' }, 'auth is needed to open it');
});

test('a push says who sends it, to one push service, for a day at most (12 §3.2)', () => {
  const { target } = createPushTarget(URL_);
  const origin = 'https://push.example.com';
  const header = vapidHeader(target, RELAY, T0);
  assert.equal(checkVapid(header, origin, T0), vapidPublicKey(target.vapid));
  assert.equal(checkVapid(header, 'https://other.example.com', T0), undefined);
  assert.equal(checkVapid(header, origin, T0 + 86_400_000), undefined, 'expired');
  assert.equal(checkVapid(vapidHeader(target, RELAY, T0, 86_401_000), origin, T0), undefined, 'too long');
  const other = createPushTarget(URL_).target;
  assert.equal(checkVapid(header.replace(/k=.*/, `k=${vapidPublicKey(other.vapid)}`), origin, T0), undefined, 'another key');
  for (const h of [undefined, 'vapid', 'Bearer x', 'vapid t=a.b.c, k=d']) assert.equal(checkVapid(h, origin, T0), undefined);
});

test('what may be registered (12 §1.1, §2)', () => {
  const { target } = createPushTarget(URL_);
  const good = { name: 'Una\'s phone', target, queries: { mentions: { where: { 'body.mentions': una.identity } } } };
  assert.equal(checkRegistration(good), good);
  assert.equal(registrationId(URL_), rawCid(utf8(URL_)));
  const refused = (change: Record<string, unknown>, code = 'invalid') => assert.throws(() => checkRegistration({ ...good, ...change }), { code }, JSON.stringify(change).slice(0, 80));
  for (const name of ['', 'x'.repeat(101), 5]) refused({ name });
  refused({ more: 1 });
  refused({ target: { ...target, more: 1 } });
  for (const url of ['http://push.example.com/x', 'https://a@push.example.com/x', `${URL_}#x`, `${URL_}/${'x'.repeat(2_048)}`, 'x']) refused({ target: { ...target, url } });
  assert.doesNotThrow(() => checkPushTarget({ ...target, url: 'http://127.0.0.1:1/x' }, { loopback: true }));
  refused({ target: { ...target, p256dh: b64u.encode(new Uint8Array(65).fill(4)) } });
  refused({ target: { ...target, auth: 'AAAA' } });
  refused({ target: { ...target, vapid: b64u.encode(new Uint8Array(32)) } });
  const q = { where: { kind: K.post } };
  refused({ queries: {} });
  refused({ queries: { 'a b': q } });
  for (const more of [{ limit: 5 }, { fields: { id: 1 } }, { sort: { published: 1 } }, { include: [] }, { versions: 'all' }]) refused({ queries: { a: { ...q, ...more } } });
  refused({ queries: { a: { where: { 'author.x': 1 } } } });
  refused({ queries: Object.fromEntries(Array.from({ length: LIMIT_FLOORS.maxPushQueries + 1 }, (_, i) => ['q' + i, q])) }, 'unsupported');
  refused({ queries: { a: { where: { slot: { $in: Array.from({ length: 900 }, (_, i) => String(i).padEnd(100, 'x')) } } } } }, 'too-large');
});

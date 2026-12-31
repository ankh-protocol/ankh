// Connections (kinds/connection-message.md): pairing, and what each side sends. And what
// an app that shows a pairing URI asks for (kinds/connection-request.md).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { Connection, CONNECTION_MESSAGE_MS, connectionRequestLocator, connectionKeys, createConnectionRequest, createConnectionIdentity, formatPairing, MAX_CONNECTION_MESSAGE_BYTES, openConnectionRequest, parsePairing, type ConnectionState, type Pairing } from '../src/connections.ts';
import { b64u, byteLength, canonical, utf8 } from '../src/codec.ts';
import { CONNECTION_MESSAGE_KIND, CONNECTION_REQUEST_KIND, STANDARD_DEFINITIONS } from '../src/kinds.ts';
import { MAX_RECORD_BYTES } from '../src/info.ts';
import { createRecord, type Body } from '../src/record.ts';
import { box, sealShared, unbox } from '../src/sealed.ts';
import { at, makeIdentity, seed, signingSecret, storeWith, T0 } from './helpers.ts';

const app = makeIdentity('nobody/ivy');
const secret = b64u.encode(seed('connections/secret', 32));
const make = (params: Record<string, unknown>) => createConnectionRequest({ id: '1', method: 'connect', params }, { author: app.identity, signer: app.signing(0), secret, published: at(1), expires: at(600_001) });

test('an app\'s request is found and opened by who has its pairing URI, and no one else (kinds/connection-request.md)', () => {
  const s = storeWith(T0 + 1_000, [app]);
  const e = make({ client: { name: 'Example' } });
  assert.deepEqual(s.publish(e), { ok: true });
  const where = { kind: CONNECTION_REQUEST_KIND, author: app.identity };
  assert.deepEqual(s.query({ where }), [], 'nothing tells others that it\'s there');
  const [found] = s.query({ where: { ...where, 'body.locator': connectionRequestLocator(secret) } });
  assert.deepEqual(openConnectionRequest(found!, app.identity, secret), { id: '1', method: 'connect', params: { client: { name: 'Example' } } });
  const key = hkdf(sha256, b64u.decode(secret), undefined, utf8('ankh/v1/connection/request/key'), 32);
  const locator = b64u.encode(hkdf(sha256, b64u.decode(secret), undefined, utf8('ankh/v1/connection/request/locator'), 32));
  assert.equal(connectionRequestLocator(secret), locator);
  assert.ok(unbox(key, utf8(canonical({ author: app.identity, locator })), b64u.decode(found!.body.ciphertext)));
  assert.throws(() => connectionRequestLocator('AAAA'), /32 bytes/);
});

test('a request of up to 32,768 bytes fits in a record every relay takes', () => {
  // Not all of them: an app asks for the kinds it uses, and all are over the limit.
  const definitions = ['profile', 'follow', 'post', 'comment', 'reaction', 'repost'].map((name) => STANDARD_DEFINITIONS[name]!);
  const size = byteLength({ id: '1', method: 'connect', params: { definitions } });
  const big = make({ definitions, note: 'x'.repeat(32_768 - size - ',"note":""'.length) });
  assert.ok(byteLength(big) <= MAX_RECORD_BYTES);
  assert.ok(byteLength(make({ definitions, note: 'x'.repeat(32_768 - size) })) > MAX_RECORD_BYTES);
});

test('connection message vectors open, in the order each side gets them, and others don\'t', () => {
  const { connectionMessages: v } = JSON.parse(readFileSync(new URL('../vectors/encryption.json', import.meta.url), 'utf8'));
  const secrets = { root: b64u.encode(seed('slh128s/unused', 48)), signing: b64u.encode(signingSecret('unused')), encryption: '' };
  const side = (role: 'client' | 'service', me: string, them: string, encryption: string) => {
    const state = { role, me: { ...secrets, encryption: b64u.encode(Buffer.from(encryption, 'hex')) } as ConnectionState['me'], relays: [], them };
    return new Connection(state, { ...connectionKeys(state.me), identity: me });
  };
  const client = side('client', v.client.identity, v.service.identity, v.client.encryptionSeedHex);
  const service = side('service', v.service.identity, v.client.identity, v.service.encryptionSeedHex);
  // Neither sends here, so each has from the vectors what it would have made its own first message with.
  client.state.sent = { ss: b64u.encode(Buffer.from(v.client.sharedSecretHex, 'hex')), expires: at(0) };
  service.state.sent = { ss: b64u.encode(Buffer.from(v.service.sharedSecretHex, 'hex')), expires: at(0) };
  for (const m of v.messages) assert.deepEqual((m.from === 'client' ? service : client).receive(m.record), [m.holds], m.name);
  for (const m of v.refused) assert.deepEqual(service.receive(m.record), [], m.name);
});

test('connection request vectors open, or don\'t, as they say', () => {
  const { connectionRequests } = JSON.parse(readFileSync(new URL('../vectors/encryption.json', import.meta.url), 'utf8'));
  assert.ok(connectionRequests.cases.length > 0);
  for (const c of connectionRequests.cases) {
    const open = () => openConnectionRequest(c.record, c.identity, c.secret);
    if (c.valid) assert.deepEqual(open(), c.holds, c.name);
    else assert.throws(open, /invalid:/, c.name);
  }
});

const [a, b] = [createConnectionIdentity(T0), createConnectionIdentity(T0)];

/** Two sides of a connection that know each other's identities and keys, as they do once paired. */
function pair() {
  const side = (role: 'client' | 'service', me: typeof a, other: typeof a): ConnectionState => ({ role, me, relays: ['https://relay.example.com/'], them: other.keyRecord.author, theirKey: other.encryptionKeyRecord.body.publicKey as string });
  return { client: new Connection(side('client', a, b), connectionKeys(a)), service: new Connection(side('service', b, a), connectionKeys(b)) };
}
const isSealed = (e: { body: Record<string, unknown> }) => 'key' in e.body;

test('each side seals its first message, and boxes the rest (kinds/connection-message.md#encryption)', () => {
  const { client, service } = pair();
  const one = service.send({ n: 1 }, T0);
  assert.ok(isSealed(one));
  assert.throws(() => service.send({ n: 2 }, T0 + 1), /hasn't answered/, 'nothing more until the other side answers');
  assert.deepEqual(client.receive(one), [{ n: 1 }]);
  assert.deepEqual(client.receive(one), [], 'the same again brings nothing');
  const two = client.send({ n: 2 }, T0 + 2);
  assert.ok(isSealed(two));
  assert.deepEqual(service.receive(two), [{ n: 2 }]);
  const [three, four] = [service.send({ n: 3 }, T0 + 3), client.send({ n: 4 }, T0 + 4)];
  assert.ok(!isSealed(three) && !isSealed(four));
  assert.deepEqual([client.receive(three), service.receive(four)], [[{ n: 3 }], [{ n: 4 }]]);
  assert.deepEqual(service.receive(three), [], 'not to this side');
  // Each side is as it was from what it kept, which is JSON.
  const again = new Connection(JSON.parse(JSON.stringify(client.state)));
  assert.deepEqual(service.receive(again.send({ n: 5 }, T0 + 5)), [{ n: 5 }]);
});

test('a box that comes before the sealed message it needs waits for it', () => {
  const { client, service } = pair();
  // The service speaks first, so the client needn't wait to go on.
  assert.equal(client.receive(service.send('hello', T0)).length, 1);
  const [one, two] = [client.send(1, T0 + 1), client.send(2, T0 + 2)];
  assert.ok(isSealed(one) && !isSealed(two));
  assert.deepEqual(service.receive(two), []);
  assert.deepEqual(service.receive(one), [1, 2]);
});

test('a first message that expired unanswered is followed by another that is sealed, and the last one counts', () => {
  const { client, service } = pair();
  client.receive(service.send('hello', T0));
  const lost = client.send('lost', T0 + 1);
  const late = T0 + 1 + CONNECTION_MESSAGE_MS;
  const again = client.send('again', late);
  assert.ok(isSealed(again));
  assert.deepEqual(service.receive(again), ['again']);
  assert.deepEqual(service.receive(lost), [], 'an older one changes nothing');
  assert.deepEqual(client.receive(service.send('here', late + 1)), ['here']);
  assert.ok(!isSealed(client.send('good', late + 2 * CONNECTION_MESSAGE_MS)), 'once answered, never again');
});

test('nobody can send another\'s message as their own, and a stranger is let in only by the secret', () => {
  const { client, service } = pair();
  const e = service.send({ secret: 'right' }, T0);
  const open = new Connection({ ...client.state, them: undefined });
  assert.deepEqual(open.receive({ ...e, author: app.identity }, () => true), []);
  assert.deepEqual(open.receive(e, () => false), []);
  assert.equal(open.state.them, undefined);
  assert.deepEqual(open.receive(e, (m) => (m as { secret: string }).secret === 'right'), [{ secret: 'right' }]);
  assert.equal(open.state.them, service.keys.identity);
  assert.throws(() => pair().client.send('x'.repeat(MAX_CONNECTION_MESSAGE_BYTES - 1), T0), /at most 32768/);
});

test('a message that isn\'t JSON as 05 §1 allows it is ignored, sealed or in a box, and never sent', () => {
  const { client, service } = pair();
  const { identity: author, signer } = client.keys;
  const to = service.keys.identity;
  const record = (body: Body) => createRecord({ author, signer, kind: CONNECTION_MESSAGE_KIND, published: at(1), expires: at(600_001), body });
  const key = service.state.me.encryptionKeyRecord.slot!;
  const sealed = (text: string) => record({ to, key, ciphertext: b64u.encode(sealShared(client.state.theirKey!, 'ankh/v1/connection', utf8(canonical({ author, key, to })), utf8(text)).bytes) });
  const bad = ['{"method":"connect","method":"sign"}', '{"method":"\\ud800"}', '{"n":1.5}', '\ufeff{}', '{'];
  for (const text of bad) assert.deepEqual(service.receive(sealed(text)), [], text);
  assert.equal(service.state.received, undefined, 'nor does it start a session');
  assert.deepEqual(service.receive(sealed('{"method":"sign"}')), [{ method: 'sign' }], 'as it would otherwise');

  const boxes = pair();
  boxes.client.receive(boxes.service.send(1, T0));
  boxes.service.receive(boxes.client.send(2, T0 + 1));
  const [mine, theirs] = [boxes.client.state.sent!.ss, boxes.client.state.received!.ss].map((s) => b64u.decode(s));
  const k = hkdf(sha256, Buffer.concat([mine!, theirs!]), undefined, utf8('ankh/v1/connection/session'), 64).slice(0, 32);
  const [from, other] = [boxes.client.keys, boxes.service.keys.identity];
  const boxed = (text: string) =>
    createRecord({ author: from.identity, signer: from.signer, kind: CONNECTION_MESSAGE_KIND, published: at(2), expires: at(600_002), body: { to: other, ciphertext: b64u.encode(box(k, utf8(canonical({ author: from.identity, to: other })), utf8(text))) } });
  for (const text of bad) assert.deepEqual(boxes.service.receive(boxed(text)), [], text);
  assert.deepEqual(boxes.service.receive(boxed('{"method":"sign"}')), [{ method: 'sign' }]);
  for (const m of [{ n: 1.5 }, { s: '\ud800' }]) assert.throws(() => boxes.client.send(m, T0 + 3), /invalid:/);
});

test('a pairing URI, and what isn\'t one', () => {
  const pairing: Pairing = { protocol: 'signer', identity: app.identity, relays: ['https://relay.example.com/', 'http://127.0.0.1:8787/'], secret };
  const uri = formatPairing(pairing);
  assert.ok(uri.startsWith(`ankh+signer:${app.identity}?relay=https:%2F%2Frelay.example.com%2F&`));
  assert.deepEqual(parsePairing(uri), pairing);
  assert.deepEqual(parsePairing(`${uri}&other=1`), pairing);
  assert.deepEqual(parsePairing(uri.replaceAll('relay=https:', 'relay=https%3A')), pairing);
  assert.equal(parsePairing(uri.replace('ankh+signer:', 'ankh+wallet:')).protocol, 'wallet');
  for (const bad of ['', 'https://example.com/', uri.replace('ankh+signer:', 'ankh+:'), uri.replace('ankh+signer:', 'ankh+signer:x'), uri.replace(secret, 'AAAA'), uri.replace(/relay=[^&]+&/g, ''), uri.replace('https:%2F%2Frelay', 'http:%2F%2Frelay')])
    assert.throws(() => parsePairing(bad), /invalid:/, bad);
});

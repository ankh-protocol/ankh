// Channels (kinds/channel-message.md): pairing, and what each side sends. And what
// an app that shows a pairing URI asks for (kinds/channel-request.md).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { Channel, CHANNEL_MESSAGE_MS, channelRequestLocator, connectionKeys, createChannelRequest, createConnection, formatPairing, MAX_CHANNEL_MESSAGE_BYTES, openChannelRequest, parsePairing, type ChannelState, type Pairing } from '../src/channels.ts';
import { b64u, byteLength, canonical, utf8 } from '../src/codec.ts';
import { CHANNEL_REQUEST_KIND, STANDARD_DEFINITIONS } from '../src/kinds.ts';
import { MAX_RECORD_BYTES } from '../src/info.ts';
import { unbox } from '../src/sealed.ts';
import { at, makeIdentity, seed, signingSecret, storeWith, T0 } from './helpers.ts';

const app = makeIdentity('nobody/ivy');
const secret = b64u.encode(seed('channels/secret', 32));
const make = (params: Record<string, unknown>) => createChannelRequest({ id: '1', method: 'connect', params }, { author: app.identity, signer: app.signing(0), secret, published: at(1), expires: at(600_001) });

test('an app\'s request is found and opened by who has its pairing URI, and no one else (kinds/channel-request.md)', () => {
  const s = storeWith(T0 + 1_000, [app]);
  const e = make({ client: { name: 'Example' } });
  assert.deepEqual(s.publish(e), { ok: true });
  const where = { kind: CHANNEL_REQUEST_KIND, author: app.identity };
  assert.deepEqual(s.query({ where }), [], 'nothing tells others that it\'s there');
  const [found] = s.query({ where: { ...where, 'body.locator': channelRequestLocator(secret) } });
  assert.deepEqual(openChannelRequest(found!, app.identity, secret), { id: '1', method: 'connect', params: { client: { name: 'Example' } } });
  const key = hkdf(sha256, b64u.decode(secret), undefined, utf8('ankh/v1/channel/request/key'), 32);
  const locator = b64u.encode(hkdf(sha256, b64u.decode(secret), undefined, utf8('ankh/v1/channel/request/locator'), 32));
  assert.equal(channelRequestLocator(secret), locator);
  assert.ok(unbox(key, utf8(canonical({ author: app.identity, locator })), b64u.decode(found!.body.ciphertext)));
  assert.throws(() => channelRequestLocator('AAAA'), /32 bytes/);
});

test('a request of up to 32,768 bytes fits in a record every relay takes', () => {
  // Not all of them: an app asks for the kinds it uses, and all are over the limit.
  const definitions = ['profile', 'follow', 'post', 'comment', 'reaction', 'repost'].map((name) => STANDARD_DEFINITIONS[name]!);
  const size = byteLength({ id: '1', method: 'connect', params: { definitions } });
  const big = make({ definitions, note: 'x'.repeat(32_768 - size - ',"note":""'.length) });
  assert.ok(byteLength(big) <= MAX_RECORD_BYTES);
  assert.ok(byteLength(make({ definitions, note: 'x'.repeat(32_768 - size) })) > MAX_RECORD_BYTES);
});

test('channel message vectors open, in the order each side gets them, and others don\'t', () => {
  const { channelMessages: v } = JSON.parse(readFileSync(new URL('../vectors/encryption.json', import.meta.url), 'utf8'));
  const secrets = { root: b64u.encode(seed('slh128s/unused', 48)), signing: b64u.encode(signingSecret('unused')), encryption: '' };
  const side = (role: 'client' | 'service', me: string, them: string, encryption: string) => {
    const state = { role, me: { ...secrets, encryption: b64u.encode(Buffer.from(encryption, 'hex')) } as ChannelState['me'], relays: [], them };
    return new Channel(state, { ...connectionKeys(state.me), identity: me });
  };
  const client = side('client', v.client.identity, v.service.identity, v.client.encryptionSeedHex);
  const service = side('service', v.service.identity, v.client.identity, v.service.encryptionSeedHex);
  // Neither sends here, so each has from the vectors what it would have made its own first message with.
  client.state.sent = { ss: b64u.encode(Buffer.from(v.client.sharedSecretHex, 'hex')), expires: at(0) };
  service.state.sent = { ss: b64u.encode(Buffer.from(v.service.sharedSecretHex, 'hex')), expires: at(0) };
  for (const m of v.messages) assert.deepEqual((m.from === 'client' ? service : client).receive(m.record), [m.holds], m.name);
  for (const m of v.refused) assert.deepEqual(service.receive(m.record), [], m.name);
});

test('channel request vectors open, or don\'t, as they say', () => {
  const { channelRequests } = JSON.parse(readFileSync(new URL('../vectors/encryption.json', import.meta.url), 'utf8'));
  assert.ok(channelRequests.cases.length > 0);
  for (const c of channelRequests.cases) {
    const open = () => openChannelRequest(c.record, c.identity, c.secret);
    if (c.valid) assert.deepEqual(open(), c.holds, c.name);
    else assert.throws(open, /invalid:/, c.name);
  }
});

/** Two sides of a channel that know each other's identities and keys, as they do once paired. */
function pair() {
  const [a, b] = [createConnection(T0), createConnection(T0)];
  const side = (role: 'client' | 'service', me: typeof a, other: typeof a): ChannelState => ({ role, me, relays: ['https://relay.example.com'], them: other.keyRecord.author, theirKey: other.encryptionKeyRecord.body.publicKey as string });
  return { client: new Channel(side('client', a, b)), service: new Channel(side('service', b, a)) };
}
const isSealed = (e: { body: Record<string, unknown> }) => 'key' in e.body;

test('each side seals its first message, and boxes the rest, whichever goes first (kinds/channel-message.md#encryption)', () => {
  const { client, service } = pair();
  for (const [first, second] of [[client, service], [pair().service, undefined]] as const) {
    const one = first.send({ n: 1 }, T0);
    assert.ok(isSealed(one));
    assert.throws(() => first.send({ n: 2 }, T0 + 1), /hasn't answered/, 'nothing more until the other side answers');
    if (!second) continue;
    assert.deepEqual(second.receive(one), [{ n: 1 }]);
    assert.deepEqual(second.receive(one), [], 'the same again brings nothing');
    const two = second.send({ n: 2 }, T0 + 2);
    assert.ok(isSealed(two));
    assert.deepEqual(first.receive(two), [{ n: 2 }]);
    const [three, four] = [first.send({ n: 3 }, T0 + 3), second.send({ n: 4 }, T0 + 4)];
    assert.ok(!isSealed(three) && !isSealed(four));
    assert.deepEqual([second.receive(three), first.receive(four)], [[{ n: 3 }], [{ n: 4 }]]);
    assert.deepEqual(first.receive(three), [], 'not to this side');
    // Each side is as it was from what it kept, which is JSON.
    const again = new Channel(JSON.parse(JSON.stringify(second.state)));
    assert.deepEqual(first.receive(again.send({ n: 5 }, T0 + 5)), [{ n: 5 }]);
  }
});

test('a box that comes before the sealed message it needs waits for it', () => {
  const { client, service } = pair();
  // The service speaks first, as it does to a client's URI, so the client needn't wait to go on.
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
  const late = T0 + 1 + CHANNEL_MESSAGE_MS;
  const again = client.send('again', late);
  assert.ok(isSealed(again));
  assert.deepEqual(service.receive(again), ['again']);
  assert.deepEqual(service.receive(lost), [], 'an older one changes nothing');
  assert.deepEqual(client.receive(service.send('here', late + 1)), ['here']);
  assert.ok(!isSealed(client.send('good', late + 2 * CHANNEL_MESSAGE_MS)), 'once answered, never again');
});

test('nobody can send another\'s message as their own, and a stranger is let in only by the secret', () => {
  const { client, service } = pair();
  const e = client.send({ secret: 'right' }, T0);
  const open = new Channel({ ...service.state, them: undefined });
  assert.deepEqual(open.receive({ ...e, author: createConnection(T0).keyRecord.author }, () => true), []);
  assert.deepEqual(open.receive(e, () => false), []);
  assert.equal(open.state.them, undefined);
  assert.deepEqual(open.receive(e, (m) => (m as { secret: string }).secret === 'right'), [{ secret: 'right' }]);
  assert.equal(open.state.them, client.keys.identity);
  assert.throws(() => pair().client.send('x'.repeat(MAX_CHANNEL_MESSAGE_BYTES - 1), T0), /at most 32768/);
});

test('pairing URIs of each side, and what isn\'t one', () => {
  const relays = ['https://relay.example.com', 'http://127.0.0.1:8787'];
  const both: Pairing[] = [{ by: 'service', protocol: 'signer', identity: app.identity, relays, secret }, { by: 'client', protocol: 'signer', identity: app.identity, relays, secret }];
  for (const p of both) assert.deepEqual(parsePairing(formatPairing(p)), p);
  assert.ok(formatPairing(both[0]!).startsWith(`ankh+signer:${app.identity}?relay=https:%2F%2Frelay.example.com&`));
  assert.ok(formatPairing(both[1]!).startsWith(`ankh+connect:${app.identity}?protocol=signer&`));
  const uri = formatPairing(both[0]!);
  assert.deepEqual(parsePairing(`${uri}&other=1`), both[0]);
  assert.deepEqual(parsePairing(uri.replaceAll('relay=https:', 'relay=https%3A')), both[0]);
  for (const bad of ['', 'https://example.com', uri.replace('ankh+signer:', 'ankh+signer:x'), uri.replace(secret, 'AAAA'), uri.replace(/relay=[^&]+&/g, ''), uri.replace('https:%2F%2Frelay', 'http:%2F%2Frelay'), formatPairing(both[1]!).replace('protocol=signer&', '')])
    assert.throws(() => parsePairing(bad), /invalid:/, bad);
});

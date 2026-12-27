// Channel requests (kinds/channel-request.md) and channel messages (kinds/channel-message.md).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { keySlot } from '../src/algs.ts';
import { boxChannelMessage, channelRequestLocator, channelSessionKeys, createChannelRequest, openChannelBox, openChannelRequest, openChannelSeal, sealChannelMessage } from '../src/channels.ts';
import { b64u, byteLength, canonical, hex, utf8 } from '../src/codec.ts';
import { CHANNEL_MESSAGE_KIND, CHANNEL_REQUEST_KIND, STANDARD_DEFINITIONS } from '../src/kinds.ts';
import { MAX_RECORD_BYTES } from '../src/info.ts';
import { createRecord } from '../src/record.ts';
import { box, unbox, unseal } from '../src/sealed.ts';
import { validateRecord } from '../src/validate.ts';
import { at, kem, makeIdentity, seed, storeWith, T0 } from './helpers.ts';

const app = makeIdentity('nobody/ivy');
const signer = makeIdentity('nobody/jon');
const relay = makeIdentity('nobody/eve');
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

test('channel messages bind author in AAD so a relay cannot transplant a pairing message under another identity (kinds/channel-message.md#encryption)', () => {
  const appKem = kem('channels/app');
  const signerKem = kem('channels/signer');
  const appKey = keySlot(app.identity, appKem.key);
  const signerKey = keySlot(signer.identity, signerKem.key);
  const connectReq = { id: '1', method: 'connect', params: { client: { name: 'Example' } }, secret };
  const connectRes = { id: '1', result: { identity: app.identity, methods: [] }, secret };

  // Both sides seal their first messages.
  const firstClient = sealChannelMessage(connectReq, {
    author: app.identity, signer: app.signing(0), to: signer.identity, ek: signerKem.key, published: at(10), expires: at(600_010),
  });
  const firstService = sealChannelMessage(connectRes, {
    author: signer.identity, signer: signer.signing(0), to: app.identity, ek: appKem.key, published: at(20), expires: at(600_020),
  });

  // Verify exact AAD directly with low-level unseal.
  assert.ok(unseal(signerKem.secretKey, 'ankh/v1/channel', utf8(canonical({ author: app.identity, key: signerKey, to: signer.identity })), b64u.decode(firstClient.record.body.ciphertext)));
  assert.equal(unseal(signerKem.secretKey, 'ankh/v1/channel', utf8(canonical({ key: signerKey, to: signer.identity })), b64u.decode(firstClient.record.body.ciphertext)), undefined, 'old AAD without author must not open');

  const openedClient = openChannelSeal(firstClient.record, { identity: signer.identity, key: signerKey, decapsulationKey: signerKem.secretKey });
  assert.deepEqual(openedClient.message, connectReq);
  assert.deepEqual(openedClient.secret, firstClient.secret);
  const openedService = openChannelSeal(firstService.record, { identity: app.identity, key: appKey, decapsulationKey: appKem.secretKey });
  assert.deepEqual(openedService.message, connectRes);
  assert.deepEqual(openedService.secret, firstService.secret);

  // Attack 1 (ankh+signer:): malicious relay copies client's M1 body verbatim and re-signs under relay's own connection identity.
  const stolenClient = createRecord({
    author: relay.identity, signer: relay.signing(0), kind: CHANNEL_MESSAGE_KIND, published: at(11), expires: at(600_011), body: firstClient.record.body,
  });
  assert.throws(
    () => openChannelSeal(stolenClient, { identity: signer.identity, key: signerKey, decapsulationKey: signerKem.secretKey }),
    /invalid: body\.ciphertext/,
  );

  // Attack 2 (ankh+connect:): malicious relay copies service's M1 body verbatim and re-signs under relay's own connection identity.
  const stolenService = createRecord({
    author: relay.identity, signer: relay.signing(0), kind: CHANNEL_MESSAGE_KIND, published: at(21), expires: at(600_021), body: firstService.record.body,
  });
  assert.throws(
    () => openChannelSeal(stolenService, { identity: app.identity, key: appKey, decapsulationKey: appKem.secretKey }),
    /invalid: body\.ciphertext/,
  );

  // Session keys and boxed follow-up messages.
  const session = channelSessionKeys(openedClient.secret, openedService.secret);
  const req2 = { id: '2', method: 'derive', params: { identity: app.identity, info: 'settings' } };
  const boxed = boxChannelMessage(req2, { author: app.identity, signer: app.signing(0), to: signer.identity, key: session.client, published: at(30), expires: at(600_030) });
  assert.ok(unbox(session.client, utf8(canonical({ author: app.identity, to: signer.identity })), b64u.decode(boxed.body.ciphertext)));
  assert.equal(unbox(session.client, utf8(canonical({ to: signer.identity })), b64u.decode(boxed.body.ciphertext)), undefined, 'old box AAD without author must not open');
  assert.deepEqual(openChannelBox(boxed, { identity: signer.identity, author: app.identity, key: session.client }), req2);

  // Attack 3: re-signing a boxed message under another author fails AEAD even without checking author first.
  const stolenBox = createRecord({
    author: relay.identity, signer: relay.signing(0), kind: CHANNEL_MESSAGE_KIND, published: at(31), expires: at(600_031), body: boxed.body,
  });
  assert.throws(() => openChannelBox(stolenBox, { identity: signer.identity, key: session.client }), /invalid: body\.ciphertext/);

  // Guard clauses: wrong kind, sealed/boxed mix-up, wrong recipient/author/key, bad key length, and non-object / non-Ankh JSON plaintext.
  assert.throws(() => openChannelSeal(make({}), { identity: signer.identity, key: signerKey, decapsulationKey: signerKem.secretKey }), /not a channel message/);
  assert.throws(() => openChannelBox(make({}), { identity: signer.identity, key: session.client }), /not a channel message/);
  assert.throws(() => openChannelSeal(boxed, { identity: signer.identity, key: signerKey, decapsulationKey: signerKem.secretKey }), /body\.key/);
  assert.throws(() => openChannelBox(firstClient.record, { identity: signer.identity, key: session.client }), /body\.key/);
  assert.throws(() => openChannelSeal(firstClient.record, { identity: app.identity, key: signerKey, decapsulationKey: signerKem.secretKey }), /body\.to/);
  assert.throws(() => openChannelBox(boxed, { identity: app.identity, key: session.client }), /body\.to/);
  assert.throws(() => openChannelSeal(firstClient.record, { identity: signer.identity, key: appKey, decapsulationKey: signerKem.secretKey }), /body\.key/);
  assert.throws(() => openChannelSeal(firstClient.record, { identity: signer.identity, key: signerKey, decapsulationKey: signerKem.secretKey, author: relay.identity }), /author/);
  assert.throws(() => openChannelBox(boxed, { identity: signer.identity, author: relay.identity, key: session.client }), /author/);
  assert.throws(() => channelSessionKeys(new Uint8Array(16), openedService.secret), /32 bytes/);
  assert.throws(() => boxChannelMessage(req2, { author: app.identity, signer: app.signing(0), to: signer.identity, key: new Uint8Array(16), published: at(32), expires: at(600_032) }), /32 bytes/);
  assert.throws(() => openChannelBox(boxed, { identity: signer.identity, key: new Uint8Array(16) }), /32 bytes/);
  const rawBox = (bytes: Uint8Array) =>
    createRecord({
      author: app.identity, signer: app.signing(0), kind: CHANNEL_MESSAGE_KIND, published: at(33), expires: at(600_033),
      body: { to: signer.identity, ciphertext: b64u.encode(box(session.client, utf8(canonical({ author: app.identity, to: signer.identity })), bytes)) },
    });
  assert.throws(() => openChannelBox(rawBox(utf8('not json')), { identity: signer.identity, key: session.client }), /holds no UTF-8 JSON/);
  assert.throws(() => openChannelBox(rawBox(utf8('[1,2]')), { identity: signer.identity, key: session.client }), /holds no JSON object/);
  assert.throws(() => openChannelBox(rawBox(utf8('{"n":-1}')), { identity: signer.identity, key: session.client }), /integers from 0/);
});

test('channel request and channel message vectors open, or don\'t, as they say', () => {
  const { keyRecords } = JSON.parse(readFileSync(new URL('../vectors/keys.json', import.meta.url), 'utf8'));
  const { channelRequests, channels } = JSON.parse(readFileSync(new URL('../vectors/encryption.json', import.meta.url), 'utf8'));
  assert.ok(channelRequests.cases.length > 0);
  for (const c of channelRequests.cases) {
    const open = () => openChannelRequest(c.record, c.identity, c.secret);
    if (c.valid) assert.deepEqual(open(), c.holds, c.name);
    else assert.throws(open, /invalid:/, c.name);
  }
  const derivedKeys = channelSessionKeys(Buffer.from(channels.clientSecretHex, 'hex'), Buffer.from(channels.serviceSecretHex, 'hex'));
  assert.equal(hex(derivedKeys.client), channels.clientKeyHex);
  assert.equal(hex(derivedKeys.service), channels.serviceKeyHex);
  assert.ok(channels.cases.length > 0);
  for (const c of channels.cases) {
    assert.equal(validateRecord(c.record, keyRecords).valid, true, `${c.name}: record must itself be valid`);
    const identity = c.recipient === 'client' ? channels.client : channels.service;
    const open = () => {
      if (c.sealed) {
        const key = channels.keys[c.recipient];
        const opened = openChannelSeal(c.record, { identity, key, decapsulationKey: Uint8Array.from(Buffer.from(channels.decapsulationKeysHex[key], 'hex')) });
        assert.equal(hex(opened.secret), c.recipient === 'service' ? channels.clientSecretHex : channels.serviceSecretHex, c.name);
        return opened.message;
      }
      const key = Uint8Array.from(Buffer.from(c.recipient === 'client' ? channels.serviceKeyHex : channels.clientKeyHex, 'hex'));
      return openChannelBox(c.record, { identity, key });
    };
    if (c.valid) assert.deepEqual(open(), c.holds, c.name);
    else assert.throws(open, c.unsupported ? /unsupported:/ : /invalid:/, c.name);
  }
});

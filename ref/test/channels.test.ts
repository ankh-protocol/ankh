// What an app that shows a pairing URI asks for (kinds/channel-request.md).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { channelRequestLocator, createChannelRequest, openChannelRequest } from '../src/channels.ts';
import { b64u, byteLength, canonical, utf8 } from '../src/codec.ts';
import { CHANNEL_REQUEST_KIND, STANDARD_DEFINITIONS } from '../src/kinds.ts';
import { MAX_RECORD_BYTES } from '../src/info.ts';
import { unbox } from '../src/sealed.ts';
import { at, makeIdentity, seed, storeWith, T0 } from './helpers.ts';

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

test('channel request vectors open, or don\'t, as they say', () => {
  const { channelRequests } = JSON.parse(readFileSync(new URL('../vectors/encryption.json', import.meta.url), 'utf8'));
  assert.ok(channelRequests.cases.length > 0);
  for (const c of channelRequests.cases) {
    const open = () => openChannelRequest(c.record, c.identity, c.secret);
    if (c.valid) assert.deepEqual(open(), c.holds, c.name);
    else assert.throws(open, /invalid:/, c.name);
  }
});

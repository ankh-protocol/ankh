// The gateway (13 §5), between a relay and stand-ins for Apple's and Google's servers.

import assert from 'node:assert/strict';
import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { createServer as createHttp } from 'node:http';
import { createServer as createHttp2, type IncomingHttpHeaders } from 'node:http2';
import type { AddressInfo, Server } from 'node:net';
import { test } from 'node:test';
import { createPushTarget, decryptPush, encryptPush, vapidHeader, vapidPublicKey, type PushTarget } from '../../ref/src/index.ts';
import { post } from '../../relay/src/push.ts';
import { createGateway } from '../src/gateway.ts';
import { apns, fcm } from '../src/platforms.ts';

const listen = (s: Server) => new Promise<string>((resolve) => s.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));
const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = (k: { export(o: { type: 'pkcs8'; format: 'pem' }): string | Buffer }) => String(k.export({ type: 'pkcs8', format: 'pem' }));
const claims = (jwt: string) => JSON.parse(Buffer.from(jwt.split('.')[1]!, 'base64url').toString());
const MESSAGE = { relay: 'https://relay.example.com/', identity: 'did:key:uoCQ', queries: ['mentions'] };

async function start() {
  const apple = { got: [] as { headers: IncomingHttpHeaders; body: string }[], answer: { status: 200, body: '' } };
  const appleServer = createHttp2((req, res) => {
    let body = '';
    req.on('data', (x) => (body += x)).on('end', () => {
      apple.got.push({ headers: req.headers, body });
      res.writeHead(apple.answer.status).end(apple.answer.body);
    });
  });
  const google = { got: [] as { url: string; authorization?: string; body: string }[], answer: { status: 200, body: '{}' } };
  const googleServer = createHttp((req, res) => {
    let body = '';
    req.on('data', (x) => (body += x)).on('end', () => {
      google.got.push({ url: req.url!, authorization: req.headers.authorization, body });
      if (req.url === '/token') res.end(JSON.stringify({ access_token: 'access', expires_in: 3600 }));
      else res.writeHead(google.answer.status).end(google.answer.body);
    });
  });
  const [appleUrl, googleUrl] = [await listen(appleServer), await listen(googleServer)];
  // The gateway has to know its own port, so find a free one first.
  const probe = createHttp();
  const url = await listen(probe);
  await new Promise((r) => probe.close(r));
  const logged: string[] = [];
  const platforms = {
    ios: apns({ key: pem(ec.privateKey), keyId: 'KEY', teamId: 'TEAM', topic: 'com.example.app', server: appleUrl }),
    android: fcm({ account: { project_id: 'example', client_email: 'gateway@example.com', private_key: pem(rsa.privateKey), token_uri: `${googleUrl}/token` }, server: googleUrl }),
  };
  const gateway = createGateway({ url, secret: 'x'.repeat(32), platforms, log: (m) => logged.push(m) });
  await new Promise<void>((r) => gateway.listen(Number(new URL(url).port), '127.0.0.1', r));
  const subscribe = (body: unknown) => fetch(`${url}/subscriptions`, { method: 'POST', body: JSON.stringify(body) });
  /** What an app does: makes its keys, then asks for a URL to go with them. */
  const target = async (platform: string, token: string) => {
    const made = createPushTarget('https://push.example.com');
    const res = await subscribe({ platform, token, key: vapidPublicKey(made.target.vapid) });
    assert.equal(res.status, 201);
    made.target.url = ((await res.json()) as { url: string }).url;
    return made;
  };
  /** What a relay sends (13 §3.2), as the reference relay does. */
  const push = (t: PushTarget, more: Record<string, string> = {}, body = encryptPush(t, MESSAGE)) =>
    post(t.url, { Authorization: vapidHeader(t, MESSAGE.relay, Date.now()), 'Content-Encoding': 'aes128gcm', TTL: '259200', Urgency: 'high', ...more }, body, true);
  const close = () => {
    gateway.closeAllConnections();
    gateway.close();
    googleServer.closeAllConnections();
    googleServer.close();
    appleServer.close();
  };
  return { url, apple, google, logged, subscribe, target, push, close };
}

test('to Apple: a push the app can open, in its limits, and only the device\'s own trouble is final', async () => {
  const g = await start();
  try {
    const { target, own } = await g.target('ios', 'a1b2c3');
    assert.ok(!target.url.includes('a1b2c3') && target.url.length < 2_048);
    assert.notEqual((await g.target('ios', 'a1b2c3')).target.url, target.url, 'as many as a device asks for');
    assert.equal((await g.push(target)).status, 201);
    const { headers, body } = g.apple.got[0]!;
    assert.deepEqual([headers[':path'], headers['apns-topic'], headers['apns-push-type']], ['/3/device/a1b2c3', 'com.example.app', 'alert']);
    const jwt = headers.authorization!.replace('bearer ', '');
    assert.equal(claims(jwt).iss, 'TEAM');
    const [h, p, sig] = jwt.split('.');
    assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key: createPublicKey(ec.privateKey), dsaEncoding: 'ieee-p1363' }, Buffer.from(sig!, 'base64url')));
    assert.ok(Buffer.byteLength(body) <= 4_096, `${body.length} bytes`);
    const sent = JSON.parse(body);
    assert.equal(sent.aps['mutable-content'], 1);
    assert.deepEqual(decryptPush(own, Buffer.from(sent.push, 'base64url')), MESSAGE);

    for (const [status, reason, expected] of [[410, 'Unregistered', 410], [400, 'BadDeviceToken', 410], [403, 'InvalidProviderToken', 503], [429, 'TooManyRequests', 429], [500, 'InternalServerError', 503]] as const) {
      g.apple.answer = { status, body: JSON.stringify({ reason }) };
      const r = await g.push(target);
      assert.equal(r.status, expected, reason);
      assert.equal(r.retryAfter !== undefined, expected !== 410);
    }
    assert.match(g.logged[0]!, /InvalidProviderToken/);
  } finally {
    g.close();
  }
});

test('to Google: signed in once, as data alone', async () => {
  const g = await start();
  try {
    const { target, own } = await g.target('android', 'abc:APA91b-_x');
    for (let i = 0; i < 2; i++) assert.equal((await g.push(target)).status, 201);
    assert.deepEqual(g.google.got.map((x) => x.url), ['/token', '/v1/projects/example/messages:send', '/v1/projects/example/messages:send']);
    assert.equal(claims(new URLSearchParams(g.google.got[0]!.body).get('assertion')!).iss, 'gateway@example.com');
    const { authorization, body } = g.google.got[1]!;
    assert.equal(authorization, 'Bearer access');
    const { message } = JSON.parse(body);
    assert.ok(Buffer.byteLength(JSON.stringify(message.data)) <= 4_096);
    assert.deepEqual([message.token, message.android, message.notification], ['abc:APA91b-_x', { priority: 'HIGH', ttl: '259200s' }, undefined]);
    assert.deepEqual(decryptPush(own, Buffer.from(message.data.push, 'base64url')), MESSAGE);

    g.google.answer = { status: 404, body: JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }) };
    assert.equal((await g.push(target)).status, 410);
    g.google.answer = { status: 403, body: JSON.stringify({ error: { status: 'PERMISSION_DENIED' } }) };
    assert.equal((await g.push(target)).status, 503);
  } finally {
    g.close();
  }
});

test('it takes only pushes signed with the subscription\'s key, to URLs it made', async () => {
  const g = await start();
  try {
    const { target } = await g.target('ios', 'a1b2c3');
    const other = createPushTarget(target.url).target;
    assert.equal((await g.push({ ...target, vapid: other.vapid })).status, 403);
    assert.equal((await g.push(target, { Authorization: 'x' })).status, 403);
    assert.equal((await g.push(target, { Authorization: vapidHeader({ ...target, url: 'https://elsewhere.example.com' }, MESSAGE.relay, Date.now()) })).status, 403);
    assert.equal((await g.push(target, { 'Content-Encoding': 'gzip' })).status, 415);
    assert.equal((await g.push(target, { TTL: 'x' })).status, 400);
    assert.equal((await g.push(target, {}, new Uint8Array(2_801))).status, 413);
    const tampered = target.url.slice(0, -5) + (target.url.at(-5) === 'A' ? 'B' : 'A') + target.url.slice(-4);
    for (const url of [tampered, `${g.url}/push/x`]) assert.equal((await g.push({ ...target, url })).status, 404);
    assert.equal(g.apple.got.length, 0);
    const key = vapidPublicKey(target.vapid);
    for (const body of [{ platform: 'windows', token: 'x', key }, { platform: 'constructor', token: 'x', key }, { platform: 'ios', token: '../x', key }, { platform: 'ios', token: 'x', key: 'AAAA' }, 5]) assert.equal((await g.subscribe(body)).status, 400);
    assert.equal((await fetch(`${g.url}/subscriptions`)).status, 405);
  } finally {
    g.close();
  }
});

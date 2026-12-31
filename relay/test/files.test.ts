// A relay that stores files and records (14), over HTTP. What's done with files is in files-only.test.ts: here, what the two share.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { atRelay, authHeader, bindRequest, createAuth, DEFAULT_RULES, ERASURE_KIND, FILE_OPERATIONS, INFO_PATH, SIGNING_KEY_KIND, publishRequest, rawCid, readInfo, RELAY_OPERATIONS, utf8 } from '../../ref/src/index.ts';
import { makeIdentity, record, T0, testKinds, text, type TestIdentity } from '../../ref/test/helpers.ts';
import { assertAnswer, assertDescribed } from '../../ref/test/openapi.ts';
import { filesOf } from '../src/config.ts';
import { createRelay } from '../src/server.ts';

const ann = makeIdentity('relay-files/ann');
const ben = makeIdentity('relay-files/ben');

async function start(t: TestContext, config: Parameters<typeof createRelay>[0] = {}, people: TestIdentity[] = [ann, ben]) {
  const dir = mkdtempSync(join(tmpdir(), 'ankh-relay-files-'));
  const port = await new Promise<number>((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as AddressInfo).port;
      s.close(() => done(p));
    });
  });
  const clock = { now: T0 + 100_000_000 };
  const url = `http://127.0.0.1:${port}/`;
  const base = `${url}ankh`;
  const relay = createRelay({ port, url, path: '/ankh', database: join(dir, 'relay.db'), publish: DEFAULT_RULES, ...config, auth: { work: { hashwx: 0 }, ...config.auth } }, () => clock.now);
  relay.server.keepAliveTimeout = 0;
  await relay.listen();
  t.after(async () => {
    await relay.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const token = (who: TestIdentity, more: Partial<Parameters<typeof createAuth>[0]> = {}) => authHeader(createAuth({ author: who.identity, signer: who.signing(0), url, now: clock.now, ...more }));
  const call = async (method: string, path: string, x: { as?: TestIdentity; auth?: string; body?: string; headers?: Record<string, string> } = {}) => {
    const authorization = x.auth ?? (x.as && token(x.as));
    const res = await fetch((path === INFO_PATH ? atRelay(url, path) : base + path), { method, body: x.body, headers: { ...(authorization ? { Authorization: authorization } : {}), ...x.headers } });
    const body = await res.text();
    const type = res.headers.get('content-type');
    const read = path.startsWith('/files/') && method === 'GET' && res.ok;
    const json = type === 'application/json' && body !== '' && !read ? JSON.parse(body) : undefined;
    if (method !== 'HEAD') assertAnswer(method, path, res.status, type, json);
    if (json !== undefined && path !== '/openapi.json') assertDescribed(res.headers, json, `${method} ${path} ${res.status}`);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    return { status: res.status, headers: res.headers, text: body, json, error: json?.error?.code };
  };
  const publish = (e: Parameters<typeof publishRequest>[0]) => call('POST', '/records', { body: JSON.stringify(publishRequest(e, testKinds)) });
  for (const p of people) assert.equal((await publish(p.issue(0))).status, 201);
  return { relay, url, dir, clock, token, call, publish, put: (body: string, x: Parameters<typeof call>[2] = {}) => call('PUT', `/files/${rawCid(utf8(body))}`, { as: ann, body, ...x }) };
}

const pathOf = (body: string) => `/files/${rawCid(utf8(body))}`;

test('a relay keeps files, for those whose key records it has', async (t) => {
  const r = await start(t, {}, [ann]);
  assert.deepEqual(readInfo((await r.call('GET', INFO_PATH)).json).files, { maxBytes: 104_857_600 });
  const { paths } = (await r.call('GET', '/openapi.json')).json;
  assert.ok(paths['/query'] && paths['/files/{cid}'].put);
  const made = await r.put('a picture', { headers: { 'Content-Type': 'image/webp' } });
  assert.deepEqual([made.status, made.json.type, made.headers.get('location')], [201, 'application/octet-stream', `${r.url}ankh${pathOf('a picture')}`]);
  assert.ok(existsSync(join(r.dir, 'relay.db-files', 'files.db')));

  const read = await r.call('GET', pathOf('a picture'), { headers: { Range: 'bytes=2-' } });
  assert.deepEqual([read.status, read.text, read.headers.get('content-security-policy')], [206, 'picture', 'sandbox']);
  assert.equal((await r.call('HEAD', pathOf('a picture'))).headers.get('content-length'), '9');
  assert.equal(read.headers.get('link'), null);
  const none = await r.call('GET', pathOf('none'));
  assert.deepEqual([none.status, none.error], [404, 'not-found']);

  // Refused as any request to a relay is (09 §7).
  const missing = await r.put('ben\'s', { as: ben });
  assert.deepEqual([missing.status, missing.error, missing.json.error.key], [409, 'key-missing', ben.signing(0).id]);
  assert.equal((await r.publish(ben.issue(0))).status, 201);
  assert.equal((await r.put('ben\'s', { as: ben })).status, 201);
  assert.equal((await r.call('PUT', pathOf('x'), { body: 'x' })).status, 401);

  const asked = JSON.stringify({ files: ['a picture', 'none'].map((x) => ({ cid: rawCid(utf8(x)), size: utf8(x).length })) });
  assert.deepEqual((await r.call('POST', '/files', { as: ben, body: asked })).json.files.map((f: { state: string }) => f.state), ['kept', 'missing']);
  assert.equal((await r.call('GET', '/files', { as: ben })).json.files.length, 2);
  assert.equal((await r.call('DELETE', pathOf('a picture'), { as: ann })).status, 204);
  assert.equal((await r.call('GET', pathOf('a picture'))).status, 200, 'Ben keeps it');
  assert.equal((await r.call('DELETE', pathOf('a picture'), { as: ben })).status, 204);
  assert.equal((await r.call('GET', pathOf('a picture'))).status, 404);
});

test('a file that was deleted can be kept again for 30 days, by whoever deleted it, unless they erase all (14 §6)', async (t) => {
  const r = await start(t, { files: { quota: 12 } as never });
  const DAY = 86_400_000;
  const keep = async (who: TestIdentity) => (await r.call('POST', '/files', { as: who, body: JSON.stringify({ files: [{ cid: rawCid(utf8('a picture')), size: 9 }] }) })).json.files[0].state;
  const drop = async () => assert.equal((await r.call('DELETE', pathOf('a picture'), { as: ann })).status, 204);
  const empty = () => r.relay.files!.store.emptyBin(r.clock.now - 30 * DAY);
  assert.equal((await r.put('a picture')).status, 201);
  await drop();
  assert.equal((await r.call('GET', pathOf('a picture'))).status, 404);
  assert.equal((await r.call('GET', '/files', { as: ann })).json.files.length, 0);
  assert.equal((await r.call('GET', '/files', { as: ann })).json.used, 9, 'it takes room until it\'s dropped');
  assert.equal((await r.put('more')).status, 413);
  assert.equal(await keep(ben), 'missing', 'nobody else is told that it\'s there');
  r.clock.now += 30 * DAY;
  empty();
  assert.equal(await keep(ann), 'kept');
  assert.equal((await r.call('GET', pathOf('a picture'))).text, 'a picture');
  await drop();
  r.clock.now += 30 * DAY + 1;
  empty();
  assert.equal(await keep(ann), 'missing');
  assert.equal((await r.call('GET', '/files', { as: ann })).json.used, 0);

  assert.equal((await r.put('a picture')).status, 201);
  await drop();
  assert.equal((await r.publish(record(ann, { signer: ann.root, kind: ERASURE_KIND, at: 1_000, body: { identity: ann.identity } }))).status, 201);
  assert.equal(await keep(ann), 'missing');
});

test('a token is held to its operations and its request, for files as for records, the second time too (09 §4, §8)', async (t) => {
  const r = await start(t);
  const uploads = r.token(ann, { kinds: [FILE_OPERATIONS.upload] });
  const queries = r.token(ann, { kinds: [RELAY_OPERATIONS.query] });
  for (let i = 0; i < 2; i++) {
    assert.ok((await r.put('one', { auth: uploads })).status < 300);
    assert.equal((await r.call('DELETE', pathOf('one'), { auth: uploads })).status, 403);
    assert.equal((await r.put('one', { auth: queries })).status, 403);
  }
  const bound = r.token(ann, { request: bindRequest('PUT', `/ankh${pathOf('two')}`, utf8('two')) });
  for (let i = 0; i < 2; i++) {
    assert.ok((await r.put('two', { auth: bound })).status < 300);
    assert.equal((await r.put('one', { auth: bound })).status, 401);
    assert.equal((await r.call('PUT', pathOf('two'), { auth: bound, body: 'not' })).status, 400);
  }
  const other = r.token(ann, { request: bindRequest('PUT', `/ankh${pathOf('three')}`, utf8('two')) });
  for (let i = 0; i < 2; i++) assert.equal((await r.put('three', { auth: other })).status, 401);
});

test('a definition stays, as JSON, whoever uploads or deletes it as a file (07 §4.1)', async (t) => {
  const r = await start(t);
  const e = record(ann, { at: 1_000, body: text('hello') });
  assert.equal((await r.publish(e)).status, 201);
  const path = `/files/${e.kind}`;
  const { status, text: definition } = await r.call('GET', path);
  assert.equal(status, 200);
  assert.equal((await r.put(definition, { headers: { 'Content-Type': 'text/html' } })).status, 201);
  assert.equal((await r.call('GET', path)).headers.get('content-type'), 'application/json');
  assert.equal((await r.call('DELETE', path, { as: ann })).status, 204);
  assert.equal((await r.call('GET', path)).text, definition);
  // One of a kind that no record brought is a file, and teaches the relay nothing.
  const other = '{"body":{"fields":{},"type":"object"},"name":"unheard-of"}';
  assert.equal((await r.put(other)).status, 201);
  assert.equal(r.relay.store.kindBytes(rawCid(utf8(other))), undefined);
});

test('who may upload is who may publish, unless files say otherwise', async (t) => {
  const publish = [{ where: { kind: SIGNING_KEY_KIND } }, { where: {}, authors: [ann.identity] }];
  const r = await start(t, { publish });
  assert.equal(readInfo((await r.call('GET', INFO_PATH)).json).files!.restricted, true);
  assert.equal((await r.put('x')).status, 201);
  assert.equal((await r.put('x', { as: ben })).error, 'restricted');
  const database = 'relay.db';
  assert.deepEqual(filesOf({ files: { identities: [ben.identity] }, database, publish })!.identities, [ben.identity]);
  assert.equal(filesOf({ files: {}, database, publish: DEFAULT_RULES })!.identities, undefined);

  const closed = await start(t, { auth: { identities: [ann.identity] } });
  assert.equal(readInfo((await closed.call('GET', INFO_PATH)).json).files!.restricted, true);
  assert.equal((await closed.put('x')).status, 201);
  assert.equal((await closed.put('x', { as: ben })).error, 'restricted');
});

test('uploads meet the relay\'s challenge, and whoever has files isn\'t idle (10 §2, §3)', async (t) => {
  const r = await start(t, { auth: { work: { hashwx: 6 } }, challenges: { idle: 60 } });
  const weak = authHeader(createAuth({ author: ann.identity, signer: ann.signing(0), url: r.url, now: r.clock.now }));
  assert.deepEqual([(await r.put('x', { auth: weak })).status, (await r.put('x', { auth: weak })).error], [403, 'challenge-required']);
  assert.equal((await r.put('x', { auth: r.token(ann, { bits: { hashwx: 6 } }) })).status, 201);
  r.clock.now += 3_600_000;
  assert.deepEqual(r.relay.dropIdle(), [ben.identity]);
});

test('a relay that stores no files has definitions alone', async (t) => {
  const r = await start(t, { files: false });
  assert.equal((await r.call('GET', INFO_PATH)).json.files, undefined);
  for (const refused of [await r.put('x'), await r.call('DELETE', pathOf('x'), { as: ann }), await r.call('GET', '/files', { as: ann })]) assert.deepEqual([refused.status, refused.error], [422, 'unsupported']);
  assert.equal((await r.call('GET', `/files/${SIGNING_KEY_KIND}`)).status, 200);
  assert.ok(!('/files' in (await r.call('GET', '/openapi.json')).json.paths));
  assert.ok(!existsSync(join(r.dir, 'relay.db-files')));
  assert.equal(filesOf({ files: {}, database: ':memory:', publish: DEFAULT_RULES }), undefined);
});

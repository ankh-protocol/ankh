// A relay that stores files alone (11): all that's done with files. What they share with records is in files.test.ts.

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, request, type IncomingHttpHeaders, type RequestListener } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { gzipSync } from 'node:zlib';
import { atRelay, authHeader, bindRequest, createAuth, FILE_OPERATIONS, HOMES_KIND, INFO_PATH, SIGNING_KEY_DEFINITION, SIGNING_KEY_KIND, PROFILE_KIND, publishRequest, rawCid, readInfo, standardKinds, utf8, type AnkhRecord, type KeepState } from '../../ref/src/index.ts';
import { makeIdentity, record, T0, testKinds, text } from '../../ref/test/helpers.ts';
import { assertAnswer, assertDescribed, schemaAt } from '../../ref/test/openapi.ts';
import type { Config } from '../src/config.ts';
import type { FilesConfig } from '../src/files.ts';
import { createRelay } from '../src/server.ts';

const gus = makeIdentity('files/gus');
const hal = makeIdentity('files/hal');
const NOW = T0 + 1_000_000;

/** A free port, as a relay has to know its own URL. */
async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
}

async function start(t: TestContext, config: Partial<FilesConfig> = {}, o: { keys?: boolean; path?: string; publish?: Config['publish'] } = {}) {
  const dir = config.dir ?? mkdtempSync(join(tmpdir(), 'ankh-files-'));
  const port = await freePort();
  const url = `http://127.0.0.1:${port}/`;
  const base = atRelay(url, o.path ?? '');
  const relay = createRelay({ url, path: o.path ?? '', port, database: join(dir, 'relay.db'), publish: o.publish ?? [{ where: { kind: SIGNING_KEY_KIND } }], auth: { work: { hashwx: 0 } }, files: { ...config, dir } }, () => NOW);
  // As in relay.test.ts: a test signs for longer than idle connections are kept.
  relay.server.keepAliveTimeout = 0;
  await relay.listen();
  let open = true;
  const close = async () => {
    if (open) await relay.close();
    open = false;
  };
  t.after(async () => {
    await close();
    rmSync(dir, { recursive: true, force: true });
  });
  const token = (who = gus, more: Partial<Parameters<typeof createAuth>[0]> = {}) => authHeader(createAuth({ author: who.identity, signer: who.signing(0), url, now: NOW, ...more }));
  /** A request, whose answer must be one the OpenAPI document has. */
  const call = async (method: string, path: string, x: { as?: typeof gus; auth?: string; body?: string | Uint8Array; headers?: Record<string, string> } = {}) => {
    const authorization = x.auth ?? (x.as ? token(x.as) : undefined);
    const res = await fetch((path === INFO_PATH ? atRelay(url, path) : base + path), { method, body: x.body as BodyInit, headers: { ...(authorization ? { Authorization: authorization } : {}), ...x.headers } });
    const bytes = Buffer.from(await res.arrayBuffer());
    const type = res.headers.get('content-type');
    const json = type === 'application/json' && !(method === 'GET' && path.startsWith('/files/') && res.ok) ? JSON.parse(bytes.toString()) : undefined;
    if (method !== 'HEAD') assertAnswer(method, path, res.status, type, json);
    if (json !== undefined && path !== '/openapi.json') assertDescribed(res.headers, json, `${method} ${path} ${res.status}`);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    return { status: res.status, headers: res.headers, bytes, text: bytes.toString(), json };
  };
  const put = (text: string, x: Parameters<typeof call>[2] = {}) => call('PUT', `/files/${rawCid(utf8(text))}`, { as: gus, body: text, ...x });
  const keep = async (files: { cid: string; size: number }[], from?: string[], as = gus): Promise<KeepState[]> => {
    const r = await call('POST', '/files', { as, body: JSON.stringify({ files, ...(from ? { from } : {}) }) });
    assert.equal(r.status, 200, r.text);
    return r.json.files;
  };
  const sendKey = (e: AnkhRecord) => call('POST', '/records', { body: JSON.stringify(publishRequest(e, () => SIGNING_KEY_DEFINITION)) });
  if (o.keys !== false) for (const who of [gus, hal]) assert.equal((await sendKey(who.issue(0))).status, 201);
  return { relay, url, base, dir, close, token, call, put, keep, sendKey };
}

const cidOf = (text: string) => rawCid(utf8(text));
const named = (text: string) => ({ cid: cidOf(text), size: utf8(text).length });
const error = (r: { status: number; json?: { error: { code: string } } }) => [r.status, r.json?.error.code];

/** Somewhere else, to get files from. */
async function elsewhere(t: TestContext, listener: RequestListener): Promise<string> {
  const s = createServer(listener);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => {
    s.closeAllConnections();
    s.close();
  });
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}/{cid}`;
}

test('a file is uploaded, and anyone reads it, by its CID (11 §2, §3)', async (t) => {
  const s = await start(t, {}, { path: '/v1' });
  const text = '<script>alert(1)</script>';
  const made = await s.put(text, { headers: { 'Content-Type': 'Text/HTML; charset=utf-8' } });
  const file = { ...named(text), type: 'application/octet-stream', uploaded: '2025-12-07T00:16:40.000Z' };
  assert.deepEqual([made.status, made.json, made.headers.get('location')], [201, file, `${s.base}/files/${file.cid}`]);
  const again = await s.put(text);
  assert.deepEqual([again.status, again.json, again.headers.get('location')], [200, file, null]);

  const r = await s.call('GET', `/files/${file.cid}`);
  assert.deepEqual([r.status, r.text], [200, text]);
  for (const [name, value] of Object.entries({
    'content-type': 'application/octet-stream',
    'content-length': '25',
    etag: `"${file.cid}"`,
    'accept-ranges': 'bytes',
    'cache-control': 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
    'content-security-policy': 'sandbox',
    'cross-origin-resource-policy': 'cross-origin',
  })) assert.equal(r.headers.get(name), value, name);
  const head = await s.call('HEAD', `/files/${file.cid}`);
  assert.deepEqual([head.status, head.headers.get('content-length'), head.text], [200, '25', '']);
  assert.equal((await s.call('GET', `/files/${file.cid}`, { headers: { 'If-None-Match': `W/"x", "${file.cid}"` } })).status, 304);

  const none = await s.call('GET', `/files/${cidOf('none')}`);
  assert.deepEqual(error(none), [404, 'not-found']);
  assert.equal(none.headers.get('cache-control'), 'public, max-age=5');
  assert.deepEqual(error(await s.call('GET', '/files/nonsense')), [400, 'invalid']);
  assert.equal((await s.call('GET', '/else')).status, 404);
  assert.equal((await s.call('POST', `/files/${file.cid}`)).status, 405);
  const pre = await s.call('OPTIONS', `/files/${file.cid}`);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-methods'), '*');
});

test('nothing follows the CID in a file\'s URL (11 §1)', async (t) => {
  const s = await start(t);
  const cid = cidOf('a picture');
  assert.equal((await s.put('a picture')).status, 201);
  for (const bad of ['.', '.webp', '.json', '?x=1', '/a.webp']) assert.deepEqual(error(await s.call('GET', `/files/${cid}${bad}`)), [400, 'invalid'], bad);
  assert.deepEqual(error(await s.call('PUT', `/files/${cid}.webp`, { as: gus, body: utf8('a picture') })), [400, 'invalid']);
  assert.deepEqual(error(await s.call('DELETE', `/files/${cid}.webp`, { as: gus })), [400, 'invalid']);
});

test('the type is what the bytes show, and never what an uploader said (11 §2.1)', async (t) => {
  const s = await start(t, { types: ['text/*', 'image/*'] });
  const pdf = '%PDF-1.7 and the rest';
  for (const [who, type] of [[gus, 'text/html'], [hal, 'image/png']] as const) {
    const made = await s.put(pdf, { as: who, headers: { 'Content-Type': type } });
    assert.deepEqual([made.status, made.json.type], [201, 'application/pdf']);
  }
  for (const method of ['GET', 'HEAD']) assert.equal((await s.call(method, `/files/${cidOf(pdf)}`)).headers.get('content-type'), 'application/pdf');
  const part = await s.call('GET', `/files/${cidOf(pdf)}`, { headers: { Range: 'bytes=9-11' } });
  assert.deepEqual([part.text, part.headers.get('content-type')], ['and', 'application/pdf'], 'part of it is of the same type');
});

test('ranges of a file (11 §2)', async (t) => {
  const s = await start(t);
  const { cid } = named('0123456789');
  await s.put('0123456789');
  for (const [range, status, text, shown] of [
    ['bytes=0-3', 206, '0123', 'bytes 0-3/10'],
    ['bytes=7-', 206, '789', 'bytes 7-9/10'],
    ['bytes=-2', 206, '89', 'bytes 8-9/10'],
    ['bytes=-20', 206, '0123456789', 'bytes 0-9/10'],
    ['bytes=8-99', 206, '89', 'bytes 8-9/10'],
    ['bytes=5-2', 200, '0123456789', null],
    ['bytes=0-1,4-5', 200, '0123456789', null],
    ['lines=1-2', 200, '0123456789', null],
  ] as const) {
    const r = await s.call('GET', `/files/${cid}`, { headers: { Range: range } });
    assert.deepEqual([r.status, r.text, r.headers.get('content-range')], [status, text, shown], range);
  }
  for (const range of ['bytes=10-', 'bytes=-0']) {
    const r = await s.call('GET', `/files/${cid}`, { headers: { Range: range } });
    assert.deepEqual([r.status, r.headers.get('content-range')], [416, 'bytes */10'], range);
  }
  assert.equal((await s.call('GET', `/files/${cid}`, { headers: { Range: 'bytes=0-3', 'If-Range': '"other"' } })).status, 200);
});

test('an upload that isn\'t what it says leaves nothing (11 §3)', async (t) => {
  const s = await start(t, { types: ['image/*', 'application/octet-stream'] });
  const { cid } = named('one');
  assert.deepEqual(error(await s.call('PUT', `/files/${cid}`, { as: gus, body: utf8('two') })), [400, 'invalid']);
  assert.deepEqual(error(await s.put('one', { headers: { 'Content-Encoding': 'gzip' } })), [415, 'invalid']);
  assert.deepEqual(error(await s.put('one', { headers: { 'Content-Type': 'text/html' } })), [403, 'refused']);
  assert.equal((await s.call('GET', `/files/${cid}`)).status, 404);
  assert.deepEqual(readdirSync(join(s.dir, 'new')), []);
  assert.equal((await s.put('one', { headers: { 'Content-Type': 'image/png' } })).status, 201);
  const empty = await s.put('', { headers: { 'Content-Type': 'image/png' } });
  assert.deepEqual([empty.status, empty.json.size], [201, 0]);
  assert.equal((await s.call('GET', `/files/${cidOf('')}`)).text, '');
});

/** An upload of zeros, by its Content-Length or without, and its answer, which may come before it's all sent. */
function pour(url: string, authorization: string, size: number, o: { length: boolean }): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: 'PUT', headers: { Authorization: authorization, ...(o.length ? { 'Content-Length': size } : {}) } }, (res) => {
      let body = '';
      res.on('data', (x) => (body += x)).on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body }));
    });
    let answered = false;
    req.on('response', () => (answered = true));
    req.on('error', (err) => answered || reject(err));
    const chunk = Buffer.alloc(65_536);
    let left = size;
    const more = () => {
      while (left > 0 && !answered) {
        const n = Math.min(left, chunk.length);
        left -= n;
        if (!req.write(chunk.subarray(0, n))) return void req.once('drain', more);
      }
      if (!answered) req.end();
    };
    more();
  });
}

test('files over the limits are refused, before or as they come (11 §3, §7)', async (t) => {
  const s = await start(t, { maxBytes: 16_777_216, quota: 1_000 });
  const at = `${s.base}/files/${cidOf('big')}`;
  for (const length of [true, false]) {
    const r = await pour(at, s.token(), 17_000_000, { length });
    assert.deepEqual([r.status, JSON.parse(r.body).error.code], [413, 'too-large'], `length ${length}`);
  }
  assert.deepEqual(readdirSync(join(s.dir, 'new')), []);
  assert.equal((await s.put('x'.repeat(600))).status, 201);
  assert.deepEqual(error(await s.put('y'.repeat(600))), [413, 'too-large']);
  assert.equal((await s.put('x'.repeat(600))).status, 200, 'what is kept already takes no more');
  assert.equal((await s.put('y'.repeat(600), { as: hal })).status, 201, 'each has a quota');
  assert.deepEqual(await s.keep([named('y'.repeat(600)), { cid: cidOf('big'), size: 17_000_000 }]), [
    { cid: cidOf('y'.repeat(600)), state: 'refused', error: { code: 'too-large' } },
    { cid: cidOf('big'), state: 'refused', error: { code: 'too-large' } },
  ]);
  const list = (await s.call('GET', '/files', { as: gus })).json;
  assert.deepEqual([list.used, list.quota], [600, 1_000]);
});

/** Send a request whole before reading anything, as some clients do, and give all that came back. */
function sendFirst(url: string, method: string, headers: Record<string, string>, body: Buffer): Promise<string> {
  const { hostname, port, pathname, host } = new URL(url);
  return new Promise((resolve, reject) => {
    const socket = connect(Number(port), hostname);
    let got = '';
    socket.pause();
    socket.on('data', (x) => (got += x)).on('end', () => resolve(got)).on('error', reject);
    socket.write(`${method} ${pathname} HTTP/1.1\r\n${Object.entries({ Host: host, ...headers }).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`);
    socket.write(body, (err) => err || socket.resume());
  });
}

test('a refusal reaches whoever reads it only once all is sent (11 §3)', async (t) => {
  const s = await start(t, { maxBytes: 16_777_216 });
  const size = 20_000_000;
  const zeros = Buffer.alloc(size);
  const chunked = Buffer.concat([Buffer.from(`${size.toString(16)}\r\n`), zeros, Buffer.from('\r\n0\r\n\r\n')]);
  const file = `${s.base}/files/${cidOf('big')}`;
  for (const [what, url, method, headers, body] of [
    ['before it comes', file, 'PUT', { 'Content-Length': String(size) }, zeros],
    ['as it comes', file, 'PUT', { 'Transfer-Encoding': 'chunked' }, chunked],
    ['as JSON comes', `${s.base}/files`, 'POST', { 'Content-Length': String(size) }, zeros],
  ] as const) {
    const answer = await sendFirst(url, method, { Authorization: s.token(), ...headers }, body);
    assert.match(answer, /^HTTP\/1\.1 413 /, what);
    assert.match(answer, /\r\nConnection: close\r\n/i, what);
    assert.equal(JSON.parse(answer.slice(answer.indexOf('\r\n\r\n'))).error.code, 'too-large', what);
  }
  assert.deepEqual(readdirSync(join(s.dir, 'new')), []);
});

test('a refusal doesn\'t wait for more of the upload (11 §3)', async (t) => {
  const s = await start(t, { maxBytes: 16_777_216 });
  const { hostname, port, pathname, host } = new URL(`${s.base}/files/${cidOf('big')}`);
  for (let i = 0; i < 5; i++) {
    const socket = connect(Number(port), hostname);
    t.after(() => socket.destroy());
    const size = 17_000_000;
    socket.write(`PUT ${pathname} HTTP/1.1\r\nHost: ${host}\r\nAuthorization: ${s.token()}\r\nTransfer-Encoding: chunked\r\n\r\n${size.toString(16)}\r\n`);
    socket.write(Buffer.alloc(size));
    // It sends nothing more, and doesn't say that it's done.
    const [first] = await once(socket, 'data', { signal: AbortSignal.timeout(5_000) });
    assert.match(String(first), /^HTTP\/1\.1 413 /);
  }
});

test('a refused upload is cut off behind an answer that\'s still being sent (11 §3)', async (t) => {
  const s = await start(t, { maxBytes: 16_777_216 });
  const large = 'x'.repeat(16_000_000);
  assert.equal((await s.put(large)).status, 201);
  const { hostname, port, host } = new URL(s.base);
  const socket = connect(Number(port), hostname);
  t.after(() => socket.destroy());
  socket.pause();
  const closed = new Promise<void>((r) => socket.once('error', () => r()).once('close', () => r()));
  socket.write(`GET /files/${cidOf(large)} HTTP/1.1\r\nHost: ${host}\r\n\r\nPUT /files/${cidOf('big')} HTTP/1.1\r\nHost: ${host}\r\nAuthorization: ${s.token()}\r\nContent-Length: 17000000\r\n\r\n`);
  const trickle = setInterval(() => socket.write('x'), 100);
  t.after(() => clearInterval(trickle));
  await Promise.race([closed, new Promise((_, no) => setTimeout(() => no(new Error('still open')), 6_000).unref())]);
});

test('tokens: whose, for which operation, and for which request (11 §8)', async (t) => {
  const s = await start(t, {}, { keys: false });
  const text = 'a file';
  const path = `/files/${cidOf(text)}`;
  const none = await s.call('PUT', path, { body: text });
  assert.deepEqual(error(none), [401, 'auth-required']);
  assert.equal(none.headers.get('www-authenticate'), 'Ankh');
  const unknown = await s.put(text);
  assert.deepEqual([...error(unknown), unknown.json.error.key], [409, 'key-missing', gus.signing(0).id]);
  assert.equal((await s.sendKey(gus.issue(0))).status, 201);
  assert.equal((await s.sendKey(gus.issue(0))).status, 200);
  assert.equal((await s.put(text)).status, 201);

  const upload = s.token(gus, { kinds: [FILE_OPERATIONS.upload] });
  assert.equal((await s.put('another', { auth: upload })).status, 201);
  assert.deepEqual(error(await s.call('DELETE', path, { auth: upload })), [403, 'restricted']);
  assert.deepEqual(error(await s.call('GET', '/files', { auth: upload })), [403, 'restricted']);
  assert.deepEqual(error(await s.put(text, { auth: s.token(gus, { url: 'https://files.example.com/' }) })), [401, 'auth-required']);

  const bound = (method: string, target: string, body?: string) => s.token(gus, { request: bindRequest(method, target, body === undefined ? undefined : utf8(body)) });
  assert.equal((await s.put('third', { auth: bound('PUT', `/files/${cidOf('third')}`, 'third') })).status, 201);
  assert.deepEqual(error(await s.put('fourth', { auth: bound('PUT', `/files/${cidOf('third')}`, 'third') })), [401, 'auth-required']);
  assert.deepEqual(error(await s.put('fourth', { auth: bound('PUT', `/files/${cidOf('fourth')}`, 'third') })), [401, 'auth-required']);
  assert.equal((await s.put('', { auth: bound('PUT', `/files/${cidOf('')}`) })).status, 201);
  const body = JSON.stringify({ files: [named('third')] });
  assert.equal((await s.call('POST', '/files', { auth: bound('POST', '/files', body), body })).status, 200);
  assert.equal((await s.call('POST', '/files', { auth: bound('POST', '/files', body), body: gzipSync(body), headers: { 'Content-Encoding': 'gzip' } })).status, 200);
  assert.equal((await s.call('POST', '/files', { auth: bound('POST', '/files', body), body: `${body} ` })).status, 401);
  assert.equal((await s.call('DELETE', path, { auth: bound('DELETE', path) })).status, 204);
});

test('key records last, so a revoked key stays so (09 §3.1)', async (t) => {
  const s = await start(t);
  await s.put('kept');
  assert.equal((await s.sendKey(gus.issue(0, { at: 1_000, edits: gus.issue(0), revoked: 'compromised' }))).status, 201);
  assert.deepEqual(error(await s.put('more')), [403, 'key-revoked']);
  await s.sendKey(gus.issue(0));
  await s.close();
  const again = await start(t, { dir: s.dir }, { keys: false });
  assert.deepEqual(error(await again.put('more')), [403, 'key-revoked']);
  assert.equal((await again.put('hal\'s', { as: hal })).status, 201);
  assert.equal((await again.call('GET', `/files/${cidOf('kept')}`)).text, 'kept');
  assert.equal((await again.call('POST', '/records', { body: '{"record":{}}' })).status, 400);
});

test('files are kept for each who asks, listed for them alone, and go with the last (11 §4 to §6)', async (t) => {
  const s = await start(t);
  await s.put('one');
  await s.put('two');
  assert.deepEqual(await s.keep([named('two'), named('none'), { cid: cidOf('one'), size: 4 }], undefined, hal), [
    { cid: cidOf('two'), state: 'kept' },
    { cid: cidOf('none'), state: 'missing' },
    { cid: cidOf('one'), state: 'refused', error: { code: 'invalid' } },
  ]);
  assert.equal((await s.call('POST', '/files', { as: hal, body: JSON.stringify({ files: [] }) })).status, 400);
  const vectors = JSON.parse(readFileSync(new URL('../../ref/vectors/files.json', import.meta.url), 'utf8'));
  const [other] = vectors.requests.find((r: { name: string }) => r.name.includes('isn\'t supported')).request.files;
  assert.deepEqual(await s.keep([other]), [{ cid: other.cid, state: 'refused', error: { code: 'unsupported' } }]);
  assert.equal((await s.call('GET', `/files/${other.cid}`)).json.error.code, 'unsupported');
  const list = async (as = gus, more = '') => (await s.call('GET', `/files${more}`, { as })).json;
  assert.deepEqual((await list()).files.map((f: { cid: string }) => f.cid), [cidOf('two'), cidOf('one')]);
  assert.deepEqual((await list(hal)).files.map((f: { cid: string }) => f.cid), [cidOf('two')]);
  assert.equal((await list()).used, 6);

  const drop = (text: string, as = gus) => s.call('DELETE', `/files/${cidOf(text)}`, { as });
  assert.equal((await drop('two')).status, 204);
  assert.deepEqual(error(await drop('two')), [404, 'not-found']);
  assert.equal((await s.call('GET', `/files/${cidOf('two')}`)).status, 200, 'Hal still keeps it');
  assert.deepEqual(error(await drop('one', hal)), [404, 'not-found']);
  assert.equal((await drop('two', hal)).status, 204);
  assert.equal((await s.call('GET', `/files/${cidOf('two')}`)).status, 404);
  // It has the bytes for 30 days more, for whoever deleted it (11 §6).
  assert.ok(existsSync(s.relay.files!.store.path(cidOf('two'))));
  s.relay.files!.store.emptyBin(Infinity);
  assert.ok(!existsSync(s.relay.files!.store.path(cidOf('two'))));

  for (let i = 0; i < 100; i++) await s.put(`file ${i}`);
  const first = await list();
  assert.equal(first.files.length, 100);
  const second = await list(gus, `?after=${first.next}`);
  assert.deepEqual([second.files.map((f: { cid: string }) => f.cid), second.next], [[cidOf('one')], undefined]);
  assert.equal((await s.call('GET', '/files?after=x', { as: gus })).status, 400);
});

test('a blocked file is given to nobody and taken from nobody (11 §6)', async (t) => {
  const s = await start(t);
  await s.put('bad');
  s.relay.files!.store.block(cidOf('bad'));
  assert.equal((await s.call('GET', `/files/${cidOf('bad')}`)).status, 404);
  assert.deepEqual(error(await s.put('bad')), [403, 'blocked']);
  assert.deepEqual(await s.keep([named('bad')]), [{ cid: cidOf('bad'), state: 'refused', error: { code: 'blocked' } }]);
});

test('a relay that lets in only some, and what it says of itself (11 §7)', async (t) => {
  const s = await start(t, { identities: [hal.identity], types: ['image/*'] }, { keys: false, publish: [{ where: { kind: SIGNING_KEY_KIND }, authors: [hal.identity] }] });
  assert.deepEqual(error(await s.sendKey(gus.issue(0))), [403, 'restricted']);
  assert.equal((await s.sendKey(hal.issue(0))).status, 201);
  assert.equal((await s.put('x', { as: hal, headers: { 'Content-Type': 'image/webp' } })).status, 201);
  const { json } = await s.call('GET', INFO_PATH);
  const info = readInfo(json);
  assert.deepEqual(info.files, { maxBytes: 104_857_600, types: ['image/*'], restricted: true });
  assert.deepEqual(info.publish, [{ where: { kind: SIGNING_KEY_KIND }, restricted: true, history: 'forever' }]);
  const e = record(hal, { at: 1_000, body: text('hello') });
  assert.deepEqual(error(await s.call('POST', '/records', { body: JSON.stringify(publishRequest(e, testKinds)) })), [403, 'refused']);
});

test('one for files alone has no records to ask for, and says so (07 §5.1)', async (t) => {
  const s = await start(t);
  const q = JSON.stringify({ where: { kind: SIGNING_KEY_KIND } });
  for (const [method, path, body] of [['POST', '/query', q], ['GET', '/query'], ['POST', '/count', q], ['GET', '/scheduled'], ['POST', '/scheduled', '{}'], ['GET', '/push'], ['DELETE', '/push/x']] as const) {
    assert.deepEqual(error(await s.call(method, path, { body })), [422, 'unsupported'], `${method} ${path}`);
  }
  // Not even what other relays take whatever their rules say (10 §1.1).
  const homes = record(gus, { at: 1_000, kind: HOMES_KIND, slot: '', body: { relays: [s.url.replace('http:', 'https:')] } });
  assert.deepEqual(error(await s.call('POST', '/records', { body: JSON.stringify(publishRequest(homes, standardKinds)) })), [403, 'refused']);
  // One that takes anything else has records, and answers.
  const more = await start(t, {}, { publish: [{ where: { kind: { $in: [SIGNING_KEY_KIND, PROFILE_KIND] } } }] });
  assert.equal((await more.call('POST', '/query', { body: q })).json.records.length, 2);
});

test('its answers link to their schemas, which it serves, but the files it gives don\'t (07 §1.7)', async (t) => {
  const s = await start(t, {}, { path: '/ankh' });
  const info = await s.call('GET', INFO_PATH);
  assert.equal(info.headers.get('link'), '</ankh/ankh.schema.json#/$defs/info>; rel="describedby", </ankh/openapi.json>; rel="service-desc"');
  const schema = await s.call('GET', '/ankh.schema.json');
  assert.equal(schema.headers.get('content-type'), 'application/schema+json');
  assert.ok(schemaAt(JSON.parse(schema.text), '#/$defs/info')(info.json));
  const api = await s.call('GET', '/openapi.json');
  assert.deepEqual(api.json.servers, [{ url: s.base }]);
  assert.ok(api.json.paths['/files']);
  assert.match((await s.put('{}', { headers: { 'Content-Type': 'application/json' } })).headers.get('link')!, /#\/\$defs\/file>/);
  assert.match((await s.call('GET', '/files', { as: gus })).headers.get('link')!, /#\/\$defs\/file-list>/);
  assert.equal((await s.call('GET', `/files/${cidOf('{}')}`)).headers.get('link'), null);
  assert.match((await s.call('GET', '/nothing')).headers.get('link')!, /#\/\$defs\/error>/);
  assert.equal((await s.call('POST', '/ankh.schema.json')).status, 405);
});

/** Ask until nothing is on its way. */
async function settled(ask: () => Promise<KeepState[]>): Promise<KeepState[]> {
  for (let i = 0; i < 200; i++) {
    const states = await ask();
    if (!states.some((x) => x.state === 'fetching')) return states;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('still fetching');
}

test('a relay gets files from where it\'s told, and only what was asked for (11 §4)', async (t) => {
  const s = await start(t, { loopback: true });
  const has: Record<string, string> = { good: 'good', wrong: 'grong', long: 'long, and longer', moved: 'moved' };
  let asked = 0;
  const from = await elsewhere(t, (req, res) => {
    asked++;
    const name = Object.keys(has).find((n) => req.url!.endsWith(cidOf(n)));
    if (!name) return void res.writeHead(404).end();
    if (name === 'moved' && !req.url!.startsWith('/there')) return void res.writeHead(302, { Location: `/there${req.url}` }).end();
    res.writeHead(200, { 'Content-Type': 'image/png' });
    res.end(has[name]);
  });
  const files = ['good', 'wrong', 'long', 'moved', 'none'].map(named);
  assert.deepEqual((await s.keep(files, [from])).map((x) => x.state), files.map(() => 'fetching'));
  const states = await settled(() => s.keep(files));
  assert.deepEqual(states.map((x) => x.state), ['kept', 'missing', 'missing', 'kept', 'missing']);
  const { json } = await s.call('GET', '/files', { as: gus });
  assert.deepEqual(json.files.map((f: { type: string }) => f.type), ['application/octet-stream', 'application/octet-stream']);
  assert.deepEqual(readdirSync(join(s.dir, 'new')), []);
  const before = asked;
  assert.equal((await s.keep([named('good')], [from], hal))[0]!.state, 'kept');
  assert.equal(asked, before, 'one it has isn\'t fetched');
});

test('files for two who ask at once are got once, and the second place is tried (11 §4)', async (t) => {
  const s = await start(t, { loopback: true });
  let sent = 0;
  const bad = await elsewhere(t, (_, res) => void res.writeHead(500).end());
  const good = await elsewhere(t, (_, res) => {
    sent++;
    setTimeout(() => res.end('shared'), 100);
  });
  for (const who of [gus, hal]) assert.equal((await s.keep([named('shared')], [bad, good], who))[0]!.state, 'fetching');
  for (const who of [gus, hal]) assert.equal((await settled(() => s.keep([named('shared')], undefined, who)))[0]!.state, 'kept');
  assert.equal(sent, 1);
});

test('a relay doesn\'t connect to its own network (11 §4)', async (t) => {
  let asked = 0;
  const from = (await elsewhere(t, (_, res) => {
    asked++;
    res.end('secret');
  })).replace('http:', 'https:');
  const s = await start(t);
  const port = new URL(from.replace('{cid}', '')).port;
  const states = await s.keep([named('secret')], [from, `https://localhost:${port}/{cid}`]);
  assert.equal(states[0]!.state, 'fetching');
  assert.equal((await settled(() => s.keep([named('secret')])))[0]!.state, 'missing');
  assert.equal(asked, 0);
  assert.equal((await s.call('POST', '/files', { as: gus, body: JSON.stringify({ files: [named('x')], from: ['http://example.com/{cid}'] }) })).status, 400);
  const off = await start(t, { fetch: false });
  assert.equal((await off.keep([named('secret')], [from]))[0]!.state, 'missing');
});

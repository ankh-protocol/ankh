// The relay over HTTP (07), on SQLite.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as http from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import * as zlib from 'node:zlib';
import { atRelay, type ErrorBody, CIPHERTEXT_TYPE, DEFAULT_RULES, concat, authHeader, INFO_PATH, readInfo, bindRequest, b32, b64u, createNobodyRecord, WRAP_KIND, canonical, createAuth, createKeyRecord, workOf, type Bits, type Challenge, definitionBytes, DELETION_KIND, rawCid, cidFromHash, cidOf, formatAddress, H, SIGNING_KEY_KIND, kindOf, ROOM_KIND, parseAuthToken, percentEncode, PROFILE_KIND, publishRequest, queryTarget, RELAY_OPERATIONS, PROTOCOL_DEFINITIONS, utf8, findMissing, type AnkhRecord, type Definition, type Source, type SplitCount } from '../../ref/src/index.ts';
import { at, following, K, makeIdentity, record, T0, testKinds, text, type TestIdentity, reacting } from '../../ref/test/helpers.ts';
import { assertAnswer, assertDescribed, schemaAt } from '../../ref/test/openapi.ts';
import { loadConfig } from '../src/config.ts';
import { createRelay, type Relay } from '../src/server.ts';
import type { SqliteBackend } from '../src/sqlite.ts';

const kim = makeIdentity('relay/kim');
const lev = makeIdentity('relay/lev');
const max = makeIdentity('relay/max');
const NOW = T0 + 100_000_000;

const dir = mkdtempSync(join(tmpdir(), 'ankh-relay-'));
after(() => rmSync(dir, { recursive: true, force: true }));

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
}

/** A relay on a free port, with a database of its own unless given one, holding the people's keys. It asks no work, unlike one by default. */
async function start(o: { database?: string; people?: TestIdentity[]; config?: Parameters<typeof createRelay>[0] } = {}) {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}/`;
  const relay = createRelay({ port, url, database: o.database ?? join(dir, `${port}.db`), publish: DEFAULT_RULES, ...o.config, auth: { work: { hashwx: 0 }, ...o.config?.auth } }, () => NOW);
  await relay.listen();
  const r = client(relay, url);
  try {
    for (const p of o.people ?? [kim, lev, max]) await r.publish(p.issue(0));
  } catch (err) {
    // The test never gets this relay to close, and left listening it would keep the process alive.
    await r.close();
    throw err;
  }
  return r;
}

function client(relay: Relay, url: string) {
  const base = atRelay(url, '');
  // The tests sign in the relay's own process, which can hold its event loop up
  // for longer than it keeps idle connections. It would then close one just as
  // fetch uses it again, so it keeps them until it's closed.
  relay.server.keepAliveTimeout = 0;
  const call = async (path: string, init: RequestInit & { as?: TestIdentity; unchecked?: boolean } = {}) => {
    const headers = new Headers(init.headers);
    if (init.as) headers.set('Authorization', authHeader(createAuth({ author: init.as.identity, signer: init.as.signing(0), url, now: NOW })));
    const res = await fetch(base + path, { ...init, headers });
    const type = res.headers.get('content-type');
    const body = res.status !== 304 && type && /^application\/([\w-]+\+)?json/.test(type) ? await res.json() : await res.text();
    // Against the OpenAPI document, unless the test's relay isn't as the specification says.
    if (!init.unchecked) {
      assertAnswer(init.method ?? 'GET', path, res.status, type, body);
      if (init.method !== 'HEAD' && ![206, 304].includes(res.status) && path !== '/openapi.json') assertDescribed(res.headers, body, `${init.method ?? 'GET'} ${path} ${res.status}`);
    }
    return { status: res.status, headers: res.headers, body: body as Record<string, unknown> & { records: AnkhRecord[]; error: ErrorBody['error'] } };
  };
  const send = (body: unknown, as?: TestIdentity) => call('/records', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }, as });
  return {
    relay,
    url,
    base,
    call,
    /** Publish a record of a kind the tests use, with the definitions it needs (07 §2). */
    publish: (e: AnkhRecord, as?: TestIdentity) => send(publishRequest(e, testKinds), as),
    /** Send any request to publish. */
    send,
    query: (q: unknown, o: { as?: TestIdentity; after?: string } = {}) => call(queryTarget('/query', q, o.after), { as: o.as }),
    count: (q: unknown, as?: TestIdentity) => call(queryTarget('/count', q), { as }),
    close: () => relay.close(),
  };
}

let clock = 0;
const post = (who: TestIdentity, content: string, more: Parameters<typeof record>[1] = {}) => record(who, { at: (clock += 1_000), body: text(content), ...more });
const ids = (es: { id: string }[]) => es.map((e) => e.id);

test('the information document, CORS, preflights, and endpoints that aren\'t there', async () => {
  const r = await start({ people: [] });
  try {
    const info = await r.call(INFO_PATH);
    assert.equal(info.status, 200);
    assert.equal(info.headers.get('access-control-allow-origin'), '*');
    assert.equal(readInfo(info.body).limits.maxLimit, 500);
    // Only what differs from every other relay: it takes everything, and asks nothing.
    assert.deepEqual(info.body.auth, { work: { hashwx: 0 } });
    assert.deepEqual(info.body.publish, [{ where: {}, history: 'forever' }]);
    for (const m of ['accept', 'meta', 'operator', 'nostr']) assert.ok(!(m in info.body), m);
    const pre = await r.call('/query', { method: 'OPTIONS' });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-headers'), '*, Authorization');
    assert.equal(pre.headers.get('access-control-allow-methods'), '*');
    assert.equal((await r.call('/nothing')).status, 404);
    // A subscription is a query asked for as a stream, with no endpoint of its own (08 §10).
    assert.equal((await r.call(queryTarget('/subscribe', { where: {} }))).status, 404);
    const wrong = await r.call('/records');
    assert.equal(wrong.status, 405);
    assert.equal(wrong.body.error.code, 'invalid');
  } finally {
    await r.close();
  }
});

test('every answer links to its schema, which the relay serves, and its information document to its OpenAPI one (07 §1.7)', async () => {
  const port = await freePort();
  // Its endpoints are at a path, which the links have too.
  const url = `http://127.0.0.1:${port}/`;
  const base = `${url}ankh`;
  const relay = createRelay({ port, url, path: '/ankh', database: ':memory:' }, () => NOW);
  await relay.listen();
  try {
    const get = async (path: string, init?: RequestInit) => {
      const res = await fetch((path === INFO_PATH ? atRelay(url, path) : base + path), init);
      return { status: res.status, headers: res.headers, body: JSON.parse((await res.text()) || 'null') };
    };
    for (const [path, status, schema] of [
      [INFO_PATH, 200, 'info'],
      [queryTarget('/query', { where: {} }), 200, 'page'],
      [queryTarget('/count', { where: {} }), 200, 'count'],
      [queryTarget('/count', { where: { kind: { $in: [K.statement, K.essay] } }, by: 'kind' }), 200, 'count'],
      [`/files/${SIGNING_KEY_KIND}`, 200, 'definition'],
      ['/query?q=x', 400, 'error'],
      ['/push', 401, 'error'],
      ['/nothing', 404, 'error'],
    ] as const) {
      const answer = await get(path);
      assert.equal(answer.status, status, path);
      const at = assertDescribed(answer.headers, answer.body, path);
      assert.equal(at, `/ankh/ankh.schema.json#/$defs/${schema}`);
      const served = await get(at!.replace('/ankh/', '/'));
      assert.equal(served.status, 200);
      assert.equal(served.headers.get('content-type'), 'application/schema+json');
      assert.equal(served.headers.get('access-control-allow-origin'), '*');
      assert.equal(served.headers.get('link'), null);
      assert.ok(schemaAt(served.body, at!)(answer.body), path);
    }
    const info = await get(INFO_PATH);
    assert.equal(info.headers.get('link'), '</ankh/ankh.schema.json#/$defs/info>; rel="describedby", </ankh/openapi.json>; rel="service-desc"');
    assert.equal((await get(INFO_PATH, { method: 'HEAD' })).headers.get('link'), info.headers.get('link'));
    const api = await get('/openapi.json');
    assert.deepEqual(api.body.servers, [{ url: base }]);
    assert.deepEqual(api.body.paths[INFO_PATH].servers, [{ url: atRelay(url, '') }]);
    // Nothing else of it is outside that path, nor that inside it.
    for (const at of ['/', '/ankhx', '/query', '/ankh.schema.json', `/ankh${INFO_PATH}`]) assert.equal((await fetch(atRelay(url, at))).status, 404, at);
    assert.equal((await fetch(base)).status, 200);
    assert.equal((await get(INFO_PATH, { method: 'POST' })).status, 405);
    assert.ok(api.body.paths['/query']);
    assert.equal(api.body.components.schemas.info.externalDocs.url, 'https://ankh.social/spec/10-policy/#1-relay-information');
    assert.equal((await get('/schema.json')).status, 404);
    assert.equal((await get('/ankh.schema.json', { method: 'POST' })).status, 405);
    // What isn't one whole JSON body has no link.
    assert.equal((await fetch(`${base}/files/${SIGNING_KEY_KIND}`, { headers: { Range: 'bytes=0-9' } })).headers.get('link'), null);
    const stream = await fetch(base + queryTarget('/query', { where: {} }), { headers: { Accept: 'text/event-stream' } });
    assert.equal(stream.headers.get('link'), null);
    await stream.body!.cancel();
  } finally {
    await relay.close();
  }
});

test('publishing: 201 with the record\'s query in Location, 200 for a duplicate, 409 for a missing key, and the record by id cached long', async () => {
  const r = await start({ people: [kim] });
  try {
    const e = post(kim, 'hello');
    const created = await r.publish(e);
    assert.equal(created.status, 201);
    assert.deepEqual(created.body, { id: e.id });
    const location = created.headers.get('location')!;
    assert.equal(location, r.base + queryTarget('/query', { versions: 'all', where: { id: e.id } }));
    assert.equal((await r.publish(e)).body.duplicate, true);
    const byId = await r.call(location.slice(r.base.length));
    assert.deepEqual(ids(byId.body.records), [e.id]);
    assert.match(byId.headers.get('cache-control')!, /public, max-age=31536000/);
    const again = await r.call(location.slice(r.base.length), { headers: { 'If-None-Match': byId.headers.get('etag')! } });
    assert.equal(again.status, 304);
    const unknown = await r.publish(record(lev, { body: text('who?') }));
    assert.equal(unknown.status, 409);
    assert.equal(unknown.body.error.code, 'key-missing');
  } finally {
    await r.close();
  }
});

test('of two edits of one version sent at once, one is taken, and the other told of it (07 §2.1)', async () => {
  const r = await start({ people: [kim] });
  try {
    const send = (e: AnkhRecord, replaces: string | null) => r.send(publishRequest(e, testKinds, replaces));
    const v1 = record(kim, { slot: 'race', at: (clock += 1_000), body: { title: 'one' } });
    assert.equal((await send(v1, null)).status, 201);
    const edits = ['phone', 'laptop'].map((title) => record(kim, { slot: 'race', at: (clock += 1_000), edits: v1, body: { title } }));
    const answers = await Promise.all(edits.map((e) => send(e, v1.id)));
    assert.deepEqual(answers.map((a) => a.status).sort(), [201, 409]);
    const won = edits[answers.findIndex((a) => a.status === 201)]!;
    const lost = answers.find((a) => a.status === 409)!;
    assert.deepEqual([lost.body.error.code, lost.body.error.current], ['conflict', won.id]);
    assert.deepEqual(ids((await r.query({ where: { slot: 'race' }, versions: 'all' })).body.records).sort(), [v1.id, won.id].sort());
  } finally {
    await r.close();
  }
});

test('definitions come with every record, and are served at /files/, cached for good', async () => {
  const r = await start({ people: [kim] });
  try {
    const poll: Definition = { name: 'poll', body: { type: 'object', fields: { question: { type: 'string', max: 280, index: ['text'] } } } };
    const kind = kindOf(poll);
    const ask = record(kim, { kind, at: (clock += 1_000), body: { question: 'Tea or coffee?' } });
    const refused = async (body: unknown) => {
      const res = await r.send(body);
      assert.deepEqual([res.status, res.body.error.code], [400, 'invalid']);
      return String(res.body.error.message);
    };
    assert.match(await refused({ record: ask, definitions: [] }), new RegExp(`definitions lacks that of ${kind}`));
    assert.match(await refused(ask), /record, definitions and replaces/);
    for (const body of [null, 'hi', [], {}, { record: null, definitions: [null] }, { record: ask, definitions: [1.5] }]) await refused(body);
    // A record refused leaves no definition behind.
    const forged = { ...ask, sig: record(kim, { body: text('another') }).sig };
    assert.match(await refused({ record: forged, definitions: [poll] }), /bad signature/);
    assert.equal((await r.call(`/files/${kind}`)).status, 404);

    assert.equal((await r.send({ record: ask, definitions: [poll] })).status, 201);
    assert.equal((await r.send({ record: ask, definitions: [poll] })).status, 200);
    assert.match(await refused({ record: ask, definitions: [] }), /definitions lacks/, 'though the relay has it now');

    // GET answers the exact bytes the CID names, cached for good.
    const res = await fetch(`${r.base}/files/${kind}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/json');
    assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(res.headers.get('etag'), `"${kind}"`);
    assert.equal(res.headers.get('content-security-policy'), 'sandbox');
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(bytes, definitionBytes(poll));
    assert.equal(cidOf(JSON.parse(new TextDecoder().decode(bytes))), kind);
    assert.equal((await r.call(`/files/${kind}`, { headers: { 'If-None-Match': `"${kind}"` } })).status, 304);
    // As any file: in ranges too, and with a weak ETag if compressed.
    const part = await fetch(`${r.base}/files/${kind}`, { headers: { Range: 'bytes=2-5', 'Accept-Encoding': 'gzip' } });
    assert.deepEqual([part.status, part.headers.get('content-range'), new Uint8Array(await part.arrayBuffer())], [206, `bytes 2-5/${bytes.length}`, bytes.slice(2, 6)]);
    assert.equal((await r.call(`/files/${kind}`, { headers: { Range: `bytes=${bytes.length}-` } })).status, 416);
    const wide: Definition = { name: 'wide', body: { type: 'object', fields: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`field${i}`, { type: 'string', max: 280 }])) } };
    const biggest = kindOf(wide);
    assert.equal((await r.send({ record: record(kim, { kind: biggest, at: (clock += 1_000), body: {} }), definitions: [wide] })).status, 201);
    const small = await fetch(`${r.base}/files/${biggest}`, { headers: { 'Accept-Encoding': 'gzip' } });
    assert.deepEqual([small.headers.get('content-encoding'), small.headers.get('etag')], ['gzip', `W/"${biggest}"`]);
    assert.equal(cidOf(await small.json()), biggest);
    // The protocol's own kinds are served too.
    for (const d of Object.values(PROTOCOL_DEFINITIONS)) assert.deepEqual(new Uint8Array(await (await fetch(`${r.base}/files/${kindOf(d)}`)).arrayBuffer()), definitionBytes(d));

    // Nothing in the query string, and nothing after it.
    assert.equal((await r.call(`/files/${kind}.json`)).status, 400);
    assert.deepEqual([(await r.call(`/files/${kind}?format=raw`)).status, (await r.call(`/files/${kind}?format=raw`)).body.error.code], [400, 'invalid']);
    assert.deepEqual([(await r.call('/files/nope')).status, (await r.call('/files/nope')).body.error.code], [400, 'invalid']);
    assert.deepEqual([(await r.call(`/files/${kind}/fields`)).status, (await r.call(`/files/${kind}/fields`)).body.error.code], [400, 'invalid']);
    const unsupported = 'b' + b32.encode(new Uint8Array([0x01, 0x55, 0x16, 0x20, ...new Uint8Array(32)]));
    assert.equal((await r.call(`/files/${unsupported}`)).body.error.code, 'unsupported');
    assert.equal((await r.call(`/ipfs/${kind}`)).status, 404);
    assert.equal((await r.call(`/files/${kind}`, { method: 'POST' })).status, 405);

    // Together, a request's definitions have a limit of their own.
    const long: Definition = { name: 'long', body: { type: 'object', fields: { word: { type: 'string', values: Array.from({ length: 7_000 }, (_, i) => `word-${i}`) } } } };
    const large = await r.send({ record: record(kim, { kind: kindOf(long), body: { word: 'word-1' } }), definitions: [long] });
    assert.deepEqual([large.status, large.body.error.code], [413, 'too-large']);
  } finally {
    await r.close();
  }
});

test('bodies that aren\'t the JSON 05 §1 allows are refused, whatever they\'re sent to', async () => {
  const r = await start({ people: [kim] });
  try {
    const e = post(kim, 'given twice');
    const sent = JSON.stringify(publishRequest(e, testKinds));
    const headers = { 'Content-Type': 'application/json' };
    const refused = async (path: string, body: string | Buffer<ArrayBuffer>, message: RegExp) => {
      const res = await r.call(path, { method: 'POST', body, headers, as: path === '/push' ? kim : undefined });
      assert.deepEqual([res.status, res.body.error.code], [400, 'invalid'], path);
      assert.match(String(res.body.error.message), message, path);
    };
    // Each reads as a valid request to a parser that keeps the last of two.
    await refused('/records', sent.replace('{"record":', '{"record":null,"record":'), /twice/);
    await refused('/records', sent.replace(`"id":"${e.id}"`, `"id":"x","id":"${e.id}"`), /twice/);
    for (const path of ['/query', '/count']) await refused(path, '{"where":{"author":"x"},"where":{}}', /twice/);
    await refused('/push', '{"url":"x","url":"y"}', /twice/);
    for (const path of ['/query', '/count']) await refused(path, '{"where":{},"accept":{"\\ud800":["x"]}}', /surrogate/);
    await refused('/records', '{"record":null,"definitions":[{"\\ud800":1}]}', /surrogate/);
    await refused('/query', Buffer.from('{"where":{"$text":"\xff"}}', 'latin1'), /not JSON/);
    for (const depth of [1_000, 2_000, 5_000, 8_000, 12_000, 30_000]) {
      const nested = '['.repeat(depth) + ']'.repeat(depth);
      await refused('/query', `{"where":${nested}}`, /./);
      await refused('/records', `{"record":{"body":${nested}},"definitions":[]}`, /./);
    }
    assert.equal((await r.call('/records', { method: 'POST', body: sent, headers })).status, 201);
  } finally {
    await r.close();
  }
});

test('queries: one URL each, POST for long ones, pages with cursors, and the relay\'s maxLimit', async () => {
  const r = await start({ config: { limits: { maxLimit: 3 } as never } });
  try {
    const es = Array.from({ length: 7 }, (_, i) => post([kim, lev, max][i % 3]!, `post ${i}`));
    for (const e of es) assert.equal((await r.publish(e)).status, 201);
    const q = { where: { kind: K.statement } };
    // The same query in another form is refused.
    assert.equal((await r.call(`/query?q=${encodeURIComponent(JSON.stringify({ where: { kind: K.statement }, limit: 2 }))}`)).status, 400);
    assert.equal((await r.call(`/query?q=${percentEncode(canonical(q))}&x=1`)).status, 400);
    const surrogate = await r.call(`/query?q=${percentEncode('{"sort":{"\\ud800":-1},"where":{}}')}`);
    assert.deepEqual([surrogate.status, surrogate.body.error.code], [400, 'invalid']);
    // A descending sort is taken however the query is sent, though -1 is allowed nowhere else.
    for (const sorted of [{ ...q, sort: { published: -1 } }, { where: { ...q.where, $text: 'post' }, sort: { 'meta.score': -1 } }]) {
      const body = JSON.stringify(sorted);
      const answers = [await r.query(sorted), await r.call('/query', { method: 'POST', body })];
      for (const a of answers) assert.deepEqual([a.status, a.body.records?.length], [200, 3], body);
    }
    for (const body of ['{"where":{},"limit":-1}', '{"where":{"meta.work.hashwx":-1}}', '{"where":{},"sort":{"published":-2}}', '{"where":{},"sort":{"published":-1,"published":-1}}']) {
      const res = await r.call('/query', { method: 'POST', body });
      assert.deepEqual([res.status, res.body.error.code], [400, 'invalid'], body);
    }
    const seen: string[] = [];
    let after: string | undefined;
    for (let i = 0; i < 5; i++) {
      const page = await r.query(q, { after });
      assert.equal(page.status, 200);
      assert.ok(page.body.records.length <= 3, 'maxLimit caps a page');
      seen.push(...ids(page.body.records));
      after = page.body.next as string | undefined;
      if (!after) break;
    }
    assert.deepEqual(seen, ids([...es].reverse()));
    const posted = await r.call('/query', { method: 'POST', body: JSON.stringify({ where: { author: { $in: [kim.identity, lev.identity] }, kind: K.statement }, limit: 10 }) });
    assert.equal(posted.status, 200);
    assert.equal(posted.body.records.length, 3, 'a POSTed query still gets maxLimit');
    assert.equal((await r.call('/query', { method: 'QUERY', body: JSON.stringify(q), headers: { 'Content-Type': 'application/json' } })).status, 405, 'QUERY isn\'t a method relays take');
    // The same URL answers JSON or a stream by Accept, so caches are told it varies (07 §1.5).
    const plain = await r.call(queryTarget('/query', q), { headers: { Accept: '*/*' } });
    assert.match(plain.headers.get('content-type')!, /^application\/json/);
    assert.match(plain.headers.get('vary')!, /\bAccept\b/);
    const pagedStream = await r.call(queryTarget('/query', q, after ?? 'x'), { headers: { Accept: 'text/event-stream' } });
    assert.equal(pagedStream.status, 400, 'a stream doesn\'t page');
    const bad = await r.query({ where: { kind: K.statement, nope: 1 } });
    assert.equal(bad.status, 400);
  } finally {
    await r.close();
  }
});

test('one relay finds what it lacks of another\'s by comparing ranges of time, and takes it (07 §6)', async () => {
  const [a, b] = [await start(), await start()];
  try {
    const posts = Array.from({ length: 60 }, (_, i) => post(kim, `sync ${i}`));
    const lacks = [posts[3]!, posts[40]!, posts[41]!];
    const own = post(lev, 'only b has this');
    for (const e of posts) await a.publish(e);
    for (const e of [...posts.filter((e) => !lacks.includes(e)), own]) await b.publish(e);
    const scope = { where: { kind: K.statement } };
    const source: Source = {
      split: async (q) => (await a.count(q)).body as unknown as SplitCount,
      page: async (q, after) => (await a.query(q, { after })).body,
    };
    const held = async () => (await b.query({ ...scope, limit: 500 })).body.records.map((e) => ({ id: e.id, updated: e.published }));
    const missing = await findMissing(source, await held(), scope, { split: 4, list: 10 });
    assert.deepEqual([...missing].sort(), ids(lacks).sort());
    for (const e of (await a.query({ where: { id: { $in: missing } }, versions: 'all' })).body.records) assert.equal((await b.publish(e)).status, 201);
    assert.deepEqual(await findMissing(source, await held(), scope, { split: 4, list: 10 }), []);
    // Only a count is split, and only into so many.
    for (const split of [1, 257, 2.5, '4', null]) assert.equal((await a.call('/count', { method: 'POST', body: JSON.stringify({ ...scope, split }), headers: { 'Content-Type': 'application/json' } })).status, 400);
    assert.equal((await a.query({ ...scope, split: 4 })).status, 400);
    const c = (await a.count({ ...scope, split: 4 })).body;
    assert.deepEqual(Object.keys(c), ['count', 'ranges']);
  } finally {
    await a.close();
    await b.close();
  }
});

test('counts', async () => {
  const r = await start();
  try {
    const target = formatAddress(kim.identity, K.essay, 'counted');
    for (const who of [kim, lev, max]) assert.equal((await r.publish(record(who, { ...reacting(target, '👍'), at: (clock += 1_000) }))).status, 201);
    const c = await r.count({ where: { kind: K.reaction, 'body.subject': target } });
    assert.deepEqual(c.body, { count: 3 });
    assert.match(c.headers.get('cache-control')!, /max-age=60/);
    // Of authors, and one record of each (08 §5.1).
    for (const who of [kim, kim, lev]) assert.equal((await r.publish(record(who, { at: (clock += 1_000), body: text('counted'), kind: K.statement }))).status, 201);
    const where = { kind: K.statement };
    assert.equal((await r.count({ where })).body.count, 3);
    assert.equal((await r.count({ where, distinct: 'author' })).body.count, 2);
    const { records } = (await r.query({ where, distinct: 'author' })).body as { records: AnkhRecord[] };
    assert.deepEqual(records.map((e) => e.author), [lev.identity, kim.identity]);
    const stream = await r.call(queryTarget('/query', { where, distinct: 'author' }), { headers: { Accept: 'text/event-stream' } });
    assert.deepEqual([stream.status, stream.body.error.code], [400, 'invalid']);
  } finally {
    await r.close();
  }
});

test('compressed responses and request bodies', async () => {
  const r = await start({ people: [kim] });
  try {
    const e = post(kim, 'squeezed');
    const body = zlib.zstdCompressSync(Buffer.from(JSON.stringify(publishRequest(e, testKinds))));
    const res = await r.call('/records', { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'zstd' } });
    assert.equal(res.status, 201);
    const odd = await r.call('/records', { method: 'POST', body: Buffer.from('x'), headers: { 'Content-Encoding': 'compress' } });
    assert.equal(odd.status, 415);
    assert.equal(odd.headers.get('accept-encoding'), 'zstd, br, gzip');
    // fetch asks for compressed responses and decodes them.
    const raw = await fetch(r.base + queryTarget('/query', { where: { kind: { $exists: true } } }), { headers: { 'Accept-Encoding': 'br' } });
    assert.equal(raw.headers.get('content-encoding'), 'br');
    assert.ok(((await raw.json()) as { records: unknown[] }).records.length > 0);
  } finally {
    await r.close();
  }
});

test('authentication: records read only by their readers, answers to authenticated requests kept from shared caches, bad auth refused', async () => {
  const r = await start();
  try {
    const inside = record(lev, { kind: K.mute, slot: 'lfmy66ekqgeio', at: 3, body: { subject: max.identity } });
    assert.equal((await r.publish(inside, lev)).status, 201);
    const q = { where: { kind: K.mute } };
    assert.deepEqual(ids((await r.query(q, { as: lev })).body.records), [inside.id]);
    assert.equal((await r.query(q)).body.error.code, 'auth-required');
    assert.deepEqual((await r.query(q, { as: max })).body.records, []);
    const asLev = await r.query(q, { as: lev });
    assert.match(asLev.headers.get('cache-control')!, /^private/);
    assert.equal((await r.count(q, lev)).body.count, 1);
    const bad = await r.call('/query?' + queryTarget('', q).slice(1), { headers: { Authorization: 'Ankh nope' } });
    assert.equal(bad.status, 401);
    assert.equal(bad.headers.get('www-authenticate'), 'Ankh');
    const elsewhere = authHeader(createAuth({ author: lev.identity, signer: lev.signing(0), url: 'https://elsewhere.example.com/', now: NOW }));
    assert.equal((await r.call(queryTarget('/query', q), { headers: { Authorization: elsewhere } })).status, 401);
  } finally {
    await r.close();
  }
});

test('a relay whose reads need authentication takes key records without it (07 §3.1)', async () => {
  const r = await start({ people: [], config: { auth: { read: true } } });
  try {
    assert.equal((await r.publish(kim.issue(0))).status, 201);
    const q = { where: { kind: K.statement } };
    assert.equal((await r.query(q)).status, 401);
    assert.equal((await r.query(q, { as: kim })).status, 200);
  } finally {
    await r.close();
  }
});

test('rules for records, whose lists of who is let in are kept from the rest; and a query over maxQueryBytes (10 §1)', async () => {
  const publish = [{ where: { kind: SIGNING_KEY_KIND } }, { where: { kind: K.statement, 'body.topics': 'long' }, maxBytes: 300_000 }, { where: { kind: K.statement }, authors: [kim.identity], maxBytes: 4_000, keep: 30 }];
  const r = await start({ people: [kim, lev], config: { publish, auth: { identities: [kim.identity] }, limits: { maxQueryBytes: 1_000 } as never } });
  try {
    const info = await r.call(INFO_PATH, { unchecked: true }); // Its maxQueryBytes is less than one may be.
    assert.deepEqual(info.body.publish, [{ where: { kind: SIGNING_KEY_KIND }, history: 'forever' }, { where: { kind: K.statement, 'body.topics': 'long' }, maxBytes: 300_000, history: 'forever' }, { where: { kind: K.statement }, restricted: true, maxBytes: 4_000, keep: 30, history: 'forever' }]);
    assert.deepEqual(info.body.auth, { work: { hashwx: 0 }, restricted: true });
    assert.ok(!JSON.stringify(info.body).includes(kim.identity));
    const answer = async (e: AnkhRecord) => {
      const { status, body } = await r.publish(e);
      return [status, body.error?.code];
    };
    assert.deepEqual(await answer(post(kim, 'hi')), [201, undefined]);
    assert.deepEqual(await answer(post(lev, 'hi')), [403, 'restricted']);
    assert.deepEqual(await answer(post(kim, 'x'.repeat(4_000))), [413, 'too-large']);
    // A request is read as far as the rule that takes the most.
    const long = (n: number) => record(lev, { at: (clock += 1_000), body: text('€'.repeat(n), { topics: ['long'] }) });
    assert.deepEqual(await answer(long(96_000)), [201, undefined]);
    assert.deepEqual(await answer(long(100_000)), [413, 'too-large']);
    assert.deepEqual(await answer(record(kim, { ...following(lev.identity), at: 1 })), [403, 'refused']);
    const q = { where: { kind: K.statement } };
    assert.equal((await r.query(q, { as: kim })).status, 200);
    assert.deepEqual([(await r.query(q, { as: lev })).status, (await r.query(q, { as: lev })).body.error.code], [403, 'restricted']);
    const many = await r.call('/query', { method: 'POST', body: JSON.stringify({ where: { 'body.topics': { $in: Array.from({ length: 200 }, (_, i) => `topic-${i}`) } } }) });
    assert.deepEqual([many.status, many.body.error.code], [413, 'too-large']);
  } finally {
    await r.close();
  }
});

test('an auth record bound to a request authenticates that one alone, its body included (09 §4)', async () => {
  const r = await start({ people: [kim, lev] });
  try {
    const bound = (...a: Parameters<typeof bindRequest>) => ({ Authorization: authHeader(createAuth({ author: kim.identity, signer: kim.signing(0), url: r.url, now: NOW, request: bindRequest(...a) })) });
    const target = queryTarget('/query', { where: { kind: K.statement } });
    const headers = bound('GET', target);
    assert.equal((await r.call(target, { headers })).status, 200);
    assert.equal((await r.call(target, { headers })).status, 200, 'and again, from the relay\'s cache');
    const other = await r.call(queryTarget('/query', { where: { kind: K.post } }), { headers });
    assert.equal(other.status, 401, 'cached or not, only that request');
    assert.equal(other.headers.get('www-authenticate'), 'Ankh');
    assert.equal((await r.call(target, { headers: bound('GET', target, utf8('x')) })).status, 401);
    const body = JSON.stringify(publishRequest(post(kim, 'bound'), testKinds));
    const swapped = JSON.stringify(publishRequest(post(kim, 'swapped'), testKinds));
    const once = bound('POST', '/records', utf8(body));
    assert.equal((await r.call('/records', { method: 'POST', body: swapped, headers: once })).status, 401);
    assert.equal((await r.query({ where: { author: kim.identity, kind: K.statement } })).body.records.length, 0, 'nothing was published');
    assert.equal((await r.call('/records', { method: 'POST', body, headers: once })).status, 201);
    assert.equal((await r.call('/records', { method: 'POST', body: swapped, headers: once })).status, 401);
  } finally {
    await r.close();
  }
});

test('an auth record that lists operations is for those endpoints alone, from the cache too (09 §8.1)', async () => {
  const r = await start({ people: [kim] });
  try {
    const where = { kind: K.statement };
    const body = JSON.stringify(publishRequest(post(kim, 'scoped'), testKinds));
    const calls = {
      publish: (headers: Record<string, string>) => r.call('/records', { method: 'POST', body, headers }),
      query: (headers: Record<string, string>) => r.call(queryTarget('/query', { where }), { headers }),
      count: (headers: Record<string, string>) => r.call(queryTarget('/count', { where }), { headers }),
      push: (headers: Record<string, string>) => r.call('/push', { headers }),
    };
    const names = Object.keys(calls) as (keyof typeof calls)[];
    for (const allowed of names) {
      const headers = { Authorization: authHeader(createAuth({ author: kim.identity, signer: kim.signing(0), url: r.url, now: NOW, kinds: [RELAY_OPERATIONS[allowed]] })) };
      const refused = async () => {
        for (const name of names.filter((n) => n !== allowed)) {
          const other = await calls[name](headers);
          assert.equal(other.status, 403, `${name} with a token for ${allowed}`);
          assert.equal(other.body.error.code, 'restricted');
        }
      };
      await refused();
      assert.ok((await calls[allowed](headers)).status < 300, allowed);
      await refused();
      const stream = await fetch(r.base + queryTarget('/query', { where }), { headers: { ...headers, Accept: 'text/event-stream' } });
      assert.equal(stream.status, allowed === 'query' ? 200 : 403, `a stream with a token for ${allowed}`);
      await stream.body!.cancel();
    }
  } finally {
    await r.close();
  }
});

test('wraps: by nobody, taken only authenticated, read only by whom they\'re for, kept from shared caches (07 §2, 08 §12, kinds/wrap.md)', async () => {
  const r = await start();
  try {
    const wrap = createNobodyRecord({ kind: WRAP_KIND, published: at(5), body: { to: lev.identity, kind: ROOM_KIND, key: cidOf({ publicKey: 'an encryption key' }), ciphertext: b64u.encode(concat(CIPHERTEXT_TYPE, new Uint8Array(1585))) } });
    const anonymous = await r.publish(wrap);
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.body.error.code, 'auth-required');
    assert.equal(anonymous.headers.get('www-authenticate'), 'Ankh');
    const q = { where: { kind: WRAP_KIND, 'body.to': lev.identity } };
    // The relay doesn't know wraps yet, so it can't tell that they have readers. Once it learns, streams of them that aren't authenticated end (08 §12).
    const early = events(await fetch(r.base + queryTarget('/query', q), { headers: { Accept: 'text/event-stream' } }), (all) => all.some((e) => e.event === 'closed'));
    assert.equal((await r.publish(wrap, max)).status, 201);
    const seen = await early;
    assert.deepEqual(seen.map((e) => e.event), ['live', 'closed']);
    assert.equal((seen[1]!.data as { error: { code: string } }).error.code, 'auth-required');
    const asLev = await r.query(q, { as: lev });
    assert.deepEqual(asLev.body.records, [wrap]);
    assert.match(asLev.headers.get('cache-control')!, /^private/);
    assert.deepEqual((await r.query(q, { as: max })).body.records, []);
    for (const res of [await r.query(q), await r.count(q)]) {
      assert.deepEqual([res.status, res.body.error.code, res.headers.get('www-authenticate')], [401, 'auth-required', 'Ankh']);
    }
    assert.equal((await r.count(q, lev)).body.count, 1);
    // Whom it's to deletes it (04 §5).
    assert.equal((await r.publish(record(lev, { kind: DELETION_KIND, at: 6, body: { ids: [wrap.id] } }))).status, 201);
    assert.deepEqual((await r.query(q, { as: lev })).body.records, []);
    assert.equal((await r.publish(wrap, max)).body.error.code, 'deleted');
  } finally {
    await r.close();
  }
});

test('challenges: work on auth records, a url challenge polled as JSON and finished on its page, more work of each identity made from one address, and idle identities dropped (10 §2, §3)', async () => {
  let now = NOW;
  const port = await freePort();
  const url = `http://127.0.0.1:${port}/`;
  const relay = createRelay(
    { port, url, database: join(dir, `${port}.db`), publish: DEFAULT_RULES, auth: { work: { hashwx: 10 } }, challenges: { perAddress: true, url: true, grant: 3_600, idle: 1_800 } },
    () => now,
  );
  await relay.listen();
  const r = client(relay, url);
  const auth = (who: TestIdentity, hashwx = 0) => ({ Authorization: authHeader(createAuth({ author: who.identity, signer: who.signing(0), url, now, bits: { hashwx } })) });
  try {
    const info = await r.call(INFO_PATH);
    assert.deepEqual(info.body.auth, { work: { hashwx: 10 } });
    // Each identity made from this address costs a bit more than the last.
    assert.equal((await r.publish(kim.issue(0))).status, 201);
    const lev0 = lev.issue(0);
    const levRefused = await r.publish(lev0);
    assert.deepEqual((levRefused.body.error.challenges as Challenge[])[0], { type: 'work', alg: 'hashwx', id: lev0.id, bits: 1 });
    assert.equal((await r.publish(createKeyRecord({ root: lev.root, key: lev.signing(0).key, updated: at(5), bits: { hashwx: 1 } }))).status, 201);
    const q = queryTarget('/query', { where: { kind: K.statement } });
    // An auth record without the work asked.
    const lazy = auth(kim);
    const refused = await r.call(q, { headers: lazy });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.error.code, 'challenge-required');
    const [work, page] = refused.body.error.challenges as [Challenge & { type: 'work' }, Challenge & { type: 'url' }];
    assert.equal(work.type, 'work');
    assert.equal(work.bits, 10);
    assert.equal(page.type, 'url');
    assert.ok(page.url.startsWith(`${r.base}/challenges/`));
    const path = page.url.slice(r.base.length);
    const poll = () => r.call(path, { headers: { Accept: 'application/json' } });
    const pending = await poll();
    assert.deepEqual(pending.body, { status: 'pending', expires: page.expires });
    assert.equal(pending.headers.get('cache-control'), 'no-store');
    assert.equal(pending.headers.get('retry-after'), '2');
    assert.equal(pending.headers.get('access-control-allow-origin'), '*');
    const html = await r.call(path, { headers: { Accept: 'text/html,*/*;q=0.8' } });
    assert.match(html.headers.get('content-type')!, /^text\/html/);
    assert.match(html.body as unknown as string, /<form method="post">/);
    assert.equal((await r.call(path, { method: 'POST' })).status, 200);
    assert.deepEqual((await poll()).body, { status: 'done' });
    const through = await r.call(q, { headers: lazy });
    assert.equal(through.status, 200, 'kim is let through now');
    assert.equal(through.headers.get('ankh-challenge'), null);
    assert.equal((await r.call(q, { headers: auth(lev, 10) })).status, 200, 'lev did the work instead');
    assert.deepEqual((await r.call('/challenges/aaaa', { headers: { Accept: 'application/json' } })).body, { status: 'expired' });
    // Half an hour on, kim hasn't been back and has nothing but a key record here: dropped.
    now += 20 * 60_000;
    assert.equal((await r.call(q, { headers: auth(lev, 10) })).status, 200);
    now += 15 * 60_000;
    assert.deepEqual(relay.dropIdle(), [kim.identity]);
    assert.equal((await r.call(q, { headers: auth(kim, 10) })).body.error.code, 'key-missing');
  } finally {
    await r.close();
  }
});

test('answers offer another url challenge before what let an identity through ends, to it alone (10 §2)', async () => {
  let now = NOW;
  const port = await freePort();
  const url = `http://127.0.0.1:${port}/`;
  const relay = createRelay({ port, url, database: join(dir, `${port}.db`), publish: DEFAULT_RULES, auth: { work: { hashwx: 0 } }, challenges: { url: true, grant: 3_600, early: 600 } }, () => now);
  await relay.listen();
  const r = client(relay, url);
  const auth = (who: TestIdentity) => ({ Authorization: authHeader(createAuth({ author: who.identity, signer: who.signing(0), url, now })) });
  const offered = (x: { headers: Headers }) => x.headers.get('ankh-challenge');
  const where = { where: { kind: K.statement } };
  try {
    for (const who of [kim, lev]) assert.equal((await r.publish(who.issue(0))).status, 201);
    relay.gate.complete(relay.gate.issue(kim.identity).url.split('/').at(-1)!);
    assert.equal(offered(await r.call(queryTarget('/query', where), { headers: auth(kim) })), null);
    now += 55 * 60_000;
    const page = await r.call(queryTarget('/query', where), { headers: auth(kim) });
    assert.equal(page.status, 200);
    const offer = offered(page)!;
    assert.ok(offer.startsWith(`${r.base}/challenges/`));
    assert.match(page.headers.get('cache-control')!, /private/);
    assert.equal(page.headers.get('access-control-expose-headers'), '*');
    assert.equal(offered(await r.call(queryTarget('/count', where), { headers: auth(kim) })), offer);
    const stream = await fetch(r.base + queryTarget('/query', where), { headers: { ...auth(kim), Accept: 'text/event-stream' } });
    assert.equal(offered(stream), offer);
    await stream.body!.cancel();
    assert.equal(offered(await r.publish(kim.issue(0))), offer, 'published without auth, it is the author who is offered it');
    assert.equal(offered(await r.call(queryTarget('/query', where))), null, 'nobody');
    assert.equal(offered(await r.call(queryTarget('/query', where), { headers: auth(lev) })), null, 'someone else');
    assert.equal(offered(await r.call('/query', { method: 'POST', headers: auth(kim), body: '{' })), null, 'refused');
    assert.equal((await r.call(offer.slice(r.base.length), { headers: { Accept: 'application/json' } })).body.status, 'pending');
    await r.call(offer.slice(r.base.length), { method: 'POST' });
    assert.equal(offered(await r.call(queryTarget('/query', where), { headers: auth(kim) })), null);
  } finally {
    await r.close();
  }
});

test('under load every work challenge asks a bit more (10 §4)', async () => {
  const r = await start({ people: [kim], config: { challenges: { busy: 1, maxSurcharge: 4 } } });
  try {
    // A request was in flight since the last check: busy, at a request at once.
    assert.equal(r.relay.checkLoad(), 1);
    const auth = createAuth({ author: kim.identity, signer: kim.signing(0), url: r.url, now: NOW });
    const refused = await r.call(queryTarget('/query', { where: { kind: K.statement } }), { headers: { Authorization: authHeader(auth) } });
    assert.equal(refused.status, 403);
    assert.deepEqual(refused.body.error.challenges, [{ type: 'work', alg: 'hashwx', id: auth.id, bits: 1 }]);
    assert.equal((await r.query({ where: { kind: K.statement } })).status, 200, 'anonymous requests carry no work to ask');
  } finally {
    await r.close();
  }
});

/** Read Server-Sent Events from a response until `until` says stop. */
async function events(res: Response, until: (all: { event: string; data: unknown }[]) => boolean) {
  const all: { event: string; data: unknown }[] = [];
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  while (!until(all)) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let i: number;
    while ((i = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, i);
      buffer = buffer.slice(i + 2);
      if (block.startsWith(':')) continue;
      const e: { event: string; data: unknown } = { event: 'message', data: undefined };
      for (const line of block.split('\n')) {
        const [k, ...v] = line.split(': ');
        if (k === 'event') e.event = v.join(': ');
        if (k === 'data') e.data = JSON.parse(v.join(': '));
      }
      all.push(e);
    }
  }
  await reader.cancel();
  return all;
}

test('subscriptions: a query asked for as a stream, with stored records, live, new ones as they arrive, and joins kept up to date', async () => {
  const r = await start();
  try {
    const first = post(lev, 'before');
    await r.publish(first);
    const follow = record(kim, { ...following(max.identity), at: (clock += 1_000) });
    const q = { where: { kind: K.statement, author: { $in: { $from: { kind: K.follow, author: kim.identity }, $select: 'body.subject' } } } };
    const qLev = { where: { kind: K.statement, author: lev.identity } };
    const ac = new AbortController();
    const stream = { Accept: 'text/event-stream' };
    const res = await fetch(r.base + queryTarget('/query', q), { signal: ac.signal, headers: { ...stream, 'Accept-Encoding': 'gzip' } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/event-stream');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.match(res.headers.get('vary')!, /\bAccept\b/);
    const resLev = await fetch(r.base + queryTarget('/query', qLev), { headers: stream });
    const fromMax = post(max, 'after the follow');
    const flowing = events(res, (all) => all.some((e) => e.event === 'record' && (e.data as AnkhRecord).id === fromMax.id));
    const levFlowing = events(resLev, (all) => all.filter((e) => e.event === 'record').length >= 2);
    // Nothing is followed yet: max's posts don't match until the follow arrives.
    await new Promise((ok) => setTimeout(ok, 50));
    await r.publish(post(max, 'before the follow'));
    await r.publish(follow);
    await r.publish(fromMax);
    const second = post(lev, 'live');
    await r.publish(second);
    const got = await flowing;
    assert.deepEqual(got.map((e) => e.event), ['live', 'record']);
    assert.deepEqual((got[1]!.data as AnkhRecord).id, fromMax.id);
    ac.abort();
    const levGot = await levFlowing;
    assert.deepEqual(levGot.map((e) => e.event), ['record', 'live', 'record']);
    assert.deepEqual(levGot.map((e) => (e.data as AnkhRecord).id).filter(Boolean), [first.id, second.id]);
  } finally {
    await r.close();
  }
});

test('a stream says what was deleted, and sends each stored record at once though compressed (07 §1.3, 08 §10.1)', async () => {
  const r = await start();
  try {
    const [one, two] = [post(lev, 'one'), post(lev, 'two')];
    for (const e of [one, two]) await r.publish(e);
    const target = r.base + queryTarget('/query', { where: { kind: K.statement, author: lev.identity } });
    const flowing = events(await fetch(target, { headers: { Accept: 'text/event-stream' } }), (all) => all.some((e) => e.event === 'gone'));
    await r.publish(record(lev, { kind: DELETION_KIND, body: { ids: [one.id] }, at: (clock += 1_000) }));
    const got = await flowing;
    assert.deepEqual(got.map((e) => [e.event, (e.data as { id?: string }).id]), [['record', two.id], ['record', one.id], ['live', undefined], ['gone', one.id]]);

    // Each flush of gzip ends in these bytes: one after the record that's left, and one after live.
    const bytes = await new Promise<Buffer>((ok, no) => {
      const flushes = (b: Buffer) => b.toString('latin1').split('\0\0\xff\xff').length - 1;
      const req = http.get(target, { headers: { Accept: 'text/event-stream', 'Accept-Encoding': 'gzip' } }, (res) => {
        let all = Buffer.alloc(0);
        res.on('data', (x: Buffer) => {
          all = Buffer.concat([all, x]);
          if (flushes(all) < 2) return;
          ok(all);
          req.destroy();
        });
        res.on('error', () => {});
      });
      req.on('error', no);
    });
    const upTo = bytes.subarray(0, bytes.indexOf(Buffer.from([0, 0, 0xff, 0xff])) + 4);
    const shown = zlib.gunzipSync(upTo, { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString();
    assert.ok(shown.includes(two.id) && !shown.includes('event: live'));
  } finally {
    await r.close();
  }
});

test('a log is followed in the order it arrived, however its records are dated, by streams alone (08 §10)', async () => {
  // It reads fewer records for a page than the stream has to skip.
  const r = await start({ config: { maxRead: { page: 2, set: 1_000 } } });
  try {
    const said = (who: TestIdentity, at: number, content: string) => record(who, { at, body: text(content) });
    const follow = (since: number | undefined) => {
      const where = { kind: K.statement, author: kim.identity, 'meta.bytes': { $gt: 1 }, 'body.topics': { $ne: 'skip' }, ...(since ? { 'meta.seq': { $gt: since } } : {}) };
      const q = { where, sort: { 'meta.seq': 1 }, limit: 3, fields: { id: 1, 'meta.seq': 1 } };
      return fetch(r.base + queryTarget('/query', q), { headers: { Accept: 'text/event-stream' } });
    };
    // Dated backwards, and stored while the clock stands still.
    const early = [900, 800, 700, 600, 500].map((at, i) => said(kim, at, `early ${i}`));
    for (const [i, e] of early.entries()) {
      for (let n = 0; n < 4; n++) await r.publish(record(kim, { at: 1_000 + 10 * i + n, body: text('noise', { topics: ['skip'] }) }));
      await r.publish(e);
    }
    const stored = async (since: number | undefined) => {
      const got = await events(await follow(since), (all) => all.some((e) => e.event === 'live'));
      return got.filter((e) => e.event === 'record').map((e) => e.data as { id: string; meta: { seq: number } });
    };
    // As many as the limit, so there may be more.
    const first = await stored(undefined);
    assert.deepEqual(first.map((e) => e.id), early.slice(0, 3).map((e) => e.id));
    // Fewer, so it goes on with what arrives.
    const late = [said(kim, 400, 'late 1'), said(kim, 300, 'late 2')];
    const flowing = events(await follow(first.at(-1)!.meta.seq), (all) => all.filter((e) => e.event === 'record').length >= 4);
    for (const e of late) await r.publish(e);
    const got = (await flowing).filter((e) => e.event === 'record').map((e) => e.data as { id: string; meta: { seq: number } });
    assert.deepEqual(got.map((e) => e.id), [...early.slice(3), ...late].map((e) => e.id));
    const seqs = [...first, ...got].map((e) => e.meta.seq);
    assert.ok(seqs.every((n, i) => i === 0 || n > seqs[i - 1]!));
    // Read to the end, there is nothing more.
    assert.deepEqual(await stored(seqs.at(-1)), []);
  } finally {
    await r.close();
  }
});

test('a subscription to the slots of keys brings their new versions, revocations among them (07 §3)', async () => {
  const r = await start();
  try {
    const q = { where: { kind: SIGNING_KEY_KIND, slot: { $in: [kim.issue(0).slot, lev.issue(0).slot].sort() } } };
    const res = await fetch(r.base + queryTarget('/query', q), { headers: { Accept: 'text/event-stream' } });
    const revoked = lev.issue(0, { at: 500, edits: lev.issue(0), revoked: 'compromised' });
    const flowing = events(res, (all) => all.some((e) => (e.data as AnkhRecord).id === revoked.id));
    await new Promise((ok) => setTimeout(ok, 50));
    await r.publish(revoked);
    const got = (await flowing).map((e) => [e.event, (e.data as AnkhRecord).id]);
    assert.deepEqual(new Set(got.slice(0, 2).map(([, id]) => id)), new Set([kim.issue(0).id, lev.issue(0).id]));
    assert.deepEqual(got.slice(2), [['live', undefined], ['record', revoked.id]]);
  } finally {
    await r.close();
  }
});

test('include: a page and a stream with the profiles and keys of their authors (08 §9, §10)', async () => {
  const r = await start({ config: { limits: { maxSubqueryValues: 6 } as never } });
  try {
    const profile = (who: TestIdentity, name: string) => record(who, { kind: PROFILE_KIND, slot: '', at: (clock += 1_000), body: { name } });
    const first = post(lev, 'before');
    const levs = profile(lev, 'Lev');
    await r.publish(first);
    await r.publish(levs);
    const include = [
      { where: { kind: PROFILE_KIND, slot: '', author: { $in: { $select: 'author' } } } },
      { where: { kind: SIGNING_KEY_KIND, slot: { $in: { $select: 'key' } } } },
    ];
    const q = { where: { kind: K.statement }, include };
    const page = await r.query(q);
    assert.deepEqual(ids(page.body.records), [first.id]);
    assert.deepEqual(ids(page.body.included as AnkhRecord[]), [levs.id, lev.issue(0).id]);
    assert.equal((await r.count(q)).status, 400);
    // What it includes may change, though a record by id doesn't.
    const byId = await r.query({ where: { id: first.id }, versions: 'all', include });
    assert.match(byId.headers.get('cache-control')!, /max-age=2,/);

    const res = await fetch(r.base + queryTarget('/query', q), { headers: { Accept: 'text/event-stream' } });
    const revoked = lev.issue(0, { at: 500, edits: lev.issue(0), revoked: 'compromised' });
    const [fromKim, fromMax, kims] = [post(kim, 'live'), post(max, 'more than it remembers'), profile(kim, 'Kim')];
    // It ends by itself once it has too much to remember, without closed.
    const flowing = events(res, () => false);
    await new Promise((ok) => setTimeout(ok, 50));
    for (const e of [fromKim, kims, revoked, fromMax]) await r.publish(e);
    const got = await flowing;
    assert.deepEqual(got.map((e) => [e.event, (e.data as AnkhRecord).id]), [
      ['included', levs.id],
      ['included', lev.issue(0).id],
      ['record', first.id],
      ['live', undefined],
      ['included', kim.issue(0).id],
      ['record', fromKim.id],
      ['included', kims.id],
      ['included', revoked.id],
      ['included', max.issue(0).id],
      ['record', fromMax.id],
    ]);
  } finally {
    await r.close();
  }
});

test('a rollback goes on after its answer, and after a restart, and streams hear of it (01 §8.1)', async () => {
  const database = join(dir, 'rollback.db');
  const r = await start({ database });
  // It learns the kind from this one.
  await r.publish(post(kim, 'by someone else'));
  // The clock stands still, so what was received before the theft is said to have been.
  const said = Array.from({ length: 250 }, (_, i) => post(lev, `said ${i}`));
  for (const e of said) assert.equal(r.relay.store.publish(e).ok, true);
  r.relay.store.backend.transaction(() => (r.relay.store.backend as SqliteBackend).db.exec("UPDATE records SET received = '2025-12-07T00:00:00.000Z'"));
  const deletions = said.map((e) => record(lev, { kind: DELETION_KIND, at: (clock += 1_000), body: { ids: [e.id] } }));
  for (const e of deletions) assert.equal(r.relay.store.publish(e).ok, true);
  assert.equal((await r.count({ where: { kind: K.statement } })).body.count, 1);

  const res = await fetch(r.base + queryTarget('/query', { where: { kind: K.statement }, limit: 0 }), { headers: { Accept: 'text/event-stream' } });
  const flowing = events(res, (all) => all.filter((e) => e.event === 'record').length === said.length);
  await new Promise((ok) => setTimeout(ok, 50));
  const revoked = (since: number, at: number) => lev.issue(0, { at, edits: lev.issue(0), revoked: 'compromised', since });
  await r.publish(revoked(1_000, 500));
  assert.deepEqual(new Set((await flowing).filter((e) => e.event === 'record').map((e) => (e.data as AnkhRecord).id)), new Set(said.map((e) => e.id)));
  while (!r.relay.store.settled) await new Promise((ok) => setTimeout(ok, 10));
  const again = await r.call('/records', { method: 'POST', body: JSON.stringify(publishRequest(revoked(2_000, 600), testKinds)) });
  assert.deepEqual([again.status, again.headers.get('retry-after')], [429, '60']);
  // As if it had stopped in the middle.
  const { backend } = r.relay.store;
  for (const e of said) backend.bin(e.id, NOW, true, []);
  backend.setRollback({ author: lev.identity, key: lev.issue(0).slot!, after: 0, upto: 0 });
  await r.close();
  const later = await start({ database, people: [] });
  try {
    while (!later.relay.store.settled) await new Promise((ok) => setTimeout(ok, 10));
    assert.equal((await later.count({ where: { kind: K.statement } })).body.count, said.length + 1);
  } finally {
    await later.close();
  }
});

test('the database keeps records, kinds and deletions across restarts', async () => {
  const database = join(dir, 'kept.db');
  const r = await start({ database });
  const e = post(kim, 'kept');
  const gone = post(kim, 'gone');
  await r.publish(e);
  await r.publish(gone);
  await r.publish(record(kim, { kind: DELETION_KIND, at: (clock += 1_000), body: { ids: [gone.id] } }));
  await r.close();
  const again = await start({ database, people: [] });
  try {
    assert.deepEqual(ids((await again.query({ where: { kind: K.statement, author: kim.identity } })).body.records), [e.id]);
    assert.equal((await again.publish(gone)).body.error.code, 'deleted');
    // Kinds learned from their definitions are still known, and served: a new record of one is taken.
    assert.equal((await again.call(`/files/${K.statement}`)).status, 200);
    assert.equal((await again.publish(post(kim, 'still known'))).status, 201);
  } finally {
    await again.close();
  }
});

test('a relay doesn\'t start with a limit under the least (10 §1.2)', () => {
  const file = join(dir, 'config.json');
  const load = (limits: object) => {
    writeFileSync(file, JSON.stringify({ limits }));
    return loadConfig(['--config', file], {});
  };
  assert.equal(load({ maxLimit: 100 }).limits.maxLimit, 100);
  for (const maxLimit of [99, 100.5, '100', null]) assert.throws(() => load({ maxLimit }), /maxLimit is at least 100/);
});

test('a relay beside a Nostr relay says so, and that what is at its URL goes by Accept (07 §5.2)', async () => {
  const file = join(dir, 'config.json');
  const load = (nostr: unknown) => {
    writeFileSync(file, JSON.stringify({ nostr }));
    return loadConfig(['--config', file], {});
  };
  for (const wrong of [true, null, 'wss://relay.example.com/']) assert.throws(() => load(wrong), /nostr is an object/);
  const r = await start({ people: [], config: { nostr: load({}).nostr! } });
  try {
    assert.deepEqual(readInfo((await r.call(INFO_PATH)).body).nostr, {});
    const page = await fetch(r.base);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('vary'), 'Accept');
  } finally {
    await r.close();
  }
});

test('a relay doesn\'t start with work that it can\'t check (02 §7)', () => {
  const file = join(dir, 'config.json');
  const load = (config: object) => {
    writeFileSync(file, JSON.stringify(config));
    return loadConfig(['--config', file], {});
  };
  assert.deepEqual(load({ auth: { work: { hashwx: 4 } } }).auth.work, { hashwx: 4 });
  for (const work of [8, {}, { hashwx: -1 }]) {
    assert.throws(() => load({ auth: { work } }), /work is an object of bits, by algorithm/);
    assert.throws(() => load({ publish: [{ where: {}, work }] }), /work is an object of bits, by algorithm/);
  }
  for (const c of [{ auth: { work: { later: 8 } } }, { publish: [{ where: {}, work: { hashwx: 8, later: 8 } }] }]) assert.throws(() => load(c), /this relay has no algorithm later: it has hashwx/);
});

test('a proof of work that the relay can\'t check is sent to nobody (02 §7)', async () => {
  const r = await start();
  try {
    const where = { kind: K.statement };
    const stream = await fetch(r.base + queryTarget('/query', { where }), { headers: { Accept: 'text/event-stream' } });
    const seen = events(stream, (all) => all.some((e) => e.event === 'record'));
    const e = post(kim, 'worked on', { work: { hashwx: 7 } });
    assert.equal((await r.publish({ ...e, work: { later: 'proof', hashwx: 7 } })).status, 201);
    assert.deepEqual((await seen).find((x) => x.event === 'record')!.data, e);
    assert.deepEqual((await r.query({ where })).body.records, [e]);
  } finally {
    await r.close();
  }
});

test('by default it asks 8 bits of work, of records and of requests, whatever else auth has; and says so (10 §1)', async () => {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}/`;
  const relay = createRelay({ port, url, database: ':memory:', auth: { read: true } }, () => NOW);
  await relay.listen();
  const r = client(relay, url);
  try {
    const info = readInfo((await r.call(INFO_PATH)).body);
    assert.deepEqual(info.auth, { work: { hashwx: 8 }, read: true });
    assert.deepEqual(info.publish.map((rule) => rule.work), [{ hashwx: 8 }]);
    const signer = kim.signing(0);
    /** One with the work asked, and one without. */
    const both = (make: (o: { n: number; bits?: Bits }) => AnkhRecord): [AnkhRecord, AnkhRecord] => [make({ n: 0, bits: { hashwx: 8 } }), make({ n: 0 })];
    const [key, lazyKey] = both(({ n, bits }) => createKeyRecord({ root: kim.root, key: signer.key, updated: at(n), bits }));
    const [worked, lazy] = both(({ bits }) => post(kim, 'hello', { bits }));
    const refused = await r.publish(lazyKey);
    assert.deepEqual([refused.status, refused.body], [403, { error: { code: 'challenge-required', message: 'this relay asks for 8 bits of work by hashwx', challenges: [{ type: 'work', alg: 'hashwx', id: lazyKey.id, bits: 8 }] } }]);
    assert.equal((await r.publish(key)).status, 201);
    assert.equal((await r.publish(lazy)).body.error.code, 'challenge-required');
    assert.equal((await r.publish(worked)).status, 201);
    const [auth, lazyAuth] = both(({ n, bits }) => createAuth({ author: kim.identity, signer, url, now: NOW + n, bits }));
    const ask = (e: AnkhRecord) => r.call(queryTarget('/query', { where: { kind: K.statement } }), { headers: { Authorization: authHeader(e) } });
    assert.equal((await ask(lazyAuth)).body.error.code, 'challenge-required');
    assert.deepEqual(ids((await ask(auth)).body.records), [worked.id]);
  } finally {
    await r.close();
  }
});

// The relay over HTTP (05), on SQLite.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import * as zlib from 'node:zlib';
import { AUTH_KIND, authHeader, b32, b64u, createNobodyRecord, WRAP_KIND, canonical, createAuth, createKeyRecord, workOf, type Challenge, definitionBytes, DELETION_KIND, rawCid, cidFromHash, cidOf, formatAddress, H, hllDecode, hllEstimate, kindOf, MEMBER_KIND, MESSAGE_KIND, percentEncode, queryTarget, SPACE_KIND, STANDARD_DEFINITIONS, utf8, type AnkhRecord, type Definition } from '../../ref/src/index.ts';
import { at, DEFINITIONS, K, makeIdentity, record, T0, text, type TestIdentity } from '../../ref/test/helpers.ts';
import { createRelay, type Relay } from '../src/server.ts';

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

/** A relay on a free port, with a database of its own unless given one, holding the people's keys and the test kinds. */
async function start(o: { database?: string; people?: TestIdentity[]; config?: Parameters<typeof createRelay>[0] } = {}) {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const relay = createRelay({ port, url, database: o.database ?? join(dir, `${port}.db`), ...o.config }, () => NOW);
  await relay.listen();
  const r = client(relay, url);
  for (const p of o.people ?? [kim, lev, max]) await r.publish(p.issue(0));
  for (const d of Object.values(DEFINITIONS)) await r.define(d);
  return r;
}

function client(relay: Relay, url: string) {
  const call = async (path: string, init: RequestInit & { as?: TestIdentity } = {}) => {
    const headers = new Headers(init.headers);
    if (init.as) headers.set('Authorization', authHeader(createAuth({ author: init.as.identity, signer: init.as.signing(0), relay: url, now: NOW })));
    const res = await fetch(url + path, { ...init, headers });
    const body = res.status !== 304 && res.headers.get('content-type')?.startsWith('application/json') ? await res.json() : await res.text();
    return { status: res.status, headers: res.headers, body: body as Record<string, unknown> & { records: AnkhRecord[] } };
  };
  return {
    relay,
    url,
    call,
    publish: (e: AnkhRecord, as?: TestIdentity) => call('/records', { method: 'POST', body: JSON.stringify(e), headers: { 'Content-Type': 'application/json' }, as }),
    /** Give the relay a kind's definition (05 §6). */
    define: (d: Definition, as?: TestIdentity) => call(`/kinds/${kindOf(d)}`, { method: 'PUT', body: Buffer.from(definitionBytes(d)), headers: { 'Content-Type': 'application/json' }, as }),
    /** Put bytes at a CID (05 §6.2). */
    put: (cid: string, bytes: Uint8Array) => call(`/kinds/${cid}`, { method: 'PUT', body: Buffer.from(bytes), headers: { 'Content-Type': 'application/json' } }),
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
    const info = await r.call('/info');
    assert.equal(info.status, 200);
    assert.equal(info.headers.get('access-control-allow-origin'), '*');
    assert.equal(info.body.countHll, true);
    assert.ok((info.body.members as string[]).includes('space'));
    assert.deepEqual(info.body.accept, { did: ['key'], root: ['slhdsa-sha2-128s-pub'], alg: ['falcon-512-pub'], cid: ['raw/sha2-256'] });
    const pre = await r.call('/query', { method: 'OPTIONS' });
    assert.equal(pre.status, 204);
    assert.match(pre.headers.get('access-control-allow-headers')!, /Authorization/);
    assert.equal(pre.headers.get('access-control-allow-methods'), 'GET, POST, PUT');
    assert.equal((await r.call('/nothing')).status, 404);
    // A subscription is a query asked for as a stream, with no endpoint of its own (05 §2.5).
    assert.equal((await r.call(queryTarget('/subscribe', { where: {} }))).status, 404);
    const wrong = await r.call('/records');
    assert.equal(wrong.status, 405);
    assert.equal(wrong.body.error, 'invalid');
  } finally {
    await r.close();
  }
});

test('publishing: 201 with the record\'s query in Location, 200 for a duplicate, 409 for a missing kind, and the record by id cached long', async () => {
  const r = await start({ people: [kim] });
  try {
    const e = post(kim, 'hello');
    const created = await r.publish(e);
    assert.equal(created.status, 201);
    assert.deepEqual(created.body, { id: e.id });
    const location = created.headers.get('location')!;
    assert.equal(location, r.url + queryTarget('/query', { versions: 'all', where: { id: e.id } }));
    assert.equal((await r.publish(e)).body.duplicate, true);
    const byId = await r.call(location.slice(r.url.length));
    assert.deepEqual(ids(byId.body.records), [e.id]);
    assert.match(byId.headers.get('cache-control')!, /public, max-age=31536000/);
    const again = await r.call(location.slice(r.url.length), { headers: { 'If-None-Match': byId.headers.get('etag')! } });
    assert.equal(again.status, 304);
    const unknown = await r.publish(record(lev, { body: text('who?') }));
    assert.equal(unknown.status, 409);
    assert.equal(unknown.body.error, 'key-missing');
  } finally {
    await r.close();
  }
});

test('definitions at /kinds/: kind-missing, PUT the bytes, then the kind is taken and its definition served, cached for good', async () => {
  const r = await start({ people: [kim] });
  try {
    const poll: Definition = { name: 'poll', storage: 'regular', fields: { question: { type: 'string', max: 280, index: ['text'] } } };
    const kind = kindOf(poll);
    const ask = record(kim, { kind, at: (clock += 1_000), body: { question: 'Tea or coffee?' } });
    const missing = await r.publish(ask);
    assert.deepEqual([missing.status, missing.body.error, missing.body.kind], [409, 'kind-missing', kind]);
    assert.equal((await r.call(`/kinds/${kind}`)).status, 404);

    const put = await r.define(poll);
    assert.deepEqual([put.status, put.body], [201, { cid: kind }]);
    assert.equal(put.headers.get('location'), `${r.url}/kinds/${kind}`);
    assert.deepEqual([(await r.define(poll)).status, (await r.define(poll)).body], [200, { cid: kind, duplicate: true }]);
    assert.equal((await r.publish(ask)).status, 201);

    // GET answers the exact bytes the CID names, cached for good.
    const res = await fetch(`${r.url}/kinds/${kind}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/json');
    assert.equal(res.headers.get('cache-control'), 'public, max-age=29030400, immutable');
    assert.equal(res.headers.get('etag'), `"${kind}"`);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(bytes, definitionBytes(poll));
    assert.equal(cidOf(JSON.parse(new TextDecoder().decode(bytes))), kind);
    assert.equal((await r.call(`/kinds/${kind}`, { headers: { 'If-None-Match': `"${kind}"` } })).status, 304);
    // Every kind 04 §7 lists is served too.
    for (const d of Object.values(STANDARD_DEFINITIONS)) assert.deepEqual(new Uint8Array(await (await fetch(`${r.url}/kinds/${kindOf(d)}`)).arrayBuffer()), definitionBytes(d));

    // What isn't a definition, or isn't what the CID names, is refused.
    const wrong = await r.put(K.note, definitionBytes(poll));
    assert.deepEqual([wrong.status, wrong.body.error, wrong.body.message], [400, 'invalid', 'the bytes don\'t hash to the CID']);
    const raw = utf8('hello');
    const other = await r.put(rawCid(raw), raw);
    assert.deepEqual([other.status, other.body.error, other.body.message], [400, 'invalid', 'the bytes aren\'t JSON']);
    // A CID of the json codec is one this version doesn't support, though it names the same bytes.
    const json = `b${b32.encode(new Uint8Array([0x01, 0x80, 0x04, 0x12, 0x20, ...H(definitionBytes(poll))]))}`;
    assert.deepEqual([(await r.put(json, definitionBytes(poll))).status], [422]);
    // The same definition written another way, at the CID of those bytes: no kind's.
    const indented = utf8(JSON.stringify(poll, null, 2));
    const loose = await r.put(cidFromHash(H(indented)), indented);
    assert.deepEqual([loose.status, loose.body.error, loose.body.message], [400, 'invalid', 'the bytes aren\'t the definition\'s canonical form']);
    // The path says the bytes are a definition, so the Content-Type isn't checked.
    assert.equal((await r.call(`/kinds/${kind}`, { method: 'PUT', body: Buffer.from(definitionBytes(poll)) })).status, 200);
    // One URL for each kind: nothing in the query string, and nothing under it.
    assert.deepEqual([(await r.call(`/kinds/${kind}?format=raw`)).status, (await r.call(`/kinds/${kind}?format=raw`)).body.error], [400, 'invalid']);
    assert.deepEqual([(await r.call('/kinds/nope')).status, (await r.call('/kinds/nope')).body.error], [400, 'invalid']);
    assert.deepEqual([(await r.call(`/kinds/${kind}/fields`)).status, (await r.call(`/kinds/${kind}/fields`)).body.error], [404, 'not-found']);
    assert.equal((await r.call(`/ipfs/${kind}`)).status, 404);
    assert.equal((await r.call(`/kinds/${kind}`, { method: 'POST' })).status, 405);
    assert.match((await r.call(`/kinds/${kind}`, { method: 'OPTIONS' })).headers.get('access-control-allow-methods')!, /PUT/);
  } finally {
    await r.close();
  }
});

test('a relay may take definitions only from authenticated requests', async () => {
  const r = await start({ people: [kim], config: { limits: { definitionAuthRequired: true } as never } });
  try {
    const poll: Definition = { name: 'poll', storage: 'regular', fields: { question: { type: 'string' } } };
    const anonymous = await r.define(poll);
    assert.deepEqual([anonymous.status, anonymous.body.error, anonymous.headers.get('www-authenticate')], [401, 'auth-required', 'Ankh']);
    assert.equal((await r.define(poll, kim)).status, 201);
    // Reading needs nothing.
    assert.equal((await r.call(`/kinds/${kindOf(poll)}`)).status, 200);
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
    // The same URL answers JSON or a stream by Accept, so caches are told it varies (05 §1.5).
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

test('counts, with HyperLogLog registers', async () => {
  const r = await start();
  try {
    const target = formatAddress(kim.identity, K.article, 'counted');
    for (const who of [kim, lev, max]) assert.equal((await r.publish(record(who, { kind: K.reaction, slot: target, at: (clock += 1_000), body: { content: '+' } }))).status, 201);
    const c = await r.count({ where: { kind: K.reaction, slot: target } });
    assert.equal(c.body.count, 3);
    assert.equal(hllEstimate(hllDecode(c.body.hll)), 3);
    assert.match(c.headers.get('cache-control')!, /max-age=60/);
  } finally {
    await r.close();
  }
});

test('compressed responses and request bodies', async () => {
  const r = await start({ people: [kim] });
  try {
    const e = post(kim, 'squeezed');
    const body = zlib.zstdCompressSync(Buffer.from(JSON.stringify(e)));
    const res = await r.call('/records', { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'zstd' } });
    assert.equal(res.status, 201);
    const odd = await r.call('/records', { method: 'POST', body: Buffer.from('x'), headers: { 'Content-Encoding': 'compress' } });
    assert.equal(odd.status, 415);
    // fetch asks for compressed responses and decodes them.
    const raw = await fetch(r.url + queryTarget('/query', { where: { kind: { $exists: true } } }), { headers: { 'Accept-Encoding': 'br' } });
    assert.equal(raw.headers.get('content-encoding'), 'br');
    assert.ok(((await raw.json()) as { records: unknown[] }).records.length > 0);
  } finally {
    await r.close();
  }
});

test('authentication: spaces read only by members, answers to authenticated requests kept from shared caches, bad auth refused', async () => {
  const r = await start();
  try {
    const SLOT = 'club';
    const SPACE = formatAddress(kim.identity, SPACE_KIND, SLOT);
    assert.equal((await r.publish(record(kim, { kind: SPACE_KIND, slot: SLOT, space: SPACE, at: 1, body: { relays: [r.url] } }))).status, 201);
    assert.equal((await r.publish(record(kim, { kind: MEMBER_KIND, slot: lev.identity, space: SPACE, at: 2, body: { role: 'writer' } }), kim)).status, 201);
    const inside = record(lev, { kind: K.post, slot: 'lfmy66ekqgeio', space: SPACE, at: 3, body: text('members only') });
    assert.equal((await r.publish(inside)).body.error, 'space-missing', 'anonymously, the space is hidden');
    assert.equal((await r.publish(inside, lev)).status, 201);
    const q = { where: { space: SPACE, kind: K.post } };
    assert.deepEqual(ids((await r.query(q, { as: lev })).body.records), [inside.id]);
    assert.deepEqual((await r.query(q)).body.records, []);
    assert.deepEqual((await r.query(q, { as: max })).body.records, []);
    const asLev = await r.query(q, { as: lev });
    assert.match(asLev.headers.get('cache-control')!, /^private/);
    assert.equal((await r.count(q, lev)).body.count, 1);
    const bad = await r.call('/query?' + queryTarget('', q).slice(1), { headers: { Authorization: 'Ankh nope' } });
    assert.equal(bad.status, 401);
    assert.equal(bad.headers.get('www-authenticate'), 'Ankh');
    const elsewhere = authHeader(createAuth({ author: lev.identity, signer: lev.signing(0), relay: 'https://elsewhere.example.com', now: NOW }));
    assert.equal((await r.call(queryTarget('/query', q), { headers: { Authorization: elsewhere } })).status, 401);
  } finally {
    await r.close();
  }
});

test('wraps: by nobody, taken only authenticated, read only by whom they\'re for, kept from shared caches (05 §2.1, §2.8, 06 §3)', async () => {
  const r = await start();
  try {
    const wrap = createNobodyRecord({ kind: WRAP_KIND, published: at(5), body: { to: lev.identity, kind: MESSAGE_KIND, key: cidOf({ publicKey: 'an encryption key' }), ciphertext: b64u.encode(H(utf8('sealed'))) } });
    const anonymous = await r.publish(wrap);
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.body.error, 'auth-required');
    assert.equal(anonymous.headers.get('www-authenticate'), 'Ankh');
    assert.equal((await r.publish(wrap, max)).status, 201);
    const q = { where: { kind: WRAP_KIND, 'body.to': lev.identity } };
    const asLev = await r.query(q, { as: lev });
    assert.deepEqual(asLev.body.records, [wrap]);
    assert.match(asLev.headers.get('cache-control')!, /^private/);
    assert.deepEqual((await r.query(q, { as: max })).body.records, []);
    assert.deepEqual((await r.query(q)).body.records, []);
    assert.equal((await r.count(q, lev)).body.count, 1);
    assert.equal((await r.count(q)).body.count, 0);
    // Whom it's to deletes it (04 §6).
    assert.equal((await r.publish(record(lev, { kind: DELETION_KIND, at: 6, body: { ids: [wrap.id] } }))).status, 201);
    assert.deepEqual((await r.query(q, { as: lev })).body.records, []);
    assert.equal((await r.publish(wrap, max)).body.error, 'deleted');
  } finally {
    await r.close();
  }
});

test('challenges: work on auth records, a url challenge polled as JSON and finished on its page, more work of each identity made from one address, and idle identities dropped (05 §4.1, §4.2)', async () => {
  let now = NOW;
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const relay = createRelay(
    { port, url, database: join(dir, `${port}.db`), work: { kinds: { [AUTH_KIND]: 10 } }, challenges: { perAddress: true, url: true, grant: 3_600, idle: 1_800 } },
    () => now,
  );
  await relay.listen();
  const r = client(relay, url);
  const auth = (who: TestIdentity, work?: number) => ({ Authorization: authHeader(createAuth({ author: who.identity, signer: who.signing(0), relay: url, now, work })) });
  try {
    const info = await r.call('/info');
    assert.deepEqual(info.body.challenges, ['work', 'url']);
    // Each identity made from this address costs a bit more than the last.
    assert.equal((await r.publish(kim.issue(0))).status, 201);
    const lev0 = lev.issue(0);
    const levRefused = await r.publish(lev0);
    if (workOf(lev0.id) < 1) assert.deepEqual((levRefused.body.challenges as Challenge[])[0], { type: 'work', id: lev0.id, bits: 1 });
    assert.equal((await r.publish(createKeyRecord({ root: lev.root, key: lev.signing(0).key, updated: at(5), work: 1 }))).status, 201);
    for (const d of Object.values(DEFINITIONS)) await r.define(d);
    const q = queryTarget('/query', { where: { kind: K.statement } });
    // An auth record without the work asked.
    let lazy = auth(kim);
    for (let n = 1; workOf(JSON.parse(Buffer.from(lazy.Authorization.slice(5), 'base64url').toString()).id) >= 10; n++) {
      now += 1;
      lazy = auth(kim);
    }
    const refused = await r.call(q, { headers: lazy });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.error, 'challenge-required');
    const [work, page] = refused.body.challenges as [Challenge & { type: 'work' }, Challenge & { type: 'url' }];
    assert.equal(work.type, 'work');
    assert.equal(work.bits, 10);
    assert.equal(page.type, 'url');
    assert.ok(page.url.startsWith(`${url}/challenges/`));
    const path = page.url.slice(url.length);
    const poll = () => r.call(path, { headers: { Accept: 'application/json' } });
    const pending = await poll();
    assert.deepEqual(pending.body, { status: 'pending' });
    assert.equal(pending.headers.get('cache-control'), 'no-store');
    assert.equal(pending.headers.get('retry-after'), '2');
    assert.equal(pending.headers.get('access-control-allow-origin'), '*');
    const html = await r.call(path, { headers: { Accept: 'text/html,*/*;q=0.8' } });
    assert.match(html.headers.get('content-type')!, /^text\/html/);
    assert.match(html.body as unknown as string, /<form method="post">/);
    assert.equal((await r.call(path, { method: 'POST' })).status, 200);
    assert.deepEqual((await poll()).body, { status: 'done' });
    assert.equal((await r.call(q, { headers: lazy })).status, 200, 'kim is let through now');
    assert.equal((await r.call(q, { headers: auth(lev, 10) })).status, 200, 'lev did the work instead');
    assert.deepEqual((await r.call('/challenges/aaaa', { headers: { Accept: 'application/json' } })).body, { status: 'expired' });
    // Half an hour on, kim hasn't been back and has nothing but a key record here: dropped.
    now += 20 * 60_000;
    assert.equal((await r.call(q, { headers: auth(lev, 10) })).status, 200);
    now += 15 * 60_000;
    assert.deepEqual(relay.dropIdle(), [kim.identity]);
    assert.equal((await r.call(q, { headers: auth(kim, 10) })).body.error, 'key-missing');
  } finally {
    await r.close();
  }
});

test('under load every work challenge asks a bit more (05 §4.3)', async () => {
  const r = await start({ people: [kim], config: { challenges: { busy: 1, maxSurcharge: 4 } } });
  try {
    assert.deepEqual((await r.call('/info')).body.challenges, ['work']);
    // A request was in flight since the last check: busy, at a request at once.
    assert.equal(r.relay.checkLoad(), 1);
    let auth = createAuth({ author: kim.identity, signer: kim.signing(0), relay: r.url, now: NOW });
    for (let lifetime = 599_000; workOf(auth.id) >= 1; lifetime -= 1_000) auth = createAuth({ author: kim.identity, signer: kim.signing(0), relay: r.url, now: NOW, lifetime });
    const refused = await r.call(queryTarget('/query', { where: { kind: K.statement } }), { headers: { Authorization: authHeader(auth) } });
    assert.equal(refused.status, 403);
    assert.deepEqual(refused.body.challenges, [{ type: 'work', id: auth.id, bits: 1 }]);
    assert.equal((await r.query({ where: { kind: K.statement } })).status, 200, 'anonymous requests carry no work to ask');
  } finally {
    await r.close();
  }
});

/** Read Server-Sent Events from a response until `until` says stop. */
async function events(res: Response, until: (all: { event: string; id?: string; data: unknown }[]) => boolean) {
  const all: { event: string; id?: string; data: unknown }[] = [];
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
      const e: { event: string; id?: string; data: unknown } = { event: 'message', data: undefined };
      for (const line of block.split('\n')) {
        const [k, ...v] = line.split(': ');
        if (k === 'event') e.event = v.join(': ');
        if (k === 'id') e.id = v.join(': ');
        if (k === 'data') e.data = JSON.parse(v.join(': '));
      }
      all.push(e);
    }
  }
  await reader.cancel();
  return all;
}

test('subscriptions: a query asked for as a stream, with stored records, live, new ones as they arrive, joins kept up to date, and resuming', async () => {
  const r = await start();
  try {
    const first = post(lev, 'before');
    await r.publish(first);
    const follow = record(kim, { kind: K.follow, slot: max.identity, at: (clock += 1_000), body: {} });
    const q = { where: { kind: K.statement, author: { $in: { $from: { kind: K.follow, author: kim.identity }, $select: 'slot' } } } };
    const qLev = { where: { kind: K.statement, author: lev.identity } };
    const ac = new AbortController();
    const stream = { Accept: 'text/event-stream' };
    const res = await fetch(r.url + queryTarget('/query', q), { signal: ac.signal, headers: { ...stream, 'Accept-Encoding': 'gzip' } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/event-stream');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.match(res.headers.get('vary')!, /\bAccept\b/);
    const resLev = await fetch(r.url + queryTarget('/query', qLev), { headers: stream });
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
    // Resuming after the stored record: only what arrived since, then live.
    const third = post(lev, 'while away');
    await r.publish(third);
    const resumed = await fetch(r.url + queryTarget('/query', qLev), { headers: { ...stream, 'Last-Event-ID': levGot[0]!.id! } });
    const back = await events(resumed, (all) => all.some((e) => e.event === 'live'));
    assert.deepEqual(back.filter((e) => e.event === 'record').map((e) => (e.data as AnkhRecord).id), [second.id, third.id]);
  } finally {
    await r.close();
  }
});

test('keys: a page brings the key records of its records, and a stream sends each key before the first record it signed, and its new versions (05 §2.5, §3)', async () => {
  const r = await start();
  try {
    const first = post(lev, 'before');
    await r.publish(first);
    const q = { where: { kind: K.statement, author: { $in: [kim.identity, lev.identity] } }, keys: true };
    const page = await r.query(q);
    assert.deepEqual(ids(page.body.records), [first.id]);
    assert.deepEqual(ids(page.body.keys as AnkhRecord[]), [lev.issue(0).id]);
    assert.equal((await r.query({ where: q.where })).body.keys, undefined, 'none unless asked');
    assert.equal((await r.query({ ...q, fields: { sig: 0 } })).status, 400);
    assert.equal((await r.count(q)).status, 400);

    const res = await fetch(r.url + queryTarget('/query', q), { headers: { Accept: 'text/event-stream' } });
    const fromKim = post(kim, 'live, with a key not sent yet');
    const again = post(lev, 'live, with a key already sent');
    const renewed = lev.issue(0, { at: 500, prev: lev.issue(0), name: 'Lev\'s laptop' });
    const flowing = events(res, (all) => all.some((e) => e.event === 'key' && (e.data as AnkhRecord).id === renewed.id));
    await new Promise((ok) => setTimeout(ok, 50));
    await r.publish(fromKim);
    await r.publish(again);
    await r.publish(renewed);
    const got = (await flowing).map((e) => [e.event, (e.data as AnkhRecord).id]);
    assert.deepEqual(got, [
      ['key', lev.issue(0).id],
      ['record', first.id],
      ['live', undefined],
      ['key', kim.issue(0).id],
      ['record', fromKim.id],
      ['record', again.id],
      ['key', renewed.id],
    ]);
  } finally {
    await r.close();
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
    assert.equal((await again.publish(gone)).body.error, 'deleted');
    // Kinds learned from their definitions are still known, and served: a new record of one is taken.
    assert.equal((await again.call(`/kinds/${K.statement}`)).status, 200);
    assert.equal((await again.publish(post(kim, 'still known'))).status, 201);
  } finally {
    await again.close();
  }
});

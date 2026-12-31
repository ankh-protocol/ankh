// Push notifications (13) over HTTP: registering, listing and removing, and what a push service gets.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import {
  atRelay,
  CIPHERTEXT_TYPE,
  concat,
  authHeader,
  b64u,
  createNobodyRecord,
  ROOM_RECORD_KIND,
  standardKinds,
  checkVapid,
  createAuth,
  createKeyRecord,
  createPushTarget,
  decryptPush,
  publishRequest,
  REGISTRATION_MS,
  registrationId,
  vapidPublicKey,
  AUTH_KIND,
  limitedSigner,
  type AnkhRecord,
  type Body,
  type PushMessage,
  type Signer,
  DEFAULT_RULES,
} from '../../ref/src/index.ts';
import { following, K, makeIdentity, reacting, record, T0, testKinds, text, uri, type TestIdentity } from '../../ref/test/helpers.ts';
import { isPublicAddress } from '../src/addresses.ts';
import { post } from '../src/push.ts';
import { assertAnswer } from '../../ref/test/openapi.ts';
import { createRelay } from '../src/server.ts';

const ada = makeIdentity('push/ada');
const bea = makeIdentity('push/bea');
const MINUTE = 60_000;

const dir = mkdtempSync(join(tmpdir(), 'ankh-push-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const listen = (s: Server) => new Promise<number>((resolve) => s.listen(0, '127.0.0.1', () => resolve((s.address() as AddressInfo).port)));

/** A push service: keeps what it gets, and answers as told. */
async function pushService() {
  const got: { path: string; headers: Record<string, string | string[] | undefined>; body: Buffer }[] = [];
  const o = { status: 201, headers: {} as Record<string, string> };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const x of req) chunks.push(x as Buffer);
    got.push({ path: req.url!, headers: req.headers, body: Buffer.concat(chunks) });
    res.writeHead(o.status, o.headers).end();
  });
  const origin = `http://127.0.0.1:${await listen(server)}`;
  return {
    origin,
    got,
    answer: (status: number, headers: Record<string, string> = {}) => Object.assign(o, { status, headers }),
    close: () => server.close(),
  };
}

let databases = 0;
let posts = 0;

async function start(o: { config?: Parameters<typeof createRelay>[0]; clock?: { now: number }; database?: string } = {}) {
  const clock = o.clock ?? { now: T0 + 100_000_000 };
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((r) => probe.close(r));
  const url = `http://127.0.0.1:${port}/`;
  const relay = createRelay({ port, url, database: o.database ?? join(dir, `${databases++}.db`), push: { loopback: true }, publish: DEFAULT_RULES, auth: { work: { hashwx: 0 } }, ...o.config }, () => clock.now);
  relay.server.keepAliveTimeout = 0;
  await relay.listen();
  const call = async (method: string, path: string, as?: { identity: string; signer: Signer }, body?: unknown) => {
    const headers: Record<string, string> = as ? { Authorization: authHeader(createAuth({ author: as.identity, signer: as.signer, url, now: clock.now })) } : {};
    const res = await fetch(atRelay(url, path), { method, headers, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
    const s = await res.text();
    const answer = s === '' ? undefined : JSON.parse(s);
    assertAnswer(method, path, res.status, res.headers.get('content-type'), answer);
    return { status: res.status, headers: res.headers, body: answer };
  };
  const as = (p: TestIdentity) => ({ identity: p.identity, signer: p.signing(0) });
  const publish = async (e: AnkhRecord) => {
    const r = await call('POST', '/records', undefined, publishRequest(e, testKinds));
    assert.ok(r.status < 300, JSON.stringify(r.body));
  };
  /** A post now, or `ago` milliseconds before. */
  const post = (who: TestIdentity, body: Body = {}, ago = 0) => record(who, { kind: K.post, slot: `p${posts++}`, published: clock.now - T0 - ago, at: clock.now - T0 - ago, body: { ...text('hello'), ...body } });
  return { relay, url, clock, call, as, publish, post, close: () => relay.close() };
}

/** Wait until something is so, as pushes are sent after the answer to publishing. */
async function until(what: () => boolean): Promise<void> {
  for (let i = 0; !what(); i++) {
    if (i > 500) throw new Error(`never so: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
/** Long enough for a push that shouldn't come to have come. */
const quiet = () => new Promise((r) => setTimeout(r, 60));

const mentions = (who: TestIdentity) => ({ mentions: { where: { 'body.mentions': who.identity, author: { $ne: who.identity } } } });

test('a query with anything nested in accept, which ignores what it doesn\'t know, is registered, and the relay starts again', async () => {
  const database = join(dir, 'nested.db');
  // As text, since writing it deeper than the stack goes would fail here.
  const query = (depth: number) => `{"where":{"kind":"${K.post}"},"accept":{"later":${'['.repeat(depth)}${']'.repeat(depth)}}}`;
  const depths = [1_000, 2_800, 3_200];
  // Deeper, how far the stack goes is Node's to say.
  const deeper = [4_000, 5_000, 6_000, 6_400, 8_000, 12_000];
  let registered = 0;
  const r = await start({ database });
  try {
    await r.publish(ada.issue(0));
    const register = (depth: number) => r.call('POST', '/push', r.as(ada), `{"name":"x","target":${JSON.stringify(createPushTarget(`http://127.0.0.1:9/${depth}`).target)},"queries":{"a":${query(depth)}}}`);
    for (const depth of depths) {
      assert.equal((await register(depth)).status, 200, String(depth));
      registered++;
      const stream = await fetch(atRelay(r.url, '/query'), { method: 'POST', body: query(depth), headers: { Accept: 'text/event-stream' } });
      const reader = stream.body!.getReader();
      assert.match(new TextDecoder().decode((await reader.read()).value), /event: live/);
      await reader.cancel();
    }
    for (const depth of deeper) {
      const { status } = await register(depth);
      assert.ok(status === 200 || status === 400, `${depth}: ${status}`);
      if (status === 200) registered++;
    }
  } finally {
    await r.close();
  }
  const again = await start({ database });
  try {
    assert.equal((await again.call('GET', '/push', again.as(ada))).body.registrations.length, registered);
  } finally {
    await again.close();
  }
});

test('a record that matches is pushed, encrypted, once, and what doesn\'t is not', async () => {
  const r = await start();
  const service = await pushService();
  try {
    for (const p of [ada, bea]) await r.publish(p.issue(0));
    const { target, own } = createPushTarget(`${service.origin}/push/ada`);
    const body = { name: 'Ada\'s phone', target, queries: { ...mentions(ada), posts: { where: { kind: K.post, author: bea.identity, 'body.topics': 'tea' } } } };
    assert.equal((await r.call('POST', '/push', undefined, body)).status, 401);
    const made = await r.call('POST', '/push', r.as(ada), body);
    assert.equal(made.status, 200, JSON.stringify(made.body));
    assert.equal(made.headers.get('cache-control'), 'no-store');
    assert.equal(made.body.id, registrationId(target.url));
    assert.equal(Date.parse(made.body.expires), r.clock.now + REGISTRATION_MS);

    const both = r.post(bea, { mentions: [ada.identity], topics: ['tea'] });
    await r.publish(both);
    await until(() => service.got.length === 1);
    const { path, headers, body: sent } = service.got[0]!;
    assert.equal(path, '/push/ada');
    assert.deepEqual([headers['content-encoding'], headers.ttl, headers.urgency, headers.topic, sent.length], ['aes128gcm', '259200', 'high', undefined, 2_800]);
    assert.equal(checkVapid(headers.authorization as string, service.origin, r.clock.now), vapidPublicKey(target.vapid));
    assert.deepEqual(decryptPush(own, sent), { relay: r.url, identity: ada.identity, queries: ['mentions', 'posts'], record: both });

    await r.publish(both); // A duplicate.
    await r.publish(r.post(bea)); // Matches nothing.
    await r.publish(r.post(ada, { mentions: [ada.identity] })); // Her own.
    await r.publish(r.post(bea, { mentions: [ada.identity] }, 4 * 86_400_000)); // Old.
    // An edit of what matched already isn't news; one that matches only now is.
    const edit = (e: AnkhRecord, more: Body) => record(bea, { kind: K.post, slot: e.slot, edits: e, published: r.clock.now - T0, at: r.clock.now - T0 + 1_000, body: { ...text('edited'), ...more } });
    await r.publish(edit(both, { mentions: [ada.identity] }));
    await quiet();
    assert.equal(service.got.length, 1);
    const plain = r.post(bea, { content: 'plain' });
    await r.publish(plain);
    const edited = edit(plain, { mentions: [ada.identity] });
    await r.publish(edited);
    await until(() => service.got.length === 2);
    assert.equal(decryptPush(own, service.got[1]!.body).record!.id, edited.id);
  } finally {
    service.close();
    await r.close();
  }
});

test('subqueries follow what is published: those followed meanwhile are heard of, and those unfollowed not', async () => {
  const r = await start();
  const service = await pushService();
  try {
    for (const p of [ada, bea]) await r.publish(p.issue(0));
    const { target } = createPushTarget(`${service.origin}/x`);
    await r.call('POST', '/push', r.as(ada), { name: 'x', target, queries: { feed: { where: { kind: K.post, author: { $in: { $from: { kind: K.follow, author: ada.identity }, $select: 'body.subject' } } } } } });
    await r.publish(r.post(bea));
    await quiet();
    assert.equal(service.got.length, 0);
    await r.publish(record(ada, { ...following(bea.identity), at: r.clock.now - T0 }));
    await r.publish(r.post(bea, { content: 'after' }));
    await until(() => service.got.length === 1);
  } finally {
    service.close();
    await r.close();
  }
});

test('who and what is muted isn\'t pushed, until the mute expires (kinds/feeds.md#notifications)', async () => {
  const r = await start();
  const service = await pushService();
  try {
    const cal = makeIdentity('push/cal');
    for (const p of [ada, bea, cal]) await r.publish(p.issue(0));
    const { target, own } = createPushTarget(`${service.origin}/x`);
    const me = ada.identity;
    const muted = { $nin: { $from: { kind: K.mute, author: me }, $select: 'body.subject' } };
    const where = {
      'body.mentions': me,
      author: { $ne: me, ...muted },
      $or: [
        { kind: { $nin: [K.comment, K.reaction, K.repost] } },
        { kind: K.comment, 'body.ancestors': muted },
        { kind: { $in: [K.reaction, K.repost] }, 'body.subject': muted },
      ],
    };
    const made = await r.call('POST', '/push', r.as(ada), { name: 'x', target, queries: { mentions: { where } } });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const pushed = () => service.got.map((g) => decryptPush(own, g.body).record?.id);
    const now = () => r.clock.now - T0;
    const thread = r.post(ada);
    const root = uri(thread);
    const comment = () => record(cal, { kind: K.comment, slot: `c${posts++}`, at: now(), body: { ...text('hi'), mentions: [me], parent: root, ancestors: [root], depth: 1 } });
    const like = () => record(cal, { ...reacting(root, '👍'), at: now(), body: { ...reacting(root, '👍').body, mentions: [me] } });

    const heard = [r.post(bea, { mentions: [me] }), comment()];
    for (const e of [thread, ...heard]) await r.publish(e);
    await until(() => service.got.length === 2);

    // Bea for an hour, and the thread for good.
    await r.publish(record(ada, { kind: K.mute, slot: 'x1', at: now(), expires: now() + 60 * MINUTE, body: { subject: bea.identity } }));
    await r.publish(record(ada, { kind: K.mute, slot: 'x2', at: now(), body: { subject: root } }));
    for (const e of [r.post(bea, { mentions: [me] }), comment(), like()]) await r.publish(e);
    const other = r.post(cal, { mentions: [me] });
    await r.publish(other);
    await until(() => service.got.length === 3);
    await quiet();
    assert.deepEqual(pushed(), [...heard, other].map((e) => e.id));

    r.clock.now += 61 * MINUTE;
    const again = r.post(bea, { mentions: [me] });
    await r.publish(comment());
    await r.publish(again);
    await until(() => service.got.length === 4);
    await quiet();
    assert.deepEqual(pushed(), [...heard, other, again].map((e) => e.id));
  } finally {
    service.close();
    await r.close();
  }
});

test('a room is heard of by its locator, as someone made for the relay, and its records by id (kinds/room.md#push-notifications)', async () => {
  const r = await start();
  const service = await pushService();
  const guest = makeIdentity('push/guest');
  try {
    for (const p of [bea, guest]) await r.publish(p.issue(0));
    const locator = (c: string) => c.repeat(43);
    const said = (at: string) => createNobodyRecord({ kind: ROOM_RECORD_KIND, published: new Date(r.clock.now).toISOString(), body: { locator: at, ciphertext: b64u.encode(concat(CIPHERTEXT_TYPE, randomBytes(2_088))) } });
    const send = async (e: AnkhRecord, as?: Parameters<typeof r.call>[2]) => assert.equal((await r.call('POST', '/records', as, publishRequest(e, standardKinds))).status, 201);
    const { target, own } = createPushTarget(`${service.origin}/room`);
    const where = { kind: ROOM_RECORD_KIND, 'body.locator': { $in: [locator('A')] } };
    // Without its locator, a query hears of nothing.
    assert.equal((await r.call('POST', '/push', r.as(guest), { name: 'x', target, queries: { rooms: { where }, all: { where: { kind: ROOM_RECORD_KIND } } } })).status, 200);
    await send(said(locator('B')), r.as(bea));
    await send(said(locator('A')), r.as(bea));
    const e = said(locator('A'));
    await send(e);
    await until(() => service.got.length === 2);
    await quiet();
    assert.equal(service.got.length, 2);
    assert.deepEqual(decryptPush(own, service.got[1]!.body), { relay: r.url, identity: guest.identity, queries: ['rooms'], id: e.id });
    const found = await r.call('POST', '/query', undefined, { where: { ...where, id: e.id } });
    assert.deepEqual(found.body.records, [e]);
  } finally {
    service.close();
    await r.close();
  }
});

test('registrations are listed without their secrets, replaced, removed, limited, and kept over a restart', async () => {
  const database = join(dir, 'kept.db');
  const clock = { now: T0 + 100_000_000 };
  let r = await start({ database, clock });
  const service = await pushService();
  try {
    for (const p of [ada, bea]) await r.publish(p.issue(0));
    const reg = (n: number, name = `device ${n}`) => ({ name, target: createPushTarget(`${service.origin}/${n}`).target, queries: mentions(ada) });
    const first = await r.call('POST', '/push', r.as(ada), reg(0));
    clock.now += MINUTE;
    const again = await r.call('POST', '/push', r.as(ada), reg(0, 'renamed'));
    assert.equal(again.body.id, first.body.id);
    assert.ok(again.body.expires > first.body.expires);
    await r.call('POST', '/push', r.as(ada), reg(1));
    await r.close();
    r = await start({ database, clock });
    const list = await r.call('GET', '/push', r.as(ada));
    assert.equal(list.headers.get('cache-control'), 'no-store');
    assert.deepEqual(list.body.registrations.map((x: { name: string }) => x.name), ['device 1', 'renamed'], 'the latest first');
    assert.deepEqual(list.body.registrations[1], {
      id: first.body.id, name: 'renamed', host: new URL(service.origin).host, key: ada.signing(0).id, queries: mentions(ada),
      created: new Date(clock.now - MINUTE).toISOString(), expires: again.body.expires,
    });
    assert.deepEqual((await r.call('GET', '/push', r.as(bea))).body, { registrations: [] });
    const refused = await r.call('GET', '/push');
    assert.deepEqual([refused.status, refused.headers.get('cache-control')], [401, 'no-store']);

    // Only its owner removes one, once.
    assert.equal((await r.call('DELETE', `/push/${first.body.id}`, r.as(bea))).body.error.code, 'not-found');
    const removed = await r.call('DELETE', `/push/${first.body.id}`, r.as(ada));
    assert.deepEqual([removed.status, removed.body], [204, undefined]);
    assert.equal((await r.call('DELETE', `/push/${first.body.id}`, r.as(ada))).status, 404);
    assert.equal((await r.call('GET', `/push/${first.body.id}`, r.as(ada))).status, 405);

    for (let i = 2; i < 21; i++) assert.equal((await r.call('POST', '/push', r.as(ada), reg(i))).status, 200);
    assert.equal((await r.call('POST', '/push', r.as(ada), reg(21))).body.error.code, 'rate-limited');
    assert.equal((await r.call('POST', '/push', r.as(ada), reg(20))).status, 200, 'one it has is replaced');
    assert.equal((await r.call('POST', '/push', r.as(ada), { ...reg(20), queries: {} })).body.error.code, 'invalid');

    // They end with their time.
    clock.now += REGISTRATION_MS;
    r.relay.push.tick();
    assert.equal(r.relay.push.has(ada.identity), false);
  } finally {
    service.close();
    await r.close();
  }
});

test('a limited key sees only what it registered, and a registration ends with its key', async () => {
  const r = await start();
  const service = await pushService();
  try {
    for (const p of [ada, bea]) await r.publish(p.issue(0));
    const signer = ada.signing(1);
    const allow = [{ kind: AUTH_KIND, 'body.url': r.url }];
    const issued = createKeyRecord({ root: ada.root, key: signer.key, updated: new Date(T0).toISOString(), allow });
    await r.publish(issued);
    const app = { identity: ada.identity, signer: limitedSigner(signer, allow) };
    const reg = (n: string) => ({ name: n, target: createPushTarget(`${service.origin}/${n}`).target, queries: mentions(ada) });
    const phone = (await r.call('POST', '/push', r.as(ada), reg('phone'))).body.id;
    assert.equal((await r.call('POST', '/push', app, reg('app'))).status, 200);
    const names = async (as: Parameters<typeof r.call>[2]) => (await r.call('GET', '/push', as)).body.registrations.map((x: { name: string }) => x.name).sort();
    assert.deepEqual(await names(app), ['app']);
    assert.deepEqual(await names(r.as(ada)), ['app', 'phone']);
    assert.equal((await r.call('DELETE', `/push/${phone}`, app)).body.error.code, 'not-found');

    await r.publish(createKeyRecord({ root: ada.root, key: signer.key, published: new Date(T0).toISOString(), updated: new Date(T0 + 1).toISOString(), allow, revoked: 'compromised' }));
    assert.deepEqual(await names(r.as(ada)), ['phone']);
    await r.publish(r.post(bea, { mentions: [ada.identity] }));
    await until(() => service.got.length > 0);
    await quiet();
    assert.deepEqual(service.got.map((g) => g.path), ['/phone']);
  } finally {
    service.close();
    await r.close();
  }
});

test('a push service that is gone ends a registration; one in trouble is tried again', async () => {
  const r = await start();
  const service = await pushService();
  try {
    for (const p of [ada, bea]) await r.publish(p.issue(0));
    const { target, own } = createPushTarget(`${service.origin}/x`);
    const reg = { name: 'x', target, queries: mentions(ada) };
    await r.call('POST', '/push', r.as(ada), reg);
    service.answer(503, { 'Retry-After': '120' });
    const e = r.post(bea, { mentions: [ada.identity] });
    await r.publish(e);
    await until(() => service.got.length === 1);
    await quiet();
    service.answer(201);
    r.clock.now += MINUTE;
    r.relay.push.tick();
    await quiet();
    assert.equal(service.got.length, 1, 'not before it said');
    r.clock.now += MINUTE;
    r.relay.push.tick();
    await until(() => service.got.length === 2);
    assert.equal(decryptPush(own, service.got[1]!.body).record!.id, e.id);

    for (const status of [410, 307, 403]) {
      await r.call('POST', '/push', r.as(ada), reg);
      service.answer(status, { Location: `${service.origin}/elsewhere` });
      const n: number = service.got.length;
      await r.publish(r.post(bea, { mentions: [ada.identity], content: String(status) }));
      await until(() => !r.relay.push.has(ada.identity));
      assert.equal(service.got.length, n + 1);
      assert.ok(service.got.every((g) => g.path === '/x'), 'redirects aren\'t followed');
    }
  } finally {
    service.close();
    await r.close();
  }
});

test('a burst ends in a catch-up, and another once ten minutes are over', async () => {
  const r = await start();
  const service = await pushService();
  try {
    for (const p of [ada, bea]) await r.publish(p.issue(0));
    const { target, own } = createPushTarget(`${service.origin}/x`);
    await r.call('POST', '/push', r.as(ada), { name: 'x', target, queries: mentions(ada) });
    for (let i = 0; i < 33; i++) await r.publish(r.post(bea, { mentions: [ada.identity], content: `${i}` }));
    await until(() => service.got.length === 30);
    await quiet();
    r.relay.push.tick();
    await quiet();
    const messages = (): PushMessage[] => service.got.map((g) => decryptPush(own, g.body));
    assert.equal(messages().length, 30);
    assert.ok(messages().slice(0, 29).every((m) => m.record));
    const catchUp = { relay: r.url, identity: ada.identity, queries: ['mentions'] };
    assert.deepEqual(messages()[29], catchUp);
    r.clock.now += 10 * MINUTE;
    r.relay.push.tick();
    await until(() => service.got.length === 31);
    assert.deepEqual(messages()[30], catchUp);
  } finally {
    service.close();
    await r.close();
  }
});

test('a relay doesn\'t push to private addresses, however they are written (13 §6)', async () => {
  for (const a of ['127.0.0.1', '10.1.2.3', '172.31.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', 'x']) assert.equal(isPublicAddress(a), false, a);
  for (const a of ['1.1.1.1', '172.32.0.1', '2606:4700:4700::1111', '2a00:1450:4001::1']) assert.equal(isPublicAddress(a), true, a);
  const service = await pushService();
  try {
    const { port } = new URL(service.origin);
    for (const host of ['127.0.0.1', 'localhost', '[::ffff:127.0.0.1]', '2130706433']) {
      assert.deepEqual(await post(`http://${host}:${port}/`, {}, new Uint8Array(1)), { status: 400 }, host);
    }
    assert.equal(service.got.length, 0);
  } finally {
    service.close();
  }
  const r = await start({ config: { push: { loopback: false } } });
  try {
    await r.publish(ada.issue(0));
    const { target } = createPushTarget('http://127.0.0.1:1/x');
    assert.equal((await r.call('POST', '/push', r.as(ada), { name: 'x', target, queries: mentions(ada) })).body.error.code, 'invalid', 'nor over http');
  } finally {
    await r.close();
  }
});

// Scheduled records (07 §7) over HTTP: held unseen, published when they're due, listed, canceled, and failed.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import {
  CIPHERTEXT_TYPE,
  concat,
  AUTH_KIND,
  authHeader,
  createAuth,
  createNobodyRecord,
  DELETION_KIND,
  ERASURE_KIND,
  formatAddress,
  MEMBER_KIND,
  publishRequest,
  queryTarget,
  RELAY_OPERATIONS,
  ROOM_RECORD_KIND,
  SPACE_KIND,
  standardKinds,
  b64u,
  type AnkhRecord,
  type Signer,
  DEFAULT_RULES,
} from '../../ref/src/index.ts';
import { at, K, makeIdentity, record, T0, testKinds, text, type TestIdentity } from '../../ref/test/helpers.ts';
import { assertAnswer } from '../../ref/test/openapi.ts';
import { FAILED_MS } from '../src/schedule.ts';
import { createRelay } from '../src/server.ts';

const ada = makeIdentity('schedule/ada');
const bea = makeIdentity('schedule/bea');
const START = 100_000_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const dir = mkdtempSync(join(tmpdir(), 'ankh-schedule-'));
after(() => rmSync(dir, { recursive: true, force: true }));

let databases = 0;

async function start(o: { clock?: { now: number }; database?: string; config?: Parameters<typeof createRelay>[0] } = {}) {
  const clock = o.clock ?? { now: T0 + START };
  const port = await new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
  const url = `http://127.0.0.1:${port}`;
  const database = o.database ?? join(dir, `${databases++}.db`);
  const relay = createRelay({ port, url, database, publish: DEFAULT_RULES, auth: { work: { hashwx: 0 } }, ...o.config }, () => clock.now);
  relay.server.keepAliveTimeout = 0;
  await relay.listen();
  const call = async (method: string, path: string, as?: { identity: string; signer: Signer; kinds?: string[] }, body?: unknown) => {
    const headers: Record<string, string> = as ? { Authorization: authHeader(createAuth({ author: as.identity, signer: as.signer, url, now: clock.now, kinds: as.kinds })) } : {};
    const res = await fetch(url + path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const s = await res.text();
    const answer = s === '' ? undefined : JSON.parse(s);
    assertAnswer(method, path, res.status, res.headers.get('content-type'), answer);
    return { status: res.status, headers: res.headers, body: answer };
  };
  const as = (p: TestIdentity) => ({ identity: p.identity, signer: p.signing(0) });
  return {
    relay, url, clock, database, call, as,
    publish: (e: AnkhRecord, who?: TestIdentity) => call('POST', '/records', who && as(who), publishRequest(e, testKinds)),
    schedule: (e: AnkhRecord, who: TestIdentity, replaces?: string | null) => call('POST', '/scheduled', as(who), publishRequest(e, testKinds, replaces)),
    list: async (who: TestIdentity) => (await call('GET', '/scheduled', as(who))).body.scheduled as { id: string; time: string; error?: { error: string; current?: string } }[],
    /** The ids anyone finds of a kind. */
    found: async (kind: string) => ((await call('GET', queryTarget('/query', { where: { kind } }))).body.records as AnkhRecord[]).map((e) => e.id),
    /** Let this much time pass, and the relay look at what is due. */
    pass: (ms: number) => {
      clock.now += ms;
      relay.schedule.run();
    },
    close: () => relay.close(),
  };
}

let posts = 0;
/** A post dated this long after START. */
const later = (who: TestIdentity, ms: number, content = 'later') => record(who, { kind: K.post, slot: `s${posts++}`, at: START + ms, body: text(content) });

test('a scheduled record is hidden until its time, then published like any other', async () => {
  const r = await start();
  try {
    await r.publish(ada.issue(0));
    await r.publish(bea.issue(0));
    const e = later(ada, HOUR);
    const request = publishRequest(e, testKinds);
    assert.equal((await r.publish(e)).body.error, 'future');
    assert.equal((await r.call('POST', '/scheduled', undefined, request)).status, 401);
    assert.equal((await r.schedule(e, bea)).body.error, 'restricted', 'only its author');

    const made = await r.schedule(e, ada);
    assert.equal(made.status, 201);
    assert.deepEqual(made.body, { id: e.id });
    assert.equal(made.headers.get('location'), `${r.url}/scheduled/${e.id}`);
    assert.equal(made.headers.get('cache-control'), 'no-store');
    const again = await r.schedule(e, ada);
    assert.equal(again.status, 200);
    assert.deepEqual(again.body, { id: e.id, duplicate: true });

    // Nobody else can tell, by the record or its kind.
    assert.deepEqual(await r.found(K.post), []);
    assert.equal((await r.call('GET', `/files/${K.post}`)).status, 404);
    assert.equal((await r.publish(e)).body.error, 'future');
    assert.deepEqual(await r.list(bea), []);
    assert.equal((await r.call('GET', `/scheduled/${e.id}`, r.as(bea))).body.error, 'not-found');
    assert.equal((await r.call('DELETE', `/scheduled/${e.id}`, r.as(bea))).body.error, 'not-found');

    // Its author sees it, from any device.
    assert.deepEqual(await r.list(ada), [{ id: e.id, kind: K.post, time: at(START + HOUR) }]);
    assert.deepEqual((await r.call('GET', `/scheduled/${e.id}`, r.as(ada))).body, request);

    const stream = await fetch(r.url + queryTarget('/query', { where: { kind: K.post } }), { headers: { Accept: 'text/event-stream' } });
    const events = stream.body!.pipeThrough(new TextDecoderStream()).getReader();
    assert.match((await events.read()).value!, /event: live/);

    r.pass(HOUR - 1);
    assert.deepEqual(await r.found(K.post), [], 'never early');
    r.pass(1);
    assert.deepEqual(await r.found(K.post), [e.id]);
    assert.ok((await events.read()).value!.includes(e.id), 'subscribers hear of it');
    await events.cancel();
    assert.equal(r.relay.store.metaOf(e, 'received'), at(START + HOUR));
    assert.deepEqual(await r.list(ada), []);
    assert.equal((await r.call('DELETE', `/scheduled/${e.id}`, r.as(ada))).status, 404);
    assert.equal((await r.schedule(e, ada)).body.duplicate, true);
  } finally {
    await r.close();
  }
});

test('a timer publishes it, with nothing asking the relay to', async () => {
  const clock = { get now() { return T0 + START + (Date.now() - began); } };
  const began = Date.now();
  const r = await start({ clock: clock as { now: number } });
  try {
    await r.publish(ada.issue(0));
    const e = later(ada, 1_500);
    assert.equal((await r.schedule(e, ada)).status, 201);
    for (let i = 0; (await r.found(K.post)).length === 0; i++) {
      assert.ok(i < 100, 'published in time');
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.ok(clock.now >= T0 + START + 1_500);
  } finally {
    await r.close();
  }
});

test('one that is canceled is never published; what came due while the relay was off is, as it starts', async () => {
  const r = await start();
  const [kept, canceled] = [later(ada, HOUR), later(ada, HOUR)];
  await r.publish(ada.issue(0));
  for (const e of [kept, canceled]) assert.equal((await r.schedule(e, ada)).status, 201);
  assert.equal((await r.call('DELETE', `/scheduled/${canceled.id}`, r.as(ada))).status, 204);
  await r.close();
  r.clock.now += 2 * HOUR;
  const again = await start({ clock: r.clock, database: r.database });
  try {
    assert.deepEqual(await again.found(K.post), [kept.id]);
    assert.deepEqual(await again.list(ada), []);
  } finally {
    await again.close();
  }
});

test('one that is refused when it\'s due stays listed with the error, and isn\'t tried again', async () => {
  const r = await start();
  try {
    await r.publish(ada.issue(0));
    const profile = (ms: number, name: string, edits?: AnkhRecord) => record(ada, { kind: K.profile, slot: '', at: START + ms, edits, body: { name } });
    const first = profile(0, 'Ada');
    const meanwhile = profile(HOUR, 'Ada L.', first);
    const edit = profile(2 * HOUR, 'Ada, on holiday', first);
    const updated = profile(3 * HOUR, 'Ada, back', first);
    assert.equal((await r.publish(first)).status, 201);
    for (const e of [edit, updated]) assert.equal((await r.schedule(e, ada, first.id)).status, 201);
    r.pass(HOUR);
    assert.equal((await r.publish(meanwhile)).status, 201);
    // Scheduling the same record again changes what it replaces.
    assert.equal((await r.schedule(updated, ada, meanwhile.id)).body.duplicate, true);
    r.pass(HOUR);
    const [failed] = await r.list(ada);
    assert.equal(failed!.error?.error, 'conflict');
    assert.equal(failed!.error?.current, meanwhile.id);
    r.pass(HOUR);
    assert.deepEqual(await r.found(K.profile), [updated.id]);
    assert.deepEqual((await r.list(ada)).map((s) => s.id), [edit.id]);
    r.pass(FAILED_MS - HOUR - 1);
    assert.equal((await r.list(ada)).length, 1);
    r.pass(1);
    assert.deepEqual(await r.list(ada), []);

    // A key revoked in the meantime.
    const e = later(ada, 40 * DAY);
    assert.equal((await r.schedule(e, ada)).status, 201);
    const next = { identity: ada.identity, signer: ada.signing(1) };
    await r.publish(ada.issue(1));
    await r.publish(ada.issue(0, { at: START + 1, revoked: 'compromised' }));
    r.pass(20 * DAY);
    const { scheduled } = (await r.call('GET', '/scheduled', next)).body;
    assert.equal(scheduled[0].error.error, 'key-revoked');
    assert.deepEqual(await r.found(K.post), []);
    assert.equal((await r.call('DELETE', `/scheduled/${e.id}`, next)).status, 204, 'another key clears it');
  } finally {
    await r.close();
  }
});

test('limits: how many, how far ahead, and never what is due', async () => {
  const r = await start();
  try {
    await r.publish(ada.issue(0));
    assert.equal((await r.schedule(later(ada, 0), ada)).body.error, 'invalid');
    assert.equal((await r.schedule(later(ada, 90 * DAY + 1), ada)).body.error, 'future');
    const all = Array.from({ length: 100 }, () => later(ada, 90 * DAY));
    for (const e of all) assert.equal((await r.schedule(e, ada)).status, 201);
    const more = later(ada, HOUR);
    const refused = await r.schedule(more, ada);
    assert.equal(refused.body.error, 'rate-limited');
    assert.equal(refused.headers.get('retry-after'), null);
    assert.equal((await r.schedule(all[0]!, ada)).body.duplicate, true, 'one it has is no more');
    await r.call('DELETE', `/scheduled/${all[0]!.id}`, r.as(ada));
    assert.equal((await r.schedule(more, ada)).status, 201);
  } finally {
    await r.close();
  }
});

test('tokens and limited keys: only for scheduling, and only what the key scheduled', async () => {
  const r = await start();
  try {
    await r.publish(ada.issue(0));
    const allow = [{ kind: K.post }, { kind: AUTH_KIND, 'body.url': r.url }];
    await r.publish(ada.issue(3, { allow }));
    const app = { identity: ada.identity, signer: ada.limited(3, allow) };
    const mine = later(ada, HOUR);
    assert.equal((await r.schedule(mine, ada)).status, 201);
    assert.deepEqual((await r.call('GET', '/scheduled', app)).body.scheduled, []);
    assert.equal((await r.call('DELETE', `/scheduled/${mine.id}`, app)).status, 404);
    assert.equal((await r.call('POST', '/scheduled', app, publishRequest(later(ada, HOUR), testKinds))).status, 201);
    assert.equal((await r.call('GET', '/scheduled', app)).body.scheduled.length, 1);
    assert.equal((await r.list(ada)).length, 2);

    assert.equal((await r.call('GET', '/scheduled', { ...r.as(ada), kinds: [RELAY_OPERATIONS.publish] })).body.error, 'restricted');
    assert.equal((await r.call('GET', '/scheduled', { ...r.as(ada), kinds: [RELAY_OPERATIONS.schedule] })).status, 200);
  } finally {
    await r.close();
  }
});

test('deleting everything cancels what is scheduled: everywhere, or in a space (04 §5.1, §5.2)', async () => {
  const r = await start();
  try {
    for (const p of [ada, bea]) await r.publish(p.issue(0));
    const SPACE = formatAddress(ada.identity, SPACE_KIND, 'club');
    const own = (kind: string, slot: string, body: Parameters<typeof text>[1]) => record(ada, { kind, slot, space: SPACE, at: START, body: body! });
    await r.publish(own(SPACE_KIND, 'club', { relays: ['https://relay.example.com'] }), ada);
    await r.publish(own(MEMBER_KIND, bea.identity, { role: 'writer' }), ada);
    const inClub = record(bea, { kind: K.post, slot: 'x', space: SPACE, at: START + HOUR, body: text('at the club') });
    const outside = later(bea, HOUR);
    const adas = later(ada, HOUR);
    const secret = createNobodyRecord({ kind: ROOM_RECORD_KIND, published: at(START + HOUR), body: { locator: b64u.encode(new Uint8Array(32).fill(7)), ciphertext: b64u.encode(concat(CIPHERTEXT_TYPE, new Uint8Array(2_088))) } });
    assert.equal((await r.schedule(inClub, ada)).body.error, 'restricted');
    for (const e of [inClub, outside]) assert.equal((await r.schedule(e, bea)).status, 201);
    assert.equal((await r.schedule(adas, ada)).status, 201);
    assert.equal((await r.call('POST', '/scheduled', r.as(bea), publishRequest(secret, standardKinds))).status, 201);

    const all = (who: TestIdentity, whose: TestIdentity, space: string) => record(who, { kind: DELETION_KIND, space, at: START, body: { identities: [whose.identity] } });
    assert.equal((await r.publish(all(ada, bea, SPACE), ada)).status, 201);
    assert.deepEqual((await r.list(bea)).map((s) => s.id).sort(), [outside.id, secret.id].sort(), 'only what is in the space');
    assert.equal((await r.publish(record(bea, { signer: bea.root, kind: ERASURE_KIND, at: START, body: { identity: bea.identity } }))).status, 201);
    assert.deepEqual(await r.list(bea), []);
    r.pass(HOUR);
    assert.deepEqual(await r.found(K.post), [adas.id], 'and nobody else\'s');
  } finally {
    await r.close();
  }
});

// Homes that get what those whom their users follow publish (11 §4.1), between relays over HTTP.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { DELETION_KIND, HOMES_KIND, INFO_PATH, publishRequest, readInfo, RelayClient, RelayError, uriOf, type AnkhRecord } from '../../ref/src/index.ts';
import { following, K, makeIdentity, record, T0, testKinds, text, type TestIdentity } from '../../ref/test/helpers.ts';
import { fetchPublic } from '../src/fetch.ts';
import { createRelay, type Relay } from '../src/server.ts';

const ada = makeIdentity('follows/ada');
const bea = makeIdentity('follows/bea');
const cem = makeIdentity('follows/cem');
const DAY = 86_400_000;
const NOW = T0 + 60 * DAY;

const dir = mkdtempSync(join(tmpdir(), 'ankh-follows-'));
const open = new Set<Relay>();
after(async () => {
  for (const r of open) await r.close();
  rmSync(dir, { recursive: true, force: true });
});

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

type Config = NonNullable<Parameters<typeof createRelay>[0]>;

/** A relay that asks no work. `follows` is what it's told of that, beside what lets it follow the others here. */
async function start({ follows, now = () => NOW, ...config }: Config & { now?: () => number } = {}) {
  const port = config.port ?? (await freePort());
  const url = `http://127.0.0.1:${port}/`;
  const relay = createRelay({ port, url, database: join(dir, `${port}.db`), files: false, publish: [{ where: {} }], auth: { work: { hashwx: 0 } }, ...(follows ? { follows: { loopback: true, retry: 5, ...follows } } : {}), ...config }, now);
  relay.server.keepAliveTimeout = 0;
  await relay.listen();
  open.add(relay);
  const publish = (e: AnkhRecord) => relay.store.receive(publishRequest(e, testKinds));
  return {
    relay,
    url,
    port,
    /** Publishes over HTTP, so that whoever follows it hears. */
    publish: async (...es: AnkhRecord[]) => {
      for (const e of es) await new RelayClient(url).publish(e, testKinds);
    },
    /** Puts something there that nobody hears of. */
    hide: (e: AnkhRecord) => assert.ok(publish(e).ok),
    has: (e: AnkhRecord) => relay.store.get(e.id) !== undefined,
    stop: async () => {
      open.delete(relay);
      await relay.close();
    },
  };
}

type Started = Awaited<ReturnType<typeof start>>;

/** Waits for something to be so. */
async function until(so: () => boolean, what: string): Promise<void> {
  for (const end = Date.now() + 8_000; !so(); await new Promise((done) => setTimeout(done, 5))) if (Date.now() > end) assert.fail(`never: ${what}`);
}

const homes = (who: TestIdentity, ...at: Started[]) => record(who, { at: 1_000, kind: HOMES_KIND, slot: '', body: { relays: at.map((r) => r.url) } });
/** A follow that says where to find whom it's of, if given that. */
function follow(who: TestIdentity, whom: TestIdentity, at?: Started, when = 2_000): AnkhRecord {
  const { body, ...rest } = following(whom.identity);
  return record(who, { ...rest, at: when, body: at ? { ...body, refs: [{ uri: whom.identity, relays: [at.url] }] } : body });
}
const post = (who: TestIdentity, content: string, ago = 60_000) => record(who, { at: NOW - T0 - ago, kind: K.statement, body: text(content) });
const profile = (who: TestIdentity, name: string) => record(who, { at: 1_500, kind: K.profile, slot: '', body: { name } });

/** Ada at one relay, which follows, and Bea at another. */
async function two(config: Config & { now?: () => number } = {}) {
  const there = await start();
  await there.publish(bea.issue(0), homes(bea, there), profile(bea, 'Bea'));
  const here = await start({ follows: {}, ...config });
  await here.publish(ada.issue(0), homes(ada, here));
  return { here, there };
}

test('a home gets what those whom its users follow publish: what they have, and what comes', async () => {
  const { here, there } = await two();
  const [old, older, name] = [post(bea, 'old', 3 * DAY), post(bea, 'older', 40 * DAY), profile(bea, 'Bea')];
  await there.publish(old, older);
  const info = readInfo(await (await fetch(here.url.slice(0, -1) + INFO_PATH)).json());
  assert.deepEqual(info.follows, { by: [{ $from: { kind: K.follow }, $select: 'body.subject' }], max: 2_000, keep: 30 });

  await here.publish(follow(ada, bea, there));
  await until(() => here.has(old), 'an old post');
  await here.relay.follower!.settled();
  assert.ok(here.has(name), 'what has an empty slot comes, however old');
  assert.ok(!here.has(older), 'a post from before what is kept doesn\'t');
  assert.equal(here.relay.follower!.at(bea.identity), there.url);

  // A feed there hears of what is published here, though the relay had no definition of its kind.
  const heard: string[] = [];
  const stop = new AbortController();
  const feed = { where: { kind: { $in: [K.statement, K.essay] }, author: { $in: { $from: { kind: K.follow, author: ada.identity }, $select: 'body.subject' } } }, limit: 0 };
  let live = false;
  const reading = new RelayClient(here.url).follow(feed, (e) => void heard.push(e.id), { signal: stop.signal, live: () => (live = true) }).catch(() => {});
  await until(() => live, 'a feed');
  const [fresh, essay] = [post(bea, 'new', 10), record(bea, { at: NOW - T0 - 5, kind: K.essay, slot: 'one', body: { title: 'One', content: 'x' } })];
  await there.publish(fresh, essay);
  await until(() => heard.length === 2, 'new records in a feed');
  assert.deepEqual(heard, [fresh.id, essay.id]);

  // And what is deleted there is gone here.
  await there.publish(record(bea, { at: NOW - T0, kind: DELETION_KIND, body: { ids: [fresh.id] } }));
  await until(() => !here.has(fresh), 'a deletion');
  stop.abort();
  await reading;
});

test('only one hop: whom those followed follow aren\'t', async () => {
  const { here, there } = await two();
  await there.publish(cem.issue(0), homes(cem, there), post(cem, 'hi'), follow(bea, cem, there));
  const p = post(bea, 'hello');
  await there.publish(p);
  await here.publish(follow(ada, bea, there));
  await until(() => here.has(p), 'a post');
  await here.relay.follower!.settled();
  assert.ok(!here.relay.store.knows(cem.identity));
});

test('copies are taken from authors who aren\'t let in, with any work, and only for users who are', async () => {
  const { here, there } = await two({ publish: [{ where: {}, authors: [ada.identity], work: { hashwx: 0 } }] });
  const p = post(bea, 'hello');
  await there.publish(p);
  await here.publish(follow(ada, bea, there));
  await until(() => here.has(p), 'a post');
  await assert.rejects(here.publish(post(bea, 'by herself')), (e) => e instanceof RelayError && e.code === 'restricted');
  // Still a copy, as she may not publish it here.
  await here.publish(p);
  assert.ok(here.relay.store.backend.isCopy(p.id));
  assert.equal(readInfo(await (await fetch(here.url.slice(0, -1) + INFO_PATH)).json()).follows!.restricted, true);
});

test('copies go once nobody follows their author, or they are old; what was published here stays', async () => {
  let now = NOW;
  const { here, there } = await two({ now: () => now, follows: { keep: 10 } });
  const [copy, both, name] = [post(bea, 'copy'), post(bea, 'published here too'), profile(bea, 'Bea')];
  await there.publish(copy, both);
  const f = follow(ada, bea, there);
  await here.publish(f);
  await until(() => here.has(copy) && here.has(both), 'posts');
  await here.relay.follower!.settled();
  await here.publish(both);
  await here.relay.dropCopies();
  assert.ok(here.has(copy));

  now += 11 * DAY;
  await here.relay.dropCopies();
  assert.deepEqual([copy, both, name].map(here.has), [false, true, true]);

  await here.publish(record(ada, { at: NOW - T0, kind: DELETION_KIND, body: { addresses: [uriOf(f)] } }));
  await until(() => !here.relay.follower!.follows(bea.identity), 'an unfollow');
  await here.relay.dropCopies();
  assert.deepEqual([both, name].map(here.has), [true, false]);
  assert.ok(here.relay.store.knows(bea.identity), 'key records stay');
});

test('it goes on where it was after a restart, and with what was published meanwhile', async () => {
  const { here, there } = await two();
  const first = post(bea, 'first', 50_000);
  await there.publish(first);
  await here.publish(follow(ada, bea, there));
  await until(() => here.has(first), 'a post');
  await here.relay.follower!.settled();
  const second = post(bea, 'second', 40_000);
  await there.publish(second);
  await until(() => here.has(second), 'a new post');
  await here.stop();
  const [third, gone] = [post(bea, 'third', 30_000), record(bea, { at: NOW - T0 - 20_000, kind: DELETION_KIND, body: { ids: [first.id] } })];
  await there.publish(third, gone);
  const again = await start({ port: here.port, follows: {} });
  assert.equal(again.relay.store.backend.isCopy(second.id), true);
  await until(() => again.has(third) && !again.has(first), 'what was missed');
});

test('when a home is down, another is followed; and what one leaves out is found at another', async () => {
  const [one, two] = [await start(), await start()];
  const here = await start({ follows: {} });
  for (const r of [one, two]) await r.publish(bea.issue(0), homes(bea, one, two));
  await here.publish(ada.issue(0), homes(ada, here), follow(ada, bea, one));
  await until(() => here.relay.follower!.at(bea.identity) !== undefined, 'a home');
  await here.relay.follower!.settled();
  const [at, other] = here.relay.follower!.at(bea.identity) === one.url ? [one, two] : [two, one];

  const hidden = post(bea, 'left out');
  other.hide(hidden);
  await here.relay.follower!.compare(DAY);
  assert.ok(here.has(hidden));

  await at.stop();
  const p = post(bea, 'while it was down');
  await other.publish(p);
  await until(() => here.has(p), 'a post from the other home');
  assert.equal(here.relay.follower!.at(bea.identity), other.url);
});

test('an author\'s homes are looked for at the user\'s other homes, and someone at home here isn\'t followed', async () => {
  const [there, second] = [await start(), await start()];
  const here = await start({ follows: {} });
  await there.publish(bea.issue(0), homes(bea, there));
  await second.publish(bea.issue(0), homes(bea, there));
  const p = post(bea, 'hello');
  await there.publish(p);
  await here.publish(cem.issue(0), homes(cem, here), ada.issue(0), homes(ada, here, second), follow(ada, cem));
  await here.publish(follow(ada, bea));
  await until(() => here.has(p), 'a post');
  assert.equal(here.relay.follower!.at(cem.identity), undefined);

  // She moves here, so what she publishes comes by itself.
  await here.publish(record(bea, { at: 5_000, kind: HOMES_KIND, slot: '', body: { relays: [here.url] } }));
  await until(() => here.relay.follower!.at(bea.identity) === undefined, 'nobody to follow');
  assert.ok(here.relay.follower!.follows(bea.identity));
});

test('relays on private networks aren\'t asked', async () => {
  const { here, there } = await two({ follows: { loopback: false } });
  await there.publish(post(bea, 'hello'));
  await here.publish(follow(ada, bea, there));
  await until(() => here.relay.follower!.follows(bea.identity), 'a follow');
  assert.equal(here.relay.follower!.at(bea.identity), undefined);
  for (const url of [there.url, 'https://127.0.0.1/', 'https://[::1]/', 'https://localhost/']) await assert.rejects(fetchPublic(false)(url), url);
});

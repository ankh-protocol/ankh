// 08 §11: large counts are kept up to date (ref/src/counts.ts), and are what counting again gives.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DELETION_KIND, ERASURE_KIND, Store, timestamp, uriOf, type AnkhRecord } from '../../ref/src/index.ts';
import { following, K, makeIdentity, reacting, record, storeWith, T0, text } from '../../ref/test/helpers.ts';
import { SqliteBackend } from '../src/sqlite.ts';

const people = ['ana', 'ben', 'cat'].map((n) => makeIdentity('counts/' + n));

test('a count that is kept follows what is stored, edited, deleted, dropped and expires', () => {
  let now = T0 + 1_000;
  const backend = new SqliteBackend(':memory:');
  const rules = [{ where: { kind: K.statement }, keep: 1 }, { where: {} }];
  const s = storeWith(() => now, people, { backend, rules, keepCountsFrom: 0 });
  let seed = 9;
  const rand = (n: number) => {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
    return (seed >>> 12) % n;
  };
  const one = <T>(xs: readonly T[]): T => xs[rand(xs.length)]!;

  const targets = people.map((p) => p.identity);
  const queries = [
    ...targets.map((t) => ({ where: { kind: K.reaction, 'body.subject': t } })),
    ...['👍', '🔥'].map((r) => ({ where: { kind: K.reaction, 'body.subject': targets[0]!, 'body.reactions': r } })),
    { where: { kind: K.follow, 'body.subject': { $in: targets.slice(1) } } },
    { where: { kind: K.statement } },
    { where: { kind: { $in: [K.statement, K.essay] }, author: targets[0]! } },
    { where: { kind: K.essay, 'body.topics': 'a' } },
    { where: { kind: K.essay, 'body.topics': { $all: ['a', 'b'] } } },
    { where: { kind: K.statement, 'body.topics': { $in: ['a', 'b'] } } },
    { where: { kind: K.essay, published: { $gte: timestamp(T0 + 6_000_000) } } },
  ];
  let reads = 0;
  const count = backend.count.bind(backend);
  backend.count = (o) => {
    reads++;
    return count(o);
  };
  const seen = new Set<string>();
  const stored: AnkhRecord[] = [];
  const ROUNDS = 400;
  for (let i = 0; i < ROUNDS; i++) {
    now += rand(40) === 0 ? 86_400_000 : 60_000;
    const at = now - T0;
    const who = one(people);
    const expires = rand(4) === 0 ? { expires: at + 60_000 * (1 + rand(5)) } : {};
    const topics = one([[], ['a'], ['b'], ['a', 'b']]);
    const body = text('x', topics.length > 0 ? { topics } : {});
    const put = (o: Parameters<typeof record>[1] & object) => {
      const old = o.slot === undefined ? undefined : stored.findLast((e) => e.author === who.identity && e.kind === (o.kind ?? K.essay) && e.slot === o.slot && s.get(e.id));
      // Now and then an edit arrives that was made before the one that is there.
      const e = record(who, { at: old && rand(4) === 0 ? Date.parse(old.published) - T0 + 1 : at, ...expires, ...o, ...(old ? { edits: old } : {}) });
      if (s.publish(e, who.identity).ok) stored.push(e);
    };
    const op = rand(12);
    if (op < 3) put(reacting(one(targets), ...one([['👍'], ['🔥'], ['👍', '🔥']])));
    else if (op < 5) put(following(one(targets)));
    else if (op < 7) put({ body });
    else if (op < 9) put({ slot: one(['x', 'y']), body });
    else if (op === 9) {
      const e = stored.findLast((x) => x.author === who.identity && rand(3) === 0);
      if (e) s.publish(record(who, { kind: DELETION_KIND, at, body: e.slot === undefined ? { ids: [e.id] } : { addresses: [uriOf(e)] } }), who.identity);
    } else if (op === 10) {
      if (rand(6) === 0) s.publish(record(who, { kind: ERASURE_KIND, signer: who.root, at, body: { identity: who.identity } }), who.identity);
      else s.dropOld();
    } else s.gone(backend.purgeExpired(timestamp(now)));

    // Some are asked for only now and then, so that what expired meanwhile is still to be taken off.
    const before = reads;
    const got = queries.map((q, j) => (j % 2 === 0 || i % 7 === 0 ? s.count(q) : undefined));
    if (i > 0) assert.equal(reads, before, 'no count is made again');
    const fresh = new Store(() => now, { backend, rules, keepCountsFrom: Infinity });
    queries.forEach((q, j) => {
      if (got[j] === undefined) return;
      const want = fresh.count(q);
      seen.add(j + ' ' + want);
      assert.equal(got[j], want, 'round ' + i + ': ' + JSON.stringify(q));
    });
  }
  for (const [j] of queries.entries()) assert.ok([...seen].filter((x) => x.startsWith(j + ' ')).length > 1, 'count ' + j + ' did change');
  backend.close();
});

test('a write that is undone leaves no count of it', () => {
  const backend = new SqliteBackend(':memory:');
  const s = storeWith(T0 + 1_000_000, people, { backend, keepCountsFrom: 0 });
  const q = { where: { kind: K.statement } };
  assert.equal(s.count(q), 0);
  const e = record(people[0]!, { body: text('x') });
  const insert = backend.insert.bind(backend);
  backend.insert = (...a) => {
    insert(...a);
    backend.insert = insert;
    // After the store has counted it, as when the disk is full at the end.
    queueCommitFailure(backend);
  };
  assert.throws(() => s.publish(e), /disk full/);
  assert.equal(s.count(q), 0);
  assert.equal(s.publish(e).ok, true);
  assert.equal(s.count(q), 1);
  backend.close();
});

/** Have the next COMMIT fail. */
function queueCommitFailure(backend: SqliteBackend): void {
  const { db } = backend;
  const exec = db.exec.bind(db);
  db.exec = (sql: string) => {
    if (sql !== 'COMMIT') return exec(sql);
    db.exec = exec;
    throw new Error('disk full');
  };
}

// 08 §11.1: the pieces of large split counts are kept (ref/src/splits.ts), and give what counting again gives.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cidOf, DELETION_KIND, endsPiece, rawCid, slotFrom, Store, timeOf, timestamp, uriOf, type AnkhRecord } from '../../ref/src/index.ts';
import { DEFINITIONS, K, makeIdentity, record, storeWith, T0, text } from '../../ref/test/helpers.ts';
import { SqliteBackend } from '../src/sqlite.ts';

const people = ['ana', 'ben'].map((n) => makeIdentity('splits/' + n));
const KEY = rawCid(new Uint8Array(0));

function random(seed: number) {
  return (n: number) => {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
    return (seed >>> 12) % n;
  };
}

/** A record with a blank signature, which `put` doesn't check, made over until its id ends a piece, or doesn't. */
function make(fields: Record<string, unknown>, ends: boolean): AnkhRecord {
  for (let i = 0; ; i++) {
    const f = { ...fields, key: KEY, client: `app-${i}` };
    const id = cidOf(f);
    if (endsPiece(id) === ends) return { id, ...f, sig: 'A'.repeat(888) } as unknown as AnkhRecord;
  }
}

test('pieces that are kept follow what is stored, edited, deleted and expires, also while they are first read', () => {
  let now = T0 + 1_000_000;
  const backend = new SqliteBackend(':memory:');
  const s = storeWith(() => now, people, { backend, keepCountsFrom: 0, entriesAtATime: 7 });
  const rand = random(5);
  const one = <T>(xs: readonly T[]): T => xs[rand(xs.length)]!;
  const current = new Map<string, AnkhRecord>();
  const stored: AnkhRecord[] = [];

  const write = () => {
    now += rand(30) === 0 ? 3_600_000 : 1_000;
    const author = one(people).identity;
    // Often in the same millisecond as others, and often long ago.
    const at = timestamp(now - 1_000 * rand(3) - (rand(3) === 0 ? 1_000 * rand(2_000) : 0));
    const expires = rand(5) === 0 ? { expires: timestamp(now + 1_000 * (1 + rand(200))) } : {};
    const ends = rand(4) === 0;
    const op = rand(10);
    let e: AnkhRecord | undefined;
    if (op < 5) e = make({ author, kind: K.statement, published: at, ...expires, body: { content: 'x' } }, ends);
    else if (op < 8) {
      const body = { subject: one(people).identity, reactions: [one(['a', 'b'])] };
      const slot = slotFrom(DEFINITIONS.reaction, { author: '', body })!;
      const old = current.get(author + slot);
      e = make({ author, kind: K.reaction, slot, published: old && s.get(old.id) ? old.published : at, updated: timestamp(now), ...expires, body }, ends);
      current.set(author + slot, e);
    } else if (op === 8 && stored.length > 0) {
      const d = one(stored);
      e = make({ author: d.author, kind: DELETION_KIND, published: timestamp(now), body: d.slot === undefined ? { ids: [d.id] } : { addresses: [uriOf(d)] } }, ends);
    } else s.gone(backend.purgeExpired(timestamp(now)));
    if (e && s.put(e).ok && e.kind !== DELETION_KIND) stored.push(e);
  };

  for (let i = 0; i < 300; i++) write();
  const wheres = [{}, { kind: K.statement }, { kind: { $in: [K.statement, K.reaction] } }, { author: people[0]!.identity }, { kind: K.reaction, 'body.subject': people[1]!.identity }];
  const fresh = () => new Store(() => now, { backend, keepCountsFrom: Infinity });

  // Written to between the steps of the first read.
  let steps = 0;
  for (const where of wheres) {
    const it = s.splitting({ where, split: 4 });
    for (;;) {
      const { done, value } = it.next();
      if (done) {
        assert.deepEqual(value, fresh().split({ where, split: 4 }));
        break;
      }
      steps++;
      if (steps % 3 === 0) write();
      // Some expire as it goes on.
      now += 5_000;
    }
  }
  assert.ok(steps > 20);

  let whole = 0;
  const entries = backend.entries.bind(backend);
  backend.entries = (o) => {
    if (!o.after && !o.upto) whole++;
    return entries(o);
  };
  let split = 0;
  let sizes = 0;
  for (let i = 0; i < 500; i++) {
    write();
    // Some are asked for only now and then, so that much changes in between.
    wheres.forEach((where, j) => {
      if (j % 2 === 1 && i % 9 !== 0) return;
      const n = one([2, 3, 16, 256]);
      const times = one(stored.map(timeOf));
      const later = one(stored.map(timeOf));
      const asked = one<object>([
        where,
        where,
        { ...where, updated: { [one(['$gt', '$gte'])]: times } },
        { ...where, $and: [{ updated: { $gte: times, [one(['$lt', '$lte'])]: later } }] },
        { ...where, updated: { $gt: times }, $and: [{ updated: { $lt: later } }] },
        // Of several bounds, all are met.
        { ...where, updated: { $gte: times }, $and: [{ updated: { $gt: one([times, later]) } }] },
        { ...where, updated: { $lte: times }, $and: [{ updated: { $lt: one([times, later]) } }] },
      ]);
      const was = whole;
      const got = s.split({ where: asked, split: n });
      if (whole === was) split++;
      const want = fresh().split({ where: asked, split: n });
      sizes = Math.max(sizes, want.count);
      assert.deepEqual(got, want, 'round ' + i + ': ' + JSON.stringify(asked) + ' in ' + n);
    });
  }
  assert.ok(sizes > 100);
  assert.ok(split > 500, 'most were answered without reading it all: ' + split);
  backend.close();
});

test('what expires while pieces are first read is not in them', () => {
  let now = T0 + 1_000_000;
  const backend = new SqliteBackend(':memory:');
  const s = storeWith(() => now, people, { backend, keepCountsFrom: 0, entriesAtATime: 5 });
  for (let i = 0; i < 20; i++) {
    const expires = i === 1 || i === 18 ? { expires: timestamp(now + 1_000) } : {};
    s.put(make({ author: people[0]!.identity, kind: K.statement, published: timestamp(T0 + i), ...expires, body: { content: 'x' } }, i % 3 === 2));
  }
  const it = s.splitting({ where: { kind: K.statement }, split: 2 });
  assert.equal(it.next().done, false);
  now += 1_000;
  let last = it.next();
  while (!last.done) last = it.next();
  assert.equal(last.value.count, 18);
  backend.close();
});

test('a write that is undone leaves no piece of it', () => {
  const backend = new SqliteBackend(':memory:');
  const s = storeWith(T0 + 1_000_000, people, { backend, keepCountsFrom: 0 });
  const q = { where: { kind: K.statement }, split: 2 };
  const say = (at: number) => record(people[0]!, { at, body: text('x') });
  assert.equal(s.publish(say(1)).ok, true);
  assert.equal(s.split(q).count, 1);
  const { db } = backend;
  const exec = db.exec.bind(db);
  const insert = backend.insert.bind(backend);
  backend.insert = (...a) => {
    insert(...a);
    db.exec = (sql: string) => {
      if (sql !== 'COMMIT') return exec(sql);
      db.exec = exec;
      // It was asked for before the write is undone.
      assert.equal(s.split(q).count, 2);
      throw new Error('disk full');
    };
  };
  assert.throws(() => s.publish(say(2)), /disk full/);
  backend.insert = insert;
  assert.equal(s.split(q).count, 1);
  backend.close();
});

// 01 §8.1, 04 §5.2: undoing what a stolen key did, by its key record's `since`, and how long what's deleted can come back.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { b64u, cidOf, concat, timestamp } from '../src/codec.ts';
import { CIPHERTEXT_TYPE } from '../src/algs.ts';
import { DELETION_KIND, ERASURE_KIND, SIGNING_KEY_KIND, WRAP_KIND } from '../src/kinds.ts';
import { addressOf, createNobodyRecord, createRecord, type AnkhRecord } from '../src/record.ts';
import { BIN_DAYS, type PutResult, type Store, type StoreOptions } from '../src/store.ts';
import { at, K, makeIdentity, record, storeWith, T0, text } from './helpers.ts';

const nia = makeIdentity('rollback-nia');
const otto = makeIdentity('rollback-otto');
const DAY = 86_400_000;
const code = (r: PutResult) => (r.ok ? 'ok' : r.code);

/** A store with a clock: each record is sent when it says, in ms after T0, or a second after the last. Nia's phone has key 0, and her laptop key 1. */
function world(options: StoreOptions = {}) {
  let ms = 0;
  const s = storeWith(() => T0 + ms, [nia, otto], options);
  assert.equal(code(s.publish(nia.issue(1))), 'ok');
  return {
    s,
    at: (to: number) => (ms = to),
    /** Send a record at a time, and finish what it set off. */
    send(e: AnkhRecord, to = ms + 1_000): string {
      ms = to;
      const r = s.publish(e);
      while (!s.settled) s.rollBack();
      return code(r);
    },
    ids: (where: object = {}, more: object = {}) => s.query({ where: { author: nia.identity, kind: { $ne: SIGNING_KEY_KIND }, ...where }, limit: 500, ...more } as never).map((e) => e.id).sort(),
  };
}

const stolen = (since: number | undefined, updated: number) => nia.issue(0, { at: updated, edits: nia.issue(0), revoked: 'compromised', since });
const delIds = (ids: string[], ms: number, n = 0) => record(nia, { kind: DELETION_KIND, at: ms, n, body: { ids } });
const delAddresses = (addresses: string[], ms: number, n = 0) => record(nia, { kind: DELETION_KIND, at: ms, n, body: { addresses } });
const sorted = (...es: AnkhRecord[]) => es.map((e) => e.id).sort();

test('what a stolen key deleted, edited and wrote is undone, by when it was received, and nothing else (01 §8.1)', () => {
  for (const batch of [Infinity, 1]) {
    const w = world({ rollback: { batch } });
    const kept = record(nia, { at: 1_000, body: text('Hello.') });
    const regretted = record(nia, { at: 2_000, body: text('Oops.') });
    const v1 = record(nia, { slot: 'about', at: 3_000, body: { title: 'Nia' } });
    const byLaptop = record(nia, { slot: 'garden', at: 3_500, n: 1, body: { title: 'Garden' } });
    const mine = delIds([regretted.id], 4_000);
    for (const e of [kept, regretted, v1, byLaptop, mine]) assert.equal(w.send(e), 'ok');
    const before = w.ids();

    // Stolen at 50 s. The thief backdates what they can.
    const theirs = [
      delIds([kept.id], 100),
      record(nia, { slot: 'about', at: 60_000, edits: v1, body: { title: 'Buy my coin' } }),
      delAddresses([addressOf(byLaptop)], 61_000),
      record(nia, { at: 2_500, body: text('A scam.') }),
      record(nia, { slot: 'scam', at: 62_000, body: { title: 'Another' } }),
    ];
    theirs.forEach((e, i) => assert.equal(w.send(e, 60_000 + i * 1_000), 'ok'));
    const later = record(nia, { at: 65_000, n: 1, body: text('Has anyone seen my phone?') });
    assert.equal(w.send(later, 65_000), 'ok');
    assert.deepEqual(w.ids(), sorted(mine, theirs[0]!, theirs[1]!, theirs[2]!, theirs[3]!, theirs[4]!, later));
    const received = w.s.metaOf(v1, 'received');

    assert.equal(w.send(stolen(50_000, 70_000), 70_000), 'ok');
    assert.deepEqual(w.ids(), [...before, later.id].sort());
    assert.equal(w.s.current(addressOf(v1))?.id, v1.id);
    assert.equal(w.s.metaOf(v1, 'received'), received, 'what comes back was received when it was');
    // What came back arrives anew for those who go by seq: what was deleted, and the version that's current again.
    const news = w.s.query({ where: { 'meta.seq': { $gt: w.s.metaOf(w.s.current(addressOf(nia.issue(0)))!, 'seq') as number } } });
    assert.deepEqual(sorted(...news), sorted(kept, v1, byLaptop));

    // The key is frozen as any compromised one, and its deletions are as if they were never made.
    assert.equal(w.send(theirs[3]!), 'key-revoked');
    assert.deepEqual(w.s.query({ where: { 'meta.deletes': kept.id } }), []);
    assert.equal(w.send(regretted), 'key-revoked');
    assert.deepEqual(w.s.publish(kept), { ok: true, duplicate: true });
    // What came back can be deleted again.
    assert.equal(w.send(delIds([kept.id], 80_000, 1)), 'ok');
    assert.equal(w.s.get(kept.id), undefined);
  }
});

test('since can be changed, and does nothing without revoked (01 §8.1)', () => {
  const w = world({ rollback: { batch: 1 } });
  const said = record(nia, { at: 1_000, body: text('Hello.') });
  const own = delIds([said.id], 10_000);
  const scam = record(nia, { at: 20_000, body: text('A scam.') });
  for (const [e, ms] of [[said, 1_000], [own, 10_000], [scam, 20_000]] as const) assert.equal(w.send(e, ms), 'ok');

  assert.equal(w.send(nia.issue(0, { at: 29_000, edits: nia.issue(0), since: 0 }), 29_000), 'ok');
  assert.deepEqual(w.ids(), sorted(own, scam), 'nothing is undone of a key that isn\'t revoked');
  assert.equal(w.send(stolen(undefined, 30_000), 30_000), 'ok');
  assert.deepEqual(w.ids(), sorted(own, scam), 'nor of one that says no time');
  assert.equal(w.send(stolen(5_000, 31_000), 31_000), 'ok');
  assert.deepEqual(w.ids(), sorted(said));
  assert.equal(w.send(stolen(15_000, 32_000), 32_000), 'ok');
  assert.deepEqual(w.ids(), sorted(own), 'her own deletion counts again');
  assert.equal(w.send(stolen(undefined, 33_000), 33_000), 'ok');
  assert.deepEqual(w.ids(), sorted(own, scam));
  // An older version says nothing.
  assert.equal(w.send(stolen(5_000, 31_500), 34_000), 'ok');
  assert.deepEqual(w.ids(), sorted(own, scam));
});

test('of two deletions of a thing, the one that wasn\'t undone holds (04 §5)', () => {
  const w = world();
  const said = record(nia, { at: 1_000, body: text('Hello.') });
  const page = record(nia, { slot: 'about', at: 1_500, body: { title: 'Nia' } });
  const thief = [delIds([said.id], 10_000), delAddresses([addressOf(page)], 10_000)];
  const owner = [delIds([said.id], 11_000, 1), delAddresses([addressOf(page)], 9_000, 1)];
  let ms = 1_000;
  for (const e of [said, page]) w.send(e, ms++);
  for (const e of [...thief, ...owner]) assert.equal(w.send(e, (ms += 10_000)), 'ok');
  assert.equal(w.send(stolen(5_000, 90_000), 90_000), 'ok');
  assert.deepEqual(w.ids(), sorted(...owner));
  assert.equal(w.s.get(said.id), undefined);
});

test('what someone else wrote, and the thief deleted as one of its deleters, comes back (03 §3.6)', () => {
  const w = world();
  const wrap = createNobodyRecord({ kind: WRAP_KIND, published: at(1_000), body: { to: nia.identity, kind: K.statement, key: cidOf({}), ciphertext: b64u.encode(concat(CIPHERTEXT_TYPE, new Uint8Array(1585))) } });
  w.at(1_000);
  assert.equal(code(w.s.publish(wrap, otto.identity)), 'ok');
  assert.equal(w.send(delIds([wrap.id], 10_000), 10_000), 'ok');
  assert.equal(w.s.get(wrap.id), undefined);
  assert.equal(w.send(stolen(5_000, 20_000), 20_000), 'ok');
  assert.equal(w.s.get(wrap.id)?.id, wrap.id);
});

test('nothing comes back after 30 days, an erasure, or its own expires (04 §5.1, §5.2)', () => {
  const said = record(nia, { at: 1_000, body: text('Hello.') });
  const brief = record(nia, { at: 1_000, expires: 15_000, body: text('For now.') });
  const made = (options = {}) => {
    const w = world(options);
    for (const e of [said, brief]) assert.equal(w.send(e, 1_000), 'ok');
    assert.equal(w.send(delIds([said.id, brief.id], 10_000), 10_000), 'ok');
    return w;
  };
  const late = made();
  late.at(10_000 + BIN_DAYS * DAY);
  late.s.emptyBin();
  assert.equal(late.send(stolen(5_000, 20_000)), 'ok');
  assert.deepEqual(late.ids(), sorted(said), 'on the last day it does, but not what has expired');

  const tooLate = made();
  tooLate.at(10_001 + BIN_DAYS * DAY);
  tooLate.s.emptyBin();
  assert.equal(tooLate.send(stolen(5_000, 20_000)), 'ok');
  assert.deepEqual(tooLate.ids(), []);

  const erased = made();
  const erasure = createRecord({ author: nia.identity, signer: nia.root, kind: ERASURE_KIND, published: at(12_000), body: { identity: nia.identity } });
  assert.equal(erased.send(erasure, 12_000), 'ok');
  assert.equal(erased.send(stolen(5_000, 20_000), 20_000), 'ok');
  assert.deepEqual(erased.ids(), sorted(erasure));
});

test('a since that was set can be changed only so often, and a first one always (01 §8.1)', () => {
  const w = world({ rollback: { every: 60_000 } });
  assert.equal(w.send(stolen(undefined, 10_000), 10_000), 'ok');
  assert.equal(w.send(stolen(5_000, 11_000), 11_000), 'ok');
  w.at(12_000);
  const r = w.s.publish(stolen(6_000, 12_000));
  assert.ok(!r.ok && r.code === 'rate-limited' && r.retryAfter === 59, JSON.stringify(r));
  assert.equal(w.send(stolen(5_000, 13_000), 13_000), 'ok', 'the same one is no change');
  assert.equal(w.send(stolen(6_000, 74_000), 74_000), 'ok');
});

test('streams hear of what came back, and what went (08 §10)', () => {
  const w = world();
  const said = record(nia, { at: 1_000, body: text('Hello.') });
  const v1 = record(nia, { slot: 'about', at: 2_000, body: { title: 'Nia' } });
  const v2 = record(nia, { slot: 'about', at: 11_000, edits: v1, body: { title: 'Buy my coin' } });
  const scam = record(nia, { at: 12_000, body: text('A scam.') });
  for (const [e, ms] of [[said, 1_000], [v1, 2_000], [delIds([said.id], 10_000), 10_000], [v2, 11_000], [scam, 12_000]] as const) assert.equal(w.send(e, ms), 'ok');
  const live = w.s.live({ where: { kind: { $in: [K.statement, K.essay] } } } as never);
  w.at(20_000);
  assert.equal(code(w.s.publish(stolen(5_000, 20_000))), 'ok');
  assert.deepEqual(w.s.cameBack().flatMap((e) => live.arrive(e)).map((m) => [m.event, m.data.id]), [['record', v1.id], ['record', said.id]]);
  assert.deepEqual(live.gone(), [{ event: 'gone', data: { id: scam.id } }]);
});

test('after any number of changes, a rolled back store has what one has that never took the key\'s later records', () => {
  let seed = 7;
  const rand = (n: number) => {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
    return (seed >>> 8) % n;
  };
  const visible = (s: Store) =>
    ['current', 'all'].map((versions) => s.query({ where: { kind: { $ne: SIGNING_KEY_KIND } }, versions, limit: 500 } as never).map((e) => e.id).sort());
  for (let round = 0; round < 8; round++) {
    const w = world({ rollback: { batch: 1 + rand(5) } });
    const times = [20_000, 5_000 + 1_000 * rand(30)];
    const models = times.map(() => world());
    const sent: AnkhRecord[] = [];
    for (let i = 1; i <= 30; i++) {
      const ms = i * 1_000;
      const n = rand(3) === 0 ? 1 : 0;
      const what = rand(10);
      let e: AnkhRecord;
      const pages = sent.filter((x) => x.slot !== undefined);
      const said = sent.filter((x) => x.kind === K.statement);
      if (what < 3 || sent.length < 4) e = record(nia, { at: ms - 500 * rand(3), n, body: text(`${round} ${i}`) });
      else if (what < 7) e = record(nia, { slot: `s${rand(4)}`, at: ms - 1_500 * rand(3), published: ms - 1_500 * 3, n, body: { title: `${round} ${i}` } });
      else if (what < 9 && said.length > 0) e = delIds([said[rand(said.length)]!.id], ms - rand(3_000), n);
      else if (pages.length > 0) e = delAddresses([addressOf(pages[rand(pages.length)]!)], ms - rand(3_000), n);
      else continue;
      // What was refused for a deletion that is undone later was never here to come back.
      if (w.send(e, ms) !== 'ok') continue;
      sent.push(e);
      models.forEach((m, j) => {
        m.at(ms);
        if (n === 1 || ms <= times[j]!) assert.equal(m.send(e, ms), 'ok');
      });
    }
    // One time, then the other, and the first again.
    [0, 1, 0].forEach((j, i) => {
      assert.equal(w.send(stolen(times[j]!, 40_000 + i), 40_000 + i * 1_000), 'ok');
      assert.deepEqual(visible(w.s), visible(models[j]!.s), `round ${round}, since ${timestamp(T0 + times[j]!)}`);
    });
  }
});

test('what an expired version replaced comes back only if that is undone (04 §4, 01 §8.1)', () => {
  const w = world();
  const page = (ms: number, title: string, more: object = {}) => record(nia, { slot: 'about', at: ms, body: { title }, ...more });
  const v1 = page(1_000, 'one');
  const v2 = page(3_000, 'two', { edits: v1, expires: 20_000 });
  const between = page(2_000, 'between', { edits: v1 });
  assert.equal(w.send(v1, 1_000), 'ok');
  assert.equal(w.send(v2, 10_000), 'ok');
  assert.deepEqual(w.ids(), [v2.id]);
  w.at(30_000);
  assert.deepEqual(w.ids(), []);
  assert.deepEqual([w.send(v1), w.send(between), w.send(v2)], ['expired', 'expired', 'expired']);
  // A thief's edit that expired hid it: that's undone as any other is, and may be done again.
  assert.equal(w.send(stolen(5_000, 40_000), 40_000), 'ok');
  assert.deepEqual(w.ids(), [v1.id]);
  assert.equal(w.send(stolen(15_000, 41_000), 41_000), 'ok');
  assert.deepEqual(w.ids(), []);
  // One made later is taken, whatever expired.
  const v3 = page(42_000, 'three', { edits: v1, n: 1 });
  assert.equal(w.send(v3, 42_000), 'ok');
  assert.deepEqual(w.ids(), [v3.id]);
  // Deleting the address reaches what is out of sight.
  assert.equal(w.send(delAddresses([addressOf(v1)], 43_000, 1), 43_000), 'ok');
  assert.equal(w.send(page(44_000, 'four', { edits: v1, n: 1 })), 'deleted');
});

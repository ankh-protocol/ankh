// Conformance fixtures for docs/http-sync.md. These exercise checkpoints and
// the real reference store's admission, not a network relay or an SSE server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { concat, digest, digestBytes, isDigest, utf8 } from '../src/codec.ts';
import { addressOf, type Event } from '../src/event.ts';
import { Store } from '../src/store.ts';
import { event, makeIdentity, T0 } from './helpers.ts';

type Step = { ids: string[] } | { copy: [number, number] };
type View =
  | { type: 'same'; root: string }
  | { type: 'snapshot'; root: string; ids: string[] }
  | { type: 'delta'; root: string; base: string; steps: Step[] };

const raw = (id: string) => digestBytes(id).subarray(2);
const viewRoot = (ids: string[]) => digest(concat(utf8('ankh/http-view/v1\0'), ...ids.map(raw)));
const snapshot = (ids: string[]): View => ({ type: 'snapshot', root: viewRoot(ids), ids });
const bucketRoot = (lane: number, bucket: number, ids: string[]) =>
  digest(concat(utf8('ankh/http-repair-bucket/v1\0'), Uint8Array.of(lane, bucket), ...ids.slice().sort().map(raw)));

function commitView(previous: string[] | undefined, view: View, initial = true): string[] {
  let ids: string[] = [];
  if (view.type === 'same') {
    assert.ok(initial && previous !== undefined && viewRoot(previous) === view.root);
    return previous;
  }
  if (view.type === 'snapshot') ids = view.ids.slice();
  else {
    assert.ok(previous !== undefined && viewRoot(previous) === view.base, 'wrong base');
    for (const step of view.steps) {
      if ('copy' in step) {
        const [start, count] = step.copy;
        assert.ok(Number.isSafeInteger(start) && Number.isSafeInteger(count) &&
          start >= 0 && count > 0 && start <= previous.length &&
          count <= previous.length - start, 'bad copy');
        ids.push(...previous.slice(start, start + count));
      } else {
        assert.ok(step.ids.length > 0, 'empty literal run');
        ids.push(...step.ids);
      }
      assert.ok(ids.length <= 16_384, 'oversize view');
    }
  }
  assert.ok(ids.length <= 16_384 && ids.every(isDigest));
  assert.equal(new Set(ids).size, ids.length, 'duplicate ids');
  assert.equal(viewRoot(ids), view.root, 'wrong root');
  return ids;
}

const who = makeIdentity('http-sync/author');
const key = who.issue(0);
const relay = (now = () => T0 + 100) => {
  const s = new Store(now);
  assert.ok(s.publish(key).ok);
  return s;
};

const P = event(who, { slot: 'history', at: 1 });
const B = event(who, { slot: P.slot, prev: P, at: 2 });
const C = event(who, { slot: P.slot, prev: B, at: 3 });
const D = event(who, { slot: P.slot, prev: B, at: 4 });
const M = event(who, { slot: P.slot, prev: [C, D], at: 5 });

test('view and repair domains have independent fixed vectors', () => {
  const zero = '1220' + '00'.repeat(32);
  const ones = '1220' + '01'.repeat(32);
  assert.equal(viewRoot([]), '1220a1a6f6e9c09eadbc96996a870227a7eee93723e62f565e923aba31c8650c7121');
  assert.equal(bucketRoot(2, 0, [ones, zero]), '1220513844d2aafe7fa5a1c3777e4da0d7b06b715c7aeaad832f40eac3dfccec7f25');
  assert.notEqual(viewRoot([zero, ones]), viewRoot([ones, zero]));
  assert.notEqual(bucketRoot(1, 0, [zero, ones]), bucketRoot(2, 0, [zero, ones]));
});

test('view commits use the old list and reject bad deltas atomically', () => {
  const before = [P.id, B.id, C.id, D.id];
  const after = [M.id, P.id, B.id, D.id];
  const delta: View = { type: 'delta', base: viewRoot(before), root: viewRoot(after),
    steps: [{ ids: [M.id] }, { copy: [0, 2] }, { copy: [3, 1] }] };
  assert.deepEqual(commitView(before, delta), after);
  assert.throws(() => commitView(undefined, delta), /wrong base/);
  assert.throws(() => commitView(before, { ...delta, root: viewRoot(before) }), /wrong root/);
  assert.throws(() => commitView(before, { ...delta, steps: [{ copy: [3, 2] }] }), /bad copy/);
  assert.throws(() => commitView(before, { ...delta, steps: [{ copy: [0, 1] }, { ids: [P.id] }] }), /duplicate/);
  assert.deepEqual(before, [P.id, B.id, C.id, D.id]);
  assert.deepEqual(commitView(before, snapshot([])), []);
});

test('expiry changes a limited view with no new publish; a cold base can reset', () => {
  let now = T0 + 4;
  const s = relay(() => now);
  const older = event(who, { slot: 'old', at: 1 });
  const middle = event(who, { slot: 'middle', at: 2 });
  const newest = event(who, { slot: 'new', at: 3, expires: 5 });
  for (const e of [older, middle, newest]) assert.ok(s.publish(e).ok);
  const q = { where: { kind: 'post' }, limit: 2 };
  const ids = () => s.query(q).map(e => e.id);
  const committed = commitView(undefined, snapshot(ids()));
  assert.deepEqual(committed, [newest.id, middle.id]);
  now = T0 + 5;
  assert.deepEqual(ids(), [middle.id, older.id]);
  // Last emitted delta may have been lost. With no cached base the relay can
  // still send the authoritative new list; the old list is not a log cursor.
  assert.deepEqual(commitView(committed, snapshot(ids())), [middle.id, older.id]);
});

test('same top event is not the same repair inventory; a signed fork survives', () => {
  const source = relay(), receiver = relay();
  for (const s of [source, receiver]) for (const e of [P, B, D]) assert.ok(s.publish(e).ok);
  const fork = source.publish(C);
  assert.ok(fork.ok && fork.forked?.includes(D.id));
  const top = { where: { kind: 'post' }, limit: 1, sort: { updated: -1 as const } };
  assert.deepEqual(source.query(top).map(e => e.id), [D.id]);
  assert.deepEqual(receiver.query(top).map(e => e.id), [D.id]);
  const all = { versions: 'all', where: { kind: 'post' } };
  const id = (e: Event) => e.id;
  const offered = (s: Store) => s.query(all).map(id).filter(e => e[4] === C.id[4]);
  const bucket = parseInt(C.id[4]!, 16);
  assert.notEqual(bucketRoot(2, bucket, offered(source)), bucketRoot(2, bucket, offered(receiver)));
  const imported = receiver.publish(C);
  assert.ok(imported.ok && imported.forked?.includes(D.id));
  assert.deepEqual(receiver.heads(addressOf(P)).map(id).sort(), [C.id, D.id].sort());
});

test('fetching a retained suffix is not admitting it on a cold relay', () => {
  const warm = relay(), cold = relay();
  for (const e of [P, B]) assert.ok(warm.publish(e).ok);
  const fetched = [M, D, C];
  for (const e of fetched) {
    const result = cold.publish(e);
    assert.ok(!result.ok && result.code === 'missing');
    assert.equal(cold.get(e.id), undefined);
  }
  const offered = new Set(fetched.map(e => e.id));
  const frontier = new Set(fetched.flatMap(e => e.prev ?? []).filter(id => !offered.has(id)));
  assert.deepEqual([...frontier], [B.id]);
  for (const e of [C, D, M]) assert.ok(warm.publish(e).ok);
  // Archive dependencies may themselves arrive out of order.
  const gap = cold.publish(B);
  assert.ok(!gap.ok && gap.code === 'missing' && gap.missing.includes(P.id));
  for (const e of [P, B, C, D, M]) assert.ok(cold.publish(e).ok);
  for (const s of [warm, cold]) assert.deepEqual(s.heads(addressOf(P)).map(e => e.id), [M.id]);
});

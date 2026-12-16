// docs/http-sync.md: checkpoints, inventory pages and admission, without HTTP.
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
const bucketRoot = (lane: number, bucket: string, ids: string[]) =>
  digest(concat(utf8('ankh/http-repair-bucket/v1\0'), Uint8Array.of(lane, parseInt(bucket, 16)), ...ids.map(raw)));
const id = (e: Event) => e.id;

function commitView(previous: string[] | undefined, view: View, initial = true): string[] {
  if (view.type === 'same') {
    assert.ok(initial && previous && viewRoot(previous) === view.root, 'unexpected same');
    return previous;
  }

  const ids: string[] = [];
  function append(run: string[], start = 0, count = run.length) {
    assert.ok(count <= 16_384 - ids.length, 'oversize view');
    for (let i = start; i < start + count; i++) ids.push(run[i]!);
  }

  if (view.type === 'snapshot') append(view.ids);
  else {
    assert.ok(previous && viewRoot(previous) === view.base, 'wrong base');
    for (const step of view.steps) {
      if ('copy' in step) {
        const [start, count] = step.copy;
        assert.ok(Number.isSafeInteger(start) && start >= 0 &&
          Number.isSafeInteger(count) && count > 0 && count <= previous.length - start, 'bad copy');
        append(previous, start, count);
      } else {
        assert.ok(step.ids.length > 0, 'empty literal run');
        append(step.ids);
      }
    }
  }
  assert.ok(ids.every(isDigest), 'invalid id');
  assert.equal(new Set(ids).size, ids.length, 'duplicate ids');
  assert.equal(viewRoot(ids), view.root, 'wrong root');
  return ids;
}

type Bucket = { bucket: string; count: number; root: string };
type Page = { ids: string[]; next?: string };

function missingPosts(local: string[], { bucket, count, root }: Bucket, page: (after?: string) => Page) {
  if (local.length === count && bucketRoot(2, bucket, local) === root) return [];

  const ids: string[] = [];
  const cursors = new Set<string>();
  let after: string | undefined;
  do {
    const { ids: run, next } = page(after);
    assert.ok(run.length && run.length <= count - ids.length, 'bad page size');
    for (const value of run) {
      assert.ok(isDigest(value) && value[4] === bucket, 'wrong bucket');
      assert.ok(value > (ids.at(-1) ?? ''), 'out of order');
      ids.push(value);
    }
    if (next !== undefined) {
      assert.ok(next && !cursors.has(next), 'bad cursor');
      cursors.add(next);
    }
    after = next;
  } while (after !== undefined);
  assert.equal(ids.length, count, 'wrong count');
  assert.equal(bucketRoot(2, bucket, ids), root, 'wrong root');
  const held = new Set(local);
  return ids.filter((value) => !held.has(value));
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

const zero = '1220' + '00'.repeat(32);
const ones = '1220' + '01'.repeat(32);
const data = { bucket: '0', count: 2, root: '1220513844d2aafe7fa5a1c3777e4da0d7b06b715c7aeaad832f40eac3dfccec7f25' };

test('view and bucket roots hash the raw digests in order, with different prefixes', () => {
  assert.equal(viewRoot([]), '1220a1a6f6e9c09eadbc96996a870227a7eee93723e62f565e923aba31c8650c7121');
  assert.equal(viewRoot([zero, ones]), '12203dac67b353738b2a68a69a03e071cef063b3781c99851e168b42f1c94e5cb564');
  assert.notEqual(viewRoot([zero, ones]), viewRoot([ones, zero]));
  assert.equal(bucketRoot(2, '0', [zero, ones]), data.root);
  assert.notEqual(bucketRoot(1, '0', [zero, ones]), data.root);
});

test('a matching bucket needs no pages; a mismatch needs the whole bucket', () => {
  assert.deepEqual(missingPosts([zero, ones], data, () => assert.fail('requested a page')), []);
  const first = { ids: [zero], next: 'more' };
  const page = (after?: string) => after === 'more' ? { ids: [ones] } : first;
  assert.deepEqual(missingPosts([zero], data, page), [ones]);
  assert.throws(() => missingPosts([], data, () => ({ ids: [zero] })), /wrong count/);
  assert.throws(() => missingPosts([], data, (after) => after ? { ids: [zero] } : first), /out of order/);
  assert.throws(() => missingPosts([], data, (after) => after ? { ids: [ones], next: 'more' } : first), /bad cursor/);
  assert.throws(() => missingPosts([], data, () => ({ ids: [zero, '1220' + 'ff'.repeat(32)] })), /wrong bucket/);
  assert.throws(() => missingPosts([], { ...data, root: zero }, page), /wrong root/);
});

test('view commits use the old list and reject bad deltas atomically', () => {
  const before = [P.id, B.id, C.id, D.id];
  const after = [M.id, P.id, B.id, D.id];
  const delta: View = { type: 'delta', base: viewRoot(before), root: viewRoot(after),
    steps: [{ ids: [M.id] }, { copy: [0, 2] }, { copy: [3, 1] }] };
  assert.deepEqual(commitView(before, delta), after);
  assert.throws(() => commitView(after, delta), /wrong base/);
  assert.throws(() => commitView(before, { ...delta, steps: [{ ids: [] }] }), /empty literal/);
  assert.throws(() => commitView(before, { ...delta, steps: [{ copy: [0, 0] }] }), /bad copy/);
  assert.throws(() => commitView(before, { ...delta, steps: [{ ids: Array(16_385).fill(P.id) }] }), /oversize/);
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
  const first = snapshot(s.query(q).map(id));
  now = T0 + 5;
  const committed = commitView(undefined, first);
  assert.deepEqual(committed, [newest.id, middle.id]);
  const same = { type: 'same', root: first.root } as const;
  assert.deepEqual(commitView(committed, same), committed);
  assert.throws(() => commitView(undefined, same), /unexpected same/);
  assert.throws(() => commitView(committed, same, false), /unexpected same/);

  const current = s.query(q).map(id);
  assert.deepEqual(current, [middle.id, older.id]);
  const delta: View = { type: 'delta', base: first.root, root: viewRoot(current),
    steps: [{ copy: [1, 1] }, { ids: [older.id] }] };
  assert.deepEqual(commitView(committed, delta, false), current);
  assert.throws(() => commitView(current, same), /unexpected same/);
  // If the delta never arrived and the relay lost its base, a snapshot gives the same answer.
  assert.deepEqual(commitView(committed, snapshot(current)), current);
});

test('same top event is not the same repair inventory; a signed fork survives', () => {
  const source = relay(), receiver = relay();
  for (const s of [source, receiver]) for (const e of [P, B, D]) assert.ok(s.publish(e).ok);
  const fork = source.publish(C);
  assert.ok(fork.ok && fork.forked?.includes(D.id));
  const top = { where: { kind: 'post' }, limit: 1, sort: { updated: -1 as const } };
  assert.deepEqual(source.query(top).map(id), [D.id]);
  assert.deepEqual(receiver.query(top).map(id), [D.id]);
  const all = { versions: 'all', where: { kind: 'post' } };
  const local = receiver.query(all).map(id).sort();
  const offered = source.query(all).map(id).sort();
  const missing: string[] = [];
  for (const [bucket, ids] of Map.groupBy(offered, (value) => value[4]!)) {
    const entry = { bucket, count: ids.length, root: bucketRoot(2, bucket, ids) };
    missing.push(...missingPosts(local.filter((value) => value[4] === bucket), entry, () => ({ ids })));
  }
  assert.deepEqual(missing, [C.id]);
  const fetched = source.query({ versions: 'all', where: { id: { $in: missing } } });
  assert.deepEqual(fetched.map(id), missing);
  assert.deepEqual(receiver.publish(fetched[0]), { ok: true, forked: [D.id] });
  assert.deepEqual(receiver.heads(addressOf(P)).map(id).sort(), [C.id, D.id].sort());
});

test('a pruned history leaves only the first missing predecessor to fetch', () => {
  const warm = relay(), cold = relay();
  for (const e of [P, B]) assert.ok(warm.publish(e).ok);

  function admit(s: Store, pending: Event[]) {
    let missing: Set<string>;
    let before: number;
    do {
      before = pending.length;
      missing = new Set();
      pending = pending.filter((e) => {
        const result = s.publish(e);
        if (result.ok) return false;
        assert.equal(result.code, 'missing');
        for (const value of result.missing) missing.add(value);
        return true;
      });
    } while (pending.length && pending.length < before);
    for (const e of pending) missing.delete(e.id);
    return { pending, missing: [...missing] };
  }

  const fetched = [M, D, C];
  const done = { pending: [], missing: [] };
  assert.deepEqual(admit(warm, fetched), done);
  const suffix = admit(cold, fetched);
  assert.deepEqual(suffix, { pending: fetched, missing: [B.id] });
  for (const e of fetched) assert.equal(cold.get(e.id), undefined);
  const archive = admit(cold, [...suffix.pending, B]);
  assert.deepEqual(archive, { pending: [...fetched, B], missing: [P.id] });
  assert.deepEqual(cold.heads(addressOf(P)), []);
  assert.deepEqual(admit(cold, [...archive.pending, P]), done);
  for (const s of [warm, cold]) assert.deepEqual(s.heads(addressOf(P)).map(id), [M.id]);
});

test('repair applies deletions to local posts and checks later imports against known revocations', () => {
  const receiver = relay();
  assert.ok(receiver.publish(P).ok);
  const retired = who.issue(0, { at: 10, prev: key, revoked: 'retired' });
  assert.ok(receiver.publish(retired).ok);
  const deletion = event(who, { kind: 'deletion', slot: 'gone', at: 6, body: { delete: [addressOf(P)] } });
  assert.ok(receiver.publish(deletion).ok);
  assert.equal(receiver.get(P.id), undefined);
  const replay = receiver.publish(P);
  assert.ok(!replay.ok && replay.code === 'deleted');
  const late = receiver.publish(event(who, { slot: 'later', at: 10 }));
  assert.ok(!late.ok && late.code === 'key-revoked');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addressKey, createRotation, type Event } from '../src/event.ts';
import { headsOf, newest, okMessage, Store } from '../src/store.ts';
import { event, makeIdentity, T0 } from './helpers.ts';

const erin = makeIdentity('erin');
const me = erin.identity;

function ev(o: Parameters<typeof event>[1]): Event {
  return event(erin, o);
}

function store(now = T0 + 1_000_000) {
  return new Store(() => now);
}

test('compare-and-swap: concurrent edits conflict instead of overwriting', () => {
  const s = store();
  const v1 = ev({ kind: 'profile', slot: '', tags: [['name', 'Erin']] });
  assert.deepEqual(s.publish(v1), { ok: true });
  assert.deepEqual(s.publish(v1), { ok: true, duplicate: true });

  // A second first version at the same address (a client that hadn't synced).
  const r0 = s.publish(ev({ kind: 'profile', slot: '', at: 5, tags: [['name', 'Someone else']] }));
  assert.deepEqual(r0.ok ? [] : (r0 as { heads: string[] }).heads, [v1.id]);

  // The phone edits; the laptop edits the same version without seeing it.
  const phoneEdit = ev({ kind: 'profile', slot: '', at: 10, prev: v1.id, tags: [['name', 'Erin']], content: 'hi' });
  const laptopEdit = ev({ kind: 'profile', slot: '', at: 11, prev: v1.id, tags: [['name', 'Erin G.']] });
  assert.equal(s.publish(phoneEdit).ok, true);
  const r = s.publish(laptopEdit);
  assert.deepEqual(r.ok ? [] : (r as { heads: string[] }).heads, [phoneEdit.id]);
  assert.match(okMessage(laptopEdit.id, r)[3], new RegExp(`^conflict: ${phoneEdit.id} `));

  // The laptop merges and retries on top of the head.
  const merged = ev({ kind: 'profile', slot: '', at: 12, prev: phoneEdit.id, tags: [['name', 'Erin G.']], content: 'hi' });
  assert.equal(s.publish(merged).ok, true);
  assert.deepEqual(s.heads(addressKey(me, 'profile', '')).map((e) => e.id), [merged.id]);
});

test('an edit whose earlier versions the store never saw is a conflict with no heads', () => {
  const s = store();
  const v1 = ev({ slot: 'a' });
  const r = s.publish(ev({ slot: 'a', at: 1, prev: v1.id }));
  assert.match(okMessage('x', r)[3], /^conflict: prev is not/);
});

test('queries return heads by default, ordered by when the address was first posted', () => {
  const s = store();
  const old = ev({ slot: '01a', content: 'old' });
  const newer = ev({ slot: '01b', at: 100, content: 'newer' });
  const oldEdited = ev({ slot: '01a', at: 200, prev: old.id, content: 'old, edited' });
  for (const e of [old, newer, oldEdited]) assert.equal(s.publish(e).ok, true);

  assert.deepEqual(s.query({ authors: [me], kinds: ['note'] }).map((e) => e.content), ['newer', 'old, edited']);
  assert.deepEqual(s.query({ kinds: ['note'], slots: ['01a'], versions: 'all' }).map((e) => e.content), ['old, edited', 'old']);
  assert.deepEqual(s.query({ kinds: ['note'], since: T0 + 50 }).map((e) => e.content), ['newer']);
  assert.deepEqual(s.query({ kinds: ['note'], limit: 1 }).map((e) => e.content), ['newer']);
});

test('slots and tags of any name can be filtered', () => {
  const s = store();
  const bob = 'b0'.repeat(32);
  const follow = ev({ kind: 'follow', slot: bob });
  const tagged = ev({ slot: 'x', at: 1, tags: [['topic', 'pq'], ['t', 'ankh']] });
  for (const e of [follow, tagged]) s.publish(e);
  assert.deepEqual(s.query({ kinds: ['follow'], slots: [bob] }).map((e) => e.id), [follow.id]);
  assert.deepEqual(s.query({ '#topic': ['pq'] }).map((e) => e.id), [tagged.id]);
  assert.deepEqual(s.query({ '#topic': ['nope'] }), []);
  assert.equal(s.publish(ev({ kind: 'follow', slot: bob, at: 5 })).ok, false, 'no duplicate follows');
});

test('deletion removes every version, refuses them again, and allows a later restart', () => {
  const s = store();
  const v1 = ev({ slot: 'gone', content: 'v1' });
  const v2 = ev({ slot: 'gone', at: 1, prev: v1.id, content: 'v2' });
  for (const e of [v1, v2]) s.publish(e);
  const del = ev({ kind: 'deletion', slot: 'del-1', at: 10, tags: [['a', me, 'note', 'gone']] });
  assert.equal(s.publish(del).ok, true);

  assert.deepEqual(s.query({ kinds: ['note'], versions: 'all' }), []);
  assert.equal(s.get(v1.id), undefined);
  assert.equal((s.publish(v1) as { code: string }).code, 'deleted');
  assert.equal((s.publish(v2) as { code: string }).code, 'deleted');
  assert.deepEqual(s.query({ kinds: ['deletion'] }).map((e) => e.id), [del.id], 'the tombstone stays');
  assert.equal(s.publish(ev({ slot: 'gone', at: 20, content: 'new start' })).ok, true);
});

test('expired events are refused and stop being served', () => {
  let now = T0 + 10_000;
  const s = new Store(() => now);
  const typing = ev({ kind: 'typing', slot: 't', expires: T0 + 30_000 });
  assert.equal(s.publish(typing).ok, true);
  assert.equal(s.query({ kinds: ['typing'] }).length, 1);
  now = T0 + 30_000;
  assert.equal(s.query({ kinds: ['typing'] }).length, 0);
  assert.equal(s.get(typing.id), undefined);
  assert.equal((s.publish(ev({ kind: 'typing', slot: 't2', expires: T0 + 20_000 })) as { code: string }).code, 'expired');
});

test('rotations: stored as versions of one address, needed before later events', () => {
  const s = store();
  const r1 = createRotation({
    author: me, rotationKey: erin.rotationKey(1), signing: erin.signing(1).key,
    next: erin.rotationKey(2).id, createdAt: T0 + 50, from: erin.signing(0).id,
  });
  const later = ev({ slot: 'after', at: 60, generation: 1, rotation: r1.id });
  assert.match(okMessage(later.id, s.publish(later))[3], /^rotation-missing: /);

  assert.equal(s.publish(r1).ok, true);
  assert.equal(s.publish(later).ok, true);

  const r2 = createRotation({
    author: me, rotationKey: erin.rotationKey(2), signing: erin.signing(2).key,
    next: erin.rotationKey(3).id, createdAt: T0 + 70, prev: r1.id,
  });
  assert.equal(s.publish(r2).ok, true);
  assert.deepEqual(s.query({ authors: [me], kinds: ['rotation'], versions: 'all' }).map((e) => e.id), [r2.id, r1.id]);
  assert.equal(s.rotations(me).generations.length, 3);

  // A rotation that doesn't reveal the committed key is refused.
  const bogus = createRotation({
    author: me, rotationKey: erin.rotationKey(5), signing: erin.signing(3).key,
    next: erin.rotationKey(6).id, createdAt: T0 + 80, prev: r2.id,
  });
  assert.equal((s.publish(bogus) as { code: string }).code, 'invalid');
});

test('clients merge heads that different relays accepted', () => {
  const v1 = ev({ slot: 'fork' });
  const a = ev({ slot: 'fork', at: 10, prev: v1.id, content: 'phone' });
  const b = ev({ slot: 'fork', at: 11, prev: v1.id, content: 'laptop' });
  const relay1 = store();
  const relay2 = store();
  for (const e of [v1, a]) relay1.publish(e);
  for (const e of [v1, b]) relay2.publish(e);
  const seen = [...relay1.query({ slots: ['fork'], versions: 'all' }), ...relay2.query({ slots: ['fork'], versions: 'all' })];
  const heads = headsOf([...new Map(seen.map((e) => [e.id, e])).values()]);
  assert.deepEqual(heads.map((e) => e.content).sort(), ['laptop', 'phone']);
  assert.equal(newest(heads)!.content, 'laptop');
});

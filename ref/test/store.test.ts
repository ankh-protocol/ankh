import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addressKey, createEvent, type Event } from '../src/event.ts';
import { headsOf, newest, okMessage, Store } from '../src/store.ts';
import { resolveKel } from '../src/witness.ts';
import { key, simpleIdentity, T0 } from './helpers.ts';

const { icp, state } = simpleIdentity('erin', ['erin-phone', 'erin-laptop']);
const me = state.identity;
const phone = key('mldsa44', 'erin-phone');
const laptop = key('mldsa44', 'erin-laptop');
const kel = resolveKel(me, [{ event: icp }]);

function ev(o: { kind?: string; slot: string; at: number; prev?: string; content?: string; device?: typeof phone; tags?: string[][]; expires?: number }): Event {
  return createEvent({
    author: me,
    device: o.device ?? phone,
    kel: [0, state.digest],
    createdAt: T0 + o.at,
    kind: o.kind ?? 'note',
    slot: o.slot,
    prev: o.prev,
    expires: o.expires,
    tags: o.tags,
    content: o.content ?? '',
  });
}

function store(now = T0 + 1_000_000) {
  return new Store(() => now);
}

test('compare-and-swap: concurrent edits conflict instead of overwriting', () => {
  const s = store();
  const v1 = ev({ kind: 'profile', slot: '', at: 0, tags: [['name', 'Erin']] });
  assert.deepEqual(s.publish(v1, kel), { ok: true });
  assert.deepEqual(s.publish(v1, kel), { ok: true, duplicate: true });

  // A second first version at the same address (a client that hadn't synced).
  const fresh = ev({ kind: 'profile', slot: '', at: 5, tags: [['name', 'Someone else']] });
  const r0 = s.publish(fresh, kel);
  assert.equal(r0.ok, false);
  assert.deepEqual((r0 as { heads: string[] }).heads, [v1.id]);

  // The phone edits; the laptop edits the same version without seeing it.
  const phoneEdit = ev({ kind: 'profile', slot: '', at: 10, prev: v1.id, tags: [['name', 'Erin']], content: 'hi' });
  const laptopEdit = ev({ kind: 'profile', slot: '', at: 11, prev: v1.id, tags: [['name', 'Erin G.']], device: laptop });
  assert.equal(s.publish(phoneEdit, kel).ok, true);
  const r = s.publish(laptopEdit, kel);
  assert.equal(r.ok, false);
  assert.deepEqual((r as { heads: string[] }).heads, [phoneEdit.id]);
  assert.match(okMessage(laptopEdit.id, r)[3], new RegExp(`^conflict: ${phoneEdit.id} `));

  // The laptop merges and retries on top of the head.
  const merged = ev({ kind: 'profile', slot: '', at: 12, prev: phoneEdit.id, tags: [['name', 'Erin G.']], content: 'hi', device: laptop });
  assert.equal(s.publish(merged, kel).ok, true);
  assert.deepEqual(s.heads(addressKey(me, 'profile', '')).map((e) => e.id), [merged.id]);
});

test('an edit whose earlier versions the store never saw is a conflict with no heads', () => {
  const s = store();
  const v1 = ev({ slot: 'a', at: 0 });
  const v2 = ev({ slot: 'a', at: 1, prev: v1.id });
  const r = s.publish(v2, kel);
  assert.deepEqual(r.ok ? [] : (r as { heads: string[] }).heads, []);
  assert.match(okMessage(v2.id, r)[3], /^conflict: prev is not/);
});

test('queries return heads by default, ordered by when the address was first posted', () => {
  const s = store();
  const old = ev({ slot: '01a', at: 0, content: 'old' });
  const newer = ev({ slot: '01b', at: 100, content: 'newer' });
  const oldEdited = ev({ slot: '01a', at: 200, prev: old.id, content: 'old, edited' });
  for (const e of [old, newer, oldEdited]) assert.equal(s.publish(e, kel).ok, true);

  assert.deepEqual(s.query({ authors: [me], kinds: ['note'] }).map((e) => e.content), ['newer', 'old, edited']);
  assert.deepEqual(
    s.query({ kinds: ['note'], slots: ['01a'], versions: 'all' }).map((e) => e.content),
    ['old, edited', 'old'],
  );
  // The edit doesn't bring the old post into a recent window.
  assert.deepEqual(s.query({ kinds: ['note'], since: T0 + 50 }).map((e) => e.content), ['newer']);
  assert.deepEqual(s.query({ kinds: ['note'], limit: 1 }).map((e) => e.content), ['newer']);
});

test('slots and tags of any name can be filtered', () => {
  const s = store();
  const bob = 'b0'.repeat(32);
  const follow = ev({ kind: 'follow', slot: bob, at: 0 });
  const tagged = ev({ slot: 'x', at: 1, tags: [['topic', 'pq'], ['t', 'ankh']] });
  for (const e of [follow, tagged]) s.publish(e, kel);
  assert.deepEqual(s.query({ kinds: ['follow'], slots: [bob] }).map((e) => e.id), [follow.id]);
  assert.deepEqual(s.query({ '#topic': ['pq'] }).map((e) => e.id), [tagged.id]);
  assert.deepEqual(s.query({ '#topic': ['nope'] }), []);
  // A second follow of the same person is a conflict, not a duplicate follow.
  assert.equal(s.publish(ev({ kind: 'follow', slot: bob, at: 5 }), kel).ok, false);
});

test('deletion removes every version, refuses them again, and allows a later restart', () => {
  const s = store();
  const v1 = ev({ slot: 'gone', at: 0, content: 'v1' });
  const v2 = ev({ slot: 'gone', at: 1, prev: v1.id, content: 'v2' });
  for (const e of [v1, v2]) s.publish(e, kel);
  const del = ev({ kind: 'deletion', slot: 'del-1', at: 10, tags: [['a', me, 'note', 'gone']], device: laptop });
  assert.equal(s.publish(del, kel).ok, true);

  assert.deepEqual(s.query({ kinds: ['note'], versions: 'all' }), []);
  assert.equal(s.get(v1.id), undefined);
  assert.equal((s.publish(v1, kel) as { code: string }).code, 'deleted');
  assert.equal((s.publish(v2, kel) as { code: string }).code, 'deleted');
  assert.deepEqual(s.query({ kinds: ['deletion'] }).map((e) => e.id), [del.id], 'the tombstone stays');

  const reborn = ev({ slot: 'gone', at: 20, content: 'new start' });
  assert.equal(s.publish(reborn, kel).ok, true);
});

test('expired events are refused and stop being served', () => {
  let now = T0 + 10_000;
  const s = new Store(() => now);
  const typing = ev({ kind: 'typing', slot: 't', at: 0, expires: T0 + 30_000 });
  assert.equal(s.publish(typing, kel).ok, true);
  assert.equal(s.query({ kinds: ['typing'] }).length, 1);
  now = T0 + 30_000;
  assert.equal(s.query({ kinds: ['typing'] }).length, 0);
  assert.equal(s.get(typing.id), undefined);
  const late = ev({ kind: 'typing', slot: 't2', at: 0, expires: T0 + 20_000 });
  assert.equal((s.publish(late, kel) as { code: string }).code, 'expired');
});

test('clients merge heads that different relays accepted', () => {
  const v1 = ev({ slot: 'fork', at: 0 });
  const a = ev({ slot: 'fork', at: 10, prev: v1.id, content: 'phone' });
  const b = ev({ slot: 'fork', at: 11, prev: v1.id, content: 'laptop', device: laptop });
  const relay1 = store();
  const relay2 = store();
  for (const e of [v1, a]) relay1.publish(e, kel);
  for (const e of [v1, b]) relay2.publish(e, kel);

  const seen = [...relay1.query({ slots: ['fork'], versions: 'all' }), ...relay2.query({ slots: ['fork'], versions: 'all' })];
  const unique = [...new Map(seen.map((e) => [e.id, e])).values()];
  const heads = headsOf(unique);
  assert.deepEqual(heads.map((e) => e.content).sort(), ['laptop', 'phone']);
  assert.equal(newest(heads)!.content, 'laptop');
});

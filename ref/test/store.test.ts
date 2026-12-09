import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addressKey, type Event } from '../src/event.ts';
import { headsOf, newest, okMessage, Store } from '../src/store.ts';
import { event, makeIdentity, T0 } from './helpers.ts';

const erin = makeIdentity('erin');
const me = erin.identity;

function ev(o: Parameters<typeof event>[1]): Event {
  return event(erin, o);
}

/** A store that already has Erin's first key event. */
function store(now = T0 + 1_000_000) {
  const s = new Store(() => now);
  s.publish(erin.issue(0));
  return s;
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
  s.publish(erin.issue(0));
  const typing = ev({ kind: 'typing', slot: 't', expires: T0 + 30_000 });
  assert.equal(s.publish(typing).ok, true);
  assert.equal(s.query({ kinds: ['typing'] }).length, 1);
  now = T0 + 30_000;
  assert.equal(s.query({ kinds: ['typing'] }).length, 0);
  assert.equal(s.get(typing.id), undefined);
  assert.equal((s.publish(ev({ kind: 'typing', slot: 't2', expires: T0 + 20_000 })) as { code: string }).code, 'expired');
});

test('key events: needed before the events they sign, and revocation stops new events', () => {
  let now = T0 + 1_000;
  const s = new Store(() => now);
  const k1 = erin.issue(1, { at: 50 });
  const note = ev({ slot: 'after', at: 60, n: 1 });
  assert.match(okMessage(note.id, s.publish(note))[3], /^key-missing: /);

  assert.equal(s.publish(k1).ok, true);
  assert.equal(s.publish(note).ok, true);
  assert.deepEqual(s.query({ authors: [me], kinds: ['key'] }).map((e) => e.id), [k1.id]);

  // The root retires the key: events the relay already has stay, new ones are refused.
  const retired = erin.issue(1, { at: 70, prev: k1, revoked: 'retired' });
  assert.equal(s.publish(retired).ok, true);
  assert.equal(s.get(note.id)?.id, note.id);
  const late = ev({ slot: 'late', at: 80, n: 1 });
  assert.match(okMessage(late.id, s.publish(late))[3], /^key-revoked: /);
  // Even if it claims an earlier time: relays judge by when it arrives.
  assert.match(okMessage('x', s.publish(ev({ slot: 'backdated', at: 0, n: 1 })))[3], /^key-revoked: /);

  // A revocation can't be withdrawn, and key events can't be deleted.
  assert.equal((s.publish(erin.issue(1, { at: 90, prev: retired })) as { code: string }).code, 'invalid');
  const del = ev({ kind: 'deletion', slot: 'd', at: 95, tags: [['a', me, 'key', k1.slot]] });
  assert.equal((s.publish(del) as { code: string }).code, 'invalid');

  // A key past its until time is refused too.
  const k2 = erin.issue(2, { at: 100, until: T0 + 2_000 });
  assert.equal(s.publish(k2).ok, true);
  assert.equal(s.publish(ev({ slot: 'k2-a', at: 110, n: 2 })).ok, true);
  now = T0 + 2_001;
  assert.match(okMessage('x', s.publish(ev({ slot: 'k2-b', at: 120, n: 2 })))[3], /^key-expired: /);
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

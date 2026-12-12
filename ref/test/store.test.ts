import assert from 'node:assert/strict';
import { test } from 'node:test';
import { identifier, identifierBytes } from '../src/codec.ts';
import { formatAddress, type Event } from '../src/event.ts';
import { headsOf, newest, okMessage, Store } from '../src/store.ts';
import { at, event, makeIdentity, T0, text } from './helpers.ts';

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

const contents = (es: Event[]) => es.map((e) => e.body.content);

test('compare-and-swap: concurrent edits conflict instead of overwriting', () => {
  const s = store();
  const v1 = ev({ kind: 'profile', slot: '', body: { name: 'Erin' } });
  assert.deepEqual(s.publish(v1), { ok: true });
  assert.deepEqual(s.publish(v1), { ok: true, duplicate: true });

  // A second first version at the same address (a client that hadn't synced).
  const r0 = s.publish(ev({ kind: 'profile', slot: '', at: 5, body: { name: 'Someone else' } }));
  assert.deepEqual(r0.ok ? [] : (r0 as { heads: string[] }).heads, [v1.id]);

  // The phone edits; the laptop edits the same version without seeing it.
  const phoneEdit = ev({ kind: 'profile', slot: '', at: 10, prev: v1, body: { name: 'Erin', content: 'hi' } });
  const laptopEdit = ev({ kind: 'profile', slot: '', at: 11, prev: v1, body: { name: 'Erin G.' } });
  assert.equal(s.publish(phoneEdit).ok, true);
  const r = s.publish(laptopEdit);
  assert.deepEqual(r.ok ? [] : (r as { heads: string[] }).heads, [phoneEdit.id]);
  assert.match(okMessage(laptopEdit.id, r)[3], new RegExp(`^conflict: ${phoneEdit.id} `));

  // The laptop merges and retries on top of the head.
  const merged = ev({ kind: 'profile', slot: '', at: 12, prev: phoneEdit, body: { name: 'Erin G.', content: 'hi' } });
  assert.equal(s.publish(merged).ok, true);
  assert.deepEqual(s.heads(formatAddress(me, 'profile', '')).map((e) => e.id), [merged.id]);
});

test('a later version keeps the published time of the version it replaces', () => {
  const s = store();
  const v1 = ev({ slot: 'p', at: 0 });
  s.publish(v1);
  // Replaces v1, but claims the address was first published later.
  const sneaky = event(erin, { slot: 'p', at: 60, prev: { ...v1, published: at(30) } });
  assert.match(okMessage('x', s.publish(sneaky))[3], /^invalid: published must stay the same/);
});

test('an edit whose earlier versions the store never saw is a conflict with no heads', () => {
  const s = store();
  const v1 = ev({ slot: 'a' });
  const r = s.publish(ev({ slot: 'a', at: 1, prev: v1 }));
  assert.match(okMessage('x', r)[3], /^conflict: prev is not/);
});

test('queries return heads by default, ordered by published', () => {
  const s = store();
  const old = ev({ slot: '01a', body: text('old') });
  const newer = ev({ slot: '01b', at: 100, body: text('newer') });
  const oldEdited = ev({ slot: '01a', at: 200, prev: old, body: text('old, edited') });
  for (const e of [old, newer, oldEdited]) assert.equal(s.publish(e).ok, true);

  assert.deepEqual(contents(s.query({ where: { author: me, kind: 'note' } })), ['newer', 'old, edited']);
  assert.deepEqual(contents(s.query({ where: { kind: 'note', slot: '01a' }, versions: 'all' })), ['old, edited', 'old']);
  assert.deepEqual(contents(s.query({ where: { kind: 'note', published: { $gte: at(50) } } })), ['newer']);
  assert.deepEqual(contents(s.query({ where: { kind: 'note' }, limit: 1 })), ['newer']);
  assert.deepEqual(contents(s.query({ where: { kind: 'note' }, sort: { updated: -1 } })), ['old, edited', 'newer']);
  assert.deepEqual(contents(s.query({ where: { kind: 'note' }, sort: { published: 1 } })), ['old, edited', 'newer']);
});

test('follows are slots, so "who follows" and "whom do I follow" need no body', () => {
  const s = store();
  const bob = identifier('ankh', new Uint8Array(32).fill(0xb0));
  const follow = ev({ kind: 'follow', slot: bob });
  s.publish(follow);
  assert.deepEqual(follow.body, {});
  assert.deepEqual(s.query({ where: { kind: 'follow', slot: bob } }).map((e) => e.id), [follow.id]);
  assert.equal(s.publish(ev({ kind: 'follow', slot: bob, at: 5 })).ok, false, 'no duplicate follows');
});

test('deletion removes every version, refuses them again, and allows a later restart', () => {
  const s = store();
  const v1 = ev({ slot: 'gone', body: text('v1') });
  const v2 = ev({ slot: 'gone', at: 1, prev: v1, body: text('v2') });
  for (const e of [v1, v2]) s.publish(e);
  const del = ev({ kind: 'deletion', slot: 'del-1', at: 10, body: { delete: [formatAddress(me, 'note', 'gone')] } });
  assert.equal(s.publish(del).ok, true);

  assert.deepEqual(s.query({ where: { kind: 'note' }, versions: 'all' }), []);
  assert.equal(s.get(v1.id), undefined);
  assert.equal((s.publish(v1) as { code: string }).code, 'deleted');
  assert.equal((s.publish(v2) as { code: string }).code, 'deleted');
  assert.deepEqual(s.query({ where: { kind: 'deletion' } }).map((e) => e.id), [del.id], 'the tombstone stays');
  assert.equal(s.publish(ev({ slot: 'gone', at: 20, body: text('new start') })).ok, true);
});

test('expired events are refused and stop being served', () => {
  let now = T0 + 10_000;
  const s = new Store(() => now);
  s.publish(erin.issue(0));
  const typing = ev({ kind: 'typing', slot: 't', expires: 30_000 });
  assert.equal(s.publish(typing).ok, true);
  assert.equal(s.query({ where: { kind: 'typing' } }).length, 1);
  now = T0 + 30_000;
  assert.equal(s.query({ where: { kind: 'typing' } }).length, 0);
  assert.equal(s.get(typing.id), undefined);
  assert.equal((s.publish(ev({ kind: 'typing', slot: 't2', expires: 20_000 })) as { code: string }).code, 'expired');
});

test('key events: needed before the events they sign, and revocation stops new events', () => {
  let now = T0 + 1_000;
  const s = new Store(() => now);
  const k1 = erin.issue(1, { at: 50 });
  const note = ev({ slot: 'after', at: 60, n: 1 });
  assert.match(okMessage(note.id, s.publish(note))[3], /^key-missing: /);

  assert.equal(s.publish(k1).ok, true);
  assert.equal(s.publish(note).ok, true);
  assert.deepEqual(s.query({ where: { author: me, kind: 'key' } }).map((e) => e.id), [k1.id]);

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
  const del = ev({ kind: 'deletion', slot: 'd', at: 95, body: { delete: [formatAddress(me, 'note', 'p')] } });
  const forbidden = { ...del, body: { delete: [formatAddress(me, 'key', k1.slot)] } };
  assert.match(okMessage(del.id, s.publish(forbidden))[3], /key events cannot be deleted/);

  // A key past its until time is refused too.
  const k2 = erin.issue(2, { at: 100, until: 2_000 });
  assert.equal(s.publish(k2).ok, true);
  assert.equal(s.publish(ev({ slot: 'k2-a', at: 110, n: 2 })).ok, true);
  now = T0 + 2_001;
  assert.match(okMessage('x', s.publish(ev({ slot: 'k2-b', at: 120, n: 2 })))[3], /^key-expired: /);
});

test('ties use the raw id in ascending order, even when the Bech32m text sorts backwards', () => {
  const first = identifier('aevt', new Uint8Array(32));
  const second = identifier('aevt', new Uint8Array(32).fill(0x08));
  assert.ok(first > second);
  assert.equal(newest([{ id: second, updated: 0 }, { id: first, updated: 0 }])?.id, first);
  const s = new Store();
  const notes = ['one', 'two', 'three'].map((slot) => ev({ slot }));
  for (const note of notes) s.put(note);
  const ids = notes.map((note) => identifierBytes('aevt', note.id)).sort(Buffer.compare);
  assert.deepEqual(s.query({ where: {} }).map((e) => identifierBytes('aevt', e.id)), ids);
});

test('clients merge heads that different relays accepted', () => {
  const v1 = ev({ slot: 'fork' });
  const a = ev({ slot: 'fork', at: 10, prev: v1, body: text('phone') });
  const b = ev({ slot: 'fork', at: 11, prev: v1, body: text('laptop') });
  const relay1 = store();
  const relay2 = store();
  for (const e of [v1, a]) relay1.publish(e);
  for (const e of [v1, b]) relay2.publish(e);
  const q = { where: { slot: 'fork' }, versions: 'all' };
  const seen = [...relay1.query(q), ...relay2.query(q)];
  const heads = headsOf([...new Map(seen.map((e) => [e.id, e])).values()]);
  assert.deepEqual(contents(heads).sort(), ['laptop', 'phone']);
  assert.equal(newest(heads)!.body.content, 'laptop');
});

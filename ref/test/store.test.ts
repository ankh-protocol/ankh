import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress, type Event } from '../src/event.ts';
import { ERROR_STATUS, publishResponse, type ErrorBody, type ErrorCode } from '../src/http.ts';
import { headsOf, newest, Store, type PutResult } from '../src/store.ts';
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

/** Assert that a relay answers a publish with an error, its code's status and, if given, a message. */
function refused(r: PutResult, code: ErrorCode, message?: RegExp) {
  const { status, body } = publishResponse('x', r);
  assert.equal((body as ErrorBody).error, code);
  assert.equal(status, ERROR_STATUS[code]);
  if (message) assert.match((body as ErrorBody).message ?? '', message);
  return body as ErrorBody;
}

test('concurrent edits fork instead of overwriting, and a merge closes the fork', () => {
  const s = store();
  const v1 = ev({ kind: 'profile', slot: '', body: { name: 'Erin' } });
  assert.deepEqual(s.publish(v1), { ok: true });
  assert.deepEqual(s.publish(v1), { ok: true, duplicate: true });

  // The phone edits; the laptop edits the same version without seeing it.
  const phoneEdit = ev({ kind: 'profile', slot: '', at: 10, prev: v1, body: { name: 'Erin', content: 'hi' } });
  const laptopEdit = ev({ kind: 'profile', slot: '', at: 11, prev: v1, body: { name: 'Erin G.' } });
  assert.deepEqual(s.publish(phoneEdit), { ok: true });
  // Nothing is lost: the stale edit is kept, and the answer says what it forked from.
  const r = s.publish(laptopEdit);
  assert.deepEqual(r, { ok: true, forked: [phoneEdit.id] });
  assert.deepEqual(publishResponse(laptopEdit.id, r), { status: 201, body: { id: laptopEdit.id, forked: [phoneEdit.id] } });
  const address = formatAddress(me, 'profile', '');
  assert.deepEqual(s.heads(address).map((e) => e.id).sort(), [phoneEdit.id, laptopEdit.id].sort());

  // The laptop merges both heads into one version.
  const merged = ev({ kind: 'profile', slot: '', at: 12, prev: [phoneEdit, laptopEdit], body: { name: 'Erin G.', content: 'hi' } });
  assert.deepEqual(s.publish(merged), { ok: true });
  assert.deepEqual(s.heads(address).map((e) => e.id), [merged.id]);
});

test('a second first version at an address forks it too', () => {
  const s = store();
  const a = ev({ slot: 'x', body: text('a') });
  const b = ev({ slot: 'x', at: 5, body: text('b') });
  s.publish(a);
  assert.deepEqual(s.publish(b), { ok: true, forked: [a.id] });
  // Their merge keeps the earlier published time.
  const merged = ev({ slot: 'x', at: 6, prev: [a, b], body: text('a and b') });
  assert.equal(merged.published, a.published);
  assert.deepEqual(s.publish(merged), { ok: true });
  const late = event(erin, { slot: 'x', at: 7, prev: { ...merged, published: b.published } });
  refused(s.publish(late), 'invalid', /^published must stay the same/);
});

test('a later version keeps the published time of the version it replaces', () => {
  const s = store();
  const v1 = ev({ slot: 'p', at: 0 });
  s.publish(v1);
  // Replaces v1, but claims the address was first published later.
  const sneaky = event(erin, { slot: 'p', at: 60, prev: { ...v1, published: at(30) } });
  refused(s.publish(sneaky), 'invalid', /^published must stay the same/);
});

test('an edit whose earlier versions the store never saw names them as missing', () => {
  const s = store();
  const v1 = ev({ slot: 'a' });
  const v2 = ev({ slot: 'a', at: 1, prev: v1 });
  const r = s.publish(v2);
  assert.deepEqual(r.ok ? [] : (r as { missing: string[] }).missing, [v1.id]);
  assert.deepEqual(refused(r, 'missing').missing, [v1.id]);
  assert.equal(s.publish(v1).ok, true);
  assert.deepEqual(s.publish(v2), { ok: true });
});

test('prev names versions at the same address, each once', () => {
  const s = store();
  const a = ev({ slot: 'a' });
  const b = ev({ slot: 'b' });
  for (const e of [a, b]) s.publish(e);
  refused(s.publish(ev({ slot: 'a', at: 1, prev: b })), 'invalid', /^prev names a version at another address/);
  refused(s.publish(ev({ slot: 'a', at: 1, prev: [a, a] })), 'invalid', /^prev names each version once/);
});

test('queries return heads by default, ordered by published', () => {
  const s = store();
  const old = ev({ slot: '01a', body: text('old') });
  const newer = ev({ slot: '01b', at: 100, body: text('newer') });
  const oldEdited = ev({ slot: '01a', at: 200, prev: old, body: text('old, edited') });
  for (const e of [old, newer, oldEdited]) assert.equal(s.publish(e).ok, true);

  assert.deepEqual(contents(s.query({ where: { author: me, kind: 'post' } })), ['newer', 'old, edited']);
  assert.deepEqual(contents(s.query({ where: { kind: 'post', slot: '01a' }, versions: 'all' })), ['old, edited', 'old']);
  assert.deepEqual(contents(s.query({ where: { kind: 'post', published: { $gte: at(50) } } })), ['newer']);
  assert.deepEqual(contents(s.query({ where: { kind: 'post' }, limit: 1 })), ['newer']);
  assert.deepEqual(contents(s.query({ where: { kind: 'post' }, sort: { updated: -1 } })), ['old, edited', 'newer']);
  assert.deepEqual(contents(s.query({ where: { kind: 'post' }, sort: { published: 1 } })), ['old, edited', 'newer']);
});

test('follows are slots, so "who follows" and "whom do I follow" need no body', () => {
  const s = store();
  const bob = 'b0'.repeat(32);
  const follow = ev({ kind: 'follow', slot: bob });
  s.publish(follow);
  assert.deepEqual(follow.body, {});
  assert.deepEqual(s.query({ where: { kind: 'follow', slot: bob } }).map((e) => e.id), [follow.id]);
  // A second follow from a device that hadn't synced is the same address, so a fork, not a duplicate.
  const again = ev({ kind: 'follow', slot: bob, at: 5 });
  assert.deepEqual(s.publish(again), { ok: true, forked: [follow.id] });
});

test('counts are of addresses, so a fork counts once, and of versions with versions: "all"', () => {
  const s = store();
  const post = formatAddress(me, 'post', 'post');
  const v1 = ev({ kind: 'reaction', slot: post, body: text('+') });
  // Two devices edit the same reaction without syncing: one address with two heads.
  const a = ev({ kind: 'reaction', slot: post, at: 5, prev: v1, body: text('🔥') });
  const b = ev({ kind: 'reaction', slot: post, at: 6, prev: v1, body: text('❤️') });
  for (const e of [v1, a, b]) s.publish(e);
  const other = ev({ kind: 'reaction', slot: formatAddress(me, 'post', 'other'), body: text('+') });
  s.publish(other);

  assert.equal(s.count({ where: { kind: 'reaction', slot: post } }), 1);
  assert.equal(s.count({ where: { kind: 'reaction', slot: post }, versions: 'all' }), 3);
  assert.equal(s.count({ where: { kind: 'reaction' } }), 2);
  assert.equal(s.count({ where: { kind: 'nothing' } }), 0);
  // A count is of everything that matches: it has no sort or limit.
  assert.throws(() => s.count({ where: {}, limit: 1 }), /a count has no limit/);
  assert.throws(() => s.count({ where: {}, sort: { published: -1 } }), /a count has no sort/);
});

test('deletion removes every version, refuses them again, and allows a later restart', () => {
  const s = store();
  const v1 = ev({ slot: 'gone', body: text('v1') });
  const v2 = ev({ slot: 'gone', at: 1, prev: v1, body: text('v2') });
  for (const e of [v1, v2]) s.publish(e);
  const del = ev({ kind: 'deletion', slot: 'del-1', at: 10, body: { delete: [formatAddress(me, 'post', 'gone')] } });
  assert.equal(s.publish(del).ok, true);

  assert.deepEqual(s.query({ where: { kind: 'post' }, versions: 'all' }), []);
  assert.equal(s.get(v1.id), undefined);
  assert.equal((s.publish(v1) as { code: string }).code, 'deleted');
  assert.equal((s.publish(v2) as { code: string }).code, 'deleted');
  // An edit made after the deletion, of a version it removed, can't come back either.
  assert.equal((s.publish(ev({ slot: 'gone', at: 20, prev: v2, body: text('v3') })) as { code: string }).code, 'deleted');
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

test('key events: needed before the events they sign, and revocation stops events made after it', () => {
  let now = T0 + 1_000;
  const s = new Store(() => now);
  const k1 = erin.issue(1, { at: 50 });
  const post = ev({ slot: 'after', at: 60, n: 1 });
  assert.equal(refused(s.publish(post), 'key-missing').key, post.key);

  assert.equal(s.publish(k1).ok, true);
  assert.equal(s.publish(post).ok, true);
  assert.deepEqual(s.query({ where: { author: me, kind: 'key' } }).map((e) => e.id), [k1.id]);

  // The root retires the key: events the relay already has stay, and ones made since are refused.
  const retired = erin.issue(1, { at: 70, prev: k1, revoked: 'retired' });
  assert.equal(s.publish(retired).ok, true);
  assert.equal(s.get(post.id)?.id, post.id);
  const late = ev({ slot: 'late', at: 80, n: 1 });
  refused(s.publish(late), 'key-revoked');
  // One made before, copied from another relay, is taken whenever it arrives.
  assert.equal(s.publish(ev({ slot: 'copied', at: 65, n: 1 })).ok, true);

  // Once the key is compromised, only what the root endorsed is taken.
  const compromised = erin.issue(1, { at: 75, prev: retired, revoked: 'compromised' });
  assert.equal(s.publish(compromised).ok, true);
  const older = ev({ slot: 'older', at: 55, n: 1 });
  refused(s.publish(older), 'key-revoked');
  assert.equal(s.publish(erin.issue(1, { at: 76, prev: compromised, revoked: 'compromised', endorsed: [older] })).ok, true);
  assert.equal(s.publish(older).ok, true);
  refused(s.publish(ev({ slot: 'forged', at: 56, n: 1 })), 'key-revoked');

  // A revocation can't be withdrawn, and key events can't be deleted.
  assert.equal((s.publish(erin.issue(1, { at: 90, prev: compromised })) as { code: string }).code, 'invalid');
  const del = ev({ kind: 'deletion', slot: 'd', at: 95, body: { delete: [formatAddress(me, 'key', k1.slot)] } });
  assert.equal((s.publish(del) as { code: string }).code, 'invalid');

  // A key past its until time is refused too.
  const k2 = erin.issue(2, { at: 100, until: 2_000 });
  assert.equal(s.publish(k2).ok, true);
  assert.equal(s.publish(ev({ slot: 'k2-a', at: 110, n: 2 })).ok, true);
  now = T0 + 2_001;
  // Past its until, the relay still takes events made before it, but none made after.
  assert.equal(s.publish(ev({ slot: 'k2-b', at: 120, n: 2 })).ok, true);
  refused(s.publish(ev({ slot: 'k2-c', at: 2_001, n: 2 })), 'key-expired');
});

test('a fork between relays closes once each relay has both branches and the merge', () => {
  const v1 = ev({ slot: 'fork' });
  const a = ev({ slot: 'fork', at: 10, prev: v1, body: text('phone') });
  const b = ev({ slot: 'fork', at: 11, prev: v1, body: text('laptop') });
  const relay1 = store();
  const relay2 = store();
  for (const e of [v1, a]) relay1.publish(e);
  for (const e of [v1, b]) relay2.publish(e);

  // A client reading both sees two heads, and shows the newest until it merges.
  const q = { where: { slot: 'fork' }, versions: 'all' };
  const seen = [...relay1.query(q), ...relay2.query(q)];
  const heads = headsOf([...new Map(seen.map((e) => [e.id, e])).values()]);
  assert.deepEqual(contents(heads).sort(), ['laptop', 'phone']);
  assert.equal(newest(heads)!.body.content, 'laptop');

  // It merges, and gives each relay the branch it lacks when asked.
  const merged = ev({ slot: 'fork', at: 12, prev: heads, body: text('phone and laptop') });
  for (const relay of [relay1, relay2]) {
    const r = relay.publish(merged);
    assert.equal(r.ok, false);
    for (const id of (r as { missing: string[] }).missing) assert.equal(relay.publish(seen.find((e) => e.id === id)).ok, true);
    assert.deepEqual(relay.publish(merged), { ok: true });
    assert.deepEqual(contents(relay.query({ where: { slot: 'fork' } })), ['phone and laptop']);
  }
});

test('modes the store doesn\'t know are left out, and the answer says so', () => {
  const s = store();
  const e = ev({ slot: 'here', body: text('Café on the corner', { place: 'u4pruy' }), index: { content: 'text', place: ['exact', 'geo'] } });
  const r = s.publish(e);
  assert.deepEqual(r, { ok: true, unindexed: { place: 'geo' } });
  assert.deepEqual(publishResponse(e.id, r), { status: 201, body: { id: e.id, unindexed: { place: 'geo' } } });
  // What it does know is indexed.
  assert.deepEqual(s.query({ where: { 'body.place': 'u4pruy' } }).map((x) => x.id), [e.id]);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { digestOf } from '../src/codec.ts';
import { createEvent, type Body, type Event } from '../src/event.ts';
import { ERROR_STATUS, publishResponse, type ErrorBody, type ErrorCode } from '../src/http.ts';
import { DEF_KIND, DELETION_KIND, KEY_KIND, kindOf, type Definition } from '../src/kinds.ts';
import { headsOf, newest, Store, type PutResult } from '../src/store.ts';
import { at, def, DEFINITIONS, event, K, makeIdentity, storeWith, T0, text } from './helpers.ts';

const erin = makeIdentity('erin');
const fred = makeIdentity('fred');
const me = erin.identity;

function ev(o: Parameters<typeof event>[1]): Event {
  return event(erin, o);
}

/** A store that already has Erin's and Fred's first key events, and the test kinds. */
function store(now = T0 + 1_000_000) {
  return storeWith(now, [erin, fred]);
}

const contents = (es: Event[]) => es.map((e) => e.body.content);
const code = (r: PutResult) => (r.ok ? 'ok' : r.code);

/** Assert that a relay answers a publish with an error, its code's status and, if given, a message. */
function refused(r: PutResult, code: ErrorCode, message?: RegExp) {
  const { status, body } = publishResponse('x', r);
  assert.equal((body as ErrorBody).error, code);
  assert.equal(status, ERROR_STATUS[code]);
  if (message) assert.match((body as ErrorBody).message ?? '', message);
  return body as ErrorBody;
}

test('a store needs a kind\'s definition first, and learns it from a def event', () => {
  const s = new Store(() => T0 + 1_000_000);
  assert.deepEqual(s.publish(erin.issue(0)), { ok: true });
  const post = ev({ body: text('hi') });
  assert.deepEqual(refused(s.publish(post), 'kind-missing', /publish the kind's definition first/).kind, K.post);
  assert.deepEqual(publishResponse(post.id, s.publish(post)), {
    status: 409,
    body: { error: 'kind-missing', message: 'publish the kind\'s definition first', kind: K.post },
  });
  // Anyone's def event with the same definition defines the same kind.
  assert.deepEqual(s.publish(def(erin, DEFINITIONS.post)), { ok: true });
  assert.equal(s.definition(K.post)?.name, 'post');
  assert.deepEqual(s.publish(post), { ok: true });
  // The core kinds are built in.
  for (const kind of [DEF_KIND, KEY_KIND, DELETION_KIND]) assert.ok(s.definition(kind));
  // Definitions can be found by name.
  assert.deepEqual(s.query({ where: { kind: DEF_KIND, 'body.name': 'post' } }).map((e) => e.id), [def(erin, DEFINITIONS.post).id]);
  assert.deepEqual(s.query({ where: { kind: DEF_KIND, 'body.name': { $prefix: 'po' } } }).map((e) => e.id), [def(erin, DEFINITIONS.post).id]);
});

test('a definition is found by its kind, as the slot of its def events, in every author\'s copy', () => {
  const s = store();
  const copies = [def(erin, DEFINITIONS.post, 0), def(fred, DEFINITIONS.post, 5)];
  // storeWith published Erin's copy; Fred's is another address, so it doesn't fork Erin's.
  assert.deepEqual(s.publish(copies[1]), { ok: true });
  const found = s.query({ where: { kind: DEF_KIND, slot: K.post } });
  assert.deepEqual(found.map((e) => e.id).sort(), copies.map((e) => e.id).sort());
  assert.deepEqual(new Set(found.map((e) => e.author)), new Set([erin.identity, fred.identity]));
  for (const e of found) assert.equal(kindOf(e.body as unknown as Definition), K.post, 'every copy hashes to the kind');
  assert.equal(s.count({ where: { kind: DEF_KIND, slot: K.post } }), 2, 'one address per author');
  // A def event signed at another kind's slot, or a later version of one, is refused.
  const at6 = { author: fred.identity, signer: fred.signing(0), kind: DEF_KIND, updated: at(6), body: DEFINITIONS.post as unknown as Body };
  refused(s.publish(createEvent({ ...at6, slot: K.note })), 'invalid', /slot is the kind it defines/);
  refused(s.publish(createEvent({ ...at6, slot: K.post, published: copies[1]!.published, prev: [copies[1]!.id] })), 'invalid', /has no prev/);
});

test('def events can\'t be deleted, by address or by id', () => {
  const s = store();
  const d = def(erin, DEFINITIONS.post);
  refused(s.publish(ev({ kind: DELETION_KIND, at: 10, body: { delete: [formatAddress(me, DEF_KIND, K.post)] } })), 'invalid', /def events cannot be deleted/);
  // An id names a regular event only, so a def event's id deletes nothing.
  assert.equal(code(s.publish(ev({ kind: DELETION_KIND, at: 11, body: { delete: [d.id] } }))), 'ok');
  assert.equal(s.get(d.id)?.id, d.id);
  assert.deepEqual(s.query({ where: { kind: DEF_KIND, slot: K.post } }).map((e) => e.id), [d.id]);
});

test('a def event whose body isn\'t a valid definition is refused', () => {
  const s = store();
  const bad = { ...DEFINITIONS.post, fields: { ...DEFINITIONS.post.fields, n: { type: 'integer', index: ['text'] } } } as unknown as Definition;
  refused(s.publish(def(erin, bad)), 'invalid', /text indexes strings/);
  refused(s.publish(def(erin, { name: 'x', storage: 'regular' } as unknown as Definition)), 'invalid', /missing fields/);
  assert.equal(s.definition(kindOf(bad)), undefined);
});

test('modes the store doesn\'t support are left out of a kind\'s indexes, and the answer to its def event says so', () => {
  const s = storeWith(T0 + 1_000_000, [erin], { indexModes: ['exact', 'text'] });
  const place: Definition = {
    name: 'place',
    storage: 'regular',
    fields: { title: { type: 'string', index: ['prefix', 'text'] }, region: { type: 'string', index: ['exact', 'geo'] } },
  };
  const d = def(erin, place);
  const r = s.publish(d);
  // geo is a mode no document defines yet: the definition is valid, and the store leaves it out too.
  const unindexed = { title: ['prefix'], region: ['geo'] };
  assert.deepEqual(r, { ok: true, unindexed });
  assert.deepEqual(publishResponse(d.id, r), { status: 201, body: { id: d.id, unindexed } });
  const cafe = ev({ kind: kindOf(place), body: { title: 'Café on the corner', region: 'u4pruy' } });
  assert.deepEqual(s.publish(cafe), { ok: true });
  // What it does support is indexed; a $prefix is never decided.
  assert.deepEqual(s.query({ where: { 'body.region': 'u4pruy' } }).map((x) => x.id), [cafe.id]);
  assert.deepEqual(s.query({ where: { $text: 'corner' } }).map((x) => x.id), [cafe.id]);
  assert.deepEqual(s.query({ where: { 'body.title': { $prefix: 'caf' } } }), []);
});

test('regular events are named by their ids, with no versions', () => {
  const s = store();
  const a = ev({ body: text('a') });
  const b = ev({ at: 5, body: text('b') });
  assert.deepEqual(s.publish(a), { ok: true });
  assert.deepEqual(s.publish(b), { ok: true }, 'no address, so nothing forks');
  assert.deepEqual(contents(s.query({ where: { kind: K.post } })), ['b', 'a']);
  assert.deepEqual(contents(s.query({ where: { kind: K.post }, versions: 'all' })).sort(), ['a', 'b']);
  assert.equal(s.count({ where: { kind: K.post } }), 2);
});

test('concurrent edits fork instead of overwriting, and a merge closes the fork', () => {
  const s = store();
  const v1 = ev({ kind: K.profile, slot: '', body: { name: 'Erin' } });
  assert.deepEqual(s.publish(v1), { ok: true });
  assert.deepEqual(s.publish(v1), { ok: true, duplicate: true });

  // The phone edits; the laptop edits the same version without seeing it.
  const phoneEdit = ev({ kind: K.profile, slot: '', at: 10, prev: v1, body: { name: 'Erin', content: 'hi' } });
  const laptopEdit = ev({ kind: K.profile, slot: '', at: 11, prev: v1, body: { name: 'Erin G.' } });
  assert.deepEqual(s.publish(phoneEdit), { ok: true });
  // Nothing is lost: the stale edit is kept, and the answer says what it forked from.
  const r = s.publish(laptopEdit);
  assert.deepEqual(r, { ok: true, forked: [phoneEdit.id] });
  assert.deepEqual(publishResponse(laptopEdit.id, r), { status: 201, body: { id: laptopEdit.id, forked: [phoneEdit.id] } });
  const address = formatAddress(me, K.profile, '');
  assert.deepEqual(s.heads(address).map((e) => e.id).sort(), [phoneEdit.id, laptopEdit.id].sort());

  // The laptop merges both heads into one version.
  const merged = ev({ kind: K.profile, slot: '', at: 12, prev: [phoneEdit, laptopEdit], body: { name: 'Erin G.', content: 'hi' } });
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
  const post = ev({ body: text('regular') });
  for (const e of [a, b, post]) s.publish(e);
  refused(s.publish(ev({ slot: 'a', at: 1, prev: b })), 'invalid', /^prev names a version at another address/);
  refused(s.publish(ev({ slot: 'a', at: 1, prev: post })), 'invalid', /^prev names a version at another address/);
  refused(s.publish(ev({ slot: 'a', at: 1, prev: [a, a] })), 'invalid', /^prev names each version once/);
});

test('queries return heads by default, ordered by published', () => {
  const s = store();
  const old = ev({ slot: '01a', body: text('old') });
  const newer = ev({ slot: '01b', at: 100, body: text('newer') });
  const oldEdited = ev({ slot: '01a', at: 200, prev: old, body: text('old, edited') });
  for (const e of [old, newer, oldEdited]) assert.equal(s.publish(e).ok, true);

  assert.deepEqual(contents(s.query({ where: { author: me, kind: K.article } })), ['newer', 'old, edited']);
  assert.deepEqual(contents(s.query({ where: { kind: K.article, slot: '01a' }, versions: 'all' })), ['old, edited', 'old']);
  assert.deepEqual(contents(s.query({ where: { kind: K.article, published: { $gte: at(50) } } })), ['newer']);
  assert.deepEqual(contents(s.query({ where: { kind: K.article }, limit: 1 })), ['newer']);
  assert.deepEqual(contents(s.query({ where: { kind: K.article }, sort: { updated: -1 } })), ['old, edited', 'newer']);
  assert.deepEqual(contents(s.query({ where: { kind: K.article }, sort: { published: 1 } })), ['old, edited', 'newer']);
});

test('follows are slots, so "who follows" and "whom do I follow" need no body', () => {
  const s = store();
  const follow = ev({ kind: K.follow, slot: fred.identity });
  s.publish(follow);
  assert.deepEqual(follow.body, {});
  assert.deepEqual(s.query({ where: { kind: K.follow, slot: fred.identity } }).map((e) => e.id), [follow.id]);
  // A second follow from a device that hadn't synced is the same address, so a fork, not a duplicate.
  const again = ev({ kind: K.follow, slot: fred.identity, at: 5 });
  assert.deepEqual(s.publish(again), { ok: true, forked: [follow.id] });
});

test('counts are of regular events and addresses, so a fork counts once, and of versions with versions: "all"', () => {
  const s = store();
  const post = ev({ body: text('a post') });
  const reply = event(fred, { body: text('a reply', { reply: post.id }) });
  s.publish(post);
  s.publish(reply);
  const v1 = ev({ kind: K.reaction, slot: post.id, body: { content: '+' } });
  // Two devices edit the same reaction without syncing: one address with two heads.
  const a = ev({ kind: K.reaction, slot: post.id, at: 5, prev: v1, body: { content: '🔥' } });
  const b = ev({ kind: K.reaction, slot: post.id, at: 6, prev: v1, body: { content: '❤️' } });
  for (const e of [v1, a, b]) s.publish(e);
  s.publish(event(fred, { kind: K.reaction, slot: post.id, body: { content: '+' } }));
  s.publish(ev({ kind: K.reaction, slot: reply.id, body: { content: '+' } }));

  assert.equal(s.count({ where: { kind: K.reaction, slot: post.id } }), 2, 'one per person reacting');
  assert.equal(s.count({ where: { kind: K.reaction, slot: post.id }, versions: 'all' }), 4);
  assert.equal(s.count({ where: { kind: K.reaction } }), 3);
  assert.equal(s.count({ where: { kind: K.post, 'body.reply': post.id } }), 1);
  assert.equal(s.count({ where: { kind: K.post } }), 2, 'regular events, one each');
  assert.equal(s.count({ where: { kind: digestOf({ nothing: true }) } }), 0);
  // A count is of everything that matches: it has no sort or limit.
  assert.throws(() => s.count({ where: {}, limit: 1 }), /a count has no limit/);
  assert.throws(() => s.count({ where: {}, sort: { published: -1 } }), /a count has no sort/);
});

test('deleting an address removes every version, refuses them again, and allows a later restart', () => {
  const s = store();
  const v1 = ev({ slot: 'gone', body: text('v1') });
  const v2 = ev({ slot: 'gone', at: 1, prev: v1, body: text('v2') });
  for (const e of [v1, v2]) s.publish(e);
  const del = ev({ kind: DELETION_KIND, at: 10, body: { delete: [formatAddress(me, K.article, 'gone')] } });
  assert.deepEqual(s.publish(del), { ok: true });

  assert.deepEqual(s.query({ where: { kind: K.article }, versions: 'all' }), []);
  assert.equal(s.get(v1.id), undefined);
  assert.equal(code(s.publish(v1)), 'deleted');
  assert.equal(code(s.publish(v2)), 'deleted');
  // An edit made after the deletion, of a version it removed, can't come back either.
  assert.equal(code(s.publish(ev({ slot: 'gone', at: 20, prev: v2, body: text('v3') }))), 'deleted');
  assert.deepEqual(s.query({ where: { kind: DELETION_KIND } }).map((e) => e.id), [del.id], 'the tombstone stays');
  // A version made at the deletion's time is deleted with it; a first version made after starts the address again.
  assert.equal(code(s.publish(ev({ slot: 'gone', at: 10, body: text('same time') }))), 'deleted');
  assert.equal(code(s.publish(ev({ slot: 'gone', at: 20, body: text('new start') }))), 'ok');
});

test('deleting by id removes a regular event, and refuses it again, even before it arrives', () => {
  const s = store();
  const post = ev({ body: text('oops') });
  const later = ev({ at: 1, body: text('not yet here') });
  s.publish(post);
  const del = ev({ kind: DELETION_KIND, at: 10, body: { delete: [post.id, later.id], content: 'Posted by mistake.' } });
  assert.deepEqual(s.publish(del), { ok: true });
  assert.equal(s.get(post.id), undefined);
  assert.deepEqual(s.query({ where: { kind: K.post } }), []);
  refused(s.publish(post), 'deleted', /was deleted/);
  refused(s.publish(later), 'deleted', /was deleted/);
  assert.equal(s.count({ where: { kind: K.post } }), 0);
});

test('a deletion by id never removes another author\'s event or a deletion, and ids of key and def events, which are addressable, delete nothing', () => {
  const s = store();
  const fredsPost = event(fred, { body: text('Fred\'s') });
  const fredsLater = event(fred, { at: 1, body: text('Fred\'s, later') });
  s.publish(fredsPost);
  const first = ev({ kind: DELETION_KIND, at: 5, body: { delete: [ev({ body: text('x') }).id] } });
  s.publish(first);
  const d = def(erin, DEFINITIONS.note);
  const ids = [fredsPost.id, fredsLater.id, erin.issue(0).id, first.id, d.id];
  const del = ev({ kind: DELETION_KIND, at: 10, body: { delete: ids } });
  assert.equal(code(s.publish(del)), 'ok', 'valid: the ids name events the deletion\'s rules don\'t let it remove');
  assert.equal(s.get(fredsPost.id)?.id, fredsPost.id);
  assert.equal(code(s.publish(fredsLater)), 'ok');
  for (const id of [erin.issue(0).id, first.id, d.id]) assert.equal(s.get(id)?.id, id);
  // Key events can't be deleted by address either.
  refused(s.publish(ev({ kind: DELETION_KIND, at: 11, body: { delete: [formatAddress(me, KEY_KIND, erin.signing(0).id)] } })), 'invalid', /key events cannot be deleted/);
});

test('expired events are refused and stop being served', () => {
  let now = T0 + 10_000;
  const live = storeWith(() => now, [erin]);
  const typing = ev({ kind: K.typing, expires: 30_000, body: {} });
  assert.equal(live.publish(typing).ok, true);
  assert.equal(live.query({ where: { kind: K.typing } }).length, 1);
  now = T0 + 30_000;
  assert.equal(live.query({ where: { kind: K.typing } }).length, 0);
  assert.equal(live.get(typing.id), undefined);
  assert.equal(code(live.publish(ev({ kind: K.typing, at: 1, expires: 20_000, body: {} }))), 'expired');
});

test('key events: needed before the events they sign, and revocation stops events made after it', () => {
  let now = T0 + 1_000;
  const s = new Store(() => now);
  const k1 = erin.issue(1, { at: 50 });
  const post = ev({ at: 60, n: 1, body: text('after') });
  refused(s.publish(post), 'kind-missing');
  // The test kinds, published by key 0.
  s.publish(erin.issue(0));
  for (const d of Object.values(DEFINITIONS)) s.publish(def(erin, d));
  assert.equal(refused(s.publish(post), 'key-missing').key, post.key);

  assert.equal(s.publish(k1).ok, true);
  assert.equal(s.publish(post).ok, true);
  assert.deepEqual(s.query({ where: { author: me, kind: KEY_KIND, slot: k1.slot } }).map((e) => e.id), [k1.id]);

  // The root retires the key: events the relay already has stay, and ones made since are refused.
  const retired = erin.issue(1, { at: 70, prev: k1, revoked: 'retired' });
  assert.equal(s.publish(retired).ok, true);
  assert.equal(s.get(post.id)?.id, post.id);
  const late = ev({ at: 80, n: 1, body: text('late') });
  refused(s.publish(late), 'key-revoked');
  // One made before, copied from another relay, is taken whenever it arrives, by its time.
  assert.equal(s.publish(ev({ at: 65, n: 1, body: text('copied') })).ok, true);
  assert.equal(s.publish(ev({ slot: 'article', at: 65, n: 1 })).ok, true);
  refused(s.publish(ev({ slot: 'article', at: 80, n: 1, prev: ev({ slot: 'article', at: 65, n: 1 }) })), 'key-revoked');

  // Once the key is compromised, only what the root endorsed is taken.
  const compromised = erin.issue(1, { at: 75, prev: retired, revoked: 'compromised' });
  assert.equal(s.publish(compromised).ok, true);
  const older = ev({ at: 55, n: 1, body: text('older') });
  refused(s.publish(older), 'key-revoked');
  assert.equal(s.publish(erin.issue(1, { at: 76, prev: compromised, revoked: 'compromised', endorsed: [older] })).ok, true);
  assert.equal(s.publish(older).ok, true);
  refused(s.publish(ev({ at: 56, n: 1, body: text('forged') })), 'key-revoked');

  // A revocation can't be withdrawn, and key events can't be deleted.
  assert.equal(code(s.publish(erin.issue(1, { at: 90, prev: compromised }))), 'invalid');
  const del = ev({ kind: DELETION_KIND, at: 95, body: { delete: [formatAddress(me, KEY_KIND, k1.slot!)] } });
  assert.equal(code(s.publish(del)), 'invalid');

  // A key past its until time is refused too.
  const k2 = erin.issue(2, { at: 100, until: 2_000 });
  assert.equal(s.publish(k2).ok, true);
  assert.equal(s.publish(ev({ at: 110, n: 2, body: text('k2 a') })).ok, true);
  now = T0 + 2_001;
  // Past its until, the relay still takes events made before it, but none made after.
  assert.equal(s.publish(ev({ at: 120, n: 2, body: text('k2 b') })).ok, true);
  refused(s.publish(ev({ at: 2_001, n: 2, body: text('k2 c') })), 'key-expired');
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

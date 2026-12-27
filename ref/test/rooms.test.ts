// Rooms (kinds/room.md, kinds/room-record.md), and the unlisted records they are kept in (03 §3.8, 08 §12.1, 10 §1.1).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { concat, b64u, canonical, utf8 } from '../src/codec.ts';
import { decryptRecord } from '../src/encrypted.ts';
import { checkDefinition, DELETION_KIND, ERASURE_KIND, kindOf, kinds, MESSAGE_KIND, MESSAGE_REACTION_KIND, ROOM_KIND, ROOM_LEAVE_KIND, ROOM_RECORD_KIND, slotFrom, MESSAGE_REACTION_DEFINITION, type Definition } from '../src/kinds.ts';
import { createNobodyRecord, createRecord, uriOf, type AnkhRecord, type Body } from '../src/record.ts';
import { checkRoom, conversationOf, countsNow, createRoomRecord, createRoomSecret, currentRoom, isDirect, openRoomRecord, roomKey, roomLocator } from '../src/rooms.ts';
import { box, createWrap, padded } from '../src/sealed.ts';
import { CIPHERTEXT_TYPE, keySlot } from '../src/algs.ts';
import { validateRecord } from '../src/validate.ts';
import { at, K, kem, makeIdentity, record, seed, storeWith, T0, teach } from './helpers.ts';

const ivy = makeIdentity('nobody/ivy');
const jon = makeIdentity('nobody/jon');
const eve = makeIdentity('nobody/eve');
type Who = typeof ivy;
const NOW = T0 + 1_000_000;
const RELAYS = ['https://relay.example.com'];
const lookup = kinds();

const room = (by: Who, slot: string, members: Who[], ms = 1, o: { secret?: string; edits?: AnkhRecord } = {}) =>
  createRecord({
    author: by.identity, signer: by.signing(0), kind: ROOM_KIND, slot, updated: at(ms),
    ...(o.edits ? { published: o.edits.published } : {}),
    body: { secret: o.secret ?? createRoomSecret(), members: members.map((m) => m.identity), relays: RELAYS },
  });
const say = (by: Who, r: AnkhRecord, content: string, ms = 10, slot = `s${ms}`, more: Body = {}) =>
  createRecord({ author: by.identity, signer: by.signing(0), kind: MESSAGE_KIND, slot, updated: at(ms), body: { locator: roomLocator(r.body.secret as string), content, ...more } });

test('a room goes to its members in a wrap, and what they say opens with its secret, signed (kinds/room.md)', () => {
  const r = room(ivy, jon.identity, [ivy, jon]);
  checkRoom(r);
  const w = createWrap(r, jon.identity, kem('rooms/jon').key, at(0));
  const opened = decryptRecord(w, lookup, jon.identity, (k) => (k === keySlot(jon.identity, kem('rooms/jon').key) ? kem('rooms/jon').secretKey : undefined));
  const got = opened.fields.ciphertext as AnkhRecord;
  assert.deepEqual(got, r);
  // Ivy didn't wait for Jon.
  const m = say(ivy, r, 'Lunch?');
  const e = createRoomRecord(m, r);
  assert.equal(validateRecord(e).valid, true);
  assert.deepEqual(Object.keys(e.body).sort(), ['ciphertext', 'locator']);
  assert.ok(!JSON.stringify(e).includes(ivy.identity) && !JSON.stringify(e).includes(jon.identity), 'it names no one');
  const inner = openRoomRecord(e, got, lookup);
  assert.deepEqual(inner, m);
  assert.equal(validateRecord(inner, [ivy.issue(0)]).valid, true);
  // Not with another secret, nor changed, nor moved.
  assert.throws(() => openRoomRecord(e, room(ivy, jon.identity, [ivy, jon]), lookup), /doesn't open/);
  assert.throws(() => openRoomRecord({ ...e, body: { ...e.body, deleter: eve.identity } }, r, lookup), /doesn't open/);
});

test('a message in a room, short, is about 3.1 KB', () => {
  const r = room(ivy, jon.identity, [ivy, jon]);
  const bytes = JSON.stringify(createRoomRecord(say(ivy, r, 'Lunch?'), r)).length;
  assert.ok(bytes > 3_000 && bytes < 3_300, `${bytes} bytes`);
});

test('the author of a room is in it, and one whose slot is an identity is between the two (kinds/room.md#fields)', () => {
  assert.doesNotThrow(() => checkRoom(room(ivy, 'g', [ivy, jon, eve])));
  assert.doesNotThrow(() => checkRoom(room(ivy, ivy.identity, [ivy])), 'notes to herself');
  assert.throws(() => checkRoom(room(ivy, 'g', [jon, eve])), /author is in it/);
  assert.throws(() => checkRoom(room(ivy, jon.identity, [ivy, jon, eve])), /between it and the author/);
  assert.throws(() => checkRoom(room(ivy, jon.identity, [ivy, eve])), /between it and the author/);
  assert.throws(() => checkRoom(room(ivy, jon.identity, [ivy])), /between it and the author/);
  assert.equal(isDirect(room(ivy, 'g', [ivy, jon])), false, 'a group of two is a group');
  const named = (r: AnkhRecord) => ({ ...r, body: { ...r.body, name: 'Lunch' } });
  assert.doesNotThrow(() => checkRoom(named(room(ivy, 'g', [ivy, jon]))));
  assert.throws(() => checkRoom(named(room(ivy, jon.identity, [ivy, jon]))), /only a group has one/);
});

test('what a room record holds is for this room, by a member, of a kind relays refuse bare, and ends when it does (kinds/room-record.md)', () => {
  const r = room(ivy, 'g', [ivy, jon]);
  const other = room(ivy, 'h', [ivy, jon, eve]);
  // Jon takes what Ivy said elsewhere, and puts it here: it says where it was for.
  const elsewhere = say(ivy, other, 'Yes!');
  assert.throws(() => createRoomRecord(elsewhere, r), /another room/);
  /** As createRoomRecord, by someone who doesn't check. */
  const secret = r.body.secret as string;
  const rest = { locator: roomLocator(secret) };
  const forge = (inner: unknown, more: { expires?: string } = {}) =>
    createNobodyRecord({ kind: ROOM_RECORD_KIND, published: at(10), ...more, body: { ...rest, ciphertext: b64u.encode(box(roomKey(secret), utf8(canonical(rest)), padded(inner))) } });
  assert.throws(() => openRoomRecord(forge(elsewhere), r, lookup), /another room/);
  assert.throws(() => openRoomRecord(forge(say(eve, r, 'Let me in')), r, lookup), /isn't in the room/);
  const public_ = record(ivy, { kind: K.post, slot: 'p', body: { content: 'x' } });
  assert.throws(() => openRoomRecord(forge(public_), r, lookup), /relays take bare/);
  const m = say(ivy, r, 'x');
  assert.throws(() => openRoomRecord(forge({ ...m, body: { ...m.body, content: 'y' } }), r, lookup), /wrong id/);
  assert.throws(() => openRoomRecord(forge(m, { expires: at(99) }), r, lookup), /expires at another time/);
  // One that expires does on both.
  const brief = createRecord({ author: ivy.identity, signer: ivy.signing(0), kind: MESSAGE_KIND, slot: 'b', updated: at(5), expires: at(90), body: m.body });
  const e = createRoomRecord(brief, r);
  assert.deepEqual([e.published, e.expires], [at(5), at(90)]);
  assert.deepEqual(openRoomRecord(e, r, lookup), brief);
});

test('anyone can make kinds for rooms, and a client without the definition says so (kinds/room.md#kinds-for-rooms)', () => {
  const POLL: Definition = { name: 'room-poll', publish: 'refuse', body: { type: 'object', fields: { locator: { type: 'string' }, question: { type: 'string' } }, required: ['locator', 'question'] } };
  const r = room(ivy, 'g', [ivy, jon]);
  const poll = createRecord({ author: jon.identity, signer: jon.signing(0), kind: kindOf(POLL), published: at(5), body: { locator: roomLocator(r.body.secret as string), question: 'Where?' }, lookup: kinds(POLL) } as Parameters<typeof createRecord>[0]);
  const e = createRoomRecord(poll, r);
  assert.deepEqual(openRoomRecord(e, r, kinds(POLL)), poll);
  assert.throws(() => openRoomRecord(e, r, lookup), /unsupported: .*no definition/);
  const leave = createRecord({ author: jon.identity, signer: jon.signing(0), kind: ROOM_LEAVE_KIND, published: at(6), body: { locator: roomLocator(r.body.secret as string) } });
  assert.deepEqual(openRoomRecord(createRoomRecord(leave, r), r, lookup), leave);
});

test('if two start a room with each other at once, both write to the later, and it is one conversation (kinds/room.md#the-current-version)', () => {
  const byIvy = room(ivy, jon.identity, [ivy, jon], 1);
  const byJon = room(jon, ivy.identity, [jon, ivy], 2);
  assert.equal(conversationOf(byIvy), conversationOf(byJon));
  assert.equal(currentRoom([byIvy, byJon])!.id, byJon.id);
  assert.equal(currentRoom([byJon, byIvy])!.id, byJon.id);
  // Ivy replaces a secret that leaked.
  const again = room(ivy, jon.identity, [ivy, jon], 3, { edits: byIvy });
  assert.equal(currentRoom([byIvy, byJon, again])!.id, again.id);
  // Groups are by address, so nobody else's is a version of one.
  assert.notEqual(conversationOf(room(ivy, 'g', [ivy, jon])), conversationOf(room(jon, 'g', [ivy, jon])));
  assert.throws(() => currentRoom([byIvy, room(ivy, 'g', [ivy, jon])]), /more than one conversation/);
});

test('who is removed can\'t read what follows, and what they say after doesn\'t count (kinds/room.md#changing-it)', () => {
  const before = room(ivy, 'g', [ivy, jon, eve], 1);
  const after = room(ivy, 'g', [ivy, jon], 20, { edits: before });
  const later = createRoomRecord(say(ivy, after, 'Eve is gone', 30), after);
  assert.throws(() => openRoomRecord(later, before, lookup), /doesn't open/);
  const open = (e: AnkhRecord) => openRoomRecord(e, before, lookup);
  assert.equal(countsNow(open(createRoomRecord(say(eve, before, 'Hi', 10), before)), after), true);
  assert.equal(countsNow(open(createRoomRecord(say(eve, before, 'Still here', 25), before)), after), false);
  assert.equal(countsNow(open(createRoomRecord(say(jon, before, 'Slow phone', 25), before)), after), true);
});

test('a message is edited, deleted for good, and reacted to (kinds/message.md, kinds/message-reaction.md)', () => {
  const s = storeWith(NOW, [ivy, jon]);
  const r = room(ivy, jon.identity, [ivy, jon]);
  const locator = roomLocator(r.body.secret as string);
  const first = say(ivy, r, 'Lucnh?', 10, 'm');
  const last = say(ivy, r, '', 20, 'm', { state: 'deleted' });
  const late = say(ivy, r, 'Lunch?', 30, 'm');
  for (const m of [first, last, late]) {
    assert.equal(validateRecord(m, [ivy.issue(0)]).valid, true);
    assert.match(JSON.stringify(s.publish(m, ivy.identity)), /never published/);
    s.put(m);
  }
  assert.equal(s.query({ where: { kind: MESSAGE_KIND } })[0]!.id, last.id, 'a deletion is the last, whatever its date');
  const body = { locator, subject: uriOf(first), reactions: ['❤️'] };
  const slot = slotFrom(MESSAGE_REACTION_DEFINITION, { author: jon.identity, body } as unknown as AnkhRecord);
  const reaction = createRecord({ author: jon.identity, signer: jon.signing(0), kind: MESSAGE_REACTION_KIND, slot, updated: at(12), body });
  assert.deepEqual(openRoomRecord(createRoomRecord(reaction, r), r, lookup), reaction);
  const none = createRecord({ author: jon.identity, signer: jon.signing(0), kind: MESSAGE_REACTION_KIND, slot, updated: at(13), body: { ...body, reactions: [] } });
  assert.equal(validateRecord(none, [jon.issue(0)]).valid, true);
});

const junk = (locator: string, n: number, deleter?: string) => createNobodyRecord({ kind: ROOM_RECORD_KIND, published: at(n), body: { locator, ...(deleter ? { deleter } : {}), ciphertext: b64u.encode(concat(CIPHERTEXT_TYPE, seed(`junk/${n}`, 1064))) } });

test('unlisted records are found only by a filter that names their kind and their value, by anyone (08 §12.1)', () => {
  const s = storeWith(NOW, [ivy, eve]);
  const [a, b, c] = [1, 2, 3].map((n) => roomLocator(b64u.encode(seed(`room/${n}`, 32)))) as [string, string, string];
  const [inA, inB, inC] = [junk(a, 1), junk(b, 2), junk(c, 3)];
  for (const e of [inA, inB, inC]) assert.deepEqual(s.publish(e, eve.identity), { ok: true });
  assert.deepEqual(s.publish(record(ivy, { kind: K.statement, at: 4, body: { content: 'Public', topics: [a.toLowerCase().replace(/[^a-z0-9]/g, '')] } })), { ok: true });
  const ids = (where: Record<string, unknown>, more: Record<string, unknown> = {}, viewer?: string) => s.query({ where, ...more } as Parameters<typeof s.query>[0], undefined, viewer).map((e) => e.id).sort();
  const kind = ROOM_RECORD_KIND;
  assert.deepEqual(ids({ kind, 'body.locator': a }), [inA.id]);
  assert.deepEqual(ids({ kind: { $eq: kind }, 'body.locator': { $eq: a } }), [inA.id]);
  assert.deepEqual(ids({ kind: { $in: [kind, K.statement] }, 'body.locator': { $in: [a, b] } }), [inA.id, inB.id].sort());
  for (const where of [
    { kind },
    { id: inA.id },
    { kind, id: inA.id },
    { 'body.locator': a },
    { author: 'did:null:null' },
    { kind, 'body.locator': { $exists: true } },
    { kind, 'body.locator': { $gte: '' } },
    { kind, 'body.locator': { $ne: b } },
    { kind, 'body.locator': { $nin: [b] } },
    { kind, $or: [{ 'body.locator': a }] },
    { kind, $and: [{ 'body.locator': a }] },
    { kind: { $ne: K.post }, 'body.locator': a },
  ]) {
    for (const viewer of [undefined, eve.identity]) {
      assert.deepEqual(ids(where, { versions: 'all' }, viewer), [], JSON.stringify(where));
      assert.equal(s.count({ where } as Parameters<typeof s.count>[0], undefined, viewer), 0, JSON.stringify(where));
      assert.equal(s.live({ where } as Parameters<typeof s.live>[0], undefined, viewer).matches(inA), false, JSON.stringify(where));
    }
  }
  assert.equal(s.count({ where: {} }), s.count({ where: { kind: { $ne: kind } } }), 'nor counted with everything');
  assert.equal(s.count({ where: { kind, 'body.locator': a } }), 1);
  assert.equal(s.live({ where: { kind, 'body.locator': a } }).matches(inA), true);
  assert.equal(s.live({ where: { kind, 'body.locator': a } }).matches(inB), false);
  // Subqueries see as much, and name what they find.
  assert.deepEqual(ids({ kind: K.statement, author: { $in: { $from: { kind }, $select: 'author' } } }), []);
  assert.deepEqual(ids({ kind, 'body.locator': { $in: { $from: { kind, 'body.locator': a }, $select: 'body.locator' } } }), [inA.id]);
  assert.deepEqual(ids({ kind, 'body.locator': { $in: { $from: { kind }, $select: 'body.locator' } } }), []);
  // Nor does an include find one by its id.
  const page = s.page({ where: { kind, 'body.locator': a }, include: [{ where: { kind, id: { $in: { $select: 'id' } } } }] } as Parameters<typeof s.page>[0]);
  assert.deepEqual([page.records.length, page.included!.length], [1, 0]);
});

test('once a relay keeps a room, it takes what comes to it from anyone (10 §1.1)', () => {
  const s = storeWith(NOW, [ivy, jon, eve], { rules: [{ where: { kind: ROOM_RECORD_KIND }, authors: [ivy.identity], maxBytes: 3_000 }, { where: {} }] });
  const [mine, other] = [1, 2].map((n) => roomLocator(b64u.encode(seed(`open/${n}`, 32)))) as [string, string];
  const code = (r: ReturnType<typeof s.publish>) => (r.ok ? 'ok' : r.code);
  assert.equal(code(s.publish(junk(mine, 1))), 'auth-required');
  assert.equal(code(s.publish(junk(mine, 1), eve.identity)), 'restricted');
  assert.equal(code(s.publish(junk(mine, 1), ivy.identity)), 'ok');
  assert.equal(code(s.publish(junk(mine, 2))), 'ok', 'anyone who knows it, saying nothing of who they are');
  assert.equal(code(s.publish(junk(mine, 3), eve.identity)), 'ok');
  assert.equal(code(s.publish(junk(other, 4))), 'auth-required', 'but nowhere else');
  const big = createNobodyRecord({ kind: ROOM_RECORD_KIND, published: at(5), body: { locator: mine, ciphertext: b64u.encode(concat(CIPHERTEXT_TYPE, seed('big', 3_000))) } });
  assert.equal(code(s.publish(big)), 'too-large');
});

test('a deleter takes theirs off relays, one or all, and no one else can (kinds/room-record.md#deleting)', () => {
  const s = storeWith(NOW, [ivy, jon, eve]);
  const locator = roomLocator(createRoomSecret());
  // Jon stands for an identity made for the room.
  const [one, two, bare] = [junk(locator, 1, jon.identity), junk(locator, 2, jon.identity), junk(locator, 3)];
  for (const e of [one, two, bare]) assert.deepEqual(s.publish(e, eve.identity), { ok: true });
  const left = () => s.query({ where: { kind: ROOM_RECORD_KIND, 'body.locator': locator } }).map((e) => e.id).sort();
  s.publish(record(eve, { kind: DELETION_KIND, at: 5, body: { ids: [one.id, bare.id] } }));
  assert.equal(left().length, 3);
  assert.deepEqual(s.publish(record(jon, { kind: DELETION_KIND, at: 6, body: { ids: [one.id] } })), { ok: true });
  assert.deepEqual(left(), [two.id, bare.id].sort());
  assert.deepEqual(s.publish(record(jon, { signer: jon.root, kind: ERASURE_KIND, at: 7, body: { identity: jon.identity } })), { ok: true });
  assert.deepEqual(left(), [bare.id]);
});

test('unlisted: a required string or CID of the body, indexed exact, in a kind without readers (03 §3.8)', () => {
  const s = storeWith(NOW, [ivy]);
  const base = { name: 'x', unlisted: 'body.at' };
  const def = (more: Record<string, unknown> = {}, type: unknown = { type: 'string', index: ['exact'] }, required = ['at']) => ({ ...base, body: { type: 'object', fields: { at: type, to: { type: 'identity', index: ['exact'] } }, required }, ...more }) as unknown as Definition;
  assert.doesNotThrow(() => checkDefinition(def()));
  assert.doesNotThrow(() => checkDefinition(def({}, { type: 'cid', index: ['exact'] })));
  assert.doesNotThrow(() => checkDefinition(def({ slot: { type: 'string' } })));
  assert.throws(() => checkDefinition(def({}, undefined, [])), /body\.at is not body\. and a required field/);
  assert.throws(() => checkDefinition(def({ unlisted: 'author' })), /author is not body\./);
  assert.throws(() => checkDefinition(def({}, { type: 'string' })), /indexed exact/);
  assert.throws(() => checkDefinition(def({}, { type: 'integer', index: ['exact'] })), /string or cid/);
  assert.throws(() => checkDefinition(def({}, { type: 'array', of: { type: 'string' }, index: ['exact'] })), /string or cid/);
  assert.throws(() => checkDefinition(def({ readers: ['body.to'] }, undefined, ['at', 'to'])), /not with readers/);
  // A signed kind may have it too: only its author writes, and only who knows the value reads.
  const d = def();
  assert.equal(teach(s, d).ok, true);
  const e = record(ivy, { kind: kindOf(d), at: 1, body: { at: 'zq' } });
  assert.deepEqual(s.publish(e), { ok: true });
  assert.deepEqual(s.query({ where: { author: ivy.identity } }).filter((x) => x.id === e.id), []);
  assert.equal(s.query({ where: { kind: e.kind, 'body.at': 'zq' } }).length, 1);
});

test('room vectors open, or don\'t, as they say', () => {
  const { rooms } = JSON.parse(readFileSync(new URL('../vectors/encryption.json', import.meta.url), 'utf8'));
  assert.ok(rooms.cases.length > 0);
  for (const v of rooms.versions) {
    checkRoom(v.room);
    assert.equal(roomLocator(v.room.body.secret), v.locator);
  }
  for (const c of rooms.cases) {
    const open = () => openRoomRecord(c.record, rooms.versions[c.version].room, lookup);
    if (c.valid) assert.deepEqual(open(), c.holds, c.name);
    else assert.throws(open, c.unsupported ? /unsupported:/ : /invalid:/, c.name);
  }
});

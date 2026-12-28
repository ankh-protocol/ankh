// 12: spaces. Records only a space's members can read, enforced by any relay
// from the space record, the member records and the deletions it holds.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress, parseAddress, parseSpace } from '../src/address.ts';
import { NOBODY } from '../src/algs.ts';
import { publishResponse, type ErrorBody, type ErrorCode } from '../src/http.ts';
import {
  AUTH_KIND,
  DELETION_KIND,
  ENCRYPTION_KEY_DEFINITION,
  ENCRYPTION_KEY_KIND,
  HOMES_KIND,
  KEY_DEFINITION,
  KEY_KIND,
  kindOf,
  MEMBER_KIND,
  SPACE_KIND,
  WRAP_DEFINITION,
  WRAP_KIND,
  type Definition,
} from '../src/kinds.ts';
import type { Filter } from '../src/query.ts';
import { addressOf, checkAgainstKind, createRecord, uriOf, type AnkhRecord, type Body } from '../src/record.ts';
import type { PutResult, Store } from '../src/store.ts';
import { validateRecord } from '../src/validate.ts';
import { at, following, K, makeIdentity, record, storeWith, T0, teach, testKinds, text, type TestIdentity } from './helpers.ts';

// The Book Club: an identity of its own, which owns the space (12 §1.1).
const club = makeIdentity('club');
const alice = makeIdentity('alice');
const bob = makeIdentity('bob');
const mallory = makeIdentity('mallory');

const SLOT = '01m98r3w0f9y2q8m5d1h6t4bzk';
const SPACE = formatAddress(club.identity, SPACE_KIND, SLOT);
const RELAYS = ['https://relay.example.com'];

function spaceRecord(o: { at?: number; edits?: AnkhRecord; body?: Body } = {}): AnkhRecord {
  return record(club, { kind: SPACE_KIND, slot: SLOT, space: SPACE, at: o.at, edits: o.edits, body: { relays: RELAYS, name: 'Book Club', ...o.body } });
}

function member(who: TestIdentity, role: string, o: { at?: number; edits?: AnkhRecord } = {}): AnkhRecord {
  return record(club, { kind: MEMBER_KIND, slot: who.identity, space: SPACE, at: o.at, edits: o.edits, body: { role } });
}

/** A post in the club, or in public with `space: null`. */
function post(who: TestIdentity, slot: string, content: string, o: { at?: number; space?: string | null; edits?: AnkhRecord } = {}): AnkhRecord {
  return record(who, { kind: K.post, slot, space: o.space === null ? undefined : (o.space ?? SPACE), at: o.at, edits: o.edits, body: text(content) });
}

const postSlot = (n: number) => `UruisWEHRz${n}`;

/** A store with everyone's key records and the test kinds. */
function store(): Store {
  return storeWith(T0 + 1_000_000, [club, alice, bob, mallory]);
}

/** A store holding the club, with Alice a writer and Bob a reader. */
function clubStore(body: Body = {}): Store {
  const s = store();
  for (const e of [spaceRecord({ body }), member(alice, 'writer'), member(bob, 'reader')]) assert.deepEqual(s.publish(e, club.identity), { ok: true });
  return s;
}

function refused(r: PutResult, error: ErrorCode): ErrorBody {
  assert.equal(r.ok, false, `expected ${error}, got ${JSON.stringify(r)}`);
  const { status, body } = publishResponse('x', r);
  assert.equal((body as ErrorBody).error, error);
  assert.equal(status, error === 'space-missing' ? 409 : status);
  return body as ErrorBody;
}

const inClub = (where: Filter = {}) => ({ where: { space: SPACE, ...where } });
const contents = (es: AnkhRecord[]) => es.map((e) => e.body.content).sort();

test('an address in a space is the space\'s address and the record\'s; a space record\'s is its own', () => {
  const inside = formatAddress(alice.identity, K.nickname, bob.identity, SPACE);
  assert.equal(inside, `${SPACE}/${alice.identity}/${K.nickname}/${bob.identity}`);
  assert.deepEqual(parseAddress(inside), { space: SPACE, author: alice.identity, kind: K.nickname, slot: bob.identity });
  assert.equal(formatAddress(club.identity, SPACE_KIND, SLOT, SPACE), SPACE, 'a space record has the short form');
  assert.deepEqual(parseAddress(SPACE), { space: SPACE, author: club.identity, kind: SPACE_KIND, slot: SLOT });
  assert.deepEqual(parseSpace(SPACE), { owner: club.identity, slot: SLOT });
  assert.equal(parseSpace(formatAddress(club.identity, K.essay, SLOT)), undefined, 'only a space record\'s address names a space');

  // The same author, kind and slot are a different address in public.
  assert.notEqual(inside, formatAddress(alice.identity, K.nickname, bob.identity));
  // A slot holding an address in a space round-trips.
  const bookmark = formatAddress(bob.identity, K.bookmark, inside, SPACE);
  assert.equal(parseAddress(bookmark)?.slot, inside);

  for (const bad of [
    `${SPACE}/${alice.identity}/${K.post}`, // five segments
    `${formatAddress(club.identity, K.essay, SLOT)}/${alice.identity}/${K.post}/x`, // not a space
    `${SPACE}/${alice.identity}/${SPACE_KIND}/x`, // a space inside a space
    `${SPACE}/${SPACE.slice('ankh:'.length)}`, // the space twice
  ]) {
    assert.equal(parseAddress(bad), undefined, bad);
  }
});

test('the space record, members and deletions in a space are checked as their definitions and 12 say', () => {
  const keys = [club, alice, bob].map((w) => w.issue(0));
  const reason = (e: AnkhRecord) => {
    const v = validateRecord(e, keys, testKinds);
    return v.valid ? 'valid' : v.reason;
  };
  assert.equal(reason(spaceRecord()), 'valid');
  assert.equal(reason(member(alice, 'writer')), 'valid');
  assert.equal(reason(post(alice, postSlot(1), 'hi')), 'valid');

  assert.match(reason(spaceRecord({ body: { relays: [] } })), /relays/);
  assert.match(reason(spaceRecord({ body: { visibility: 'friends' } })), /visibility/);
  assert.match(reason(spaceRecord({ body: { type: 'Forum' } })), /type/);
  assert.match(reason(record(club, { kind: SPACE_KIND, slot: SLOT, space: formatAddress(club.identity, SPACE_KIND, 'other'), body: { relays: RELAYS } })), /in itself/);
  // It's in a space, its own, and member records are in one and its owner's (12 §1, §3).
  assert.match(reason(record(club, { kind: SPACE_KIND, slot: SLOT, body: { relays: RELAYS } })), /are in a space/);
  assert.match(reason(record(club, { kind: MEMBER_KIND, slot: alice.identity, body: { role: 'writer' } })), /are in a space/);
  assert.match(reason(record(alice, { kind: MEMBER_KIND, slot: bob.identity, space: SPACE, body: { role: 'writer' } })), /authored by their space's owner/);
  // A member record naming the owner is valid, and means nothing: the owner has every role.
  assert.equal(reason(member(club, 'reader')), 'valid');
  // What says something of an identity to everyone is never in a space (12 §2): a key revoked in one would be revoked nowhere.
  const auth = createRecord({ author: alice.identity, signer: alice.signing(0), kind: AUTH_KIND, published: at(), expires: at(60_000), space: SPACE, body: { url: RELAYS[0]! } });
  assert.match(reason(auth), /never in a space/);
  assert.match(reason(record(alice, { kind: HOMES_KIND, slot: '', space: SPACE, body: { relays: RELAYS } })), /never in a space/);
  for (const [kind, d] of [[KEY_KIND, KEY_DEFINITION], [ENCRYPTION_KEY_KIND, ENCRYPTION_KEY_DEFINITION]] as const) {
    assert.throws(() => checkAgainstKind({ ...alice.issue(0), kind, space: SPACE }, d), /never in a space/);
  }
  // Nor is a record by nobody, who has no role in one.
  const wrap = { author: NOBODY, key: null, sig: null, id: '', kind: WRAP_KIND, published: at(), space: SPACE, body: {} } as unknown as AnkhRecord;
  assert.throws(() => checkAgainstKind(wrap, WRAP_DEFINITION), /never in a space/);
  assert.match(reason(record(alice, { kind: K.statement, space: SPACE.replace(SPACE_KIND, K.essay), body: text('x') })), /space must be/);

  // A deletion in a space naming anyone's records is well formed; whether its author may remove them is the relay's to check.
  const removal = (body: Body, inSpace = true) => record(alice, { kind: DELETION_KIND, space: inSpace ? SPACE : undefined, body });
  assert.equal(reason(removal({ addresses: [formatAddress(bob.identity, K.post, postSlot(1), SPACE)] })), 'valid');
  assert.match(reason(removal({ content: 'nothing' })), /at least one/);
  assert.match(reason(removal({ addresses: [formatAddress(bob.identity, K.post, postSlot(1))] })), /same space/);
  assert.match(reason(removal({ addresses: [formatAddress(bob.identity, K.post, postSlot(1))] }, false)), /outside spaces/);
  assert.match(reason(removal({ addresses: [formatAddress(club.identity, MEMBER_KIND, bob.identity, SPACE)] })), /only the owner/);
  assert.equal(reason(removal({ addresses: [formatAddress(club.identity, MEMBER_KIND, alice.identity, SPACE)] })), 'valid', 'her own');
  assert.match(reason(removal({ addresses: [SPACE] })), /only the owner/);
  // A deletion of an address in a space is in that space too.
  const deletion = (space?: string) => record(alice, { kind: DELETION_KIND, space, body: { addresses: [formatAddress(alice.identity, K.post, postSlot(1), SPACE)] } });
  assert.equal(reason(deletion(SPACE)), 'valid');
  assert.match(reason(deletion()), /same space/);
});

test('only writers publish in a space, and those who may not see it can\'t tell it exists', () => {
  const s = store();
  // Before the relay has the space, everyone is told to publish it first.
  const early = refused(s.publish(post(alice, postSlot(1), 'early'), alice.identity), 'space-missing');
  assert.equal(early.space, SPACE);
  // Only the owner names members, so a member record can't come first either.
  refused(s.publish(member(alice, 'writer'), alice.identity), 'space-missing');

  // The space record needs nothing first. Any member can publish it and the
  // memberships, since the owner signed them, but only once the relay knows them as one.
  assert.deepEqual(s.publish(spaceRecord(), alice.identity), { ok: true });
  refused(s.publish(member(alice, 'writer'), alice.identity), 'space-missing');
  assert.deepEqual(s.publish(member(alice, 'writer'), club.identity), { ok: true });
  assert.deepEqual(s.publish(member(bob, 'reader'), alice.identity), { ok: true });

  assert.deepEqual(s.publish(post(alice, postSlot(1), 'Chapter 3 was the best one.'), alice.identity), { ok: true });
  assert.deepEqual(s.publish(post(club, postSlot(2), 'Next month: Dune.'), club.identity), { ok: true }, 'the owner writes without a member record');
  // What a record may do depends on its author, not on who sends it.
  assert.deepEqual(s.publish(post(alice, postSlot(3), 'sent by Bob'), bob.identity), { ok: true });
  refused(s.publish(post(bob, postSlot(4), 'I only read'), bob.identity), 'restricted');
  refused(s.publish(record(bob, { kind: MEMBER_KIND, slot: mallory.identity, space: SPACE, body: { role: 'writer' } }), bob.identity), 'invalid');

  // Someone who may not see the space gets the same answer as for a space the relay doesn't have.
  const outsider = refused(s.publish(post(mallory, postSlot(5), 'let me in'), mallory.identity), 'space-missing');
  const nowhere = refused(s.publish(post(mallory, postSlot(5), 'let me in', { space: formatAddress(club.identity, SPACE_KIND, 'nope') }), mallory.identity), 'space-missing');
  assert.equal(outsider.message, nowhere.message);
  // Even a record the relay already has, sent by someone who may not see the space, isn't told apart.
  const held = post(alice, postSlot(1), 'Chapter 3 was the best one.');
  refused(s.publish(held), 'space-missing');
  refused(s.publish(held, mallory.identity), 'space-missing');
  assert.deepEqual(s.publish(held, bob.identity), { ok: true, duplicate: true });
});

test('a query reaches into a space only when it names it, and only for those who may read it', () => {
  const s = clubStore();
  s.publish(post(alice, postSlot(1), 'in the club'), alice.identity);
  s.publish(post(alice, postSlot(2), 'in public', { space: null }));

  // Without a condition on space, only public records, whoever asks.
  for (const viewer of [undefined, alice.identity, mallory.identity]) {
    assert.deepEqual(contents(s.query({ where: { author: alice.identity, kind: K.post } }, undefined, viewer)), ['in public']);
  }
  // Naming the space: members see it; outsiders and anonymous requests see nothing.
  assert.deepEqual(contents(s.query(inClub({ kind: K.post }), undefined, alice.identity)), ['in the club']);
  assert.deepEqual(contents(s.query(inClub({ kind: K.post }), undefined, bob.identity)), ['in the club']);
  assert.deepEqual(s.query(inClub(), undefined, mallory.identity), []);
  assert.deepEqual(s.query(inClub(), undefined, undefined), []);
  assert.deepEqual(s.query({ where: { space: { $exists: true } } }, undefined, mallory.identity), []);
  // $ne and $nin name no space, so they reach none.
  assert.deepEqual(s.query({ where: { kind: K.post, space: { $ne: 'x' } } }, undefined, alice.identity).map((e) => e.space), [undefined]);
  // Counts don't give it away either.
  assert.equal(s.count(inClub(), undefined, mallory.identity), 0);
  assert.equal(s.count(inClub({ kind: K.post }), undefined, alice.identity), 1);

  // A member finds their own memberships, in every space the relay holds.
  const mine = { where: { kind: MEMBER_KIND, slot: alice.identity, space: { $exists: true } } };
  assert.deepEqual(s.query(mine, undefined, alice.identity).map((e) => e.space), [SPACE]);
  assert.deepEqual(s.query(mine, undefined, mallory.identity), []);

  // Subqueries see the same: only what's named, and only what the asker may read.
  const byMembers = { kind: K.post, space: SPACE, author: { $in: { $from: { kind: MEMBER_KIND, space: SPACE }, $select: 'slot' } } };
  assert.deepEqual(contents(s.query({ where: byMembers }, undefined, bob.identity)), ['in the club']);
  const unnamed = { kind: K.post, space: SPACE, author: { $in: { $from: { kind: MEMBER_KIND }, $select: 'slot' } } };
  assert.deepEqual(s.query({ where: unnamed }, undefined, bob.identity), [], 'a subquery that names no space reaches none');
});

test('the same author, kind and slot are different addresses in a space and in public', () => {
  const s = clubStore();
  const publicFollow = record(alice, following(bob.identity));
  const clubFollow = record(alice, { ...following(bob.identity), space: SPACE });
  assert.deepEqual(s.publish(publicFollow), { ok: true });
  assert.deepEqual(s.publish(clubFollow, alice.identity), { ok: true }, 'not another version of the public follow');
  assert.equal(s.query({ where: { kind: K.follow, author: alice.identity } }, undefined, alice.identity).length, 1);
  assert.equal(s.query(inClub({ kind: K.follow }), undefined, alice.identity).length, 1);
  // A version in the space takes the place of the one there, and never of the public one.
  const moved = record(alice, { ...following(bob.identity), space: SPACE, at: 5, edits: publicFollow });
  refused(s.publish(moved, alice.identity, { replaces: publicFollow.id }), 'conflict');
  assert.deepEqual(s.publish(moved, alice.identity, { replaces: clubFollow.id }), { ok: true });
  assert.equal(s.current(addressOf(publicFollow))?.id, publicFollow.id);
});

test('a record in a space has a URI in it, and replies to it are found by it', () => {
  const s = clubStore();
  const inside = post(alice, postSlot(1), 'in the club');
  const outside = post(alice, postSlot(1), 'in public', { space: null });
  s.publish(inside, alice.identity);
  s.publish(outside);
  assert.equal(uriOf(inside), formatAddress(alice.identity, K.post, postSlot(1), SPACE));
  assert.equal(uriOf(outside), formatAddress(alice.identity, K.post, postSlot(1)));
  const note = record(alice, { kind: K.note, space: SPACE, body: { content: 'x' } });
  assert.equal(uriOf(note), `${SPACE}/${alice.identity}/${note.id}`, 'a regular record\'s URI, after its space\'s address');
  // A reply in the club to each: the same author, kind and slot, told apart by space.
  const reply = (n: number, to: AnkhRecord) => record(bob, { kind: K.comment, slot: postSlot(n), space: SPACE, body: text('re', { parent: uriOf(to), ancestors: [uriOf(to)], depth: 1 }) });
  s.publish(member(bob, 'writer', { at: 1, edits: s.current(formatAddress(club.identity, MEMBER_KIND, bob.identity, SPACE)) }), club.identity);
  for (const r of [reply(2, inside), reply(3, outside)]) assert.deepEqual(s.publish(r, bob.identity), { ok: true });
  assert.equal(s.query(inClub({ 'body.parent': { $in: [uriOf(inside), uriOf(outside)] } }), undefined, bob.identity).length, 2);
  assert.equal(s.query(inClub({ 'body.parent': uriOf(inside) }), undefined, bob.identity).length, 1);
  assert.equal(s.query(inClub({ 'body.parent': uriOf(outside) }), undefined, bob.identity).length, 1);
});

test('a listed space shows its space record to anyone, and nothing else', () => {
  const s = clubStore({ visibility: 'listed', type: 'forum' });
  s.publish(post(alice, postSlot(1), 'members only'), alice.identity);
  const found = s.query({ where: { kind: SPACE_KIND, space: { $exists: true } } });
  assert.deepEqual(found.map((e) => e.body.type), ['forum']);
  assert.deepEqual(s.query(inClub({ kind: K.post })), []);
  assert.deepEqual(s.query(inClub({ kind: MEMBER_KIND })), []);
  // Anyone may tell it exists, so an outsider is told they may not write, not that it's missing.
  refused(s.publish(post(mallory, postSlot(2), 'hello?'), mallory.identity), 'restricted');
});

test('a space anyone may read is read anonymously, and written only by its writers', () => {
  const s = clubStore({ visibility: 'public' });
  s.publish(post(alice, postSlot(1), 'open to all'), alice.identity);
  assert.deepEqual(contents(s.query(inClub({ kind: K.post }))), ['open to all']);
  refused(s.publish(post(mallory, postSlot(2), 'me too')), 'restricted');
});

test('moderators remove records from a space, by address and by id, and members can be removed', () => {
  const s = clubStore();
  const spam = post(alice, postSlot(1), 'spam');
  const note = record(alice, { kind: K.statement, space: SPACE, at: 1, body: text('more spam') });
  s.publish(spam, alice.identity);
  s.publish(note, alice.identity);
  const removal = (who: TestIdentity, at: number) =>
    record(who, { kind: DELETION_KIND, space: SPACE, at, body: { ids: [note.id], addresses: [formatAddress(alice.identity, K.post, postSlot(1), SPACE)] } });
  refused(s.publish(removal(bob, 10), bob.identity), 'restricted');
  // A writer naming someone else's record only by id is taken, and removes nothing.
  assert.deepEqual(s.publish(record(bob, { kind: DELETION_KIND, space: SPACE, at: 9, body: { ids: [note.id] } }), bob.identity), { ok: true });
  assert.equal(s.query(inClub({ kind: K.statement }), undefined, alice.identity).length, 1);

  // Bob becomes a moderator, and removes them.
  const bobMember = s.current(formatAddress(club.identity, MEMBER_KIND, bob.identity, SPACE))!;
  assert.deepEqual(s.publish(member(bob, 'moderator', { at: 5, edits: bobMember }), club.identity), { ok: true });
  assert.deepEqual(s.publish(removal(bob, 11), bob.identity), { ok: true });
  assert.deepEqual(s.query(inClub({ kind: { $in: [K.post, K.statement] } }), undefined, alice.identity), []);
  refused(s.publish(spam, alice.identity), 'deleted');
  refused(s.publish(note, alice.identity), 'deleted');

  // The owner removes Alice by deleting her member record; she can no longer read or write.
  s.publish(post(club, postSlot(2), 'after'), club.identity);
  const aliceMember = formatAddress(club.identity, MEMBER_KIND, alice.identity, SPACE);
  assert.deepEqual(s.publish(record(club, { kind: DELETION_KIND, space: SPACE, at: 20, body: { addresses: [aliceMember] } }), club.identity), { ok: true });
  assert.deepEqual(s.query(inClub({ kind: K.post }), undefined, alice.identity), []);
  refused(s.publish(post(alice, postSlot(3), 'still here?', { at: 30 }), alice.identity), 'space-missing');
  // She can still delete what she wrote there, as its author, though she may not see the space.
  const own = formatAddress(alice.identity, K.post, postSlot(1), SPACE);
  const deletion = record(alice, { kind: DELETION_KIND, space: SPACE, at: 40, body: { addresses: [own] } });
  refused(s.publish(deletion, mallory.identity), 'space-missing');
  assert.deepEqual(s.publish(deletion, alice.identity), { ok: true });
});

test('members leave by deleting their own member record, whatever their role, and may be let in again (12 §3)', () => {
  const s = clubStore();
  const leaving = (who: TestIdentity, at: number, by = who) => record(by, { kind: DELETION_KIND, space: SPACE, at, body: { addresses: [formatAddress(club.identity, MEMBER_KIND, who.identity, SPACE)] } });
  const isMember = (who: TestIdentity) => s.current(formatAddress(club.identity, MEMBER_KIND, who.identity, SPACE)) !== undefined;
  s.publish(post(alice, postSlot(1), 'so long'), alice.identity);

  // Nobody else's, not even a moderator's of another.
  refused(s.publish(leaving(alice, 5, bob), bob.identity), 'invalid');
  // A reader may, though they may publish nothing else.
  assert.deepEqual(s.publish(leaving(bob, 6), bob.identity), { ok: true });
  assert.equal(isMember(bob), false);
  assert.deepEqual(s.query(inClub(), undefined, bob.identity), []);
  refused(s.publish(member(bob, 'reader'), club.identity), 'deleted');

  // What a member wrote stays, unless they delete all of theirs, which takes their membership along.
  assert.deepEqual(s.publish(leaving(alice, 7), alice.identity), { ok: true });
  assert.deepEqual(contents(s.query(inClub({ kind: K.post }), undefined, club.identity)), ['so long']);
  assert.deepEqual(s.publish(member(alice, 'writer', { at: 8 }), club.identity), { ok: true });
  assert.equal(isMember(alice), true, 'let in again');
  assert.deepEqual(s.publish(record(alice, { kind: DELETION_KIND, space: SPACE, at: 9, body: { identities: [alice.identity] } }), alice.identity), { ok: true });
  assert.equal(isMember(alice), false);
  assert.deepEqual(s.query(inClub({ kind: K.post }), undefined, club.identity), []);
});

test('in a space, a record is served only to members who are its readers too (08 §12, 12 §6.2)', () => {
  const NOTE: Definition = { name: 'note-to', readers: ['body.to'], body: { type: 'object', fields: { to: { type: 'identity', index: ['exact'] } }, required: ['to'] } };
  const s = clubStore();
  assert.equal(teach(s, NOTE).ok, true);
  const kind = kindOf(NOTE);
  const toBob = record(alice, { kind, space: SPACE, at: 6, body: { to: bob.identity } });
  const toMallory = record(alice, { kind, space: SPACE, at: 7, body: { to: mallory.identity } });
  for (const e of [toBob, toMallory]) assert.deepEqual(s.publish(e, alice.identity), { ok: true });
  const read = (who: { identity: string }) => s.query(inClub({ kind }), undefined, who.identity).map((e) => e.id);
  assert.deepEqual(read(bob), [toBob.id]);
  assert.deepEqual(read(alice), [], 'a member it isn\'t to');
  assert.deepEqual(read(club), [], 'nor the owner');
  assert.deepEqual(read(mallory), [], 'nor whom it is to, who isn\'t a member');
});

test('in a space, an unlisted record is found only by a member who names its value (08 §12.1, 12 §6.2)', () => {
  const CLUE: Definition = { name: 'clue', unlisted: 'body.at', body: { type: 'object', fields: { at: { type: 'string', index: ['exact'] } }, required: ['at'] } };
  const s = clubStore();
  assert.equal(teach(s, CLUE).ok, true);
  const kind = kindOf(CLUE);
  const clue = record(alice, { kind, space: SPACE, at: 6, body: { at: 'zq' } });
  assert.deepEqual(s.publish(clue, alice.identity), { ok: true });
  const read = (where: Filter, who?: { identity: string }) => s.query({ where }, undefined, who?.identity).map((e) => e.id);
  assert.deepEqual(read({ space: SPACE, kind, 'body.at': 'zq' }, bob), [clue.id]);
  assert.deepEqual(read({ space: SPACE, kind }, bob), []);
  assert.deepEqual(read({ kind, 'body.at': 'zq' }, bob), [], 'a filter that names no space');
  assert.deepEqual(read({ space: SPACE, kind, 'body.at': 'zq' }, mallory), []);
  assert.deepEqual(read({ space: SPACE, kind, 'body.at': 'zq' }), []);
});

test('a deletion by id removes only its author\'s records in its own space', () => {
  const s = clubStore();
  const inside = record(alice, { kind: K.statement, space: SPACE, at: 1, body: text('inside') });
  s.publish(inside, alice.identity);
  // A public deletion naming it by id leaves it be.
  assert.deepEqual(s.publish(record(alice, { kind: DELETION_KIND, at: 2, body: { ids: [inside.id] } })), { ok: true });
  assert.equal(s.query(inClub({ kind: K.statement }), undefined, alice.identity).length, 1);
  assert.deepEqual(s.publish(record(alice, { kind: DELETION_KIND, space: SPACE, at: 3, body: { ids: [inside.id] } }), alice.identity), { ok: true });
  assert.equal(s.query(inClub({ kind: K.statement }), undefined, alice.identity).length, 0);
});

test('deleting the space record deletes the space', () => {
  const s = clubStore();
  s.publish(post(alice, postSlot(1), 'in the club'), alice.identity);
  assert.deepEqual(s.publish(record(club, { kind: DELETION_KIND, space: SPACE, at: 10, body: { addresses: [SPACE] } }), club.identity), { ok: true });
  assert.equal(s.spaceRecord(SPACE), undefined);
  assert.deepEqual(s.query(inClub({ kind: K.post }), undefined, club.identity), []);
  refused(s.publish(post(alice, postSlot(2), 'anyone?', { at: 20 }), alice.identity), 'space-missing');
  // A first version after the deletion starts the space again, empty.
  assert.deepEqual(s.publish(spaceRecord({ at: 30 }), club.identity), { ok: true });
  assert.deepEqual(s.query(inClub({ kind: K.post }), undefined, club.identity), []);
  refused(s.publish(post(alice, postSlot(2), 'anyone?', { at: 40 }), alice.identity), 'space-missing');
});

test('a publish answer names other versions in a space only to those who may read it', () => {
  // A listed space, so that someone who may not read it can still send a writer's records.
  const s = clubStore({ visibility: 'listed' });
  const v1 = post(alice, postSlot(1), 'v1');
  s.publish(v1, alice.identity);
  s.publish(post(alice, postSlot(1), 'v2', { at: 10, edits: v1 }), alice.identity);
  const v2 = s.current(addressOf(v1))!;
  const fromMallory = s.publish(post(alice, postSlot(1), 'v3', { at: 11, edits: v1 }), mallory.identity);
  assert.deepEqual(fromMallory, { ok: true }, 'nothing about other versions for someone who may not read the space');
  assert.deepEqual(s.publish(post(alice, postSlot(1), 'v0', { at: 5, edits: v1 }), mallory.identity), { ok: true });
  const v3 = s.current(addressOf(v1))!;
  assert.notEqual(v3.id, v2.id);
  const v4 = post(alice, postSlot(1), 'v4', { at: 12, edits: v3 });
  // What it replaces is only checked for those who may read the space, and never silently skipped.
  refused(s.publish(v4, undefined, { replaces: v3.id }), 'auth-required');
  refused(s.publish(v4, mallory.identity, { replaces: v3.id }), 'restricted');
  refused(s.publish(v4, bob.identity, { replaces: v2.id }), 'conflict');
  assert.deepEqual(s.publish(v4, bob.identity, { replaces: v3.id }), { ok: true });
  assert.deepEqual(s.publish(v4, mallory.identity, { replaces: v2.id }), { ok: true, duplicate: true });
  assert.deepEqual(s.publish(post(alice, postSlot(1), 'v1.5', { at: 6, edits: v1 }), bob.identity), { ok: true, current: s.current(addressOf(v1))!.id });
});

test('a key\'s allow that names no space signs nothing in one', () => {
  const app = makeIdentity('club-app');
  const publicOnly = [{ kind: K.post }];
  const oneSpace = [{ kind: K.post, space: SPACE }];
  const keys = [app.issue(1, { allow: publicOnly }), app.issue(2, { allow: oneSpace })];
  const code = (e: AnkhRecord) => {
    const v = validateRecord(e, keys, testKinds);
    return v.valid ? 'valid' : v.code;
  };
  const by = (n: number, allow: Filter[], space?: string) => record(app, { kind: K.post, slot: postSlot(1), space, body: text('x'), signer: app.limited(n, allow) });
  assert.equal(code(by(1, publicOnly)), 'valid');
  assert.equal(code(by(1, publicOnly, SPACE)), 'invalid');
  assert.equal(code(by(2, oneSpace, SPACE)), 'valid');
  assert.equal(code(by(2, oneSpace)), 'invalid');
  assert.equal(code(by(2, oneSpace, formatAddress(club.identity, SPACE_KIND, 'other'))), 'invalid');
});

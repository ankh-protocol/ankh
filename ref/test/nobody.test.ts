// 02 §6 and 01 §1.1: records by nobody, `did:null:null`, unsigned. 08 §12:
// kinds with readers, served only to the identities a field names. kinds/wrap.md–4:
// wraps, which are both, and the rooms they carry.

import type { Bits, Proofs } from '../src/work.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { CIPHERTEXT_TYPE, keySlot, NOBODY } from '../src/algs.ts';
import { cidOf, concat, b64u, varint } from '../src/codec.ts';
import { publishResponse } from '../src/http.ts';
import { CONNECTION_MESSAGE_KIND, checkDefinition, DELETION_KIND, ENCRYPTION_KEY_KIND, SIGNING_KEY_KIND, kindOf, ROOM_KIND, WRAP_DEFINITION, WRAP_KIND, type Definition } from '../src/kinds.ts';
import { acceptOf } from '../src/query.ts';
import { checkRecord, createNobodyRecord, createRecord, type AnkhRecord } from '../src/record.ts';
import { createRoomSecret } from '../src/rooms.ts';
import { validateRecord } from '../src/validate.ts';
import { Gatekeeper, type Challenge } from '../src/challenge.ts';
import { workOf } from '../src/work.ts';
import { at, K, kem, makeIdentity, membersSlot, record, seed, storeWith, T0, teach, text } from './helpers.ts';

const ivy = makeIdentity('nobody/ivy');
const jon = makeIdentity('nobody/jon');
const eve = makeIdentity('nobody/eve');
const NOW = T0 + 1_000_000;

/** Bytes as long as a sealed short message padded to 2 KB: its type, an ML-KEM-768 ciphertext, 2,048 bytes and a tag (06 §2, kinds/wrap.md). */
const sealed = (label: string) => b64u.encode(concat(CIPHERTEXT_TYPE, seed(`wrap/${label}`, 1088 + 2048 + 16)));

/** The CID of someone's encryption key, as wraps name it (06 §2). */
const keyOf = (label: string, who = ivy) => keySlot(who.identity, kem(label).key);

/** A wrap to `to` (kinds/wrap.md). */
function wrap(to: string, label = 'a', o: { at?: number; work?: Proofs; bits?: Bits; key?: string } = {}): AnkhRecord {
  return createNobodyRecord({ kind: WRAP_KIND, published: at(o.at ?? 1), work: o.work, bits: o.bits, body: { to, kind: ROOM_KIND, key: o.key ?? keyOf('now'), ciphertext: sealed(label) } });
}

const err = (f: () => unknown) => {
  try {
    f();
    return 'no error';
  } catch (e) {
    return (e as Error).message;
  }
};
/** A definition's errors, with members given as undefined left out. */
const defErr = (d: Record<string, unknown>) => err(() => checkDefinition(Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined))));

test('a kind with key null: regular, with deleters other than its author, no scope and no deletes (03 §3.6, §8.2)', () => {
  const nobody = (more: Record<string, unknown> = {}, fields: Record<string, unknown> = { x: { type: 'string' } }) =>
    ({ name: 'x', key: 'null', deleters: [], body: { type: 'object', fields }, ...more });
  assert.equal(defErr(nobody()), 'no error');
  assert.equal(defErr(WRAP_DEFINITION as unknown as Record<string, unknown>), 'no error');
  for (const more of [{ slot: { type: 'string' } }, { deleters: undefined }]) {
    assert.match(defErr(nobody(more)), /key: null only without a slot, and with deleters/, JSON.stringify(more));
  }
  assert.match(defErr(nobody({ deleters: ['author'] })), /deleters: not author in a kind with key null/);
  assert.match(defErr(nobody({ readers: ['author'] })), /readers: not author in a kind with key null/);
  assert.match(defErr(nobody({ scope: ['body.x'] })), /scope: not with key null/);
  assert.match(defErr(nobody({ expires: 'forbidden' }, { ids: { type: 'array', of: { type: 'id', deletes: true } } })), /deletes has an author, so not key null/);
  assert.equal(defErr(nobody({}, { ids: { type: 'array', of: { type: 'id' } } })), 'no error');
  assert.match(defErr(nobody({ author: 'nobody' })), /author/);
});

test('readers: the author, or required fields of identities, indexed exact (03 §3.7, §8.2)', () => {
  const to = { type: 'identity', index: ['exact'] };
  const def = ({ required = ['to'], ...more }: Record<string, unknown> = {}, t: unknown = to) => ({ name: 'x', readers: ['body.to'], body: { type: 'object', fields: { to: t, y: { type: 'string' } }, required }, ...more });
  assert.equal(defErr(def()), 'no error');
  assert.equal(defErr(def({ slot: { type: 'string' } })), 'no error', 'addressable kinds may have readers');
  assert.equal(defErr(def({}, { type: 'array', of: { type: 'identity' }, min: 1, index: ['exact'] })), 'no error');
  assert.match(defErr(def({ readers: ['body.y'] })), /readers: body.y is not of type identity/);
  assert.match(defErr(def({ readers: ['body.z'] })), /readers: body.z is neither author, slot nor body. and a field/);
  assert.match(defErr(def({ readers: [] })), /at least 1/);
  assert.equal(defErr(def({ readers: ['author'] })), 'no error', 'the author alone');
  assert.match(defErr(def({ required: ['y'] })), /not a required field/);
  assert.match(defErr(def({}, { type: 'string', index: ['exact'] })), /type identity, or an array of them/);
  assert.match(defErr(def({}, { type: 'array', of: { type: 'url' }, index: ['exact'] })), /type identity, or an array of them/);
  assert.match(defErr(def({}, { type: 'identity' })), /not indexed exact/);
});

test('a record by nobody has a null key and sig, and is valid as its kind says, with nothing to verify (02 §2, §6, 02 §8)', () => {
  const w = wrap(ivy.identity);
  assert.equal(w.author, NOBODY);
  assert.equal(w.key, null);
  assert.equal(w.sig, null);
  assert.deepEqual(validateRecord(w), { valid: true, signer: 'nobody' });
  // Both are required, and null.
  const { key: _key, ...noKey } = w;
  const { sig: _sig, ...noSig } = w;
  assert.match(err(() => checkRecord(noKey)), /key/);
  assert.match(err(() => checkRecord(noSig)), /sig/);
  assert.match(err(() => checkRecord({ ...w, key: ivy.signing(0).id })), /has null key and sig/);
  assert.match(err(() => checkRecord({ ...w, sig: 'AAAA' })), /has null key and sig/);
  assert.match(err(() => checkRecord({ ...w, sig: '' })), /has null key and sig/);
  // Nobody else's are ever null.
  const signed = record(ivy, { kind: K.statement, body: text('mine') });
  assert.match(err(() => checkRecord({ ...signed, sig: null })), /only a record by did:null:null has a null key or sig/);
  assert.match(err(() => checkRecord({ ...signed, key: null })), /only a record by did:null:null has a null key or sig/);
  // Its id covers it as any record's does.
  assert.match(err(() => checkRecord({ ...w, body: { ...w.body, to: jon.identity } })), /wrong id/);
  assert.match(err(() => checkRecord({ ...w, published: at(2) })), /wrong id/);
});

test('records are by nobody exactly when their kind says so (02 §6, 03 §8.1)', () => {
  // A wrap signed by someone.
  const signed = createRecord({ author: ivy.identity, signer: ivy.signing(0), kind: WRAP_KIND, published: at(1), body: { to: jon.identity, kind: ROOM_KIND, key: keyOf('now'), ciphertext: sealed('b') } });
  assert.match(err(() => checkRecord(signed)), /are by nobody: their author is did:null:null/);
  // A post or key record by nobody.
  const post = createNobodyRecord({ kind: K.statement, published: at(1), body: text('who wrote this?') });
  assert.match(err(() => checkRecord(post, (k) => (k === K.statement ? { name: 'statement', body: { type: 'object', fields: { content: { type: 'string' } } } } : undefined))), /only records of kinds with key null are by did:null:null/);
  const key = createNobodyRecord({ kind: SIGNING_KEY_KIND, published: at(1), body: { publicKey: ivy.signing(0).key } });
  assert.match(err(() => checkRecord(key)), /only records of kinds with key null|slot and updated/);
});

test('a relay takes a record by nobody from an authenticated request, and limits that identity, never nobody (07 §2)', () => {
  const s = storeWith(NOW, [ivy, jon, eve]);
  const w = wrap(ivy.identity);
  const anonymous = s.publish(w);
  assert.deepEqual(anonymous, { ok: false, code: 'auth-required', message: 'records by nobody are taken from authenticated requests' });
  assert.equal(publishResponse(w.id, anonymous).status, 401);
  // Anyone authenticated may send one, needing no key record of nobody's.
  assert.deepEqual(s.publish(w, eve.identity), { ok: true });
  assert.deepEqual(s.publish(w, jon.identity), { ok: true, duplicate: true });
  // Nobody can't delete.
  const deletion = createNobodyRecord({ kind: K.statement, published: at(2), body: { ids: [w.id] } });
  assert.equal(s.publish(deletion, eve.identity).ok, false);
});

test('a record by nobody names no client and no source, which would help tell who made it (02 §6)', () => {
  const { id: _, sig: __, ...fields } = wrap(ivy.identity);
  const named = { ...fields, client: formatAddress(ivy.identity, K.essay, 'lantern') };
  assert.match(err(() => checkRecord({ ...named, id: cidOf(named), sig: null })), /has no client/);
  const copied = { ...fields, source: 'https://example.com/1' };
  assert.match(err(() => checkRecord({ ...copied, id: cidOf(copied), sig: null })), /has no source/);
});

test('challenges for a record by nobody are asked of the request\'s identity, and what one passes lets only it through (10 §2)', () => {
  let now = NOW;
  const MINUTE = 60_000;
  const gate = new Gatekeeper(() => now, { url: { base: 'https://relay.example.com/challenges', lifetime: 10 * MINUTE, grant: 60 * MINUTE } });
  const s = storeWith(() => now, [ivy, jon, eve], { gate, rules: [{ where: { kind: WRAP_KIND }, work: { hashwx: 10 } }, { where: {} }] });
  const cheap = (label: string) => {
    for (let n = 0; ; n++) {
      const w = wrap(ivy.identity, label, { work: { hashwx: n } });
      if (workOf(w, 'hashwx') < 10) return w;
    }
  };
  const first = cheap('c1');
  const refused = s.publish(first, eve.identity);
  assert.ok(!refused.ok && refused.code === 'challenge-required', JSON.stringify(refused));
  const [work, url] = refused.challenges as [Challenge & { type: 'work' }, Challenge & { type: 'url' }];
  assert.deepEqual(work, { type: 'work', alg: 'hashwx', id: first.id, bits: 10 });
  // Eve finishes the page: she gets through, and Jon, sending a wrap too, still doesn't.
  assert.ok(gate.complete(url.url.split('/').at(-1)!));
  assert.deepEqual(s.publish(first, eve.identity), { ok: true });
  assert.deepEqual(s.publish(cheap('c2'), eve.identity), { ok: true });
  const jons = s.publish(cheap('c3'), jon.identity);
  assert.ok(!jons.ok && jons.code === 'challenge-required');
  // Work does it too.
  assert.deepEqual(s.publish(wrap(ivy.identity, 'c3', { bits: { hashwx: 10 } }), jon.identity), { ok: true });
});

test('readers may name the author, who then reads the record too, and its other versions (08 §12)', () => {
  const NOTE = { name: 'note-to', slot: { type: 'string' }, readers: ['author', 'body.to'], body: { type: 'object', fields: { to: { type: 'identity', index: ['exact'] }, content: { type: 'string' } }, required: ['to'] } } as const;
  const s = storeWith(NOW, [ivy, jon, eve]);
  assert.equal(teach(s, NOTE as unknown as Definition).ok, true);
  const kind = kindOf(NOTE as unknown as Definition);
  const v1 = record(ivy, { kind, slot: 'n', at: 1, body: { to: jon.identity, content: 'one' } });
  const v2 = record(ivy, { kind, slot: 'n', at: 2, body: { to: jon.identity, content: 'two' } });
  const v0 = record(ivy, { kind, slot: 'n', at: 0, body: { to: jon.identity, content: 'zero' } });
  assert.deepEqual(s.publish(v1, ivy.identity), { ok: true });
  // Eve may publish what Ivy signed, but isn't told what else the address holds.
  assert.deepEqual(s.publish(v2, eve.identity), { ok: true });
  assert.deepEqual(s.publish(v0, eve.identity), { ok: true });
  const q = { where: { kind, slot: 'n' } };
  for (const who of [ivy, jon]) assert.deepEqual(s.query(q, undefined, who.identity).map((e) => e.id), [v2.id], who.name);
  assert.deepEqual(s.query(q, undefined, eve.identity), []);
  const v3 = record(ivy, { kind, slot: 'n', at: 3, body: { to: jon.identity, content: 'three' } });
  assert.deepEqual(s.publish(v3, jon.identity), { ok: true });
});

test('a connection message is served only to the side it\'s to, not to its sender or anyone else (kinds/connection-message.md)', () => {
  const s = storeWith(NOW, [ivy, jon, eve]);
  const m = record(ivy, { kind: CONNECTION_MESSAGE_KIND, at: 900_000, expires: 1_500_000, body: { to: jon.identity, ciphertext: sealed('connection') } });
  assert.deepEqual(s.publish(m, ivy.identity), { ok: true });
  const q = { where: { kind: CONNECTION_MESSAGE_KIND, 'body.to': jon.identity, author: ivy.identity } };
  assert.deepEqual(s.query(q, undefined, jon.identity).map((e) => e.id), [m.id]);
  for (const who of [ivy.identity, eve.identity]) {
    assert.deepEqual(s.query(q, undefined, who), []);
    assert.deepEqual(s.query({ where: { kind: CONNECTION_MESSAGE_KIND } }, undefined, who), []);
    assert.equal(s.live(q, undefined, who).matches(m), false);
  }
  assert.throws(() => s.query(q), { code: 'auth-required' });
  assert.equal(s.live(q, undefined, jon.identity).matches(m), true);
});

test('records of a kind with readers are served only to them, and only for filters naming the kind (08 §12)', () => {
  const s = storeWith(NOW, [ivy, jon, eve]);
  const toIvy = wrap(ivy.identity, 'i1');
  const toIvyToo = wrap(ivy.identity, 'i2', { at: 2 });
  const toJon = wrap(jon.identity, 'j1', { at: 3 });
  for (const w of [toIvy, toIvyToo, toJon]) assert.deepEqual(s.publish(w, eve.identity), { ok: true });
  const ids = (es: AnkhRecord[]) => es.map((e) => e.id).sort();
  const mine = { where: { kind: WRAP_KIND, 'body.to': ivy.identity } };
  assert.deepEqual(ids(s.query(mine, undefined, ivy.identity)), ids([toIvy, toIvyToo]));
  // Others get nothing, even asking for them by id. Anonymous requests are told to authenticate, whichever filter names the kind.
  const anonymous = (f: () => unknown) => assert.throws(f, { code: 'auth-required' });
  assert.deepEqual(s.query(mine, undefined, eve.identity), []);
  anonymous(() => s.query(mine));
  anonymous(() => s.page({ where: { kind: { $in: [K.statement, WRAP_KIND] } } }));
  anonymous(() => s.live(mine));
  anonymous(() => s.query({ where: { kind: K.statement, author: { $in: { $from: { kind: WRAP_KIND }, $select: 'body.to' } } } }));
  anonymous(() => s.page({ where: { kind: K.statement }, include: [{ where: { kind: WRAP_KIND, id: { $in: { $select: 'id' } } } }] }));
  assert.deepEqual(s.query({ where: { kind: WRAP_KIND } }, undefined, eve.identity), []);
  assert.deepEqual(s.query({ versions: 'all', where: { kind: WRAP_KIND, id: toJon.id } }, undefined, ivy.identity), []);
  // A reader gets only their own.
  assert.deepEqual(ids(s.query({ where: { kind: WRAP_KIND } }, undefined, jon.identity)), [toJon.id]);
  // A filter that doesn't name the kind matches none, even for a reader.
  assert.deepEqual(s.query({ where: { 'body.to': ivy.identity } }, undefined, ivy.identity), []);
  assert.deepEqual(s.query({ where: { author: NOBODY } }, undefined, ivy.identity), []);
  assert.deepEqual(s.query({ versions: 'all', where: { id: toIvy.id } }, undefined, ivy.identity), []);
  assert.deepEqual(s.query({ where: { kind: { $ne: K.statement } } }, undefined, ivy.identity).filter((e) => e.kind === WRAP_KIND), []);
  // $eq and $in name it.
  assert.equal(s.query({ where: { kind: { $eq: WRAP_KIND } } }, undefined, ivy.identity).length, 2);
  assert.equal(s.query({ where: { kind: { $in: [WRAP_KIND, K.statement] } } }, undefined, ivy.identity).length, 2);
  // A null key is absent to queries (08 §2.2), and sent as it is.
  assert.equal(s.query({ where: { kind: WRAP_KIND, key: { $exists: false } } }, undefined, ivy.identity).length, 2);
  assert.equal(s.query({ where: { kind: WRAP_KIND, key: { $exists: true } } }, undefined, ivy.identity).length, 0);
  assert.equal(s.count({ where: { kind: WRAP_KIND, key: { $exists: false } } }, undefined, ivy.identity), 2);
  assert.deepEqual(s.answer({ where: { kind: WRAP_KIND, id: toIvy.id }, fields: { key: 1, sig: 1 } }, undefined, ivy.identity), [{ id: toIvy.id, key: null, sig: null }]);
  // Counts and subqueries see what the asker may.
  // Named only where no filter finds them, which says so rather than finding nothing.
  for (const where of [{ $or: [{ kind: WRAP_KIND }, { kind: K.statement }] }, { $and: [{ $or: [{ kind: { $in: [WRAP_KIND] } }] }] }, { id: { $in: { $from: { $and: [{ kind: WRAP_KIND }] }, $select: 'id' } } }]) {
    assert.throws(() => s.query({ where }, undefined, ivy.identity), /invalid: .* kind with readers/);
  }
  assert.equal(s.count({ where: { kind: WRAP_KIND } }, undefined, ivy.identity), 2);
  assert.equal(s.count({ where: { kind: WRAP_KIND } }, undefined, eve.identity), 0);
  anonymous(() => s.count({ where: { kind: WRAP_KIND } }));
  assert.equal(s.count({ where: {} }, undefined, ivy.identity), s.count({ where: {} }));
  const sub = { where: { kind: WRAP_KIND, id: { $in: { $from: { kind: WRAP_KIND }, $select: 'id' } } } };
  assert.equal(s.query(sub, undefined, ivy.identity).length, 2);
  // Live queries too.
  const later = wrap(ivy.identity, 'i3', { at: 4 });
  assert.equal(s.live(mine, undefined, ivy.identity).matches(later), true);
  assert.equal(s.live(mine, undefined, eve.identity).matches(later), false);
  assert.equal(s.live({ where: { 'body.to': ivy.identity } }, undefined, ivy.identity).matches(later), false);
});

test('a record by nobody passes accept\'s did, root and alg (08 §7)', () => {
  const s = storeWith(NOW, [ivy, eve]);
  const w = wrap(ivy.identity);
  assert.deepEqual(s.publish(w, eve.identity), { ok: true });
  assert.deepEqual(s.page({ where: { kind: WRAP_KIND } }, { viewer: ivy.identity }), { records: [w] });
  // Only CIDs are left to name.
  assert.equal(s.query({ where: { kind: WRAP_KIND }, accept: { did: [], root: [], signing: [] } }, undefined, ivy.identity).length, 1);
  assert.equal(s.query({ where: { kind: WRAP_KIND }, accept: { cid: [] } }, undefined, ivy.identity).length, 0);
});

test('what wraps hold is signed, and never published by itself (kinds/room.md)', () => {
  const s = storeWith(NOW, [ivy, jon]);
  const room = (members: string[]) => createRecord({ author: ivy.identity, signer: ivy.signing(0), kind: ROOM_KIND, slot: membersSlot(members), updated: at(1), body: { secret: createRoomSecret(), members, relays: ['https://relay.example.com'] } });
  const keyRecords = [ivy.issue(0)];
  const m = room([ivy.identity, jon.identity]);
  assert.equal(validateRecord(m, keyRecords).valid, true);
  const r = s.publish(m, ivy.identity);
  assert.ok(!r.ok && r.code === 'invalid' && /never published/.test(r.message), JSON.stringify(r));
  assert.equal(validateRecord(room([]), keyRecords).valid, false);
});

test('something short, wrapped, is about 4.7 KB', () => {
  const bytes = JSON.stringify(wrap(ivy.identity)).length;
  assert.ok(bytes > 4_600 && bytes < 4_800, `${bytes} bytes`);
});

test('deleters: whoever they name deletes a record by its id, now or before it arrives, and no one else (03 §3, 04 §5)', () => {
  const LETTER: Definition = { name: 'letter', deleters: ['author', 'body.to'], body: { type: 'object', fields: { to: { type: 'array', of: { type: 'identity' } }, content: { type: 'string' } } } };
  const TOLD: Definition = { ...LETTER, name: 'told', deleters: ['body.to'] };
  const s = storeWith(NOW, [ivy, jon, eve]);
  for (const d of [LETTER, TOLD]) assert.equal(teach(s, d).ok, true);
  const letter = (d: Definition, content: string) => record(ivy, { kind: kindOf(d), at: 1, body: { to: [jon.identity], content } });
  const del = (who: typeof ivy, e: AnkhRecord, ms = 10) => assert.deepEqual(s.publish(record(who, { kind: DELETION_KIND, at: ms, body: { ids: [e.id] } })), { ok: true });
  const deleted = (e: AnkhRecord) => {
    assert.equal(s.get(e.id), undefined);
    const r = s.publish(e);
    assert.ok(!r.ok && r.code === 'deleted', JSON.stringify(r));
  };
  for (const who of [ivy, jon]) {
    const e = letter(LETTER, `for ${who.name} to delete`);
    assert.deepEqual(s.publish(e), { ok: true });
    del(eve, e);
    assert.ok(s.get(e.id), 'Eve isn\'t named');
    del(who, e);
    deleted(e);
  }
  // The deletion first: it counts only from someone the record turns out to name.
  const early = letter(LETTER, 'early');
  del(jon, early);
  deleted(early);
  const kept = letter(LETTER, 'kept');
  del(eve, kept);
  assert.deepEqual(s.publish(kept), { ok: true });
  // Without author, its author can't.
  const told = letter(TOLD, 'told');
  assert.deepEqual(s.publish(told), { ok: true });
  del(ivy, told);
  assert.ok(s.get(told.id));
  del(jon, told);
  deleted(told);
  // An unnamed field names no one.
  const toNone = record(ivy, { kind: kindOf(TOLD), at: 1, body: { content: 'to none' } });
  assert.deepEqual(s.publish(toNone), { ok: true });
  del(jon, toNone);
  assert.ok(s.get(toNone.id));
});

test('a wrap is its reader\'s to delete, and no one else\'s (kinds/wrap.md)', () => {
  const s = storeWith(NOW, [ivy, jon, eve]);
  const w = wrap(ivy.identity, 'd1');
  assert.deepEqual(s.publish(w, eve.identity), { ok: true });
  const mine = () => s.query({ where: { kind: WRAP_KIND } }, undefined, ivy.identity).length;
  assert.deepEqual(s.publish(record(eve, { kind: DELETION_KIND, at: 5, body: { ids: [w.id] } })), { ok: true });
  assert.equal(mine(), 1);
  assert.deepEqual(s.publish(record(ivy, { kind: DELETION_KIND, at: 6, body: { ids: [w.id] } })), { ok: true });
  assert.equal(mine(), 0);
  const again = s.publish(w, eve.identity);
  assert.ok(!again.ok && again.code === 'deleted');
});

test('a wrap must name the kind of the record it carries and the key it is sealed to, and is found by either (06 §2, kinds/wrap.md)', () => {
  const s = storeWith(NOW, [ivy, jon]);
  const old = wrap(ivy.identity, 'k1', { key: keyOf('old') });
  const now = wrap(ivy.identity, 'k2');
  for (const missing of ['kind', 'key']) {
    const body = Object.fromEntries(Object.entries(now.body).filter(([k]) => k !== missing));
    const r = s.publish(createNobodyRecord({ kind: WRAP_KIND, published: at(1), body }), jon.identity);
    assert.ok(!r.ok && r.code === 'invalid' && r.message?.includes(`missing ${missing}`), JSON.stringify(r));
  }
  for (const w of [old, now]) assert.deepEqual(s.publish(w, jon.identity), { ok: true });
  const found = (where: Record<string, string>) => s.query({ where: { kind: WRAP_KIND, ...where } }, undefined, ivy.identity).map((e) => e.id).sort();
  assert.deepEqual(found({ 'body.kind': ROOM_KIND }), [old.id, now.id].sort());
  assert.deepEqual(found({ 'body.kind': K.statement }), []);
  // What's sealed to an old key.
  assert.deepEqual(found({ 'body.key': keyOf('old') }), [old.id]);
});

test('the encryption key to use is the one published last, whatever is done to older ones, and a wrap\'s key names its record (06 §1, §2)', () => {
  const s = storeWith(NOW, [ivy, jon]);
  const publish = (label: string, o: { at: number; body?: Record<string, string>; edits?: AnkhRecord }) => {
    const e = record(ivy, { signer: ivy.root, kind: ENCRYPTION_KEY_KIND, slot: keyOf(label), at: o.at, edits: o.edits, body: { publicKey: kem(label).key, ...o.body } });
    assert.deepEqual(s.publish(e), { ok: true });
    return e;
  };
  const latest = () => s.query({ where: { author: ivy.identity, kind: ENCRYPTION_KEY_KIND }, limit: 1 })[0]!;
  const old = publish('old', { at: 1 });
  const now = publish('now', { at: 2 });
  assert.equal(latest().id, now.id);
  // Editing an old one keeps its published, so it stays old.
  const edited = publish('old', { at: 3, body: { revoked: 'retired' }, edits: old });
  assert.equal(edited.published, old.published);
  assert.equal(latest().id, now.id);
  // Revoking the last leaves it the last: nobody goes back to an older one.
  const off = publish('now', { at: 4, body: { revoked: 'compromised' }, edits: now });
  assert.equal(latest().id, off.id);
  // Nor does deleting it, which nobody can, or its expiring.
  const del = s.publish(record(ivy, { kind: DELETION_KIND, at: 5, body: { addresses: [formatAddress(ivy.identity, ENCRYPTION_KEY_KIND, keyOf('now'))] } }));
  assert.ok(!del.ok && del.code === 'invalid', JSON.stringify(del));
  assert.equal(latest().id, off.id);
  assert.match(err(() => checkRecord(record(ivy, { signer: ivy.root, kind: ENCRYPTION_KEY_KIND, slot: keyOf('x'), at: 5, expires: 9, body: { publicKey: kem('x').key } }))), /cannot expire/);
  // A wrap's key is the slot of the record of the key it's sealed to.
  const w = wrap(ivy.identity, 'e1', { key: keyOf('old') });
  assert.equal(s.query({ where: { author: ivy.identity, kind: ENCRYPTION_KEY_KIND, slot: w.body.key as string } })[0]!.id, edited.id);
});

test('accept\'s encryption leaves out keys of types a sender can\'t encrypt to, and nothing else; relays refuse those of types they don\'t know (06 §1, 07 §2, 08 §7)', () => {
  const s = storeWith(NOW, [ivy]);
  const publicKeyRecord = (publicKey: string, at: number) => record(ivy, { signer: ivy.root, kind: ENCRYPTION_KEY_KIND, slot: keySlot(ivy.identity, publicKey), at, body: { publicKey } });
  const mine = publicKeyRecord(kem('ivy').key, 1);
  assert.deepEqual(s.publish(mine), { ok: true });
  const where = { author: ivy.identity, kind: ENCRYPTION_KEY_KIND };
  const found = (accept?: Record<string, string[]>) => s.query({ where, limit: 1, ...(accept && { accept }) }).map((e) => e.id);
  assert.deepEqual(found(), [mine.id]);
  assert.deepEqual(found({ encryption: ['mlkem-1024-pub', 'mlkem-768-pub'] }), [mine.id]);
  assert.deepEqual(found({ encryption: ['mlkem-1024-pub'] }), []);
  assert.deepEqual(found({ encryption: [] }), []);
  assert.equal(s.count({ where, accept: { encryption: [] } }), 0);
  assert.equal(s.live({ where, accept: { encryption: [] } }).matches(mine), false);
  // Her key records aren't encryption keys, so it's nothing to them.
  const keys = { author: ivy.identity, kind: SIGNING_KEY_KIND };
  assert.ok(s.count({ where: keys }) > 0);
  assert.equal(s.count({ where: keys, accept: { encryption: [] } }), s.count({ where: keys }));
  // ML-KEM-1024's, mlkem-1024-pub: valid, but a relay that doesn't know its name can't tell who asks for it.
  const later = publicKeyRecord('u' + b64u.encode(concat(varint(0x120d), new Uint8Array(1568).fill(1))), 2);
  assert.deepEqual(validateRecord(later), { valid: true, signer: 'root' });
  const refused = s.publish(later);
  assert.ok(!refused.ok && refused.code === 'unsupported', JSON.stringify(refused));
  assert.equal(s.accepts(later, acceptOf({})), false);
  assert.deepEqual(found(), [mine.id]);
});

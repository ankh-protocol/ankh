// 03 §6.2, 04 §5: fields with `deletes`, by which a kind of any definition deletes what its records name.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { CIPHERTEXT_TYPE, NOBODY } from '../src/algs.ts';
import { concat, b64u, AnkhError, cidOf } from '../src/codec.ts';
import { canDelete, checkDefinition, definitionBytes, DELETION_DEFINITION, DELETION_KIND, ERASURE_DEFINITION, ERASURE_KIND, KEY_KIND, kindOf, MEMBER_KIND, SPACE_KIND, standardKinds, WRAP_KIND, type Definition } from '../src/kinds.ts';
import { publishResponse } from '../src/http.ts';
import { publishRequest } from '../src/publish.ts';
import { checkQuery, matchesRecord, type Filter } from '../src/query.ts';
import { checkRecord, createNobodyRecord, type AnkhRecord, type Body } from '../src/record.ts';
import type { PutResult } from '../src/store.ts';
import { at, DEFINITIONS, K, makeIdentity, record, storeWith, T0, text } from './helpers.ts';

const gina = makeIdentity('deletes-gina');
const hugo = makeIdentity('deletes-hugo');
const NOW = T0 + 1_000_000;
const store = (options = {}) => storeWith(NOW, [gina, hugo], options);
const code = (r: PutResult) => (r.ok ? 'ok' : r.code);
const ids = (rs: { id: string }[]) => rs.map((r) => r.id).sort();
const correction = (who: typeof gina, ms: number, replaces?: string, more: { space?: string } = {}) =>
  record(who, { kind: K.correction, at: ms, body: { content: 'Friday.', ...(replaces === undefined ? {} : { replaces }) }, ...more });

test('deletes goes on an id, an address or an identity, in a kind whose records last (03 §5, §8.2)', () => {
  const field = { type: 'id', deletes: true };
  const kind = (more: Record<string, unknown> = {}, fields: Record<string, unknown> = { gone: field }) => {
    const d = { name: 'x', expires: 'forbidden', deleters: [], body: { type: 'object', fields }, ...more } as Record<string, unknown>;
    for (const k of Object.keys(d)) if (d[k] === undefined) delete d[k];
    try {
      checkDefinition(d);
      return 'no error';
    } catch (e) {
      return (e as AnkhError).message;
    }
  };
  assert.equal(kind(), 'no error');
  assert.equal(kind({}, { gone: { type: 'array', of: { ...field, type: 'address' } } }), 'no error');
  assert.equal(kind({ publish: 'store' }), 'no error');
  assert.match(kind({ slot: { type: 'string' } }), /has no slot/);
  for (const deleters of [undefined, ['author']]) assert.match(kind({ deleters }), /has deleters \[\]/);
  for (const expires of [undefined, 'optional', 'required']) assert.match(kind({ expires }), /has expires forbidden/);
  for (const publish of ['pass', 'refuse']) assert.match(kind({ publish }), /has publish store/);
  assert.match(kind({ key: 'null' }), /has an author, so not key null/);
  assert.match(kind({ readers: ['author'] }), /has no readers/);
  assert.match(kind({}, { gone: { ...field, deletes: false } }), /deletes: true, or absent/);
  assert.match(kind({}, { gone: { type: 'cid', deletes: true } }), /a cid takes no deletes/);
  assert.match(kind({}, { o: { type: 'object', fields: { gone: field } } }), /only a field's type/);
  const who = { type: 'identity', deletes: true };
  assert.equal(kind({}, { who }), 'no error');
  assert.equal(kind({}, { who: { type: 'array', of: who } }), 'no error');
  assert.match(kind({ deleters: undefined }, { who }), /has deleters \[\]/);
  assert.match(kind({}, { o: { type: 'object', fields: { who } } }), /only a field's type, or its array's elements', takes deletes/);
  // The rules are for kinds that delete, and no others.
  assert.equal(kind({ expires: undefined, deleters: undefined }, { seen: { type: 'id' } }), 'no error');
  assert.equal(canDelete(DELETION_DEFINITION), true);
  assert.equal(canDelete(DEFINITIONS.correction), true);
  assert.equal(canDelete(DEFINITIONS.statement), false);
});

test('a record of any kind deletes what its field with deletes names, if its author may, before or after it arrives', () => {
  const s = store();
  const mine = record(gina, { body: text('Thursday.') });
  const later = record(gina, { at: 1, body: text('Wednesday.') });
  const hugos = record(hugo, { body: text('Mine.') });
  for (const e of [mine, hugos]) assert.equal(code(s.publish(e)), 'ok');

  const fix = correction(gina, 5, mine.id);
  assert.deepEqual(s.publish(fix), { ok: true });
  assert.equal(s.get(mine.id), undefined);
  assert.equal(code(s.publish(mine)), 'deleted');
  assert.equal(s.get(fix.id)?.id, fix.id, 'it stays, and is what a query finds');

  assert.equal(code(s.publish(correction(gina, 6, later.id))), 'ok');
  assert.equal(code(s.publish(later)), 'deleted');

  // The kind it names decides who may, not the kind that deletes.
  assert.equal(code(s.publish(correction(gina, 7, hugos.id))), 'ok');
  assert.equal(s.get(hugos.id)?.id, hugos.id);
  assert.equal(code(s.publish(correction(gina, 8, gina.issue(0).id))), 'ok');
  assert.ok(s.get(gina.issue(0).id), 'nor a key record');

  // One that deletes isn't deleted, by its own kind or another.
  assert.equal(code(s.publish(correction(gina, 9, fix.id))), 'ok');
  assert.equal(code(s.publish(record(gina, { kind: DELETION_KIND, at: 10, body: { ids: [fix.id] } }))), 'ok');
  assert.equal(s.get(fix.id)?.id, fix.id);
});

test('addresses named by a field with deletes follow a deletion\'s rules', () => {
  const s = store();
  const takedown = (addresses: string[]) => record(gina, { kind: K.takedown, at: 10, space: formatAddress(gina.identity, SPACE_KIND, 'x'), body: { records: addresses, reason: 'spam' } });
  // Not in its space, nor a key record, whatever the kind.
  const r = s.publish(takedown([formatAddress(gina.identity, K.essay, 'a')]));
  assert.ok(!r.ok && r.code === 'invalid' && /same space/.test(r.message));
  const own = record(gina, { kind: DELETION_KIND, at: 10, body: { addresses: [formatAddress(gina.identity, KEY_KIND, gina.signing(0).id)] } });
  assert.equal(code(s.publish(own)), 'invalid');
});

test('meta.deletes is what a record deletes, by whichever kind, and finds it (08 §1)', () => {
  const s = store();
  const mine = record(gina, { body: text('Thursday.') });
  const essay = formatAddress(gina.identity, K.essay, 'a');
  const del = record(gina, { kind: DELETION_KIND, at: 4, body: { ids: [mine.id], addresses: [essay] } });
  const fix = correction(gina, 5, mine.id);
  const plain = correction(gina, 6);
  for (const e of [del, fix, plain]) assert.equal(code(s.publish(e)), 'ok');

  assert.deepEqual(ids(s.query({ where: { 'meta.deletes': { $exists: true } } })), ids([del, fix]));
  assert.deepEqual(ids(s.query({ where: { 'meta.deletes': mine.id } })), ids([del, fix]));
  assert.deepEqual(ids(s.query({ where: { 'meta.deletes': { $all: [mine.id, essay] } } })), ids([del]));
  assert.deepEqual(ids(s.query({ where: { kind: K.correction, 'meta.deletes': { $exists: false } } })), ids([plain]));
  assert.deepEqual(s.answer({ where: { id: del.id }, fields: { id: 1, 'meta.deletes': 1 } }), [{ id: del.id, meta: { deletes: [mine.id, essay] } }]);
  assert.deepEqual(s.answer({ where: { id: plain.id }, fields: { id: 1, 'meta.deletes': 1 } }), [{ id: plain.id, meta: {} }]);
  assert.equal(s.count({ where: { 'meta.deletes': { $in: [mine.id, essay] } } }), 2);
  assert.throws(() => checkQuery({ where: {}, sort: { 'meta.deletes': 1 } }), /sort is by/);
});

test('only the kind deletion goes unchallenged: another that deletes may carry anything (10 §2)', () => {
  const s = store();
  const target = record(gina, { body: text('x') });
  const asks = storeWith(NOW, [], { gate: { challenge: ({ record: e }: { record: AnkhRecord }) => [{ type: 'work', alg: 'hashwx', id: e.id, bits: 20 }] } as never });
  asks.put(gina.issue(0));
  assert.equal(asks.challenge(record(gina, { kind: DELETION_KIND, body: { ids: [target.id] } }), 'publish'), undefined);
  assert.equal(asks.challenge(correction(gina, 1, target.id), 'publish')?.code, 'challenge-required');
  assert.equal(s.isDeletion(correction(gina, 1, target.id)), true);
});

test('in a space: moderators delete by any kind that does; others need a role to publish one; and all of them outlast the space (12 §4–6)', () => {
  const s = store();
  const mod = makeIdentity('deletes-hugo');
  const SPACE = formatAddress(gina.identity, SPACE_KIND, 'club');
  const member = (role: string, ms: number, edits?: AnkhRecord) => record(gina, { kind: MEMBER_KIND, slot: mod.identity, space: SPACE, at: ms, edits, body: { role } });
  const writer = member('writer', 1);
  assert.equal(code(s.publish(record(gina, { kind: SPACE_KIND, slot: 'club', space: SPACE, body: { relays: ['https://relay.example.com'] } }), gina.identity)), 'ok');
  assert.equal(code(s.publish(writer, gina.identity)), 'ok');
  const post = (n: number) => record(gina, { kind: K.post, slot: `p${n}`, space: SPACE, at: 2, body: text('hi') });
  const address = (n: number) => formatAddress(gina.identity, K.post, `p${n}`, SPACE);
  const takedown = (ms: number, n: number) => record(mod, { kind: K.takedown, space: SPACE, at: ms, body: { records: [address(n)], reason: 'spam' } as Body });
  assert.equal(code(s.publish(post(1), gina.identity)), 'ok');

  assert.equal(code(s.publish(takedown(3, 1), mod.identity)), 'restricted', 'a writer');
  assert.equal(code(s.publish(member('moderator', 4, writer), gina.identity)), 'ok');
  const done = takedown(5, 1);
  assert.equal(code(s.publish(done, mod.identity)), 'ok');
  assert.equal(s.current(address(1)), undefined);
  assert.equal(code(s.publish(post(1), gina.identity)), 'deleted');

  // Without a role, an author still takes back what they wrote, but only with a deletion.
  const mods = record(mod, { space: SPACE, at: 6, body: text('mine') });
  assert.equal(code(s.publish(mods, mod.identity)), 'ok');
  assert.equal(code(s.publish(record(gina, { kind: DELETION_KIND, space: SPACE, at: 7, body: { addresses: [formatAddress(gina.identity, MEMBER_KIND, mod.identity, SPACE)] } }), gina.identity)), 'ok');
  assert.equal(code(s.publish(correction(mod, 8, mods.id, { space: SPACE }), mod.identity)), 'space-missing');
  assert.ok(s.get(mods.id));
  const back = record(mod, { kind: DELETION_KIND, space: SPACE, at: 9, body: { ids: [mods.id] } });
  assert.equal(code(s.publish(back, mod.identity)), 'ok');
  assert.equal(s.get(mods.id), undefined);

  const kept = correction(gina, 10, mods.id, { space: SPACE });
  const dropped = correction(gina, 11, undefined, { space: SPACE });
  for (const e of [kept, dropped]) assert.equal(code(s.publish(e, gina.identity)), 'ok');
  assert.equal(code(s.publish(record(gina, { kind: DELETION_KIND, space: SPACE, at: 20, body: { addresses: [SPACE] } }), gina.identity)), 'ok');
  for (const e of [done, back, kept]) assert.ok(s.get(e.id), 'what deletes is kept');
  assert.equal(s.get(dropped.id), undefined, 'one that deleted nothing isn\'t');
});

/** All of someone's records deleted, everywhere (04 §5.1). */
const erasure = (who: typeof gina, ms: number) => record(who, { signer: who.root, kind: ERASURE_KIND, at: ms, body: { identity: who.identity } });

test('an erasure deletes all its author may, everywhere, and refuses it again (04 §5.1)', () => {
  const s = store();
  const SPACE = formatAddress(hugo.identity, SPACE_KIND, 'theirs');
  const OWN = formatAddress(gina.identity, SPACE_KIND, 'mine');
  const space = (who: typeof gina, slot: string, at: string) => record(who, { kind: SPACE_KIND, slot, space: at, body: { relays: ['https://relay.example.com'] } });
  const member = (who: typeof gina, of: typeof gina, at: string) => record(who, { kind: MEMBER_KIND, slot: of.identity, space: at, body: { role: 'writer' } });
  const setup = [space(hugo, 'theirs', SPACE), member(hugo, gina, SPACE), space(gina, 'mine', OWN), member(gina, hugo, OWN)];
  for (const e of setup) assert.equal(code(s.publish(e, e.author)), 'ok');

  const v1 = record(gina, { slot: 'a', at: 1, body: { title: 'one' } });
  const v2 = record(gina, { slot: 'a', at: 2, edits: v1, body: { title: 'two' } });
  const said = record(gina, { at: 3, body: text('Thursday.') });
  const fixed = correction(gina, 4, said.id);
  const inTheirs = record(gina, { space: SPACE, at: 5, body: text('in the club') });
  const hugosInMine = record(hugo, { space: OWN, at: 6, body: text('at hers') });
  const wrap = createNobodyRecord({ kind: WRAP_KIND, published: at(7), body: { to: gina.identity, kind: K.statement, key: cidOf({}), ciphertext: b64u.encode(concat(CIPHERTEXT_TYPE, new Uint8Array(1105))) } });
  const profileLater = record(gina, { slot: 'late', at: 30, body: { title: 'late' } });
  const gone = [v1, v2, said, fixed, inTheirs, wrap];
  for (const e of [...gone, hugosInMine, profileLater]) if (e !== said) assert.equal(code(s.publish(e, e.author === NOBODY ? hugo.identity : e.author)), 'ok');
  const hugos = record(hugo, { at: 8, body: text('Mine.') });
  assert.equal(code(s.publish(hugos)), 'ok');
  // Never held: it can't come in afterwards either.
  const unseen = record(gina, { at: 9, body: text('elsewhere') });

  const vanish = erasure(gina, 20);
  assert.deepEqual(s.publish(vanish), { ok: true });
  assert.deepEqual(s.publish(vanish), { ok: true, duplicate: true });
  for (const e of [...gone, unseen]) {
    assert.equal(s.get(e.id), undefined);
    // Their membership went along, so they may no longer see the space.
    assert.equal(code(s.publish(e, e.author === NOBODY ? hugo.identity : e.author)), e === inTheirs ? 'space-missing' : 'deleted');
  }
  assert.equal(s.get(setup[1]!.id), undefined);
  assert.equal(code(s.publish(setup[1]!, hugo.identity)), 'deleted');
  // An edit keeps published, so it doesn't bring an address back.
  assert.equal(code(s.publish(record(gina, { slot: 'a', at: 40, published: 1, body: { title: 'three' } }))), 'deleted');

  // The space they own goes, with what others wrote in it.
  assert.equal(s.current(OWN), undefined);
  assert.equal(s.get(hugosInMine.id), undefined);
  assert.equal(code(s.publish(setup[2]!, gina.identity)), 'deleted');

  // What stays: others' records, what no one deletes, what was published later, and the deletion.
  for (const e of [hugos, setup[0]!, gina.issue(0), profileLater, vanish]) assert.ok(s.get(e.id));
  assert.equal(code(s.publish(record(gina, { at: 50, body: text('Back.') }))), 'ok');
  assert.deepEqual(ids(s.query({ where: { 'meta.deletes': gina.identity } })), [vanish.id]);

  // A later one takes the earlier one's place, and an earlier one isn't taken after it.
  const again = erasure(gina, 60);
  assert.equal(code(s.publish(again)), 'ok');
  assert.equal(s.get(vanish.id), undefined);
  assert.equal(code(s.publish(vanish)), 'deleted');
  assert.ok(s.get(again.id));
});

test('outside spaces, no one deletes another\'s records by naming them, whatever the kind', () => {
  const s = store();
  const refused = (e: AnkhRecord, why: RegExp) => {
    const r = s.publish(e);
    assert.ok(!r.ok && r.code === 'invalid' && why.test(r.message));
  };
  refused(record(gina, { signer: gina.root, kind: ERASURE_KIND, body: { identity: hugo.identity } }), /only its author's records/);
  refused(record(gina, { kind: DELETION_KIND, body: { identities: [hugo.identity] } }), /only its author's records/);
});

test('outside spaces, only the root deletes all of its identity\'s records, whatever the kind (04 §5.1)', () => {
  const s = store();
  const MINE: Definition = { name: 'mine', expires: 'forbidden', deleters: [], body: { type: 'object', fields: { who: { type: 'identity', deletes: true } } } };
  const ROOTS: Definition = { ...MINE, key: 'root' };
  for (const d of [MINE, ROOTS]) s.addDefinition(kindOf(d), definitionBytes(d));
  const said = record(gina, { at: 1, body: text('Still here.') });
  assert.equal(code(s.publish(said)), 'ok');
  const own = { identity: gina.identity };
  const why = (e: AnkhRecord) => {
    const r = s.publish(e);
    return r.ok ? 'ok' : r.message;
  };
  assert.match(why(record(gina, { kind: ERASURE_KIND, at: 2, body: own })), /signed by the author's root/);
  assert.match(why(record(gina, { signer: gina.root, kind: DELETION_KIND, at: 2, body: { identities: [gina.identity] } })), /signed by a signing key/);
  for (const e of [record(gina, { kind: DELETION_KIND, at: 2, body: { identities: [gina.identity] } }), record(gina, { kind: kindOf(MINE), at: 2, body: { who: gina.identity } })]) {
    assert.match(why(e), /only a record that the root signs/);
  }
  assert.ok(s.get(said.id));
  assert.equal(why(record(gina, { signer: gina.root, kind: kindOf(ROOTS), at: 2, body: { who: gina.identity } })), 'ok');
  assert.equal(s.get(said.id), undefined);
});

test('an erasure is taken though every signing key is compromised, whatever the rules, and never in a space (04 §5.1, 10 §1.1)', () => {
  const s = storeWith(NOW, [gina], { rules: [{ where: { kind: KEY_KIND } }] });
  assert.equal(code(s.publish(gina.issue(0, { at: 1, edits: gina.issue(0), revoked: 'compromised' }))), 'ok');
  assert.equal(code(s.publish(erasure(gina, 2))), 'ok');
  const inside = record(gina, { signer: gina.root, kind: ERASURE_KIND, space: formatAddress(gina.identity, SPACE_KIND, 'club'), body: { identity: gina.identity } });
  const r = s.publish(inside, gina.identity);
  assert.ok(!r.ok && /never in a space/.test(r.message));
});

test('in a space, naming an identity reaches only that space; others\' takes a moderator, and spares what only the owner writes (12 §4)', () => {
  const s = store();
  const ivo = makeIdentity('deletes-ivo');
  s.put(ivo.issue(0));
  const SPACE = formatAddress(gina.identity, SPACE_KIND, 'club');
  const own = (kind: string, slot: string, body: Body, ms = 0) => record(gina, { kind, slot, space: SPACE, at: ms, body });
  const owners = [own(SPACE_KIND, 'club', { relays: ['https://relay.example.com'] }), own(MEMBER_KIND, hugo.identity, { role: 'moderator' }), own(MEMBER_KIND, ivo.identity, { role: 'writer' })];
  for (const e of owners) assert.equal(code(s.publish(e, gina.identity)), 'ok');
  const note = (who: typeof gina, ms: number, space?: string) => record(who, { at: ms, space, body: text(`note ${ms}`) });
  const del = (who: typeof gina, ms: number, identities: string[]) => record(who, { kind: DELETION_KIND, space: SPACE, at: ms, body: { identities } });
  const send = (e: AnkhRecord) => code(s.publish(e, e.author));

  const outside = note(ivo, 1);
  const spam = [note(ivo, 2, SPACE), note(ivo, 3, SPACE), record(ivo, { slot: 'x', at: 4, space: SPACE, body: { title: 'x' } })];
  const ginas = note(gina, 5, SPACE);
  for (const e of [outside, ...spam, ginas]) assert.equal(send(e), 'ok');

  assert.equal(send(del(ivo, 6, [hugo.identity])), 'restricted', 'a writer');
  assert.equal(send(del(hugo, 7, [ivo.identity])), 'ok');
  for (const e of spam) {
    assert.equal(s.get(e.id), undefined);
    assert.equal(send(e), 'deleted');
  }
  assert.ok(s.get(outside.id));
  const back = note(ivo, 8, SPACE);
  assert.equal(send(back), 'ok', 'still a member');

  // Of the owner's, a moderator removes only what isn't the owner's alone to write.
  assert.equal(send(del(hugo, 9, [gina.identity])), 'ok');
  assert.equal(s.get(ginas.id), undefined);
  for (const e of owners) assert.ok(s.get(e.id));

  // Someone with no role takes back all they wrote there, and only that.
  assert.equal(send(record(gina, { kind: DELETION_KIND, space: SPACE, at: 10, body: { addresses: [formatAddress(gina.identity, MEMBER_KIND, ivo.identity, SPACE)] } })), 'ok');
  assert.equal(send(del(ivo, 11, [ivo.identity])), 'ok');
  assert.equal(s.get(back.id), undefined);
  assert.ok(s.get(outside.id));

  // The owner's own deletes the space.
  assert.equal(send(del(gina, 12, [gina.identity])), 'ok');
  assert.equal(s.current(SPACE), undefined);
});

test('a key\'s limits on meta.deletes cover identities (01 §4.1)', () => {
  const e = record(gina, { kind: DELETION_KIND, body: { identities: [gina.identity] } });
  const one = record(gina, { kind: DELETION_KIND, body: { ids: [cidOf({})] } });
  const but: Filter = { 'meta.deletes': { $ne: gina.identity } };
  assert.equal(matchesRecord(e, but, DELETION_DEFINITION), false);
  assert.equal(matchesRecord(one, but, DELETION_DEFINITION), true);
  assert.equal(matchesRecord(e, { 'meta.deletes': { $exists: false } }, DELETION_DEFINITION), false);
  assert.equal(matchesRecord(erasure(gina, 0), { 'meta.deletes': gina.identity }, ERASURE_DEFINITION), true);
});

test('whom an address\'s slot names may delete it, if its kind\'s deleters say slot, in a space or out of one (03 §3.6, 04 §5)', () => {
  const INVITE: Definition = { name: 'invite', slot: { type: 'identity' }, deleters: ['author', 'slot'], body: { type: 'object', fields: {} } };
  const kind = kindOf(INVITE);
  const lookup = (k: string) => (k === kind ? INVITE : standardKinds(k));
  const eve = makeIdentity('deletes-eve');
  const s = storeWith(NOW, [gina, hugo, eve]);
  const send = (e: AnkhRecord) => publishResponse(e.id, s.receive(publishRequest(e, lookup))).status;
  const invite = (ms: number, space?: string) => record(gina, { kind, slot: hugo.identity, at: ms, space, body: {} });
  const remove = (who: typeof gina, ms: number, space?: string) => record(who, { kind: DELETION_KIND, at: ms, space, body: { addresses: [formatAddress(gina.identity, kind, hugo.identity, space)] } });

  assert.equal(send(invite(1)), 201);
  assert.throws(() => send(remove(eve, 2)), /outside spaces, must be one its author may delete/, 'neither its author nor whom it names');
  assert.equal(send(remove(hugo, 3)), 201);
  assert.equal(s.get(invite(1).id), undefined);
  assert.notEqual(send(invite(1)), 201, 'it stays deleted');
  assert.equal(send(invite(4)), 201);
  assert.equal(send(remove(gina, 5)), 201, 'nor does its author lose the right');
  assert.equal(s.get(invite(4).id), undefined);

  // In a space, it is no moderation, so it takes no role.
  const SPACE = formatAddress(gina.identity, SPACE_KIND, 'invites');
  assert.equal(send(record(gina, { kind: SPACE_KIND, slot: 'invites', space: SPACE, at: 10, body: { relays: ['https://relay.example.com'], visibility: 'public' } })), 201);
  assert.equal(send(invite(11, SPACE)), 201);
  assert.equal(send(remove(eve, 12, SPACE)), 403);
  assert.equal(send(remove(hugo, 13, SPACE)), 201);
  assert.equal(s.get(invite(11, SPACE).id), undefined);

  // Deleting everything reaches what names them, too.
  assert.equal(send(invite(20)), 201);
  assert.equal(send(erasure(hugo, 21)), 201);
  assert.equal(s.get(invite(20).id), undefined);
});

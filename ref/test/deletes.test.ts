// 03 §6.2, 04 §5: fields with `deletes`, by which a kind of any definition deletes what its records name.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { CIPHERTEXT_TYPE, NOBODY } from '../src/algs.ts';
import { concat, b64u, AnkhError, cidOf } from '../src/codec.ts';
import { canDelete, checkDefinition, definitionBytes, DELETION_DEFINITION, DELETION_KIND, ERASURE_DEFINITION, ERASURE_KIND, SIGNING_KEY_KIND, kindOf, standardKinds, WRAP_KIND, type Definition } from '../src/kinds.ts';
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
const correction = (who: typeof gina, ms: number, replaces?: string) =>
  record(who, { kind: K.correction, at: ms, body: { content: 'Friday.', ...(replaces === undefined ? {} : { replaces }) } });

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
  assert.equal(kind({ key: 'root' }, { who }), 'no error');
  assert.equal(kind({ key: 'root' }, { who: { type: 'array', of: who } }), 'no error');
  assert.match(kind({}, { who }), /has key root, if what it deletes is an identity's/);
  assert.match(kind({}, { who: { type: 'array', of: who } }), /has key root, if what it deletes is an identity's/);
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
  const takedown = (addresses: string[]) => record(gina, { kind: K.takedown, at: 10, body: { records: addresses, reason: 'spam' } });
  // Not another's, nor a key record, whatever the kind.
  const r = s.publish(takedown([formatAddress(hugo.identity, K.essay, 'a')]));
  assert.ok(!r.ok && r.code === 'invalid' && /one its author may delete/.test(r.message));
  const own = record(gina, { kind: DELETION_KIND, at: 10, body: { addresses: [formatAddress(gina.identity, SIGNING_KEY_KIND, gina.signing(0).id)] } });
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

/** All of someone's records deleted, everywhere (04 §5.1). */
const erasure = (who: typeof gina, ms: number) => record(who, { signer: who.root, kind: ERASURE_KIND, at: ms, body: { identity: who.identity } });

test('an erasure deletes all its author may, everywhere, and refuses it again (04 §5.1)', () => {
  const s = store();
  const v1 = record(gina, { slot: 'a', at: 1, body: { title: 'one' } });
  const v2 = record(gina, { slot: 'a', at: 2, edits: v1, body: { title: 'two' } });
  const said = record(gina, { at: 3, body: text('Thursday.') });
  const fixed = correction(gina, 4, said.id);
  const wrap = createNobodyRecord({ kind: WRAP_KIND, published: at(7), body: { to: gina.identity, kind: K.statement, key: cidOf({}), ciphertext: b64u.encode(concat(CIPHERTEXT_TYPE, new Uint8Array(1585))) } });
  const profileLater = record(gina, { slot: 'late', at: 30, body: { title: 'late' } });
  const gone = [v1, v2, said, fixed, wrap];
  for (const e of [...gone, profileLater]) if (e !== said) assert.equal(code(s.publish(e, e.author === NOBODY ? hugo.identity : e.author)), 'ok');
  const hugos = record(hugo, { at: 8, body: text('Mine.') });
  assert.equal(code(s.publish(hugos)), 'ok');
  // Never held: it can't come in afterwards either.
  const unseen = record(gina, { at: 9, body: text('elsewhere') });

  const vanish = erasure(gina, 20);
  assert.deepEqual(s.publish(vanish), { ok: true });
  assert.deepEqual(s.publish(vanish), { ok: true, duplicate: true });
  for (const e of [...gone, unseen]) {
    assert.equal(s.get(e.id), undefined);
    assert.equal(code(s.publish(e, e.author === NOBODY ? hugo.identity : e.author)), 'deleted');
  }
  // An edit keeps published, so it doesn't bring an address back.
  assert.equal(code(s.publish(record(gina, { slot: 'a', at: 40, published: 1, body: { title: 'three' } }))), 'deleted');

  // What stays: others' records, what no one deletes, what was published later, and the deletion.
  for (const e of [hugos, gina.issue(0), profileLater, vanish]) assert.ok(s.get(e.id));
  assert.equal(code(s.publish(record(gina, { at: 50, body: text('Back.') }))), 'ok');
  assert.deepEqual(ids(s.query({ where: { 'meta.deletes': gina.identity } })), [vanish.id]);

  // A later one takes the earlier one's place, and an earlier one isn't taken after it.
  const again = erasure(gina, 60);
  assert.equal(code(s.publish(again)), 'ok');
  assert.equal(s.get(vanish.id), undefined);
  assert.equal(code(s.publish(vanish)), 'deleted');
  assert.ok(s.get(again.id));
});

test('a deletion reaches nothing published after it, so what is left doesn\'t depend on the order of arrival (04 §5)', () => {
  const early = record(gina, { at: 12, body: text('Before all of them.') });
  const between = record(gina, { at: 15, body: text('Between the deletions.') });
  const late = record(gina, { at: 20, body: text('From a clock that runs ahead.') });
  const dated = record(gina, { kind: DELETION_KIND, at: 16, body: { ids: [early.id, between.id, late.id] } });
  const again = record(gina, { kind: DELETION_KIND, at: 14, body: { ids: [between.id, late.id] } });
  const permutations = <T>(xs: T[]): T[][] => (xs.length === 0 ? [[]] : xs.flatMap((x, i) => permutations(xs.toSpliced(i, 1)).map((rest) => [x, ...rest])));
  const left = (all: AnkhRecord[]) =>
    new Set(permutations(all).map((order) => {
      const s = store();
      for (const e of order) assert.ok(['ok', 'deleted'].includes(code(s.publish(e))));
      return ids(all.filter((e) => s.get(e.id))).join();
    }));
  // The latest deletion counts, whichever came last.
  assert.deepEqual(left([between, late, dated, again]), new Set([ids([late, dated, again]).join()]));
  const vanish = erasure(gina, 15);
  assert.deepEqual(left([early, late, dated, vanish]), new Set([ids([late, dated, vanish]).join()]));
  // At the same time as the record, it reaches it.
  const same = record(gina, { kind: DELETION_KIND, at: 20, body: { ids: [late.id] } });
  assert.deepEqual(left([late, vanish, same]), new Set([ids([vanish, same]).join()]));
});

test('no one deletes another\'s records by naming them, whatever the kind', () => {
  const s = store();
  const refused = (e: AnkhRecord, why: RegExp) => {
    const r = s.publish(e);
    assert.ok(!r.ok && r.code === 'invalid' && why.test(r.message));
  };
  refused(record(gina, { signer: gina.root, kind: ERASURE_KIND, body: { identity: hugo.identity } }), /no identity's records but its author's/);
  refused(record(gina, { kind: DELETION_KIND, body: { identities: [hugo.identity] } }), /unknown member identities/);
});

test('only the root deletes all of its identity\'s records, whatever the kind (04 §5.1)', () => {
  const s = store();
  const MINE: Definition = { name: 'mine', expires: 'forbidden', deleters: [], body: { type: 'object', fields: { who: { type: 'identity', deletes: true } } } };
  const ROOTS: Definition = { ...MINE, key: 'root' };
  assert.throws(() => checkDefinition(MINE), /has key root, if what it deletes is an identity's/);
  s.addDefinition(kindOf(ROOTS), definitionBytes(ROOTS));
  const said = record(gina, { at: 1, body: text('Still here.') });
  assert.equal(code(s.publish(said)), 'ok');
  const own = { identity: gina.identity };
  const why = (e: AnkhRecord) => {
    const r = s.publish(e);
    return r.ok ? 'ok' : r.message;
  };
  assert.match(why(record(gina, { kind: ERASURE_KIND, at: 2, body: own })), /signed by the author's root/);
  assert.ok(s.get(said.id));
  assert.equal(why(record(gina, { signer: gina.root, kind: kindOf(ROOTS), at: 2, body: { who: gina.identity } })), 'ok');
  assert.equal(s.get(said.id), undefined);
});

test('an erasure is taken though every signing key is compromised, whatever the rules (04 §5.1, 10 §1.1)', () => {
  const s = storeWith(NOW, [gina], { rules: [{ where: { kind: SIGNING_KEY_KIND } }] });
  assert.equal(code(s.publish(gina.issue(0, { at: 1, edits: gina.issue(0), revoked: 'compromised' }))), 'ok');
  assert.equal(code(s.publish(erasure(gina, 2))), 'ok');
});

test('a key\'s limits on meta.deletes (01 §4.1)', () => {
  const one = record(gina, { kind: DELETION_KIND, body: { ids: [cidOf({})] } });
  assert.equal(matchesRecord(one, { 'meta.deletes': { $exists: false } }, DELETION_DEFINITION), false);
  assert.equal(matchesRecord(one, { 'meta.deletes': cidOf({}) }, DELETION_DEFINITION), true);
  assert.equal(matchesRecord(erasure(gina, 0), { 'meta.deletes': gina.identity }, ERASURE_DEFINITION), true);
});

test('whom an address\'s slot names may delete it, if its kind\'s deleters say slot (03 §3.6, 04 §5)', () => {
  const INVITE: Definition = { name: 'invite', slot: { type: 'identity' }, deleters: ['author', 'slot'], body: { type: 'object', fields: {} } };
  const kind = kindOf(INVITE);
  const lookup = (k: string) => (k === kind ? INVITE : standardKinds(k));
  const eve = makeIdentity('deletes-eve');
  const s = storeWith(NOW, [gina, hugo, eve]);
  const send = (e: AnkhRecord) => publishResponse(e.id, s.receive(publishRequest(e, lookup))).status;
  const invite = (ms: number) => record(gina, { kind, slot: hugo.identity, at: ms, body: {} });
  const remove = (who: typeof gina, ms: number) => record(who, { kind: DELETION_KIND, at: ms, body: { addresses: [formatAddress(gina.identity, kind, hugo.identity)] } });

  assert.equal(send(invite(1)), 201);
  assert.throws(() => send(remove(eve, 2)), /must be one its author may delete/, 'neither its author nor whom it names');
  assert.equal(send(remove(hugo, 3)), 201);
  assert.equal(s.get(invite(1).id), undefined);
  assert.notEqual(send(invite(1)), 201, 'it stays deleted');
  assert.equal(send(invite(4)), 201);
  assert.equal(send(remove(gina, 5)), 201, 'nor does its author lose the right');
  assert.equal(s.get(invite(4).id), undefined);

  // Deleting everything reaches what names them, too.
  assert.equal(send(invite(20)), 201);
  assert.equal(send(erasure(hugo, 21)), 201);
  assert.equal(s.get(invite(20).id), undefined);
});

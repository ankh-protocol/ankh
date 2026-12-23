// 04 §3.3, §6: fields with `deletes`, by which a kind of any definition deletes what its records name.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { AnkhError } from '../src/codec.ts';
import { canDelete, checkDefinition, DELETION_DEFINITION, DELETION_KIND, KEY_KIND, MEMBER_KIND, SPACE_KIND } from '../src/kinds.ts';
import { checkQuery } from '../src/query.ts';
import type { AnkhRecord, Body } from '../src/record.ts';
import type { PutResult } from '../src/store.ts';
import { DEFINITIONS, K, makeIdentity, record, storeWith, T0, text } from './helpers.ts';

const gina = makeIdentity('deletes-gina');
const hugo = makeIdentity('deletes-hugo');
const NOW = T0 + 1_000_000;
const store = (options = {}) => storeWith(NOW, [gina, hugo], options);
const code = (r: PutResult) => (r.ok ? 'ok' : r.code);
const ids = (rs: { id: string }[]) => rs.map((r) => r.id).sort();
const correction = (who: typeof gina, ms: number, replaces?: string, more: { space?: string } = {}) =>
  record(who, { kind: K.correction, at: ms, body: { content: 'Friday.', ...(replaces === undefined ? {} : { replaces }) }, ...more });

test('deletes goes on an id or address with a target in the same space, in a kind whose records last (04 §3.3, §3.5)', () => {
  const field = { type: 'id', target: { space: 'same' }, deletes: true };
  const kind = (more: Record<string, unknown> = {}, fields: Record<string, unknown> = { gone: field }) => {
    const d = { name: 'x', storage: 'regular', expires: 'forbidden', deleters: [], fields, ...more } as Record<string, unknown>;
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
  assert.equal(kind({ publish: 'store', space: 'required', author: 'owner' }), 'no error');
  assert.match(kind({ storage: 'addressable', slot: { type: 'string' } }), /has storage regular/);
  for (const deleters of [undefined, ['author']]) assert.match(kind({ deleters }), /has deleters \[\]/);
  for (const expires of [undefined, 'optional', 'required']) assert.match(kind({ expires }), /has expires forbidden/);
  for (const publish of ['pass', 'refuse']) assert.match(kind({ publish }), /has publish store/);
  assert.match(kind({ space: 'forbidden', author: 'null' }), /has an author, not null/);
  assert.match(kind({ space: 'forbidden', readers: ['author'] }), /has no readers/);
  assert.match(kind({}, { gone: { ...field, deletes: false } }), /deletes: true, or absent/);
  assert.match(kind({}, { gone: { type: 'id', deletes: true } }), /deletes: only with a target whose space is same/);
  assert.match(kind({}, { gone: { type: 'id', target: { author: 'self' }, deletes: true } }), /deletes: only with a target whose space is same/);
  assert.match(kind({}, { gone: { type: 'cid', deletes: true } }), /a cid takes no deletes/);
  assert.match(kind({}, { o: { type: 'object', fields: { gone: field } } }), /only a field's type/);
  // The rules are for kinds that delete, and no others.
  assert.equal(kind({ expires: undefined, deleters: undefined }, { seen: { type: 'id', target: { space: 'same' } } }), 'no error');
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
  const r = s.publish(takedown([formatAddress(gina.identity, K.article, 'a')]));
  assert.ok(!r.ok && r.code === 'invalid' && /same space/.test(r.message));
  const own = record(gina, { kind: DELETION_KIND, at: 10, body: { addresses: [formatAddress(gina.identity, KEY_KIND, gina.signing(0).id)] } });
  assert.equal(code(s.publish(own)), 'invalid');
});

test('meta.deletes is what a record deletes, by whichever kind, and finds it (05 §2.2)', () => {
  const s = store();
  const mine = record(gina, { body: text('Thursday.') });
  const article = formatAddress(gina.identity, K.article, 'a');
  const del = record(gina, { kind: DELETION_KIND, at: 4, body: { ids: [mine.id], addresses: [article] } });
  const fix = correction(gina, 5, mine.id);
  const plain = correction(gina, 6);
  for (const e of [del, fix, plain]) assert.equal(code(s.publish(e)), 'ok');

  assert.deepEqual(ids(s.query({ where: { 'meta.deletes': { $exists: true } } })), ids([del, fix]));
  assert.deepEqual(ids(s.query({ where: { 'meta.deletes': mine.id } })), ids([del, fix]));
  assert.deepEqual(ids(s.query({ where: { 'meta.deletes': { $all: [mine.id, article] } } })), ids([del]));
  assert.deepEqual(ids(s.query({ where: { kind: K.correction, 'meta.deletes': { $exists: false } } })), ids([plain]));
  assert.deepEqual(s.answer({ where: { id: del.id }, fields: { id: 1, 'meta.deletes': 1 } }), [{ id: del.id, meta: { deletes: [mine.id, article] } }]);
  assert.deepEqual(s.answer({ where: { id: plain.id }, fields: { id: 1, 'meta.deletes': 1 } }), [{ id: plain.id, meta: {} }]);
  assert.equal(s.count({ where: { 'meta.deletes': { $in: [mine.id, article] } } }), 2);
  assert.throws(() => checkQuery({ where: {}, sort: { 'meta.deletes': 1 } }), /sort is by/);
});

test('only the kind deletion goes unchallenged: another that deletes may carry anything (05 §4.1)', () => {
  const s = store();
  const target = record(gina, { body: text('x') });
  const asks = storeWith(NOW, [], { work: { default: 20 }, gate: { challenge: ({ record: e }: { record: AnkhRecord }) => [{ type: 'work', id: e.id, bits: 20 }] } as never });
  assert.equal(asks.challenge(record(gina, { kind: DELETION_KIND, body: { ids: [target.id] } }), 'publish'), undefined);
  assert.equal(asks.challenge(correction(gina, 1, target.id), 'publish')?.code, 'challenge-required');
  assert.equal(s.isDeletion(correction(gina, 1, target.id)), true);
});

test('in a space: moderators delete by any kind that does; others need a role to publish one; and all of them outlast the space (10 §4–6)', () => {
  const s = store();
  const mod = makeIdentity('deletes-hugo');
  const SPACE = formatAddress(gina.identity, SPACE_KIND, 'club');
  const member = (role: string, ms: number, prev?: AnkhRecord) => record(gina, { kind: MEMBER_KIND, slot: mod.identity, space: SPACE, at: ms, prev, body: { role } });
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

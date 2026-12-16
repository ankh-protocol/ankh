import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byteLength, digestOf } from '../src/codec.ts';
import { addressOf, checkEvent, createEvent, formatAddress, type Body, type Event, type ScopeRule } from '../src/event.ts';
import { canReplaceKeyEvent, resolveKey, scopeAllows } from '../src/keys.ts';
import { Store } from '../src/store.ts';
import { validateEvent } from '../src/validate.ts';
import { at, event, makeIdentity, T0 } from './helpers.ts';

const app = makeIdentity('scope');
const scope: ScopeRule[] = [
  { kind: 'post', where: [{ path: 'topics', all: ['chess'], only: ['chess', 'go'] }] },
  { kind: 'settings', action: 'write', slot: 'game' },
  { kind: 'settings', action: 'delete', slot: 'game' },
];
const grant = app.issue(0, { scope });
const post = (body: Body, slot?: string) => createEvent({ author: app.identity, signer: app.signing(0), updated: at(1), kind: 'post', body, slot });
const relay = () => new Store(() => T0 + 1000);
const result = (s: Store, e: Event) => {
  const r = s.publish(e);
  return r.ok ? 'ok' : r.code;
};

test('clients and relays check unindexed topics, kind and digest slot independently of signature validity', () => {
  const s = relay();
  const body = { topics: ['go', 'chess'] };
  const first = post(body);
  assert.equal(first.slot, digestOf({ author: app.identity, key: grant.slot, kind: 'post', published: at(1), updated: at(1), body }));
  assert.equal(result(s, first), 'key-missing');
  assert.equal(result(s, grant), 'ok');
  assert.equal(result(s, first), 'ok');
  assert.equal(validateEvent(first, [grant]).valid, true);
  assert.equal(scopeAllows([], first), false);
  for (const e of [post({}), post({ topics: 'chess' }), post({ topics: [] }), post({ topics: ['go'] }),
    post({ topics: ['chess', 'news'] }), post(body, 'another-slot'), post({ ...body, content: 'changed' }, first.slot),
    event(app, { slot: first.slot, prev: first, at: 2, body }), event(app, { kind: 'profile', slot: '', body })]) {
    assert.equal(validateEvent(e, [grant]).valid, false);
    assert.equal(result(s, e), 'invalid');
  }
  assert.deepEqual(s.heads(addressOf(first)), [first]);
});

test('nested tests require exact scalar types and all conditions on one rule', () => {
  const rules: ScopeRule[] = [{ kind: 'post', where: [{ path: 'game.round', in: [1, 2] }, { path: 'rated', eq: false }] }];
  assert.ok(scopeAllows(rules, post({ game: { round: 2 }, rated: false })));
  for (const game of [{ round: '2' }, { round: [2] }, [{ round: 2 }], { round: 3 }]) {
    assert.equal(scopeAllows(rules, post({ game, rated: false })), false);
  }
  assert.equal(scopeAllows(rules, post({ game: { round: 1 }, rated: 0 })), false);
  assert.equal(scopeAllows([{ kind: 'post', where: [{ path: 'topics', only: ['chess'] }] }], post({ topics: [] })), false);
});

test('a malformed rule invalidates the grant, even alongside a matching rule', () => {
  const condition = { path: 'topics', all: ['chess'] };
  for (const bad of [false, Array(101).fill({ kind: 'post' }), ...[
    { kind: 'key' }, { kind: 'deletion' }, { kind: '*' }, { kind: 'post', slot: '' },
    { kind: 'post', action: 'edit' }, { kind: 'post', action: 'write' },
    { kind: 'post', action: 'delete', slot: '', where: [condition] }, { kind: 'post', extra: true },
    ...[[], Array(33).fill(condition), [{ path: 'a..b', eq: 1 }], [{ path: 'a' }], [{ ...condition, in: ['go'] }],
      [{ ...condition, only: [] }], [{ path: 'a', eq: [1] }], [{ path: 'a', unknown: true }]].map((where) => ({ kind: 'post', where })),
  ].map((rule) => [...scope, rule])]) {
    const e = { ...grant, body: { ...grant.body, scope: bad } };
    e.id = digestOf(e, 'id', 'sig');
    assert.throws(() => checkEvent(e), /invalid/);
  }
});

test('write permits edits at one slot; every deletion target needs a separate grant', () => {
  const s = relay();
  const first = event(app, { kind: 'settings', slot: 'game', at: 1 });
  const edit = event(app, { kind: 'settings', slot: 'game', at: 2, prev: first });
  for (const e of [grant, first, edit]) assert.equal(result(s, e), 'ok');
  assert.equal(result(s, event(app, { kind: 'settings', slot: 'other' })), 'invalid');
  const remove = (targets: string[]) => event(app, { kind: 'deletion', slot: 'd', at: 3, body: { delete: targets } });
  const target = addressOf(first);
  assert.equal(result(s, remove([target, formatAddress(app.identity, 'profile', '')])), 'invalid');
  assert.deepEqual(s.heads(target), [edit]);
  assert.equal(scopeAllows([scope[1]!], remove([target])), false);
  assert.equal(result(s, remove([target])), 'ok');
  assert.deepEqual(s.heads(target), []);
});

test('renewals preserve canonical scope and even an endorsement cannot extend it', () => {
  const outside = post({ topics: ['news'] });
  const revoked = app.issue(0, { at: 4, prev: grant, scope, revoked: 'compromised', endorsed: [outside] });
  assert.equal(canReplaceKeyEvent(revoked, grant), true);
  assert.equal(validateEvent(outside, [grant, revoked]).valid, false);
  const s = relay();
  assert.equal(result(s, grant), 'ok');
  assert.equal(result(s, app.issue(0, { at: 2, prev: grant })), 'invalid');
  assert.equal(result(s, revoked), 'ok');
  assert.equal(result(s, outside), 'invalid');
});

test('the largest scope fits in a revocation and one extra byte fails issuance', () => {
  const sized = (eq: string): ScopeRule[] => [{ kind: 'post', where: [{ path: 'content', eq }] }];
  const value = 'é' + 'a'.repeat(65_536 - byteLength(sized('é')));
  const scope = sized(value);
  const issued = app.issue(2, { scope });
  const revoked = app.issue(2, { scope, prev: issued, at: 2, revoked: 'compromised' });
  const s = relay();
  assert.equal(result(s, issued), 'ok');
  assert.equal(result(s, revoked), 'ok');
  assert.throws(() => app.issue(2, { scope: sized(value + 'a') }), /scope exceeds/);
});

test('the first local scope rechecks posts previously validated elsewhere', () => {
  const s = relay();
  const outside = post({ topics: ['go'] });
  const unrestricted = app.issue(0);
  assert.ok(validateEvent(outside, [unrestricted]).valid);
  assert.ok(s.put(outside).ok);
  assert.equal(result(s, grant), 'ok');
  assert.equal(s.get(outside.id), undefined);
  assert.equal(result(s, unrestricted), 'ok');
  assert.equal(result(s, outside), 'invalid');
});

test('conflicting grants intersect in either order and remove stale edits and tombstones', () => {
  const other = app.issue(0, { at: 5, scope: [{ kind: 'post' }] });
  const good = post({ topics: ['chess'] });
  const wrong = post({ topics: ['go'] });
  const first = event(app, { kind: 'settings', slot: 'game', at: 1 });
  const edit = event(app, { kind: 'settings', slot: 'game', at: 2, prev: first, n: 1 });
  const device = app.issue(1);
  const deletion = event(app, { kind: 'deletion', slot: 'd', at: 3, body: { delete: [addressOf(first)] } });
  const s = relay();
  for (const e of [grant, device, first, edit, good, other]) assert.equal(result(s, e), 'ok');
  assert.equal(s.get(first.id), undefined);
  assert.equal(s.get(edit.id), undefined);
  assert.equal(s.get(good.id), good);
  assert.equal(result(s, wrong), 'invalid');
  const t = relay();
  for (const e of [other, wrong, grant]) assert.equal(result(t, e), 'ok');
  assert.equal(t.get(wrong.id), undefined);
  assert.deepEqual(resolveKey(app.identity, grant.slot, [grant, other]), resolveKey(app.identity, grant.slot, [other, grant]));
  const revoked = app.issue(0, { at: 6, prev: grant, scope, revoked: 'compromised', endorsed: [wrong] });
  assert.equal(result(s, revoked), 'ok');
  assert.equal(result(s, wrong), 'invalid');
  assert.equal(result(s, post({ topics: ['chess'], content: 'new' })), 'key-revoked');
  const u = relay();
  for (const e of [grant, device, deletion, other]) assert.equal(result(u, e), 'ok');
  assert.equal(u.get(deletion.id), undefined);
  assert.equal(result(u, event(app, { kind: 'settings', slot: 'game', at: 1, n: 1 })), 'ok');
});

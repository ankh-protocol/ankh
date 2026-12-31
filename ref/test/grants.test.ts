// 01 §11: records that someone signs for another, by a grant.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAuth, checkAuth, authHeader } from '../src/auth.ts';
import type { Signer } from '../src/algs.ts';
import { formatAddress } from '../src/address.ts';
import { cidOf } from '../src/codec.ts';
import { APP_KIND, APP_RELEASE_DEFINITION, APP_RELEASE_KIND, AUTH_KIND, GRANT_DEFINITION, GRANT_KIND, PROFILE_KIND, slotFrom, STANDARD_DEFINITIONS, type Definition } from '../src/kinds.ts';
import type { Filter } from '../src/query.ts';
import { checkRecord, createRecord, limitedSigner, roleOf, type AnkhRecord, type Body } from '../src/record.ts';
import { AnkhSigner, type Question } from '../src/signer.ts';
import { validateRecord } from '../src/validate.ts';
import { at, makeIdentity, newStore, teach, T0, type TestIdentity } from './helpers.ts';

const project = makeIdentity('grants/project');
const alice = makeIdentity('grants/alice');
const bob = makeIdentity('grants/bob');
const carol = makeIdentity('grants/carol');
const everyone = [project, alice, bob, carol];
const app = formatAddress(project.identity, APP_KIND, 'lantern');
const other = formatAddress(project.identity, APP_KIND, 'other');
const release: Filter[] = [{ kind: APP_RELEASE_KIND, 'body.app': '$scope' }];
/** What each role allows: releasing an app, and letting others do that. */
const ROLES = { release, manage: [...release, { kind: GRANT_KIND, 'body.role': roleOf(release), 'body.scope': '$scope' }] as Filter[] };
type Role = keyof typeof ROLES;

const as = (who: TestIdentity, kind: string, slot: string, body: Body, when: number, signer: Signer = who.signing(0), published = when) =>
  createRecord({ author: project.identity, by: who.identity, signer, kind, slot, published: at(published), updated: at(when), body });
const made = (who: TestIdentity, d: Definition, kind: string, body: Body, when: number, published = when) => as(who, kind, slotFrom(d, { author: project.identity, body })!, body, when, undefined, published);
const grant = (by: TestIdentity, to: TestIdentity, role: Role | Filter[], when = 1, more: Body = {}) => {
  const allow = typeof role === 'string' ? ROLES[role] : role;
  return made(by, GRANT_DEFINITION, GRANT_KIND, { to: to.identity, role: roleOf(allow), allow: allow as Body[], scope: app, ...more }, when, 1);
};
const released = (who: TestIdentity, version: string, when: number, of = app) =>
  made(who, APP_RELEASE_DEFINITION, APP_RELEASE_KIND, { app: of, version, channel: 'stable', content: `At ${when}.`, files: [{ name: 'app.zip', url: 'https://files.example.com/app.zip', type: 'application/zip', cid: cidOf({ when }), size: 10 }] }, when);

const learned = () => {
  const s = newStore(() => T0 + 1_000_000);
  for (const n of ['profile', 'app', 'app-release']) teach(s, STANDARD_DEFINITIONS[n]!);
  return s;
};
const storeOf = (...grants: AnkhRecord[]) => {
  const s = learned();
  for (const p of everyone) assert.ok(s.publish(p.issue(0)).ok);
  for (const g of grants) assert.deepEqual(s.publish(g), { ok: true });
  return s;
};
const answer = (s: ReturnType<typeof storeOf>, e: AnkhRecord) => {
  const r = s.publish(e);
  return r.ok ? 'ok' : r.code;
};

test('each role may do what it says, and no more, as relays decide', () => {
  const may: Record<Role, string[]> = { release: ['release'], manage: ['release', 'let release'] };
  for (const role of Object.keys(may) as Role[]) {
    const does: [string, AnkhRecord][] = [
      ['release', released(bob, '1.0', 11)],
      ['let release', grant(bob, carol, 'release', 16)],
      ['let manage', grant(bob, carol, 'manage', 18)],
      ['let anything', grant(bob, carol, [{ kind: PROFILE_KIND }], 19)],
      ['release another app', released(bob, '1.0', 20, other)],
      ['let release another app', grant(bob, carol, 'release', 23, { scope: other })],
      ['the profile', as(bob, PROFILE_KIND, '', { name: 'Mine now' }, 21)],
      ['the app', as(bob, APP_KIND, 'lantern', { name: 'Mine now' }, 22)],
    ];
    const s = storeOf(grant(project, bob, role));
    const done = does.filter(([what, e]) => {
      const a = answer(s, e);
      assert.ok(a === 'ok' || a === 'grant-missing', `${role}, ${what}: ${a}`);
      return a === 'ok';
    });
    assert.deepEqual(done.map(([what]) => what), may[role], role);
  }
});

test('what someone signs is the project\'s, at its address, whoever of them signed', () => {
  const s = storeOf(grant(project, alice, 'manage'), grant(project, bob, 'release'));
  const first = released(alice, '1.0', 10);
  const second = released(bob, '1.0', 11);
  assert.equal(answer(s, first), 'ok');
  assert.equal(answer(s, second), 'ok');
  assert.deepEqual(s.query({ where: { kind: APP_RELEASE_KIND, author: project.identity } }).map((r) => r.id), [second.id]);
  assert.equal(second.key, bob.issue(0).slot, 'and the record says who');
});

test('who may make grants lets others in, but can\'t pass that on, whatever the grant says', () => {
  const anyGrant: Filter[] = [{ kind: GRANT_KIND }, { kind: APP_RELEASE_KIND }];
  const s = storeOf(grant(project, alice, anyGrant), grant(alice, bob, anyGrant, 2));
  assert.equal(answer(s, released(bob, '1.0', 10)), 'ok');
  assert.equal(answer(s, grant(bob, carol, 'release', 11)), 'grant-missing');
  // Two who let each other in have been let in by nobody.
  const loop = storeOf();
  assert.equal(answer(loop, grant(alice, bob, anyGrant)), 'grant-missing');
  const evidence = [...everyone.map((p) => p.issue(0)), grant(alice, bob, anyGrant), grant(bob, alice, anyGrant)];
  const v = validateRecord(released(bob, '1.0', 10), evidence);
  assert.equal(!v.valid && v.code, 'grant-missing');
});

test('without the grant or the key it is unresolved, and a client that has both checks the same', () => {
  const s = learned();
  const e = released(bob, '1.0', 10);
  assert.ok(s.publish(project.issue(0)).ok);
  assert.equal(answer(s, e), 'key-missing');
  assert.ok(s.publish(bob.issue(0)).ok);
  assert.equal(answer(s, e), 'grant-missing');
  assert.equal(answer(s, grant(project, bob, 'release')), 'ok');
  assert.equal(answer(s, e), 'ok');
  const evidence = [bob.issue(0), grant(project, bob, 'release'), project.issue(0)];
  assert.deepEqual(validateRecord(e, evidence), { valid: true, signer: bob.issue(0).slot, by: bob.identity });
  // One to someone else, or by someone else, is no use.
  for (const g of [grant(project, carol, 'release'), createRecord({ ...grant(project, bob, 'release'), author: carol.identity, by: undefined, signer: carol.signing(0) } as never)])
    assert.equal((validateRecord(e, [bob.issue(0), carol.issue(0), project.issue(0), g]) as { code?: string }).code, 'grant-missing');
});

test('by one that has ended nothing more is taken, whatever its date, and it can start again', () => {
  const s = storeOf(grant(project, bob, 'release'));
  const before = released(bob, '1.0', 10);
  assert.equal(answer(s, before), 'ok');
  assert.equal(answer(s, grant(project, bob, 'release', 20, { ended: true })), 'ok');
  assert.equal(answer(s, released(bob, '1.0', 21)), 'restricted');
  assert.equal(answer(s, released(bob, '1.1', 16)), 'restricted', 'though it is dated before');
  assert.ok(s.get(before.id), 'what it has stays');
  assert.equal(answer(s, grant(project, bob, 'release', 40)), 'ok');
  assert.equal(answer(s, released(bob, '1.0', 41)), 'ok');
});

test('a limited key signs for others only if it says for whom', () => {
  const evidence = (allow: Filter[]) => [bob.issue(1, { allow }), grant(project, bob, 'release'), project.issue(0)];
  const valid = (allow: Filter[]) => {
    const signer = limitedSigner(bob.signing(1), allow);
    const e = released(bob, '1.0', 10);
    return validateRecord(as(bob, e.kind, e.slot!, e.body, 10, signer), evidence(allow)).valid;
  };
  assert.equal(valid([{ kind: APP_RELEASE_KIND }]), false);
  assert.equal(valid([{ kind: APP_RELEASE_KIND, author: project.identity }]), true);
  assert.equal(valid([{ kind: APP_RELEASE_KIND, author: carol.identity }]), false);
});

test('nobody signs in as another, whatever they were let do', () => {
  const s = storeOf(grant(project, bob, [{ kind: AUTH_KIND }]));
  const url = 'https://relay.example.com';
  const e = createRecord({ author: project.identity, by: bob.identity, signer: bob.signing(0), kind: AUTH_KIND, published: at(1_000_000), expires: at(1_060_000), body: { url } });
  assert.equal((validateRecord(e, [bob.issue(0), project.issue(0), grant(project, bob, [{ kind: AUTH_KIND }])]) as { code?: string }).code, 'invalid');
  const request = { method: 'GET', target: '/query' };
  assert.equal(checkAuth(authHeader(e), s, url, request, 'query')!.ok, false);
  const own = createAuth({ author: bob.identity, signer: bob.signing(0), url, now: T0 + 1_000_000 });
  assert.equal(checkAuth(authHeader(own), s, url, request, 'query')!.ok, true);
});

test('a role is the CID of what it allows, and $scope without a scope is nothing', () => {
  const { id: _, sig: __, ...g } = grant(project, bob, 'release');
  const forged = { ...g, body: { ...g.body, allow: ROLES.manage } };
  assert.throws(() => checkRecord({ ...forged, id: cidOf(forged), sig: '' }), /role must be/);
  const body: Body = { to: bob.identity, role: roleOf(ROLES.release), allow: ROLES.release as Body[] };
  const unscoped = made(project, GRANT_DEFINITION, GRANT_KIND, body, 1);
  assert.equal(answer(storeOf(unscoped), released(bob, '1.0', 10)), 'grant-missing');
});

test('a relay keeps the keys of whoever signed for another', () => {
  const s = storeOf(grant(project, bob, 'release'), released(bob, '1.0', 10));
  assert.deepEqual(s.dropIdle(Date.now() + 1e12).sort(), [alice.identity, carol.identity].sort());
});

test('a signer signs for another only when asked to, or allowed to for them', async () => {
  const asked: Question[] = [];
  const signer = new AnkhSigner([{ identity: bob.identity, signer: bob.signing(0), keyRecords: [bob.issue(0)] }], {
    connect: async ({ permissions }) => ({ identity: bob.identity, permissions }),
    allow: async (q) => { asked.push(q); return true; },
  }, () => T0);
  const definitions = [APP_RELEASE_DEFINITION];
  const ask = async (permissions: object[]) => {
    await signer.answer({ name: 'builder' }, { method: 'connect', params: { permissions, definitions } });
    const { id: _, sig: __, key: ___, ...record } = released(bob, '1.0', 10);
    return signer.answer({ name: 'builder' }, { method: 'sign', params: { identity: bob.identity, record, definitions } });
  };
  const signed = (await ask([{ method: 'sign', kind: APP_RELEASE_KIND }])) as { result: AnkhRecord };
  assert.deepEqual(asked.map((q) => q.author), [project.identity], 'a permission for his own records isn\'t one for others\'');
  assert.ok(validateRecord(signed.result, [bob.issue(0), project.issue(0), grant(project, bob, 'release')]).valid);
  await ask([{ method: 'sign', kind: APP_RELEASE_KIND, author: project.identity }]);
  assert.equal(asked.length, 1);
});

test('grants that lead back to each other end nowhere else', () => {
  // One who gives herself another role, and two who give each other one.
  const s = storeOf(grant(project, alice, 'manage'), grant(project, bob, 'manage'));
  assert.equal(answer(s, grant(alice, alice, 'release', 2)), 'ok');
  assert.equal(answer(s, grant(alice, bob, 'release', 2)), 'ok');
  assert.equal(answer(s, released(alice, '1.0', 10)), 'ok');
  assert.equal(answer(s, released(bob, '1.0', 11)), 'ok');
  assert.equal(answer(s, grant(bob, carol, 'release', 12)), 'ok');
});

test('what a signer was let do elsewhere costs nothing, and of what fits, one is checked', () => {
  const many = Array.from({ length: 60 }, (_, i) => {
    const scope = formatAddress(project.identity, APP_KIND, `r${i}`);
    return grant(project, bob, 'release', 1, { scope });
  });
  // Any of these fits, as each lets him do a little else.
  const fit = Array.from({ length: 60 }, (_, i) => grant(project, bob, [...ROLES.release, { kind: PROFILE_KIND, slot: `${i}` }]));
  const evidence = [...many, ...fit, bob.issue(0), project.issue(0)];
  const e = released(bob, '1.0', 10);
  const signatures = (all: AnkhRecord[]) => {
    const start = performance.now();
    assert.ok(validateRecord(e, all).valid);
    return performance.now() - start;
  };
  signatures(evidence);
  const one = Math.min(...[1, 2, 3].map(() => signatures([fit[0]!, bob.issue(0), project.issue(0)])));
  const all = Math.min(...[1, 2, 3].map(() => signatures(evidence)));
  assert.ok(all < 20 * one + 20, `${all} ms with 120 grants, and ${one} ms with one`);
});

test('one who was let go can\'t date back a grant, to anyone', () => {
  const s = storeOf(grant(project, alice, 'manage'));
  assert.equal(answer(s, grant(project, alice, 'manage', 30, { ended: true })), 'ok');
  for (const to of [alice, carol]) assert.equal(answer(s, grant(alice, to, 'release', 18)), 'restricted');
});

test('through a backend that reads each record anew, a signer of many grants costs no more', () => {
  // Alice was let make grants in many ways, and gave Bob many that fit.
  const lets = (i: number): Filter[] => [{ kind: GRANT_KIND, 'body.scope': '$scope' }, { kind: PROFILE_KIND, slot: `${i}` }];
  const fits = (i: number): Filter[] => [...ROLES.release, { kind: PROFILE_KIND, slot: `${i}` }];
  const s = storeOf(...Array.from({ length: 40 }, (_, i) => grant(project, alice, lets(i))));
  for (let i = 0; i < 40; i++) assert.equal(answer(s, grant(alice, bob, fits(i), 2)), 'ok');
  const start = performance.now();
  assert.equal(answer(s, released(bob, '1.0', 10)), 'ok');
  assert.ok(performance.now() - start < 1_000, `${performance.now() - start} ms`);
});

test('a copy of a grant with another signature hides nothing', () => {
  const e = released(bob, '1.0', 10);
  const [good, ended] = [grant(project, bob, 'release'), grant(project, bob, 'release', 20, { ended: true })];
  const bad = (g: AnkhRecord) => ({ ...g, sig: 'AAAA' });
  const with_ = (...g: AnkhRecord[]) => validateRecord(e, [bob.issue(0), project.issue(0), ...g]) as { valid: boolean; ended?: true };
  assert.equal(with_(good, bad(good)).valid, true);
  assert.equal(with_(good, ended, bad(ended)).ended, true);
});

test('a client is told that what lets someone sign has ended, as of a compromised key', () => {
  const e = released(bob, '1.0', 10);
  const keys = [bob.issue(0), project.issue(0)];
  const ended = grant(project, bob, 'release', 20, { ended: true });
  assert.equal((validateRecord(e, [...keys, grant(project, bob, 'release'), ended]) as { ended?: true }).ended, true);
  assert.equal((validateRecord(e, [...keys, ended, grant(project, bob, 'manage')]) as { ended?: true }).ended, undefined, 'another still lets him');
});

test('what a stolen key signed for another is undone, and comes back if it was stolen later (01 §8.1)', () => {
  let ms = 1_000;
  const s = newStore(() => T0 + ms);
  for (const n of ['app', 'app-release']) teach(s, STANDARD_DEFINITIONS[n]!);
  const send = (e: AnkhRecord, to: number) => {
    ms = to;
    const a = answer(s, e);
    while (!s.settled) s.rollBack();
    return a;
  };
  for (const e of [...everyone.map((p) => p.issue(0)), grant(project, alice, 'manage'), grant(project, bob, 'release')]) assert.equal(send(e, ms), 'ok');
  const mine = released(bob, '1.0', 2_000);
  const [theirs, more] = [released(bob, '1.0', 3_000), released(bob, '1.1', 3_100)];
  assert.equal(send(mine, 2_000), 'ok');
  for (const e of [theirs, more]) assert.equal(send(e, 3_100), 'ok');
  const stolen = (since: number, when: number) => bob.issue(0, { at: when, edits: bob.issue(0), revoked: 'compromised', since });
  const has = () => [mine, theirs, more].map((e) => s.get(e.id) !== undefined);
  assert.equal(send(stolen(2_500, 4_000), 4_000), 'ok');
  assert.deepEqual(has(), [true, false, false]);
  assert.equal(s.current(formatAddress(project.identity, APP_RELEASE_KIND, mine.slot!))?.id, mine.id);
  assert.equal(send(stolen(3_500, 5_000), 5_000), 'ok');
  assert.deepEqual(has(), [true, true, true]);
  assert.equal(send(stolen(2_500, 6_000), 6_000), 'ok');
  assert.deepEqual(has(), [true, false, false]);
});

test('by a grant that a thief made nothing more is taken once it is undone, and what was stays (01 §8.1)', () => {
  let ms = 1_000;
  const s = newStore(() => T0 + ms);
  for (const n of ['app', 'app-release']) teach(s, STANDARD_DEFINITIONS[n]!);
  for (const p of everyone) assert.ok(s.publish(p.issue(0)).ok);
  ms = 3_000;
  assert.equal(answer(s, grant(project, bob, 'release', 3_000)), 'ok');
  const done = released(bob, '1.0', 3_000);
  assert.equal(answer(s, done), 'ok');
  ms = 4_000;
  assert.equal(answer(s, project.issue(0, { at: 4_000, edits: project.issue(0), revoked: 'compromised', since: 2_000 })), 'ok');
  while (!s.settled) s.rollBack();
  assert.equal(answer(s, released(bob, '1.1', 4_000)), 'grant-missing');
  assert.ok(s.get(done.id));
});

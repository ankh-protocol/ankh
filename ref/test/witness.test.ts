import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyKeyEvent, deviceChange, inception, rotation, signKeyEvent, type KeyEvent } from '../src/kel.ts';
import { makeReceipt, resolveKel, RECOVERY_WINDOW, Witness, type KelEntry } from '../src/witness.ts';
import { device, key, T0, witnessObj } from './helpers.ts';

const w = [0, 1, 2, 3].map((i) => key('mldsa44', `witness${i}`));
const c0 = key('slh128s', 'carol/c0');
const c1 = key('slh128s', 'carol/c1');
const c2 = key('slh128s', 'carol/c2');

const icp = signKeyEvent(
  inception({
    keys: [c0.key],
    threshold: 1,
    next: [c1.id],
    nextThreshold: 1,
    witnesses: [witnessObj(w[0]!, 0), witnessObj(w[1]!, 1), witnessObj(w[2]!, 2)],
    witnessThreshold: 2,
    devices: [device('carol-phone')],
    createdAt: T0,
  }),
  [[0, c0]],
) as KeyEvent;
const identity = icp.digest;
const s0 = applyKeyEvent(null, icp);

// The attacker has stolen c0 and adds a device. The owner rotates with c1 instead.
const attack = signKeyEvent(deviceChange(s0, { add: [device('mallory')], createdAt: T0 + 100 }), [[0, c0]]) as KeyEvent;
const benign = signKeyEvent(deviceChange(s0, { add: [device('carol-laptop')], createdAt: T0 + 100 }), [[0, c0]]) as KeyEvent;
const recover = signKeyEvent(
  rotation(s0, {
    keys: [c1.key],
    threshold: 1,
    next: [c2.id],
    nextThreshold: 1,
    witnesses: s0.witnesses,
    witnessThreshold: 2,
    createdAt: T0 + 200,
  }),
  [[0, c1]],
) as KeyEvent;

function witnesses(clock: { now: number }) {
  return w.slice(0, 3).map((s) => new Witness(s, () => clock.now));
}

test('a key event is accepted only with enough receipts from its witness set', () => {
  const r = w.map((s) => makeReceipt(s, icp, T0));
  assert.equal(resolveKel(identity, [{ event: icp, receipts: [r[0]] }]).states.length, 0);
  assert.equal(resolveKel(identity, [{ event: icp, receipts: [r[0]] }]).pending.length, 1);
  // A non-witness's receipt doesn't count, nor does a duplicate.
  assert.equal(resolveKel(identity, [{ event: icp, receipts: [r[0], r[0], r[3]] }]).states.length, 0);
  // Receipts for the same event can come from different relays.
  const resolved = resolveKel(identity, [
    { event: icp, receipts: [r[0]] },
    { event: icp, receipts: [r[2]] },
  ]);
  assert.equal(resolved.states.length, 1);
  // A forged receipt doesn't count.
  const forged = { ...r[1]!, sig: r[0]!.sig };
  assert.equal(resolveKel(identity, [{ event: icp, receipts: [r[0], forged] }]).states.length, 0);
});

test('witnesses receipt the first event only, and keep conflicts', () => {
  const clock = { now: T0 };
  const [a] = witnesses(clock);
  a!.witness(icp);
  const first = a!.witness(attack);
  assert.deepEqual(a!.witness(attack), first, 'witnessing again returns the same receipt');
  assert.throws(() => a!.witness(benign), /duplicity/);
  const entries = a!.entries(identity);
  assert.deepEqual(entries.map((e) => e.event.digest), [icp.digest, attack.digest, benign.digest]);
});

test('witnesses refuse events they are not witnesses for', () => {
  const outsider = new Witness(w[3]!, () => T0);
  assert.throws(() => outsider.witness(icp), /not-witness/);
  assert.throws(() => outsider.witness(attack), /kel-missing/);
});

test('recovery: a rotation supersedes stolen-key events within 72 hours', () => {
  const clock = { now: T0 };
  const ws = witnesses(clock);
  const kel: KelEntry[] = [];
  for (const ev of [icp, attack]) kel.push({ event: ev, receipts: ws.map((x) => x.witness(ev)) });

  clock.now = T0 + RECOVERY_WINDOW - 1;
  const receipts = ws.map((x) => x.witness(recover));
  kel.push({ event: recover, receipts });

  const resolved = resolveKel(identity, kel);
  assert.equal(resolved.disputedAt, undefined);
  assert.deepEqual(resolved.events.map((e) => e.digest), [icp.digest, recover.digest]);
  assert.equal(resolved.states.at(-1)!.devices.has(key('mldsa44', 'mallory').id), false);
});

test('recovery: too late after the window', () => {
  const clock = { now: T0 };
  const [a] = witnesses(clock);
  a!.witness(icp);
  a!.witness(attack);
  clock.now = T0 + RECOVERY_WINDOW + 1;
  assert.throws(() => a!.witness(recover), /duplicity/);
});

test('fork choice: two witnessed non-rotation branches dispute the identity', () => {
  // Colluding witnesses sign both branches.
  const one = witnesses({ now: T0 });
  const two = witnesses({ now: T0 });
  const kel: KelEntry[] = [
    { event: icp, receipts: one.map((x) => x.witness(icp)) },
    { event: attack, receipts: one.map((x) => x.witness(attack)) },
    { event: benign, receipts: two.map((x) => (x.witness(icp), x.witness(benign))) },
  ];
  const resolved = resolveKel(identity, kel);
  assert.equal(resolved.disputedAt, 1);
  assert.equal(resolved.states.length, 1);
});

test('rotation is receipted by its new witnesses', () => {
  const clock = { now: T0 };
  const ws = witnesses(clock);
  const icpReceipts = ws.map((x) => x.witness(icp));
  const newcomer = new Witness(w[3]!, () => clock.now);
  newcomer.ingest(icp, icpReceipts);

  const rot = signKeyEvent(
    rotation(s0, {
      keys: [c1.key],
      threshold: 1,
      next: [c2.id],
      nextThreshold: 1,
      witnesses: [witnessObj(w[3]!, 3)],
      witnessThreshold: 1,
      createdAt: T0 + 1,
    }),
    [[0, c1]],
  ) as KeyEvent;
  assert.throws(() => ws[0]!.witness(rot), /not-witness/);
  const r = newcomer.witness(rot);
  const resolved = resolveKel(identity, [
    { event: icp, receipts: icpReceipts },
    { event: rot, receipts: [r] },
  ]);
  assert.equal(resolved.states.length, 2);
  assert.equal(resolved.states[1]!.witnessThreshold, 1);
});

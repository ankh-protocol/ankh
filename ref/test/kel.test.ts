import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTEXT } from '../src/algs.ts';
import { digestOf } from '../src/codec.ts';
import {
  applyKeyEvent,
  deviceChange,
  inception,
  interaction,
  rotation,
  signKeyEvent,
  validateKel,
} from '../src/kel.ts';
import { device, key, simpleIdentity, T0 } from './helpers.ts';

test('inception: the identity is the digest, and devices are active', () => {
  const { icp, state } = simpleIdentity('alice');
  assert.equal(state.identity, icp.digest);
  assert.equal(state.identity, digestOf(icp as never, 'digest', 'sigs'));
  assert.equal(state.devices.size, 1);
  assert.ok(state.devices.has(key('mldsa44', 'phone').id));
});

test('key events reject tampering, unknown members and wrong contexts', () => {
  const { icp } = simpleIdentity('alice');
  assert.throws(() => applyKeyEvent(null, { ...icp, created_at: T0 + 1 }), /wrong digest/);
  assert.throws(() => applyKeyEvent(null, { ...icp, extra: 1 }), /unknown member/);

  // A valid signature, but in the event context instead of the key event context.
  const c0 = key('slh128s', 'alice/c0');
  const wrongContext = { ...icp, sigs: [{ i: 0, sig: c0.sign(icp.digest, CONTEXT.event) }] };
  assert.throws(() => applyKeyEvent(null, wrongContext), /bad signature/);
});

test('dev: add, retire, then mark compromised; never re-add', () => {
  const { icp, state: s0, c0 } = simpleIdentity('alice');
  const laptop = device('laptop');
  const phoneId = key('mldsa44', 'phone').id;
  const laptopId = key('mldsa44', 'laptop').id;

  const add = signKeyEvent(deviceChange(s0, { add: [laptop], createdAt: T0 + 10 }), [[0, c0]]);
  const s1 = applyKeyEvent(s0, add);
  assert.equal(s1.devices.size, 2);

  const retire = signKeyEvent(deviceChange(s1, { remove: [{ device: phoneId, reason: 'retired' }], createdAt: T0 + 20 }), [
    [0, c0],
  ]);
  const s2 = applyKeyEvent(s1, retire);
  assert.equal(s2.removed.get(phoneId)?.reason, 'retired');

  const compromise = signKeyEvent(
    deviceChange(s2, { remove: [{ device: phoneId, reason: 'compromised' }], createdAt: T0 + 30 }),
    [[0, c0]],
  );
  const s3 = applyKeyEvent(s2, compromise);
  assert.equal(s3.removed.get(phoneId)?.reason, 'compromised');

  const unCompromise = signKeyEvent(
    deviceChange(s3, { remove: [{ device: phoneId, reason: 'retired' }], createdAt: T0 + 40 }),
    [[0, c0]],
  );
  assert.throws(() => applyKeyEvent(s3, unCompromise), /not active/);

  const reAdd = signKeyEvent(deviceChange(s3, { add: [device('phone')], createdAt: T0 + 40 }), [[0, c0]]);
  assert.throws(() => applyKeyEvent(s3, reAdd), /already added/);

  assert.equal(validateKel([icp, add, retire, compromise]).at(-1)!.devices.has(laptopId), true);
});

test('chain rules: prev, seq and created_at', () => {
  const { state: s0, c0 } = simpleIdentity('alice');
  const ok = deviceChange(s0, { add: [device('laptop')], createdAt: T0 });
  assert.throws(() => applyKeyEvent(s0, signKeyEvent({ ...ok, seq: 2 }, [[0, c0]])), /wrong seq/);
  assert.throws(() => applyKeyEvent(s0, signKeyEvent({ ...ok, prev: '0'.repeat(64) }, [[0, c0]])), /prev/);
  assert.throws(() => applyKeyEvent(s0, signKeyEvent({ ...ok, created_at: T0 - 1 }, [[0, c0]])), /backwards/);
});

test('rot: needs the committed next key, not the current one', () => {
  const { state: s0, c0, c1 } = simpleIdentity('alice');
  const c2 = key('slh128s', 'alice/c2');

  const byCurrent = signKeyEvent(rotation(s0, { keys: [c0.key], threshold: 1, next: [c2.id], nextThreshold: 1, createdAt: T0 }), [
    [0, c0],
  ]);
  assert.throws(() => applyKeyEvent(s0, byCurrent), /committed next keys/);

  const rot = signKeyEvent(rotation(s0, { keys: [c1.key], threshold: 1, next: [c2.id], nextThreshold: 1, createdAt: T0 }), [
    [0, c1],
  ]);
  const s1 = applyKeyEvent(s0, rot);
  assert.deepEqual(s1.keys, [c1.key]);
  assert.equal(s1.devices.size, 1, 'devices survive rotation');

  // The old controller key no longer signs.
  const stale = signKeyEvent(interaction(s1, { anchors: [{ type: 'note', text: 'hi' }], createdAt: T0 }), [[0, c0]]);
  assert.throws(() => applyKeyEvent(s1, stale), /bad signature/);
});

test('rot with empty next abandons the identity', () => {
  const { state: s0, c1 } = simpleIdentity('alice');
  const rot = signKeyEvent(rotation(s0, { keys: [c1.key], threshold: 1, next: [], nextThreshold: 0, createdAt: T0 }), [[0, c1]]);
  const s1 = applyKeyEvent(s0, rot);
  assert.equal(s1.abandoned, true);
  const after = signKeyEvent(deviceChange(s1, { add: [device('laptop')], createdAt: T0 }), [[0, c1]]);
  assert.throws(() => applyKeyEvent(s1, after), /abandoned/);
});

test('thresholds: 2-of-3 controllers and partial pre-rotation', () => {
  const cur = [0, 1, 2].map((i) => key('slh128s', `bob/cur${i}`));
  const nxt = [0, 1, 2].map((i) => key('slh128s', `bob/next${i}`));
  const body = inception({
    keys: cur.map((k) => k.key),
    threshold: 2,
    next: nxt.map((k) => k.id),
    nextThreshold: 2,
    devices: [device('bob-phone')],
    createdAt: T0,
  });
  assert.throws(() => applyKeyEvent(null, signKeyEvent(body, [[0, cur[0]!]])), /not enough signatures/);
  const s0 = applyKeyEvent(null, signKeyEvent(body, [[0, cur[0]!], [2, cur[2]!]]));

  // Rotate with two of the three next keys, carrying the unrevealed third commitment over.
  const fresh = key('slh128s', 'bob/next3');
  const rot = rotation(s0, {
    keys: [nxt[0]!.key, nxt[1]!.key],
    threshold: 2,
    next: [nxt[2]!.id, fresh.id],
    nextThreshold: 1,
    createdAt: T0,
  });
  assert.throws(() => applyKeyEvent(s0, signKeyEvent(rot, [[0, nxt[0]!]])), /committed next keys/);
  const s1 = applyKeyEvent(s0, signKeyEvent(rot, [[0, nxt[0]!], [1, nxt[1]!]]));
  assert.equal(s1.threshold, 2);
  assert.deepEqual(s1.next, [nxt[2]!.id, fresh.id]);
});

test('ixn records checkpoints and keeps unknown anchors', () => {
  const { state: s0, c0 } = simpleIdentity('alice');
  const ixn = signKeyEvent(
    interaction(s0, {
      anchors: [{ type: 'checkpoint', blob: 'a'.repeat(64), count: 3 }, { type: 'future', x: [1, 2] }],
      createdAt: T0,
    }),
    [[0, c0]],
  );
  const s1 = applyKeyEvent(s0, ixn);
  assert.equal(s1.checkpoints.length, 1);
  assert.equal(s1.anchors.length, 2);
  const badCheckpoint = signKeyEvent(
    interaction(s0, { anchors: [{ type: 'checkpoint', blob: 'a'.repeat(64), count: 3, extra: true }], createdAt: T0 }),
    [[0, c0]],
  );
  assert.throws(() => applyKeyEvent(s0, badCheckpoint), /unknown member/);
});

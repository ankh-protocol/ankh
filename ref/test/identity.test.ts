import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTEXT } from '../src/algs.ts';
import { checkpointBlob, createRotation, type Event } from '../src/event.ts';
import { CLOSED, identityOf, resolveRotations } from '../src/identity.ts';
import { validateEvent } from '../src/validate.ts';
import { event, makeIdentity, T0 } from './helpers.ts';

const alice = makeIdentity('alice');

function rotate(
  who = alice,
  o: { n: number; prev?: Event; compromised?: boolean; checkpoints?: Array<{ hash: string; count: number }>; signing?: string; next?: string },
): Event {
  return createRotation({
    author: who.identity,
    rotationKey: who.rotationKey(o.n),
    signing: o.signing ?? who.signing(o.n).key,
    next: o.next ?? who.rotationKey(o.n + 1).id,
    createdAt: T0 + o.n * 1000,
    ...(o.prev ? { prev: o.prev.id } : { from: who.signing(0).id }),
    compromised: o.compromised,
    checkpoints: o.checkpoints,
  });
}

const reason = (v: ReturnType<typeof validateEvent>) => (v.valid ? '' : v.reason);
const code = (v: ReturnType<typeof validateEvent>) => (v.valid ? 'valid' : v.code);

test('the identity is a hash of the first signing key and the commitment', () => {
  assert.equal(alice.identity, identityOf(alice.signing(0).id, alice.rotationKey(1).id));
  assert.notEqual(alice.identity, identityOf(alice.signing(1).id, alice.rotationKey(1).id));
});

test('generation-0 events prove their author on their own', () => {
  const note = event(alice, { slot: 'a' });
  assert.deepEqual(validateEvent(note), { valid: true, generation: 0 });

  const bob = makeIdentity('bob');
  // Bob's key and commitment don't hash to Alice's identity.
  const forged = event(bob, { slot: 'a' });
  assert.equal(code(validateEvent({ ...forged, author: alice.identity })), 'invalid');
  // A wrong commitment changes the hash too (and the id).
  const wrongNext = { ...note, next: bob.next };
  assert.match(reason(validateEvent(wrongNext)), /wrong id|hash to the author/);
});

test('a first rotation reveals the committed key and installs a new signing key', () => {
  const r1 = rotate(alice, { n: 1 });
  const rot = resolveRotations(alice.identity, [r1]);
  assert.equal(rot.generations.length, 2);
  assert.equal(rot.generations[1]!.key, alice.signing(1).key);
  assert.equal(validateEvent(r1, rot).valid, true);

  const later = event(alice, { slot: 'b', generation: 1, rotation: r1.id });
  assert.deepEqual(validateEvent(later, rot), { valid: true, generation: 1 });
  const unresolved = validateEvent(later);
  assert.equal(code(unresolved), 'rotation-missing');
  assert.equal((unresolved as { unresolved: boolean }).unresolved, true);

  // Old-generation events stay valid: the key was retired, not compromised.
  assert.equal(validateEvent(event(alice, { slot: 'c' }), rot).valid, true);
});

test('only the committed rotation key can rotate', () => {
  // Signed by rotation key 2, whose digest isn't the identity's commitment.
  const wrongKey = createRotation({
    author: alice.identity,
    rotationKey: alice.rotationKey(2),
    signing: alice.signing(1).key,
    next: alice.rotationKey(3).id,
    createdAt: T0,
    from: alice.signing(0).id,
  });
  assert.equal(resolveRotations(alice.identity, [wrongKey]).generations.length, 0);
  assert.equal(code(validateEvent(wrongKey)), 'invalid');

  // Signed by the right key, but in the event context instead of the rotation context.
  const r1 = rotate(alice, { n: 1 });
  const wrongContext = { ...r1, sig: alice.rotationKey(1).sign(r1.id, CONTEXT.event) };
  assert.equal(code(validateEvent(wrongContext)), 'invalid');
});

test('rotations chain: each reveals the key the previous one committed to', () => {
  const r1 = rotate(alice, { n: 1 });
  const r2 = rotate(alice, { n: 2, prev: r1 });
  const rot = resolveRotations(alice.identity, [r2, r1, r1]); // any order, duplicates
  assert.equal(rot.generations.length, 3);
  assert.equal(rot.byId.get(r2.id)!.generation, 2);
  assert.equal(validateEvent(event(alice, { slot: 'x', generation: 2, rotation: r2.id }), rot).valid, true);
  // A generation-1 key used with the generation-2 rotation doesn't match.
  const mismatch = event(alice, { slot: 'y', generation: 1, rotation: r2.id });
  assert.match(reason(validateEvent(mismatch, rot)), /not the one/);
  // Without its predecessor, a later rotation can't be placed.
  assert.equal(code(validateEvent(r2)), 'rotation-missing');
});

test('compromised keys: only checkpointed events survive', () => {
  const kept = event(alice, { slot: 'mine', content: 'really mine' });
  const forged = event(alice, { slot: 'thief', content: 'backdated by a thief' });
  const cp = checkpointBlob([kept.id]);
  const r1 = rotate(alice, { n: 1, compromised: true, checkpoints: [{ hash: cp.hash, count: cp.count }] });
  const rot = resolveRotations(alice.identity, [r1]);
  const blobs = (h: string) => (h === cp.hash ? cp.blob : undefined);
  assert.equal(validateEvent(kept, rot, blobs).valid, true);
  assert.equal(code(validateEvent(forged, rot, blobs)), 'key-revoked');
  assert.equal(code(validateEvent(kept, rot)), 'key-revoked', 'without the blob it cannot be shown');
  // A verifier who never fetched the rotations accepts the forgery: the documented gap.
  assert.equal(validateEvent(forged).valid, true);

  // Marking a key compromised while keeping it is contradictory.
  const keepsKey = rotate(alice, { n: 1, compromised: true, signing: alice.signing(0).key });
  assert.equal(resolveRotations(alice.identity, [keepsKey]).generations.length, 0);
});

test('a fork disputes the identity from that generation on', () => {
  const r1 = rotate(alice, { n: 1 });
  const r1b = rotate(alice, { n: 1, signing: makeIdentity('mallory').signing(0).key });
  const r2 = rotate(alice, { n: 2, prev: r1 });
  const rot = resolveRotations(alice.identity, [r1, r1b, r2]);
  assert.equal(rot.disputedAt, 1);
  assert.equal(validateEvent(event(alice, { slot: 'old' }), rot).valid, true, 'generation 0 is unaffected');
  assert.equal(code(validateEvent(event(alice, { slot: 'n1', generation: 1, rotation: r1.id }), rot)), 'disputed');
  assert.equal(code(validateEvent(event(alice, { slot: 'n2', generation: 2, rotation: r2.id }), rot)), 'disputed');
});

test('a rotation can close the identity', () => {
  const r1 = rotate(alice, { n: 1, next: CLOSED });
  const rot = resolveRotations(alice.identity, [r1]);
  assert.equal(rot.closed, true);
});

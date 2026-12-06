import assert from 'node:assert/strict';
import { test } from 'node:test';
import { b64u, utf8 } from '../src/codec.ts';
import { applyKeyEvent, interaction, signKeyEvent, type State } from '../src/kel.ts';
import { chooseMigration, createClaim, migrationsOf, verifyNostrEvent, type VerifyOts } from '../src/nostr.ts';
import { seed, simpleIdentity, T0 } from './helpers.ts';

const nsec = seed('nostr/grace', 32);

// A stand-in for OpenTimestamps: the "proof" is `<height>:<digest>`.
const fakeOts = (height: number, digest: string) => b64u.encode(utf8(`${height}:${digest}`));
const verifyOts: VerifyOts = (proof, digest) => {
  const [h, d] = new TextDecoder().decode(proof).split(':');
  return d === digest ? Number(h) : null;
};

function migrated(name: string, height: number, claimFor?: string): State {
  const { state, c0 } = simpleIdentity(name);
  const claim = createClaim(nsec, claimFor ?? state.identity, T0 / 1000, 'moving to Ankh');
  const ixn = signKeyEvent(
    interaction(state, { anchors: [{ type: 'nostr', claim: { ...claim }, ots: fakeOts(height, claim.id) }], createdAt: T0 }),
    [[0, c0]],
  );
  return applyKeyEvent(state, ixn);
}

test('claims are BIP-340 signed Nostr events', () => {
  const claim = createClaim(nsec, 'ab'.repeat(32), T0 / 1000);
  assert.equal(verifyNostrEvent(claim).kind, 1776);
  assert.throws(() => verifyNostrEvent({ ...claim, content: 'x' }), /wrong Nostr event id/);
});

test('a timestamped claim anchored in the KEL proves a migration', () => {
  const s = migrated('grace', 900_000);
  const [m] = migrationsOf(s, verifyOts, 950_000);
  assert.equal(m?.identity, s.identity);
  assert.equal(migrationsOf(s, verifyOts, 899_999).length, 0, 'after the cutoff it does not count');
});

test('a claim naming another identity does not count', () => {
  const s = migrated('grace-other', 900_000, 'cd'.repeat(32));
  assert.equal(migrationsOf(s, verifyOts).length, 0);
});

test('the earliest claim wins; a tie is disputed', () => {
  const a = migrated('grace-a', 900_000);
  const b = migrated('grace-b', 900_100);
  const c = migrated('grace-c', 900_000);
  const pubkey = migrationsOf(a, verifyOts)[0]!.pubkey;
  const all = [a, b].flatMap((s) => migrationsOf(s, verifyOts));
  assert.equal(chooseMigration(pubkey, all), a.identity);
  assert.equal(chooseMigration(pubkey, [...all, ...migrationsOf(c, verifyOts)]), 'disputed');
  assert.equal(chooseMigration('00'.repeat(32), all), null);
});

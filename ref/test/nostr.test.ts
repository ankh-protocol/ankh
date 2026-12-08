import assert from 'node:assert/strict';
import { test } from 'node:test';
import { b64u, utf8 } from '../src/codec.ts';
import { chooseMigration, createClaim, migrationOf, verifyNostrEvent, type Migration, type VerifyOts } from '../src/nostr.ts';
import { event, makeIdentity, seed, T0 } from './helpers.ts';

const nsec = seed('nostr/grace', 32);

// A stand-in for OpenTimestamps: the "proof" is `<height>:<digest>`.
const fakeOts = (height: number, digest: string) => b64u.encode(utf8(`${height}:${digest}`));
const verifyOts: VerifyOts = (proof, digest) => {
  const [h, d] = new TextDecoder().decode(proof).split(':');
  return d === digest ? Number(h) : null;
};

function link(name: string, height: number, claimFor?: string) {
  const who = makeIdentity(name);
  const claim = createClaim(nsec, claimFor ?? who.identity, T0 / 1000, 'moving to Ankh');
  return event(who, {
    kind: 'nostr-link',
    slot: claim.pubkey,
    tags: [['claim', JSON.stringify(claim)], ['ots', fakeOts(height, claim.id)]],
  });
}

test('claims are BIP-340 signed Nostr events', () => {
  const claim = createClaim(nsec, 'ab'.repeat(32), T0 / 1000);
  assert.equal(verifyNostrEvent(claim).kind, 1776);
  assert.throws(() => verifyNostrEvent({ ...claim, content: 'x' }), /wrong Nostr event id/);
});

test('a timestamped claim plus a nostr-link event proves a migration', () => {
  const l = link('grace', 900_000);
  assert.equal(migrationOf(l, verifyOts, 950_000)?.identity, l.author);
  assert.equal(migrationOf(l, verifyOts, 899_999), null, 'after the cutoff it does not count');
});

test('a claim naming another identity does not count', () => {
  assert.equal(migrationOf(link('grace-other', 900_000, 'cd'.repeat(32)), verifyOts), null);
});

test('the earliest claim wins; a tie is disputed', () => {
  const [a, b, c] = [link('grace-a', 900_000), link('grace-b', 900_100), link('grace-c', 900_000)].map(
    (l) => migrationOf(l, verifyOts) as Migration,
  );
  assert.equal(chooseMigration(a!.pubkey, [a!, b!]), a!.identity);
  assert.equal(chooseMigration(a!.pubkey, [a!, b!, c!]), 'disputed');
  assert.equal(chooseMigration('00'.repeat(32), [a!, b!]), null);
});

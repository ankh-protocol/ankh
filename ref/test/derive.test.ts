// Secrets from the derivation key: apps' (13 §3.5) and the default Nostr key (13 §6.3).

import assert from 'node:assert/strict';
import { hkdfSync } from 'node:crypto';
import { test } from 'node:test';
import { hex } from '../src/codec.ts';
import { derivationKey, deriveSecret, keySeeds, nostrKeyPair } from '../src/derive.ts';
import { seed } from './helpers.ts';

const dk = derivationKey(seed('derive/ivy', 24));
const derive = (namespace: string, info: unknown) => hex(deriveSecret(dk, namespace, info));

test('a derived secret is stable, and differs by identity, client and info', () => {
  const s = derive('https://app.example', 'settings');
  assert.equal(derive('https://app.example', 'settings'), s);
  assert.notEqual(derive('https://other.example', 'settings'), s);
  assert.notEqual(derive('https://app.example', 'drafts'), s);
  assert.notEqual(hex(deriveSecret(derivationKey(seed('derive/jon', 24)), 'https://app.example', 'settings')), s);
});

test('info is 1 to 256 characters with no NUL, so it can\'t reach into the namespace', () => {
  derive('https://app.example', '🦀'.repeat(256));
  for (const info of [undefined, 1, '', 'x'.repeat(257), 'a\0b', '\ud800']) assert.throws(() => derive('https://app.example', info), /invalid: info/);
});

test('the Nostr key is stable, one per identity, and no client can derive it', () => {
  const { secretKey, publicKey } = nostrKeyPair(dk);
  assert.match(publicKey, /^[0-9a-f]{64}$/);
  assert.equal(nostrKeyPair(dk).publicKey, publicKey);
  assert.notEqual(nostrKeyPair(derivationKey(seed('derive/jon', 24))).publicKey, publicKey);
  for (const [namespace, info] of [['', 'ankh/v1/nostr'], ['ankh/v1/nostr', 'nostr'], ['https://app.example', 'ankh/v1/nostr']] as const) {
    assert.notEqual(derive(namespace, info), hex(secretKey));
  }
});

test('an identity\'s keys are made from its seed, each from a label of its own with its number in decimal (01 §10)', () => {
  const s = seed('derive/ivy', 24);
  const hkdfOf = (info: string, length: number) => hex(new Uint8Array(hkdfSync('sha256', s, '', info, length)));
  assert.equal(hex(keySeeds.root(s)), hkdfOf('ankh/v1/root', 48));
  assert.equal(hex(keySeeds.encryption(s, 0)), hkdfOf('ankh/v1/encryption/0', 64));
  assert.equal(hex(keySeeds.encryption(s, 12)), hkdfOf('ankh/v1/encryption/12', 64));
});

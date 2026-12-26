// Secrets from the derivation key: apps' (12 §3.5) and the default Nostr key (12 §6.3).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hex } from '../src/codec.ts';
import { derivationKey, deriveSecret, nostrKeyPair } from '../src/derive.ts';
import { seed } from './helpers.ts';

const dk = derivationKey(seed('derive/ivy', 32));
const derive = (namespace: string, info: unknown) => hex(deriveSecret(dk, namespace, info));

test('a derived secret is stable, and differs by identity, client and info', () => {
  const s = derive('https://app.example', 'settings');
  assert.equal(derive('https://app.example', 'settings'), s);
  assert.notEqual(derive('https://other.example', 'settings'), s);
  assert.notEqual(derive('https://app.example', 'drafts'), s);
  assert.notEqual(hex(deriveSecret(derivationKey(seed('derive/jon', 32)), 'https://app.example', 'settings')), s);
});

test('info is 1 to 256 characters with no NUL, so it can\'t reach into the namespace', () => {
  derive('https://app.example', '🦀'.repeat(256));
  for (const info of [undefined, 1, '', 'x'.repeat(257), 'a\0b', '\ud800']) assert.throws(() => derive('https://app.example', info), /invalid: info/);
});

test('the Nostr key is stable, one per identity, and no client can derive it', () => {
  const { secretKey, publicKey } = nostrKeyPair(dk);
  assert.match(publicKey, /^[0-9a-f]{64}$/);
  assert.equal(nostrKeyPair(dk).publicKey, publicKey);
  assert.notEqual(nostrKeyPair(derivationKey(seed('derive/jon', 32))).publicKey, publicKey);
  for (const [namespace, info] of [['', 'ankh/v1/nostr'], ['ankh/v1/nostr', 'nostr'], ['https://app.example', 'ankh/v1/nostr']] as const) {
    assert.notEqual(derive(namespace, info), hex(secretKey));
  }
});

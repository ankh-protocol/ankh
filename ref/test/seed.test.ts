// An identity's seed as text (01 §10.1).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatSecret, newSeed, parseSecret } from '../src/seed.ts';

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const random = (n: number) => Math.floor(Math.random() * n);

test('a secret is read as it was written, however it was typed, and no other is', () => {
  for (let round = 0; round < 50; round++) {
    const seed = newSeed();
    const text = formatSecret(seed);
    assert.match(text, /^ankh-secret:[\w-]{36}$/);
    assert.deepEqual(parseSecret(text), seed);
    assert.deepEqual(parseSecret(` ${text.slice('ankh-secret:'.length).replace(/.{6}/g, '$& ')}\n`), seed);
    const at = text.length - 1 - random(36);
    const other = BASE64URL[(BASE64URL.indexOf(text[at]!) + 1 + random(63)) % 64];
    assert.throws(() => parseSecret(text.slice(0, at) + other + text.slice(at + 1)), /invalid: secret/);
  }
  const text = formatSecret(newSeed());
  for (const s of ['', 'ankh-secret:', text.slice(0, -1), `${text}A`, text.replace('ankh-secret', 'ankh+secret')]) assert.throws(() => parseSecret(s), /invalid: secret/);
});

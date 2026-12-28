// HashWX, which work is done with (02 §7).

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { checkHashWX, compileHashWX, interpretHashWX, makeHashWX } from '../src/hashwx.ts';

/** A seed of 32 bytes: some text, then zeros. */
const seed = (s: string) => Uint8Array.from({ ...Buffer.from(s), length: 32 }, (b) => b ?? 0);

test('HashWX gives what its specification says (Appendix F), interpreted and compiled', () => {
  const one = makeHashWX(seed('This is a test seed for hashwx'));
  const two = makeHashWX(seed('Lorem ipsum dolor sit amet'));
  for (const [f, nonce, hash] of [
    [one, 0n, 0x973684176f8ee362n],
    [one, 123456n, 0x401983bb07d69b07n],
    [two, 123456n, 0x4af38d834a9a8d3dn],
    [two, 987654321123456789n, 0x6a8a5514432e17a3n],
  ] as const) {
    assert.equal(interpretHashWX(f, nonce), hash);
    assert.equal(compileHashWX(f).hash(nonce), hash);
  }
});

test('the interpreter, the compiler and the checker agree on many functions', () => {
  for (let i = 0; i < 200; i++) {
    const of = new Uint8Array(createHash('sha256').update(String(i)).digest());
    const f = makeHashWX(of);
    const compiled = compileHashWX(f);
    for (const nonce of [BigInt(i), (1n << 64n) - 1n - BigInt(i)]) {
      const hash = interpretHashWX(f, nonce);
      assert.equal(compiled.hash(nonce), hash);
      assert.equal(checkHashWX(of, nonce), hash);
    }
  }
});

test('find gives the first nonce with the bits asked, or the end', () => {
  const f = compileHashWX(makeHashWX(seed('find')));
  const zeros = (n: bigint) => 64 - (f.hash(n) === 0n ? 0 : f.hash(n).toString(2).length);
  let first = 100n;
  while (zeros(first) < 7) first++;
  assert.equal(f.find(100n, 100_000n, 7), first);
  assert.equal(f.find(100n, first, 7), first);
  assert.equal(f.find(5n, 5n, 0), 5n);
  assert.throws(() => makeHashWX(new Uint8Array(31)), /32 bytes/);
});

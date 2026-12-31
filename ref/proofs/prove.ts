// Proves the laws of a model in CleverLang, and that the model agrees with the
// code on examples, which a test gives as closed laws of the same model.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A model, such as `./version.clvr`, as a test names it: `new URL('./version.clvr', import.meta.url)`. */
export function prove(model: URL, examples: Iterable<string>): void {
  const claims = [...examples];
  assert.ok(claims.length > 0, 'a model is compared with the code');
  const laws = claims.map((claim, i) => `law example_${i}(): {\n${claim}\n}\n  proof by decide`);
  const dir = mkdtempSync(join(tmpdir(), 'ankh-proofs-'));
  try {
    writeFileSync(join(dir, 'model.clvr'), [readFileSync(model, 'utf8'), ...laws].join('\n\n'));
    let out = '';
    try {
      execFileSync(process.env.CLEVER ?? 'clever', ['prove', 'model.clvr', '-o', 'proofs.json'], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
    } catch (e) {
      const failed = e as { code?: string; stdout?: string; stderr?: string };
      if (failed.code === 'ENOENT') throw e;
      out = `${failed.stdout ?? ''}${failed.stderr ?? ''}`.split('\n').filter((l) => !l.startsWith('proven')).join('\n');
      assert.fail(out);
    }
    // It also succeeds for a law that has no proof, so each needs the kernel's word.
    const found = (JSON.parse(readFileSync(join(dir, 'proofs.json'), 'utf8')) as { laws: { name: string; status: string }[] }).laws;
    for (const law of found) assert.equal(law.status, 'proven (clever kernel)', law.name);
    assert.equal(found.filter((l) => l.name.startsWith('example_')).length, claims.length);
    assert.ok(found.length > claims.length, 'the model has laws of its own');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A list of the model's: `None`, and what each adds to those before it. */
export const list = <T>(none: string, all: readonly T[], add: (before: string, x: T) => string): string => all.reduce(add, none);

export const u64 = (n: number | bigint) => `${n}u64`;
export const u128 = (n: number | bigint) => `${n}u128`;

/** Distinct numbers for strings, from 1 on. */
export function labels(): (s: string) => string {
  const known = new Map<string, number>();
  return (s) => {
    if (!known.has(s)) known.set(s, known.size + 1);
    return u64(known.get(s)!);
  };
}

/** The place of each in order, from 1 on. */
export function places(sorted: readonly string[]): (s: string) => number {
  const known = new Map(sorted.map((s, i) => [s, i + 1]));
  return (s) => known.get(s) ?? assert.fail(`${s} has no place`);
}

/** Numbers that look random, and are the same each time. */
export function random(seed: number) {
  let x = seed;
  const below = (n: number) => {
    x = (Math.imul(x, 1_103_515_245) + 12_345) >>> 0;
    return (x >>> 8) % n;
  };
  const shuffled = <T>(all: readonly T[]): T[] => {
    const out = [...all];
    for (let i = out.length - 1; i > 0; i--) {
      const j = below(i + 1);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };
  return { below, shuffled };
}

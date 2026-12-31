// The reference implementation, off the page's own thread: a root's signature
// takes seconds. What it does with accounts is in accounts/ops.ts.

import { canonical, cidOf } from '../../../ref/src/codec.ts';
import { ALL_DEFINITIONS, checkDefinition, type Definition, kindOf, kinds } from '../../../ref/src/kinds.ts';
import { sizeOf } from '../../../ref/src/record.ts';
import { validateRecord } from '../../../ref/src/validate.ts';
import { accountOps } from './accounts/ops';

const list = (x: unknown): unknown[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);

export interface Verdict {
  state: 'valid' | 'invalid' | 'unresolved';
  /** What it's a record of, if that's a kind this repository defines. */
  kind?: string;
  /** Who signed it, or why not. */
  why: string;
  bytes?: number;
}

const ops = {
  ...accountOps,
  /** Whether a record is valid, with whatever key records and definitions there are to check it with. */
  check(record: unknown, keyRecords?: unknown, definitions?: unknown): Verdict {
    const lookup = kinds(...(list(definitions) as Definition[]));
    const v = validateRecord(record, list(keyRecords), (k) => lookup(k));
    const id = (record as { kind?: string } | null)?.kind;
    const kind = Object.entries(ALL_DEFINITIONS).find(([, d]) => kindOf(d) === id)?.[0];
    let bytes: number | undefined;
    try {
      bytes = sizeOf(record as object);
    } catch {}
    if (!v.valid) return { state: v.unresolved ? 'unresolved' : 'invalid', kind, why: v.reason.replace(/^(invalid|unsupported): /, ''), bytes };
    const by = v.signer === 'root' ? 'Signed by its author’s root.' : v.signer === 'nobody' ? 'By nobody, so nothing signs it.' : 'by' in v && v.by ? `Signed by ${v.by}, whom its author lets sign it.` : 'Signed by a key its author issued.';
    const ended = 'ended' in v && v.ended ? ' The grant that lets them has ended, so take this only if you had it before.' : '';
    const revoked = 'revoked' in v && v.revoked ? ' That key has since been revoked, so take this only if you had it before.' : '';
    return { state: 'valid', kind, why: by + revoked + ended, bytes };
  },
  /** A definition's kind, whether it's a valid one, and what it hashes. */
  kind(definition: unknown): { id: string; canonical: string; known?: string; error?: string; indexes?: string[] } {
    const id = cidOf(definition as Record<string, unknown>);
    const known = Object.entries(ALL_DEFINITIONS).find(([, d]) => kindOf(d) === id)?.[0];
    const text = canonical(definition);
    try {
      const paths = checkDefinition(definition);
      return { id, canonical: text, known, indexes: [...paths].map(([path, modes]) => `${path} (${modes.join(', ')})`) };
    } catch (e) {
      return { id, canonical: text, error: (e as Error).message };
    }
  },
};

export type Ops = typeof ops;

addEventListener('message', async ({ data: { id, op, args } }: MessageEvent<{ id: number; op: keyof Ops; args: unknown[] }>) => {
  try {
    postMessage({ id, result: await (ops[op] as (...a: unknown[]) => unknown)(...args) });
  } catch (e) {
    postMessage({ id, error: e instanceof Error ? e.message : String(e) });
  }
});

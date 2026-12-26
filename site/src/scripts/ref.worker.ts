// The reference implementation, off the page's own thread: a root's signature
// takes seconds. Secret keys stay here, and are gone when the page is closed.

import { type RootSigner, type Signer, signer } from '../../../ref/src/algs.ts';
import { AnkhError, b32, byteLength, canonical, cidOf } from '../../../ref/src/codec.ts';
import { ALL_DEFINITIONS, checkDefinition, type Definition, kindOf, kinds, POST_KIND } from '../../../ref/src/kinds.ts';
import { type AnkhRecord, createKeyRecord, createRecord } from '../../../ref/src/record.ts';
import { validateRecord } from '../../../ref/src/validate.ts';

let root: RootSigner | undefined;
let phone: Signer | undefined;

const now = () => new Date().toISOString();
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
  /** A new identity and a key it issues. */
  identity(name: string): { identity: string; keyRecord: AnkhRecord } {
    root = signer('slh128s');
    phone = signer('falcon512');
    return { identity: root.identity, keyRecord: createKeyRecord({ root, key: phone.key, updated: now(), name }) };
  },
  /** A post by that identity, signed with that key. */
  post(content: string): AnkhRecord {
    if (!root || !phone) throw new Error('no identity yet');
    const time = now();
    const slot = b32.encode(crypto.getRandomValues(new Uint8Array(10))).slice(0, 13);
    return createRecord({ author: root.identity, signer: phone, kind: POST_KIND, published: time, updated: time, slot, body: { content } });
  },
  /** Whether a record is valid, with whatever key records and definitions there are to check it with. */
  check(record: unknown, keyRecords?: unknown, definitions?: unknown): Verdict {
    const lookup = kinds(...(list(definitions) as Definition[]));
    const v = validateRecord(record, list(keyRecords), (k) => lookup(k));
    const id = (record as { kind?: string } | null)?.kind;
    const kind = Object.entries(ALL_DEFINITIONS).find(([, d]) => kindOf(d) === id)?.[0];
    let bytes: number | undefined;
    try {
      bytes = byteLength(record);
    } catch {}
    if (!v.valid) return { state: v.unresolved ? 'unresolved' : 'invalid', kind, why: v.reason.replace(/^(invalid|unsupported): /, ''), bytes };
    const by = v.signer === 'root' ? 'Signed by its author’s root.' : v.signer === 'nobody' ? 'By nobody, so nothing signs it.' : 'Signed by a key its author issued.';
    const revoked = 'revoked' in v && v.revoked ? ' That key has since been revoked, so take this only if you had it before.' : '';
    return { state: 'valid', kind, why: by + revoked, bytes };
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

addEventListener('message', ({ data: { id, op, args } }: MessageEvent<{ id: number; op: keyof Ops; args: unknown[] }>) => {
  try {
    postMessage({ id, result: (ops[op] as (...a: unknown[]) => unknown)(...args) });
  } catch (e) {
    postMessage({ id, error: e instanceof AnkhError || e instanceof Error ? e.message : String(e) });
  }
});

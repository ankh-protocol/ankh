// The reference implementation, off the page's own thread: a root's signature
// takes seconds. Secret keys stay here, and are gone when the page is closed.

import { type RootSigner, type Signer, signer } from '../../../ref/src/algs.ts';
import { AnkhError, b32, b64u, byteLength, canonical, cidOf } from '../../../ref/src/codec.ts';
import { ALL_DEFINITIONS, checkDefinition, type Definition, kindOf, kinds, POST_KIND } from '../../../ref/src/kinds.ts';
import { checkVapid, createPushTarget, decryptPush, encryptPush, pushMessage, registrationId, vapidHeader, vapidPublicKey } from '../../../ref/src/push.ts';
import { type AnkhRecord, createKeyRecord, createRecord } from '../../../ref/src/record.ts';
import { validateRecord } from '../../../ref/src/validate.ts';

let root: RootSigner | undefined;
let phone: Signer | undefined;
/** Who's in the simulation of a push, and the target of its app. */
let cast: { heidi: RootSigner; key: Signer; keyRecord: AnkhRecord; ivy: string } | undefined;
let target: ReturnType<typeof createPushTarget> | undefined;

const now = () => new Date().toISOString();
/** A long name's ends. */
const ends = (s: string) => `${s.slice(0, 10)}…${s.slice(-6)}`;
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
  /** A new target at a push service, and what there is to see of it. */
  pushTarget(base: string): { url: string; id: string; vapid: string } {
    const url = base + b64u.encode(crypto.getRandomValues(new Uint8Array(12)));
    target = createPushTarget(url);
    return { url, id: ends(registrationId(url)), vapid: ends(vapidPublicKey(target.target.vapid)) };
  },
  /** A post that mentions someone, all the way: signed, sealed, let in by the push service, opened, and checked. */
  push(content: string): { record: string; sealed: string; size: string; opened: string; valid: string } {
    if (!target) throw new Error('no target yet');
    if (!cast) {
      const [heidi, key] = [signer('slh128s'), signer('falcon512')];
      cast = { heidi, key, keyRecord: createKeyRecord({ root: heidi, key: key.key, updated: now() }), ivy: signer('slh128s').identity };
    }
    const relay = 'https://relay.example.com';
    const time = now();
    const slot = b32.encode(crypto.getRandomValues(new Uint8Array(10))).slice(0, 13);
    const record = createRecord({ author: cast.heidi.identity, signer: cast.key, kind: POST_KIND, published: time, updated: time, slot, body: { content, mentions: [cast.ivy] } });
    const body = encryptPush(target.target, pushMessage(relay, cast.ivy, ['mentions'], record));
    const by = checkVapid(vapidHeader(target.target, relay, Date.now()), new URL(target.target.url).origin, Date.now());
    if (by !== vapidPublicKey(target.target.vapid)) throw new Error('the push service refuses it');
    const opened = decryptPush(target.own, body).record;
    const v = validateRecord(opened, [cast.keyRecord]);
    return {
      record: byteLength(record).toLocaleString('en'),
      sealed: `${b64u.encode(body).slice(0, 28)}…`,
      size: body.length.toLocaleString('en'),
      opened: String(opened?.body?.content),
      valid: v.valid ? 'yes, the signature is good' : `no, ${v.reason}`,
    };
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

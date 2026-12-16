import { kemKeyPair, SEED_LENGTH, signer, type RootSigner, type Signer } from '../src/algs.ts';
import { concat, H, timestamp, utf8 } from '../src/codec.ts';
import { createEvent, createKeyEvent, type Body, type Event, type Index, type Revocation, type ScopeRule } from '../src/event.ts';

/** Deterministic bytes from a label. */
export function seed(label: string, length: number): Uint8Array {
  const parts: Uint8Array[] = [];
  for (let i = 0; parts.length * 32 < length; i++) parts.push(H(utf8(`${label}:${i}`)));
  return concat(...parts).slice(0, length);
}

const roots = new Map<string, RootSigner>();
const keys = new Map<string, Signer>();

/** A deterministic root key, cached. */
export function root(label: string): RootSigner {
  const k = `slh128s/${label}`;
  if (!roots.has(k)) roots.set(k, signer('slh128s', seed(k, SEED_LENGTH.slh128s), { deterministic: true }));
  return roots.get(k)!;
}

/** A deterministic falcon512 signing key, cached because Falcon key generation is slow. */
export function key(label: string): Signer {
  const k = `falcon512/${label}`;
  if (!keys.has(k)) keys.set(k, signer('falcon512', seed(k, SEED_LENGTH.falcon512), { deterministic: true }));
  return keys.get(k)!;
}

export function kem(label: string) {
  return kemKeyPair(seed(`mlkem768/${label}`, 64));
}

export const T0 = 1_765_065_600_000; // 2025-12-07T00:00:00.000Z, in milliseconds

/** The timestamp `ms` milliseconds after T0. */
export function at(ms = 0): string {
  return timestamp(T0 + ms);
}

const keyEvents = new Map<string, Event>();

/** The versions a test event replaces, as `prev`: one, or several for a merge. */
function prevOf(prev: Event | Event[] | undefined): string[] | undefined {
  if (prev === undefined) return undefined;
  return (Array.isArray(prev) ? prev : [prev]).map((p) => p.id);
}

/** A later version's `published`: the earliest of the versions it replaces. */
function publishedOf(prev: Event | Event[] | undefined): string | undefined {
  if (prev === undefined) return undefined;
  return (Array.isArray(prev) ? prev : [prev]).map((p) => p.published).sort()[0];
}

/**
 * A test identity: a root with label `<name>/root` and signing keys with labels
 * `<name>/key/<n>` (02 §5). Key events are cached, because SLH-DSA signing is slow.
 */
export function makeIdentity(name: string) {
  const r = root(`${name}/root`);
  const signing = (n: number) => key(`${name}/key/${n}`);
  /** The key event issuing signing key n, or a later version of it. `until` is in ms after T0. */
  const issue = (
    n: number,
    o: { at?: number; prev?: Event | Event[]; revoked?: Revocation; endorsed?: Event[]; until?: number; name?: string; scope?: ScopeRule[] } = {},
  ) => {
    const cacheKey = JSON.stringify([name, n, o.at, prevOf(o.prev), o.revoked, o.endorsed?.map((e) => e.id), o.until, o.name, o.scope]);
    if (!keyEvents.has(cacheKey)) {
      keyEvents.set(
        cacheKey,
        createKeyEvent({
          root: r,
          key: signing(n).key,
          published: publishedOf(o.prev),
          updated: at(o.at),
          prev: prevOf(o.prev),
          revoked: o.revoked,
          endorsed: o.endorsed?.map((e) => e.id),
          until: o.until === undefined ? undefined : at(o.until),
          name: o.name,
          scope: o.scope,
        }),
      );
    }
    return keyEvents.get(cacheKey)!;
  };
  return { name, identity: r.identity, root: r, signing, issue };
}

export type TestIdentity = ReturnType<typeof makeIdentity>;

/**
 * An event signed with signing key `n` (default 0). `at` is when it's made, in
 * ms after T0. A later version passes the version it replaces as `prev` (or
 * the versions, for a merge), and keeps their `published`.
 */
export function event(
  who: TestIdentity,
  o: { kind?: string; slot: string; at?: number; prev?: Event | Event[]; body?: Body; index?: Index; expires?: number; n?: number },
): Event {
  return createEvent({
    author: who.identity,
    signer: who.signing(o.n ?? 0),
    published: publishedOf(o.prev),
    updated: at(o.at),
    kind: o.kind ?? 'post',
    slot: o.slot,
    prev: prevOf(o.prev),
    expires: o.expires === undefined ? undefined : at(o.expires),
    body: o.body,
    index: o.index,
  });
}

/** A post's body. */
export function text(content: string, more: Body = {}): Body {
  return { content, ...more };
}

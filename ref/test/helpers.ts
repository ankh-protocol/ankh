import { kemKeyPair, SEED_LENGTH, signer, type SigAlg, type Signer } from '../src/algs.ts';
import { concat, H, utf8 } from '../src/codec.ts';
import { createEvent, type Event } from '../src/event.ts';
import { identityOf } from '../src/identity.ts';

/** Deterministic bytes from a label. */
export function seed(label: string, length: number): Uint8Array {
  const parts: Uint8Array[] = [];
  for (let i = 0; parts.length * 32 < length; i++) parts.push(H(utf8(`${label}:${i}`)));
  return concat(...parts).slice(0, length);
}

const cache = new Map<string, Signer>();

/** A deterministic signer, cached because SLH-DSA key generation is slow. */
export function key(alg: SigAlg, label: string): Signer {
  const k = `${alg}/${label}`;
  if (!cache.has(k)) cache.set(k, signer(alg, seed(k, SEED_LENGTH[alg]), { deterministic: true }));
  return cache.get(k)!;
}

export function kem(label: string) {
  return kemKeyPair(seed(`mlkem768/${label}`, 64));
}

export const T0 = 1_765_065_600_000; // 2025-12-07T00:00:00Z, in milliseconds

/**
 * A test identity whose keys come from labels: signing key n and rotation key n
 * (02 §5). Tests use `slh128f` for speed; vectors use `slh128s`.
 */
export function makeIdentity(name: string, alg: 'slh128s' | 'slh128f' = 'slh128f') {
  const signing = (n: number) => key(alg, `${name}/signing/${n}`);
  const rotationKey = (n: number) => key('slh256s', `${name}/rotation/${n}`);
  const identity = identityOf(signing(0).id, rotationKey(1).id);
  return { name, identity, signing, rotationKey, next: rotationKey(1).id };
}

export type TestIdentity = ReturnType<typeof makeIdentity>;

/** An event in generation 0 (with `next`), or in a later one (with `rotation`). */
export function event(
  who: TestIdentity,
  o: { kind?: string; slot: string; at?: number; prev?: string; tags?: string[][]; content?: string; expires?: number; generation?: number; rotation?: string },
): Event {
  const generation = o.generation ?? 0;
  return createEvent({
    author: who.identity,
    signer: who.signing(generation),
    ...(generation === 0 ? { next: who.next } : { rotation: o.rotation }),
    createdAt: T0 + (o.at ?? 0),
    kind: o.kind ?? 'note',
    slot: o.slot,
    prev: o.prev,
    expires: o.expires,
    tags: o.tags,
    content: o.content ?? '',
  });
}

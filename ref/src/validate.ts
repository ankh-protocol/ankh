// 04 §2: validating an event against its author.

import { CONTEXT, keyDigest, verify } from './algs.ts';
import { checkEvent, checkpointContains, type Event } from './event.ts';
import { identityOf, resolveRotations, type Rotations } from './identity.ts';

export type Validity =
  | { valid: true; generation: number }
  | { valid: false; unresolved?: boolean; code: string; reason: string };

/**
 * Validate an event (04 §2). `rotations` is the author's resolved rotations, if
 * known; events in generation 0 check out without them, but only they reveal a
 * later compromise. `blob` fetches checkpoint blobs by hash (from Blossom).
 */
export function validateEvent(
  input: unknown,
  rotations?: Rotations,
  blob: (hash: string) => Uint8Array | undefined = () => undefined,
): Validity {
  const no = (code: string, reason: string, unresolved = false): Validity => ({ valid: false, code, reason, unresolved });
  let ev: Event;
  try {
    ev = checkEvent(input);
  } catch (e) {
    return no('invalid', (e as Error).message);
  }
  if (rotations && rotations.identity !== ev.author) return no('invalid', 'rotations are for another identity');

  if (ev.kind === 'rotation') {
    // Valid if it's in the chain the caller resolved (which should include it), or a valid first rotation.
    const r = rotations?.byId.get(ev.id) ?? resolveRotations(ev.author, [ev]).byId.get(ev.id);
    if (r) return { valid: true, generation: r.generation };
    if (ev.prev !== undefined && !rotations?.byId.has(ev.prev)) {
      return no('rotation-missing', `need rotation ${ev.prev}`, true);
    }
    return no('invalid', 'not a valid rotation');
  }

  let generation: number;
  if (ev.next !== undefined) {
    if (identityOf(keyDigest(ev.key), ev.next) !== ev.author) return no('invalid', 'key and next do not hash to the author');
    generation = 0;
  } else {
    const r = rotations?.byId.get(ev.rotation!);
    if (!r) return no('rotation-missing', `need rotation ${ev.rotation}`, true);
    if (r.key !== ev.key) return no('invalid', 'key is not the one that rotation installed');
    generation = r.generation;
  }

  if (rotations?.disputedAt !== undefined && generation >= rotations.disputedAt) {
    return no('disputed', `the identity is disputed from generation ${rotations.disputedAt}`);
  }
  if (!verify(ev.key, ev.sig, ev.id, CONTEXT.event)) return no('invalid', 'bad signature');

  if (rotations?.generations[generation]?.compromised) {
    const covered = rotations.checkpoints.some((c) => {
      const bytes = blob(c.hash);
      return bytes !== undefined && checkpointContains(bytes, c.hash, c.count, ev.id);
    });
    if (!covered) return no('key-revoked', 'the key was replaced as compromised and the event is in no checkpoint');
  }
  return { valid: true, generation };
}

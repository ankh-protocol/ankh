// 04 §2: validating an event against its kind and its author's keys.

import { CONTEXT, verify, verifyRoot } from './algs.ts';
import { checkEvent, KindMissing, type Event, type Revocation } from './event.ts';
import { coreKinds, KEY_KIND, type KindLookup } from './kinds.ts';
import { keyAllows, resolveKey } from './keys.ts';

export type Validity =
  /** A key event, signed by its author's root. */
  | { valid: true; signer: 'root' }
  /**
   * An event signed by a key the author issued. `revoked` is set if the key has
   * since been revoked; `warn` says whether clients show a warning over it: a
   * compromised key, unless the root endorsed the event (03 §5).
   */
  | { valid: true; signer: string; revoked?: Revocation; warn: boolean }
  /**
   * Invalid, or unresolved (04 §2): the verifier lacks the definition of its
   * kind (`kind-missing`) or the key event of its key (`key-missing`).
   */
  | { valid: false; unresolved?: boolean; code: string; reason: string; kind?: string };

/**
 * Validate an event (04 §2). `keyEvents` are the author's key events the
 * verifier has: at least those at the address the event's `key` names.
 * `lookup` finds the definitions of kinds it knows; the core kinds by default.
 */
export function validateEvent(input: unknown, keyEvents: unknown[] = [], lookup: KindLookup = coreKinds): Validity {
  const no = (code: string, reason: string, unresolved = false): Validity => ({ valid: false, code, reason, unresolved });
  let ev: Event;
  try {
    ev = checkEvent(input, lookup);
  } catch (e) {
    // The event's own kind, or that of an address a deletion names (04 §8).
    if (e instanceof KindMissing) return { ...no('kind-missing', `need the definition of ${e.kind}`, true), kind: e.kind } as Validity;
    return no('invalid', (e as Error).message);
  }

  // The key `key` names (04 §2): in a key event the author's root, which checkEvent has matched to the author; otherwise a signing key.
  if (ev.kind === KEY_KIND) {
    return verifyRoot(ev.key, ev.sig, ev.id, CONTEXT.event) ? { valid: true, signer: 'root' } : no('invalid', 'bad root signature');
  }

  const state = resolveKey(ev.author, ev.key, keyEvents);
  if (!state) return no('key-missing', `need the key event for ${ev.key}`, true);
  if (!verify(state.key, ev.sig, ev.id, CONTEXT.event)) return no('invalid', 'bad signature');
  if (!keyAllows(state, ev)) return no('invalid', 'the key\'s allow doesn\'t match the event');
  const result: Validity = { valid: true, signer: state.id, warn: state.revoked === 'compromised' && !state.endorsed?.includes(ev.id) };
  if (state.revoked) result.revoked = state.revoked;
  return result;
}

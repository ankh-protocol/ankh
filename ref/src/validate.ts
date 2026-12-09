// 04 §2: validating an event against its author.

import { CONTEXT, verify, verifyRoot } from './algs.ts';
import { checkEvent, KEY_KIND, type Event, type Revocation } from './event.ts';
import { resolveKey } from './keys.ts';

export type Validity =
  /** A key event, signed by its author's root. */
  | { valid: true; signer: 'root' }
  /**
   * An event signed by a key the author issued. `revoked` is set if the key has
   * since been revoked; `warn` says whether clients show a warning over it (03 §5).
   */
  | { valid: true; signer: string; revoked?: Revocation; warn: boolean }
  | { valid: false; unresolved?: boolean; code: string; reason: string };

/**
 * Validate an event (04 §2). `keyEvents` are the author's key events the
 * verifier has: at least those at the address the event's `key` names.
 */
export function validateEvent(input: unknown, keyEvents: unknown[] = []): Validity {
  const no = (code: string, reason: string, unresolved = false): Validity => ({ valid: false, code, reason, unresolved });
  let ev: Event;
  try {
    ev = checkEvent(input);
  } catch (e) {
    return no('invalid', (e as Error).message);
  }

  if (ev.kind === KEY_KIND) {
    return verifyRoot(ev.author, ev.sig, ev.id, CONTEXT.key) ? { valid: true, signer: 'root' } : no('invalid', 'bad root signature');
  }

  const state = resolveKey(ev.author, ev.key!, keyEvents);
  if (!state) return no('key-missing', `need the key event for ${ev.key}`, true);
  if (!verify(state.key, ev.sig, ev.id, CONTEXT.event)) return no('invalid', 'bad signature');
  const result: Validity = { valid: true, signer: state.id, warn: state.revoked === 'compromised' };
  if (state.revoked) result.revoked = state.revoked;
  return result;
}

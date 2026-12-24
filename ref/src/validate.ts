// 04 §2: validating a record against its kind and its author's keys.

import { CONTEXT, keyTypeName, rootOf, verify, verifyRoot } from './algs.ts';
import { AnkhError } from './codec.ts';
import { checkRecord, isSigned, KindMissing, type AnkhRecord, type Revocation } from './record.ts';
import { standardKinds, KEY_KIND, type KindLookup } from './kinds.ts';
import { keyAllows, resolveKey } from './keys.ts';

export type Validity =
  /** A key record, signed by its author's root. */
  | { valid: true; signer: 'root' }
  /** A record by nobody, which has no signature (04 §1.4). */
  | { valid: true; signer: 'nobody' }
  /**
   * A record signed by a key the author issued. `revoked` is set if the key has
   * since been revoked; `warn` says whether clients show a warning over it: a
   * compromised key, unless the root endorsed the record (03 §5).
   */
  | { valid: true; signer: string; revoked?: Revocation; warn: boolean }
  /**
   * Invalid, unresolved (04 §2): the verifier lacks the definition of its
   * kind (`kind-missing`) or the key record of its key (`key-missing`), or
   * unsupported (`unsupported`): written in forms a later version adds, an
   * author of another DID method, a CID of another hash function, a key of
   * another type, which this version can't check.
   */
  | { valid: false; unresolved?: boolean; code: string; reason: string; kind?: string };

/**
 * Validate a record (04 §2). `keyRecords` are the author's key records the
 * verifier has: at least the current version at the address the record's `key` names (03 §3).
 * `lookup` finds the definitions of kinds it knows; the kinds 04 §7 lists by default.
 */
export function validateRecord(input: unknown, keyRecords: unknown[] = [], lookup: KindLookup = standardKinds): Validity {
  const no = (code: string, reason: string, unresolved = false): Validity => ({ valid: false, code, reason, unresolved });
  let ev: AnkhRecord;
  try {
    ev = checkRecord(input, lookup);
  } catch (e) {
    // The record's own kind, or that of an address a deletion names (04 §6).
    if (e instanceof KindMissing) return { ...no('kind-missing', `need the definition of ${e.kind}`, true), kind: e.kind } as Validity;
    if (e instanceof AnkhError && e.code === 'unsupported') return no('unsupported', e.message);
    return no('invalid', (e as Error).message);
  }

  // A record by nobody has no signature to check (04 §1.4, §2): checkRecord has matched it to its kind.
  if (!isSigned(ev)) return { valid: true, signer: 'nobody' };

  // The key `key` names (04 §2): in a key record the author's root, whose CID checkRecord has matched to the author; otherwise a signing key.
  if (ev.kind === KEY_KIND) {
    return verifyRoot(rootOf(ev.author)!, ev.sig, ev.id, CONTEXT.record) ? { valid: true, signer: 'root' } : no('invalid', 'bad root signature');
  }

  const state = resolveKey(ev.author, ev.key, keyRecords);
  if (!state) return no('key-missing', `need the key record for ${ev.key}`, true);
  // A key record may issue a key of a type this version doesn't support (03 §1); what it signs can't be checked here.
  if (!isSupportedKey(state.key)) return no('unsupported', `unsupported: the key is of a type this version doesn't support`);
  if (!verify(state.key, ev.sig, ev.id, CONTEXT.record)) return no('invalid', 'bad signature');
  if (!keyAllows(state, ev, lookup(ev.kind)!)) return no('invalid', 'the key\'s allow doesn\'t match the record');
  const result: Validity = { valid: true, signer: state.id, warn: state.revoked === 'compromised' && !state.endorsed?.includes(ev.id) };
  if (state.revoked) result.revoked = state.revoked;
  return result;
}

/** Is this a key of a type this version supports (01 §4)? */
function isSupportedKey(key: string): boolean {
  return keyTypeName(key) !== undefined;
}

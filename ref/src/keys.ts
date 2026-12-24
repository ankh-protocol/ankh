// 02 Identities and keys, 03 Key records.

import { CONTEXT, rootOf, verifyRoot } from './algs.ts';
import { allowOf, checkRecord, endorsedOf, isSigned, issuedKey, revocationOf, timeOf, untilOf, type AnkhRecord, type Revocation } from './record.ts';
import { KEY_DEFINITION, KEY_KIND, type Definition } from './kinds.ts';
import { matchesRecord, type Filter } from './query.ts';
import { currentOf } from './backend.ts';

/** What the current version of a signing key's key record says about it (03 §3). */
export interface KeyState {
  /** The typed signing key. */
  key: string;
  /** The slot of its key records, which records signed with it name in `key` (03 §1). */
  id: string;
  /** What the key may sign, if its key record limits it (03 §1.1). The same in every version. */
  allow?: Filter[];
  revoked?: Revocation;
  /** The ids of the records the root endorsed. */
  endorsed?: string[];
  /** When the key stops signing. */
  until?: string;
  name?: string;
}

/** Is this a well-formed key record with a valid signature by its author's root (03 §2)? */
export function keyRecordIsValid(x: unknown): x is AnkhRecord {
  try {
    const e = checkRecord(x);
    return e.kind === KEY_KIND && isSigned(e) && verifyRoot(rootOf(e.author)!, e.sig, e.id, CONTEXT.record);
  } catch {
    return false;
  }
}

/**
 * 03 §3: the state of signing key `id` issued by `author`, from whatever key
 * records were gathered, in any order: the current version is all it takes, and
 * of several, it is found among them. Invalid and unrelated records are
 * ignored. Undefined if no valid key record issues it.
 */
export function resolveKey(author: string, id: string, records: unknown[]): KeyState | undefined {
  const versions = records.filter((x): x is AnkhRecord => keyRecordIsValid(x) && x.author === author && x.slot === id);
  const current = currentOf(versions, KEY_DEFINITION);
  if (current === undefined) return undefined;
  const state: KeyState = { key: issuedKey(current), id };
  const allow = allowOf(current);
  if (allow !== undefined) state.allow = allow;
  const revoked = revocationOf(current);
  if (revoked !== undefined) state.revoked = revoked;
  const endorsed = endorsedOf(current);
  if (endorsed.length > 0) state.endorsed = endorsed;
  const until = untilOf(current);
  if (until !== undefined) state.until = until;
  const name = current.body.name;
  if (typeof name === 'string') state.name = name;
  return state;
}

/** 03 §1.1: may this key sign record `e`? Always, unless its key record limits it: then if a filter in `allow` matches. `d` is the definition of the record's kind. */
export function keyAllows(state: KeyState, e: AnkhRecord, d: Definition): boolean {
  return state.allow === undefined || state.allow.some((f) => matchesRecord(e, f, d));
}

/**
 * 03 §5: whether a relay takes record `e`, signed with this key, whenever it
 * arrives: by its time (04 §1) for a key with an `until`, and only if the root
 * endorsed it for a compromised one.
 */
export function acceptsRecord(state: KeyState, e: Pick<AnkhRecord, 'id' | 'published' | 'updated'>): { ok: true } | { ok: false; code: 'key-revoked' | 'key-expired'; reason: string } {
  if (state.revoked === 'compromised') {
    if (state.endorsed?.includes(e.id)) return { ok: true };
    return { ok: false, code: 'key-revoked', reason: 'the key was compromised, and the root didn\'t endorse this record' };
  }
  if (state.until !== undefined && timeOf(e) > state.until) return { ok: false, code: 'key-expired', reason: 'the record was made after the key\'s until time' };
  return { ok: true };
}

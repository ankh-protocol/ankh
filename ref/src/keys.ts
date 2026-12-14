// 02 Identities and keys, 03 Key events.

import { CONTEXT, verifyRoot } from './algs.ts';
import { timestamp } from './codec.ts';
import { checkEvent, issuedKey, KEY_KIND, revocationOf, untilOf, type Event, type Revocation } from './event.ts';

/** What the author's key events say about one signing key (03 §3). */
export interface KeyState {
  /** The typed signing key. */
  key: string;
  /** Its key digest, which is also the slot of its key events. */
  id: string;
  /** Set once any version revoked it; `compromised` wins over `retired`. */
  revoked?: Revocation;
  /** The earliest `until` among the current versions, if they set one. */
  until?: string;
  /** The `name` of the newest current version, if any. */
  name?: string;
}

/** Is this a well-formed key event with a valid signature by its author's root (03 §2)? */
export function keyEventIsValid(x: unknown): x is Event {
  try {
    const e = checkEvent(x);
    return e.kind === KEY_KIND && verifyRoot(e.author, e.sig, e.id, CONTEXT.event);
  } catch {
    return false;
  }
}

/**
 * 03 §3: the state of signing key `id` issued by `author`, from whatever key
 * events were gathered, in any order, with duplicates. Invalid and unrelated
 * events are ignored. Undefined if no valid key event issues it.
 */
export function resolveKey(author: string, id: string, events: unknown[]): KeyState | undefined {
  const versions = new Map<string, Event>();
  for (const x of events) {
    if (keyEventIsValid(x) && x.author === author && x.slot === id) versions.set(x.id, x);
  }
  if (versions.size === 0) return undefined;
  const all = [...versions.values()];
  const replaced = new Set(all.flatMap((v) => v.prev ?? []));
  const heads = all.filter((v) => !replaced.has(v.id));
  const revocations = all.map(revocationOf);
  const untils = heads.map(untilOf).filter((u) => u !== undefined);
  const newest = [...heads].sort((a, b) => (a.updated !== b.updated ? (a.updated < b.updated ? 1 : -1) : a.id < b.id ? -1 : 1))[0]!;
  const state: KeyState = { key: issuedKey(newest), id };
  if (revocations.includes('compromised')) state.revoked = 'compromised';
  else if (revocations.includes('retired')) state.revoked = 'retired';
  if (untils.length > 0) state.until = untils.sort()[0];
  const name = newest.body.name;
  if (typeof name === 'string') state.name = name;
  return state;
}

/**
 * 03 §4: may key event `next` replace `replaced`? A revocation can't be
 * withdrawn, and `compromised` can't be softened to `retired`.
 */
export function canReplaceKeyEvent(next: Event, replaced: Event): boolean {
  const was = revocationOf(replaced);
  const now = revocationOf(next);
  if (was === undefined) return true;
  return now === 'compromised' || now === was;
}

/**
 * 03 §5: whether a relay accepts a newly arriving event signed with this key,
 * at time `now`, in milliseconds (the relay's clock, not the event's timestamps).
 */
export function acceptsNewEvents(state: KeyState, now: number): { ok: true } | { ok: false; code: 'key-revoked' | 'key-expired'; reason: string } {
  if (state.revoked) return { ok: false, code: 'key-revoked', reason: `the key was revoked (${state.revoked})` };
  if (state.until !== undefined && timestamp(now) > state.until) return { ok: false, code: 'key-expired', reason: 'the key is past its until time' };
  return { ok: true };
}

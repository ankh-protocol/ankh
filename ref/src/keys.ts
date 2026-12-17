// 02 Identities and keys, 03 Key events.

import { CONTEXT, verifyRoot } from './algs.ts';
import { allowOf, checkEvent, endorsedOf, issuedKey, revocationOf, timeOf, untilOf, type Event, type Revocation } from './event.ts';
import { KEY_KIND } from './kinds.ts';
import { matchesEvent, type Filter } from './query.ts';

/** What the author's key events say about one signing key (03 §3). */
export interface KeyState {
  /** The typed signing key. */
  key: string;
  /** The slot of its key events, which events signed with it name in `key`: its key digest, or with `allow`, the digest of both (03 §1). */
  id: string;
  /** What the key may sign, if its key event limits it (03 §1.1). The same in every version. */
  allow?: Filter[];
  /** Set once any version revoked it; `compromised` wins over `retired`. */
  revoked?: Revocation;
  /** When it was revoked: the earliest `updated` among the versions that revoke it. */
  revokedAt?: string;
  /** The ids of the events the root endorsed, from every version, sorted; absent if none. */
  endorsed?: string[];
  /** The earliest `until` among the current versions, if they set one. */
  until?: string;
  /** The `name` of the newest current version, if any. */
  name?: string;
}

/** Is this a well-formed key event with a valid signature by its author's root (03 §2)? */
export function keyEventIsValid(x: unknown): x is Event {
  try {
    const e = checkEvent(x);
    return e.kind === KEY_KIND && verifyRoot(e.key, e.sig, e.id, CONTEXT.event);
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
  const revokedAt = all.filter((v) => revocationOf(v) !== undefined).map(timeOf).sort()[0];
  const untils = heads.map(untilOf).filter((u) => u !== undefined);
  const newest = [...heads].sort((a, b) => (timeOf(a) !== timeOf(b) ? (timeOf(a) < timeOf(b) ? 1 : -1) : a.id < b.id ? -1 : 1))[0]!;
  const state: KeyState = { key: issuedKey(newest), id };
  const allow = allowOf(newest);
  if (allow !== undefined) state.allow = allow;
  if (revocations.includes('compromised')) state.revoked = 'compromised';
  else if (revocations.includes('retired')) state.revoked = 'retired';
  if (revokedAt !== undefined) state.revokedAt = revokedAt;
  const endorsed = [...new Set(all.flatMap(endorsedOf))].sort();
  if (endorsed.length > 0) state.endorsed = endorsed;
  if (untils.length > 0) state.until = untils.sort()[0];
  const name = newest.body.name;
  if (typeof name === 'string') state.name = name;
  return state;
}

/** 03 §1.1: may this key sign event `e`? Always, unless its key event limits it: then if a filter in `allow` matches. */
export function keyAllows(state: KeyState, e: Event): boolean {
  return state.allow === undefined || state.allow.some((f) => matchesEvent(e, f));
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
 * 03 §5: whether a relay takes event `e`, signed with this key, whenever it
 * arrives: by its time (04 §1) for a retired or expired key, and only if the
 * root endorsed it for a compromised one.
 */
export function acceptsEvent(state: KeyState, e: Pick<Event, 'id' | 'published' | 'updated'>): { ok: true } | { ok: false; code: 'key-revoked' | 'key-expired'; reason: string } {
  if (state.revoked === 'compromised') {
    if (state.endorsed?.includes(e.id)) return { ok: true };
    return { ok: false, code: 'key-revoked', reason: 'the key was compromised, and the root didn\'t endorse this event' };
  }
  const time = timeOf(e);
  if (state.revokedAt !== undefined && time >= state.revokedAt) {
    return { ok: false, code: 'key-revoked', reason: 'the key was retired before this event was made' };
  }
  if (state.until !== undefined && time > state.until) return { ok: false, code: 'key-expired', reason: 'the event was made after the key\'s until time' };
  return { ok: true };
}

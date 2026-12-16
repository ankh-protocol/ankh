// 02 Identities and keys, 03 Key events.

import { CONTEXT, verifyRoot } from './algs.ts';
import { canonical, digestOf, isObject } from './codec.ts';
import {
  checkEvent, deletedAddresses, endorsedOf, issuedKey, KEY_KIND, parseAddress, revocationOf, scopeOf, untilOf,
  type Body, type Event, type Revocation, type ScopeCondition, type ScopeRule,
} from './event.ts';

/** What the author's key events say about one signing key (03 §3). */
export interface KeyState {
  /** The typed signing key. */
  key: string;
  /** Its key digest, which is also the slot of its key events. */
  id: string;
  /** Every distinct grant must allow the event, even across forks (03 §1.2). */
  scopes?: ScopeRule[][];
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
  const revokedAt = all.filter((v) => revocationOf(v) !== undefined).map((v) => v.updated).sort()[0];
  const untils = heads.map(untilOf).filter((u) => u !== undefined);
  const newest = [...heads].sort((a, b) => (a.updated !== b.updated ? (a.updated < b.updated ? 1 : -1) : a.id < b.id ? -1 : 1))[0]!;
  const state: KeyState = { key: issuedKey(newest), id };
  let scopes: Map<string, ScopeRule[]> | undefined;
  for (const version of all) {
    const scope = scopeOf(version);
    if (scope) (scopes ??= new Map()).set(canonical(scope), scope);
  }
  if (scopes) state.scopes = [...scopes.keys()].sort().map((key) => scopes.get(key)!);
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

function matchesCondition(body: Body, test: ScopeCondition): boolean {
  let value: unknown = body;
  for (const member of test.path.split('.')) {
    if (!isObject(value) || !Object.hasOwn(value, member)) return false;
    value = value[member];
  }
  if ('eq' in test) return value === test.eq;
  if ('in' in test) return test.in.some((v) => v === value);
  if (!Array.isArray(value) || !value.length) return false;
  if (test.all) {
    const present = new Set(value);
    if (!test.all.every((v) => present.has(v))) return false;
  }
  if (test.only) {
    const allowed = new Set(test.only);
    if (!value.every((v) => allowed.has(v))) return false;
  }
  return true;
}

/** 03 §1.1: check a structurally valid event against one grant. */
export function scopeAllows(scope: ScopeRule[], e: Event): boolean {
  if (e.kind === 'deletion') {
    return deletedAddresses(e).every((address) => {
      const target = parseAddress(address)!;
      return scope.some((r) => r.action === 'delete' && r.kind === target.kind && r.slot === target.slot);
    });
  }
  let derived: string | undefined;
  return scope.some((rule) => {
    if (rule.kind !== e.kind || rule.action === 'delete') return false;
    if (rule.action === 'write') {
      if (rule.slot !== e.slot) return false;
    } else if (e.prev || e.slot !== (derived ??= digestOf(e as unknown as Record<string, unknown>, 'id', 'sig', 'slot'))) {
      return false;
    }
    return !rule.where || rule.where.every((test) => matchesCondition(e.body, test));
  });
}

/**
 * 03 §4: may key event `next` replace `replaced`? A revocation can't be
 * withdrawn, and `compromised` can't be softened to `retired`.
 */
export function canReplaceKeyEvent(next: Event, replaced: Event): boolean {
  if (canonical(scopeOf(next) ?? null) !== canonical(scopeOf(replaced) ?? null)) return false;
  const was = revocationOf(replaced);
  const now = revocationOf(next);
  if (was === undefined) return true;
  return now === 'compromised' || now === was;
}

/**
 * 03 §5: whether a relay takes event `e`, signed with this key, whenever it
 * arrives: by its `updated` for a retired or expired key, and only if the root
 * endorsed it for a compromised one.
 */
export function acceptsEvent(state: KeyState, e: Pick<Event, 'id' | 'updated'>): { ok: true } | { ok: false; code: 'key-revoked' | 'key-expired'; reason: string } {
  if (state.revoked === 'compromised') {
    if (state.endorsed?.includes(e.id)) return { ok: true };
    return { ok: false, code: 'key-revoked', reason: 'the key was compromised, and the root didn\'t endorse this event' };
  }
  if (state.revokedAt !== undefined && e.updated >= state.revokedAt) {
    return { ok: false, code: 'key-revoked', reason: 'the key was retired before this event was made' };
  }
  if (state.until !== undefined && e.updated > state.until) return { ok: false, code: 'key-expired', reason: 'the event was made after the key\'s until time' };
  return { ok: true };
}

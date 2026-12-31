// 02 §8: validating a record against its kind and its author's keys.

import { CONTEXT, keyTypeName, rootOf, verify, verifyRoot } from './algs.ts';
import { AnkhError, isObject } from './codec.ts';
import { checkRecord, isSigned, KindMissing, type AnkhRecord, type Revocation } from './record.ts';
import { AUTH_KIND, GRANT_DEFINITION, GRANT_KIND, isRootSigned, standardKinds, type Definition, type KindLookup } from './kinds.ts';
import { acceptsRecord, findKey, keyAllows } from './keys.ts';
import { matchesRecord, type Filter } from './query.ts';
import { currentOf } from './backend.ts';

export type Validity =
  /** A record of a kind with `key` `root` (03 §3.11), such as a key record, signed by its author's root. */
  | { valid: true; signer: 'root' }
  /** A record by nobody, which has no signature (02 §6). */
  | { valid: true; signer: 'nobody' }
  /**
   * A record signed by a key the author issued, or `by` another, whom the author lets (01 §11). `revoked` is set if the key has
   * since been revoked: then a client takes it only if it had it before, or
   * from a relay that has the revocation (01 §8). `ended` is the same of the grant that lets another sign it (01 §11.4).
   */
  | { valid: true; signer: string; by?: string; revoked?: Revocation; ended?: true }
  /**
   * Invalid, unresolved (02 §8): the verifier lacks the definition of its
   * kind (`kind-missing`) or the key record of its key (`key-missing`), or a
   * grant to whoever signed it for its author (`grant-missing`), or
   * unsupported (`unsupported`): written in forms a later version adds, an
   * author of another DID method, a CID of another hash function, a key of
   * another type, which this version can't check.
   */
  | { valid: false; unresolved?: boolean; code: string; reason: string; kind?: string };

/**
 * Validate a record (02 §8). `evidence` are the key records and grants the
 * verifier has: at least the current version of that of the record's `key` (01 §6), and if
 * that is another identity's, the author's grants to it, with the key records of those (01 §11).
 * `lookup` finds the definitions of kinds it knows; every kind this repository defines by default.
 */
export function validateRecord(input: unknown, evidence: unknown[] = [], lookup: KindLookup = standardKinds): Validity {
  const no = (code: string, reason: string, unresolved = false): Validity => ({ valid: false, code, reason, unresolved });
  let ev: AnkhRecord;
  try {
    ev = checkRecord(input, lookup);
  } catch (e) {
    // The record's own kind, or that of an address a deletion names (04 §5).
    if (e instanceof KindMissing) return { ...no('kind-missing', `need the definition of ${e.kind}`, true), kind: e.kind } as Validity;
    if (e instanceof AnkhError && e.code === 'unsupported') return no('unsupported', e.message);
    return no('invalid', (e as Error).message);
  }

  // A record by nobody has no signature to check (02 §6, §8): checkRecord has matched it to its kind.
  if (!isSigned(ev)) return { valid: true, signer: 'nobody' };

  // The key `key` names (02 §8): for a kind with `key` `root` the author's root, whose CID checkRecord has matched to the author; otherwise a signing key.
  if (isRootSigned(lookup(ev.kind))) {
    return verifyRoot(rootOf(ev.author)!, ev.sig, ev.id, CONTEXT.record) ? { valid: true, signer: 'root' } : no('invalid', 'bad root signature');
  }

  const state = findKey(ev.key, evidence);
  if (!state) return no('key-missing', `need the key record for ${ev.key}`, true);
  // A key record may issue a key of a type this version doesn't support (01 §4); what it signs can't be checked here.
  if (!isSupportedKey(state.key)) return no('unsupported', `unsupported: the key is of a type this version doesn't support`);
  if (!verify(state.key, ev.sig, ev.id, CONTEXT.record)) return no('invalid', 'bad signature');
  if (!keyAllows(state, ev, lookup(ev.kind)!)) return no('invalid', 'the key\'s allow doesn\'t match the record');
  const result: Validity = { valid: true, signer: state.id };
  if (state.author !== ev.author) {
    if (ev.kind === AUTH_KIND) return no('invalid', 'nobody signs in as another identity');
    const live = findGrant(ev, state.author, evidence, lookup, isLive);
    if (!live && !findGrant(ev, state.author, evidence, lookup)) return no('grant-missing', `need a grant by ${ev.author} that lets ${state.author} sign this`, true);
    result.by = state.author;
    if (!live) result.ended = true;
  }
  if (state.revoked) result.revoked = state.revoked;
  return result;
}

/**
 * 01 §11.2: a grant among `evidence` that lets `to` sign record `e` for its author, in its current version, and is
 * as `wanted`. A grant is only made with a key of the author's own, or by someone who has a grant that was.
 *
 * Someone may have thousands, and each signature takes long to check. So this looks first at what they say, and stops
 * at one that will do.
 */
export function findGrant(e: AnkhRecord, to: string, evidence: unknown[], lookup: KindLookup = standardKinds, wanted: (g: AnkhRecord) => boolean = () => true): AnkhRecord | undefined {
  const d = lookup(e.kind)!;
  const bySlot = new Map<string, Map<string, AnkhRecord>>();
  for (const x of evidence as AnkhRecord[]) {
    if (x?.kind !== GRANT_KIND || x.author !== e.author || x.body?.to !== to || !mightAllow(x, e, d)) continue;
    const versions = bySlot.get(x.slot!) ?? new Map<string, AnkhRecord>();
    bySlot.set(x.slot!, versions.set(`${x.id} ${x.sig}`, x));
  }
  // What lets someone make grants is by the author's own key, so that nobody can pass that on.
  const others = e.kind === GRANT_KIND ? evidence.filter((y) => (y as AnkhRecord)?.kind !== GRANT_KIND) : evidence;
  for (const versions of bySlot.values()) {
    if (![...versions.values()].some(wanted)) continue;
    // The current one is the first of those that are valid.
    for (let left = [...versions.values()]; left.length > 0; ) {
      const g = currentOf(left, GRANT_DEFINITION)!;
      if (validateRecord(g, others).valid) {
        if (wanted(g)) return g;
        break;
      }
      left = left.filter((x) => x !== g);
    }
  }
  return undefined;
}

/** `grantAllows`, of what may not be a grant at all, as it hasn't been validated. */
function mightAllow(x: AnkhRecord, e: AnkhRecord, d: Definition): boolean {
  try {
    return grantAllows(x, e, d);
  } catch {
    return false;
  }
}

/** 01 §11.4: does a grant still let someone sign? */
export const isLive = (g: AnkhRecord): boolean => g.body.ended !== true;

/** 01 §11.1: does what a grant allows take in this record, with `$scope` in it what its `scope` says? */
export function grantAllows(g: AnkhRecord, e: AnkhRecord, d: Definition): boolean {
  const { allow, scope } = g.body as { allow: Filter[]; scope?: string };
  return allow.some((f) => {
    let whole = true;
    const filled = (x: unknown): unknown => {
      if (x === '$scope') {
        whole &&= scope !== undefined;
        return scope ?? null;
      }
      if (Array.isArray(x)) return x.map(filled);
      return isObject(x) ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, filled(v)])) : x;
    };
    const filter = filled(f) as Filter;
    return whole && matchesRecord(e, filter, d);
  });
}

/**
 * 01 §8, §11.4: whether a relay that doesn't have record `e`, which is valid, takes it: by the key that signed it, and
 * if that's another's, by one of the grants that let them.
 */
export function takesRecord(e: AnkhRecord, evidence: unknown[], lookup: KindLookup = standardKinds): { ok: true } | { ok: false; code: 'key-revoked' | 'key-expired' | 'restricted'; reason: string } {
  const key = findKey(e.key!, evidence)!;
  const byKey = acceptsRecord(key, e);
  if (!byKey.ok || key.author === e.author) return byKey;
  return findGrant(e, key.author, evidence, lookup, isLive) ? { ok: true } : { ok: false, code: 'restricted', reason: 'the grant that let its signer sign this has ended' };
}

/** Is this a key of a type this version supports (05 §4)? */
function isSupportedKey(key: string): boolean {
  return keyTypeName(key) !== undefined;
}

// 05 §4: authenticating a request with an `auth` record in its Authorization header.

import type { Signer } from './algs.ts';
import { b64u, isObject, timestamp, utf8 } from './codec.ts';
import { acceptsRecord } from './keys.ts';
import { AUTH_KIND, KEY_KIND } from './kinds.ts';
import { checkEnvelope, createRecord, isSigned, type AnkhRecord } from './record.ts';
import { formatAddress } from './address.ts';
import { validateRecord } from './validate.ts';
import { MAX_FUTURE_MS, type Store } from './store.ts';
import type { Challenge } from './challenge.ts';

/** How long an auth record lasts unless asked otherwise: the most its kind allows, ten minutes (05 §4). */
export const AUTH_WINDOW_MS = 10 * 60 * 1000;

/** An auth record for a relay, good for `lifetime` milliseconds, at most ten minutes (05 §4), with `work` bits of work if asked (04 §1.3, 05 §4.1). */
export function createAuth(o: { author: string; signer: Signer; relay: string; now: number; lifetime?: number; work?: number }): AnkhRecord {
  return createRecord({
    work: o.work,
    author: o.author,
    signer: o.signer,
    kind: AUTH_KIND,
    published: timestamp(o.now),
    expires: timestamp(o.now + (o.lifetime ?? AUTH_WINDOW_MS)),
    body: { relay: o.relay },
  });
}

/** The Authorization header that carries an auth record: `Ankh`, and base64url of its JSON. */
export function authHeader(e: AnkhRecord): string {
  return `Ankh ${b64u.encode(utf8(JSON.stringify(e)))}`;
}

export type AuthResult =
  | { ok: true; author: string; record: AnkhRecord }
  | { ok: false; code: 'auth-required'; message: string }
  | { ok: false; code: 'key-missing'; key: string; message: string }
  | { ok: false; code: 'key-revoked' | 'key-expired'; message: string }
  | { ok: false; code: 'challenge-required'; challenges: Challenge[]; message: string };

/**
 * Check the Authorization header of a request to the relay at `relay`, its
 * base URL, against the key records `store` holds (05 §4): an auth record,
 * valid, naming this relay, and unexpired. Like any record it is refused if
 * it is dated in the future (05 §2.1). Then the store's gate may challenge
 * its author (05 §4.1), from `address`. Undefined for a request without the header.
 */
export function checkAuth(header: string | undefined, store: Store, relay: string, o: { address?: string } = {}): AuthResult | undefined {
  if (header === undefined) return undefined;
  const no = (message: string): AuthResult => ({ ok: false, code: 'auth-required', message });
  const m = /^Ankh ([A-Za-z0-9_-]+)$/.exec(header.trim());
  if (!m) return no('Authorization is Ankh and an auth record in base64url');
  let e: AnkhRecord;
  try {
    const x: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b64u.decode(m[1]!)));
    if (!isObject(x) || x.kind !== AUTH_KIND) return no('not an auth record');
    e = checkEnvelope(x);
  } catch (err) {
    return no(`not an auth record: ${(err as Error).message}`);
  }
  if (!isSigned(e)) return no('not an auth record: an auth record is signed');
  const keyRecords = store.backend.versions(formatAddress(e.author, KEY_KIND, e.key));
  const v = validateRecord(e, keyRecords, (k) => store.definition(k));
  if (!v.valid) {
    if (v.code === 'key-missing') return { ok: false, code: 'key-missing', key: e.key, message: 'publish the key record first' };
    return no(v.reason);
  }
  const accepts = acceptsRecord(store.keyState(e.author, e.key)!, e);
  if (!accepts.ok) return { ok: false, code: accepts.code, message: accepts.reason };
  if (e.body.relay !== relay) return no(`the auth record is for ${String(e.body.relay)}, not ${relay}`);
  const now = store.now();
  if (e.expires! <= timestamp(now)) return no('the auth record has expired');
  if (e.published > timestamp(now + MAX_FUTURE_MS)) return no('the auth record is dated more than ten minutes from now');
  const refused = store.challenge(e, 'auth', o.address);
  if (refused) return refused;
  return { ok: true, author: e.author, record: e };
}

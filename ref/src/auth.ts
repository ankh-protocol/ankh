// 12: authenticating a request to any HTTP service with an `auth` record in its
// Authorization header, and 05 §4: to a relay.

import type { Signer } from './algs.ts';
import { AnkhError, b64u, canonical, cidOf, isObject, rawCid, timestamp, utf8 } from './codec.ts';
import { acceptsRecord, resolveKey } from './keys.ts';
import { AUTH_KIND, KEY_KIND } from './kinds.ts';
import { checkEnvelope, createRecord, isSigned, type AnkhRecord, type Body } from './record.ts';
import { formatAddress } from './address.ts';
import { validateRecord } from './validate.ts';
import { MAX_FUTURE_MS, type Store } from './store.ts';
import type { Challenge } from './challenge.ts';

/** How long an auth record lasts unless asked otherwise: the most its kind allows, ten minutes (12 §1). */
export const AUTH_WINDOW_MS = 10 * 60 * 1000;

/** The one request an auth record is for (12 §4): `target` is what follows the service's URL, `cid` that of the body, if any. */
export interface BoundRequest {
  method: string;
  target: string;
  cid?: string;
}

/** What binds an auth record to a request (12 §4). `body` is its bytes before any Content-Encoding. */
export function bindRequest(method: string, target: string, body?: Uint8Array): BoundRequest {
  return { method, target, ...(body !== undefined && body.length > 0 ? { cid: rawCid(body) } : {}) };
}

/**
 * An auth record for the service at `url`, good for `lifetime` milliseconds,
 * at most ten minutes (12 §1), for one request if `request` is given (12 §4),
 * with `work` bits of work if asked (04 §1.3, 05 §4.1).
 */
export function createAuth(o: { author: string; signer: Signer; url: string; request?: BoundRequest; now: number; lifetime?: number; work?: number; nonce?: number }): AnkhRecord {
  return createRecord({
    work: o.work,
    nonce: o.nonce,
    author: o.author,
    signer: o.signer,
    kind: AUTH_KIND,
    published: timestamp(o.now),
    expires: timestamp(o.now + (o.lifetime ?? AUTH_WINDOW_MS)),
    body: { url: o.url, ...(o.request ? { request: { ...o.request } as Body } : {}) },
  });
}

/** An auth record as a token (12 §2): its JSON without what can be worked out, in base64url, and its signature. */
export function authToken(e: AnkhRecord): string {
  const { id: _id, kind: _kind, sig, ...rest } = e;
  return `${b64u.encode(utf8(canonical(rest)))}.${sig}`;
}

/** The Authorization header that carries an auth record (12 §2). */
export function authHeader(e: AnkhRecord): string {
  return `Ankh ${authToken(e)}`;
}

/** The record a token is made from, its form checked but not its signature (12 §2). Throws if it isn't a token. */
export function parseAuthToken(token: string): AnkhRecord {
  const m = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(token);
  if (!m) throw new AnkhError('invalid', 'a token is a record in base64url, a dot and its signature');
  const x: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b64u.decode(m[1]!)));
  if (!isObject(x)) throw new AnkhError('invalid', 'not a record');
  for (const k of ['id', 'kind', 'sig']) if (k in x) throw new AnkhError('invalid', `a token's record leaves out ${k}`);
  const e = { ...x, kind: AUTH_KIND };
  return checkEnvelope({ ...e, id: cidOf(e), sig: m[2] });
}

type Refused =
  | { ok: false; code: 'auth-required'; message: string }
  | { ok: false; code: 'key-missing'; key: string; message: string }
  | { ok: false; code: 'key-revoked' | 'key-expired'; message: string };

/** Who a request is from, or why its token is refused. */
export type TokenResult = { ok: true; author: string; record: AnkhRecord; request?: BoundRequest } | Refused;

export type AuthResult = TokenResult | { ok: false; code: 'restricted'; message: string } | { ok: false; code: 'challenge-required'; challenges: Challenge[]; message: string };

/** A request's method, and what follows the service's URL in its own, as sent (12 §4). */
export interface RequestLine {
  method: string;
  target: string;
}

/**
 * Check the Authorization header of a request to the service at `url`, its
 * base URL (12 §3): undefined for a request without the header. `keyRecords`
 * are those the service found for the key an author names. If the result has
 * a `request`, the caller must check the body too, with `checkBoundBody`,
 * before acting on it.
 */
export function checkToken(
  header: string | undefined,
  o: { url: string; now: number; request: RequestLine; keyRecords: (author: string, key: string) => unknown[] },
): TokenResult | undefined {
  if (header === undefined) return undefined;
  const no = (message: string): Refused => ({ ok: false, code: 'auth-required', message });
  const m = /^Ankh +(\S+)$/i.exec(header.trim());
  if (!m) return no('Authorization is Ankh and a token');
  let e: AnkhRecord;
  try {
    e = parseAuthToken(m[1]!);
  } catch (err) {
    return no(`not an auth token: ${(err as Error).message}`);
  }
  if (!isSigned(e)) return no('not an auth token: an auth record is signed');
  // What costs least first: a token for another service or request needs no signature checked.
  if (e.body.url !== o.url) return no(`the auth record is for ${String(e.body.url)}, not ${o.url}`);
  const keyRecords = o.keyRecords(e.author, e.key);
  const v = validateRecord(e, keyRecords);
  if (!v.valid) {
    if (v.code === 'key-missing') return { ok: false, code: 'key-missing', key: e.key, message: 'publish the key record first' };
    return no(v.reason);
  }
  const accepts = acceptsRecord(resolveKey(e.author, e.key, keyRecords)!, e);
  if (!accepts.ok) return { ok: false, code: accepts.code, message: accepts.reason };
  if (e.expires! <= timestamp(o.now)) return no('the auth record has expired');
  if (e.published > timestamp(o.now + MAX_FUTURE_MS)) return no('the auth record is dated more than ten minutes from now');
  const request = e.body.request as BoundRequest | undefined;
  if (request === undefined) return { ok: true, author: e.author, record: e };
  if (!isBoundTo(request, o.request)) return no('the auth record is for another request');
  return { ok: true, author: e.author, record: e, request };
}

/** Is this the request an auth record is for, but for its body (12 §4)? */
export function isBoundTo(bound: BoundRequest, r: RequestLine): boolean {
  return bound.method === r.method && bound.target === r.target;
}

/** Is this the body of the request an auth record is for (12 §4)? Its bytes before any Content-Encoding, empty if it has none. */
export function checkBoundBody(bound: BoundRequest, body: Uint8Array): boolean {
  return bound.cid === (body.length > 0 ? rawCid(body) : undefined);
}

/**
 * Check the Authorization header of a request to the relay at `url`, against
 * the key records `store` holds (05 §4), as `checkToken` does. Then the
 * store's gate may challenge its author (05 §4.1), from `address`.
 */
export function checkAuth(header: string | undefined, store: Store, url: string, request: RequestLine, o: { address?: string } = {}): AuthResult | undefined {
  const r = checkToken(header, { url, now: store.now(), request, keyRecords: (author, key) => store.backend.versions(formatAddress(author, KEY_KIND, key)) });
  if (!r?.ok) return r;
  if (store.auth.identities && !store.auth.identities.includes(r.author)) return { ok: false, code: 'restricted', message: 'this relay lets in only some identities' };
  return store.challenge(r.record, 'auth', o.address) ?? r;
}

/** What a service says in `WWW-Authenticate` when it refuses a request (12 §5). */
export interface AuthChallenge {
  url: string;
  relay: string;
  bind?: 'request';
  error?: 'key-missing' | 'key-revoked' | 'key-expired';
  key?: string;
}

/** The `WWW-Authenticate` header of a service's refusal (12 §5). */
export function authenticateHeader(c: AuthChallenge): string {
  const params = (['url', 'relay', 'bind', 'error', 'key'] as const).filter((k) => c[k] !== undefined);
  return `Ankh ${params.map((k) => `${k}="${c[k]}"`).join(', ')}`;
}

/** Is a URL under a service's base URL, so that a client may send it a token for that (12 §2)? */
export function isUnder(requested: string, url: string): boolean {
  return requested === url || requested.startsWith(`${url}/`) || requested.startsWith(`${url}?`);
}

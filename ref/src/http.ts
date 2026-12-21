// 05 §1.6, §2.1, §2.2, §2.5 and §6: what a relay answers over HTTP, the one URL of each query, whether it is asked for as a stream, and what it answers at /ipfs/.

import { AnkhError, canonical, fail, utf8 } from './codec.ts';
import type { DefinitionResult, PutResult } from './store.ts';

/** Each error code's HTTP status (05 §1.6). */
export const ERROR_STATUS = {
  invalid: 400,
  'auth-required': 401,
  blocked: 403,
  restricted: 403,
  'key-revoked': 403,
  'key-expired': 403,
  future: 403,
  'work-required': 403,
  'kind-refused': 403,
  missing: 409,
  'key-missing': 409,
  'kind-missing': 409,
  'space-missing': 409,
  'not-found': 404,
  deleted: 410,
  expired: 410,
  'too-large': 413,
  unsupported: 422,
  'rate-limited': 429,
  error: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

/** The body of an error response (05 §1.6). */
export interface ErrorBody {
  error: ErrorCode;
  message?: string;
  /** With `missing`: the versions the relay doesn't have. */
  missing?: string[];
  /** With `key-missing`: the key CID whose key record the relay doesn't have. */
  key?: string;
  /** With `kind-missing`: the kind whose definition the relay doesn't have. */
  kind?: string;
  /** With `work-required`: the bits of work the relay asks for (04 §1.3). */
  work?: number;
  /** With `space-missing`: the space the relay doesn't have, or won't say it has (11 §6.1). */
  space?: string;
}

/** The body of a successful publish (05 §2.1). */
export interface PublishBody {
  id: string;
  duplicate?: true;
  forked?: string[];
}

/** The body of a definition taken at `PUT /ipfs/<kind>` (05 §6). */
export interface DefinitionBody {
  cid: string;
  duplicate?: true;
  /** The body paths and modes the relay leaves out of the kind's indexes (05 §2.4). */
  unindexed?: Record<string, string[]>;
}

export interface Response<T> {
  status: number;
  body: T;
}

/**
 * 05 §2.2: percent-encode for a query URL. Every UTF-8 byte except RFC 3986's
 * unreserved characters, `A–Z a–z 0–9 - . _ ~`, becomes `%XX` with uppercase
 * hex, as Python's `quote(s, safe='')` does. (`encodeURIComponent` leaves
 * `!'()*` as they are, and `curl --data-urlencode` writes a space as `+`.)
 */
export function percentEncode(s: string): string {
  let out = '';
  for (const b of utf8(s)) {
    const c = String.fromCharCode(b);
    out += b < 0x80 && UNRESERVED.test(c) ? c : '%' + b.toString(16).toUpperCase().padStart(2, '0');
  }
  return out;
}

const UNRESERVED = /^[A-Za-z0-9._~-]$/;
const CURSOR = /^[A-Za-z0-9._~-]+$/;

/**
 * The one request target for a query (05 §2.2): its canonical form,
 * percent-encoded, in `q`, and the cursor of the page wanted, if any, in
 * `after`. `path` is the endpoint's, as `/query` or `/count`, after the
 * relay's base URL.
 */
export function queryTarget(path: string, query: unknown, after?: string): string {
  if (after !== undefined && !CURSOR.test(after)) fail('invalid', 'a cursor is made of unreserved characters');
  return `${path}?q=${percentEncode(canonical(query))}${after === undefined ? '' : `&after=${after}`}`;
}

/**
 * Read the query string of a request to `/query` or `/count`, without the
 * `?`, exactly as it arrived. Throws `invalid:` unless it is in the one form
 * `queryTarget` makes, so that every request for a query has the same URL.
 * Checking the query itself is `checkQuery`'s job.
 */
export function parseQueryString(search: string): { query: unknown; after?: string } {
  const [q, after, ...rest] = search.split('&');
  if (!q?.startsWith('q=') || rest.length > 0 || (after !== undefined && !after.startsWith('after='))) {
    fail('invalid', 'a query URL has q, then optionally after, and nothing else');
  }
  const cursor = after?.slice('after='.length);
  if (cursor !== undefined && !CURSOR.test(cursor)) fail('invalid', 'a cursor is made of unreserved characters');
  const encoded = q.slice('q='.length);
  let query: unknown;
  try {
    query = JSON.parse(decodeURIComponent(encoded));
  } catch {
    fail('invalid', 'q is a percent-encoded JSON query');
  }
  if (percentEncode(canonical(query)) !== encoded) {
    fail('invalid', 'q must be the query\'s canonical form, percent-encoded as 05 §2.2 says');
  }
  return cursor === undefined ? { query } : { query, after: cursor };
}

/** An error response. */
export function errorResponse(error: ErrorCode, message?: string, extra: Omit<ErrorBody, 'error' | 'message'> = {}): Response<ErrorBody> {
  return { status: ERROR_STATUS[error], body: { error, ...(message ? { message } : {}), ...extra } };
}

/** The response to an `AnkhError`, such as `checkQuery` throws for a query it refuses. */
export function errorFrom(err: unknown): Response<ErrorBody> {
  if (err instanceof AnkhError && err.code in ERROR_STATUS) {
    return errorResponse(err.code as ErrorCode, err.message.slice(err.code.length + 2));
  }
  return errorResponse('error', err instanceof Error ? err.message : undefined);
}

/** The relay's answer to `POST /records` (05 §2.1). */
export function publishResponse(id: string, r: PutResult): Response<PublishBody | ErrorBody> {
  // A kind that isn't stored: accepted, with no Location, since no query would find it (05 §2.1).
  if (r.ok && 'stored' in r) return { status: 202, body: { id } };
  if (r.ok) {
    const body: PublishBody = { id };
    if (r.duplicate) body.duplicate = true;
    if (r.forked) body.forked = r.forked;
    return { status: r.duplicate ? 200 : 201, body };
  }
  if (r.code === 'missing') return errorResponse('missing', r.message, { missing: r.missing });
  if (r.code === 'key-missing') return errorResponse('key-missing', r.message, { key: r.key });
  if (r.code === 'kind-missing') return errorResponse('kind-missing', r.message, { kind: r.kind });
  if (r.code === 'work-required') return errorResponse('work-required', r.message, { work: r.work });
  if (r.code === 'space-missing') return errorResponse('space-missing', r.message, { space: r.space });
  return errorResponse(r.code, r.message);
}

/** The relay's answer to `PUT /ipfs/<kind>` (05 §6): `201` for a kind it learned, `200` for one it knew. */
export function definitionResponse(cid: string, r: DefinitionResult): Response<DefinitionBody | ErrorBody> {
  if (!r.ok) return errorResponse(r.code, r.message);
  const body: DefinitionBody = { cid };
  if (r.duplicate) body.duplicate = true;
  if (r.unindexed) body.unindexed = r.unindexed;
  return { status: r.duplicate ? 200 : 201, body };
}

/** The media type of a block's bytes, as a trustless gateway serves them when asked for the block (05 §6.1). */
export const RAW_BLOCK = 'application/vnd.ipld.raw';

/**
 * The media type a kind's definition is given in with `PUT /ipfs/<kind>`
 * (05 §6.2): it says what the bytes are for, which the CID can't, since a
 * definition is JSON like any other document.
 */
export const KIND_TYPE = 'application/vnd.ankh.kind+json';

/** The media types a relay takes at `PUT /ipfs/<cid>` (05 §6.2): only definitions, for now. */
export const PUT_TYPES: readonly string[] = [KIND_TYPE];

/**
 * 05 §6.2: the media type of a `PUT` to `/ipfs/<cid>`, from its
 * `Content-Type`, lowercased and without parameters; undefined without one.
 */
export function putType(contentType: string | undefined): string | undefined {
  const type = contentType?.split(';')[0]!.trim().toLowerCase();
  return type || undefined;
}

/**
 * 05 §6.2: the relay's refusal of a `PUT` to `/ipfs/<cid>` whose
 * `Content-Type` isn't a type it takes there, `415` with `invalid` as HTTP's
 * own errors are (05 §1.6); undefined if it takes it.
 */
export function putTypeRefusal(contentType: string | undefined): Response<ErrorBody> | undefined {
  const type = putType(contentType);
  if (type !== undefined && PUT_TYPES.includes(type)) return undefined;
  return {
    status: 415,
    body: { error: 'invalid', message: `this relay takes ${PUT_TYPES.join(', ')} at /ipfs/, and the request is ${type === undefined ? 'without a Content-Type' : type}` },
  };
}

/**
 * 05 §6: does a request to `/ipfs/<cid>` ask for the block's raw bytes, as
 * IPFS's trustless gateways answer (`?format=raw`, or an `Accept` naming
 * `application/vnd.ipld.raw`), rather than JSON? The bytes are the same
 * either way; only `Content-Type` differs.
 */
export function wantsRawBlock(accept: string | undefined, format: string | null): boolean {
  if (format === 'raw') return true;
  if (!accept) return false;
  return accept.split(',').some((part) => {
    const [type, ...params] = part.split(';').map((x) => x.trim().toLowerCase());
    const q = params.map((p) => /^q=([\d.]+)$/.exec(p)?.[1]).find((x) => x !== undefined);
    return type === RAW_BLOCK && (q === undefined || Number(q) > 0);
  });
}

/**
 * Does a request with this `Accept` ask for its query's answer as a stream
 * (05 §2.5)? Only when it names `text/event-stream` with a `q` other than 0:
 * wildcards, such as `text/*` and the one that matches anything, and no
 * header at all get JSON, so the client decides, not the relay.
 */
export function wantsStream(accept: string | undefined): boolean {
  if (!accept) return false;
  for (const part of accept.split(',')) {
    const [type, ...params] = part.split(';').map((x) => x.trim().toLowerCase());
    if (type !== 'text/event-stream') continue;
    const q = params.map((p) => /^q=([\d.]+)$/.exec(p)?.[1]).find((x) => x !== undefined);
    if (q === undefined || Number(q) > 0) return true;
  }
  return false;
}

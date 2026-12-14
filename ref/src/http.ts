// 05 §1.6 and §2.1: what a relay answers over HTTP.

import { AnkhError } from './codec.ts';
import type { Index } from './event.ts';
import type { PutResult } from './store.ts';

/** Each error code's HTTP status (05 §1.6). */
export const ERROR_STATUS = {
  invalid: 400,
  'auth-required': 401,
  blocked: 403,
  restricted: 403,
  'key-revoked': 403,
  'key-expired': 403,
  'not-found': 404,
  missing: 409,
  'key-missing': 409,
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
  /** With `key-missing`: the key digest whose key event the relay doesn't have. */
  key?: string;
}

/** The body of a successful publish (05 §2.1). */
export interface PublishBody {
  id: string;
  duplicate?: true;
  forked?: string[];
  unindexed?: Index;
}

export interface Response<T> {
  status: number;
  body: T;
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

/** The relay's answer to `POST /events` (05 §2.1). */
export function publishResponse(id: string, r: PutResult): Response<PublishBody | ErrorBody> {
  if (r.ok) {
    const body: PublishBody = { id };
    if (r.duplicate) body.duplicate = true;
    if (r.forked) body.forked = r.forked;
    if (r.unindexed) body.unindexed = r.unindexed;
    return { status: r.duplicate ? 200 : 201, body };
  }
  if (r.code === 'missing') return errorResponse('missing', r.message, { missing: r.missing });
  if (r.code === 'key-missing') return errorResponse('key-missing', r.message, { key: r.key });
  return errorResponse(r.code, r.message);
}

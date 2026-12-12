// 05 §1.1: HTTP status semantics at the Ankh application layer.

import { AnkhError } from './codec.ts';

export const STATUS = {
  OK: 200, CREATED: 201, BAD_REQUEST: 400, UNAUTHORIZED: 401, FORBIDDEN: 403,
  CONFLICT: 409, GONE: 410, CONTENT_TOO_LARGE: 413, UNPROCESSABLE_CONTENT: 422,
  TOO_MANY_REQUESTS: 429, INTERNAL_SERVER_ERROR: 500, NOT_IMPLEMENTED: 501,
  SERVICE_UNAVAILABLE: 503,
} as const;

export const REASON = {
  HEAD_CONFLICT: 1, KEY_MISSING: 2, KEY_REVOKED: 3, KEY_EXPIRED: 4, DELETED: 5, EXPIRED: 6,
} as const;

export function isSuccess(code: number): boolean {
  return Number.isInteger(code) && code >= 200 && code <= 299;
}

export type ClosedMessage = ['CLOSED', string, number, { message?: string }?];

/** Map an error from query validation/evaluation to a subscription response. */
export function queryClosedMessage(id: string, error: unknown): ClosedMessage {
  if (error instanceof AnkhError) {
    switch (error.code) {
      case 'invalid': return ['CLOSED', id, STATUS.BAD_REQUEST, { message: error.reason }];
      case 'unsupported': return ['CLOSED', id, STATUS.NOT_IMPLEMENTED, { message: error.reason }];
      case 'limit-exceeded': return ['CLOSED', id, STATUS.UNPROCESSABLE_CONTENT, { message: error.reason }];
    }
  }
  return ['CLOSED', id, STATUS.INTERNAL_SERVER_ERROR];
}

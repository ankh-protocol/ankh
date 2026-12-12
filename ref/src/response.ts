// 05 §1.1: application response codes; transport mappings do not change them.

import { AnkhError } from './codec.ts';

export const STATUS = {
  ACCEPTED: 0, ALREADY_STORED: 1, SUBSCRIPTION_ENDED: 2, INFO: 3,
  INVALID: 10, BLOCKED: 11, RESTRICTED: 12, AUTH_REQUIRED: 13,
  RATE_LIMITED: 14, UNSUPPORTED: 15, INTERNAL_ERROR: 16, LIMIT_EXCEEDED: 17,
  KEY_MISSING: 20, KEY_REVOKED: 21, KEY_EXPIRED: 22, CONFLICT: 23,
  DELETED: 24, EXPIRED: 25,
} as const;

/** Unknown codes are never successful, regardless of the diagnostic text. */
export function isSuccess(code: number): boolean {
  return code === STATUS.ACCEPTED || code === STATUS.ALREADY_STORED;
}

export type ClosedMessage = ['CLOSED', string, number, { message?: string }?];

/** Map an error from query validation/evaluation to a subscription response. */
export function queryClosedMessage(id: string, error: unknown): ClosedMessage {
  if (error instanceof AnkhError) {
    switch (error.code) {
      case 'invalid': return ['CLOSED', id, STATUS.INVALID, { message: error.reason }];
      case 'unsupported': return ['CLOSED', id, STATUS.UNSUPPORTED, { message: error.reason }];
      case 'limit-exceeded': return ['CLOSED', id, STATUS.LIMIT_EXCEEDED, { message: error.reason }];
    }
  }
  return ['CLOSED', id, STATUS.INTERNAL_ERROR];
}

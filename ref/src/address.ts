// 01 §8 and 04 §6.1: `ankh:` URIs: addresses, `ankh:<identity>/<kind>/<slot>`,
// and regular records by id, `ankh:<identity>/<id>`.

import { isIdentity } from './algs.ts';
import { decodeSlot, encodeSlot, isDigest } from './codec.ts';

/** 04 §1: a slot is at most 512 characters. */
export const MAX_SLOT_LENGTH = 512;

const SCHEME = 'ankh:';

/** 01 §8: an address as one string, `ankh:<author>/<kind>/<slot>`, with the slot percent-encoded. */
export function formatAddress(author: string, kind: string, slot: string): string {
  return `${SCHEME}${author}/${kind}/${encodeSlot(slot)}`;
}

/**
 * 01 §8: the parts of an address in its one canonical form: an identity, a
 * kind (a digest, 04 §5.1) and a slot. Undefined if it isn't one.
 */
export function parseAddress(s: unknown): { author: string; kind: string; slot: string } | undefined {
  if (typeof s !== 'string' || !s.startsWith(SCHEME)) return undefined;
  const parts = s.slice(SCHEME.length).split('/');
  if (parts.length !== 3) return undefined;
  const [author, kind, encoded] = parts as [string, string, string];
  const slot = decodeSlot(encoded);
  if (!isIdentity(author) || !isDigest(kind) || slot === undefined || [...slot].length > MAX_SLOT_LENGTH) return undefined;
  return { author, kind, slot };
}

/** Is this an address in its one form? */
export function isAddress(x: unknown): x is string {
  return parseAddress(x) !== undefined;
}

/** 01 §8: a record by id as one string, `ankh:<author>/<id>`. */
export function formatRecordUri(author: string, id: string): string {
  return `${SCHEME}${author}/${id}`;
}

/** 01 §8: the author and id of a record's URI by id. Undefined if it isn't one. */
export function parseRecordUri(s: unknown): { author: string; id: string } | undefined {
  if (typeof s !== 'string' || !s.startsWith(SCHEME)) return undefined;
  const parts = s.slice(SCHEME.length).split('/');
  if (parts.length !== 2) return undefined;
  const [author, id] = parts as [string, string];
  if (!isIdentity(author) || !isDigest(id)) return undefined;
  return { author, id };
}

/** 04 §5.3: a record's URI, by address or by id, in its one form. */
export function isRecordUri(x: unknown): x is string {
  return parseAddress(x) !== undefined || parseRecordUri(x) !== undefined;
}

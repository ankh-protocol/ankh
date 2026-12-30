// 08 §5: cursors, which say where a page ended. That may be at a record that
// whoever asks can't read, where a store stopped reading, so they're encrypted
// with a key that only the store has. One is good only for the query it's of.

import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import type { Position } from './backend.ts';
import { b64u, canonical, canonicalQuery, concat, fail, isCid, isTimestamp, utf8 } from './codec.ts';
import type { Query, Scalar } from './query.ts';
import { box, unbox } from './sealed.ts';

/** The fewest bytes of a position before it's encrypted. More are padded to a power of two, as a length tells of a sort value. */
const MIN_PADDED = 256;

/** What a cursor is good for: its query, but for what may change from page to page (08 §5). */
function boundTo({ limit: _, fields: __, include: ___, ...query }: Query): Uint8Array {
  return utf8(canonicalQuery(query));
}

/** A cursor for a position. The same one each time, so that what caches a page by its URL can. */
export function encodeCursor(key: Uint8Array, q: Query, p: Position): string {
  const aad = boundTo(q);
  const text = canonical([p.value ?? null, p.id, ...(p.published === undefined ? [] : [p.published])]);
  const length = utf8(text).length;
  const m = utf8(text + ' '.repeat(2 ** Math.ceil(Math.log2(Math.max(MIN_PADDED, length))) - length));
  // Of the query and the position, so no two have the same salt, nor one two of them.
  return b64u.encode(box(key, aad, m, hmac(sha256, key, concat(sha256(aad), m)).slice(0, 24)));
}

/** The position of a cursor made with this key for this query. Throws `invalid:` for any other. */
export function decodeCursor(key: Uint8Array, q: Query, s: string): Position {
  try {
    const m = unbox(key, boundTo(q), b64u.decode(s));
    const [value, id, published] = JSON.parse(new TextDecoder().decode(m)) as [Scalar | null, string, string?];
    if (typeof id !== 'string' || !isCid(id) || (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) || (published !== undefined && !isTimestamp(published))) throw new Error();
    return { value: value ?? undefined, id, ...(published === undefined ? {} : { published }) };
  } catch {
    return fail('invalid', 'not a cursor this relay made for this query');
  }
}

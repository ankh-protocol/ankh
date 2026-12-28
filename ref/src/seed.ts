// 01 §10: the seed that an identity is kept as, and its text. As a picture, it's in picture/.

import { b64u, concat, fail, H, utf8 } from './codec.ts';

export const SEED_BYTES = 24;
const CHECK_BYTES = 3;
const SCHEME = 'ankh-secret:';

/** The characters of base64url (RFC 4648 §5), in order. */
export const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export const newSeed = (): Uint8Array => crypto.getRandomValues(new Uint8Array(SEED_BYTES));

const checkOf = (seed: Uint8Array) => H(concat(utf8('ankh/v1/seed'), seed)).slice(0, CHECK_BYTES);

/** A seed and its check, as 36 characters: what follows `ankh-secret:`, and the first signs of its picture. */
export function secretText(seed: Uint8Array): string {
  if (seed.length !== SEED_BYTES) fail('invalid', `seed: must be ${SEED_BYTES} bytes`);
  return b64u.encode(concat(seed, checkOf(seed)));
}

/** The seed that 36 characters are, or undefined if its check doesn't agree. */
export function seedOf(text: string): Uint8Array | undefined {
  if (!/^[\w-]{36}$/.test(text)) return undefined;
  const seed = b64u.decode(text).slice(0, SEED_BYTES);
  return secretText(seed) === text ? seed : undefined;
}

export const formatSecret = (seed: Uint8Array): string => SCHEME + secretText(seed);

/** A seed from its text, as someone types or pastes it: with white space, or without `ankh-secret:`. */
export function parseSecret(typed: string): Uint8Array {
  const text = typed.replace(/\s+/g, '');
  return seedOf(text.startsWith(SCHEME) ? text.slice(SCHEME.length) : text) ?? fail('invalid', 'secret: must be ankh-secret: and 36 characters whose check agrees');
}

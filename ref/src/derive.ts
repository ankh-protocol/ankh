// 12 §2.6 and §2.9: secrets from an identity's derivation key, for its apps and
// its Nostr key. Each use has a label of its own, so none can ask for another's.

import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { schnorr } from '@noble/curves/secp256k1.js';
import { concat, fail, hex, utf8 } from './codec.ts';

const NUL = new Uint8Array(1);
const secret = (ikm: Uint8Array, info: Uint8Array) => hkdf(sha256, ikm, undefined, info, 32);

/** 03 §10: the derivation key of a seed. */
export function derivationKey(seed: Uint8Array): Uint8Array {
  return secret(seed, utf8('ankh/v1/derive'));
}

/** 12 §2.6: `derive`. The transport gives `namespace`, never the client's params; `info` is the client's. */
export function deriveSecret(derivationKey: Uint8Array, namespace: string, info: unknown): Uint8Array {
  if (typeof info !== 'string' || !info.isWellFormed()) return fail('invalid', 'info: must be a string');
  const length = [...info].length;
  if (length < 1 || length > 256) fail('invalid', 'info: must be 1 to 256 characters');
  if (info.includes('\0')) fail('invalid', 'info: must have no NUL');
  return secret(derivationKey, concat(utf8('ankh/v1/derive'), NUL, utf8(namespace), NUL, utf8(info)));
}

/** 12 §2.9: an identity's default Nostr key. Signers never give clients `secretKey`. */
export function nostrKeyPair(derivationKey: Uint8Array): { secretKey: Uint8Array; publicKey: string } {
  const secretKey = secret(derivationKey, utf8('ankh/v1/nostr'));
  return { secretKey, publicKey: hex(schnorr.getPublicKey(secretKey)) };
}

// 01 §4–6: algorithms, typed keys, key digests and signatures.

import { ml_dsa44, ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';
import { b64u, digestBytes, fail, H, hex, utf8 } from './codec.ts';

export type SigAlg = 'slh128s' | 'mldsa44' | 'mldsa65';
export type KemAlg = 'mlkem768';
export type Alg = SigAlg | KemAlg;
export type Role = 'controller' | 'device' | 'witness' | 'kem';

const SIG = { slh128s: slh_dsa_sha2_128s, mldsa44: ml_dsa44, mldsa65: ml_dsa65 } as const;

export const PUBLIC_KEY_LENGTH: Record<Alg, number> = {
  slh128s: 32,
  mldsa44: 1312,
  mldsa65: 1952,
  mlkem768: 1184,
};

export const ROLES: Record<Role, readonly Alg[]> = {
  controller: ['slh128s'],
  device: ['mldsa44', 'mldsa65'],
  witness: ['mldsa44', 'mldsa65'],
  kem: ['mlkem768'],
};

export const CONTEXT = {
  keyEvent: 'ankh/v1/key-event',
  receipt: 'ankh/v1/receipt',
  event: 'ankh/v1/event',
} as const;
export type Context = (typeof CONTEXT)[keyof typeof CONTEXT];

export interface TypedKey {
  alg: Alg;
  publicKey: Uint8Array;
}

/** Parse `<tag>:<base64url>`, checking the length and, if given, the role. */
export function parseKey(k: unknown, role?: Role): TypedKey {
  if (typeof k !== 'string') fail('invalid', 'typed key must be a string');
  const i = k.indexOf(':');
  const alg = k.slice(0, i) as Alg;
  if (i < 0 || !(alg in PUBLIC_KEY_LENGTH)) fail('invalid', `unknown key type in ${k.slice(0, 16)}…`);
  if (role && !ROLES[role].includes(alg)) fail('invalid', `${alg} is not allowed for ${role} keys`);
  const publicKey = b64u.decode(k.slice(i + 1), `${alg} key`);
  if (publicKey.length !== PUBLIC_KEY_LENGTH[alg]) fail('invalid', `${alg} key must be ${PUBLIC_KEY_LENGTH[alg]} bytes`);
  return { alg, publicKey };
}

export function formatKey(alg: Alg, publicKey: Uint8Array): string {
  return `${alg}:${b64u.encode(publicKey)}`;
}

/** kd(k) = H(UTF-8(k)). */
export function keyDigest(k: string): string {
  return hex(H(utf8(k)));
}

export function verify(key: string, sig: unknown, digest: string, context: Context): boolean {
  const { alg, publicKey } = parseKey(key);
  if (alg === 'mlkem768') fail('invalid', 'ML-KEM keys cannot sign');
  let sigBytes: Uint8Array;
  try {
    sigBytes = b64u.decode(sig, 'signature');
  } catch {
    return false;
  }
  try {
    return SIG[alg].verify(sigBytes, digestBytes(digest), publicKey, { context: utf8(context) });
  } catch {
    return false;
  }
}

/** A key that can sign. `deterministic` is for test vectors only; use hedged signing otherwise. */
export interface Signer {
  readonly key: string;
  readonly id: string;
  sign(digest: string, context: Context): string;
}

export function signer(alg: SigAlg, seed?: Uint8Array, opts: { deterministic?: boolean } = {}): Signer {
  const scheme = SIG[alg];
  const { publicKey, secretKey } = scheme.keygen(seed);
  const key = formatKey(alg, publicKey);
  return {
    key,
    id: keyDigest(key),
    sign(digest, context) {
      const sig = scheme.sign(digestBytes(digest), secretKey, {
        context: utf8(context),
        ...(opts.deterministic ? { extraEntropy: false } : {}),
      });
      return b64u.encode(sig);
    },
  };
}

export interface KemKeyPair {
  readonly key: string;
  readonly id: string;
  readonly secretKey: Uint8Array;
}

export function kemKeyPair(seed?: Uint8Array): KemKeyPair {
  const { publicKey, secretKey } = ml_kem768.keygen(seed);
  const key = formatKey('mlkem768', publicKey);
  return { key, id: keyDigest(key), secretKey };
}

export { ml_kem768 };

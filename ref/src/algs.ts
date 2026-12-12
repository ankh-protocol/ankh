// 01 §4–6: algorithms, typed keys, key digests and signatures.

import { falcon512padded } from '@noble/post-quantum/falcon.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';
import { b64u, cbor, concat, fail, H, identifier, identifierBytes, utf8 } from './codec.ts';

export type SigAlg = 'slh128s' | 'falcon512';
export type KemAlg = 'mlkem768';
export type Alg = SigAlg | KemAlg;
export type Role = 'root' | 'signing' | 'kem';

export const PUBLIC_KEY_LENGTH: Record<Alg, number> = {
  slh128s: 32,
  falcon512: 897,
  mlkem768: 1184,
};

export const SEED_LENGTH: Record<SigAlg, number> = { slh128s: 48, falcon512: 48 };

export const ROLES: Record<Role, readonly Alg[]> = {
  root: ['slh128s'],
  signing: ['falcon512'],
  kem: ['mlkem768'],
};

export const CONTEXT = {
  event: 'ankh/v1/event',
  key: 'ankh/v1/key',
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

export function keyToWire(k: unknown, role?: Role): [Alg, Uint8Array] {
  const { alg, publicKey } = parseKey(k, role);
  return [alg, publicKey];
}

export function keyDigest(k: string): string {
  return identifier('akey', H(cbor(keyToWire(k))));
}

/** 01 §6: what Falcon signs, since it has no context parameter: context ‖ 0x00 ‖ digest. */
function falconMessage(digest: string, context: Context): Uint8Array {
  return concat(utf8(context), new Uint8Array([0]), identifierBytes('aevt', digest));
}

function verifyBytes(alg: SigAlg, publicKey: Uint8Array, sig: unknown, digest: string, context: Context): boolean {
  let sigBytes: Uint8Array;
  try {
    sigBytes = b64u.decode(sig, 'signature');
  } catch {
    return false;
  }
  try {
    if (alg === 'slh128s') return slh_dsa_sha2_128s.verify(sigBytes, identifierBytes('aevt', digest), publicKey, { context: utf8(context) });
    return falcon512padded.verify(sigBytes, falconMessage(digest, context), publicKey);
  } catch {
    return false;
  }
}

/** Verify a signature by a typed signing key. */
export function verify(key: string, sig: unknown, digest: string, context: Context): boolean {
  const { alg, publicKey } = parseKey(key);
  if (alg === 'mlkem768') fail('invalid', 'ML-KEM keys cannot sign');
  return verifyBytes(alg, publicKey, sig, digest, context);
}

/** Verify a signature by an identity (02 §1). */
export function verifyRoot(identity: string, sig: unknown, digest: string, context: Context): boolean {
  return verifyBytes('slh128s', identifierBytes('ankh', identity), sig, digest, context);
}

/** A key that can sign. `deterministic` is for test vectors only; real signers use fresh randomness. */
export interface Signer {
  /** The typed key. */
  readonly key: string;
  /** Its key digest. */
  readonly id: string;
  sign(digest: string, context: Context): string;
}

/** A root key: the identity is its public key. */
export interface RootSigner extends Signer {
  readonly identity: string;
}

/**
 * Make a signer from a FIPS 205 / Falcon key generation seed. With `deterministic`,
 * SLH-DSA uses its deterministic variant and Falcon draws its nonce and sampler
 * seed from SHA-256(message ‖ secret key ‖ ASCII counter) blocks, the counter
 * counting from 0 across blocks and calls; never do that outside tests.
 */
export function signer(alg: 'slh128s', seed?: Uint8Array, opts?: { deterministic?: boolean }): RootSigner;
export function signer(alg: SigAlg, seed?: Uint8Array, opts?: { deterministic?: boolean }): Signer;
export function signer(alg: SigAlg, seed?: Uint8Array, opts: { deterministic?: boolean } = {}): Signer | RootSigner {
  if (alg === 'slh128s') {
    const { publicKey, secretKey } = slh_dsa_sha2_128s.keygen(seed);
    const key = formatKey(alg, publicKey);
    return {
      key,
      id: keyDigest(key),
      identity: identifier('ankh', publicKey),
      sign(digest, context) {
        return b64u.encode(
          slh_dsa_sha2_128s.sign(identifierBytes('aevt', digest), secretKey, {
            context: utf8(context),
            ...(opts.deterministic ? { extraEntropy: false } : {}),
          }),
        );
      },
    };
  }
  const { publicKey, secretKey } = falcon512padded.keygen(seed);
  const key = formatKey(alg, publicKey);
  return {
    key,
    id: keyDigest(key),
    sign(digest, context) {
      const msg = falconMessage(digest, context);
      if (!opts.deterministic) return b64u.encode(falcon512padded.sign(msg, secretKey));
      let counter = 0;
      const random = (n = 0) => {
        const out: Uint8Array[] = [];
        for (let have = 0; have < n; have += 32) out.push(H(concat(msg, secretKey, utf8(String(counter++)))));
        return concat(...out).slice(0, n);
      };
      // noble's Falcon takes a `random` hook for reproducing vectors; its exported type doesn't list it.
      const withRandom = { random } as unknown as Parameters<typeof falcon512padded.sign>[2];
      return b64u.encode(falcon512padded.sign(msg, secretKey, withRandom));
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

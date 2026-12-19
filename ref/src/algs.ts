// 01 §4–6: algorithms, keys as did:key DIDs, key digests and signatures.

import { falcon512padded } from '@noble/post-quantum/falcon.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';
import { b58, b64u, concat, digest, digestBytes, fail, H, utf8, varint } from './codec.ts';

/**
 * The algorithms, by this implementation's own short names. `falcon512` is
 * Falcon-512 as submitted to NIST's third round: a placeholder for FN-DSA-512
 * until FIPS 206 is published (01 §4).
 */
export type SigAlg = 'slh128s' | 'falcon512';
export type KemAlg = 'mlkem768';
export type Alg = SigAlg | KemAlg;
export type Role = 'root' | 'signing' | 'kem';

export const PUBLIC_KEY_LENGTH: Record<Alg, number> = {
  slh128s: 32,
  falcon512: 897,
  mlkem768: 1184,
};

/** 01 §4: each algorithm's multicodec code. `falcon-512-pub` is requested in multiformats/multicodec#419. */
export const MULTICODEC: Record<Alg, number> = {
  slh128s: 0x1220, // slhdsa-sha2-128s-pub
  falcon512: 0x1230, // falcon-512-pub
  mlkem768: 0x120c, // mlkem-768-pub
};

/** 01 §4: each algorithm's multicodec name, as queries give a record's in `meta.alg` (05 §2.2). */
export const MULTICODEC_NAME: Record<Alg, string> = {
  slh128s: 'slhdsa-sha2-128s-pub',
  falcon512: 'falcon-512-pub',
  mlkem768: 'mlkem-768-pub',
};

export const SEED_LENGTH: Record<SigAlg, number> = { slh128s: 48, falcon512: 48 };

export const ROLES: Record<Role, readonly Alg[]> = {
  root: ['slh128s'],
  signing: ['falcon512'],
  kem: ['mlkem768'],
};

export const CONTEXT = {
  record: 'ankh/v1/record',
} as const;
export type Context = (typeof CONTEXT)[keyof typeof CONTEXT];

export interface TypedKey {
  alg: Alg;
  publicKey: Uint8Array;
}

const DID_KEY = 'did:key:z';

/**
 * 01 §5: parse a key written as `did:key:z<base58btc(varint(code) ‖ key)>`,
 * checking its code, its length, that it is in its one canonical form and,
 * if given, its role.
 */
export function parseKey(k: unknown, role?: Role): TypedKey {
  if (typeof k !== 'string' || !k.startsWith(DID_KEY)) fail('invalid', 'a key must be a did:key with base58btc (did:key:z…)');
  const bytes = b58.decode(k.slice(DID_KEY.length), 'did:key');
  const alg = (Object.keys(MULTICODEC) as Alg[]).find((a) => {
    const prefix = varint(MULTICODEC[a]);
    return prefix.every((b, i) => bytes[i] === b);
  });
  if (!alg) fail('invalid', `unknown key type in ${k.slice(0, 16)}…`);
  if (role && !ROLES[role].includes(alg)) fail('invalid', `${alg} is not allowed for ${role} keys`);
  const publicKey = bytes.slice(varint(MULTICODEC[alg]).length);
  if (publicKey.length !== PUBLIC_KEY_LENGTH[alg]) fail('invalid', `${alg} key must be ${PUBLIC_KEY_LENGTH[alg]} bytes`);
  return { alg, publicKey };
}

/** 01 §5: a public key as a did:key. */
export function formatKey(alg: Alg, publicKey: Uint8Array): string {
  return DID_KEY + b58.encode(concat(varint(MULTICODEC[alg]), publicKey));
}

/** 02 §1: is this an identity, the did:key of an slh128s root key? */
export function isIdentity(x: unknown): x is string {
  try {
    parseKey(x, 'root');
    return true;
  } catch {
    return false;
  }
}

/**
 * 02 §1: the root key an identity names, as a did:key. This draft defines only
 * did:key identities, each its own root; undefined for anything else.
 */
export function rootOf(identity: string): string | undefined {
  return isIdentity(identity) ? identity : undefined;
}

/** kd(k) = H(UTF-8(k)), where k is the key's did:key. */
export function keyDigest(k: string): string {
  return digest(utf8(k));
}

/** 01 §6: what Falcon signs, since it has no context parameter: context ‖ 0x00 ‖ digest. */
function falconMessage(digest: string, context: Context): Uint8Array {
  return concat(utf8(context), new Uint8Array([0]), digestBytes(digest));
}

function verifyBytes(alg: SigAlg, publicKey: Uint8Array, sig: unknown, digest: string, context: Context): boolean {
  let sigBytes: Uint8Array;
  try {
    sigBytes = b64u.decode(sig, 'signature');
  } catch {
    return false;
  }
  try {
    if (alg === 'slh128s') return slh_dsa_sha2_128s.verify(sigBytes, digestBytes(digest), publicKey, { context: utf8(context) });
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

/** Verify a signature by a root key, written as its did:key (02 §1). */
export function verifyRoot(root: string, sig: unknown, digest: string, context: Context): boolean {
  let publicKey: Uint8Array;
  try {
    publicKey = parseKey(root, 'root').publicKey;
  } catch {
    return false;
  }
  return verifyBytes('slh128s', publicKey, sig, digest, context);
}

/** A key that can sign. `deterministic` is for test vectors only; real signers use fresh randomness. */
export interface Signer {
  /** The key, as a did:key. */
  readonly key: string;
  /** Its key digest. */
  readonly id: string;
  sign(digest: string, context: Context): string;
}

/** A root key. A did:key identity is its own root, so `identity` and `key` are the same string. */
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
      identity: key,
      sign(digest, context) {
        return b64u.encode(
          slh_dsa_sha2_128s.sign(digestBytes(digest), secretKey, {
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

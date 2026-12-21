// 01 §4–6: algorithms, keys as did:key DIDs, key CIDs and signatures.

import { falcon512padded } from '@noble/post-quantum/falcon.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';
import { b58, b64u, concat, rawCid, cidBytes, fail, H, utf8, varint } from './codec.ts';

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

/** 01 §5: the most bytes of public key a well-formed did:key of a type this version doesn't support holds. */
export const MAX_KEY_BYTES = 4096;

/** A did:key's multicodec code and public key, if it is well-formed (01 §5), of a type this version supports or not. */
function decodeKey(k: unknown): { code: number; publicKey: Uint8Array } | undefined {
  // 9 bytes of code and 4,096 of key, which base58btc writes in at most 5,606 characters.
  if (typeof k !== 'string' || !k.startsWith(DID_KEY) || k.length > DID_KEY.length + 5_606) return undefined;
  let bytes: Uint8Array;
  try {
    bytes = b58.decode(k.slice(DID_KEY.length), 'did:key');
  } catch {
    return undefined;
  }
  let code = 0;
  for (let i = 0; i < 9 && i < bytes.length; i++) {
    const b = bytes[i]!;
    code += (b & 0x7f) * 2 ** (7 * i);
    if (b & 0x80) continue;
    if ((b === 0 && i > 0) || !Number.isSafeInteger(code)) return undefined;
    const publicKey = bytes.slice(i + 1);
    return publicKey.length >= 1 && publicKey.length <= MAX_KEY_BYTES ? { code, publicKey } : undefined;
  }
  return undefined;
}

/** This version's algorithm for a multicodec code, if it has one. */
function algOf(code: number): Alg | undefined {
  return (Object.keys(MULTICODEC) as Alg[]).find((a) => MULTICODEC[a] === code);
}

/**
 * 01 §5: parse a key written as `did:key:z<base58btc(varint(code) ‖ key)>`,
 * checking its code, its length, that it is in its one canonical form and,
 * if given, its role. Throws `unsupported:` for a well-formed key of a type
 * this version doesn't have (01 §4), which a later version may add, and
 * `invalid:` for anything else.
 */
export function parseKey(k: unknown, role?: Role): TypedKey {
  if (typeof k !== 'string' || !k.startsWith(DID_KEY)) fail('invalid', 'a key must be a did:key with base58btc (did:key:z…)');
  const bytes = b58.decode(k.slice(DID_KEY.length), 'did:key');
  const alg = (Object.keys(MULTICODEC) as Alg[]).find((a) => {
    const prefix = varint(MULTICODEC[a]);
    return prefix.every((b, i) => bytes[i] === b);
  });
  if (!alg) {
    if (decodeKey(k)) fail('unsupported', `a key of a type this version doesn't support, in ${k.slice(0, 16)}…`);
    fail('invalid', `not a did:key in its one form: ${k.slice(0, 16)}…`);
  }
  if (role && !ROLES[role].includes(alg)) fail('invalid', `${alg} is not allowed for ${role} keys`);
  const publicKey = bytes.slice(varint(MULTICODEC[alg]).length);
  if (publicKey.length !== PUBLIC_KEY_LENGTH[alg]) fail('invalid', `${alg} key must be ${PUBLIC_KEY_LENGTH[alg]} bytes`);
  return { alg, publicKey };
}

/**
 * 01 §5: is this a well-formed key: a did:key of a type in 01 §4, in its
 * role if one is given, or of a type this version doesn't support?
 */
export function isWellFormedKey(k: unknown, role?: Role): k is string {
  const d = decodeKey(k);
  if (!d) return false;
  const alg = algOf(d.code);
  if (alg === undefined) return true;
  return d.publicKey.length === PUBLIC_KEY_LENGTH[alg] && (role === undefined || ROLES[role].includes(alg));
}

/**
 * A key's type as its multicodec name (01 §4), as queries give it in
 * `meta.alg` and `meta.root` (05 §2.2); undefined for a type this version
 * doesn't support, whose name it doesn't know, or a value that isn't a key.
 */
export function keyTypeName(k: string): string | undefined {
  const d = decodeKey(k);
  const alg = d && algOf(d.code);
  return alg && d.publicKey.length === PUBLIC_KEY_LENGTH[alg] ? MULTICODEC_NAME[alg] : undefined;
}

/**
 * 02 §1: a well-formed identity, a DID as DID Core writes one, of at most
 * 256 characters: a method of lowercase letters and digits, and a
 * method-specific id of letters, digits, `.`, `-`, `_` and percent-escapes,
 * in segments separated by `:`, the last not empty.
 */
const DID = /^did:[a-z0-9]+:(?:[A-Za-z0-9._-]|%[0-9A-Fa-f]{2})*(?::(?:[A-Za-z0-9._-]|%[0-9A-Fa-f]{2})*)*$/;

/** 02 §1: is this a well-formed identity, supported or not? A did:key holds a root key, or one of a type this version doesn't support. */
export function isWellFormedIdentity(x: unknown): x is string {
  if (typeof x !== 'string' || x.length > 256 || !DID.test(x) || x.endsWith(':')) return false;
  return didMethod(x) !== 'key' || isWellFormedKey(x, 'root');
}

/** 02 §1: the DID method of an identity, as `meta.did` gives it (05 §2.2): `key` for a did:key. */
export function didMethod(identity: string): string | undefined {
  return /^did:([a-z0-9]+):/.exec(identity)?.[1];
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

/** kc(k) = H(UTF-8(k)), where k is the key's did:key. */
export function keyCid(k: string): string {
  return rawCid(utf8(k));
}

/** 01 §6: what Falcon signs, since it has no context parameter: context ‖ 0x00 ‖ CID. */
function falconMessage(cid: string, context: Context): Uint8Array {
  return concat(utf8(context), new Uint8Array([0]), cidBytes(cid));
}

function verifyBytes(alg: SigAlg, publicKey: Uint8Array, sig: unknown, cid: string, context: Context): boolean {
  let sigBytes: Uint8Array;
  try {
    sigBytes = b64u.decode(sig, 'signature');
  } catch {
    return false;
  }
  try {
    if (alg === 'slh128s') return slh_dsa_sha2_128s.verify(sigBytes, cidBytes(cid), publicKey, { context: utf8(context) });
    return falcon512padded.verify(sigBytes, falconMessage(cid, context), publicKey);
  } catch {
    return false;
  }
}

/** Verify a signature by a typed signing key. */
export function verify(key: string, sig: unknown, cid: string, context: Context): boolean {
  const { alg, publicKey } = parseKey(key);
  if (alg === 'mlkem768') fail('invalid', 'ML-KEM keys cannot sign');
  return verifyBytes(alg, publicKey, sig, cid, context);
}

/** Verify a signature by a root key, written as its did:key (02 §1). */
export function verifyRoot(root: string, sig: unknown, cid: string, context: Context): boolean {
  let publicKey: Uint8Array;
  try {
    publicKey = parseKey(root, 'root').publicKey;
  } catch {
    return false;
  }
  return verifyBytes('slh128s', publicKey, sig, cid, context);
}

/** A key that can sign. `deterministic` is for test vectors only; real signers use fresh randomness. */
export interface Signer {
  /** The key, as a did:key. */
  readonly key: string;
  /** Its key CID. */
  readonly id: string;
  sign(cid: string, context: Context): string;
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
      id: keyCid(key),
      identity: key,
      sign(cid, context) {
        return b64u.encode(
          slh_dsa_sha2_128s.sign(cidBytes(cid), secretKey, {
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
    id: keyCid(key),
    sign(cid, context) {
      const msg = falconMessage(cid, context);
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
  return { key, id: keyCid(key), secretKey };
}

export { ml_kem768 };

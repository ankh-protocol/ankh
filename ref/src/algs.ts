// 01 §4–6: algorithms, keys as did:key DIDs, and signatures.

import { falcon512padded } from '@noble/post-quantum/falcon.js';
import { ml_kem768_x25519 } from '@noble/post-quantum/hybrid.js';
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';
import { base58 } from '@scure/base';
import { b64u, cidBytes, cidOf, concat, fail, H, utf8, varint } from './codec.ts';

/**
 * The algorithms, by this implementation's own short names. `falcon512` is
 * Falcon-512 as submitted to NIST's third round (01 §4).
 */
export type SigAlg = 'slh128s' | 'falcon512';
export type KemAlg = 'xwing';
export type Alg = SigAlg | KemAlg;
export type Role = 'root' | 'signing' | 'encryption';

export const PUBLIC_KEY_LENGTH: Record<Alg, number> = {
  slh128s: 32,
  falcon512: 897,
  xwing: 1216,
};

/** 01 §4: each algorithm's multicodec code. */
export const MULTICODEC: Record<Alg, number> = {
  slh128s: 0x1220, // slhdsa-sha2-128s-pub
  falcon512: 0x1230, // falcon-512-pub
  xwing: 0x120e, // mlkem-768-x25519-pub
};

/** 01 §4: each algorithm's multicodec name, as queries give a record's in `meta.alg` (05 §2.2). */
export const MULTICODEC_NAME: Record<Alg, string> = {
  slh128s: 'slhdsa-sha2-128s-pub',
  falcon512: 'falcon-512-pub',
  xwing: 'mlkem-768-x25519-pub',
};

export const SEED_LENGTH: Record<SigAlg, number> = { slh128s: 48, falcon512: 48 };

export const ROLES: Record<Role, readonly Alg[]> = {
  root: ['slh128s'],
  signing: ['falcon512'],
  encryption: ['xwing'],
};

export const CONTEXT = {
  record: 'ankh/v1/record',
} as const;
export type Context = (typeof CONTEXT)[keyof typeof CONTEXT];

export interface TypedKey {
  alg: Alg;
  publicKey: Uint8Array;
}

const DID_KEY = 'did:key:';

/** 01 §5: the most bytes of public key a well-formed did:key of a type this version doesn't support holds. */
export const MAX_KEY_BYTES = 4096;

/** 01 §5: the most bytes, code and key, of a well-formed did:key in base58btc, which did:key gives only classical keys. */
export const MAX_BASE58_KEY_BYTES = 256;

/**
 * A did:key's multibase, multicodec code and public key, if it is
 * well-formed (01 §5), of a type this version supports or not: `u` and
 * base64url, or `z` and base58btc, the two did:key allows, each the one
 * string of its bytes.
 */
function decodeKey(k: unknown): { base: 'u' | 'z'; code: number; publicKey: Uint8Array } | undefined {
  if (typeof k !== 'string' || !k.startsWith(DID_KEY)) return undefined;
  const base = k[DID_KEY.length];
  const value = k.slice(DID_KEY.length + 1);
  let bytes: Uint8Array;
  if (base === 'u') {
    // 9 bytes of code and 4,096 of key, which base64url writes in at most 5,474 characters.
    if (value.length > 5_474) return undefined;
    try {
      bytes = b64u.decode(value, 'did:key');
    } catch {
      return undefined;
    }
  } else if (base === 'z') {
    // 256 bytes, which base58btc writes in at most 350 characters.
    if (value.length > 350 || !/^[1-9A-HJ-NP-Za-km-z]+$/.test(value)) return undefined;
    try {
      bytes = base58.decode(value);
    } catch {
      return undefined;
    }
    if (bytes.length > MAX_BASE58_KEY_BYTES || base58.encode(bytes) !== value) return undefined;
  } else {
    return undefined;
  }
  let code = 0;
  for (let i = 0; i < 9 && i < bytes.length; i++) {
    const b = bytes[i]!;
    code += (b & 0x7f) * 2 ** (7 * i);
    if (b & 0x80) continue;
    // Nine bytes write up to 2^63 - 1, all well-formed; a code past 2^53 is kept
    // only roughly, which can't make it one the table names (01 §5).
    if (b === 0 && i > 0) return undefined;
    const publicKey = bytes.slice(i + 1);
    return publicKey.length >= 1 && publicKey.length <= MAX_KEY_BYTES ? { base, code, publicKey } : undefined;
  }
  return undefined;
}

/** This version's algorithm for a multicodec code, if it has one. */
function algOf(code: number): Alg | undefined {
  return (Object.keys(MULTICODEC) as Alg[]).find((a) => MULTICODEC[a] === code);
}

/**
 * 01 §5: parse a key written as `did:key:u<base64url(varint(code) ‖ key)>`,
 * checking its code, its length, that it is in its one canonical form and,
 * if given, its role. Throws `unsupported:` for a well-formed key of a type
 * this version doesn't have (01 §4), which a later version may add, and
 * `invalid:` for anything else.
 */
export function parseKey(k: unknown, role?: Role): TypedKey {
  const d = decodeKey(k);
  if (typeof k !== 'string' || !d) fail('invalid', 'a key must be a did:key in its one form (did:key:u…)');
  const alg = algOf(d.code);
  if (!alg) fail('unsupported', `a key of a type this version doesn't support, in ${k.slice(0, 16)}…`);
  if (d.base !== 'u') fail('invalid', `a ${alg} did:key is written in base64url (did:key:u…)`);
  if (role && !ROLES[role].includes(alg)) fail('invalid', `${alg} is not allowed for ${role} keys`);
  if (d.publicKey.length !== PUBLIC_KEY_LENGTH[alg]) fail('invalid', `${alg} key must be ${PUBLIC_KEY_LENGTH[alg]} bytes`);
  return { alg, publicKey: d.publicKey };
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
  return d.base === 'u' && d.publicKey.length === PUBLIC_KEY_LENGTH[alg] && (role === undefined || ROLES[role].includes(alg));
}

/**
 * A key's type as its multicodec name (01 §4), as queries give it in
 * `meta.alg` and `meta.root` (05 §2.2); undefined for a type this version
 * doesn't support, whose name it doesn't know, or a value that isn't a key.
 */
export function keyTypeName(k: string): string | undefined {
  const d = decodeKey(k);
  const alg = d && algOf(d.code);
  return alg && d.base === 'u' && d.publicKey.length === PUBLIC_KEY_LENGTH[alg] ? MULTICODEC_NAME[alg] : undefined;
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
  return DID_KEY + 'u' + b64u.encode(concat(varint(MULTICODEC[alg]), publicKey));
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
 * 02 §1.1: nobody, the author of the records of kinds with `author` `null`,
 * whose key and sig are null (04 §1.4).
 */
export const NOBODY = 'did:null:null';

/**
 * 02 §1: the root key an identity names, as a did:key. This draft defines only
 * did:key identities, each its own root; undefined for anything else.
 */
export function rootOf(identity: string): string | undefined {
  return isIdentity(identity) ? identity : undefined;
}

/**
 * 03 §1: the slot of the key record that issues signing key `k`, which records
 * signed with it name in `key`: D({"key": k}), or with limits, D({"allow": allow, "key": k}).
 */
export function keySlot(k: string, allow?: unknown[]): string {
  return cidOf(allow === undefined ? { key: k } : { allow, key: k });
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
  if (alg === 'xwing') fail('invalid', 'X-Wing keys cannot sign');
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
  /** What records it signs name in `key`: the slot of the key record that issues it, unlimited (03 §1). */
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
      id: keySlot(key),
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
    id: keySlot(key),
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
  readonly secretKey: Uint8Array;
}

/** An X-Wing key pair (01 §4), from its 32-byte seed if given. */
export function kemKeyPair(seed?: Uint8Array): KemKeyPair {
  const { publicKey, secretKey } = xwing.keygen(seed);
  const key = formatKey('xwing', publicKey);
  return { key, secretKey };
}

/** X-Wing: ML-KEM-768 with X25519 (01 §4). */
export const xwing = ml_kem768_x25519;

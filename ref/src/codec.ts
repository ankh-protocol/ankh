// 01 Encoding: canonical JSON, digests, base64url, base58btc and percent-encoding.

import canonicalize from 'canonicalize';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { base58, base64urlnopad } from '@scure/base';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** A protocol rule was broken. `code` matches the relay message prefixes where one fits. */
export class AnkhError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

export function fail(code: string, message: string): never {
  throw new AnkhError(code, message);
}

function checkJson(x: unknown, path: string): void {
  if (x === null || typeof x === 'boolean' || typeof x === 'string') {
    if (typeof x === 'string' && !x.isWellFormed()) fail('invalid', `${path}: lone surrogate`);
    return;
  }
  if (typeof x === 'number') {
    if (!Number.isSafeInteger(x) || x < 0) fail('invalid', `${path}: numbers must be integers from 0 to 2^53-1`);
    return;
  }
  if (Array.isArray(x)) {
    x.forEach((v, i) => checkJson(v, `${path}[${i}]`));
    return;
  }
  if (typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype) {
    for (const [k, v] of Object.entries(x)) checkJson(v, `${path}.${k}`);
    return;
  }
  fail('invalid', `${path}: not JSON`);
}

/** C(x): the RFC 8785 canonical form, after checking Ankh's JSON rules. */
export function canonical(x: unknown): string {
  checkJson(x, '$');
  const s = canonicalize(x);
  if (s === undefined) fail('invalid', 'cannot canonicalize');
  return s;
}

export function H(bytes: Uint8Array): Uint8Array {
  return sha256(bytes);
}

export function hex(bytes: Uint8Array): string {
  return bytesToHex(bytes);
}

/**
 * 01 §2: a digest is a CIDv1 in base58btc with the multibase prefix `z`:
 * `z` ‖ base58btc(0x01 ‖ varint(codec) ‖ multihash). The codec says what was
 * hashed: `json` (0x0200) for canonical JSON, the digest of an object, and
 * `raw` (0x55) for other bytes. SHA-256 (`sha2-256`, 0x12, 32 bytes) is the
 * only hash function allowed, so a digest of an object is 51 characters and
 * starts `z3v8Aua`, and a digest of other bytes is 49 and starts `zb2rh`.
 */
export type Codec = 'json' | 'raw';

/** Each codec's bytes before the hash: CIDv1, the codec, then sha2-256 and its length. */
const PREFIX: Record<Codec, Uint8Array> = {
  json: new Uint8Array([0x01, 0x80, 0x04, 0x12, 0x20]),
  raw: new Uint8Array([0x01, 0x55, 0x12, 0x20]),
};
const LENGTH: Record<Codec, number> = { json: 51, raw: 49 };
const BASE58 = /^z[1-9A-HJ-NP-Za-km-z]+$/;

/** A digest's codec and hash, or undefined if it isn't a digest in the one form 01 §2 allows. */
function parseDigest(x: unknown): { codec: Codec; hash: Uint8Array } | undefined {
  if (typeof x !== 'string' || !BASE58.test(x)) return undefined;
  const codec: Codec | undefined = x.length === LENGTH.json ? 'json' : x.length === LENGTH.raw ? 'raw' : undefined;
  if (codec === undefined) return undefined;
  const bytes = base58.decode(x.slice(1));
  const prefix = PREFIX[codec];
  if (bytes.length !== prefix.length + 32 || !prefix.every((b, i) => bytes[i] === b)) return undefined;
  // A base58btc string of the right length and bytes is the one encoding of them.
  return { codec, hash: bytes.subarray(prefix.length) };
}

/** Is this a digest (01 §2), of an object or of other bytes? */
export function isDigest(x: unknown): x is string {
  return parseDigest(x) !== undefined;
}

/** Is this the digest of an object, as record ids and kinds are (01 §2)? */
export function isObjectDigest(x: unknown): x is string {
  return parseDigest(x)?.codec === 'json';
}

/** The multicodec name of the hash function that made a digest, as queries give it in `meta.hash` (05 §2.2). */
export function hashName(d: string): string | undefined {
  return isDigest(d) ? 'sha2-256' : undefined;
}

/** Write a SHA-256 hash as a digest of what it hashed: canonical JSON, or other bytes. */
export function digestFromHash(hash: Uint8Array, codec: Codec): string {
  return 'z' + base58.encode(concat(PREFIX[codec], hash));
}

/** The digest of some bytes that aren't canonical JSON, such as a key's did:key. */
export function digest(bytes: Uint8Array): string {
  return digestFromHash(H(bytes), 'raw');
}

/** The bytes of a digest's CID (37 for an object, 36 for other bytes), which signatures cover. */
export function digestBytes(d: string): Uint8Array {
  const p = parseDigest(d);
  if (p === undefined) fail('invalid', `not a digest: ${d}`);
  return concat(PREFIX[p.codec], p.hash);
}

/** The 32-byte SHA-256 hash in a digest. */
export function digestHash(d: string): Uint8Array {
  const p = parseDigest(d);
  if (p === undefined) fail('invalid', `not a digest: ${d}`);
  return p.hash;
}

/** D(x; omit...): the digest of an object's canonical form without some members. */
export function digestOf(obj: Record<string, unknown>, ...omit: string[]): string {
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) if (!omit.includes(k)) copy[k] = v;
  return digestFromHash(H(utf8ToBytes(canonical(copy))), 'json');
}

export function utf8(s: string): Uint8Array {
  return utf8ToBytes(s);
}

export const b64u = {
  encode(bytes: Uint8Array): string {
    return base64urlnopad.encode(bytes);
  },
  /** Strict: no padding, base64url alphabet, canonical trailing bits. */
  decode(s: unknown, what = 'value'): Uint8Array {
    if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s)) fail('invalid', `${what}: not base64url`);
    let bytes: Uint8Array;
    try {
      bytes = base64urlnopad.decode(s);
    } catch {
      fail('invalid', `${what}: not base64url`);
    }
    if (base64urlnopad.encode(bytes) !== s) fail('invalid', `${what}: non-canonical base64url`);
    return bytes;
  },
};

export const b58 = {
  encode(bytes: Uint8Array): string {
    return base58.encode(bytes);
  },
  /** Strict: the Bitcoin alphabet, and the one encoding of the bytes. */
  decode(s: unknown, what = 'value'): Uint8Array {
    if (typeof s !== 'string' || s === '' || !/^[1-9A-HJ-NP-Za-km-z]*$/.test(s)) fail('invalid', `${what}: not base58btc`);
    const bytes = base58.decode(s);
    if (base58.encode(bytes) !== s) fail('invalid', `${what}: non-canonical base58btc`);
    return bytes;
  },
};

/** 01 §5: an unsigned varint (multiformats unsigned-varint, LEB128). */
export function varint(n: number): Uint8Array {
  const out: number[] = [];
  do {
    let b = n & 0x7f;
    n = Math.floor(n / 128);
    if (n > 0) b |= 0x80;
    out.push(b);
  } while (n > 0);
  return new Uint8Array(out);
}

const UNRESERVED = /^[A-Za-z0-9._~:-]$/;

/**
 * 01 §8: percent-encode a slot for an `ankh:` URI. Every UTF-8 byte except
 * `A–Z a–z 0–9 - . _ ~ :` becomes `%XX` with uppercase hex, so each slot has
 * exactly one encoding.
 */
export function encodeSlot(slot: string): string {
  let out = '';
  for (const ch of slot) {
    if (UNRESERVED.test(ch)) out += ch;
    else for (const b of utf8(ch)) out += '%' + b.toString(16).toUpperCase().padStart(2, '0');
  }
  return out;
}

/** The slot an encoded slot stands for, or undefined if it isn't in the one canonical encoding. */
export function decodeSlot(s: string): string | undefined {
  if (!/^(?:[A-Za-z0-9._~:-]|%[0-9A-F]{2})*$/.test(s)) return undefined;
  let slot: string;
  try {
    const bytes = new Uint8Array([...s.matchAll(/%([0-9A-F]{2})|([^%])/g)].map((m) => (m[1] ? parseInt(m[1], 16) : m[2]!.charCodeAt(0))));
    slot = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
  return encodeSlot(slot) === s ? slot : undefined;
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

// Structural helpers used by the validators.

export function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

export function expectMembers(obj: Record<string, unknown>, required: string[], optional: string[], what: string): void {
  for (const k of required) if (!(k in obj)) fail('invalid', `${what}: missing ${k}`);
  for (const k of Object.keys(obj)) {
    if (!required.includes(k) && !optional.includes(k)) fail('invalid', `${what}: unknown member ${k}`);
  }
}

export function expectInt(x: unknown, min: number, max: number, what: string): number {
  if (typeof x !== 'number' || !Number.isSafeInteger(x) || x < min || x > max) {
    fail('invalid', `${what}: must be an integer from ${min} to ${max}`);
  }
  return x;
}

export function expectArray(x: unknown, min: number, max: number, what: string): unknown[] {
  if (!Array.isArray(x) || x.length < min || x.length > max) {
    fail('invalid', `${what}: must be an array of ${min} to ${max} items`);
  }
  return x;
}

export function expectDistinct(xs: string[], what: string): void {
  if (new Set(xs).size !== xs.length) fail('invalid', `${what}: duplicates`);
}

// 01 §7: timestamps.

const TIMESTAMP = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/;

/** Is this a timestamp in the one profile 01 §7 allows? */
export function isTimestamp(x: unknown): x is string {
  if (typeof x !== 'string' || !TIMESTAMP.test(x)) return false;
  const ms = Date.parse(x);
  // Rejects dates that don't exist and leap seconds, which Date.parse rolls over.
  return Number.isFinite(ms) && new Date(ms).toISOString() === x;
}

export function expectTimestamp(x: unknown, what: string): string {
  if (!isTimestamp(x)) fail('invalid', `${what}: must be a timestamp like 2026-12-11T21:13:20.123Z`);
  return x;
}

/** The timestamp for milliseconds since the epoch (years 0000 to 9999). */
export function timestamp(ms: number): string {
  const s = new Date(ms).toISOString();
  if (!isTimestamp(s)) fail('invalid', `no timestamp for ${ms}`);
  return s;
}

/** Size of an object's canonical form, for a relay's maxRecordBytes (05 §5). */
export function byteLength(obj: unknown): number {
  return utf8(canonical(obj)).length;
}

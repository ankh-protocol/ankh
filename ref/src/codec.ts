// 01 Encoding: canonical JSON, CIDs, base64url, base58btc and percent-encoding.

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
 * 01 §2: a CID is a CIDv1 in base58btc with the multibase prefix `z`:
 * `z` ‖ base58btc(0x01 ‖ varint(codec) ‖ multihash). The codec says what was
 * hashed: `json` (0x0200) for canonical JSON, the CID of an object, and
 * `raw` (0x55) for other bytes. SHA-256 (`sha2-256`, 0x12, 32 bytes) is the
 * only hash function allowed, so a CID of an object is 51 characters and
 * starts `z3v8Aua`, and a CID of other bytes is 49 and starts `zb2rh`.
 */
export type Codec = 'json' | 'raw';

/** Each codec's bytes before the hash: CIDv1, the codec, then sha2-256 and its length. */
const PREFIX: Record<Codec, Uint8Array> = {
  json: new Uint8Array([0x01, 0x80, 0x04, 0x12, 0x20]),
  raw: new Uint8Array([0x01, 0x55, 0x12, 0x20]),
};
const LENGTH: Record<Codec, number> = { json: 51, raw: 49 };
const BASE58 = /^z[1-9A-HJ-NP-Za-km-z]+$/;

/** A CID's codec and hash, or undefined if it isn't a CID in the one form 01 §2 allows. */
function parseCid(x: unknown): { codec: Codec; hash: Uint8Array } | undefined {
  if (typeof x !== 'string' || !BASE58.test(x)) return undefined;
  const codec: Codec | undefined = x.length === LENGTH.json ? 'json' : x.length === LENGTH.raw ? 'raw' : undefined;
  if (codec === undefined) return undefined;
  const bytes = base58.decode(x.slice(1));
  const prefix = PREFIX[codec];
  if (bytes.length !== prefix.length + 32 || !prefix.every((b, i) => bytes[i] === b)) return undefined;
  // A base58btc string of the right length and bytes is the one encoding of them.
  return { codec, hash: bytes.subarray(prefix.length) };
}

/** Is this a CID (01 §2), of an object or of other bytes? */
export function isCid(x: unknown): x is string {
  return parseCid(x) !== undefined;
}

/** Is this the CID of an object, as record ids and kinds are (01 §2)? */
export function isObjectCid(x: unknown): x is string {
  return parseCid(x)?.codec === 'json';
}

/** The prefixes of the CIDs this version supports (01 §2), in lowercase hex, as a query's `accept` names them (05 §2.2). */
export const CID_PREFIXES: readonly string[] = [hex(PREFIX.json), hex(PREFIX.raw)];

/** The `raw` codec (01 §2), whose CIDs name bytes that are no object, so never a record. */
const RAW = 0x55;

/** Read an unsigned varint at `at`: the shortest that writes its number, at most 9 bytes (01 §2). */
function readVarint(bytes: Uint8Array, at: number): { n: number; next: number } | undefined {
  let n = 0;
  for (let i = 0; i < 9 && at + i < bytes.length; i++) {
    const b = bytes[at + i]!;
    n += (b & 0x7f) * 2 ** (7 * i);
    if (b & 0x80) continue;
    // A last byte of 0 after others is a longer varint than the number needs.
    if (b === 0 && i > 0) return undefined;
    return Number.isSafeInteger(n) ? { n, next: at + i + 1 } : undefined;
  }
  return undefined;
}

/**
 * 01 §2: a well-formed CID's codec and prefix, or undefined if it isn't one:
 * `z` and base58btc of CIDv1, a codec, a hash function and a length of 1 to
 * 64, each the shortest varint, then exactly that many bytes of hash. Later
 * versions may add codecs and functions, so this reads any.
 */
export function parseWellFormedCid(x: unknown): { codec: number; prefix: string } | undefined {
  // 1 + 9 + 9 + 1 + 64 bytes at most, which base58btc writes in at most 117 characters.
  if (typeof x !== 'string' || x.length > 118 || !BASE58.test(x)) return undefined;
  const bytes = base58.decode(x.slice(1));
  if ('z' + base58.encode(bytes) !== x || bytes[0] !== 0x01) return undefined;
  const codec = readVarint(bytes, 1);
  const fn = codec && readVarint(bytes, codec.next);
  const length = fn && readVarint(bytes, fn.next);
  if (!codec || !length || length.n < 1 || length.n > 64 || bytes.length !== length.next + length.n) return undefined;
  return { codec: codec.n, prefix: hex(bytes.subarray(0, length.next)) };
}

/** Is this a well-formed CID (01 §2), supported or not? */
export function isWellFormedCid(x: unknown): x is string {
  return parseWellFormedCid(x) !== undefined;
}

/** Is this a well-formed CID that could be a record's id: any codec but `raw` (04 §5.3)? */
export function isWellFormedObjectCid(x: unknown): x is string {
  const p = parseWellFormedCid(x);
  return p !== undefined && p.codec !== RAW;
}

/** A well-formed CID's prefix in lowercase hex, as queries give a record's id's in `meta.cid` (05 §2.2). */
export function cidPrefix(d: string): string | undefined {
  return parseWellFormedCid(d)?.prefix;
}

/** Write a SHA-256 hash as a CID of what it hashed: canonical JSON, or other bytes. */
export function cidFromHash(hash: Uint8Array, codec: Codec): string {
  return 'z' + base58.encode(concat(PREFIX[codec], hash));
}

/** The CID of some bytes that aren't canonical JSON, such as a key's did:key. */
export function rawCid(bytes: Uint8Array): string {
  return cidFromHash(H(bytes), 'raw');
}

/** The bytes of a CID (37 for an object, 36 for other bytes), which signatures cover. */
export function cidBytes(d: string): Uint8Array {
  const p = parseCid(d);
  if (p === undefined) fail('invalid', `not a CID: ${d}`);
  return concat(PREFIX[p.codec], p.hash);
}

/** The 32-byte SHA-256 hash in a CID. */
export function cidHash(d: string): Uint8Array {
  const p = parseCid(d);
  if (p === undefined) fail('invalid', `not a CID: ${d}`);
  return p.hash;
}

/** D(x; omit...): the CID of an object's canonical form without some members. */
export function cidOf(obj: Record<string, unknown>, ...omit: string[]): string {
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) if (!omit.includes(k)) copy[k] = v;
  return cidFromHash(H(utf8ToBytes(canonical(copy))), 'json');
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

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/**
 * Base58btc of values longer than @scure/base takes (2,048 bytes), such as a
 * did:key of up to 4,096 bytes of a type a later version adds (01 §5): the
 * same conversion, through a BigInt.
 */
const longBase58 = {
  encode(bytes: Uint8Array): string {
    const zeros = bytes.findIndex((b) => b !== 0);
    if (zeros === -1) return '1'.repeat(bytes.length);
    let n = BigInt('0x' + hex(bytes));
    let out = '';
    while (n > 0n) {
      out = ALPHABET[Number(n % 58n)] + out;
      n /= 58n;
    }
    return '1'.repeat(zeros) + out;
  },
  decode(s: string): Uint8Array {
    const zeros = /^1*/.exec(s)![0].length;
    let n = 0n;
    for (const c of s.slice(zeros)) n = n * 58n + BigInt(ALPHABET.indexOf(c));
    const digits = n === 0n ? '' : n.toString(16);
    const body = digits.length % 2 ? '0' + digits : digits;
    const out = new Uint8Array(zeros + body.length / 2);
    for (let i = 0; i < body.length / 2; i++) out[zeros + i] = parseInt(body.slice(2 * i, 2 * i + 2), 16);
    return out;
  },
};

export const b58 = {
  encode(bytes: Uint8Array): string {
    return bytes.length > 2048 ? longBase58.encode(bytes) : base58.encode(bytes);
  },
  /** Strict: the Bitcoin alphabet, and the one encoding of the bytes. */
  decode(s: unknown, what = 'value'): Uint8Array {
    if (typeof s !== 'string' || s === '' || !/^[1-9A-HJ-NP-Za-km-z]*$/.test(s)) fail('invalid', `${what}: not base58btc`);
    const bytes = s.length > 2048 ? longBase58.decode(s) : base58.decode(s);
    if (b58.encode(bytes) !== s) fail('invalid', `${what}: non-canonical base58btc`);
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

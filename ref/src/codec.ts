// 01 Encoding: canonical JSON, digests, base64url and bech32m.

import canonicalize from 'canonicalize';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { base64urlnopad, bech32m } from '@scure/base';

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

const DIGEST = /^[0-9a-f]{64}$/;

export function isDigest(x: unknown): x is string {
  return typeof x === 'string' && DIGEST.test(x);
}

export function digestBytes(d: string): Uint8Array {
  if (!isDigest(d)) fail('invalid', `not a digest: ${d}`);
  return hexToBytes(d);
}

/** D(x; omit...): the digest of an object's canonical form without some members. */
export function digestOf(obj: Record<string, unknown>, ...omit: string[]): string {
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) if (!omit.includes(k)) copy[k] = v;
  return hex(H(utf8ToBytes(canonical(copy))));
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

/** 01 §8: an identity for people, `ankh1…`. */
export function encodeIdentity(identity: string): string {
  return bech32m.encode('ankh', bech32m.toWords(digestBytes(identity)));
}

export function decodeIdentity(s: string): string {
  let decoded;
  try {
    decoded = bech32m.decode(s as `${string}1${string}`);
  } catch {
    fail('invalid', 'bad bech32m');
  }
  if (decoded.prefix !== 'ankh') fail('invalid', 'wrong human-readable part');
  const bytes = bech32m.fromWords(decoded.words);
  if (bytes.length !== 32) fail('invalid', 'identity must be 32 bytes');
  return hex(bytes);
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

/** Size of an object's canonical form, for the limits in 01 §9. */
export function byteLength(obj: unknown): number {
  return utf8(canonical(obj)).length;
}

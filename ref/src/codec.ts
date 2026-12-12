// 01 Encoding: deterministic CBOR and canonical JSON views.

import canonicalize from 'canonicalize';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { decode, encode, rfc8949EncodeOptions } from 'cborg';
import { base64urlnopad, bech32m } from '@scure/base';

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

function checkValue(x: unknown, binary: boolean): void {
  if (x === null && binary) fail('invalid', 'null is not allowed in CBOR');
  if (x === null || typeof x === 'boolean' || (binary && x instanceof Uint8Array)) return;
  if (typeof x === 'string') {
    if (!x.isWellFormed()) fail('invalid', 'lone surrogate');
  } else if (typeof x === 'number') {
    if (!Number.isSafeInteger(x)) fail('invalid', 'numbers must be safe integers');
  } else if (Array.isArray(x)) {
    for (const v of x) checkValue(v, binary);
  } else if (isObject(x)) {
    for (const [k, v] of Object.entries(x)) {
      checkValue(k, binary);
      checkValue(v, binary);
    }
  } else fail('invalid', 'unsupported value');
}

export function cbor(x: unknown): Uint8Array {
  checkValue(x, true);
  return encode(x, rfc8949EncodeOptions);
}

export function fromCbor(bytes: Uint8Array): unknown {
  let value: unknown;
  try {
    value = decode(bytes, {
      strict: true, allowIndefinite: false, allowUndefined: false, allowBigInt: false,
      rejectDuplicateMapKeys: true, rejectInvalidUtf8: true,
    });
  } catch {
    fail('invalid', 'malformed CBOR');
  }
  // The decoder's strict mode alone accepts unsorted maps and integral floats.
  if (Buffer.compare(bytes, cbor(value)) !== 0) fail('invalid', 'non-canonical CBOR');
  return value;
}

/** RFC 8785 serialization of a JSON view. Never used for signing. */
export function canonical(x: unknown): string {
  checkValue(x, false);
  const s = canonicalize(x);
  if (s === undefined) fail('invalid', 'cannot canonicalize');
  return s;
}

/** Check the original spelling before duplicate names or number syntax can be lost. */
export function parseCanonical(text: string): unknown {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    fail('invalid', 'malformed JSON');
  }
  if (canonical(value) !== text) fail('invalid', 'non-canonical JSON');
  return value;
}

export function H(bytes: Uint8Array): Uint8Array {
  return sha256(bytes);
}

export function hex(bytes: Uint8Array): string {
  return bytesToHex(bytes);
}

export function utf8(s: string): Uint8Array {
  if (!s.isWellFormed()) fail('invalid', 'lone surrogate');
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

type Prefix = 'ankh' | 'aevt' | 'akey';

export function identifier(prefix: Prefix, bytes: Uint8Array): string {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 32) fail('invalid', `${prefix} must be 32 bytes`);
  return bech32m.encode(prefix, bech32m.toWords(bytes));
}

export function identifierBytes(prefix: Prefix, value: unknown): Uint8Array {
  if (typeof value === 'string' && value.startsWith(`${prefix}1`) && value === value.toLowerCase()) {
    const decoded = bech32m.decodeUnsafe(value);
    if (decoded && decoded.prefix === prefix) {
      const bytes = bech32m.fromWordsUnsafe(decoded.words);
      if (bytes?.length === 32) return bytes;
    }
  }
  fail('invalid', `expected a lowercase bech32m ${prefix} identifier`);
}

export function compareIds(a: string, b: string): number {
  return Buffer.compare(identifierBytes('aevt', a), identifierBytes('aevt', b));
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
  return typeof x === 'object' && x !== null && Object.getPrototypeOf(x) === Object.prototype;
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

/** Unix milliseconds in the four-digit year range of the JSON view. */
export function isTimestamp(x: unknown): x is number {
  return typeof x === 'number' && Number.isInteger(x) && x >= -62167219200000 && x <= 253402300799999;
}

export function expectTimestamp(x: unknown, what: string): number {
  if (!isTimestamp(x)) fail('invalid', `${what}: must be a timestamp in Unix milliseconds`);
  return x;
}

export function timestamp(ms: number): string {
  return new Date(expectTimestamp(ms, 'time')).toISOString();
}

export function parseTimestamp(x: unknown): number {
  if (typeof x === 'string' && TIMESTAMP.test(x)) {
    const ms = Date.parse(x);
    if (isTimestamp(ms) && timestamp(ms) === x) return ms;
  }
  fail('invalid', 'expected a UTC timestamp like 2026-12-11T21:13:20.123Z');
}

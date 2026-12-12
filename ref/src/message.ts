// 05 §1: one relay message per binary WebSocket message.

import {
  cbor, expectArray, expectInt, expectMembers, expectTimestamp, fail, fromCbor,
  identifier, identifierBytes, isObject, parseTimestamp, timestamp,
} from './codec.ts';
import { decodeEvent, encodeEvent, eventFromJson, eventToJson, type Event } from './event.ts';
import { checkQuery, queryFromJson, queryToJson, type Query } from './query.ts';
import { envelopeFromJson, envelopeFromWire, envelopeToJson, envelopeToWire, type Envelope } from './seal.ts';

export interface EnvelopeFilter {
  to: string;
  since?: number;
  until?: number;
  limit?: number;
}

export type Message =
  | ['EVENT', Event]
  | ['EVENT', string, Event]
  | ['REQ', string, Query]
  | ['CLOSE' | 'EOSE' | 'NOTICE', string]
  | ['CLOSED', string, string]
  | ['OK', string, boolean, string, { unindexed: string[] }?]
  | ['SEAL', Envelope]
  | ['SEALED', string, EnvelopeFilter | Envelope]
  | ['AUTH', string | Event];

type Conversion = 'toWire' | 'fromWire' | 'toJson' | 'fromJson';

function event(x: unknown, mode: Conversion): unknown {
  switch (mode) {
    case 'toWire': return encodeEvent(x as Event);
    case 'fromWire':
      if (!(x instanceof Uint8Array)) fail('invalid', 'expected an event byte string');
      return decodeEvent(x);
    case 'toJson': return eventToJson(x as Event);
    case 'fromJson': return eventFromJson(x);
  }
}

function envelope(x: unknown, mode: Conversion): unknown {
  switch (mode) {
    case 'toWire': return envelopeToWire(x as Envelope);
    case 'fromWire': return envelopeFromWire(x);
    case 'toJson': return envelopeToJson(x as Envelope);
    case 'fromJson': return envelopeFromJson(x);
  }
}

function envelopeFilter(x: Record<string, unknown>, mode: Conversion) {
  expectMembers(x, ['to'], ['since', 'until', 'limit'], 'SEALED filter');
  identifierBytes('ankh', x.to);
  if ('limit' in x) expectInt(x.limit, 0, Number.MAX_SAFE_INTEGER, 'limit');
  const out = mode === 'fromJson' || mode === 'toJson' ? { ...x } : x;
  for (const k of ['since', 'until']) {
    if (!(k in x)) continue;
    if (mode === 'fromJson') out[k] = parseTimestamp(x[k]);
    else if (mode === 'toJson') out[k] = timestamp(x[k] as number);
    else expectTimestamp(x[k], k);
  }
  return out;
}

function convert(input: unknown, mode: Conversion): unknown[] {
  const m = expectArray(input, 2, 5, 'relay message');
  const [name, a, b, text, details] = m;
  switch (name) {
    case 'EVENT':
      if (m.length === 2) return [name, event(a, mode)];
      if (m.length === 3 && typeof a === 'string') return [name, a, event(b, mode)];
      break;
    case 'AUTH': {
      if (m.length !== 2) break;
      if (typeof a === 'string') return m;
      const result = event(a, mode);
      const auth = mode === 'fromWire' || mode === 'fromJson' ? result : a;
      if (!isObject(auth) || auth.kind !== 'auth') fail('invalid', 'AUTH requires an auth event');
      return [name, result];
    }
    case 'REQ':
      if (m.length !== 3 || typeof a !== 'string') break;
      if (mode === 'fromJson') return [name, a, queryFromJson(b)];
      if (mode === 'toJson') return [name, a, queryToJson(b as Query)];
      checkQuery(b, null);
      return m;
    case 'SEAL':
      if (m.length === 2) return [name, envelope(a, mode)];
      break;
    case 'SEALED':
      if (m.length === 3 && typeof a === 'string' && isObject(b)) {
        return [name, a, 'type' in b ? envelope(b, mode) : envelopeFilter(b, mode)];
      }
      break;
    case 'OK': {
      if (m.length < 4 || typeof b !== 'boolean' || typeof text !== 'string') break;
      if (m.length === 5) {
        if (!isObject(details)) break;
        expectMembers(details, ['unindexed'], [], 'OK details');
        if (!Array.isArray(details.unindexed) || !details.unindexed.every((s) => typeof s === 'string')) break;
      }
      const id = mode === 'fromWire' ? identifier('aevt', a as Uint8Array) : identifierBytes('aevt', a);
      if (mode === 'toJson' || mode === 'fromJson') return m;
      return m.length === 4 ? [name, id, b, text] : [name, id, b, text, details];
    }
    case 'CLOSE':
    case 'EOSE':
    case 'NOTICE':
      if (m.length === 2 && typeof a === 'string') return m;
      break;
    case 'CLOSED':
      if (m.length === 3 && typeof a === 'string' && typeof b === 'string') return m;
      break;
  }
  fail('invalid', 'unknown or malformed relay message');
}

export function encodeMessage(m: Message): Uint8Array {
  return cbor(convert(m, 'toWire'));
}

export function decodeMessage(bytes: Uint8Array): Message {
  return convert(fromCbor(bytes), 'fromWire') as Message;
}

export function messageToJson(m: Message): unknown[] {
  return convert(m, 'toJson');
}

export function messageFromJson(x: unknown): Message {
  return convert(x, 'fromJson') as Message;
}

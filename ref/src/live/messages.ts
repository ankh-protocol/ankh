// Live channels (15): what goes over the wire (15 §6), as bytes. Participants
// and the relay both read this much; nothing here is secret.

import { b64u, concat, fail, isObject, parseJson, utf8 } from '../codec.ts';

/** The first byte of every message, either way. */
export const TYPE = {
  /** To the relay: which channel to join. */
  join: 1,
  /** From the relay: who's there. */
  welcome: 1,
  /** What someone sends, all of which arrives, in the order of its lane. */
  reliable: 2,
  /** What someone sends, and may be lost. */
  lossy: 3,
  /** From the relay: someone has come. */
  joined: 4,
  /** From the relay: someone is gone. */
  left: 5,
  /** From the relay: they can't join, and why. */
  refused: 6,
} as const;

/** The largest message. */
export const MAX_MESSAGE = 1_048_576;
/** The lane that people agree on keys in. */
export const KEYS_LANE = 0;
/** Lanes are up to this. */
export const MAX_LANE = 64;
/** What may be lost has a priority up to this, which is kept the longest. */
export const MAX_PRIORITY = 7;
/** How many people a message can name. */
export const MAX_NAMED = 255;

/** How the relay passes something on. */
export type Way = { reliable: true; lane: number } | { reliable: false; priority: number };

/** What the relay is asked to pass on. `to` is everyone, if it's empty. */
export type Sent = Way & { to: number[]; sealed: Uint8Array };

/** What the relay passes on. */
export interface Passed {
  from: number;
  /** Which lane it came by, or none for what may be lost. */
  lane?: number;
  sealed: Uint8Array;
}

const u16 = (n: number) => Uint8Array.of(n >> 8, n & 255);
const readU16 = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!;
const numbers = (b: Uint8Array) => Array.from({ length: b.length / 2 }, (_, i) => readU16(b, i * 2));

/** `token` is what an Authorization header has. */
export const encodeJoin = (locator: string, token = ''): Uint8Array => concat(Uint8Array.of(TYPE.join), b64u.decode(locator, 'locator'), utf8(token));

export function readJoin(m: Uint8Array): { locator: string; token?: string } | undefined {
  if (m[0] !== TYPE.join || m.length < 33) return undefined;
  const token = new TextDecoder().decode(m.subarray(33));
  return { locator: b64u.encode(m.subarray(1, 33)), ...(token ? { token } : {}) };
}

export function encodeSend(s: Sent): Uint8Array {
  if (s.to.length > MAX_NAMED) fail('invalid', `a message names at most ${MAX_NAMED} people`);
  const how = s.reliable ? s.lane : s.priority;
  if (!Number.isInteger(how) || how < 0 || how > (s.reliable ? MAX_LANE : MAX_PRIORITY)) fail('invalid', s.reliable ? `lanes are up to ${MAX_LANE}` : `priorities are up to ${MAX_PRIORITY}`);
  return concat(Uint8Array.of(s.reliable ? TYPE.reliable : TYPE.lossy, how, s.to.length), ...s.to.map(u16), s.sealed);
}

export function readSend(m: Uint8Array): Sent | undefined {
  const reliable = m[0] === TYPE.reliable;
  if (!reliable && m[0] !== TYPE.lossy) return undefined;
  const at = 3 + m[2]! * 2;
  if (m.length < 3 || m.length < at || m[1]! > (reliable ? MAX_LANE : MAX_PRIORITY)) return undefined;
  const rest = { to: numbers(m.subarray(3, at)), sealed: m.subarray(at) };
  return reliable ? { reliable, lane: m[1]!, ...rest } : { reliable, priority: m[1]!, ...rest };
}

/** The same, as the relay passes it on: with who it's from, in place of whom it's to. */
export const encodePassed = (p: Passed): Uint8Array => concat(p.lane === undefined ? Uint8Array.of(TYPE.lossy) : Uint8Array.of(TYPE.reliable, p.lane), u16(p.from), p.sealed);

export const encodeWelcome = (you: number, others: number[]): Uint8Array => concat(Uint8Array.of(TYPE.welcome), ...[you, ...others].map(u16));
export const encodeJoined = (who: number): Uint8Array => concat(Uint8Array.of(TYPE.joined), u16(who));
export const encodeLeft = (who: number): Uint8Array => concat(Uint8Array.of(TYPE.left), u16(who));
/** `body` is that of an error (07 §1.6). */
export const encodeRefused = (body: unknown): Uint8Array => concat(Uint8Array.of(TYPE.refused), utf8(JSON.stringify(body)));

export type FromRelay =
  | { type: 'welcome'; you: number; others: number[] }
  | ({ type: 'passed' } & Passed)
  | { type: 'joined'; who: number }
  | { type: 'left'; who: number }
  | { type: 'refused'; body: unknown };

/** What a relay says, or undefined if this version doesn't know it. */
export function readFromRelay(m: Uint8Array): FromRelay | undefined {
  switch (m[0]) {
    case TYPE.welcome: {
      if (m.length < 3 || m.length % 2 === 0) return undefined;
      const [you, ...others] = numbers(m.subarray(1));
      return { type: 'welcome', you: you!, others };
    }
    case TYPE.reliable:
      return m.length < 4 || m[1]! > MAX_LANE ? undefined : { type: 'passed', lane: m[1]!, from: readU16(m, 2), sealed: m.subarray(4) };
    case TYPE.lossy:
      return m.length < 3 ? undefined : { type: 'passed', from: readU16(m, 1), sealed: m.subarray(3) };
    case TYPE.joined:
    case TYPE.left:
      return m.length !== 3 ? undefined : { type: m[0] === TYPE.joined ? 'joined' : 'left', who: readU16(m, 1) };
    case TYPE.refused:
      try {
        const body = parseJson(m.subarray(1));
        return isObject(body) ? { type: 'refused', body } : undefined;
      } catch {
        return undefined;
      }
    default:
      return undefined;
  }
}

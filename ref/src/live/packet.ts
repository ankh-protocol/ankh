// Live channels, a prototype (live/README.md): what goes over the wire, as
// bytes. Participants and the relay both read this much; nothing here is secret.

import { concat, fail, readVarint, varint } from '../codec.ts';

/** The first byte of every message, either way. */
export const TYPE = {
  /** Who someone is, encrypted under the channel's key. The relay keeps the last from each, for whoever joins later. */
  hello: 1,
  /** To one participant: a step of the key exchange. */
  direct: 2,
  /** Data that's soon stale. What's lost is skipped. */
  datagram: 3,
  /** Data in groups, each of which is worth something only from its start, such as a key frame and those after it. */
  group: 4,
  /** Data that arrives, in order. */
  reliable: 5,
  /** To the relay: which of someone's tracks to send. */
  want: 6,
  /** From the relay: someone is gone. */
  left: 7,
} as const;

export type Delivery = 'datagram' | 'group' | 'reliable';
const DELIVERIES: Record<number, Delivery> = { [TYPE.datagram]: 'datagram', [TYPE.group]: 'group', [TYPE.reliable]: 'reliable' };

/** The track with which each says what its others are. The relay sends it to all, asked for or not. */
export const TRACKS_TRACK = 0;

export const PACKET_TAG = 16;
/** The bytes of a tag for one person. */
export const PERSON_TAG = 8;

/** What the relay sees of a packet. */
export interface Header {
  delivery: Delivery;
  track: number;
  /** Which of its sender's keys it's under. */
  key: number;
  /** 0, but for `group`, whose groups go up. */
  group: number;
  /** Goes up within a group, or a track that has none. */
  sequence: number;
  /** How many tags for one person follow. */
  tags: number;
}

/** The largest sequence: four bytes of the nonce. */
export const MAX_SEQUENCE = 2 ** 32 - 1;
const MAX_TAGS = 255;

export function encodeHeader(h: Header): Uint8Array {
  if (h.sequence > MAX_SEQUENCE || !Number.isSafeInteger(h.group) || h.tags > MAX_TAGS) fail('invalid', 'a packet number is too large');
  return concat(Uint8Array.of(TYPE[h.delivery]), varint(h.track), varint(h.key), varint(h.group), varint(h.sequence), Uint8Array.of(h.tags));
}

export function readHeader(bytes: Uint8Array): { header: Header; length: number } | undefined {
  const delivery = DELIVERIES[bytes[0] ?? 0];
  if (!delivery) return undefined;
  const numbers: number[] = [];
  let at = 1;
  for (let i = 0; i < 4; i++) {
    const v = readVarint(bytes, at);
    if (!v || !Number.isSafeInteger(v.n)) return undefined;
    numbers.push(v.n);
    at = v.next;
  }
  const [track, key, group, sequence] = numbers as [number, number, number, number];
  const tags = bytes[at];
  if (tags === undefined || sequence > MAX_SEQUENCE || (delivery !== 'group' && group !== 0)) return undefined;
  const length = at + 1;
  if (bytes.length < length + PACKET_TAG + tags * PERSON_TAG) return undefined;
  return { header: { delivery, track, key, group, sequence, tags }, length };
}

const u16 = (n: number) => Uint8Array.of(n >> 8, n & 255);

/** What the relay passes on: the same message, with the number of who sent it after its type. */
export function from(sender: number, message: Uint8Array): Uint8Array {
  return concat(message.subarray(0, 1), u16(sender), message.subarray(1));
}

/** Who a message from the relay is by, and the message as they sent it. */
export function readFrom(bytes: Uint8Array): { sender: number; message: Uint8Array } | undefined {
  if (bytes.length < 3) return undefined;
  return { sender: (bytes[1]! << 8) | bytes[2]!, message: concat(bytes.subarray(0, 1), bytes.subarray(3)) };
}

export const encodeHello = (sealed: Uint8Array) => concat(Uint8Array.of(TYPE.hello), sealed);

/** A message for one participant. */
export const encodeDirect = (to: number, bytes: Uint8Array) => concat(Uint8Array.of(TYPE.direct), u16(to), bytes);

export function readDirect(message: Uint8Array): { to: number; bytes: Uint8Array } | undefined {
  if (message.length < 4) return undefined;
  return { to: (message[1]! << 8) | message[2]!, bytes: message.subarray(3) };
}

export const encodeWant = (sender: number, track: number, on: boolean) => concat(Uint8Array.of(TYPE.want), u16(sender), varint(track), Uint8Array.of(on ? 1 : 0));

export function readWant(message: Uint8Array): { sender: number; track: number; on: boolean } | undefined {
  const track = readVarint(message, 3);
  if (!track || !Number.isSafeInteger(track.n) || message.length !== track.next + 1 || message[track.next]! > 1) return undefined;
  return { sender: (message[1]! << 8) | message[2]!, track: track.n, on: message[track.next] === 1 };
}

export const encodeLeft = (sender: number) => concat(Uint8Array.of(TYPE.left), u16(sender));

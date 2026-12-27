// kinds/room.md: rooms, conversations of up to 64 people. A signed `room`
// record goes to each of them in a wrap, once, with a secret. From then on
// what they say goes to the room's relays in records by nobody
// (kinds/room-record.md), encrypted under a key made from it, at a locator
// made from it that only they can name.

import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { isWellFormedIdentity } from './algs.ts';
import { currentOf } from './backend.ts';
import { b64u, canonical, fail, utf8 } from './codec.ts';
import { publishOf, ROOM_DEFINITION, ROOM_KIND, ROOM_RECORD_KIND, type KindLookup } from './kinds.ts';
import { addressOf, checkRecord, createNobodyRecord, KindMissing, timeOf, type AnkhRecord } from './record.ts';
import { box, padded, unbox, unpadded } from './sealed.ts';

/** kinds/room.md: a new room's secret, or a new version's when its members change. */
export function createRoomSecret(): string {
  return b64u.encode(randomBytes(32));
}

const derived = (secret: string, what: 'locator' | 'key') => hkdf(sha256, b64u.decode(secret, 'secret'), undefined, utf8(`ankh/v1/room/${what}`), 32);

/** kinds/room.md: where relays keep what is said under a secret. */
export function roomLocator(secret: string): string {
  return b64u.encode(derived(secret, 'locator'));
}

/** kinds/room.md: the key that encrypts what is said under a secret, 32 bytes. */
export function roomKey(secret: string): Uint8Array {
  return derived(secret, 'key');
}

const membersOf = (room: AnkhRecord) => room.body.members as string[];

/**
 * kinds/room.md: what a definition can't say of a room: that its author is in
 * it, and if its slot is an identity, that nobody but the two are and that it
 * has no name or picture. Throws
 * `invalid:` if not. Its signature is checked as any record's.
 */
export function checkRoom(room: AnkhRecord): void {
  if (room.kind !== ROOM_KIND) fail('invalid', 'not a room');
  const members = membersOf(room);
  if (!members.includes(room.author)) fail('invalid', 'body.members: a room\'s author is in it');
  if (isDirect(room) && (!members.includes(room.slot!) || members.length !== new Set([room.author, room.slot]).size)) {
    fail('invalid', 'body.members: a room whose slot is an identity is between it and the author');
  }
  for (const f of ['name', 'avatar']) if (isDirect(room) && f in room.body) fail('invalid', `body.${f}: only a group has one`);
}

/** kinds/room.md: is a room a chat between two people, or someone's notes to themselves, rather than a group? */
export function isDirect(room: AnkhRecord): boolean {
  return isWellFormedIdentity(room.slot);
}

/** kinds/room.md: which conversation a room is of: its address, or for a chat between two, the two, whoever made it. */
export function conversationOf(room: AnkhRecord): string {
  return isDirect(room) ? [...membersOf(room)].sort().join(' ') : addressOf(room);
}

/** kinds/room.md: of a conversation's rooms, the one to write to: the current version, by either person if it's between two. */
export function currentRoom(rooms: Iterable<AnkhRecord>): AnkhRecord | undefined {
  const all = [...rooms];
  if (new Set(all.map(conversationOf)).size > 1) fail('invalid', 'rooms of more than one conversation');
  return currentOf(all, ROOM_DEFINITION);
}

const aadOf = ({ ciphertext: _, ...rest }: Record<string, unknown>) => utf8(canonical(rest));

/** kinds/room-record.md: a signed record for a room, whose `locator` names it, as relays keep it. `salt` is for test vectors only. */
export function createRoomRecord(inner: AnkhRecord, room: AnkhRecord, o: { deleter?: string; salt?: Uint8Array } = {}): AnkhRecord {
  const secret = room.body.secret as string;
  const rest = { locator: roomLocator(secret), ...(o.deleter === undefined ? {} : { deleter: o.deleter }) };
  if (inner.body.locator !== rest.locator) fail('invalid', 'body.locator: the record is for another room, or another version of it');
  return createNobodyRecord({
    kind: ROOM_RECORD_KIND,
    published: timeOf(inner),
    ...(inner.expires === undefined ? {} : { expires: inner.expires }),
    body: { ...rest, ciphertext: b64u.encode(box(roomKey(secret), aadOf(rest), padded(inner), o.salt)) },
  });
}

/**
 * kinds/room-record.md: the signed record in one from a room, checked but for
 * its signature: whoever uses it validates it as any record (02 §8). Throws
 * `unsupported:` without the definition of its kind.
 */
export function openRoomRecord(e: AnkhRecord, room: AnkhRecord, lookup: KindLookup): AnkhRecord {
  if (e.kind !== ROOM_RECORD_KIND) fail('invalid', 'not a room record');
  const secret = room.body.secret as string;
  const locator = roomLocator(secret);
  const path = 'body.ciphertext';
  const plaintext = e.body.locator === locator ? unbox(roomKey(secret), aadOf(e.body), b64u.decode(e.body.ciphertext, path)) : undefined;
  if (plaintext === undefined) fail('invalid', `${path}: doesn't open with this room's secret`);
  const value = unpadded(plaintext, path);
  let inner: AnkhRecord;
  try {
    inner = checkRecord(value, lookup);
  } catch (err) {
    if (err instanceof KindMissing) fail('unsupported', `${path}: no definition of ${err.kind}, the kind inside`);
    throw err;
  }
  if (publishOf(lookup(inner.kind)!) !== 'refuse') fail('invalid', `${path}: holds a record of a kind that relays take bare`);
  if (inner.body.locator !== locator) fail('invalid', `${path}: holds a record for another room, or another version of it`);
  if (!membersOf(room).includes(inner.author)) fail('invalid', `${path}: holds a record by someone who isn't in the room`);
  if (inner.expires !== e.expires) fail('invalid', `${path}: holds a record that expires at another time`);
  return inner;
}

/**
 * kinds/room.md: does a record found in one version of a room count, now that
 * `current` is? Someone who has been removed still has the old secret, so
 * what they date after they were doesn't.
 */
export function countsNow(inner: AnkhRecord, current: AnkhRecord): boolean {
  return membersOf(current).includes(inner.author) || timeOf(inner) < timeOf(current);
}

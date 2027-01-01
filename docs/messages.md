# Direct messages

How to add private messages to an app: finding someone's conversations, starting
one, and writing in it. Only the people in a conversation can read it, and the
relays that keep it aren't told who they are.

A conversation is a [Room](../kinds/room.md), which is a secret that its members
share:

1. Heidi's app makes a secret, and sends it to Ivy and to Heidi herself, each in
   a [Wrap](../kinds/wrap.md) that only they can open.
2. From the secret, each app makes a **locator**, which says where the messages
   are, and a **key**, which opens them.
3. Whatever either says is signed, encrypted under the key, and kept at the
   locator, in a [Room record](../kinds/room-record.md).

The wraps are sent once. After that, a message is one record, and the signer
only signs: the app encrypts and decrypts by itself.

The same goes for a group of up to 64, and for notes to oneself. To send someone one sealed record,
and no more, a [Wrap](../kinds/wrap.md) alone will do.

In this guide, `<me>` stands for the user's identity. Heidi is
`did:key:uoCQVf6g…tppw`, and Ivy is `did:key:uoCQ1CJy…dKsw`.

## 1. Ask for what you need

When the app connects to the user's signer, it asks to do these without a
question each time ([14 §4](../spec/14-signers.md#4-permissions)):

```json signer-request
{
  "id": "1",
  "method": "connect",
  "params": {
    "permissions": [
      { "method": "decrypt", "kind": "<room>" },
      { "method": "sign", "kind": "<room>" },
      { "method": "sign", "kind": "<message>" }
    ],
    "definitions": [<room's>, <message's>]
  }
}
```

- **Decrypting is for `room`, not `wrap`**: a permission is for what's inside.
- Ask only when the user first opens their messages, if the app does more than that. Whoever
  allows it lets the app read all their conversations.
- **The user needs an encryption key**, or nobody can write to them. Their signer
  makes it, not the app ([06 §1](../spec/06-encryption.md#1-encryption-keys)). If
  they have none, say so.

## 2. Find the conversations

They're the wraps of rooms on the user's homes
([13 §4](../spec/13-homes.md#4-reading)). Subscribe on each home
([08 §10](../spec/08-queries.md#10-subscriptions)):

```json query
{ "where": { "kind": "<wrap>", "body.to": "<me>", "body.kind": "<room>", "meta.seq": { "$gt": 0 } },
  "sort": { "meta.seq": 1 }, "limit": 100, "fields": { "meta.seq": 1 } }
```

Keep the last `meta.seq` read from each home, and put it in place of `0` the
next time. `published` won't do for that, as a wrap's is up to 48 hours early. If
100 come before `live`, there may be more: open it again from the last.

**This request is signed in as the user**, since a relay gives wraps only to
whom they're for ([08 §12](../spec/08-queries.md#12-readers)). The token can be
good for reading alone ([09 §8.1](../spec/09-authentication.md#81-a-relays)):

```json auth.body
{ "url": "https://relay.example.com/", "kinds": ["<relay-query>"] }
```

For each wrap:

1. Leave it out if the app has opened it before, as from another home.
2. Have the signer `decrypt` it ([14 §3.4](../spec/14-signers.md#34-decrypt)).
3. Validate the `room` that comes out, its signature too, as the signer doesn't
   ([02 §8](../spec/02-records.md#8-validation)). Then check
   [who its members are](../kinds/room.md#fields), which its definition can't.
4. Keep the room on the device, so the signer needn't open it again.

**Never delete a wrap once it's read.** The user's next device finds the
conversation by it.

**Rooms with the same `slot` are one conversation**, whoever made each: Heidi and Ivy may have
started one at the same time, or replaced a secret that leaked. Read from all, and write to
the [current one](../kinds/room.md#the-current-room).

**Anyone can start a room with the user.** Leave out those by people they have muted
([Mute](../kinds/mute.md)). Show one by someone they don't know as a request, and
**connect to none of its relays until the user accepts**: the stranger chose them, and could learn
the user's network address. So a request shows who it's from, but not what they said. Get the
stranger's key record and profile from the relays the app already uses.
Keep what was accepted in an `encrypted` field, for the user's other devices
([Private data](design.md#private-data)).

## 3. Read the messages

Make the locator and the key from each room's `secret` and `slot`
([The secret](../kinds/room.md#the-secret)). Then subscribe on the room's
`relays`, for all the rooms on one relay at once:

```json query
{ "where": { "kind": "<room-record>", "body.locator": { "$in": ["Zk1x…", "p0Qa…"] }, "meta.seq": { "$gt": 0 } },
  "sort": { "meta.seq": 1 }, "limit": 100, "fields": { "meta.seq": 1 } }
```

- **Never sign in as the user here.** It would tell the relay who is in the room.
  Reading takes no token, and if a relay asks for one, use an identity made for
  that relay ([10 §3](../spec/10-policy.md#3-identities-for-one-relay)).
- Send it as a `POST`, so that locators aren't in URLs, which servers log.
- For a room the app has only now found, read from the start.

To show a long conversation quickly, get its latest first:

```json query
{ "where": { "kind": "<room-record>", "body.locator": "Zk1x…" }, "limit": 50 }
```

**Open each** with the room's key, and check what's inside, as
[Room record](../kinds/room-record.md#encryption) says. The steps there aren't
optional: they keep one member from passing off a message as another's, or
moving it here from another room.

**Then show the current version of each message**
([04 §1](../spec/04-versions.md#1-addresses-and-versions)). An edit or a deletion is another
version at the same address, and may arrive before what it replaces. So keep messages by address,
and place them by `published`, which edits don't change. One whose `state` is `deleted` is gone,
with its files and every earlier version
([Message](../kinds/message.md#editing-and-deleting)).

## 4. Start a conversation

First look for a room with that person among those the app has. If there's one,
write there. If not:

**Find their encryption key**, on one of their homes:

```json query
{ "where": { "author": "did:key:uoCQ1CJy…dKsw", "kind": "<encryption-key>" }, "limit": 1 }
```

If there is none, or it's `revoked`, they can't be written to. Tell the user, and
never fall back on an older key. Get the user's own in the same way.

**Make the [room](../kinds/room.md#fields)**, with a `secret` of 32 new random bytes, and have the
signer sign it. Its `relays` can be the user's homes. Since they know the user, they can guess
from the network address who writes there. Others know less.

**Then, in this order**, so that there's a message in the room by the time Ivy hears of it:

1. **Open the room on its relays**: publish its first message to each ([below](#5-send-a-message)),
   signed in as an identity made for that relay. From then on, the relay takes what
   comes to that locator from anyone.
2. **Send the wraps**: one to the other person, on their homes, and one to the
   user, on their own ([Sending](../kinds/wrap.md#sending)). These too are sent
   as an identity made for the relay, never as the user.

The wrap to the user matters as much: without it, their other devices never
learn of the conversation.

## 5. Send a message

Have the signer sign it:

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<message>",
  "slot": "p6yqcueapkm3x",
  "published": "2026-12-27T10:00:05.000Z",
  "updated": "2026-12-27T10:00:05.000Z",
  "body": {
    "locator": "Zk1x…",
    "content": "Lunch?"
  },
  …
}
```

Encrypt it under the room's key, and publish the [room record](../kinds/room-record.md) that comes
out to each of the room's relays, without signing in.

- **Send only the definition of `room-record` with it**, not that of `message`,
  which would say what's inside.
- **Show it at once**, and mark it as sent when one relay has it. It comes back in
  the app's own subscription, with the same `id` inside.
- **To try again, send the same room record**, not a new one. A relay that has it
  already says so, and nothing is said twice.
- `auth-required` means that the relay has nothing left of the room. Open it
  again, as at the start.

### With TypeScript

[`@ankh-protocol/ankh`](typescript.md) makes the locator, encrypts and decrypts, and checks what a
room's own rules ask. The signer still signs, and opens wraps.

```ts
import {
  checkRoom, createRoomRecord, createRoomSecret, createWrap, openRoomRecord,
  ROOM_DEFINITION, roomLocator, roomMembers, slotFrom, standardKinds,
  timestamp, validateRecord,
} from '@ankh-protocol/ankh'
import type { AnkhRecord } from '@ankh-protocol/ankh'

/** The body and the slot of a new room, for the signer to sign. */
export function newRoom(me: string, others: string[], relays: string[]) {
  const members = roomMembers([me, ...others])
  const body = { secret: createRoomSecret(), members, relays }
  return { slot: slotFrom(ROOM_DEFINITION, { author: me, body })!, body }
}

/** A signed room, wrapped for a member, by their current encryption key. */
export function wrapFor(member: string, key: string, room: AnkhRecord) {
  // Some time in the last 48 hours, so as not to say when it was sent.
  const early = Math.floor(Math.random() * 48 * 3_600_000)
  return createWrap(room, member, key, timestamp(Date.now() - early))
}

/** Is this, which the signer decrypted from a wrap, a room to read? */
export function isRoom(room: AnkhRecord, keyRecords: AnkhRecord[]) {
  try {
    checkRoom(room)
    return validateRecord(room, keyRecords).valid
  } catch {
    return false
  }
}

/** What to ask the room's relays for. */
export function messagesIn(room: AnkhRecord) {
  return { 'body.locator': roomLocator(room) }
}

/** A signed message, with the room's locator in its body, as it's published. */
export function encryptMessage(message: AnkhRecord, room: AnkhRecord) {
  return createRoomRecord(message, room)
}

/** The message in a room record, or undefined if it isn't to be shown. */
export function decryptMessage(
  record: AnkhRecord,
  room: AnkhRecord,
  keyRecords: AnkhRecord[],
) {
  try {
    const message = openRoomRecord(record, room, standardKinds)
    return validateRecord(message, keyRecords).valid ? message : undefined
  } catch {
    return undefined
  }
}
```

### More than text

| To | Send |
| --- | --- |
| Answer a message | a `message` with that one's address as `parent` |
| React, or anything else | a record of a kind [made for rooms](../kinds/room.md#kinds-for-rooms). None is defined here |
| Edit | a new version, with the same `slot` and `published` |
| Delete | a version with `state` `deleted` and no text |
| Send a picture or a file | a `message` with `media`, each file encrypted under a secret of its own ([06 §3](../spec/06-encryption.md#3-encrypted-files)) |
| Have it disappear | a `message` with `expires` |

Each goes in a room record of its own, at the current room's locator, even if the
message it's about was in an older one.

**Never publish a [deletion](../spec/04-versions.md#5-deletion) of a message.**
Deletions are public, and it would show that the user wrote one.

## 6. Notify

An app that isn't running hears of messages by push
([12](../spec/12-push.md)). It takes two registrations, which must not be tied
together.

**For new conversations**, with each of the user's homes, signed in as the user:

```json push-queries
{ "rooms": { "where": { "kind": "<wrap>", "body.to": "<me>", "body.kind": "<room>" } } }
```

**For messages**, with each of the rooms' relays, as an identity made for the
relay, and with a push target of its own:

```json push-queries
{ "rooms": { "where": { "kind": "<room-record>", "body.locator": { "$in": ["Zk1x…", "p0Qa…"] } } } }
```

- With the same target in both, the relay would know whose rooms they are.
- Register again whenever the rooms change, leaving out requests that the user
  hasn't accepted.
- The push has only the record's `id`. The app gets the record and opens it to know what it is
  ([Push notifications](../kinds/room.md#push-notifications)).

## 7. When something goes wrong

| What happened | Do |
| --- | --- |
| The secret leaked, or a relay is gone | Make the user's own room with those people, or a new version of it, with a new secret or other relays, and send the wraps ([Changing it](../kinds/room.md#changing-it)) |
| The user wants no more of someone | Mute them, and stop reading the room. The other person isn't told |
| The signer can't open a wrap | It lacks the key: say that there's a conversation this device can't open |
| The user's decapsulation key leaked | Have their signer change it ([06 §1](../spec/06-encryption.md#1-encryption-keys)), then give every conversation a new secret |

A new secret protects only what's said after it.

## 8. Groups

A group is the same room, of more people, with a wrap for each. It may have a `name` and an
`avatar`, which any member may change ([Changing it](../kinds/room.md#changing-it)).

**Nobody is added or removed.** To do either, start another conversation, of those
who should be in it ([Other people](../kinds/room.md#other-people)). Offer it
where users look for "Add someone", and say that it starts afresh.

## What it doesn't do

A room hides what is said, and from its relays who is in it. It
[doesn't hide everything](../kinds/room.md#what-a-room-doesnt-protect): homes see that someone was
sent a room, whoever has a message can prove who wrote it, and whoever gets a room's secret reads
all that was said under it ([rationale](rationale.md#a-room-has-one-secret-not-a-ratchet)).

There are no read receipts or typing that all apps share yet.

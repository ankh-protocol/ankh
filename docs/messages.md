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

In this guide, `<me>` stands for the user's identity. Heidi is
`did:key:uoCQVf6g…tppw`, and Ivy is `did:key:uoCQ1CJy…dKsw`.

## Is it what you need?

| To | Use |
| --- | --- |
| Let two people talk in private | A room: this guide |
| Let up to 64 talk in private | A room too, with [a few differences](#8-groups) |
| Keep notes to oneself on every device | A room with only its author in it |
| Share with members, and have relays keep others out | A space ([12](../spec/12-spaces.md)), which its relays can read |
| Send someone one sealed record, and no more | A [Wrap](../kinds/wrap.md) |

## 1. Ask for what you need

When the app connects to the user's signer, it asks to do these without a
question each time ([13 §4](../spec/13-signers.md#4-permissions)):

```json signer-request
{
  "id": "1",
  "method": "connect",
  "params": {
    "permissions": [
      { "method": "decrypt", "kind": "<room>" },
      { "method": "sign", "kind": "<room>" },
      { "method": "sign", "kind": "<message>" },
      { "method": "sign", "kind": "<message-reaction>" }
    ],
    "definitions": [<room's>, <message's>, <message-reaction's>]
  }
}
```

- **Decrypting is for `room`, not `wrap`**: a permission is for what's inside.
- To read their wraps, the user also has to sign in to their homes
  (§2). The signer asks about that for each home, unless it's in `permissions`
  too, which takes knowing the homes beforehand.

Ask only when the user first opens their messages, if the app does more than
that. Whoever allows it lets the app read all their conversations.

**The user needs an encryption key**, or nobody can write to them. Their signer
makes it, not the app ([06 §1](../spec/06-encryption.md#1-encryption-keys)). If
they have none, say so.

## 2. Find the conversations

They're the wraps of rooms on the user's homes
([11 §4](../spec/11-homes.md#4-reading)). Subscribe on each home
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
{ "url": "https://relay.example.com", "kinds": ["<relay-query>"] }
```

For each wrap:

1. Leave it out if the app has opened it before, as from another home.
2. Have the signer `decrypt` it ([13 §3.4](../spec/13-signers.md#34-decrypt)).
3. Validate the `room` that comes out, its signature too, as the signer doesn't
   ([02 §8](../spec/02-records.md#8-validation)). Then check
   [who its members are](../kinds/room.md#fields), which its definition can't.
4. Keep the room on the device, so the signer needn't open it again.

**Never delete a wrap once it's read.** The user's next device finds the
conversation by it.

### One conversation, several rooms

Heidi and Ivy may have started a room with each other at the same time, or one
of them replaced a secret that leaked. So gather the rooms between the same two
people, whoever made each, and show them as one conversation. Read from all, and
write to the [current one](../kinds/room.md#the-current-version).

### From someone new

**Anyone can start a room with the user.** Show one by someone they don't know
as a request, apart from the others, and leave out those by people they have
muted ([Mute](../kinds/mute.md)).

**Connect to none of a stranger's relays until the user accepts.** The stranger
chose them, and could learn the user's network address. So a request shows who
it's from, but not what they said. Their key record and profile, to check the room
and show whose it is, come from the relays the app already uses, not from their
homes.

What was accepted is the app's to remember. For the user's other devices, keep it
in an `encrypted` field ([Private data](../kinds/design.md#private-data)).

## 3. Read the messages

Make the locator and the key from each room's `secret`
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
- The last `meta.seq` is each relay's own, as with wraps. It's no use to a room
  the app has only now found: read that one from the start.

To show a long conversation quickly, get its latest first, and more as the user
scrolls back ([08 §5](../spec/08-queries.md#5-paging)):

```json query
{ "where": { "kind": "<room-record>", "body.locator": "Zk1x…" }, "limit": 50 }
```

**Open each** with the room's key, and check what's inside, as
[Room record](../kinds/room-record.md#encryption) says. The steps there aren't
optional: they keep one member from passing off a message as another's, or
moving it here from another room.

**Then show the current version of each message.** An edit or a deletion is
another version at the same address
([04 §1](../spec/04-versions.md#1-addresses-and-versions)), and may arrive
before what it replaces. So keep messages by address, and place them by
`published`, which edits don't change.

- A message whose `state` is `deleted` is gone: drop its text and files, and
  every earlier version ([Message](../kinds/message.md#editing-and-deleting)).
- Leave out kinds the app doesn't know.
- The same message comes from each of the room's relays. Show it once, by its
  `id`.

## 4. Start a conversation

First look for a room with that person among those the app has. If there's one,
write there. If not:

**Find their encryption key**, on one of their homes:

```json query
{ "where": { "author": "did:key:uoCQ1CJy…dKsw", "kind": "<encryption-key>" }, "limit": 1 }
```

If there is none, or it's `revoked`, they can't be written to. Tell the user, and
never fall back on an older key. Get the user's own in the same way.

**Make the room**, and have the signer sign it. Its slot is the other person's
identity, which makes it a room between two:

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<room>",
  "slot": "did:key:uoCQ1CJy…dKsw",
  "published": "2026-12-27T10:00:00.000Z",
  "updated": "2026-12-27T10:00:00.000Z",
  "body": {
    "secret": "n3Vb…",
    "members": ["did:key:uoCQVf6g…tppw", "did:key:uoCQ1CJy…dKsw"],
    "relays": ["https://relay.example.com"]
  },
  …
}
```

- `secret` is 32 new random bytes.
- `relays` can be the user's homes. Since they know the user, they can guess from
  the network address who writes there. Others know less.

**Then, in this order:**

1. **Open the room on its relays**: publish its first message to each (§5), signed
   in as an identity made for that relay. From then on, the relay takes what
   comes to that locator from anyone.
2. **Send the wraps**: one to the other person, on their homes, and one to the
   user, on their own ([Sending](../kinds/wrap.md#sending)). These too are sent
   as an identity made for the relay, never as the user.

In that order, there's a message in the room by the time Ivy hears of it.

- **The wrap to the user matters as much.** Without it, their other devices never
  learn of the conversation.
- One home that takes a wrap is enough to reach someone, but keep trying the
  others. If none does, tell the user that it wasn't delivered.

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

Encrypt it under the room's key, and publish what comes out to each of the room's
relays, without signing in:

```json record
{
  "id": "bafkreih4…",
  "author": "did:null:null",
  "key": null,
  "kind": "<room-record>",
  "published": "2026-12-27T10:00:05.000Z",
  "body": {
    "locator": "Zk1x…",
    "ciphertext": "gMAC…"
  },
  "sig": null
}
```

- **Send only the definition of `room-record` with it**, not that of `message`,
  which would say what's inside.
- **Show it at once**, and mark it as sent when one relay has it. It comes back in
  the app's own subscription, with the same `id` inside.
- **To try again, send the same room record**, not a new one. A relay that has it
  already says so, and nothing is said twice.
- `auth-required` means that the relay has nothing left of the room. Open it
  again, as at the start.

### More than text

| To | Send |
| --- | --- |
| Answer a message | a `message` with that one's address as `parent` |
| React | a [Message reaction](../kinds/message-reaction.md) |
| Edit | a new version, with the same `slot` and `published` |
| Delete | a version with `state` `deleted` and no text |
| Send a picture or a file | a `message` with `media`, each file encrypted under a secret of its own ([06 §3](../spec/06-encryption.md#3-encrypted-files)) |
| Have it disappear | a `message` with `expires` |

Each goes in a room record of its own, at the current room's locator, even if the
message it's about was in an older one.

**Never publish a [deletion](../spec/04-versions.md#5-deletion) of a message.**
Deletions are public, and it would show that the user wrote one. Relays keep the encrypted
record of a deleted message, unless the app
[planned for that](../kinds/room-record.md#deleting).

## 6. Notify

An app that isn't running hears of messages by push
([14](../spec/14-push.md)). It takes two registrations, which must not be tied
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
- The push has only the record's `id`. The app gets the record, opens it, and
  only then knows whether it's a message, an edit, or something the user wrote on
  another device ([Push notifications](../kinds/room.md#push-notifications)).

## 7. When something goes wrong

| What happened | Do |
| --- | --- |
| The secret leaked, or a relay is gone | Make a new version of the user's room with that person, with a new secret or other relays, and send the wraps again ([Changing it](../kinds/room.md#changing-it)) |
| The user wants no more of someone | Mute them, and stop reading the room. The other person isn't told |
| The signer can't open a wrap | It lacks the key: say that there's a conversation this device can't open |
| A signing key was `compromised` | Show what it signed as unverified, unless the app had it before ([Reading](../kinds/wrap.md#reading)) |
| The user's decapsulation key leaked | Have their signer change it ([06 §1](../spec/06-encryption.md#1-encryption-keys)), then give every room that the user can change a new secret |

A new secret protects only what's said after it.

## 8. Groups

A group is the same room, with these differences:

- Its slot is random, it may have a `name` and an `avatar`, and each member gets
  a wrap.
- **Only its owner changes it**, by a new version sent to all its members.
- **When the members change, so does the secret**, so that whoever left can't
  read on, and whoever joins can't read back.
- After a change, keep reading at the old locator for a day, for those who don't
  have the new version yet, and
  [leave out](../kinds/room.md#changing-it) what someone removed says there.
- Members leave with a [Room leave](../kinds/room-leave.md).

## What it doesn't do

- **It doesn't hide that someone was written to.** The homes see that a wrap of a
  room arrived, and when. The room's relays see how much is said, when, and from
  which network addresses.
- **It isn't deniable.** Messages are signed, so whoever has one can show others
  who wrote it.
- **It has no forward secrecy.** Whoever gets a room's secret can read all that
  was said under it
  ([rationale](rationale.md#a-room-has-one-secret-not-a-ratchet)). What should be
  gone by then needs `expires`.
- **It has no read receipts or typing** that all apps share yet
  ([to do](todo.md#messages)). An app can make
  [kinds of its own](../kinds/room.md#kinds-for-rooms) for them.

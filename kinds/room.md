# Room

A **room** is a private conversation: a direct message, a group chat of up to
64, or notes to oneself. It is between the people in it, who never change and
are all alike: nobody owns it. Its record holds a secret, and goes to each of
them once, in a [Wrap](wrap.md). From then on, all they say is encrypted under
that secret, and kept once on the room's relays, which can't tell who is in it.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<room>",
  "slot": "bafkreif4…",
  "published": "2026-12-20T11:02:40.000Z",
  "updated": "2026-12-20T11:02:40.000Z",
  "body": {
    "secret": "n3Vb…",
    "members": ["did:key:uoCQ1CJy…dKsw", "did:key:uoCQVf6g…tppw"],
    "relays": ["https://relay.example.com"]
  },
  …
}
```

What people say in it is in [Room record](room-record.md)s, each holding a
[Message](message.md), a [Message reaction](message-reaction.md), or a record of
[any other kind made for rooms](#kinds-for-rooms).

## The least an app needs

To send and get private messages:

1. **Read** the user's wraps of kind `room` from their homes, and have the
   signer decrypt them. Keep them: that's every conversation.
2. **For each**, [derive](#the-secret) the locator and the key, and subscribe
   to the locator on the room's relays.
3. **To write** to people there's no room with, [make one](#starting).
4. **Send** a signed `message`, encrypted under the key.

The signer opens one wrap for each room, and signs what the user sends. The app
does the rest. [Direct messages](../docs/messages.md) goes through it step by step.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `secret` | `base64url` | yes | 32 random bytes, which open the room ([below](#the-secret)) |
| `members` | `array` of `identity` | yes | Everyone in it, its author too, in the order of their characters' code points |
| `relays` | `array` of `url` | yes | Base URLs ([07 §1.1](../spec/07-relays.md#11-relay-urls)) of the 1–3 relays that keep it. Each holds all of it |
| `name` | `string` | no | What a group is called |
| `avatar` | `avatar` | no | A group's picture, encrypted ([Media and emoji](media.md)) |

The body is open, so an app can add settings of its own
([Names](design.md#names)).

**The slot is made from `members`** ([03 §3.2](../spec/03-definitions.md#32-slot)),
so rooms of the same people have the same one, whoever made them. **They are one
conversation**, and its name is the slot.

| Members | It is |
| --- | --- |
| Its author | notes to themselves |
| Two | a direct message |
| 3 to 64 | a **group** |

A room is ignored if its author isn't a member, if `members` isn't in order, or
if it has a `name` or an `avatar` and isn't a group: a person goes by their own.
Relays never see it, so clients check.

## The secret

```notation
locator = HKDF-SHA256(ikm = secret, salt = UTF-8(slot), info = "ankh/v1/room/locator", 32)
key     = HKDF-SHA256(ikm = secret, salt = UTF-8(slot), info = "ankh/v1/room/key", 32)
```

- `locator`, in base64url, is where relays keep what is said
  ([Room record](room-record.md)). It tells nothing of the key.
- `key` encrypts it.
- The secret MUST be made at random for each conversation.
- The slot is the room's, so what is said among some people can't be shown as
  said among others, even by one of them who gives another room the same secret.

## Starting

1. Look for a room of the same people first. If there's one, write there.
2. Choose the relays: the author's homes will do ([11](../spec/11-homes.md)).
3. **Open the room on each**: publish a room record there, authenticated. From
   then on, the relay takes others from anyone who knows the locator
   ([10 §1.1](../spec/10-policy.md#11-which-records-it-takes)). If there's
   nothing to say yet, its `ciphertext` is a type
   ([06 §2](../spec/06-encryption.md#2-sealing)) and 2,088 random bytes, as long as
   a short message's. It looks like any other, and readers skip it, as it doesn't
   open.
4. Have the signer sign the `room`, and send each member, the author too, a
   wrap of it ([Sending](wrap.md#sending)).

Messages can follow at once: nobody has to answer first.

**Someone new.** A room from someone the user doesn't know is a request.
Clients SHOULD ask before they show it among the others, and MUST NOT connect
to its relays until the user opens it: whoever made it chose them, and would
learn the user's network address.

## The current room

A conversation may have many rooms: each member may make one, and any number of
versions of it. The **current** one is the one that [04 §1](../spec/04-versions.md#1-addresses-and-versions)
would choose if they were all versions at one address. It says where people write,
and what the conversation is called.

So if two people start a conversation at once, both write to the later room as
soon as they have both, and lose nothing said in the other.

- Clients show what is said in all of a conversation's rooms as one.
- **Keep every room.** An old secret still opens what was said under it, and
  nothing else does. Clients MUST NOT delete a wrap of a `room` for having read
  it: it's how the user's next device gets it.
- One dated in the future doesn't count until then.

## Changing it

**Any member may change the secret, the relays, the name or the picture.** They
publish their own room with these people, a first one or a new version of it
([04 §1.1](../spec/04-versions.md#11-editing)), and send it to each member in a
wrap, as at the start.

- **It has everything**, not only what changed: what stays is copied from the
  current room, the secret too.
- Change the `secret` when it may have leaked. It protects only what's said after.
- A new locator, or new relays, are opened first, as at the start.
- `updated` MUST be later than the current room's, or it changes nothing.

**Others go on writing to the old room until they have the new one**, so clients
SHOULD keep subscribing to it for a day, and then stop.

What the user has scheduled ([07 §7](../spec/07-relays.md#7-scheduled-records))
would be published under the old secret, where nobody looks by then. Clients
SHOULD cancel it, and schedule it again in the new room.

## Other people

**Who is in a conversation never changes.** With one more, or one less, it's
another conversation, with a secret of its own. To add someone, or to go on
without someone, start one with those who should be in it.

- Clients SHOULD offer that where people look for how to add or remove someone,
  with the name and picture filled in, and say that what was said before stays
  where it is. Whoever is new can't read it.
- If there was one of the same people before, it goes on there.
- **To leave**, the user's client stops reading, and remembers that
  ([Private data](design.md#private-data)). Others aren't told, unless the user
  tells them. They can go on writing where the user has the secret, or start one
  without them.
- Whoever won't stop renaming a group, or fills it with junk, is left out the same
  way.

A group that people join and leave, with someone to say who may, needs more than
this ([to do](../docs/todo.md#communities)).

## Reading

Ask each relay by locator, for all rooms at once:

```json query
{ "where": { "kind": "<room-record>", "body.locator": { "$in": ["Zk1x…", "p0Qa…"] } } }
```

- Send it as a `POST` ([08 §1](../spec/08-queries.md#1-a-query)), so locators
  aren't in URLs, which servers log.
- **MUST NOT authenticate as the user**, to read a room or to write in one. It
  would tell the relay who is in it. Reading needs no identity, nor does
  writing once the room is open. To open one, use an identity made for it
  ([10 §3](../spec/10-policy.md#3-identities-for-one-relay)), unless the relay
  takes records only from people it knows.
- Asking for several rooms on one connection tells the relay that one person is
  in them.

## Push notifications

An app that isn't running hears of a room by registering its locator
([13](../spec/13-push.md)), with each of the room's relays:

```json push-queries
{ "rooms": { "where": { "kind": "<room-record>", "body.locator": { "$in": ["Zk1x…", "p0Qa…"] } } } }
```

- **MUST NOT be as the user**, nor with a target that is also in one of the
  user's own registrations: either would tell the relay who is in the room. An
  identity made for the relay ([10 §3](../spec/10-policy.md#3-identities-for-one-relay))
  with a target of its own will do for all rooms there, which tells it no more
  than asking for them on one connection does.
- A room record is too long to be in a push, which has its `id`. So the app
  fetches it, without authenticating.
- The relay can't tell a message from an edit, a reaction, or what the user
  sent from another device. The app opens it to know, and then updates what it
  shows for the room rather than say that a message is new.
- When a room's secret or relays change, or the user leaves, the app registers
  again.

## Kinds for rooms

Anyone can make a kind to be used in rooms, such as a poll. It has:

- `publish` `refuse` ([03 §3.9](../spec/03-definitions.md#39-publish)), so a
  member who hands one to relays bare is refused;
- a required field `locator`, a `string` with the pattern `[A-Za-z0-9_\-]{43}`,
  that says which room the record is for. It's signed, so nobody can move what
  someone said to another room.

What clients do with records applies to those in rooms:

- **An edit** is a later version at the same address
  ([04 §1](../spec/04-versions.md#1-addresses-and-versions)), among the
  records of one conversation. It names the locator it's sent to, not that of
  the one it replaces.
- A record is referred to by its `ankh:` URI
  ([02 §5.1](../spec/02-records.md#51-a-records-uri)).
- Clients skip kinds they don't know.

## What a room doesn't protect

- **From a leak.** Whoever has a secret reads all that was said under it. A new
  secret protects what follows. Whoever has a member's decapsulation key opens
  their wraps, and so every room they were sent
  ([06 §1](../spec/06-encryption.md#1-encryption-keys)). What should be gone by
  then has `expires`.
- **From its members.** What they say is signed, so any of them can prove to
  others who said what. Any of them can keep it, pass on the secret, or fill
  the room with junk.
- **From its relays**, how much is said and when, and the network addresses of
  those who write and read. A relay that is also someone's home, and sees them
  authenticate from the same address, can guess who they are.
- **That someone was sent a `room`**: their home sees a wrap of that kind
  arrive, and when.
- **From whatever stores its files**, as any encrypted file
  ([06 §3](../spec/06-encryption.md#3-encrypted-files)).

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "room",
  "slot": { "type": "cid", "from": ["body.members"] },
  "publish": "refuse",
  "expires": "forbidden",
  "readers": ["body.members"],
  "types": {
    "avatar": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 131072 },
        "secret": { "type": "key", "role": ["file"] },
        "width": { "type": "integer", "min": 1 },
        "height": { "type": "integer", "min": 1 },
        "thumbhash": { "type": "base64url", "min": 23, "max": 48 },
        "alt": { "type": "string", "max": 4000 }
      },
      "required": ["url", "type", "cid", "size", "secret", "width", "height", "thumbhash"]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "secret": { "type": "base64url", "min": 43, "max": 43 },
      "members": { "type": "array", "of": { "type": "identity" }, "min": 1, "max": 64, "unique": true, "index": ["exact"] },
      "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 3, "unique": true },
      "name": { "type": "string", "min": 1, "max": 128 },
      "avatar": { "type": "ref", "to": "avatar" }
    },
    "required": ["secret", "members", "relays"],
    "open": true
  }
}
```

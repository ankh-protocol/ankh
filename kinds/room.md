# Room

**TL;DR:** a **room** is a private conversation, of two people or a group of up
to 64. Its record holds a secret, and goes to each of them once, in a
[Wrap](wrap.md). From then on, all they say is encrypted under that secret, and
kept once on the room's relays, which can't tell who is in it.

| Kind | `room` |
| --- | --- |
| Id | `bafkreiaixmq4m7jv2ns25kb3uniokkofb57d7fghol25damno4pjvsrsga` |
| Storage | addressable |
| Slot | the other person's identity, or random for a group |
| In a space | never |
| Published | never by itself: relays refuse it |
| Read by | whoever it names in `members` |
| Deleted by | its author |

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<room>",
  "slot": "did:key:uoCQ1CJy…dKsw",
  "published": "2026-12-20T11:02:40.000Z",
  "updated": "2026-12-20T11:02:40.000Z",
  "body": {
    "secret": "n3Vb…",
    "members": ["did:key:uoCQVf6g…tppw", "did:key:uoCQ1CJy…dKsw"],
    "relays": ["https://relay.example.com"]
  },
  …
}
```

What people say in it is in [Room record](room-record.md)s, each holding a
[Message](message.md), a [Message reaction](message-reaction.md), a
[Room leave](room-leave.md), or a record of
[any other kind made for rooms](#kinds-for-rooms).

## The least an app needs

To send and get direct messages:

1. **Read** the user's wraps of kind `room` from their homes, and have the
   signer decrypt them. Keep them: that's every conversation.
2. **For each**, [derive](#the-secret) the locator and the key, and subscribe
   to the locator on the room's relays.
3. **To write** to someone there's no room with, [make one](#starting).
4. **Send** a signed `message`, encrypted under the key.

The signer opens one wrap for each room, and signs what the user sends. The app
does the rest.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `secret` | `base64url` | yes | 32 random bytes, which open the room ([below](#the-secret)) |
| `members` | `array` of `identity` | yes | Everyone in it, its author too |
| `relays` | `array` of `url` | yes | Base URLs ([05 §1.1](../spec/05-relays.md#11-relay-urls)) of the 1–3 relays that keep it. Each holds all of it |
| `name` | `string` | no | What a group is called |
| `avatar` | `avatar` | no | A group's picture, encrypted ([Media and emoji](media.md)) |

The body is open, so an app can add settings of its own
([Names](design.md#names)).

- **A slot that is an identity** makes the room one between it and the author,
  who are its only members. With the author's own, it's for notes to
  themselves. Such a room has no `name` or `avatar`.
- **Any other slot** makes it a **group**, its author the **owner**. Slots are
  random ([Storage and slots](design.md#storage-and-slots)).
- A room whose author isn't a member, or that breaks the first rule, is
  ignored. Relays never see it, so clients check.

## The secret

```notation
locator = HKDF-SHA256(ikm = secret, salt = "", info = "ankh/v1/room/locator", 32)
key     = HKDF-SHA256(ikm = secret, salt = "", info = "ankh/v1/room/key", 32)
```

- `locator`, in base64url, is where relays keep what is said
  ([Room record](room-record.md)). It tells nothing of the key.
- `key` encrypts it.
- The secret is made at random for each room, and never used for another.

## Starting

1. Choose the relays: the author's homes will do ([09](../spec/09-homes.md)).
2. **Open the room on each**: publish a room record there, authenticated. From
   then on, the relay takes others from anyone who knows the locator
   ([08 §1.1](../spec/08-policy.md#11-which-records-it-takes)). If there's
   nothing to say yet, its `ciphertext` is 2,088 random bytes, as long as a
   short message's. It looks like any other, and readers skip it, as it doesn't
   open.
3. Have the signer sign the `room`, and send each member, the author too, a
   wrap of it ([Sending](wrap.md#sending)).

Messages can follow at once: nobody has to answer first.

**Someone new.** A room from someone the user doesn't know is a request.
Clients SHOULD ask before they show it among the others, and MUST NOT connect
to its relays until the user opens it: whoever made it chose them, and would
learn the user's network address.

## The current version

A conversation may have several versions of its room, each with a secret. The
**current** one is where people write:

| Conversation | Its versions | Current |
| --- | --- | --- |
| A group | those at its address, all by its owner | by [04 §1](../spec/04-versions.md#1-addresses-and-versions) |
| Between two | those of either person's room with the other | the same rule, over both addresses |

So if two people start a room with each other at once, both write to the later
one as soon as they have both, and lose nothing said in the other.

- Clients show all versions of a conversation as one.
- **Keep every version.** An old secret still opens what was said under it, and
  nothing else does. Clients MUST NOT delete a wrap of a `room` for having read
  it: it's how the user's next device gets it.
- One dated in the future doesn't count until then.

## Changing it

The owner of a group publishes a new version
([04 §1](../spec/04-versions.md#1-addresses-and-versions)), with `prev`, and
sends it to each member in a wrap, as at the start.

- **If `members` changes, `secret` MUST too**, whether someone joins or leaves.
  So who is removed can't read what follows, and who joins can't read what
  came before.
- If only `name`, `avatar` or `relays` changes, the secret MAY stay.
- New relays are opened first, as at the start.
- To let someone who joins read what came before, the owner sends them the
  older versions too. `readers` lets signers open only those that name them, so
  that takes new versions with old secrets, which clients SHOULD NOT make
  unless the user asks.
- Between two, either person makes a new version, of their own room with the
  other: when a secret has leaked, or a relay is gone.

**Only the owner** changes a group. If the owner is gone, a member starts
another. Several people changing one at once would need a way to agree on whose
change counts ([rationale](../docs/rationale.md#a-group-has-one-owner)).

**After a change**, others go on writing to the old version until they have the
new one:

- Clients SHOULD keep subscribing to an old version's locator for a day, and
  then stop.
- What is found there by someone who isn't in the current version, dated after
  it, doesn't count. They still have the old secret, and may write.

## Leaving

A member publishes a [Room leave](room-leave.md), and their client stops
reading. The owner's client SHOULD then make a version without them, since they
still have the secret. The owner's own ends the group.

## Reading

Ask each relay by locator, for all rooms at once:

```json query
{ "where": { "kind": "<room-record>", "body.locator": { "$in": ["Zk1x…", "p0Qa…"] } } }
```

- Send it as a `POST` ([06 §1](../spec/06-queries.md#1-a-query)), so locators
  aren't in URLs, which servers log.
- **MUST NOT authenticate as the user**, to read a room or to write in one. It
  would tell the relay who is in it. Reading needs no identity, nor does
  writing once the room is open. To open one, use an identity made for it
  ([08 §3](../spec/08-policy.md#3-identities-for-one-relay)), unless the relay
  takes records only from people it knows.
- Asking for several rooms on one connection tells the relay that one person is
  in them.

## Push notifications

An app that isn't running hears of a room by registering its locator
([14](../spec/14-push.md)), with each of the room's relays:

```json push-queries
{ "rooms": { "where": { "kind": "<room-record>", "body.locator": { "$in": ["Zk1x…", "p0Qa…"] } } } }
```

- **MUST NOT be as the user**, nor with a target that is also in one of the
  user's own registrations: either would tell the relay who is in the room. An
  identity made for the relay ([08 §3](../spec/08-policy.md#3-identities-for-one-relay))
  with a target of its own will do for all rooms there, which tells it no more
  than asking for them on one connection does.
- A room record is too long to be in a push, which has its `id`. So the app
  fetches it, without authenticating.
- The relay can't tell a message from an edit, a reaction, or what the user
  sent from another device. The app opens it to know, and then updates what it
  shows for the room rather than say that a message is new.
- When a room gets a new version, or the user leaves, the app registers again.

## Kinds for rooms

Anyone can make a kind to be used in rooms, such as a poll. It has:

- `publish` `refuse` ([02 §3.12](../spec/02-definitions.md#312-publish)), so a
  member who hands one to relays bare is refused;
- a required field `locator`, a `string` with the pattern `[A-Za-z0-9_\-]{43}`,
  that says which room, and which version, the record is for. It's signed, so
  nobody can move what someone said to another room.

What clients do with records applies to those in rooms:

- **An edit** is a later version at the same address
  ([04 §1](../spec/04-versions.md#1-addresses-and-versions)), among the
  records of one conversation. It names the locator it's sent to, not that of
  the one it replaces.
- A record is referred to by its `ankh:` URI
  ([01 §5.1](../spec/01-records.md#51-a-records-uri)).
- Clients skip kinds they don't know.

## What a room doesn't protect

- **From a leak.** Whoever has a secret reads all that was said under it. A new
  version protects what follows. Whoever has a member's decapsulation key opens
  their wraps, and so every room they were sent
  ([11 §1](../spec/11-encryption.md#1-encryption-keys)). What should be gone by
  then has `expires`.
- **From its members.** What they say is signed, so any of them can prove to
  others who said what. Any of them can keep it, pass on the secret, or fill
  the room with junk.
- **From its relays**, how much is said and when, and the network addresses of
  those who write and read. A relay that is also someone's home, and sees them
  authenticate from the same address, can guess who they are.
- **That someone was sent a `room`**: their home sees a wrap of that kind
  arrive, and when.
- **From servers of files**, as any encrypted file
  ([11 §3](../spec/11-encryption.md#3-encrypted-files)).

## Definition

The exact definition, whose hash is the kind's id
([02 §2](../spec/02-definitions.md#2-kind-ids)):

```json definition
{
  "name": "room",
  "storage": "addressable",
  "slot": { "type": "string", "min": 1, "max": 256 },
  "publish": "refuse",
  "space": "forbidden",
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
    "closed": false
  }
}
```

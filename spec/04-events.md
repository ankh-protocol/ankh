# 04 Events

Events are what users publish: posts, profiles, reactions, follows and
everything else. They look like Nostr's, with these differences:

- the author is an identity rather than a key, the event names the device
  that signed it, and it refers to the key state that authorized that device;
- kinds are names, not numbers;
- **every event is addressable.** Its address is (author, kind, slot), and a
  new version at the same address replaces it, so anything can be edited.
  Nostr's regular, replaceable, addressable and ephemeral categories are gone.

## 1. Format

| Member | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | digest | yes | `D(event; id, sig)`. |
| `author` | digest | yes | The author's identity. |
| `device` | digest | yes | The device id of the signing key. |
| `kel` | `[integer, digest]` | yes | `[seq, digest]` of the author's key state the signer relied on. |
| `created_at` | integer | yes | Timestamp, in milliseconds ([01 §7](01-encoding.md#7-timestamps)). |
| `kind` | string | yes | What the event is (§5). |
| `slot` | string | yes | Which instance of the kind (§6). At most 256 characters; may be empty. |
| `prev` | digest | no | The `id` of the version this one replaces (§6). Absent on an address's first version. |
| `expires` | integer | no | When the event stops being valid, in milliseconds (§7). MUST be greater than `created_at`. |
| `tags` | array of arrays of strings | yes | Each tag has at least one element. Tag names may be any length. |
| `content` | string | yes | |
| `sig` | base64url | yes | The device's signature over `id`, context `ankh/v1/event`. |

An event MUST NOT contain any other member. Everything except `id` and `sig`,
including `slot` and `prev`, is covered by the id and the signature.

```json
{
  "id": "bbb2…e1",
  "author": "e3b0…55",
  "device": "8a1f…0c",
  "kel": [3, "d41d…7e"],
  "created_at": 1765070000123,
  "kind": "note",
  "slot": "01kbx4m2qzc2v8d0h7w3n5r9tf",
  "prev": "aaa1…07",
  "tags": [["t", "ankh"]],
  "content": "Hello, quantum world.",
  "sig": "…"
}
```

The `kel` reference lets a verifier fetch exactly the key state it needs, and
tells it when a relay's copy of the KEL is behind. Clients SHOULD refer to the
newest accepted state they know.

## 2. Validation

An event is **valid** when:

1. It is well formed ([01](01-encoding.md), §1 and §5), within the size limit,
   and `id` is correct.
2. The author's KEL, chosen by [03 §5](03-witnesses.md#5-fork-choice),
   contains an accepted event at `kel[0]` whose `digest` is `kel[1]`, and the
   identity isn't disputed or abandoned at or before `kel[0]`.
3. `device` is an active device in the state at `kel[0]`.
4. `sig` verifies with that device's key.
5. The device's removal, if any, allows it (§4).
6. For kind `deletion`, it follows §8.

If the verifier can't get the KEL up to `kel[0]`, the event is **unresolved**.
It is neither valid nor invalid until the KEL turns up. Relays and clients
SHOULD fetch it ([05 §3](05-relays.md#3-key-event-logs)).

Validity is a property of the event alone. Whether a version may replace
another (§6) and whether an event has expired (§7) or been deleted (§8) are
decided by whoever stores it, against what they have.

## 3. Identity, not keys

`author` never changes, whatever happens to the keys. Everything that points
at a user uses it: `p` tags, filters, follows, mentions, zaps, names. A user's
devices are interchangeable: a note written on the phone can be edited from the
laptop, and a deletion from any device applies to events from all of them.

## 4. Revoked devices

A device removed by a `dev` event at `seq` *m* ([02 §2.3](02-identity.md#23-dev-device-changes))
can't sign events that refer to a state at *m* or later, because it isn't
active there. Its events that refer to earlier states are judged by the
removal's reason:

- **`retired`**: they stay valid. Use this for a device that was wiped or
  replaced and whose key was destroyed.
- **`compromised`**: they are valid only if their `id` is in a checkpoint blob
  anchored anywhere in the accepted KEL ([02 §2.4](02-identity.md#24-ixn-interaction)).
  Anyone holding a stolen key can sign events that claim old dates and old key
  states, so only checkpoints can tell the owner's events from the thief's.

To check a checkpoint, a verifier fetches the blob by its hash from Blossom
servers, checks it hashes to the anchored digest and has `count` ids, and
looks the event's id up in it.

Clients SHOULD checkpoint before revoking a device as compromised when they
can, so the owner's history survives.

## 5. Kinds

A kind is a name. There are two forms:

| Form | Pattern | Examples |
| --- | --- | --- |
| **Core** | lowercase letters and digits, in words joined by single hyphens | `note`, `profile`, `reaction`, `device-keys` |
| **Extension** | a DNS domain name, `/`, then a core-form name | `ditto.pub/zap-split`, `example.com/recipe` |

Formally, a kind matches one of:

```
core      = word *("-" word)                   ; word = 1*(a-z / 0-9)
extension = label 1*("." label) "/" core       ; label = 1*(a-z / 0-9 / "-")
```

and is at most 128 characters long. Anything else is invalid.

Core names are defined by this specification and by documents that extend it.
Anyone may define an extension kind under a domain they control, without
asking anyone, so kinds never collide and no registry is needed. The domain
says who defined the kind; it has nothing to do with where events are stored.
An incompatible change to a kind is a new kind, not a version number.

A kind's definition says what its slot means (§6.2), what its tags and
content hold, and anything else about how clients treat it, such as whether
editing it makes sense or whether references to it name a version (§6.3).
Relays need to know nothing about kinds, except `deletion` (§8).

**`content` is text; structured data goes in tags.** Kind definitions SHOULD
NOT put JSON or other encoded data in `content`. A tag holds one field, can
repeat, keeps its order, and can be filtered by relays without them knowing
the kind; JSON in a string can do none of that.

## 6. Addresses and versions

### 6.1 Addresses

An event's **address** is the triple (`author`, `kind`, `slot`). Events with
the same address are **versions** of one thing, such as a post and its edits.
Two events are at the same address only if all three members are equal; a
slot of `""` is just another value.

A version with no `prev` is a **first version**. A version with `prev` names
the version it replaces, which MUST be at the same address. The versions at an
address form a tree linked by `prev`. Its **heads** are the versions no other
version at the address names as `prev`.

Normally an address has one head. It has more when two devices edit the same
version without seeing each other's edit, and two relays each accept a
different one ([05 §2.1](05-relays.md#21-publishing-and-conflicts) keeps a
single relay from doing that). A client that finds several heads SHOULD merge
them, by publishing a version that replaces one of them with the others'
changes included, or else show the newest (highest `created_at`, then lowest
`id`).

### 6.2 Choosing a slot

Each kind's definition says what its slot holds. Common patterns:

| Pattern | Slot | For |
| --- | --- | --- |
| **New each time** | a fresh, unique, time-sortable string: SHOULD be a ULID ([spec](https://github.com/ulid/spec)) in lowercase | posts, comments, messages, anything there can be many of |
| **One per target** | the identity, event id or other thing the event is about | follows, reactions, reposts, so they can't be duplicated and are undone by deletion |
| **One per author** | `""` | profiles, settings, relay lists |
| **Named** | a name the author chooses | articles, lists, documents |

ULIDs begin with their creation time, so slots of posts sort in the order they
were written. A client that reuses a slot by mistake doesn't overwrite
anything: a relay refuses a first version at an address that already has
heads (§6.4).

### 6.3 References

A reference to an event names its address, and MAY also name one version of
it. In tags, an address is written as three elements, author, kind and slot,
optionally followed by a version id:

```json
["a", "e3b0…55", "note", "01kbx4m2qzc2v8d0h7w3n5r9tf"]
["a", "e3b0…55", "note", "01kbx4m2qzc2v8d0h7w3n5r9tf", "aaa1…07"]
```

The first form means "whatever the current version is"; the second points at
exactly what the referrer saw. A kind's definition says which its references
use. Replies, quotes and reports usually name the version, so a post can't be
edited into something else after people have answered it; clients SHOULD show
when the referenced version has since been replaced.

### 6.4 Rules for storing versions

Whoever stores events (relays, and clients with a local store) keeps versions
consistent:

1. A first version is accepted only if the store has no heads at its
   address, and the address isn't deleted for it (§8).
2. A later version is accepted only if its `prev` is a head the store has.
3. Old versions MAY be kept. They are ordinary events and can be fetched like
   any other, which gives edit history. Stores decide for themselves how long
   to keep them, as they do for any event.

Relays answer a refusal with `conflict` ([05 §2.1](05-relays.md#21-publishing-and-conflicts)),
telling the client the current head so it can merge and try again.

### 6.5 Order

When events are listed by time, an address is placed by when it was first
posted: the `created_at` of the earliest version the store has at that
address. An edit doesn't move an old post to the top of a feed. The current
head's `created_at` says when it was last edited.

## 7. Expiration

An event with `expires` is valid until that time and no longer. Stores SHOULD
delete it then, and MUST NOT serve it afterwards. Relays MAY skip storing an
event that expires within a minute of arriving and only pass it to live
subscribers, which is how short-lived events like typing indicators work.
Because `expires` is signed, nobody can make a short-lived event permanent.

## 8. Deletion

Deletion is the one kind relays act on themselves.

A **deletion** event has kind `deletion`, a new-each-time slot, no `prev`, and
one or more tags naming addresses of the same author to delete:

```json
{
  "kind": "deletion",
  "slot": "01kbx9d3e5a8q2w0r6t1y4v7kp",
  "tags": [["a", "e3b0…55", "note", "01kbx4m2qzc2v8d0h7w3n5r9tf"]],
  "content": "",
  …
}
```

- Each `a` tag has exactly four elements: `"a"`, the author (which MUST equal
  the deletion's own `author`), a kind and a slot. A deletion removes every
  version at the address, so it doesn't name a version.
- A deletion MUST NOT have `prev`, and an address of kind `deletion` can't be
  deleted: deletions are final.
- A store holding a valid deletion removes every version at each named address
  whose `created_at` is not later than the deletion's, keeps the deletion as
  a tombstone, and refuses those versions if they come again.
- A first version at a deleted address with a `created_at` later than the
  deletion's starts the address again.
- `content` MAY give a reason.

Relays SHOULD keep deletions indefinitely and pass them on to other relays,
so deleted events don't come back from somewhere else.

## 9. Nostr's kinds and tags

Ankh carries over the meaning that NIPs give Nostr's kinds and tags, with
these changes:

- Kinds get names. The ones in common use map as follows; others get names as
  their definitions are written.

  | Nostr | Ankh kind | Slot |
  | --- | --- | --- |
  | `0` profile | `profile`, with fields as tags (§10.1) | `""` |
  | `1` note | `note` | new each time |
  | `3` follow list | `follow`, one event per followed identity | the identity followed |
  | `5` deletion | `deletion` (§8) | new each time |
  | `6`, `16` repost | `repost` | the event reposted |
  | `7` reaction | `reaction` | the event reacted to |
  | `14` chat message | `chat` | new each time |
  | `1111` comment | `comment` | new each time |
  | `1984` report | `report` | new each time |
  | `10002` relay list | `relays` | `""` |
  | `22242` relay auth | `auth` ([05 §6](05-relays.md#6-authentication)) | new each time |
  | `30023` long-form article | `article` | its `d` tag |

- Wherever a NIP puts a public key (the `p` tag, `authors` in a filter, keys
  in lists), Ankh puts an identity.
- A NIP's `a` tag (`"<kind>:<pubkey>:<d>"`) becomes the address form of §6.3,
  and its `d` tag becomes the slot.
- These NIPs don't apply, because Ankh replaces them: NIP-04 and NIP-44
  encryption, NIP-17 and NIP-59 sealing and gift wrapping ([06](06-encryption.md)
  replaces them), NIP-09 deletion (§8), NIP-16 and NIP-33 replaceable events
  (§6), NIP-40 expiration (§7), NIP-26 delegation (devices replace it), NIP-46
  remote signing (it may come back for controller keys), and NIP-05 (replaced
  by [07](07-names.md)).

## 10. Kinds Ankh defines

| Kind | Slot | Defined in |
| --- | --- | --- |
| `deletion` | new each time | §8 |
| `auth` | new each time | [05 §6](05-relays.md#6-authentication) |
| `device-keys` | the device id | [06 §2](06-encryption.md#2-device-encryption-keys) |
| `chat` | new each time | [06 §4](06-encryption.md#4-private-envelopes) |
| `profile` | `""` | §10.1 |

The Nostr migration claim is a Nostr event, so it keeps a Nostr kind number,
`1776` ([08 §2](08-nostr-migration.md#2-the-claim)).

### 10.1 Profiles

A **profile** describes its author. Its slot is `""`, its `content` is the
author's bio, as plain text, and its fields are tags:

```json
{
  "kind": "profile",
  "slot": "",
  "tags": [
    ["name", "Alice"],
    ["picture", "https://example.com/alice.jpg"],
    ["banner", "https://example.com/banner.jpg"],
    ["website", "https://alice.example"],
    ["website", "https://blog.alice.example"],
    ["name_address", "alice@example.com"],
    ["lud16", "alice@getalby.com"]
  ],
  "content": "Post-quantum nerd. Building Ankh.",
  …
}
```

| Tag | Meaning | Repeats |
| --- | --- | --- |
| `name` | The name to show | no |
| `picture` | URL of an avatar | no |
| `banner` | URL of a wide header image | no |
| `website` | URL of a website | yes |
| `name_address` | A name the author claims ([07](07-names.md)) | no |
| `lud16` | A Lightning address for payments | no |
| `bot` | Present (with no value) if the account is automated | no |

Clients show repeated fields in the order given, and ignore tags they don't
know. Other documents and extensions may define more tags. For tags that
don't repeat, a client uses the first one.

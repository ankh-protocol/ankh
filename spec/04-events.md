# 04 Events

Events are what users publish: posts, profiles, reactions, follows and
everything else. They descend from Nostr's, with these differences:

- the author is an identity, an SLH-DSA root key ([02](02-identity.md)), and
  the event names the key that signed it, which the root issued in a key
  event ([03](03-keys.md));
- signatures are Falcon-512, 666 bytes, except on key events;
- kinds are names, not numbers;
- **every event is addressable.** Its address is (author, kind, slot), and a
  new version at the same address replaces it, so anything can be edited.
  Nostr's regular, replaceable, addressable and ephemeral categories are gone;
- tags and content are replaced by one CBOR map, the **body**, which
  relays can query by path ([05 §2.2](05-relays.md#22-queries)).

## 1. Format

| Member | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | digest | yes | SHA-256 of the bytes before the trailer. |
| `author` | identity | yes | The author's root key ([02 §1](02-identity.md#1-the-identity)). |
| `key` | digest | yes, except in key events | The key digest of the signing key that made `sig` ([02 §3](02-identity.md#3-how-an-event-proves-its-author)). Absent in a `key` event, which the root signs ([03 §1](03-keys.md#1-the-key-event)). |
| `published` | timestamp | yes | When the address was first published ([01 §7](01-encoding.md#7-timestamps)). The same in every version (§6.4). |
| `updated` | timestamp | yes | When this version was made. Equal to `published` on a first version, and never earlier. |
| `kind` | string | yes | What the event is (§5). |
| `slot` | string | yes | Which instance of the kind (§6). At most 256 characters; may be empty. |
| `prev` | digest | no | The `id` of the version this one replaces (§6). Absent on an address's first version. |
| `expires` | timestamp | no | When the event stops being valid (§7). MUST be later than `updated`. |
| `body` | object | yes | What the event says (§1.1). May be empty. |
| `sig` | signature | yes | The signature over `id` by the signing key `key` names, in context `ankh/v1/event`; in a key event, by the root, in context `ankh/v1/key` ([01 §6](01-encoding.md#6-signatures)). |

An event MUST NOT contain any other member. Everything except `id` and `sig`
is covered by the id and the signature.

The wire format concatenates these fields in order, without alignment or
padding. Fixed-width integers are big-endian. `u` means unsigned and `i`
means signed two's complement.

| Field | Encoding |
| --- | --- |
| Version | `u8` equal to `1` |
| Flags | `u8`: `0x01` for `key`, `0x02` for `prev`, `0x04` for `expires` |
| `author` | 32 raw bytes |
| `key` if present | 32 raw bytes |
| `published`, then `updated` | `i64` Unix milliseconds each |
| `expires` if present | `i64` Unix milliseconds |
| `prev` if present | 32 raw bytes |
| `kind` | Varint byte length, then UTF-8 |
| `slot` | Varint byte length, then UTF-8. An empty slot is `00`. |
| `body` | Varint byte length, then one deterministic CBOR map (§1.1) |
| Trailer: `id` | 32 raw bytes, `H` of everything from version through body |
| Trailer: `sig` | 7,856 raw bytes for kind `key`, 666 otherwise |

Each length counts only the bytes that follow it for that field. Encode
it as unsigned LEB128: write seven bits per byte, least significant group
first, and set the high bit on every byte except the last. Use the shortest
encoding. For example, 127 is `7f`, 128 is `80 01`, and an empty body map
with its length is `01 a0`.

Each flag bit is set exactly when its field is present. Reject other bits,
unknown versions, malformed UTF-8, truncated or non-minimal varints and
lengths that exceed the field or event limits. The trailer MUST start
immediately after the declared body and end at the end of the event.
Check the id against the received prefix, including version, flags and all
three length prefixes.

In [JSON](01-encoding.md#1-binary-encoding-and-json), omit version, flags
and lengths. Encode `id` and `prev` as `aevt1…`, `author` as `ankh1…`,
`key` as `akey1…` and `sig` as unpadded base64url. For example:

```json
{
  "id": "aevt1xr…",
  "author": "ankh1hdvp…",
  "key": "akey1qp…",
  "published": "2026-12-06T22:33:20.123Z",
  "updated": "2026-12-07T04:06:40.456Z",
  "kind": "article",
  "slot": "why-ankh",
  "prev": "aevt1ms…",
  "body": {
    "title": "Why Ankh",
    "image": { "url": "https://example.com/cover.jpg", "alt": "An ankh in circuitry", "width": 1200, "height": 630 },
    "mentions": ["ankh1sa…"],
    "topics": ["quantum", "nostr"],
    "content": "# Why Ankh\n\nPost-quantum signatures are big…"
  },
  "sig": "…666 bytes…"
}
```

### 1.1 The body

The body is a map whose fields the kind's definition gives (§5).
Relays store it without knowing what it means, and answer queries over its
paths (`body.title`, `body.image.width`).

1. **Values** are strings, integers, booleans, objects and arrays. There is no
   `null` and no floating point. Integers range from `0` to `2^53 - 1`,
   except `body.until` in a `key` event, a [timestamp](01-encoding.md#7-timestamps).
   Amounts with fractions are integers in their smallest unit. Two fields
   encode a single [typed key](01-encoding.md#5-typed-keys-and-key-digests)
   as a pair instead of text: `body.key` in `key` and `body.kem` in
   `encryption-key`. No other body values may contain byte strings.
2. **Member names** are 1 to 64 characters: a lowercase letter, then lowercase
   letters, digits, `-` and `_`. They can't contain `.`, which separates
   path segments in queries, or start with `$`, which marks query operators.
3. **One type per path.** A field holds the same type of value in every event
   of its kind: never a string in one event and an object in another. Kind
   definitions say which fields hold arrays. The elements of an array all have
   the same type.
4. **Limits.** At most 8 levels of nesting, counting the body itself, and the
   size limit of [01 §9](01-encoding.md#9-size-limits).
5. **Text** goes in a field named `content` by convention, so clients can
   show something for kinds they don't know. Structured data goes in fields of
   its own, not as JSON or another encoding inside a string.

### 1.2 References

References in bodies, slots and address strings stay text on the wire.
Queries use the same spelling for header fields, so a reference compares
equal to its target ([05 §2.3](05-relays.md#23-joins)):

| Refers to | Written as | Example |
| --- | --- | --- |
| An identity | Bech32m `ankh` | `"ankh1hdvp…"` |
| An event (one version) | Bech32m `aevt` | `"aevt1xr…"` |
| An address | `<author>:<kind>:<slot>` | `"ankh1hdvp…:article:why-ankh"` |
| Anything on the web | an absolute URL | `"https://example.com/post"` |

A relay can index these values as strings without knowing the kind.

An address string splits at its first two colons: identities and kinds
contain none, and the slot, which may, comes last. A reference to one version
of an address puts the version's id in a separate field.

## 2. Validation

An event is **valid** when:

1. It is well formed ([01](01-encoding.md), §1 and §5), within the size
   limit, and `id` is correct.
2. For kind `key`, it is a valid key event
   ([03 §2](03-keys.md#2-checking-a-key-event)). Otherwise:
   - the verifier has a valid key event by `author` whose slot is `key`; and
   - `sig` verifies with the key that key event issues.
3. For kind `deletion`, it follows §8.

If the verifier has no key event for `key`, the event is **unresolved**:
neither valid nor invalid until the key event turns up. Relays and clients
SHOULD fetch it ([05 §3](05-relays.md#3-keys)).

Validity is a property of the event and its author's key events. An event
signed with a key that was later revoked is still valid; [03 §5](03-keys.md#5-what-relays-and-clients-do)
says how relays and clients treat it. Whether a version may replace another
(§6) and whether an event has expired (§7) or been deleted (§8) are decided by
whoever stores it, against what they have.

## 3. Identity, not keys

`author` never changes, whatever happens to the keys. Everything that points
at a user uses it: references in bodies, queries, follows, mentions, zaps,
names. Every key an identity issues signs for the whole identity, so a note
written on the phone can be edited from the laptop, and a deletion from any
device applies to everything the identity published.

## 4. Revoked keys

When the root revokes a key, events signed with it stay valid. Relays stop
accepting new ones, and clients warn about all of them if the key was
compromised ([03 §5](03-keys.md#5-what-relays-and-clients-do)).

## 5. Kinds

A kind is a name. There are two forms:

| Form | Pattern | Examples |
| --- | --- | --- |
| **Core** | lowercase letters and digits, in words joined by single hyphens | `note`, `profile`, `reaction`, `encryption-key` |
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

A kind's definition says what its slot means (§6.2), which body fields it has
and what they hold, and anything else about how clients treat it, such as
whether editing it makes sense or whether references to it name a version
(§6.3). Relays handle key fields (§1.1) and deletions (§8) specially.

## 6. Addresses and versions

### 6.1 Addresses

An event's **address** is the triple (`author`, `kind`, `slot`), written
`<author>:<kind>:<slot>` where one string is needed (§1.2). Events with the
same address are **versions** of one thing, such as a post and its edits.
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
changes included, or else show the newest (latest `updated`, then lowest
`id` by raw byte order).

### 6.2 Choosing a slot

Each kind's definition says what its slot holds. Common patterns:

| Pattern | Slot | For |
| --- | --- | --- |
| **New each time** | a fresh, unique, time-sortable string: SHOULD be a ULID ([spec](https://github.com/ulid/spec)) in lowercase | posts, comments, messages, anything there can be many of |
| **One per target** | the reference to the identity, event or address the event is about (§1.2) | follows, reactions, reposts, so they can't be duplicated and are undone by deletion |
| **One per author** | `""` | profiles, settings, relay lists |
| **Named** | a name the author chooses | articles, lists, documents |

ULIDs begin with their creation time, so slots of posts sort in the order they
were written. A client that reuses a slot by mistake doesn't overwrite
anything: a relay refuses a first version at an address that already has
heads (§6.4).

A one-per-target event often needs no body at all: a follow's slot is the
identity followed, and its body is `{}` unless it carries extras such as a
petname.

### 6.3 References to events

A reference to an event names its address (§1.2), and MAY also name one
version of it, in a separate field:

```json
{ "reply": "ankh1sa…:note:01kbx4m2qzc2v8d0h7w3n5r9tf", "reply_version": "aevt1ms…" }
```

An address alone means "whatever the current version is"; with a version it
points at exactly what the referrer saw. A kind's definition says which its
references use. Replies, quotes and reports usually name the version, so a
post can't be edited into something else after people have answered it;
clients SHOULD show when the referenced version has since been replaced.

### 6.4 Rules for storing versions

Whoever stores events (relays, and clients with a local store) keeps versions
consistent:

1. A first version is accepted only if the store has no heads at its
   address, and the address isn't deleted for it (§8).
2. A later version is accepted only if its `prev` is a head the store has,
   and its `published` equals that head's.
   A later version of a key event is accepted only if it keeps the
   revocation of the version it replaces
   ([03 §4](03-keys.md#4-changing-and-revoking-keys)); relays refuse one that
   doesn't with `invalid:`.
3. Old versions MAY be kept. They are ordinary events and can be fetched like
   any other, which gives edit history. Stores decide for themselves how long
   to keep them, as they do for any event.

Relays answer a refusal with `conflict` ([05 §2.1](05-relays.md#21-publishing-and-conflicts)),
telling the client the current head so it can merge and try again.

### 6.5 Order

When events are listed by time, an address is placed by `published`, which
every version carries, so an edit doesn't move an old post to the top of a
feed. `updated` says when it was last edited.

## 7. Expiration

An event with `expires` is valid until that time and no longer. Stores SHOULD
delete it then, and MUST NOT serve it afterwards. Relays MAY skip storing an
event that expires within a minute of arriving and only pass it to live
subscribers, which is how short-lived events like typing indicators work.
Because `expires` is signed, nobody can make a short-lived event permanent.

## 8. Deletion

Deletion is the one kind relays act on themselves.

A **deletion** event has kind `deletion`, a new-each-time slot, no `prev`, and
a body field `delete` listing addresses of the same author to delete:

```json
{
  "kind": "deletion",
  "slot": "01kbx9d3e5a8q2w0r6t1y4v7kp",
  "body": {
    "delete": ["ankh1sa…:note:01kbx4m2qzc2v8d0h7w3n5r9tf"],
    "content": "Posted by mistake."
  },
  …
}
```

- `delete` is a non-empty array of address strings (§1.2), with no
  duplicates. Each address's author MUST equal the deletion's own `author`. A
  deletion removes every version at the address, so it doesn't name a
  version.
- A deletion MUST NOT have `prev`. Addresses of kind `deletion` and `key`
  can't be deleted: deletions are final, and key events are what verifiers
  need to check the identity's events.
- A store holding a valid deletion removes every version at each named address
  whose `updated` is not later than the deletion's, keeps the deletion as a
  tombstone, and refuses those versions if they come again.
- A first version at a deleted address with an `updated` later than the
  deletion's starts the address again.
- `content` MAY give a reason. No other body fields are defined.

Relays SHOULD keep deletions indefinitely and pass them on to other relays,
so deleted events don't come back from somewhere else.

## 9. Nostr's kinds and tags

Ankh carries over the meaning that NIPs give Nostr's kinds and tags, with
these changes:

- Kinds get names. The ones in common use map as follows; others get names as
  their definitions are written.

  | Nostr | Ankh kind | Slot |
  | --- | --- | --- |
  | `0` profile | `profile` (§10.1) | `""` |
  | `1` note | `note` | new each time |
  | `3` follow list | `follow`, one event per followed identity | the identity followed |
  | `5` deletion | `deletion` (§8) | new each time |
  | `6`, `16` repost | `repost` | the event reposted |
  | `7` reaction | `reaction` | the event reacted to |
  | `14` chat message | `chat` | new each time |
  | `1111` comment | `comment` | new each time |
  | `1984` report | `report` | new each time |
  | `10002` relay list | `relays` | `""` |
  | `22242` relay auth | `auth` ([05 §5](05-relays.md#5-authentication)) | new each time |
  | `30023` long-form article | `article` | its `d` tag |

- **Tags become body fields named for what they mean**, and `content` becomes
  the body's `content` field. A NIP's `p` mentions become a `mentions` array
  of identities, `t` tags a `topics` array, `e` tags with `root` and `reply`
  markers become `root` and `reply` fields, `a` tags become address strings
  (§1.2), and tags with several values become objects (`imeta` becomes an
  object with `url`, `alt`, `dim` and so on). Each kind's definition names its
  fields.
- Wherever a NIP puts a public key, Ankh puts an identity.
- A NIP's `d` tag becomes the slot.
- Relay hints in tags are left out: they go stale once signed. Clients find
  where an identity publishes from its `relays` event or its name
  ([07](07-names.md)).
- These NIPs don't apply, because Ankh replaces them: NIP-04 and NIP-44
  encryption, NIP-17 and NIP-59 sealing and gift wrapping ([06](06-encryption.md)
  replaces them), NIP-09 deletion (§8), NIP-16 and NIP-33 replaceable events
  (§6), NIP-40 expiration (§7), NIP-26 delegation, and NIP-05 (replaced by
  [07](07-names.md)). NIP-46 remote signing may come back in a new form.

## 10. Kinds Ankh defines

| Kind | Slot | Defined in |
| --- | --- | --- |
| `key` | the key digest of the key it issues | [03](03-keys.md) |
| `deletion` | new each time | §8 |
| `auth` | new each time | [05 §5](05-relays.md#5-authentication) |
| `encryption-key` | `""` | [06 §2](06-encryption.md#2-encryption-keys) |
| `chat` | new each time | [06 §4](06-encryption.md#4-private-envelopes) |
| `profile` | `""` | §10.1 |

### 10.1 Profiles

A **profile** describes its author. Its slot is `""`, and its fields are in
the body, with the author's bio, as plain text, in `content`:

```json
{
  "kind": "profile",
  "slot": "",
  "body": {
    "name": "Alice",
    "picture": "https://example.com/alice.jpg",
    "banner": "https://example.com/banner.jpg",
    "websites": ["https://alice.example", "https://blog.alice.example"],
    "name_address": "alice@example.com",
    "lud16": "alice@getalby.com",
    "content": "Post-quantum nerd. Building Ankh."
  },
  …
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `name` | string | The name to show |
| `picture` | string | URL of an avatar |
| `banner` | string | URL of a wide header image |
| `websites` | array of strings | URLs of websites, in the order to show them |
| `name_address` | string | A name the author claims ([07](07-names.md)) |
| `lud16` | string | A Lightning address for payments |
| `bot` | boolean | `true` if the account is automated |
| `content` | string | The bio |

Clients ignore fields they don't know. Other documents and extensions may
define more.

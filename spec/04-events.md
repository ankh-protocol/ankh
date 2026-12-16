# 04 Events

Events are what users publish: posts, profiles, reactions, follows and
everything else. They descend from Nostr's, with these differences:

- the author is an identity, a DID naming an SLH-DSA root key; in this
  draft, the root key itself as a `did:key` ([02](02-identity.md)). The
  event names the key that signed it, which the root issued in a key event
  ([03](03-keys.md));
- signatures are FN-DSA-512 (Falcon-512 in this draft, 666 bytes), except on
  key events;
- kinds are names, not numbers;
- **every event is addressable.** Its address is (author, kind, slot), and a
  new version at the same address replaces it, so anything can be edited.
  Nostr's regular, replaceable, addressable and ephemeral categories are gone;
- tags and content are replaced by one JSON object, the **body**, which
  relays can query by path ([05 §2.2](05-relays.md#22-queries)), and the
  event says which of its paths relays index, and how (§1.3).

## 1. Format

| Member | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | digest | yes | `D(event; id, sig)`. |
| `author` | identity | yes | The author's identity, a DID: in this draft its root key, as a `did:key` ([02 §1](02-identity.md#1-the-identity)). |
| `key` | digest or key | yes | The key that made `sig`: the key digest of a signing key the author issued ([02 §3](02-identity.md#3-how-an-event-proves-its-author)), or, in a key event and only there, the author's root, as a `did:key` ([03 §1](03-keys.md#1-the-key-event)). |
| `published` | timestamp | yes | When the address was first published ([01 §7](01-encoding.md#7-timestamps)). The same in every version, but for a merge of two first versions (§6.4). |
| `updated` | timestamp | yes | When this version was made. Equal to `published` on a first version, and never earlier. |
| `kind` | string | yes | What the event is (§5). |
| `slot` | string | yes | Which instance of the kind (§6). At most 512 characters; may be empty. |
| `prev` | array of digests | no | The `id`s of the versions this one replaces (§6): one for an edit, several for a merge. 1 to 16 of them, each once. Absent on an address's first version. |
| `expires` | timestamp | no | When the event stops being valid (§7). MUST be later than `updated`. |
| `body` | object | yes | What the event says (§1.1). May be empty. |
| `index` | object | no | Which body paths relays index, and how (§1.3). Absent, nothing in the body is indexed. |
| `sig` | base64url | yes | The signature over `id` by the key `key` names, in context `ankh/v1/event` ([01 §6](01-encoding.md#6-signatures)). |

An event MUST NOT contain any other member. Everything except `id` and `sig`
is covered by the id and the signature.

```json
{
  "id": "1220bbb2…e1",
  "author": "did:key:z4cyVf6g…tppm",
  "key": "1220dbc6…6453",
  "published": "2026-12-06T22:33:20.123Z",
  "updated": "2026-12-07T04:06:40.456Z",
  "kind": "article",
  "slot": "why-ankh",
  "prev": ["1220aaa1…07"],
  "body": {
    "title": "Why Ankh",
    "image": { "url": "https://example.com/cover.jpg", "alt": "An ankh in circuitry", "width": 1200, "height": 630 },
    "mentions": ["did:key:z4cyRCtS…nGP4"],
    "topics": ["quantum", "nostr"],
    "content": "# Why Ankh\n\nPost-quantum signatures are big…"
  },
  "index": {
    "title": ["prefix", "text"],
    "mentions": "exact",
    "topics": "exact",
    "content": "text"
  },
  "sig": "…666 bytes…"
}
```

### 1.1 The body

The body is a JSON object whose fields the kind's definition gives (§5).
Relays store it without knowing what it means, and answer queries over the
paths the event indexes (§1.3), such as `body.title` and `body.image.width`.

1. **Values** are strings, integers, booleans, objects and arrays. There is no
   `null` and no floating point; integers are as in [01 §1](01-encoding.md#1-json-and-canonical-form).
   Amounts with fractions are integers in their smallest unit.
2. **Member names** are 1 to 64 characters: a lowercase letter, then lowercase
   letters, digits, `-` and `_`. They can't contain `.`, which separates
   path segments in queries, or start with `$`, which marks query operators.
3. **One type per path.** A field holds the same type of value in every event
   of its kind: never a string in one event and an object in another. Kind
   definitions say which fields hold arrays. The elements of an array all have
   the same type. The operands of a key's [scope conditions](03-keys.md#11-scoped-signing-keys)
   take their type from the field they test, so it can differ between
   conditions. Each list still holds one type.
4. **Limits.** At most 8 levels of nesting, counting the body itself, and the
   size limit of [01 §9](01-encoding.md#9-size-limits).
5. **Text** goes in a field named `content` by convention, so clients can
   show something for kinds they don't know. Structured data goes in fields of
   its own, not as JSON or another encoding inside a string.

### 1.2 References

A body refers to identities, events and addresses with the same values the
header uses, so a value taken from one event compares equal to the same value
anywhere else ([05 §2.3](05-relays.md#23-joins)):

| Refers to | Written as | Example |
| --- | --- | --- |
| An identity | its DID, as `author` | `"did:key:z4cyVf6g…tppm"` |
| An event (one version) | its digest, as `id` | `"1220bbb2…e1"` |
| An address | an `ankh:` URI ([01 §8](01-encoding.md#8-uris)) | `"ankh:did:key:z4cyVf6g…tppm/article/why-ankh"` |
| Anything on the web | an absolute URL | `"https://example.com/post"` |

What a value refers to is given by the field it's in and the kind's
definition, not by the value. The three have different shapes (`did:`,
`1220…`, `ankh:`), so anyone can tell which a value is without
knowing the kind.

Each has exactly one string form, so values compare as strings. A reference
to one version of an address puts the version's id in a separate field. A
field that holds references is indexed `exact` (§1.3) when queries or joins
need to find events by it, as with mentions and replies.

### 1.3 Indexes

Relays index every member of the header but `sig` and `index` itself. In the
body they index only what `index` names, in the ways it names, so a large
event indexes the few fields that matter and no more. `index` maps paths in
the body, written without `body.`, to how each is indexed: one mode, or an
array of modes.

| Mode | For | Relays answer |
| --- | --- | --- |
| `exact` | strings, integers and booleans | `$eq`, `$ne`, `$in`, `$nin`, `$all`, ranges, `$exists` and joins ([05 §2.2](05-relays.md#22-queries)) |
| `text` | strings | `$text`: full-text search, over all of an event's `text` paths at once |
| `prefix` | strings | `$prefix`: words beginning with what someone has typed, for autocomplete |

`text` keeps an entry for each word, which suits long text. `prefix` keeps one
for each beginning of each word, so it suits short strings: names and titles.
A field can have both. A title indexed `["prefix", "text"]` can be
autocompleted, and its words count in a full-text search alongside the body's
`content`:

```json
{
  "kind": "com.example.route",
  "slot": "ridge-loop",
  "body": {
    "title": "Ridge Loop",
    "region": "cascades",
    "distance_m": 19312,
    "elevation_m": [112, 118, 131, 140, …],
    "content": "Twelve miles along the ridge…"
  },
  "index": {
    "title": ["prefix", "text"],
    "region": "exact",
    "distance_m": "exact",
    "content": "text"
  },
  …
}
```

Here thousands of elevation samples are stored and served, but cost the
relay's indexes nothing.

1. **Paths.** A path is member names joined by `.`, as in queries. A path
   through an array of objects reaches into each of them (`media.url`), and a
   path to an array of strings, integers or booleans indexes each element, so
   a condition on it matches if any element matches
   ([05 §2.2](05-relays.md#22-queries)). A path may name a field the body
   lacks, so optional fields can be listed in every event of a kind. If what
   it reaches holds an object, or an array of arrays or of objects, the event
   is invalid.
2. **Types.** A path indexed `text` or `prefix` MUST hold strings, and the
   event is invalid otherwise.
3. **Limits.** At most 32 paths. The values indexed `exact` or `prefix`, each
   distinct value at a path counted once, number at most 256: these are the
   entries that cost relays the most. `text` is bounded by the size of the
   event.
4. **Modes.** Modes are lowercase words, as core kinds are (§5). Future
   documents may define more; relays ignore modes they don't know and say so
   ([05 §2.4](05-relays.md#24-what-relays-index)). A mode appears at most once
   for a path.
5. **Kind definitions** give the `index` their events carry, and clients copy
   it. An event that leaves a path out can't be found by it. That's the
   author's choice, and it costs no one else.

A query on a body path considers only the events that index that path in the
mode its operator needs ([05 §2.4](05-relays.md#24-what-relays-index)).

## 2. Validation

An event is **valid** when:

1. It is well formed ([01](01-encoding.md), §1 and §5), within the size
   limit, and `id` is correct.
2. `sig` verifies with the key `key` names:
   - in a key event, the author's root, which `key` MUST name. Only a key
     event may name a root ([03 §1](03-keys.md#1-the-key-event));
   - otherwise, the key issued by a valid key event by `author` whose slot is
     `key`. The event MUST also match the key's scope, if present
     ([03 §1.1](03-keys.md#11-scoped-signing-keys)), even if endorsed.
3. For kind `key`, it follows [03 §1](03-keys.md#1-the-key-event); for kind
   `deletion`, §8.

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
names. An unrestricted key on a laptop can edit or delete a post written
on the phone, even if the phone's key could only create it.

## 4. Revoked keys

When the root revokes a key, events signed with it stay valid. Relays take
only those made before it was revoked, and if it was compromised, only those
the root endorsed, which are also the only ones clients show without a
warning ([03 §5](03-keys.md#5-what-relays-and-clients-do)).

## 5. Kinds

A kind is a name. There are two forms:

| Form | Pattern | Examples |
| --- | --- | --- |
| **Core** | lowercase letters and digits, in words joined by single hyphens | `post`, `profile`, `reaction`, `encryption-key` |
| **Extension** | a DNS domain name reversed, `.`, then a core-form name | `pub.ditto.zap-split`, `com.example.recipe` |

Formally, a kind matches one of:

```
core      = word *("-" word)                   ; word = 1*(a-z / 0-9)
extension = label 1*("." label) "." core       ; label = 1*(a-z / 0-9 / "-")
```

An extension kind has at least three parts separated by dots: the last is the
name, and the ones before it are the domain, reversed, as in Java packages
and AT Protocol's NSIDs. Core kinds contain no dots, so the two can't be
confused, and neither contains `/`, so kinds go into `ankh:` URIs as they
are.

and is at most 128 characters long. Anything else is invalid.

Core names are defined by this specification and by documents that extend it.
Anyone may define an extension kind under a domain they control, without
asking anyone, so kinds never collide and no registry is needed. The domain
says who defined the kind; it has nothing to do with where events are stored.
An incompatible change to a kind is a new kind, not a version number.

A kind's definition says what its slot means (§6.2), which body fields it has
and what they hold, and anything else about how clients treat it, such as
whether editing it makes sense or whether references to it name a version
(§6.3). Relays need to know nothing about kinds, except `deletion` (§8).

## 6. Addresses and versions

### 6.1 Addresses

An event's **address** is the triple (`author`, `kind`, `slot`), written
as an `ankh:` URI where one string is needed (§1.2,
[01 §8](01-encoding.md#8-uris)). Events with the
same address are **versions** of one thing, such as a post and its edits.
Two events are at the same address only if all three members are equal; a
slot of `""` is just another value.

A version with no `prev` is a **first version**. A version with `prev` names
the versions it replaces, which MUST be at the same address. The versions at
an address form a graph linked by `prev`, as commits do in Git. Its **heads**
are the versions no other version at the address names in its `prev`.

Normally an address has one head. It **forks**, and has several, when two
devices edit the same version without seeing each other's edit, or both
publish a first version at the address. Nothing is lost: every head is kept,
and a relay that accepts a version that forks an address says so
([05 §2.1](05-relays.md#21-publishing-forks-and-merges)).

A client that finds several heads SHOULD **merge** them: publish one version
whose `prev` names all of them, with their changes combined. How to combine
them is up to the kind (§5); for most, the client takes each field from the
head that changed it, and asks the user when two heads changed the same field
differently. A merge leaves one head on every store that has it. Until a fork
is merged, clients show the newest head (latest `updated`, then the `id` that
sorts first when ids are sorted lexically as strings), and treat the address
as one thing, not one per head.

### 6.2 Choosing a slot

Each kind's definition says what its slot holds. Common patterns:

| Pattern | Slot | For |
| --- | --- | --- |
| **New each time** | a fresh, unique, time-sortable string: SHOULD be a ULID ([spec](https://github.com/ulid/spec)) in lowercase | posts, comments, messages, anything there can be many of |
| **One per target** | the reference to the identity, event or address the event is about (§1.2) | follows, reactions, reposts, so they can't be duplicated and are undone by deletion |
| **One per author** | `""` | profiles, settings, relay lists |
| **Named** | a name the author chooses | articles, lists, documents |

A scoped key using `create` MUST use the digest slot in
[03 §1.1](03-keys.md#11-scoped-signing-keys) instead of a fresh ULID.
That slot doesn't sort by time. Use `published` for chronological order.

ULIDs begin with their creation time, so slots of posts sort in the order they
were written. A client that reuses a slot by mistake doesn't overwrite
anything: its event forks the address, and the relay says so (§6.1).

A one-per-target event often needs no body at all: a follow's slot is the
identity followed, and its body is `{}` unless it carries extras such as a
petname.

### 6.3 References to events

A reference to an event names its address (§1.2), and MAY also name one
version of it, in a separate field:

```json
{ "reply": "ankh:did:key:z4cyRCtS…nGP4/post/01kbx4m2qzc2v8d0h7w3n5r9tf", "reply_version": "1220aaa1…07" }
```

An address alone means "whatever the current version is"; with a version it
points at exactly what the referrer saw. A kind's definition says which its
references use. Replies, quotes and reports usually name the version, so a
post can't be edited into something else after people have answered it;
clients SHOULD show when the referenced version has since been replaced.

### 6.4 Rules for storing versions

Whoever stores events (relays, and clients with a local store) keeps versions
consistent:

1. A first version is accepted unless the address is deleted for it (§8).
2. A later version is accepted only if the store has every version its `prev`
   names, at the same address. They need not be heads: a version that
   replaces an older one forks the address rather than being refused.
3. A later version's `published` is the earliest `published` among the
   versions it replaces. That is the one they all have, except when a merge
   joins two first versions.
4. A later version of a key event is accepted only if it keeps the
   scope ([03 §1.2](03-keys.md#12-keeping-the-same-scope)) and
   revocation of every version it replaces
   ([03 §4](03-keys.md#4-changing-and-revoking-keys)); relays refuse one that
   doesn't with `invalid`.
5. Old versions MAY be kept. They are ordinary events and can be fetched like
   any other, which gives edit history. Stores decide for themselves how long
   to keep them, as they do for any event. A store that keeps only heads
   still has to know which versions it has had, to accept versions that
   replace them.

A version whose `prev` names versions the store doesn't have is refused with
`missing` ([05 §2.1](05-relays.md#21-publishing-forks-and-merges)), naming them,
and the client publishes them first. So any store can be given any branch of
an address, and stores that are given the same versions agree on its heads,
whatever order they came in.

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
    "delete": ["ankh:did:key:z4cyVf6g…tppm/post/01kbx4m2qzc2v8d0h7w3n5r9tf"],
    "content": "Posted by mistake."
  },
  …
}
```

- `delete` is a non-empty array of addresses, as `ankh:` URIs (§1.2), with no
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
  deletion's starts the address again. A later version whose `prev` names
  versions the deletion removed is refused with `deleted`, whenever it was
  made.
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
  | `1` note | `post` | new each time |
  | `3` follow list | `follow`, one event per followed identity | the identity followed |
  | `5` deletion | `deletion` (§8) | new each time |
  | `6`, `16` repost | `repost` | the event reposted |
  | `7` reaction | `reaction` | the event reacted to |
  | `14` chat message | `chat` | new each time |
  | `1111` comment | `comment` | new each time |
  | `1984` report | `report` | new each time |
  | `10002` relay list | `relays` | `""` |
  | `22242` relay auth | `auth` ([05 §4](05-relays.md#4-authentication)) | new each time |
  | `30023` long-form article | `article` | its `d` tag |

- **Tags become body fields named for what they mean**, and `content` becomes
  the body's `content` field. A NIP's `p` mentions become a `mentions` array
  of identities, `t` tags a `topics` array, `e` tags with `root` and `reply`
  markers become `root` and `reply` fields, `a` tags become `ankh:`
  addresses (§1.2), and tags with several values become objects (`imeta` becomes an
  object with `url`, `alt`, `dim` and so on). Each kind's definition names its
  fields.
- Single-letter tags, which Nostr relays index, become fields the kind's
  `index` names (§1.3), usually `exact`. Text Nostr relays search, such as
  `content` and `title`, is indexed `text`.
- Wherever a NIP puts a public key, Ankh puts an identity.
- A NIP's `d` tag becomes the slot.
- Relay hints in tags are left out: they go stale once signed. Clients find
  where an identity publishes from its `relays` event or its name
  ([07](07-names.md)).
- These NIPs don't apply, because Ankh replaces them: NIP-04 and NIP-44
  encryption ([06](06-encryption.md) replaces them), NIP-09 deletion (§8), NIP-16 and NIP-33 replaceable events
  (§6), NIP-40 expiration (§7), NIP-26 delegation, and NIP-05 (replaced by
  [07](07-names.md)). NIP-46 remote signing may come back in a new form.

## 10. Kinds Ankh defines

| Kind | Slot | Defined in |
| --- | --- | --- |
| `key` | the key digest of the key it issues | [03](03-keys.md) |
| `deletion` | new each time | §8 |
| `auth` | new each time | [05 §4](05-relays.md#4-authentication) |
| `encryption-key` | `""` | [06 §2](06-encryption.md#2-encryption-keys) |
| `signer-message` | new each time | [08 §8.3](08-signers.md#83-messages) |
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
  "index": {
    "name": ["prefix", "text"],
    "name_address": "prefix",
    "content": "text"
  },
  …
}
```

The `index` above is a profile's (§1.3): people are found by typing the start
of their name or name address, and by searching names and bios.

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

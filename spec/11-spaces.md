# 11 Spaces

Everything in the other documents is public: any relay serves any record to
anyone who asks. A **space** is where records go that aren't. It belongs to
an identity, its **owner**, who says who its members are, and relays serve
what is in it only to them. A space can be one person's bookmarks, a group
chat or a community of millions.

A space is made of records ([04](04-records.md)), of three core kinds
([04 §5.7](04-records.md#57-core-kinds)): the owner's **space** record, which
says what the space is and where it lives; a **member** record for each
member; and moderators' **removals**. All of them are in the space. So a
space isn't tied to a relay, as a NIP-29 group is: it lives on whichever
relays it names, any of them can enforce it from the records alone, and it
moves by being published somewhere else.

By default a space is **hidden**: someone who can't read it can't tell that
it exists (§6.3).

Spaces control **access**, not confidentiality. Relays read everything in the
spaces they hold, and enforce who else may (§8). Encryption
([06](06-encryption.md)) is what keeps content from relays, and can be added
inside a space.

## 1. The space record

A space is defined by an addressable record of the core kind `space`, whose
author is the space's owner. Its address names the space
([01 §8](01-encoding.md#8-uris)):

```
ankh:did:key:z4cyQb8w…k2lu/<space>/01m98r3w0f9y2q8m5d1h6t4bzk
```

```json
{
  "author": "did:key:z4cyQb8w…k2lu",
  "kind": "<space>",
  "published": "2026-12-15T16:00:00.000Z",
  "updated": "2026-12-15T16:00:00.000Z",
  "slot": "01m98r3w0f9y2q8m5d1h6t4bzk",
  "space": "ankh:did:key:z4cyQb8w…k2lu/<space>/01m98r3w0f9y2q8m5d1h6t4bzk",
  "body": {
    "name": "Book Club",
    "type": "forum",
    "relays": ["https://relay.example.com", "https://relay.example.org"],
    "content": "We read one book a month."
  },
  …
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `relays` | array of urls | The base URLs ([05 §1.1](05-relays.md#11-relay-urls)) of the relays that hold the space, where members publish and read. At least one, in the one form a relay URL has. |
| `read` | string | Who may read the space: `"members"`, the default, or `"anyone"` (§6.2). |
| `discoverable` | boolean | Whether anyone may read the space record itself, so the space can be found (§6.3). Default `false`; implied by `read: "anyone"`. |
| `name` | string | A name to show. |
| `type` | string | What the space is for, in lowercase words joined by hyphens, as a kind's `name` is: `forum`, `group-chat`, `bookmarks`. Apps use it to show the space and to decide whether they can. Like a kind's name, it need not be unique. |
| `content` | string | A description. |

Its definition:

```json
{
  "name": "space",
  "storage": "addressable",
  "slot": { "type": "string", "min": 1, "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" },
  "fields": {
    "name": { "type": "string", "max": 256, "index": ["prefix", "text"] },
    "type": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*", "index": ["exact"] },
    "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 16, "unique": true },
    "read": { "type": "string", "values": ["members", "anyone"] },
    "discoverable": { "type": "boolean" },
    "content": { "type": "string", "max": 10000, "index": ["text"] }
  },
  "required": ["relays"]
}
```

- **It is in itself.** A space record's `space` (§2) is its own address, so
  it is as private as everything else in the space. Its address is written
  in the short form above, never with the space twice.
- **The slot** is the owner's choice, of lowercase letters, digits and
  hyphens, so that a space's address needs no escapes. A hidden space SHOULD
  have a ULID, or another slot that says nothing, so that a link to it
  doesn't hint at what it's about.
- **No nesting.** A space is never inside another space.

The owner changes the space by publishing a new version of the space record
([04 §6](04-records.md#6-addresses-and-versions)).

### 1.1 Owners

The owner is the space's root of trust: it signs the space record and the
memberships (§3). It can't change, since it is part of the space's address
and of every address in the space.

- A **community** SHOULD have an identity of its own, made for it, whose root
  the founder keeps. The founder's own identity is then a member with the
  `moderator` role, and the community's identity can be handed on by handing
  on its root, without anything being republished.
- **Personal data** (bookmarks, drafts, mutes, settings) goes in a
  **personal space**: one whose owner is its only member. An identity can
  have as many as it likes, one for each purpose, and the root can issue an
  app a key limited to one of them ([03 §1.1](03-keys.md#11-limited-keys)),
  or a signer allow it only there ([08 §3](08-signers.md#3-permissions)), so
  that the app sees and writes nothing in the others.

## 2. Records in a space

A record in a space carries the space's address in the envelope member
`space` ([04 §1](04-records.md#1-format)). A record without one is public.

```json
{
  "author": "did:key:z4cyVf6g…tppm",
  "kind": "<post>",
  "published": "2026-12-15T18:30:00.000Z",
  "updated": "2026-12-15T18:30:00.000Z",
  "slot": "01m98s0a2b3c4d5e6f7g8h9j0k",
  "space": "ankh:did:key:z4cyQb8w…k2lu/<space>/01m98r3w0f9y2q8m5d1h6t4bzk",
  "body": { "content": "Chapter 3 was the best one." },
  …
}
```

The space is part of an addressable record's **address**: (space, author,
kind, slot) ([04 §6.1](04-records.md#61-addresses)). So the same author, kind
and slot are different addresses in different spaces, and every kind works in
a space just as it does outside. Alice's public follow of Bob and her follow
of Bob in the Book Club are two follows:

```
ankh:<alice>/<follow>/<bob>
ankh:did:key:z4cyQb8w…k2lu/<space>/01m98r3w0f9y2q8m5d1h6t4bzk/<alice>/<follow>/<bob>
```

The space's own address is a prefix of the address of everything in it
([01 §8](01-encoding.md#8-uris)).

A record with `space` is valid only if, besides what [04 §2](04-records.md#2-validation)
asks:

1. `space` is the address of a space record: an address of the core kind
   `space`, in the short form.
2. Its kind isn't `key` or `auth`. Keys and authentication belong to
   everyone: anyone who checks an author's records needs their key records,
   and an `auth` record is never stored. (Definitions aren't records, and are
   never in a space: [05 §6](05-relays.md#6-kinds).)
3. In a record of kind `space`, it is the record's own address (§1).

Records of the kinds `space`, `member` and `removal` are always in a space:
one without `space` is invalid. So:

- Every version at an address has the same `space`, since it is part of the
  address. A record can't move into, out of or between spaces; a copy
  elsewhere is a new record.
- A reference ([04 §6.3](04-records.md#63-references-to-records)) to a
  record in a space names the space, in `space`. A reference into a space
  from outside it, such as a public post quoting a hidden one, tells everyone
  who sees it that the space exists; clients SHOULD warn before making one.
- A deletion ([04 §8](04-records.md#8-deletion)) is in the same space as
  what it deletes, so that what it names is as private as they are: each
  address it names MUST be in its space, or outside every space if it has no
  `space`, and a record it names by id is removed only if it is in the same
  space.

## 3. Members

The owner says who is in a space with **member** records, addressable
records of the core kind `member`, one per member, in the space:

```json
{
  "author": "did:key:z4cyQb8w…k2lu",
  "kind": "<member>",
  "slot": "did:key:z4cyVf6g…tppm",
  "space": "ankh:did:key:z4cyQb8w…k2lu/<space>/01m98r3w0f9y2q8m5d1h6t4bzk",
  "body": { "role": "writer" },
  …
}
```

```json
{
  "name": "member",
  "storage": "addressable",
  "slot": { "type": "identity" },
  "fields": {
    "role": { "type": "string", "values": ["reader", "writer", "moderator"], "index": ["exact"] }
  },
  "required": ["role"]
}
```

| Role | May |
| --- | --- |
| `reader` | read the space |
| `writer` | read, and publish records in the space |
| `moderator` | read, publish, and remove other people's records (§4) |

- The slot is the member's identity, so a member is listed once, and a change
  of role is a new version.
- A member record is valid only if it is in a space and its author is the
  space's owner, the identity its address begins with. It never names the
  owner, who is a member of every space it owns, with every role, without
  one.
- A member record with `expires` makes a membership that ends by itself
  ([04 §7](04-records.md#7-expiration)).
- Removing a member is deleting their member record
  ([04 §8](04-records.md#8-deletion)). What they wrote stays, unless a
  moderator removes it (§4).

Only the owner signs the space record and member records. A space whose
owner's root is kept offline still runs day to day, since the owner signs
with a signing key, as for anything else, and that key can be one the root
limited to the space ([03 §1.1](03-keys.md#11-limited-keys)). Its moderators
remove what breaks its rules without it.

## 4. Removal

A moderator, or the owner, takes records out of a space with a **removal**:
a regular record of the core kind `removal`, in the space, whose body lists
in `ids` and `addresses` what to remove, as a deletion's does
([04 §8](04-records.md#8-deletion)):

```json
{
  "author": "did:key:z4cyRCtS…nGP4",
  "kind": "<removal>",
  "published": "2026-12-16T09:00:00.000Z",
  "space": "ankh:did:key:z4cyQb8w…k2lu/<space>/01m98r3w0f9y2q8m5d1h6t4bzk",
  "body": {
    "addresses": ["ankh:did:key:z4cyQb8w…k2lu/<space>/01m98r3w0f9y2q8m5d1h6t4bzk/did:key:z4cyM4LL…0ry7/<post>/01m98t1q2w3e4r5t6y7u8i9o0p"],
    "content": "Spam."
  },
  …
}
```

```json
{
  "name": "removal",
  "storage": "regular",
  "deletable": false,
  "fields": {
    "ids": { "type": "array", "of": { "type": "id" }, "min": 1, "max": 256, "unique": true, "index": ["exact"] },
    "addresses": { "type": "array", "of": { "type": "address" }, "min": 1, "max": 256, "unique": true, "index": ["exact"] },
    "content": { "type": "string" }
  }
}
```

- A removal is valid by the rules of a deletion, but for whose records it
  names: it is in a space, and every address it names is in its own space,
  by any author. It names at least one record, and nothing of a kind that
  isn't deletable ([04 §5.2](04-records.md#52-definitions)), nor the space
  record or member records, which are the owner's alone. A record it names
  by id is removed only if it is in the same space.
- `content` MAY give a reason, which the authors of the removed records can
  read like anything else in the space.
- Relays treat a removal as they treat a deletion
  ([04 §8](04-records.md#8-deletion)): they remove the records it names by
  id, and every version at each address it names whose `updated` is not
  later than the removal's `published`, keep the removal, and refuse those
  records if they come again. A relay takes a removal only if its author is
  the owner or a `moderator` (§3) when it arrives (§6.1).

A removal is about the space, not the author: the author can still delete
their own records, their records elsewhere are untouched, and they can still
write in the space unless the owner changes their role.

## 5. Deleting a space

The owner deletes a space by deleting its space record
([04 §8](04-records.md#8-deletion)), with a deletion in the space. Relays then
treat the space as one they don't have (§6.1): they serve nothing in it to
anyone, refuse new records in it, and SHOULD drop what they hold of it but
its deletions and removals. A first version of the space record made after
the deletion starts the space again, empty.

## 6. What relays do

A relay that supports spaces lists `space` among the members it accepts in
its information document ([05 §5](05-relays.md#5-relay-information)). A relay
that doesn't refuses every record with `space`, as it refuses any member it
doesn't know ([04 §1](04-records.md#1-format)), so it never serves one to
anyone.

A relay decides who may do what from the space record, the member records and
the removals it holds, at the time of each request. It never needs anything
else, and no relay needs to ask any other.

An identity **may read** a space when it is the owner or a member, in any
role, or when the space record says `read: "anyone"`. It **may see** the
space when it may read it, or when the space record says `discoverable`.
The relay learns who is asking from authentication
([05 §4](05-relays.md#4-authentication)). An anonymous request may read only
the spaces anyone may read, and see only those and the discoverable ones.

### 6.1 Publishing

A relay checks a record in a space after validating it
([05 §2.1](05-relays.md#21-publishing-forks-and-merges)), and before anything
that depends on what else it holds, such as `duplicate`, `missing`, `forked`
or `deleted`. It asks two things:

1. **Whether the request may see the space** (§6). If the relay doesn't hold
   the space record, or the request may not see the space, the relay answers
   `409` with `space-missing`, naming the space:

   ```json
   { "error": "space-missing", "message": "publish the space record first", "space": "ankh:did:key:z4cyQb8w…k2lu/<space>/01m98r3w0f9y2q8m5d1h6t4bzk" }
   ```

   The same answer for both, so that publishing never tells someone outside a
   hidden space whether a relay holds it. A client that can read the space
   publishes the space record and the member records, then tries again. Any
   member can, since those records are signed by the owner, whoever sends
   them. A space record needs nothing before it: a relay that doesn't hold
   the space takes it from anyone, since it is the space's first record.
2. **Whether the record's author may publish it there.** What a record may
   do depends on its author, not on who sends it: the owner, or a member
   whose role is `writer` or `moderator`. Member records and the space
   record are the owner's alone, by their validity (§1, §3), and removals
   are the owner's or a moderator's. A relay refuses any other with `403`
   and `restricted`.

A **deletion** is the exception. Its author needs no role, and a relay takes
it from a request authenticated as its author even if they may not see the
space, and even if the relay doesn't hold it. A deletion removes only its
author's own records, so it can't harm the space, and anyone who has left or
been removed can still take back what they wrote.

A record copied from another relay is judged the same way, by the roles the
relay holds when it arrives.

### 6.2 Reading

A relay treats every record in a space as if it didn't exist for anyone who
may not read the space:

- **Queries, subscriptions and counts** ([05 §2](05-relays.md#2-records-and-queries))
  match only what the identity asking may read, as do subqueries, which
  already see only that ([05 §2.3](05-relays.md#23-joins) rule 2), and
  HyperLogLog registers. Records of kinds that aren't stored
  ([04 §7](04-records.md#7-expiration)), such as typing indicators, pass only
  to subscriptions that may read their space.
- **Publishing.** The answer to publishing a record in a space lists no
  `forked` heads ([05 §2.1](05-relays.md#21-publishing-forks-and-merges))
  unless the request is authenticated as someone who may read the space.

Each query also says which spaces it means. A filter matches records in a
space only when it names spaces, with a condition on `space` at its top level
([05 §2.2](05-relays.md#22-queries)): a space's address, `$eq` or `$in` with
addresses, or `$exists: true` for every space the asker may read. Any other
filter matches only public records.

```json
{ "where": { "space": "ankh:did:key:z4cyQb8w…k2lu/<space>/01m98r3w0f9y2q8m5d1h6t4bzk", "kind": "<post>" } }
```

So a client that asks for an author's posts gets their public posts, never
the ones from a space it happens to be in, mixed in by accident.

A member finds its own memberships, in every space the relay holds, with
`{"kind": "<member>", "slot": <its identity>, "space": {"$exists": true}}`.

### 6.3 Hiding

By default a space is hidden. To someone who may not see it, a relay answers
every request exactly as it would if the space had never existed: queries and
counts as if nothing matched, and publishing with `space-missing` (§6.1).

A space record with `discoverable: true`, or `read: "anyone"`, can be read by
anyone, so the space can be found and linked to. Everything else in it is
still served only to those who may read the space.

### 6.4 Caching

An answer that depends on who asked MUST NOT be cached by shared caches
([05 §1.5](05-relays.md#15-caching)). Any answer to an authenticated query
that reaches into a space does. An anonymous query's answer doesn't, since it
is the same for everyone, so a space that anyone may read can be cached like
anything else.

### 6.5 When membership changes

A relay applies a membership as soon as it holds it: a new member can read
at once, and a removed one can't from their next request. Every relay that
holds a space has to receive the change, so the owner's client publishes it
to every relay the space record lists. A relay that hasn't received it yet
still lets a removed member read; how long that lasts depends on how quickly
the change reaches it.

## 7. Finding spaces (non-normative)

A hidden space is found only from inside:

- **Your own spaces.** A member asks a relay for the member records naming
  it (§6.2). The relay returns those it may read, which are exactly its own
  memberships, and each names its space, whose relays the space record lists.
- **Invitations.** Someone new needs to learn which relays to ask: from an
  encrypted message, or a link with relay hints.
- **Your list of spaces.** A client keeps the spaces its user is in, if it
  keeps a list at all, in one of the user's personal spaces, never in public.

A discoverable space can also be found by anyone, by its space record's
`type` or `name`, with a query on `space` with `$exists: true` (§6.2), which
reaches the space records anyone may read.

## 8. What spaces don't protect

- **The relays** that hold a space read all of it, members included, and one
  dishonest relay can leak it all. Choose a space's relays as you would a
  host, and encrypt what they shouldn't read.
- **What is signed stays signed.** Every record carries its author's
  signature, so a record leaked from a space proves who wrote it.
- **Traffic.** Someone watching the network sees which relays a client talks
  to and when, and relays see who reads what.
- **The owner's identity** has public key records, like every identity's.
  They say nothing about its spaces, but an identity made for one space and
  changing its keys is visible to anyone.

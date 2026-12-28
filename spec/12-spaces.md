# 12 Spaces

A **space** holds records that aren't public. Its owner lists the members, and
the relays it names serve it only to them. Those relays can read everything in
it (§8): what they shouldn't is encrypted ([06](06-encryption.md)).

```diagram spaces
space ── records ──▶ its members
└── nothing ──▶ anyone else
```

## 1. The space record

An addressable record of kind `space`, authored by the owner. Its address
names the space ([02 §5.1](02-records.md#51-a-records-uri)):

```uri
ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk
```

```json record
{
  "author": "did:key:uoCQQb8w…k2lQ",
  "kind": "<space>",
  "slot": "01m98r3w0f9y2q8m5d1h6t4bzk",
  "published": "2026-12-15T10:00:00.000Z",
  "updated": "2026-12-15T10:00:00.000Z",
  "space": "ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk",
  "body": {
    "name": "Book Club",
    "type": "forum",
    "visibility": "hidden",
    "avatar": {
      "url": "https://files.example.com/files/bafkrei…", "type": "image/webp", "cid": "bafkrei…", "size": 18220, "width": 256, "height": 256,
      "thumbhash": "1QcSHQRnh493V4dIh4eXh1h4kJUI", "alt": "A stack of books", "secret": "ugMAC…"
    },
    "relays": ["https://relay.example.com", "https://relay.example.org"],
    "content": "We read one book a month."
  },
  …
}
```

| Field | Meaning |
| --- | --- |
| `relays` | Base URLs ([07 §1.1](07-relays.md#11-relay-urls)) of the relays holding the space. Required, at least one. |
| `visibility` | `"hidden"` (default): only members see it. `"listed"`: anyone may read the space record, members the rest (§6.3). `"public"`: anyone may read it all (§6.2). |
| `name` | Display name. |
| `avatar` | Its picture, always shown small ([Media and emoji](../kinds/media.md)). Whoever may read the space record can open it, encrypted or not: anyone, if `listed` or `public`. |
| `type` | What it's for, e.g. `forum`, `group-chat`, `bookmarks`. Same form as a kind's `name`; need not be unique. |
| `content` | Description. |

```json definition
{
  "name": "space",
  "slot": { "type": "string", "min": 1, "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" },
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
      "required": ["url", "type", "cid", "size", "width", "height", "thumbhash"]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "name": { "type": "string", "max": 256, "index": ["prefix", "text"] },
      "type": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*", "index": ["exact"] },
      "avatar": { "type": "ref", "to": "avatar" },
      "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 16, "unique": true },
      "visibility": { "type": "string", "values": ["hidden", "listed", "public"] },
      "content": { "type": "string", "max": 10000, "index": ["text"] }
    },
    "required": ["relays"]
  }
}
```

- **It is in itself:** its `space` MUST be its own address, written in the
  short form above.
- A hidden space SHOULD have a random slot, so a link doesn't hint at its
  topic.
- **No nesting.** A space is never inside another.
- The owner edits the space by publishing a new version
  ([04 §1](04-versions.md#1-addresses-and-versions)).

### 1.1 Owners

The owner signs the space record and the memberships. It can't change: it is
part of every address in the space.

- A **community** SHOULD get an identity of its own. The founder is a
  `moderator` member; handing on the community means handing on its root.
- A **personal space** has the owner as its only member (bookmarks, drafts,
  settings). Have one per purpose; limit an app to one with a limited
  key ([01 §4.1](01-keys.md#41-limited-keys)) or a signer permission
  ([13 §4](13-signers.md#4-permissions)).

## 2. Records in a space

A record is in a space when its envelope has `space`
([02 §2.8](02-records.md#28-space)). Without it, the record is public.

The space is part of an addressable record's **address**: (space, author,
kind, slot) ([04 §1](04-versions.md#1-addresses-and-versions)). So every kind works in a
space, and the same follow in public and in a space are two records:

```uri
ankh:<alice>/<follow>/bafkreih2m…5xqe
ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk/<alice>/<follow>/bafkreih2m…5xqe
```

Besides [02 §8](02-records.md#8-validation), a record with `space` is valid
only if:

1. `space` is the short-form address of a record of kind `space`.
2. Its kind isn't `key`, `encryption-key`, `erasure`, `auth` or `homes`. What those
   say of an identity is for everyone: a key revoked in a space would be revoked
   nowhere.
3. It isn't by nobody ([02 §6](02-records.md#6-records-by-nobody)), who has no
   role in one.

Records of every other kind may be in a space, or public, but for those a space
is made of: its own record (§1) and its members' (§3) are always in it.
Definitions aren't records, so they're never in one
([07 §4](07-relays.md#4-kinds)).

- Every version at an address has the same `space`. Records can't move
  between spaces; a copy is a new record.
- A record in a space has a URI in it
  ([02 §5.2](02-records.md#52-referring-to-things)), which names the space.
  A reference from outside reveals that the space exists; clients SHOULD warn
  first.
- A **deletion**, of any kind ([04 §5](04-versions.md#5-deletion)), is in the
  same space as what it deletes: each address it names MUST be in its space
  (or public if it has none), and an id it names is removed only if that
  record is in the same space. One that names an identity reaches only its space
  ([04 §5.2](04-versions.md#52-everything-in-a-space)); an erasure, which is
  public, reaches every space
  ([04 §5.1](04-versions.md#51-deleting-everything)). The owner's and
  moderators' may name anyone's records (§4).

## 3. Members

One addressable `member` record per member, signed by the owner, in the
space. Slot = the member's identity.

```json record
{
  "author": "did:key:uoCQQb8w…k2lQ",
  "kind": "<member>",
  "slot": "did:key:uoCQVf6g…tppw",
  "published": "2026-12-15T10:05:00.000Z",
  "updated": "2026-12-15T10:05:00.000Z",
  "space": "ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk",
  "body": { "role": "writer" },
  …
}
```

```json definition
{
  "name": "member",
  "slot": { "type": "identity" },
  "deleters": ["author", "slot"],
  "body": {
    "type": "object",
    "fields": {
      "role": { "type": "string", "values": ["reader", "writer", "moderator"], "index": ["exact"] }
    },
    "required": ["role"]
  }
}
```

| Role | May |
| --- | --- |
| `reader` | read |
| `writer` | read, publish |
| `moderator` | read, publish, remove others' records (§4) |

- It MUST be in a space, and its author MUST be the owner, the identity the
  space's address begins with. The owner has every role implicitly, so a member
  record naming the owner means nothing.
- Role change = new version. `expires` ([04 §4](04-versions.md#4-expiration))
  makes a membership that ends by itself.
- Removing a member = deleting their member record. What they wrote stays
  unless a moderator removes it.
- **A member leaves** by deleting their own member record, as its `deleters` let
  them ([04 §5](04-versions.md#5-deletion)). To take what they wrote along, they
  delete everything of theirs there
  ([04 §5.2](04-versions.md#52-everything-in-a-space)).
- The owner signs with a signing key, which may be limited to the space
  ([01 §4.1](01-keys.md#41-limited-keys)), so the root can stay offline.

## 4. Removal

A moderator or the owner takes records out of a space with a deletion
([04 §5](04-versions.md#5-deletion)) in the space that names others' records,
of kind `deletion` or any other with `deletes`, such as one that gives a
reason from a list:

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<deletion>",
  "published": "2026-12-16T09:00:00.000Z",
  "space": "ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk",
  "body": {
    "addresses": ["ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk/did:key:uoCQM4LL…0ryg/<post>/qk4ftwz7hd2ne"],
    "content": "Spam."
  },
  …
}
```

- What it names may be anyone's in its space, but never of a kind with
  `deleters` `[]` ([03 §3.6](03-definitions.md#36-deleters)), nor, from a
  moderator, the space record or another's member record.
- It may name an identity, to remove everything they wrote in the space
  ([04 §5.2](04-versions.md#52-everything-in-a-space)), within the same limits.
  A member stays one, and may write again, until the owner or they delete their
  member record.
- Relays take one naming addresses its author may not delete by
  [04 §5](04-versions.md#5-deletion), or others, only if its author is the owner
  or a `moderator` when it arrives (§6.1). From them, its ids remove anyone's
  regular records in the space; from anyone else, only those whose kind's
  `deleters` name them ([04 §5](04-versions.md#5-deletion)).
- `content` MAY give a reason.
- It doesn't touch the author's role or their records elsewhere.

## 5. Deleting a space

The owner deletes the space record ([04 §5](04-versions.md#5-deletion)), with
a deletion in the space, all their records there
([04 §5.2](04-versions.md#52-everything-in-a-space)), or everything
([04 §5.1](04-versions.md#51-deleting-everything)). Relays then treat the space
as one they don't hold
(§6.1): serve nothing, refuse new records, and SHOULD drop all of it except
deletions. A space record published later restarts it empty.

## 6. What relays do

Every relay supports spaces ([07 §5](07-relays.md#5-what-every-relay-supports)),
though its rules may take few records in them, or none
([10 §1.1](10-policy.md#11-which-records-it-takes)). It decides access from the space
record, member records and deletions it holds, at each request, asking no
other relay.

| An identity… | when it is… |
| --- | --- |
| **may read** | owner, any member, or anyone if `public` |
| **may see** | able to read, or anyone if `listed` |

Identity comes from authentication ([09 §7](09-authentication.md#7-relays)).
Anonymous requests count as "anyone".

### 6.1 Publishing

After validation ([07 §2](07-relays.md#2-publishing-records)) and before
anything depending on stored state (`duplicate`, `conflict`, `current`,
`deleted`), a relay checks:

1. **May the request see the space?** If not, or the relay lacks the space
   record: `409` `space-missing`. Same answer either way, so nothing leaks.

   ```json error
   { "error": "space-missing", "message": "publish the space record first", "space": "ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk" }
   ```

   The client then publishes the space record and member records (any
   member can; the owner signed them) and retries. A relay without the space
   takes a space record from anyone.
2. **May the record's author publish it?** Judged by the author, not the
   sender: the owner, a `writer` or a `moderator`. Space and member records
   are the owner's only; deletions naming others, or addresses the author may
   not delete by [04 §5](04-versions.md#5-deletion), the owner's or a
   moderator's (§4). Otherwise:
   `403` `restricted`.

**Exception: records of kind `deletion`** naming no one else, and no address but
those their author may delete by [04 §5](04-versions.md#5-deletion). A relay takes one
from a request authenticated as its author, whatever their role or without one, even if they
can't see the space or the relay doesn't hold it. So a `reader` can leave, and ex-members can
always take back what they wrote. Other kinds that delete may carry anything,
so they need a role as any record does.

Records copied from another relay are judged by the roles held when they
arrive.

### 6.2 Reading

To anyone who may not read a space, its records don't exist:

- **Queries, subscriptions, counts** ([08](08-queries.md)),
  subqueries ([08 §8](08-queries.md#8-joins) rule 2)
  match only what the asker may read. If the kind has `readers`, they
  must be one of them too, and if it's `unlisted`, name the value
  ([08 §12](08-queries.md#12-readers)). Records of kinds with `publish` `pass`
  ([04 §4](04-versions.md#4-expiration)) go only to subscriptions that may
  read their space.
- **Publish answers** omit `current`
  ([07 §2](07-relays.md#2-publishing-records)) unless the request may read
  the space, and `replaces` is refused
  ([07 §2.1](07-relays.md#21-replacing-a-version)).

**A filter matches records in a space only if it names spaces** with a
top-level condition on `space` ([08 §2.3](08-queries.md#23-spaces-readers-and-unlisted-records)): an
address, `$eq`/`$in` with addresses, or `$exists: true` (every space the
asker may read). Any other filter matches only public records.

```json query
{ "where": { "space": "ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk", "kind": "<post>" } }
```

Your own memberships everywhere on a relay:
`{"kind": "<member>", "slot": <your identity>, "space": {"$exists": true}}`.

### 6.3 Hiding

To someone who may not see a space, a relay answers exactly as if it never
existed: nothing matches, and publishing gets `space-missing`.
In a `listed` or `public` space, the space record is public; the rest of a
`listed` space is the members'.

### 6.4 Caching

Answers that depend on who asked MUST NOT be cached by shared caches
([07 §1.5](07-relays.md#15-caching)); any authenticated query reaching into a
space is one. Anonymous answers are the same for everyone, so `public`
spaces cache normally.

### 6.5 When membership changes

A relay applies a membership change as soon as it holds it. The owner's
client publishes it to every relay in `relays`. Until a relay gets it, a
removed member can still read there.

## 7. Finding spaces (non-normative)

- **Your spaces:** query your member records (§6.2); each names its space,
  whose record lists its relays.
- **Being added:** the owner knows who someone is, publishes their member record, and
  sends them a link to the space ([02 §5.3](02-records.md#53-links)), such as in a
  [Message](../kinds/message.md).
- **Joining:** someone the owner doesn't know asks, with a
  [Join request](../kinds/join-request.md), and with the code of an
  [Invitation](../kinds/invitation.md) if they were sent one. The owner, or a program of
  theirs, then publishes the member record.
- **Your list of spaces:** keep it in a personal space, never in public.
- **Listed spaces:** query space records by `type` or `name` with
  `space: {"$exists": true}`.

## 8. What spaces don't protect

- **Relays** read everything in the spaces they hold. One dishonest relay can
  leak it all. Encrypt what they shouldn't read.
- **Files** that records name are on other servers, open to anyone with their
  URLs, unless encrypted ([06 §3](06-encryption.md#3-encrypted-files)).
- **Signatures:** a leaked record still proves who wrote it.
- **Traffic:** observers see which relays a client talks to; relays see who
  reads what.
- **The owner's key records** are public. They reveal nothing about its
  spaces, but a single-space identity rotating keys is visible.

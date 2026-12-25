# 01 Records

**TL;DR:** everything on Ankh is a **record**: a signed JSON object, by an
identity, of some kind. It has an **envelope**, the same for every kind, and
a **body**, whose shape its kind defines. A relay can add **`meta`**: what it
knows about the record, which nobody signed.

## 1. A whole record

A post, as a relay sends it to someone who asked for all of its `meta`:

```json result
{
  "id": "bafkreiaaab7…q4",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "kind": "<post>",
  "slot": "p6yqcueapkm3x",
  "published": "2026-12-14T18:09:58.412Z",
  "updated": "2026-12-14T18:09:58.412Z",
  "nonce": 48213,
  "body": {
    "content": "Falcon signatures are 666 bytes. Worth it.",
    "topics": ["quantum"]
  },
  "sig": "…666 bytes…",

  "meta": {
    "uri": "ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x",
    "address": "ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x",
    "seq": 1797271800000000,
    "received": "2026-12-14T18:10:00.000Z",
    "bytes": 1342,
    "work": 16
  }
}
```

| Part | Members | Defined by | Signed |
| --- | --- | --- | --- |
| Envelope (§2) | all but `body` and `meta` | this chapter | yes |
| Body (§3) | `body` | the record's kind ([02](02-definitions.md)) | yes |
| Meta (§4) | `meta` | this chapter, and the relay that sends it | **no** |

Without `meta`, it's the signed record. `<post>` stands for a kind's id, here
and everywhere: the CID of its definition ([02 §2](02-definitions.md#2-kind-ids)).

## 2. The envelope

**The envelope is what every record says about itself, whatever its kind**:
whose it is, what it is, when it was made, and who signed it.

- **Regular** records never change. **Addressable** ones can be edited: each
  edit is another version at the same address
  ([04 §1](04-versions.md#1-addresses-and-versions)). A record's kind says
  which it is ([02 §3.2](02-definitions.md#32-storage)).
- **Members are closed.** Relays refuse unknown ones
  ([08 §1](08-policy.md#1-relay-information)). `meta` is never part of a
  record: one signed or published with it is invalid.
- **`null` is only for records by nobody** (§6), and only as their `key` and
  `sig`.

| Member | Type | What it is | Required |
| --- | --- | --- | --- |
| `id` (§2.1) | CID | Its hash | yes |
| `author` (§2.2) | identity | Whose it is | yes |
| `key` (§2.3) | CID or null | The name of the key that signed it | yes |
| `kind` (§2.4) | CID | What kind of record it is | yes |
| `slot` (§2.5) | string | Which of its author's records of the kind it is | if addressable |
| `published` (§2.6) | timestamp | When it was first published | yes |
| `updated` (§2.7) | timestamp | When this version was made | if addressable |
| `space` (§2.8) | address | The space it's in | no |
| `prev` (§2.9) | array of CIDs | The versions it replaces | no, and only if addressable |
| `expires` (§2.10) | timestamp | When it stops being valid | no |
| `nonce` (§2.11) | integer | What was tried for proof of work | no |
| `sig` (§2.12) | base64url or null | The signature of its `id` | yes |

A regular record never has the three marked addressable. `body` is the one
other member, and always required (§3).

### 2.1 `id`

```json record
"id": "bafkreiaaab7…q4"
```

`D(record; id, sig)`: the CID of the record without its `id` and `sig`
([13 §2](13-encoding.md#2-hashing)). Everything else is hashed, so a record
with anything changed is another record, with another id. In an addressable
record it names one version; the address names whichever is current.

### 2.2 `author`

```json record
"author": "did:key:uoCQVf6g…tppw"
```

The identity whose record it is, as a DID
([03 §1](03-keys.md#1-the-identity)), or `did:null:null` in a record by nobody
(§6).

Everything points at `author`, never at keys: any unlimited key can edit or
delete anything its identity published.

### 2.3 `key`

```json record
"key": "bafkreig3y…3ekm"
```

The name of the key that signed it, which is a CID and not the key itself
([03 §4](03-keys.md#4-key-records)). It's one of the author's signing keys, or
in a key record, the author's root. It's also the slot of the key record that
issued the signing key, so it says what to fetch to check `sig`
([05 §3](05-relays.md#3-keys)). `null` in a record by nobody (§6).

### 2.4 `kind`

```json record
"kind": "bafkreighfywmsde5k5p6xnrh5kdxkv3w4e2gnhexfvqnenbojgn7i3bolm"
```

The CID of the kind's definition ([02 §2](02-definitions.md#2-kind-ids)), which
says what the body holds and which of these members the record has. Examples
write it as `<post>`.

### 2.5 `slot`

```json record
"slot": "p6yqcueapkm3x"
```

**Which of its author's records of the kind it is.** An author has one record
of a kind at each slot, and publishing there again replaces it: with `author`,
`kind` and any `space`, it makes the record's address
([04 §1](04-versions.md#1-addresses-and-versions)).

At most 512 characters, and may be `""`. The kind says what it holds: a random
string for a post, the identity followed for a follow, `""` for what there's
only one of ([02 §3.3](02-definitions.md#33-slot)).

### 2.6 `published`

```json record
"published": "2026-12-14T18:09:58.412Z"
```

When the record was first published, as a timestamp
([13 §7](13-encoding.md#7-timestamps)). Edits keep it
([04 §2](04-versions.md#2-storing-versions)), so sorting by it doesn't bring
edited records back to the top ([04 §3](04-versions.md#3-order)). It's its
signer's claim: when a relay got the record is `meta.received` (§4.4).

### 2.7 `updated`

```json record
"updated": "2026-12-15T08:30:12.007Z"
```

When this version was made: the same as `published` in the first, and never
earlier. The version with the latest is usually the current one
([04 §1](04-versions.md#1-addresses-and-versions)). It's its signer's claim
too.

A record's **time** is `updated` if it's addressable, else `published`.

### 2.8 `space`

```json record
"space": "ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk"
```

The address of the space it's in ([10 §2](10-spaces.md#2-records-in-a-space)).
Without it, the record is public. It's part of an addressable record's
address, so every version has the same one.

### 2.9 `prev`

```json record
"prev": ["bafkreibbb2…44"]
```

The `id`s of the versions this one replaces: the one its author edited, or
several if it merges them. 1 to 16, each once. It never decides which version is
current, but tells relays and other devices that nothing was overwritten
unseen ([04 §1](04-versions.md#1-addresses-and-versions),
[04 §2](04-versions.md#2-storing-versions)).

### 2.10 `expires`

```json record
"expires": "2026-12-21T18:00:00.000Z"
```

When the record stops being valid, and relays stop serving it
([04 §4](04-versions.md#4-expiration)). Later than the record's time (§2.7). A
kind may require it, forbid it or limit how late it is
([02 §3.6](02-definitions.md#36-expires-and-maxlifetime)).

### 2.11 `nonce`

```json record
"nonce": 48213
```

A number from `0` to `2^53 - 1` that means nothing itself. Clients try one
after another until the `id` has the proof of work a relay asks for (§7).

### 2.12 `sig`

```json record
"sig": "…666 bytes…"
```

The signature of `id` by the key that `key` names, in base64url
([13 §3](13-encoding.md#3-binary-values)), with the context `ankh/v1/record`
([13 §6](13-encoding.md#6-signatures)). Its length depends on the key's
algorithm. `null` in a record by nobody (§6).

## 3. The body

The body holds what the record says. Its members are the kind's **fields**. An
addressable comment's, answering a post:

```json record
"body": {
  "content": "Falcon signatures are 666 bytes. Worth it.",
  "topics": ["quantum"],
  "mentions": ["did:key:uoCQ1CJy…dKsw"],
  "parent": "ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4",
  "ancestors": ["ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4"],
  "depth": 1
}
```

1. Values: strings, integers, booleans, objects, arrays. No `null` or floats
   ([13 §1](13-encoding.md#1-json-and-canonical-form)).
2. **Member names are camelCase:** 1–64 chars, a lowercase letter then letters
   and digits. Except inside a `filter`
   ([02 §5.17](02-definitions.md#517-filter)).
3. Only what the definition allows
   ([02 §8.1](02-definitions.md#81-a-record-against-its-kind)).
4. ≤ 8 levels deep, counting the body ([13 §8](13-encoding.md#8-limits)). Size
   limits are per relay ([08 §1.2](08-policy.md#12-limits)).

## 4. Meta

**`meta` is what a relay knows about a record that the record doesn't say**:
when it arrived, how big it is, what its address is. No record has it, and
nothing in it is signed.

- **It's sent only when asked for**, by naming its paths in a query's `fields`
  ([06 §6](06-queries.md#6-fields)):

  ```json query
  { "where": { "kind": "<post>" }, "fields": { "meta.seq": 1, "meta.received": 1 } }
  ```

  Each record then comes whole, with `"meta": { "seq": …, "received": … }`.
- **Filters and `$select` reach it** by the same paths, asked for or not:
  `{ "meta.work": { "$gte": 16 } }` ([06 §2](06-queries.md#2-filters)). Only
  `published`, `updated`, `meta.seq`, `meta.score` and body paths can be
  sorted by ([06 §1](06-queries.md#1-a-query)).
- Clients MUST take it out before they check, keep or pass on the record.

| Path | Type | What it is | Same on every relay |
| --- | --- | --- | --- |
| `meta.uri` (§4.1) | string | The record's URI | yes |
| `meta.address` (§4.2) | string | Its address, if addressable | yes |
| `meta.seq` (§4.3) | integer | Its place in the order this relay stored records | no |
| `meta.received` (§4.4) | timestamp | When this relay stored it | no |
| `meta.bytes` (§4.5) | integer | Its size | yes |
| `meta.work` (§4.6) | integer | Its proof of work | yes |
| `meta.deletes` (§4.7) | array of strings | What it deletes | yes |
| `meta.score` (§4.8) | integer | How well it matches a text search | no |

Every relay gives all of these. Those the same everywhere can be worked out
from the record and its definition; the others are the relay's word.

### 4.1 `meta.uri`

```json result.meta
"uri": "ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x"
```

The record's one URI (§5.1): its address if it's addressable, or if regular,
`ankh:<identity>/<id>`. It's what other records name this one by (§5.2), so
joins compare them with it ([06 §8](06-queries.md#8-joins)).

### 4.2 `meta.address`

```json result.meta
"address": "ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x"
```

The URI of its address ([04 §1](04-versions.md#1-addresses-and-versions)). The
same as `meta.uri`, but absent in a regular record, which has none.

### 4.3 `meta.seq`

```json result.meta
"seq": 1797271800000000
```

**Its place in the order this relay stored records**, in one order for everyone
who asks. The later a record was stored, the higher its number. A client that
has read up to some `meta.seq` finds what came since with `$gt`, and never has
to look back:

```json query
{ "where": { "kind": "<post>", "meta.seq": { "$gt": 1797271800000000 } },
  "sort": { "meta.seq": 1 }, "fields": { "meta.seq": 1 } }
```

- Once a relay has served a record, every record it stores later MUST get a
  higher number, whichever of its servers takes it.
- A number is given once: never to another record, though the first is gone or
  the relay was restored from a backup. The clock in microseconds, or one more
  than the last number if the clock isn't past that, does this. The example is
  one: 18:10:00 on December 14, 2026.
- Gaps mean nothing, and neither does the number itself, whatever it looks
  like: only which of two is higher.
- It never changes while the relay holds the record, and doesn't compare
  across relays.

What was stored before can still become readable later: to a new member of a
space, say. To follow a relay as records arrive, see
[06 §10](06-queries.md#10-subscriptions).

### 4.4 `meta.received`

```json result.meta
"received": "2026-12-14T18:10:00.000Z"
```

This relay's clock when it stored the record, as a timestamp
([13 §7](13-encoding.md#7-timestamps)). It's for people to read, and isn't an
order: clocks are set back. `meta.seq` is the order. It never changes while
the relay holds the record, and doesn't compare across relays.

### 4.5 `meta.bytes`

```json result.meta
"bytes": 1342
```

The size of its canonical form
([13 §1](13-encoding.md#1-json-and-canonical-form)), `sig` included and `meta`
not. The protocol sets no limit on a record's size, so clients bound what
they're sent with it: `{ "meta.bytes": { "$lte": 4096 } }`.

### 4.6 `meta.work`

```json result.meta
"work": 16
```

The proof of work it has (§7), in bits. `0` or little for a record made without
trying.

### 4.7 `meta.deletes`

```json result.meta
"deletes": ["bafkreibbb2…44", "ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x"]
```

What it names in fields with `deletes`
([02 §6.3](02-definitions.md#63-deletes)): the ids, then the addresses, then
the identities, each once. Absent if there are none, so
`{ "meta.deletes": { "$exists": true } }` finds deletions of every kind
([04 §5](04-versions.md#5-deletion)).

The record and its definition fix it, so it's the one `meta` path that a key's
`allow` can use ([03 §4.1](03-keys.md#41-limited-keys)).

### 4.8 `meta.score`

```json result.meta
"score": 87
```

How relevant it is to a query's `$text`, on this relay's own scale: higher is
better, and numbers don't compare across relays. Only in queries with `$text`,
for `sort` and `fields`, never in a condition ([06 §3](06-queries.md#3-full-text)).

### 4.9 A relay's own

Relays may add their own, named as body members are (§3) and listed in `/info`
with their types ([08 §1](08-policy.md#1-relay-information)). A path the relay
doesn't give is `unsupported`.

## 5. URIs and references

### 5.1 A record's URI

Every record has one URI:

| Record | Its URI |
| --- | --- |
| Addressable | `ankh:<identity>/<kind>/<slot>`, its **address** ([04 §1](04-versions.md#1-addresses-and-versions)) |
| Regular | `ankh:<identity>/<id>` |
| Addressable, in a space | `ankh:<owner>/<space>/<space slot>/<identity>/<kind>/<slot>` |
| Regular, in a space | `ankh:<owner>/<space>/<space slot>/<identity>/<id>` |

```uri
ankh:did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw/bafkreighfywmsde5k5p6xnrh5kdxkv3w4e2gnhexfvqnenbojgn7i3bolm/bafkreicplvttorrybghafjpip5cyt3cqn3b3ruduhpxkikmv2lpb4zgpl4
```

- In a space, the space's address comes first (its kind `space`, or
  unsupported), then the record's
  ([10 §2](10-spaces.md#2-records-in-a-space)). A space's own record uses the
  short form, of three segments.
- Identities and kinds verbatim; DIDs never contain `/`
  ([03 §1](03-keys.md#1-the-identity)).
- Well-formed if its identities and kind CIDs are; handle even if
  unsupported.
- **Slots percent-encoded** per UTF-8 byte: `A-Za-z0-9-._~:` verbatim, else
  `%XX` uppercase. Empty slot: URI ends in `/`.
- No authority, query or fragment.
- One URI per address or record; MUST reject any other form.

An identity's URI is its DID.

### 5.2 Referring to things

A field that refers to something holds its URI, as one string:

| Refers to | Written as |
| --- | --- |
| An identity | its DID |
| A record or an address | its `ankh:` URI (§5.1) |
| Anything else | its URL or URI: `https:`, `nostr:`, `urn:isbn:`… |

```json post.body
{ "quote": "ankh:did:key:uoCQ1CJy…dKsw/<article>/why-ankh" }
```

URIs compare as strings, so queries and joins use them as they are
([06 §8](06-queries.md#8-joins)). Those outside Ankh therefore have one form
each too: URLs as the URL Standard serializes them, without a fragment; Nostr
events, addresses and people as `nostr:note1…`, `nostr:naddr1…` and
`nostr:npub1…`, with no relays in them (not `nevent1…` or `nprofile1…`).

What else a record knows of a URI, such as where to find it, goes beside it, in
[References](../kinds/fields.md#references).

## 6. Records by nobody

A record of a kind with `author` `null`
([02 §3.10](02-definitions.md#310-author)) is by **`did:null:null`**
([03 §1.1](03-keys.md#11-nobody)), and its `key` and `sig` are `null`. Its
`id` is still `D(record; id, sig)`. Every record by `did:null:null` is of such
a kind.

```json record
{
  "id": "bafkreih4…",
  "author": "did:null:null",
  "key": null,
  "kind": "<wrap>",
  "published": "2026-12-20T09:41:07.000Z",
  "body": { "to": "did:key:uoCQ1CJy…dKsw", "ciphertext": "…" },
  "sig": null
}
```

- Nothing proves who made it, or that two were made by the same person.
- So it has no author to edit or delete it: its kind is regular, never in a
  space, and says who else may delete it, if anyone (`deleters`,
  [02 §3.7](02-definitions.md#37-deleters)).
- It is for what a signature would only give away, such as who sent a
  sealed record ([Wrap](../kinds/wrap.md)), or wrote in a private conversation
  ([Room record](../kinds/room-record.md)).

## 7. Proof of work

**Work** is the number of leading zero bits of the id's SHA-256 digest
([13 §2](13-encoding.md#2-hashing)). Clients vary `nonce` (§2.11) before
signing.

- It isn't validity. Relays may demand some, refusing less with a `work`
  challenge ([08 §2](08-policy.md#2-challenges)). An `auth` record's work
  is its request's.
- Each version needs its own work. Relays refuse future-dated records.
- `nonce` sorts after `author`, `body`, `expires`, `key` and `kind`, so the
  hash of that prefix can be reused.
- Query it as `meta.work`:

```json query
{ "where": { "kind": "<post>", "meta.work": { "$gte": 16 } } }
```

## 8. Validation

A record is **valid** when:

1. It is well formed (§2, §3) and `id` is correct.
2. Its definition is valid ([02 §8.2](02-definitions.md#82-a-definition)) and
   it follows it ([02 §8.1](02-definitions.md#81-a-record-against-its-kind)).
3. `sig` verifies with the key `key` names
   ([03 §4](03-keys.md#4-key-records)): in a key record, the author's root,
   which no other record may name; otherwise the key from `author`'s valid key
   record at slot `key`, whose `allow`, if any, the record MUST match
   ([03 §4.1](03-keys.md#41-limited-keys)). A record by `did:null:null` has no
   signature, so this step doesn't apply (§6).
4. A record in a space follows [10 §2](10-spaces.md#2-records-in-a-space).

| State | When | Handling |
| --- | --- | --- |
| **unresolved** | key record or definition missing | fetch it ([05 §3](05-relays.md#3-keys), [05 §4](05-relays.md#4-kinds)) |
| **unsupported** | `id`, `kind`, `key` or a `prev` is a CID of an unsupported type; `author` or the space owner an unsupported identity; `space` of an unsupported kind; or `key` an unsupported key type | relays refuse with `unsupported` ([05 §2](05-relays.md#2-publishing-records)) |
| **invalid** | malformed | refuse |

Body values never make a record unsupported. Records signed by a revoked key
stay valid ([03 §8](03-keys.md#8-what-relays-and-clients-do)).

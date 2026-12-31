# 02 Records

A **record** is a signed JSON object, by an identity, of some kind. It has an **envelope**, the
same for every kind, and a **body**, whose shape its kind defines. A relay can add **`meta`**:
what it knows about the record, which nobody signed.

```diagram records
envelope and body ── hashed ──▶ id ── signed ──▶ record
```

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
  "work": { "hashwx": 48213 },
  "body": {
    "content": "Falcon signatures are 666 bytes. Worth it.",
    "topics": ["quantum"]
  },
  "sig": "…666 bytes…",

  "meta": {
    "uri": "ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x",
    "seq": 1797271800000000,
    "received": "2026-12-14T18:10:00.000Z",
    "bytes": 1353,
    "work": { "hashwx": 17 }
  }
}
```

Without `meta`, it's the signed record. `<post>` stands for a kind's id, here and everywhere:
the CID of its definition ([03 §2](03-definitions.md#2-kind-ids)).

## 2. The envelope

- **Regular** records never change. **Addressable** ones can be edited: each edit is another
  version at the same address ([04 §1](04-versions.md#1-addresses-and-versions)). A record's
  kind says which it is ([03 §3.2](03-definitions.md#32-slot)).
- A record signed or published with `meta` is invalid. One with any other member not listed here
  is unsupported (§2.13).

| Member | Type | What it is | Required | Hashed |
| --- | --- | --- | --- | --- |
| `id` (§2.1) | CID | Its hash | yes | **no** |
| `author` (§2.2) | identity | Whose it is | yes | yes |
| `key` (§2.3) | CID or null | The name of the key that signed it | yes | yes |
| `kind` (§2.4) | CID | What kind of record it is | yes | yes |
| `slot` (§2.5) | string | Which of its author's records of the kind it is | if addressable | yes |
| `published` (§2.6) | timestamp | When it was first published | yes | yes |
| `updated` (§2.7) | timestamp | When this version was made | if addressable | yes |
| `expires` (§2.8) | timestamp | When it stops being valid | no | yes |
| `client` (§2.9) | URI | The app that made it | no | yes |
| `source` (§2.10) | URI | What it's a copy of | no | yes |
| `work` (§2.11) | object | Proofs of work done on it | no | **no** |
| `sig` (§2.12) | base64url or null | The signature of its `id` | yes | **no** |

`body` is the one other member, always required (§3), and hashed. A regular record never has the
two marked addressable. `null` is only for records by nobody (§6).

### 2.1 `id`

```json record
"id": "bafkreiaaab7…q4"
```

`D(record; id, work, sig)`: the CID of the record without those three members
([05 §2](05-encoding.md#2-hashing)). In an addressable record it names one version.

### 2.2 `author`

```json record
"author": "did:key:uoCQVf6g…tppw"
```

The identity whose record it is ([01 §1](01-keys.md#1-the-identity)), or `did:null:null` (§6).
Any unlimited signing key of an identity can edit or delete what its other keys signed.

### 2.3 `key`

```json record
"key": "bafkreig3y…3ekm"
```

The name of the key that signed it ([01 §4](01-keys.md#4-key-records)): one of the author's
signing keys, or their root if the kind says so ([03 §3.11](03-definitions.md#311-key)). A
signing key's name is also the slot of its key record ([07 §3](07-relays.md#3-keys)). `null` in
a record by nobody (§6).

### 2.4 `kind`

```json record
"kind": "bafkreih6b7uqxia4fio66euivxan4mstxqs43sakb5yz7ji4hvfqwx5h5q"
```

The CID of the kind's definition ([03 §2](03-definitions.md#2-kind-ids)).

### 2.5 `slot`

```json record
"slot": "p6yqcueapkm3x"
```

**Which of its author's records of the kind it is.** Publishing at the same slot again replaces
what's there: `author`, `kind` and `slot` make the address
([04 §1](04-versions.md#1-addresses-and-versions)). At most 512 bytes in UTF-8, and may be `""`.

### 2.6 `published`

```json record
"published": "2026-12-14T18:09:58.412Z"
```

When the record was first published, by its signer's claim
([05 §7](05-encoding.md#7-timestamps)). Edits keep it ([04 §1.1](04-versions.md#11-editing)).

### 2.7 `updated`

```json record
"updated": "2026-12-15T08:30:12.007Z"
```

When this version was made, by its signer's claim: the same as `published` in the first, and
never earlier.

A record's **time** is `updated` if it's addressable, else `published`.

### 2.8 `expires`

```json record
"expires": "2026-12-21T18:00:00.000Z"
```

When the record stops being valid ([04 §4](04-versions.md#4-expiration)). Later than its time
(§2.7). A kind may require, forbid or limit it
([03 §3.5](03-definitions.md#35-expires-and-maxlifetime)).

### 2.9 `client`

```json record
"client": "ankh:did:key:uoCQQb8w…k2lQ/<profile>/"
```

**The app that made this version**, by a URI (§5.2): a record that says what it is, such as its
[Profile](../kinds/profile.md), or its website. An app SHOULD give the same URI in all it makes.

- It's at most 2,048 characters, in the one form of [03 §5.10](03-definitions.md#510-url).
- It's the app's unproven claim. An app that edits a record names itself, or nothing, and never
  the app before it.
- It tells readers which apps the author uses. Apps that add it SHOULD let people turn it off.
- A record by nobody never has it (§6).

### 2.10 `source`

```json record
"source": "nostr:note1w4rtufgajx5wdn5vyrqzllyhlgtslrxu8sdeqeu7kegjwuqwzx7qlqj5a2"
```

**What the record is a copy of**, by its URI (§5.2): the post on another network that a bridge
brought here, or the page an old post was on. What only answers or quotes a thing says so in its
body.

- It's at most 2,048 characters, in the one form of [03 §5.10](03-definitions.md#510-url).
- It's the author's unproven claim. Of an original and its copy, a client SHOULD show only the
  original, and MUST NOT hide an original for a copy.
- A client that edits a copy SHOULD keep it.
- A record by nobody never has it (§6).

### 2.11 `work`

```json record
"work": { "hashwx": 48213 }
```

Proofs of work done on the record, 1 to 8 of them, each under the name of its algorithm (§7), in
the form of a body field's (§3). Neither `id` nor `sig` covers it, so anyone can add one.

A proof is an integer from `0` to `2^53 - 1`, or a string of at most 1,024 characters. One by a
known algorithm that isn't in its form makes the record invalid.

### 2.12 `sig`

```json record
"sig": "…666 bytes…"
```

The signature of `id` by the key that `key` names, in base64url, with the context
`ankh/v1/record` ([05 §6](05-encoding.md#6-signatures)). `null` in a record by nobody (§6).

### 2.13 Members added later

A later version of this specification may add a member for what an author says that means the
same whatever the kind. It is hashed, unless it can only be made from the `id`. Then it can be
checked against the `id`, and the record is as valid without it.

**A record with a member that software doesn't know is unsupported** (§8), not invalid. Software
looks for one before it checks the `id`, and MUST NOT drop it and go on, as it may say who can
read the record. Relays that take more members than the ones above list them all, as `members`
in `accept` ([10 §1](10-policy.md#1-relay-information)).

## 3. The body

Its members are the kind's **fields**. A comment's, answering a post:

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

1. Values are strings, integers, booleans, objects and arrays, never `null` or floats.
2. **Member names are camelCase:** 1–64 characters, a lowercase letter then letters and digits.
   Those inside a `filter` have their own form ([03 §5.17](03-definitions.md#517-filter)).
3. It has only what the definition allows
   ([03 §8.1](03-definitions.md#81-a-record-against-its-kind)).
4. It is at most 8 levels deep, counting the body itself.

## 4. Meta

**`meta` is what a relay knows about a record that the record doesn't say.** It's sent only when
a query's `fields` names its paths ([08 §6](08-queries.md#6-fields)):

```json query
{ "where": { "kind": "<post>" }, "fields": { "meta.seq": 1, "meta.received": 1 } }
```

Each record then comes whole, with `"meta": { "seq": …, "received": … }`. Filters and `$select`
reach it by the same paths, asked for or not. Clients MUST take it out before they check, keep
or pass on the record.

| Path | Type | What it is | Same on every relay |
| --- | --- | --- | --- |
| `meta.uri` (§4.1) | string | The record's URI | yes |
| `meta.seq` (§4.2) | integer | Its place in the order this relay stored records | no |
| `meta.received` (§4.3) | timestamp | When this relay stored it | no |
| `meta.bytes` (§4.4) | integer | Its size | yes |
| `meta.work` (§4.5) | object | Its proof of work, by algorithm | no |
| `meta.deletes` (§4.6) | array of strings | What it deletes | yes |
| `meta.score` (§4.7) | integer | How well it matches a text search | no |

Every relay gives all of these. Those the same everywhere, and `meta.work`, can be worked out
from the record as it's sent and its definition. The others are the relay's word.

### 4.1 `meta.uri`

```json result.meta
"uri": "ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x"
```

The record's one URI (§5.1), by which other records name it, and joins compare it
([08 §8](08-queries.md#8-joins)).

### 4.2 `meta.seq`

```json result.meta
"seq": 1797271800000000
```

**Its place in the order this relay stored records**, the same for everyone who asks. A client
that has read up to some `meta.seq` finds what came since with `$gt`:

```json query
{ "where": { "kind": "<post>", "meta.seq": { "$gt": 1797271800000000 } },
  "sort": { "meta.seq": 1 }, "fields": { "meta.seq": 1 } }
```

- Once a relay has served a record, every record it stores later MUST get a higher number,
  whichever of its servers takes it.
- A number is never given to another record, even if the first is gone or the relay was restored
  from a backup. The clock in microseconds, or one more than the last number if that's higher,
  does this.
- It never changes while the relay holds the record, unless the record comes back, or is current
  again, when a stolen key's actions are undone
  ([01 §8.1](01-keys.md#81-undoing-what-a-stolen-key-did)).

### 4.3 `meta.received`

```json result.meta
"received": "2026-12-14T18:10:00.000Z"
```

This relay's clock when it stored the record. It MUST never be what another relay or a client
says, as what a stolen key did is undone by it
([01 §8.1](01-keys.md#81-undoing-what-a-stolen-key-did)). It never changes while the relay holds
the record, or if it comes back. Clocks can be set back, so the order is `meta.seq`.

### 4.4 `meta.bytes`

```json result.meta
"bytes": 1353
```

The size of its canonical form ([05 §1](05-encoding.md#1-json-and-canonical-form)), with `sig`,
and without `work` and `meta`. Clients can bound what they're sent with it:
`{ "meta.bytes": { "$lte": 4096 } }`.

### 4.5 `meta.work`

```json result.meta
"work": { "hashwx": 17 }
```

The proof of work it has (§7), in bits, by each algorithm that the relay knows. `0` if it has no
proof by that one. It can rise while a relay holds the record. Queries name one algorithm's, as
`meta.work.hashwx`. One the relay doesn't know is `unsupported`.

### 4.6 `meta.deletes`

```json result.meta
"deletes": ["bafkreibbb2…44", "ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x"]
```

What it names in fields with `deletes` ([03 §6.2](03-definitions.md#62-deletes)): the ids, then
the addresses, then an erasure's identity, each once. Absent if there are none, so
`{ "meta.deletes": { "$exists": true } }` finds deletions of every kind. It's the one `meta`
path that a key's `allow` can use ([01 §4.1](01-keys.md#41-limited-keys)).

### 4.7 `meta.score`

```json result.meta
"score": 87
```

How relevant it is to a query's `$text`, on this relay's own scale: higher is better. Only in
queries with `$text`, for `sort` and `fields`, never in a condition
([08 §3](08-queries.md#3-full-text)).

### 4.8 A relay's own

Relays may add their own, named as body members are (§3) and listed in their information
documents ([10 §1](10-policy.md#1-relay-information)). A path the relay doesn't give is
`unsupported`.

**This is how a relay ranks.** Queries can sort by a field that the document marks with `sort`,
here by how popular one relay thinks posts are:

```json query
{ "where": { "kind": "<post>", "body.topics": "quantum" }, "sort": { "meta.hot": -1 } }
```

- Clients MUST NOT compare or merge records by it across relays.
- Records that have no value there are left out.
- A value MAY change while the relay holds the record. One to sort by SHOULD NOT change only
  because time passes ([rationale](../docs/rationale.md#relays-rank-by-fields-of-their-own)).

## 5. URIs and references

### 5.1 A record's URI

| Record | Its URI |
| --- | --- |
| Addressable | `ankh:<identity>/<kind>/<slot>`, its **address** ([04 §1](04-versions.md#1-addresses-and-versions)) |
| Regular | `ankh:<identity>/<id>` |

```uri
ankh:did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw/bafkreico4g46vb6ztzacsfy62ayizioz2ehsza367bqdo2newyfsjdwjvu/bafkreicplvttorrybghafjpip5cyt3cqn3b3ruduhpxkikmv2lpb4zgpl4
```

- Identities and kinds are written as they are.
- **Slots are percent-encoded** per UTF-8 byte: `A-Za-z0-9-._~:` as they are, else `%XX` in
  uppercase. With an empty slot, the URI ends in `/`.
- It has no authority, query or fragment. Any other form MUST be rejected.
- It's well-formed if its identity and CIDs are, supported or not, and its slot is at most 512
  bytes once decoded. So none is over 1,935 characters.

An identity's URI is its DID.

### 5.2 Referring to things

A field that refers to something holds its URI, as one string:

| Refers to | Written as |
| --- | --- |
| An identity | its DID |
| A record or an address | its `ankh:` URI (§5.1) |
| Anything else | its URL or URI: `https:`, `nostr:`, `urn:isbn:`… |

```json post.body
{ "quote": "ankh:did:key:uoCQ1CJy…dKsw/<post>/dl4h5ttapvxwb" }
```

URIs compare as strings, so those outside Ankh have one form each too:

- URLs as in [03 §5.10](03-definitions.md#510-url), without a fragment.
- Nostr events, addresses and people as `nostr:note1…`, `nostr:naddr1…` and `nostr:npub1…`,
  never `nevent1…` or `nprofile1…`. An `naddr1…` has exactly three TLVs
  ([NIP-19](https://github.com/nostr-protocol/nips/blob/master/19.md#shareable-identifiers-with-extra-metadata)),
  in this order: 0, the `d` tag; 2, the author; 3, the kind. Libraries differ in this, so
  clients MUST write one anew before they put it in a record.

What else a record knows of a URI, such as where to find it, goes in
[References](../kinds/fields.md#references).

### 5.3 Links

A **link** takes someone to a record, an address or a person from outside Ankh, such as from a
web page or a QR code. It's the URI, with relays to find it on:

```uri
ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4?relay=https://relay.example.com/&relay=https://ankh.example.org/
```

```uri
ankh:did:key:uoCQ1CJy…dKsw?relay=https://relay.example.com/
```

- **Records MUST hold the URI alone** (§5.2). Clients take a link apart before they compare or
  store it.
- **Parameters** follow `?` as in a URL's query ([URL
  Standard](https://url.spec.whatwg.org/#application/x-www-form-urlencoded)). Of one given more
  than once, the first counts, but for `relay`. Unknown ones are ignored, as is any fragment. A
  kind may give its links parameters of its own.
- **`relay`** is a relay's URL ([07 §1.1](07-relays.md#11-relay-urls)), SHOULD be a home of the
  author or person ([13](13-homes.md)), and may be given up to 4 times, the first to try first.
  Clients MUST ignore any that isn't a relay's URL or was given before, and then any after the
  first four that are left. They MUST NOT connect to them until the user opens the link.

## 6. Records by nobody

A record of a kind with `key` `null` ([03 §3.11](03-definitions.md#311-key)) is by
**`did:null:null`** ([01 §1.1](01-keys.md#11-nobody)), and its `key` and `sig` are `null`:

```json record
{
  "id": "bafkreih4…",
  "author": "did:null:null",
  "key": null,
  "kind": "<wrap>",
  "published": "2026-12-20T09:41:07.000Z",
  "body": { "kind": "<room>", "to": "did:key:uoCQ1CJy…dKsw", "key": "bafkreid7…", "ciphertext": "gMAC…" },
  "sig": null
}
```

- Nothing proves who made it, or that two were made by the same person.
- It can't be edited, and its kind says who may delete it, if anyone
  ([03 §3.6](03-definitions.md#36-deleters)).
- It never has a `client` or `source`, which would help tell who made it.
- It's for what a signature would only give away, such as who sent a sealed record
  ([Wrap](../kinds/wrap.md)).

## 7. Proof of work

**Work** is computing that someone did for one record. A proof in its `work` (§2.11) shows how
much, in **bits**: each more is twice the work. Bits of two algorithms are never compared or
added up.

- It isn't validity. Relays may demand some, refusing less with a `work` challenge
  ([10 §2](10-policy.md#2-challenges)).
- **Anyone can give a record more work**, at any time, without signing it again.
- **The most work wins**, for each algorithm by itself. A relay that is sent a record it holds,
  with a proof of more work, MUST keep that proof, and answers `duplicate`
  ([07 §2](07-relays.md#2-publishing-records)). It keeps everything else as it has it, `sig` and
  `meta.seq` too, and doesn't send the record to subscriptions again. Clients that keep records
  SHOULD do the same.
- **Proofs by algorithms that software doesn't know are ignored.** They MUST NOT make a record
  invalid or refused, and relays MUST leave them out of what they keep and send.
- A name stands for all of its algorithm: the hash, what goes into it, the form of the proof and
  how bits are counted.

### 7.1 HashWX

The proof by `hashwx` is a **nonce**, an integer from `0` to `2^53 - 1`. Its work is the number
of leading zero bits, from `0` to `64`, of a [HashWX
1.0](https://github.com/tevador/hashwx/blob/v1.0.0/doc/specification.md) hash, with `H` and CIDs
as in [05 §2](05-encoding.md#2-hashing):

```
seed = H( the 36 bytes of the CID id ‖ floor(nonce / 65536) as 8 bytes, little-endian )
hash = HashWX(seed, nonce), a 64-bit number
```

A seed makes a hash function, which serves for 65,536 nonces in a row.

## 8. Validation

A record is **valid** when:

1. It is well formed (§2, §3) and `id` is correct.
2. Its definition is valid ([03 §8.2](03-definitions.md#82-a-definition)), and it follows it
   ([03 §8.1](03-definitions.md#81-a-record-against-its-kind)).
3. `sig` verifies with the key `key` names: the author's root, if the kind has `key` `root`;
   otherwise the key from `author`'s valid key record at slot `key`, whose `allow`, if any, the
   record MUST match ([01 §4.1](01-keys.md#41-limited-keys)). A record by `did:null:null` has no
   signature to check.

| State | When | Handling |
| --- | --- | --- |
| **unresolved** | key record missing, or the definition of its kind or of an address it deletes | fetch it ([07 §3](07-relays.md#3-keys), [07 §4](07-relays.md#4-kinds)) |
| **unsupported** | it has a member that this version doesn't, named as one may be (§2.13); `id`, `kind` or `key` is a CID of an unsupported type; `author` an unsupported identity; `key` an unsupported key type; or whether the key's `allow` matches it is unknown ([03 §5.17](03-definitions.md#517-filter)) | relays refuse with `unsupported` ([07 §2](07-relays.md#2-publishing-records)) |
| **invalid** | malformed | refuse |

Body values, `client` and `source` never make a record unsupported, though relays refuse
encryption keys of types they don't support ([07 §2](07-relays.md#2-publishing-records)).
Records signed by a revoked key stay valid ([01 §8](01-keys.md#8-what-relays-and-clients-do)).

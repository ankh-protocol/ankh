# 02 Records

Everything on Ankh is a **record**: a signed JSON object, by an
identity, of some kind. It has an **envelope**, the same for every kind, and
a **body**, whose shape its kind defines. A relay can add **`meta`**: what it
knows about the record, which nobody signed.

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

| Part | Members | Defined by | Hashed, and so signed |
| --- | --- | --- | --- |
| Envelope (§2) | all but `body` and `meta` | this chapter | yes, but for `id`, `work` and `sig` |
| Body (§3) | `body` | the record's kind ([03](03-definitions.md)) | yes |
| Meta (§4) | `meta` | this chapter, and the relay that sends it | **no** |

Without `meta`, it's the signed record. `<post>` stands for a kind's id, here
and everywhere: the CID of its definition ([03 §2](03-definitions.md#2-kind-ids)).

## 2. The envelope

**The envelope is what every record says about itself, whatever its kind**:
whose it is, what it is, when it was made and with what, and who signed it.

- **Regular** records never change. **Addressable** ones can be edited: each
  edit is another version at the same address
  ([04 §1](04-versions.md#1-addresses-and-versions)). A record's kind says
  which it is ([03 §3.2](03-definitions.md#32-slot)).
- **Everything at the top level is hashed, but `id`, `work`, `sig` and `meta`.**
  The first three can be checked against what is. `meta` isn't part of the
  record: one signed or published with it is invalid.
- **Members are closed.** A record with any other is unsupported, as a later
  version may have added it (§2.13).
- **`null` is only for records by nobody** (§6), and only as their `key` and
  `sig`.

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

A regular record never has the two marked addressable. `body` is the one
other member, always required (§3), and hashed.

### 2.1 `id`

```json record
"id": "bafkreiaaab7…q4"
```

`D(record; id, work, sig)`: the CID of the record without its `id`, `work` and
`sig` ([05 §2](05-encoding.md#2-hashing)). Everything else is hashed, so a record
with anything else changed is another record, with another id. In an addressable
record it names one version; the address names whichever is current.

### 2.2 `author`

```json record
"author": "did:key:uoCQVf6g…tppw"
```

The identity whose record it is, as a DID
([01 §1](01-keys.md#1-the-identity)), or `did:null:null` in a record by nobody
(§6).

Everything points at `author`, never at keys: any unlimited key can edit or
delete anything its identity published.

### 2.3 `key`

```json record
"key": "bafkreig3y…3ekm"
```

The name of the key that signed it, which is a CID and not the key itself
([01 §4](01-keys.md#4-key-records)). It's one of the author's signing keys, or
the author's root if the kind says so, as `signing-key`'s does
([03 §3.11](03-definitions.md#311-key)). A signing key's name is also the slot of
the key record that issued it, so it says what to fetch to check `sig`
([07 §3](07-relays.md#3-keys)). `null` in a record by nobody (§6).

### 2.4 `kind`

```json record
"kind": "bafkreih6b7uqxia4fio66euivxan4mstxqs43sakb5yz7ji4hvfqwx5h5q"
```

The CID of the kind's definition ([03 §2](03-definitions.md#2-kind-ids)), which
says what the body holds and which of these members the record has. Examples
write it as `<post>`.

### 2.5 `slot`

```json record
"slot": "p6yqcueapkm3x"
```

**Which of its author's records of the kind it is.** An author has one record
of a kind at each slot, and publishing there again replaces it: with `author`
and `kind`, it makes the record's address
([04 §1](04-versions.md#1-addresses-and-versions)).

At most 512 bytes in UTF-8, and may be `""`. The kind says what it holds: a random
string for a post, a hash of what it's to for a reaction, `""` for what
there's only one of ([03 §3.2](03-definitions.md#32-slot)).

### 2.6 `published`

```json record
"published": "2026-12-14T18:09:58.412Z"
```

When the record was first published, as a timestamp
([05 §7](05-encoding.md#7-timestamps)). Edits keep it
([04 §2](04-versions.md#2-storing-versions)), so sorting by it doesn't bring
edited records back to the top ([04 §3](04-versions.md#3-order)). It's its
signer's claim: when a relay got the record is `meta.received` (§4.3).

### 2.7 `updated`

```json record
"updated": "2026-12-15T08:30:12.007Z"
```

When this version was made: the same as `published` in the first, and never
earlier. The version with the latest is usually the current one
([04 §1](04-versions.md#1-addresses-and-versions)). It's its signer's claim
too.

A record's **time** is `updated` if it's addressable, else `published`.

### 2.8 `expires`

```json record
"expires": "2026-12-21T18:00:00.000Z"
```

When the record stops being valid, and relays stop serving it
([04 §4](04-versions.md#4-expiration)). Later than the record's time (§2.7). A
kind may require it, forbid it or limit how late it is
([03 §3.5](03-definitions.md#35-expires-and-maxlifetime)).

### 2.9 `client`

```json record
"client": "ankh:did:key:uoCQQb8w…k2lQ/<profile>/"
```

**The app that made this version**, by a URI (§5.2): the address of a record that says what it
is, such as the [Profile](../kinds/profile.md) of an identity of the app's own, or its website,
`https://lantern.example/`. Queries find what an app made by it, and a limited key's
`allow` can require it ([01 §4.1](01-keys.md#41-limited-keys)).

- **It's the app's own claim.** Any app can name any other, so clients MUST NOT
  take it as proof of what made the record.
- **What to make of it is up to clients.** One may show the name and icon of what's there, link to
  it, or ignore it.
- An app SHOULD give the same URI in all it makes, as URIs compare as strings.
- It's at most 2,048 characters, in the one form of
  [03 §5.10](03-definitions.md#510-url). Relays check only that: what's there may
  be missing, or be anything.
- An app that edits a record names itself, or nothing: never the app that made
  the version before.
- **It tells whoever can read the record which apps its author uses.** Apps that
  add it SHOULD let people turn it off.
- A record by nobody never has it (§6).

### 2.10 `source`

```json record
"source": "nostr:note1w4rtufgajx5wdn5vyrqzllyhlgtslrxu8sdeqeu7kegjwuqwzx7qlqj5a2"
```

**What the record is a copy of**, by its URI (§5.2): the post on another network
that a bridge brought here, or the page that someone's old post was on. Queries
find copies of a thing by it, and clients can lead to the original.

- **It's the author's own claim**, and proves neither that the original says the
  same nor that its author agreed to the copy. A client MAY fetch it to compare.
- **Of an original and its copy, a client SHOULD show one: the original.** It MUST
  NOT hide the original for a copy, or anyone could hide a thing by claiming it.
- It's for the same thing in another place. What began as a copy and went on as
  something else, or only answers or quotes a thing, says so in its body.
- It's at most 2,048 characters, in the one form of
  [03 §5.10](03-definitions.md#510-url). Relays check only that: what's there may
  be gone.
- Each version says it for itself, so a client that edits a copy SHOULD keep it.
- A record by nobody never has it (§6).

### 2.11 `work`

```json record
"work": { "hashwx": 48213 }
```

Proofs of work done on the record, each under the name of its algorithm (§7).
Neither `id` nor `sig` covers it, so anyone can add one, and it's still the same
record.

- It has from 1 to 8 proofs. A record that nobody did work on has no `work`.
- Names are in the form of a body field's (§3).
- A proof is an integer from `0` to `2^53 - 1`, or a string of at most 1,024
  characters. Its algorithm says which, and a proof by a known one that isn't
  in its form makes the record invalid.

### 2.12 `sig`

```json record
"sig": "…666 bytes…"
```

The signature of `id` by the key that `key` names, in base64url
([05 §3](05-encoding.md#3-binary-values)), with the context `ankh/v1/record`
([05 §6](05-encoding.md#6-signatures)). Its length depends on the key's
algorithm. `null` in a record by nobody (§6).

### 2.13 Members added later

What's new goes in the first of these that fits:

| What it is | Where it goes |
| --- | --- |
| Something that kinds say | A field of theirs, in `body` (§3) |
| Something that a relay knows | `meta` (§4) |
| Work proved by another algorithm | `work`, under its name (§7) |
| Something that its author says, meaning the same whatever the kind | A new member |

Only a later version of this specification adds members, named as a body field is (§3).

- **A new member is hashed**, unless it can only be added once the record is
  signed. Then it MUST be one that can be checked against the `id`, and without
  which the record is as valid. So it can be left out for software that doesn't take it.
- **A record with a member that a relay or client doesn't know is unsupported**
  (§8), not invalid. They can't tell whether it's hashed, so they look for one before
  they check the `id`. They MUST NOT drop it and go on, as it may say who can read the
  record.
- Relays list the members they take, if they take more than the ones above, as
  `members` in `accept` ([10 §1](10-policy.md#1-relay-information)).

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
   ([05 §1](05-encoding.md#1-json-and-canonical-form)).
2. **Member names are camelCase:** 1–64 chars, a lowercase letter then letters
   and digits. Except inside a `filter`
   ([03 §5.17](03-definitions.md#517-filter)).
3. Only what the definition allows
   ([03 §8.1](03-definitions.md#81-a-record-against-its-kind)).
4. ≤ 8 levels deep, counting the body ([05 §8](05-encoding.md#8-limits)). Size
   limits are per relay ([10 §1.1](10-policy.md#11-which-records-it-takes)).

## 4. Meta

**`meta` is what a relay knows about a record that the record doesn't say**:
when it arrived, how big it is, what its URI is. No record has it, and
nothing in it is signed.

- **It's sent only when asked for**, by naming its paths in a query's `fields`
  ([08 §6](08-queries.md#6-fields)):

  ```json query
  { "where": { "kind": "<post>" }, "fields": { "meta.seq": 1, "meta.received": 1 } }
  ```

  Each record then comes whole, with `"meta": { "seq": …, "received": … }`.
- **Filters and `$select` reach it** by the same paths, asked for or not:
  `{ "meta.work.hashwx": { "$gte": 16 } }` ([08 §2](08-queries.md#2-filters)). Only
  `published`, `updated`, `meta.seq`, `meta.score`, body paths and what a relay
  says so of among its own (§4.8) can be sorted by ([08 §1](08-queries.md#1-a-query)).
- Clients MUST take it out before they check, keep or pass on the record.

| Path | Type | What it is | Same on every relay |
| --- | --- | --- | --- |
| `meta.uri` (§4.1) | string | The record's URI | yes |
| `meta.seq` (§4.2) | integer | Its place in the order this relay stored records | no |
| `meta.received` (§4.3) | timestamp | When this relay stored it | no |
| `meta.bytes` (§4.4) | integer | Its size | yes |
| `meta.work` (§4.5) | object | Its proof of work, by algorithm | no |
| `meta.deletes` (§4.6) | array of strings | What it deletes | yes |
| `meta.score` (§4.7) | integer | How well it matches a text search | no |

Every relay gives all of these. Those the same everywhere, and `meta.work`, can be
worked out from the record as it's sent and its definition; the others are the
relay's word.

### 4.1 `meta.uri`

```json result.meta
"uri": "ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x"
```

The record's one URI (§5.1): its address if it's addressable, or if regular,
`ankh:<identity>/<id>`. It's what other records name this one by (§5.2), so
joins compare them with it ([08 §8](08-queries.md#8-joins)).

To find only addressable records, ask for those with a slot:
`{ "slot": { "$exists": true } }`.

### 4.2 `meta.seq`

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
- It never changes while the relay holds the record, but for one that comes back, or is
  current again, when a stolen key's actions are undone
  ([01 §8.1](01-keys.md#81-undoing-what-a-stolen-key-did)): that gets a new one. It
  doesn't compare across relays.

To follow a relay as records arrive, see
[08 §10](08-queries.md#10-subscriptions).

### 4.3 `meta.received`

```json result.meta
"received": "2026-12-14T18:10:00.000Z"
```

This relay's clock when it stored the record, as a timestamp
([05 §7](05-encoding.md#7-timestamps)). It's for people to read, and isn't an
order: clocks are set back. `meta.seq` is the order. It never changes while
the relay holds the record, or if it comes back
([04 §5.2](04-versions.md#52-what-can-come-back)), and doesn't compare across relays.

What a stolen key did is undone by it
([01 §8.1](01-keys.md#81-undoing-what-a-stolen-key-did)), so it MUST be when this relay
stored the record, and never what another relay or a client says.

### 4.4 `meta.bytes`

```json result.meta
"bytes": 1353
```

The size of its canonical form
([05 §1](05-encoding.md#1-json-and-canonical-form)), `sig` included, and `work`
and `meta` not. The protocol sets no limit on a record's size, so clients bound what
they're sent with it: `{ "meta.bytes": { "$lte": 4096 } }`.

### 4.5 `meta.work`

```json result.meta
"work": { "hashwx": 17 }
```

The proof of work it has (§7), in bits, by each algorithm that the relay knows,
from the proofs it has. `0` for one that the record has no proof by. It can
change while a relay holds the record, but only rises.

Queries name one algorithm's, as `meta.work.hashwx`, in conditions and `fields`.
One the relay doesn't know is `unsupported`.

### 4.6 `meta.deletes`

```json result.meta
"deletes": ["bafkreibbb2…44", "ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x"]
```

What it names in fields with `deletes`
([03 §6.2](03-definitions.md#62-deletes)): the ids, then the addresses, then
an erasure's identity, each once. Absent if there are none, so
`{ "meta.deletes": { "$exists": true } }` finds deletions of every kind
([04 §5](04-versions.md#5-deletion)).

The record and its definition fix it, so it's the one `meta` path that a key's
`allow` can use ([01 §4.1](01-keys.md#41-limited-keys)).

### 4.7 `meta.score`

```json result.meta
"score": 87
```

How relevant it is to a query's `$text`, on this relay's own scale: higher is
better, and numbers don't compare across relays. Only in queries with `$text`,
for `sort` and `fields`, never in a condition ([08 §3](08-queries.md#3-full-text)).

### 4.8 A relay's own

Relays may add their own, named as body members are (§3) and listed in their
information documents with their types ([10 §1](10-policy.md#1-relay-information)). A path the relay
doesn't give is `unsupported`.

**This is how a relay ranks.** Queries can sort by a field that the document marks with
`sort`. Here, posts on a topic, by how popular one relay thinks they are:

```json query
{ "where": { "kind": "<post>", "body.topics": "quantum" }, "sort": { "meta.hot": -1 } }
```

- **It's the relay's word**, and `description` says what it means. Two relays may mean
  different things by one name, so clients MUST NOT compare or merge records by it
  across relays.
- It goes with any filter, `$text` too. Records that have no value there are left out.
- A value MAY change while the relay holds the record, as when someone likes it. What
  that does to pages and streams is in [08 §5](08-queries.md#5-paging) and
  [08 §10](08-queries.md#10-subscriptions).
- A field to sort by SHOULD NOT change only because time passes, or all of them
  change while someone reads. One that favors what's new can add the time it was
  published to the logarithm of its score
  ([rationale](../docs/rationale.md#relays-rank-by-fields-of-their-own)).

## 5. URIs and references

### 5.1 A record's URI

Every record has one URI:

| Record | Its URI |
| --- | --- |
| Addressable | `ankh:<identity>/<kind>/<slot>`, its **address** ([04 §1](04-versions.md#1-addresses-and-versions)) |
| Regular | `ankh:<identity>/<id>` |

```uri
ankh:did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw/bafkreico4g46vb6ztzacsfy62ayizioz2ehsza367bqdo2newyfsjdwjvu/bafkreicplvttorrybghafjpip5cyt3cqn3b3ruduhpxkikmv2lpb4zgpl4
```

- Identities and kinds verbatim; DIDs never contain `/`
  ([01 §1](01-keys.md#1-the-identity)).
- Well-formed if its identities and CIDs are, and its slots have at most 512
  bytes (§2.5) once decoded; handle even if unsupported.
- **Slots percent-encoded** per UTF-8 byte: `A-Za-z0-9-._~:` verbatim, else
  `%XX` uppercase. Empty slot: URI ends in `/`.
- So none is over 1,935 characters, and a `url` with a `max` of 2,048 takes any.
- No authority, query or fragment. What has a query is a link (§5.3).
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
{ "quote": "ankh:did:key:uoCQ1CJy…dKsw/<post>/dl4h5ttapvxwb" }
```

URIs compare as strings, so queries and joins use them as they are
([08 §8](08-queries.md#8-joins)). Those outside Ankh therefore have one form
each too: URLs as in [03 §5.10](03-definitions.md#510-url), without a fragment; Nostr
events, addresses and people as `nostr:note1…`, `nostr:naddr1…` and
`nostr:npub1…`, with no relays in them (not `nevent1…` or `nprofile1…`).
An `naddr1…` has exactly three TLVs
([NIP-19](https://github.com/nostr-protocol/nips/blob/master/19.md#shareable-identifiers-with-extra-metadata)),
in ascending order of type: 0, the `d` tag; 2, the author; and 3, the kind. Libraries
write them in different orders, so clients MUST write one anew before they put it in a record.

What else a record knows of a URI, such as where to find it, goes beside it, in
[References](../kinds/fields.md#references).

### 5.3 Links

A **link** takes someone to a record, an address or a person from outside Ankh: a
chat, a web page, a QR code. It's the URI, or `ankh:` and the DID, with relays to
find it on:

```uri
ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4?relay=https://relay.example.com/&relay=https://ankh.example.org/
```

```uri
ankh:did:key:uoCQ1CJy…dKsw?relay=https://relay.example.com/
```

- **A link isn't a URI of the record's.** Records MUST hold the URI alone
  (§5.2), and relays go in `refs`. Clients take a link apart before they compare or store it.
- **Parameters** follow `?` as in a URL's query
  ([URL Standard](https://url.spec.whatwg.org/#application/x-www-form-urlencoded)),
  so `+`, `&`, `%` and `#` in a value are percent-encoded. Of one given more than once, the
  first counts, but for `relay`. Those a client doesn't know are ignored, as is any fragment.
- **`relay`** is a relay's URL ([07 §1.1](07-relays.md#11-relay-urls)), and may be given
  up to 4 times, the first to try first. Clients MUST ignore any that isn't a relay's URL or that
  was given before, and then any after the first four that are left.
  They SHOULD be homes of the author or person ([11](11-homes.md)).
- **They are hints.** A client checks what it gets from them as from any relay, and MUST NOT
  connect to them until the user opens the link.
- A kind may give its links parameters of its own, such as a page of a
  website.

## 6. Records by nobody

A record of a kind with `key` `null`
([03 §3.11](03-definitions.md#311-key)) is by **`did:null:null`**
([01 §1.1](01-keys.md#11-nobody)), and its `key` and `sig` are `null`. Its
`id` is still `D(record; id, work, sig)`. Every record by `did:null:null` is of such
a kind.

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
- So it has no author to edit or delete it: its kind is regular, and says who
  else may delete it, if anyone (`deleters`,
  [03 §3.6](03-definitions.md#36-deleters)).
- It never has a `client` or `source`, which would help tell who made it. A record
  sealed inside it can.
- It is for what a signature would only give away, such as who sent a
  sealed record ([Wrap](../kinds/wrap.md)), or wrote in a private conversation
  ([Room record](../kinds/room-record.md)).

## 7. Proof of work

**Work** is computing that someone did for one record, and a proof in its `work`
(§2.11) shows how much, in **bits**: each more is twice the work. Each
**algorithm** has proofs of its own. This version has one, `hashwx` (§7.1).

- It isn't validity. Relays may demand some, refusing less with a `work`
  challenge ([10 §2](10-policy.md#2-challenges)). An `auth` record's work
  is its request's.
- **Anyone can give a record more work**, at any time, without signing it again. So its author can bring an old one to a relay that asks for more, and so
  can whoever else has it. It shows that someone did the work, not that the
  author did.
- **The most work wins**, for each algorithm by itself. A relay that is sent a record it holds, with a proof
  that gives it more work by that algorithm, MUST keep that proof, and answers `duplicate` as
  ever ([07 §2](07-relays.md#2-publishing-records)). It keeps everything else as
  it has it, `sig` too. Otherwise nothing changes. Clients that keep records
  SHOULD do the same.
- **Bits of two algorithms are never compared or added up.** 16 of one may take
  far longer than 16 of another.
- **A name stands for all of its algorithm**: the hash, what goes into it, the
  form of the proof and how bits are counted. One that differs in any of these
  has another name.
- **Proofs by algorithms that a relay or client doesn't know are ignored.** They MUST NOT
  make a record invalid or refused, and relays MUST leave them out of what they
  keep and send, as they can't check them.
- More work isn't news: the record keeps its `meta.seq`, and isn't sent to
  subscriptions again. Whoever follows a relay by its work doesn't hear of a
  record that comes to match later.
- Each version needs its own work, as it has its own `id`.
- Query it by algorithm, as `meta.work.<algorithm>` (§4.5):

```json query
{ "where": { "kind": "<post>", "meta.work.hashwx": { "$gte": 16 } } }
```

### 7.1 HashWX

The proof by `hashwx` is a **nonce**, an integer from `0` to `2^53 - 1` that means
nothing itself. Its work is the number of leading zero bits, from `0` to `64`, of
a hash of the record's `id` and the nonce. Clients try one nonce after another.

The hash is [HashWX 1.0](https://github.com/tevador/hashwx/blob/v1.0.0/doc/specification.md),
which graphics cards run little faster than processors do. With `H` and CIDs as
in [05 §2](05-encoding.md#2-hashing):

```
seed = H( the 36 bytes of the CID id ‖ floor(nonce / 65536) as 8 bytes, little-endian )
hash = HashWX(seed, nonce), a 64-bit number
```

A seed makes a hash function, which serves for 65,536 nonces in a row. Checking
a record takes making one, and one hash. Threads that look for a nonce
together can each take functions of their own.

## 8. Validation

A record is **valid** when:

1. It is well formed (§2, §3) and `id` is correct.
2. Its definition is valid ([03 §8.2](03-definitions.md#82-a-definition)) and
   it follows it ([03 §8.1](03-definitions.md#81-a-record-against-its-kind)).
3. `sig` verifies with the key `key` names
   ([01 §4](01-keys.md#4-key-records)): the author's root, if the
   kind has `key` `root` ([03 §3.11](03-definitions.md#311-key)); otherwise the
   key from `author`'s valid key record at slot `key`, whose `allow`, if any, the record MUST match
   ([01 §4.1](01-keys.md#41-limited-keys)). A record by `did:null:null` has no
   signature, so this step doesn't apply (§6).

| State | When | Handling |
| --- | --- | --- |
| **unresolved** | key record missing, or the definition of its kind or of an address it deletes | fetch it ([07 §3](07-relays.md#3-keys), [07 §4](07-relays.md#4-kinds)) |
| **unsupported** | it has a member that this version doesn't, named as one may be (§2.13); `id`, `kind` or `key` is a CID of an unsupported type; `author` an unsupported identity; `key` an unsupported key type; or whether the key's `allow` matches it is unknown ([03 §5.17](03-definitions.md#517-filter)) | relays refuse with `unsupported` ([07 §2](07-relays.md#2-publishing-records)) |
| **invalid** | malformed | refuse |

Body values, `client` and `source` never make a record unsupported, though relays refuse encryption keys
of types they don't support ([07 §2](07-relays.md#2-publishing-records)). Records signed by a revoked key
stay valid ([01 §8](01-keys.md#8-what-relays-and-clients-do)).

# 04 Records

Records are what users publish: posts, profiles, reactions, follows and
everything else. They descend from Nostr's events, with these differences:

- the author is an identity, a DID naming an SLH-DSA root key; in this
  draft, the root key itself as a `did:key` ([02](02-identity.md)). The
  record names the key that signed it, which the root issued in a key record
  ([03](03-keys.md));
- signatures are Falcon-512 (666 bytes), except on
  key records;
- **a kind is the CID of its definition** (§5): a signed schema that says
  what the body holds, how relays validate and index it, and whether its
  records are regular or addressable. Anyone can publish one, and relays
  refuse records of kinds they have no definition for;
- records are **regular** or **addressable**. A regular record is one thing,
  named by its id, as most Nostr events are. An addressable record lives at an
  address (author, kind, slot), and a new version there replaces it, so it
  can be edited (§6);
- tags and content are replaced by one JSON object, the **body**, which the
  kind's definition describes and relays can query by path
  ([05 §2.2](05-relays.md#22-queries));
- a record is public unless it is in a **space** ([11](11-spaces.md)), whose
  relays serve it only to the space's members.

## 1. Format

A record is a JSON object with these members, which this specification
defines and no kind can change:

| Member | Type | Regular | Addressable | Description |
| --- | --- | --- | --- | --- |
| `id` | CID | required | required | `D(record; id, sig)`. |
| `author` | identity | required | required | The author's identity, a DID: in this draft its root key, as a `did:key` ([02 §1](02-identity.md#1-the-identity)). |
| `key` | CID or key | required | required | The key that made `sig`: the slot of the key record that issued it, the key CID of a signing key the author issued or, for a limited key, the CID of its `allow` and key ([02 §3](02-identity.md#3-how-a-record-proves-its-author), [03 §1](03-keys.md#1-the-key-record)); or, in a key record and only there, the author's root, as a `did:key`. |
| `kind` | CID | required | required | What the record is: the CID of its kind's definition (§5). |
| `published` | timestamp | required | required | When the record was made, or for an addressable record, when its address was first published ([01 §7](01-encoding.md#7-timestamps)). Kept from version to version (§6.4). |
| `updated` | timestamp | not allowed | required | When this version was made. Never earlier than `published`. |
| `slot` | string | not allowed | required | Which instance of the kind (§6). At most 512 characters; may be empty. |
| `space` | address | optional | optional | The space the record is in ([11](11-spaces.md)), as the address of its space record. Absent on a public record. |
| `prev` | array of CIDs | not allowed | optional | The `id`s of the versions at the address its author had seen and this one replaces (§6.1): the current one, and any others whose changes it takes in. 1 to 16 of them, each once. |
| `expires` | timestamp | optional | optional | When the record stops being valid (§7). MUST be later than the record's time. |
| `nonce` | integer | optional | optional | Varied to give the id work (§1.3). |
| `body` | object | required | required | What the record says (§1.1), as its kind's definition describes. May be empty. |
| `sig` | base64url | required | required | The signature over `id` by the key `key` names, in context `ankh/v1/record` ([01 §6](01-encoding.md#6-signatures)). |

Everything except `id` and `sig` is covered by the id and the signature, so
the id of a record with members added later is still the CID of what it
holds.

A record's **time** is when it was made: `updated` in an addressable record,
and `published` in a regular one. Rules that depend on when a record was made
(keys' revocation and expiry, expiration) use it. Deletion goes by an
address's `published` (§8).

**The members are closed.** A record MUST NOT contain any member this table
doesn't list. Later versions of this specification may add members; a
relay that doesn't know one refuses the record, and says in its information
document which members it accepts ([05 §5](05-relays.md#5-relay-information)).
Everything a kind adds goes in the body, so no kind can take a name the
protocol later needs. No member will ever be named `meta`: queries use the
name for what a relay knows about a record, and relays send it alongside a
record when asked ([05 §2.2](05-relays.md#22-queries)). A record with `meta`
is not a record until `meta` is removed.

Which members a record has says which it is: an addressable record has `slot`
and `updated`, and a regular record has neither. Its kind's definition says
which it must be (§5.2). Most kinds are addressable, so that their records
can be edited; a kind is regular only when its records must never change, as
a deletion (§8) or an authentication ([05 §4](05-relays.md#4-authentication))
([09 §4](09-conventions.md#4-storage-references-and-slots)).

A post, as first published, its slot a random string (§5.2), replying to one version
of another post (§6.3):

```json
{
  "id": "bafkreibbb2…e4",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "kind": "<post>",
  "published": "2026-12-06T22:33:20.123Z",
  "updated": "2026-12-06T22:33:20.123Z",
  "slot": "p6yqcueapkm3x",
  "body": {
    "content": "Falcon signatures are 666 bytes. Worth it.",
    "topics": ["quantum"],
    "reply": { "author": "did:key:uoCQ1CJy…dKsw", "kind": "<post>", "slot": "nhtbebcwhozq4", "id": "bafkreiaaa3…a4" }
  },
  "sig": "…666 bytes…"
}
```

An addressable article, edited once:

```json
{
  "id": "bafkreic4d3…6a",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "kind": "<article>",
  "published": "2026-12-06T22:33:20.123Z",
  "updated": "2026-12-07T04:06:40.456Z",
  "slot": "why-ankh",
  "prev": ["bafkreiaaa3…a4"],
  "body": {
    "title": "Why Ankh",
    "image": { "url": "https://example.com/cover.jpg", "alt": "An ankh in circuitry", "width": 1200, "height": 630 },
    "mentions": ["did:key:uoCQ1CJy…dKsw"],
    "topics": ["quantum", "nostr"],
    "content": "# Why Ankh\n\nPost-quantum signatures are big…"
  },
  "sig": "…666 bytes…"
}
```

In examples, `<post>` stands for the id of a kind named `post`, and so on for
other names: kinds are 59-character CIDs (§5.1), which would make examples
hard to read. The kinds this specification defines have their ids listed in
§10.

### 1.1 The body

The body is a JSON object whose fields its kind's definition gives (§5).
Relays check it against the definition, store it, and answer queries over the
paths the definition indexes (§5.4), such as `body.title` and
`body.image.width`.

1. **Values** are strings, integers, booleans, objects and arrays. There is no
   `null` and no floating point; integers are as in [01 §1](01-encoding.md#1-json-and-canonical-form).
   Amounts with fractions are integers in their smallest unit.
2. **Member names** are camelCase: 1 to 64 characters, a lowercase letter,
   then letters and digits, as `name`, `contentWarning` or `durationMs`. So
   every name of several words is written one way, in every kind. Names
   can't contain `.`, which separates path segments in queries, or start
   with `$`, which marks query operators. The one exception is inside a
   value of type `filter` (§5.3), a query filter, whose names are its
   operators and paths: no query can reach into it.
3. **Only what the definition allows.** Every field has the type the
   definition gives it, and an object has no member its definition doesn't
   name (§5.6), unless the definition says it isn't closed (§5.3). Members
   it doesn't name follow this section all the same.
4. **Limits.** At most 8 levels of nesting, counting the body itself
   ([01 §9](01-encoding.md#9-limits)). Ankh sets no limit on a record's
   size; each relay sets its own
   ([05 §5](05-relays.md#5-relay-information)).
5. **Structured data** goes in fields of its own, not as JSON or another
   encoding inside a string. Fields that mean the same thing in different
   kinds share a name, a type and an index, as the conventions recommend
   ([09](09-conventions.md)): text a person reads in `content`, the
   identities a record names in `mentions`, and so on.

### 1.2 References

A body refers to identities, records and addresses with the same values the
envelope uses, so a value taken from one record compares equal to the same
value anywhere else ([05 §2.3](05-relays.md#23-joins)):

| Refers to | Written as | Example |
| --- | --- | --- |
| An identity | its DID, as `author` | `"did:key:uoCQVf6g…tppw"` |
| A record | a reference (§6.3): its `author`, `kind` and `id`, its `slot` if it's addressable, and its `space` if it's in one | `{"author": "did:key:uoCQVf6g…tppw", "kind": "<post>", "id": "bafkreibbb2…e4"}` |
| An address | an `ankh:` URI ([01 §8](01-encoding.md#8-uris)), where one string is needed, as in a slot | `"ankh:did:key:uoCQVf6g…tppw/<article>/why-ankh"` |
| Anything on the web | an absolute URL | `"https://example.com/post"` |

A field refers to one thing, people or records, and its type says which
(§5.3). Each value has exactly one form, so values compare as strings: a
reference's `author` with `author`, its `id` with `id`, and an address with
a record's address, which queries name `meta.address`
([05 §2.2](05-relays.md#22-queries)).

### 1.3 Proof of work

A record can show that work went into it, which makes spam cost something.
Its **work** is the number of leading zero bits of its id's hash: the 32
bytes of SHA-256 that end the id's CID ([01 §2](01-encoding.md#2-hashing)),
counted after base32 is decoded. A hash whose first two bytes are zero has
sixteen zero bits; each bit more takes, on average, twice the tries.

To do work, a client writes the whole record but `id` and `sig`, then tries
values of `nonce`, an integer from `0` to `2^53 - 1`, until the id has as many
zero bits as it wants, and only then has the record signed
([08 §2.3](08-signers.md#23-sign)):

```json
{
  "id": "bafkreiaaaad5xmu…tye",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "kind": "<post>",
  "published": "2026-12-06T22:33:20.123Z",
  "updated": "2026-12-06T22:33:20.123Z",
  "slot": "p6yqcueapkm3x",
  "nonce": 2097447,
  "body": { "content": "Worth 21 bits." },
  "sig": "…666 bytes…"
}
```

- **Work is what the id shows.** A record doesn't say how much work it meant
  to do, and one that comes out with more than it aimed for, by luck, has
  more. A record without `nonce` has whatever work its id shows, usually
  none.
- **It isn't validity.** A record is valid with any work. Relays say how
  much they ask for ([05 §5](05-relays.md#5-relay-information)), refuse
  records with less with `work-required`
  ([05 §1.6](05-relays.md#16-errors)), and may answer queries for records
  with at least some (below).
- **It belongs to the record.** The id covers every member, so the work
  can't be moved to another record, and is the same at every relay. Each
  version of an addressable record has its own id, and so needs its own
  work. The record's time is under the id as well, and relays refuse records
  dated ahead of their clocks
  ([05 §2.1](05-relays.md#21-publishing-records)), so work can't be
  piled up in advance for records dated later.
- **The work is all in the end of the record.** The canonical form sorts
  `nonce` after `author`, `body`, `expires`, `key` and `kind`
  ([01 §1](01-encoding.md#1-json-and-canonical-form)), so a client hashes
  those once, keeps SHA-256's state, and hashes only the rest of the record
  for each try, however long its body.

**Finding records by their work.** Queries ask for records with at least
some work with `meta.work`, the work read from their ids
([05 §2.2](05-relays.md#22-queries)), on relays that support it:

```json
{ "where": { "kind": "<post>", "meta.work": { "$gte": 16 } } }
```

A later version that adds a hash function to CIDs
([01 §2](01-encoding.md#2-hashing)) says how work is counted for it.

## 2. Validation

A record is **valid** when:

1. It is well formed (§1), within the size limit, and `id` is correct.
2. Its kind's definition is valid (§5.5), and the record follows it (§5.6).
3. `sig` verifies with the key `key` names:
   - in a key record, the author's root, which `key` MUST name. Only a key
     record may name a root ([03 §1](03-keys.md#1-the-key-record));
   - otherwise, the key issued by a valid key record by `author` whose slot is
     `key`. If that key record limits the key with `allow`, the record MUST
     match one of its filters ([03 §1.1](03-keys.md#11-limited-keys)), even
     if the root endorsed it.
4. For the core kinds, it follows their rules (§5.7), and a record with
   `space` follows the rules for records in a space
   ([11 §2](11-spaces.md#2-records-in-a-space)).

If the verifier has no key record for `key`, or no definition for `kind`, the
record is **unresolved**: neither valid nor invalid until it turns up. Relays
and clients SHOULD fetch what's missing ([05 §3](05-relays.md#3-keys),
[05 §6](05-relays.md#6-kinds)).

A record is **unsupported** by a verifier when it is written in forms a later
version may add, which this one can't check: its `id`, `kind`, `key` or an
element of `prev` is a well-formed CID of a type the verifier doesn't
support ([01 §2](01-encoding.md#2-hashing)), or its `space` an address of a
kind it doesn't support, which a later version's `space` may be
([01 §8](01-encoding.md#8-uris)); its `author`, or the owner of its `space`,
is an identity it doesn't support
([02 §1](02-identity.md#1-the-identity)); or `key` names a signing key of a
type it doesn't support ([01 §4](01-encoding.md#4-algorithms)). It is
neither valid nor invalid to that verifier, and stays so until the verifier
supports what it needs. Relays refuse it with `unsupported`
([05 §2.1](05-relays.md#21-publishing-records)), and clients set it
aside, as they do a record they can't check for want of a key record. A
record with a value that isn't even well-formed is invalid.

What a record's body names doesn't make it unsupported: a post that mentions
an identity of another DID method, or replies to a record whose id another
hash function made, is checked like any other
([§5.3](#53-types)).

Validity is a property of the record, its kind's definition and its author's
key records. A record signed with a key that was later revoked is still valid;
[03 §5](03-keys.md#5-what-relays-and-clients-do) says how relays and clients
treat it. Whether a version may replace another (§6), and whether a record
has expired (§7) or been deleted (§8), are decided by whoever stores it,
against what they have.

## 3. Identity, not keys

`author` never changes, whatever happens to the keys. Everything that points
at a user uses it: references in bodies, queries, follows, mentions, zaps,
names. Every key an identity issues signs for the whole identity, unless the
root limited it ([03 §1.1](03-keys.md#11-limited-keys)), so a note written on
the phone can be edited from the laptop, and a deletion from any device
applies to everything the identity published.

## 4. Revoked keys

When the root revokes a key, records signed with it stay valid. Relays take
only those made before it was revoked, and if it was compromised, only those
the root endorsed, which are also the only ones clients show without a
warning ([03 §5](03-keys.md#5-what-relays-and-clients-do)).

## 5. Kinds

A kind is defined by a **definition**: a JSON object that names the kind and
describes its records, in the language of §5.2 to §5.4. The kind's id is the
CID of the definition's canonical form, and relays serve the definition,
and take it, at `/kinds/<kind>` ([05 §6](05-relays.md#6-kinds)).

### 5.1 Kind ids

```
kind = D(definition)
```

`D` gives the CID of an object ([01 §2](01-encoding.md#2-hashing)), here of
the definition itself. So:

- **A kind never changes.** Its id is its definition. A record's kind says
  exactly what it was checked against, and anyone can check that a
  definition is the one an id names.
- **A kind belongs to nobody.** A definition isn't signed: whoever has it can
  give it to any relay, and anyone can check it is the kind's by hashing it.
  A kind doesn't depend on any identity, key or record.
- **The same definition is the same kind**, whoever wrote it. Two kinds that
  mean different things differ in their `name`, at least.
- **A change is a new kind.** To fix or extend a kind, its authors publish a
  new definition, which has a new id. Clients that know both query both, and
  parse each by its own definition. Documentation, and which kind replaces
  which, are published apart, in `kind-info` records (§10.2), which can be
  edited.

The core kinds (§5.7) are defined by this specification, which gives their
definitions in full. Relays and clients have them built in.

### 5.2 Definitions

A definition is an object with these members:

| Member | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | string | yes | A short name for people and code: lowercase letters and digits, in words joined by single hyphens, at most 64 characters, as `post` or `encryption-key`. It need not be unique: the id names the kind. |
| `storage` | string | yes | `regular` or `addressable` (§1). |
| `slot` | type | if addressable | What the slot holds (§5.3), for an addressable kind only. It may be `string` (with `min`, `max`, `values` or `pattern`), `identity`, `id`, `address` or `cid`. |
| `fields` | map of types | yes | The body's fields: each field's name and type (§5.3). May be empty. |
| `required` | array of strings | no | The fields every record has. Each is a name in `fields`, once. |
| `closed` | boolean | no | `false` if the body may have members `fields` doesn't name, as an object that isn't closed may (§5.3). `true` by default. |
| `types` | map of types | no | Named types, which `ref` types name, so a type can contain itself. |
| `expires` | string | no | `forbidden`, `optional` (the default) or `required`: whether records of the kind may, or must, have `expires` (§7). |
| `maxLifetime` | integer | no | The most seconds `expires` may be after the record's time. Not with `expires` `forbidden`. |
| `deletable` | boolean | no | `false` if records of the kind can't be deleted (§8). `true` by default. |
| `store` | boolean | no | `false` if relays don't store records of the kind, but only pass them to live subscribers: typing indicators, presence. `true` by default. |
| `scope` | array of strings | no | The kind's scope fields, which signers ask about ([08 §2.3](08-signers.md#23-sign)): names in `fields` of type `string` or `url`, each once, at most 8. |

A definition for a short post, with replies, quotes, mentions, topics and
media, whose fields follow the conventions ([09](09-conventions.md)):

```json
{
  "name": "post",
  "storage": "addressable",
  "slot": { "type": "string" },
  "types": {
    "media": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 128, "pattern": "[a-z]+/[a-zA-Z0-9.+\\-]+" },
        "hash": { "type": "cid" },
        "size": { "type": "integer" },
        "width": { "type": "integer" },
        "height": { "type": "integer" },
        "durationMs": { "type": "integer" },
        "alt": { "type": "string", "max": 4000 },
        "placeholder": { "type": "string", "max": 128 }
      },
      "required": ["url"]
    }
  },
  "fields": {
    "content": { "type": "string", "max": 100000, "index": ["text"] },
    "mentions": { "type": "array", "of": { "type": "identity" }, "max": 256, "unique": true, "index": ["exact"] },
    "topics": { "type": "array", "of": { "type": "string", "max": 64 }, "max": 32, "unique": true, "index": ["exact"] },
    "reply": {
      "type": "object",
      "fields": {
        "author": { "type": "identity", "index": ["exact"] },
        "kind": { "type": "cid", "index": ["exact"] },
        "slot": { "type": "string", "max": 512, "index": ["exact"] },
        "space": { "type": "address", "index": ["exact"] },
        "id": { "type": "id", "index": ["exact"] },
        "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 4, "unique": true }
      },
      "required": ["author", "kind", "id"]
    },
    "root": {
      "type": "object",
      "fields": {
        "author": { "type": "identity", "index": ["exact"] },
        "kind": { "type": "cid", "index": ["exact"] },
        "slot": { "type": "string", "max": 512, "index": ["exact"] },
        "space": { "type": "address", "index": ["exact"] },
        "id": { "type": "id", "index": ["exact"] },
        "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 4, "unique": true }
      },
      "required": ["author", "kind", "id"]
    },
    "quote": {
      "type": "object",
      "fields": {
        "author": { "type": "identity", "index": ["exact"] },
        "kind": { "type": "cid", "index": ["exact"] },
        "slot": { "type": "string", "max": 512, "index": ["exact"] },
        "space": { "type": "address", "index": ["exact"] },
        "id": { "type": "id", "index": ["exact"] },
        "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 4, "unique": true }
      },
      "required": ["author", "kind", "id"]
    },
    "language": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*", "index": ["exact"] },
    "contentWarning": { "type": "string", "max": 1000 },
    "media": { "type": "array", "of": { "type": "ref", "to": "media" }, "max": 20 }
  },
  "required": ["content"]
}
```

An addressable kind says what its slot holds. The common patterns:

| Pattern | Slot type | For |
| --- | --- | --- |
| **One per target** | `identity` or `address`: who or what the record is about (§1.2) | follows, reactions, reposts, reports, so they can't be duplicated and are undone by deletion |
| **One per author** | `string` with `max` `0`: the slot is `""` | profiles, settings, relay lists |
| **Named** | `string`, perhaps with `min` and `max` | articles, lists, documents |
| **New each time** | `string`, made up at random ([09 §4](09-conventions.md#4-storage-references-and-slots)) | posts, comments, chat messages: things there can be many of, each of which can be edited |

### 5.3 Types

A type is an object whose member `type` names it:

| `type` | Holds | Also takes |
| --- | --- | --- |
| `string` | a string | `min`, `max`: its length in characters (Unicode code points); `values`: the only strings allowed; `pattern`: a regular expression the whole string matches (below) |
| `integer` | an integer ([01 §1](01-encoding.md#1-json-and-canonical-form)) | `min`, `max`: its least and greatest values |
| `boolean` | `true` or `false` | |
| `timestamp` | a timestamp ([01 §7](01-encoding.md#7-timestamps)) | |
| `identity` | a well-formed identity ([02 §1](02-identity.md#1-the-identity)) | |
| `id` | a record's id: a well-formed CID ([01 §2](01-encoding.md#2-hashing)) | |
| `address` | a well-formed address, as an `ankh:` URI ([01 §8](01-encoding.md#8-uris)) | |
| `cid` | any well-formed CID, of an object or of other bytes, such as a file ([01 §2](01-encoding.md#2-hashing)) | |
| `key` | a key as a `did:key` ([01 §5](01-encoding.md#5-keys-and-key-cids)), of an algorithm in [01 §4](01-encoding.md#4-algorithms) or of a type this version doesn't support | |
| `url` | an absolute URL, with a scheme, that the [WHATWG URL Standard](https://url.spec.whatwg.org/) can parse | `max`: its length in characters |
| `base64url` | base64url without padding ([01 §3](01-encoding.md#3-binary-values)) | `max`: its length in characters |
| `array` | an array whose elements are all of type `of` | `of` (required); `min`, `max`: how many elements; `unique`: `true` if no two may be equal, by their canonical forms |
| `object` | an object with the members `fields` names, each of its type, and no others unless it isn't closed (below) | `fields` (required); `required`: the members it must have; `closed`: `false` if it may have members `fields` doesn't name |
| `map` | an object whose member names are any member names (§1.1), each holding a value of type `of` | `of` (required); `max`: how many members |
| `ref` | a value of the type `types` names `to` | `to` (required) |
| `union` | a value of one of the types `variants` names (below) | `variants` (required): its variants, by name; `tag`: the member that names a value's variant; `closed`: `false` if, with `tag`, it may hold variants it doesn't name |
| `filter` | a filter on one record: a query's `where` ([05 §2.2](05-relays.md#22-queries)) without `$text`, `$prefix`, subqueries or `meta` paths, which a verifier decides from the record alone, indexed or not (below) | `max`: its size in bytes, in canonical form |

The type of a field, or of an object's member, may also take `index`
(§5.4), and so may a tagged union that is an array's `of`, whose `index` is
its tag's, at a path of its own; no other type does, not an array's or a
map's `of` otherwise, nor a union's variant, nor a named type.

**Values from later versions.** `identity`, `id`, `address`, `cid` and
`key` take the well-formed forms of [01](01-encoding.md) and
[02 §1](02-identity.md#1-the-identity), not only those this version
supports, so that a record can name what a later version adds: a mention of
a `did:web` identity, a reply to a record whose id another hash function
made, a key of another algorithm. Each is compared as a string, as any
other is, and a client that can't follow one shows it as it is, or as
something it can't open. A value that isn't well-formed is invalid.

A type takes no member the table doesn't give it: `max` on a `boolean`, or
`values` on an `integer`, makes the definition invalid. `min` is no greater
than `max`. A `ref`'s `to` names a type in the definition's `types`, which
may itself contain `ref`s to any of them, but not be only a `ref`.

**Objects that aren't closed.** An object is closed: it has no member its
`fields` doesn't name. With `closed` `false`, it may have others, and so may
a body whose definition says `closed` `false` (§5.2). The members it names
keep their types, and `required` holds. A member it doesn't name may hold any
value §1.1 allows, whose member names, all the way down, are member names:
no `null`, no floating point, no `$`, at most 8 levels deep. Such a member has
no type, so nothing indexes it (§5.4), and apps that add members of the
same name to a kind's records needn't agree on what they mean
([09 §1](09-conventions.md#1-names)). A kind that isn't closed lets apps add
to its records without a new kind; one that is closed says what all of its
records hold.

```json
"extra": { "type": "object", "closed": false, "fields": { "source": { "type": "url", "max": 2048 } } }
```

**Unions.** A `union` holds a value of one of its `variants`, named in a
map. With `tag`, it is **tagged**: each variant is an `object`, or a `ref` to
a named `object`, and a value is an object whose member `tag` is a string
naming its variant, checked against that variant as if the tag weren't
there. A variant doesn't name the tag in its `fields`, and the tag is a
member name (§1.1). So a card's attachment is an image or a poll:

```json
"attachment": {
  "type": "union",
  "tag": "variant",
  "index": ["exact"],
  "variants": {
    "image": { "type": "object", "fields": { "url": { "type": "url", "max": 2048, "index": ["exact"] }, "alt": { "type": "string", "max": 4000 } }, "required": ["url"] },
    "poll": { "type": "object", "fields": { "options": { "type": "array", "of": { "type": "string", "max": 100 }, "min": 2, "max": 10 } }, "required": ["options"] }
  }
}
```

and holds `{ "variant": "poll", "options": ["tea", "coffee"] }`. A value
whose tag names no variant is invalid, unless the union says `closed`
`false`: then it holds any members, as an object that isn't closed does, and
later kinds can add variants that readers of this one pass over. Its tag
still holds a member name, as every variant's name is one, and is all of it
that is indexed (§5.4). Each variant is closed or not as it says.

Without `tag`, a union is **untagged**, and its variants hold different JSON
types: at most one string (`string`, `timestamp`, `identity`, `id`,
`address`, `cid`, `key`, `url` or `base64url`), one `integer`, one
`boolean`, one `array` and one object (`object`, `map`, `filter` or a tagged
`union`), each of which may be a `ref` to one. A value's own JSON type says
which variant to check it against, so a price is a number of cents or the
word `free`:

```json
"price": { "type": "union", "variants": { "amount": { "type": "integer", "min": 0 }, "free": { "type": "string", "values": ["free"] } } }
```

No variant of an untagged union is an untagged union, and only a tagged one
takes `closed`. Either way a union has at least one variant, and a value
matches one variant at most, found without trying the others: checking a
union costs what checking that variant does. Variants' names are member
names, for the code that reads them, and only a tag holds them in a record.

**Patterns.** A `pattern` is an I-Regexp
([RFC 9485](https://www.rfc-editor.org/rfc/rfc9485)), the interoperable
subset of regular expressions: no backreferences, no lookaround, no captures,
only whether a string matches. It matches the whole string, as if anchored at
both ends, and `.` matches any character but a line feed or a carriage
return. So `[a-z0-9-]+` allows a lowercase slug, and
`[0-9a-f]{40}` a git commit's hash:

```json
"slug": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }
```

Relays match patterns written by strangers against strings written by
strangers, so:

- A pattern is at most 256 characters (code points). A range quantifier
  (`{n}`, `{n,}`, `{n,m}`) is never nested inside another, and neither a
  range quantifier nor a range in a class runs backwards: `{3,2}` and
  `[z-a]` are errors.
- Written out, a pattern has at most 256 atoms. Count each character or
  character class as 1, a group as the sum of what's in it but at least 1,
  and a quantified atom as its count times the most copies the quantifier
  needs: 1 for `?`, `*` and `+`, `n` for `{n}`, `n + 1` for `{n,}`, and `m`
  for `{n,m}`. So `[a-z]{1,64}` counts 64, `[0-9a-f]{128}` 128, and
  `.{0,256}` the whole budget. This bounds the work each character of a
  string can cost: matching a record's longest string against the costliest
  pattern takes tens of millions of steps, a fraction of a second in a
  compiled automaton. Relays MAY still refuse kinds whose patterns cost them
  too much, with `kind-refused` ([05 §6](05-relays.md#6-kinds)).
- Which characters `\p{…}` categories hold is the Unicode version's the
  implementation has, so relays may disagree about characters assigned
  recently. Patterns that matter SHOULD NOT depend on them.
- Implementations MUST match patterns in time linear in the length of the
  string, with an automaton, as RE2 and Rust's `regex` do, and not with a
  backtracking engine, such as JavaScript's `RegExp` or PCRE, which a pattern
  like `(a+)+b` keeps busy for hours on a string of a few dozen characters.

**Filters.** A `filter` holds a condition on a record, written as a query's
`where` is ([05 §2.2](05-relays.md#22-queries)): conditions on the record's
members and body paths, with the same operators, `$and`, `$or` and `$nor`.
It is decided from one record by itself, so it has no `$text`, `$prefix` or
subqueries ([05 §2.3](05-relays.md#23-joins)), which depend on a relay's
indexes and other records. A condition on a body path is decided from the
body, whether or not the record's kind indexes the path: where a query
leaves an unindexed path unknown, a filter reads it. A filter can't be
indexed, and is the only value whose member names don't follow §1.1. A key
record's `allow` is one ([03 §1.1](03-keys.md#11-limited-keys)).

### 5.4 Indexes

Relays index every member of the envelope but `sig` and `nonce`. In the body they index
only what the kind's definition marks, in the ways it says, so a large record
indexes the few fields that matter and no more. A type's `index` is an array
of **modes**:

| Mode | For | Relays answer |
| --- | --- | --- |
| `exact` | `string`, `integer`, `boolean`, `timestamp`, `identity`, `id`, `address`, `cid`, `key` and `url`, and arrays of them | `$eq`, `$ne`, `$in`, `$nin`, `$all`, ranges, `$exists` ([05 §2.2](05-relays.md#22-queries)) and joins ([05 §2.3](05-relays.md#23-joins)) |
| `text` | `string`, and arrays of them | `$text`: full-text search, over all of a record's `text` paths at once |
| `prefix` | `string`, and arrays of them | `$prefix`: words beginning with what someone has typed, for autocomplete |
| `sort` | one `string`, `integer`, `timestamp`, `identity`, `id`, `address`, `cid`, `key` or `url`, on a path through no array | `sort` on the path ([05 §2.2](05-relays.md#22-queries)) |

`text` keeps an entry for each word, which suits long text. `prefix` keeps one
for each beginning of each word, so it suits short strings: names and titles.
A field can have both. A title indexed `["prefix", "text"]` can be
autocompleted, and its words count in a full-text search alongside the body's
`content`:

```json
{
  "name": "route",
  "storage": "addressable",
  "slot": { "type": "string", "min": 1, "max": 128 },
  "fields": {
    "title": { "type": "string", "max": 200, "index": ["prefix", "text"] },
    "region": { "type": "string", "max": 64, "index": ["exact"] },
    "distanceM": { "type": "integer", "index": ["exact", "sort"] },
    "elevationM": { "type": "array", "of": { "type": "integer" } },
    "content": { "type": "string", "index": ["text"] }
  },
  "required": ["title"]
}
```

Here routes can be found by their distance and sorted by it, the shortest
or longest first, and thousands of elevation samples are stored and served,
but cost the relay's indexes nothing.

`sort` is for one value: a path that can hold several, an array or a field
of the objects in one, has no single place in an order. Booleans aren't
sorted. Records sort by `published` and `updated` whatever their kinds.

1. **Paths.** Each indexed type has a path: the names of the fields and
   members that lead to it, joined by `.`, as in queries. A path goes through
   `object`s and through `array`s, into each element (`media.url`), but not
   through a `map` or a `ref`, whose types can't be indexed, nor into a
   member a definition doesn't name (§5.3), which has no type, nor into a
   variant a union doesn't name. An indexed array
   indexes each of its elements, so a condition on it matches if any element
   matches
   ([05 §2.2](05-relays.md#22-queries)).
2. **Unions.** A path goes through a `union` into each of its variants, as
   if each were the union: a card's `attachment.url` is an image's `url`,
   and a video's, if the union had a video variant with one. A tagged union's `index` is its tag's, as a string, at
   the path to the tag (`attachment.variant`), so queries find records by
   variant, of a variant the union doesn't name too. An untagged union's
   `index` is its value's, in modes every variant allows and never `sort`,
   so a condition on `price` matches a number or `free`; an array of one
   takes `index` itself, in modes every variant allows as an array's
   element, none of them an array, and never `sort`. A path reached through
   several variants is one path: every variant that reaches it indexes it
   in the same modes, or none does, and sorts it as one type. An index is on
   a path, not a variant: relays index the values at it in each variant
   that reaches it. A variant that is a `ref`, or that the union doesn't
   name, reaches no path but its tag, so what it holds is not indexed,
   even where another variant indexes a path of the same name; nor is
   anything at a path a member the definition doesn't name holds.
3. **Limits.** A definition indexes at most 32 paths. In a record, the values
   indexed `exact` or `prefix`, each distinct value at a path counted once,
   number at most 256: these are the entries that cost relays the most. A
   record over that limit is invalid. `text` is bounded by the size of the
   record.
4. **Modes.** Modes are words of lowercase letters. Future documents may define more,
   so a definition may name modes this one doesn't define; a relay that
   doesn't know or support one leaves it out, and says so
   ([05 §2.4](05-relays.md#24-what-relays-index)). A mode appears at most once
   in an `index`.

A query on a body path considers only the records whose kind indexes that path
in the mode its operator needs ([05 §2.2](05-relays.md#22-queries)).

### 5.5 Checking a definition

A definition is **valid** when it follows the **schema of definitions**
below, which describes definitions in the language they describe records in,
checked as a body is checked against its kind's `fields`, `required` and
`types` (§5.6 rule 4), and also:

1. `name` is lowercase letters and digits, in words joined by single hyphens.
2. An addressable kind has `slot`, of a type §5.2 allows; a regular kind
   doesn't.
3. Every type follows §5.3: no member its type doesn't take, `min` no greater
   than `max`, every `ref` naming a type in `types`, every `pattern` an
   I-Regexp within the limits of §5.3, and every `union` with at least one
   variant, of the types §5.3 allows a tagged or an untagged union, and
   `closed` only with `tag`: a tagged union's `tag` is a member name, and
   each variant an `object`, or a `ref` to one, that doesn't name the tag;
   an untagged union's variants hold different JSON types, and none is an
   untagged union.
4. Every name in `required` is in `fields`, and in an object type, in its
   `fields`. Every name in `scope` is a field of type `string` or `url`.
5. `maxLifetime` doesn't appear when `expires` is `forbidden`.
6. Every `index` is on a path that §5.4 reaches, each of its modes is a
   word of lowercase letters, each mode this document defines is on a type it allows,
   a path reached through several variants of a union is indexed one way
   and, if sorted, as one type (§5.4), and the definition indexes at most
   32 paths.

The schema of definitions:

```json
{
  "types": {
    "type": {
      "type": "object",
      "fields": {
        "type": { "type": "string", "values": ["string", "integer", "boolean", "timestamp", "identity", "id", "address", "cid", "key", "url", "base64url", "array", "object", "map", "ref", "union", "filter"] },
        "min": { "type": "integer" },
        "max": { "type": "integer" },
        "values": { "type": "array", "of": { "type": "string", "max": 256 }, "min": 1, "max": 64, "unique": true },
        "of": { "type": "ref", "to": "type" },
        "fields": { "type": "map", "of": { "type": "ref", "to": "type" }, "max": 64 },
        "required": { "type": "array", "of": { "type": "string", "max": 64 }, "max": 64, "unique": true },
        "unique": { "type": "boolean" },
        "to": { "type": "string", "max": 64 },
        "pattern": { "type": "string", "min": 1, "max": 256 },
        "variants": { "type": "map", "of": { "type": "ref", "to": "type" }, "max": 64 },
        "tag": { "type": "string", "max": 64 },
        "closed": { "type": "boolean" },
        "index": { "type": "array", "of": { "type": "string", "min": 1, "max": 32 }, "min": 1, "unique": true }
      },
      "required": ["type"]
    }
  },
  "fields": {
    "name": { "type": "string", "min": 1, "max": 64 },
    "storage": { "type": "string", "values": ["regular", "addressable"] },
    "slot": { "type": "ref", "to": "type" },
    "expires": { "type": "string", "values": ["forbidden", "optional", "required"] },
    "maxLifetime": { "type": "integer", "min": 1 },
    "deletable": { "type": "boolean" },
    "store": { "type": "boolean" },
    "types": { "type": "map", "of": { "type": "ref", "to": "type" }, "max": 64 },
    "fields": { "type": "map", "of": { "type": "ref", "to": "type" }, "max": 64 },
    "required": { "type": "array", "of": { "type": "string", "max": 64 }, "max": 64, "unique": true },
    "closed": { "type": "boolean" },
    "scope": { "type": "array", "of": { "type": "string", "max": 64 }, "max": 8, "unique": true }
  },
  "required": ["name", "storage", "fields"]
}
```

A relay that is given a definition checks it this way, and refuses it if it
is invalid ([05 §6](05-relays.md#6-kinds)).

### 5.6 Checking a record against its kind

A record **follows** its kind's definition when:

1. It is regular or addressable as `storage` says (§1).
2. In an addressable record, the slot holds what `slot` says. Every slot is a
   string of at most 512 characters.
3. `expires` is absent if the definition says `forbidden`, present if it says
   `required`, and, with `maxLifetime`, no more than that many seconds after
   the record's time.
4. The body has every field in `required`, no field not in `fields` unless
   the definition says `closed` `false`, and each field holds a value of its
   type, all the way down: every element of an array, every member of an
   object or a map, the variant of a union. Every member a definition
   doesn't name follows §5.3.
5. Its indexed values are within the limit of §5.4.

### 5.7 Core kinds

The **core kinds** are those relays act on themselves. This specification
defines them, relays and clients have them built in, and nobody needs to
give relays their definitions, which relays serve like any other
([05 §6](05-relays.md#6-kinds)):

| Name | Id | Storage | Defined in | Relays |
| --- | --- | --- | --- | --- |
| `key` | `bafkreifhkooxi4s2lygoss4csjuh7tk2kvnizsc2nx2zxgpvysjebwdad4` | addressable | [03 §1](03-keys.md#1-the-key-record) | check signatures against it, and enforce revocation |
| `deletion` | `bafkreifulrkrour66osyr4wsdqzbv3pzcphqpd26so4ofofnxm4gmhzg4a` | regular | §8 | remove what it names |
| `auth` | `bafkreibjr67kaov5fhj63cqcnpsjaii5granzzbdveprw3bzqhdtgfhr4m` | regular | [05 §4](05-relays.md#4-authentication) | authenticate the request that carries it |
| `space` | `bafkreieskqk7cpznveiqiuezcibgjagl6nb5n2v2ve7gpuuo7vzqiqdg7a` | addressable | [11 §1](11-spaces.md#1-the-space-record) | serve what is in the space only to those who may read it |
| `member` | `bafkreig6vxjynysdxk42y5gv3fmtt5xy3jiqthikpah44t4arztjf6ufky` | addressable | [11 §3](11-spaces.md#3-members) | let the member read, and write as its role allows |
| `removal` | `bafkreigntfwax72ufi4fq77vdmcgizfyokdj5p5qgzkfdesp7zmegbdntm` | regular | [11 §4](11-spaces.md#4-removal) | remove what it names from the space |

Their definitions are in the documents that define them, with the rules
relays follow for each beyond its definition.

## 6. Addresses and versions

This section is about addressable records. A regular record has no address and
no versions: it is named by its id, can't be edited, and is deleted by its id
(§8).

### 6.1 Addresses

An addressable record's **address** is its `author`, `kind` and `slot`, and
its `space` if it is in one ([11 §2](11-spaces.md#2-records-in-a-space)),
written as an `ankh:` URI where one string is needed (§1.2,
[01 §8](01-encoding.md#8-uris)). Records with the
same address are **versions** of one thing, such as an article and its edits.
Two records are at the same address only if all four are equal, a missing
`space` being equal only to another; a slot of `""` is just another value.
So the same author, kind and slot are a different address in each space, and
outside them all.

An address's **current version** is the one with the latest `updated`, and
of those, the one whose `id` sorts first when ids are sorted lexically as
strings. It is what the address says: clients show it, and queries return it
([05 §2.2](05-relays.md#22-queries)). The others are its history. Every store
that has the same versions has the same current one, whatever order they came
in.

A version's `prev` says what its author had seen: the ids of the versions at
the address it replaces, the current one at least. It is optional. A client
that knows the current version SHOULD name it, and one that doesn't, or
doesn't care what that version says, MAY leave `prev` out and publish
anyway. Its
version still replaces the current one if its `updated` is later; `prev`
never decides which version is current. What it does:

- **It shows what was overwritten.** When a version becomes current without
  naming the one it replaced, its author hadn't seen that one, or didn't say
  so, and a relay that stores it tells the client
  ([05 §2.1](05-relays.md#21-publishing-records)). The client can then fetch
  that version and publish another that takes in both sets of changes,
  naming both. How to combine them is up to the kind; for most, the client
  takes each field from the version that changed it, and asks the user when
  both changed the same field differently. A client that doesn't care leaves
  the address as it is: the other version is an old one now, kept as long as
  stores keep history (§6.4).
- **It keeps causes ahead of their effects.** A version's `updated` MUST be
  later than that of every version its `prev` names, so a device whose clock
  is behind can't make an edit that loses to the version it edited. A client
  whose clock is not later sets `updated` to a millisecond after the latest
  of them.
- **It links the history**, so a client showing old versions can say which
  replaced which.

### 6.2 Choosing a slot

Each kind's definition says what its slot holds (§5.2). A client that reuses
a slot by mistake replaces what was there, and the relay says which version
it overwrote (§6.1), so the client can put it back in a later version.

A one-per-target record often needs no body at all: a follow's slot is the
identity followed, and its body is `{}` unless it carries extras such as a
petname.

### 6.3 References to records

A field that refers to a record holds a **reference**, an object that names
it by its parts
([09 §4](09-conventions.md#4-storage-references-and-slots)):

```json
{ "reply": {
    "author": "did:key:uoCQ1CJy…dKsw",
    "kind": "<article>",
    "slot": "why-ankh",
    "id": "bafkreiaaa3…a4",
    "relays": ["https://relay.example.com"] } }
```

| Member | Required | Meaning |
| --- | --- | --- |
| `author` | yes | The record's author, an identity. |
| `kind` | yes | Its kind, so a reader knows what it is before fetching it. |
| `id` | yes | The id of the record the referrer saw: a regular record, or one version of an address. |
| `slot` | if addressable | With it, the reference is to the address (`author`, `kind`, `slot`), and `id` is the version the referrer saw. |
| `space` | if in a space | The space the record is in ([11 §2](11-spaces.md#2-records-in-a-space)), and with `slot`, part of its address. |
| `relays` | no | Up to four relays' base URLs ([05 §1.1](05-relays.md#11-relay-urls)) where the record was found. |

A reference always names the version its author saw, so a reply or a quote
can't be edited into something else after people have answered it: clients
show the version in `id`, or the current one at the address with a note that
it has changed since. Whether the record at `id` is the one the other members
describe is decided when a reader has it; a reference whose parts don't
match it names nothing.

`relays` are hints, not where the record lives: they go stale, and a client
MAY try them and MUST NOT rely on them. Clients find where an identity
publishes from its `relays` record or its name ([07](07-names.md)), and fall
back to hints only when those fail.

A slot is one string, so a one-per-target record about a record (§5.2) puts
its address there. Every kind such records are about is addressable.

### 6.4 Rules for storing versions

Whoever stores records (relays, and clients with a local store) keeps versions
consistent:

1. A version is accepted unless the address is deleted for it (§8), whether
   or not it has `prev`, and whether or not the store has the versions `prev`
   names.
2. Of the versions its `prev` names that the store has, each MUST be at the
   same address, have an `updated` earlier than this version's, and have a
   `published` no earlier than this version's. A version that breaks any of
   these is refused with `invalid`. The versions it names that the store
   doesn't have don't matter: they may have been sent elsewhere, or dropped.
3. A version SHOULD keep the `published` of the version it replaces, or the
   earliest among them, so that every version of an address has the
   `published` of its first (§6.5). A client that doesn't know the current
   version, and leaves out `prev`, keeps the `published` it had, if it had
   one.
4. A version of a key record whose `updated` is later than that of a version
   with a revocation, which the store has, is accepted only if it keeps the
   revocation ([03 §4](03-keys.md#4-changing-and-revoking-keys)); relays refuse
   one that doesn't with `invalid`.
5. Old versions MAY be kept. They are ordinary records and can be fetched like
   any other, which gives edit history. Stores decide for themselves how long
   to keep them, as they do for any record, but SHOULD keep every version of
   a key record, since a key's state comes from all of them
   ([03 §3](03-keys.md#3-a-keys-state)).

So any store can be given any versions of an address, in any order, without
the ones before them, and stores that are given the same versions agree on
its current version.

### 6.5 Order

When records are listed by time, every record is placed by `published`, and
an address by its current version's. Versions of an address keep the
`published` of the first (§6.4), so an edit doesn't move an old article to
the top of a feed. `updated` says when it was last edited.

## 7. Expiration

A record with `expires` is valid until that time and no longer. Stores SHOULD
delete it then, and MUST NOT serve it afterwards. Relays MAY skip storing a
record that expires within a minute of arriving and only pass it to live
subscribers. Because `expires` is signed, nobody can make a short-lived record
permanent.

A kind whose definition says `store` is `false` is never stored at all:
relays validate its records and pass them to live subscribers
([05 §2.5](05-relays.md#25-subscriptions)), and queries never return them.
That is how typing indicators and presence work.

A kind's definition can forbid `expires`, require it, and bound how far off
it is (§5.2).

## 8. Deletion

Deletion is the kind authors use to remove their own records, and relays act
on it, as they act on moderators' removals in a space
([11 §4](11-spaces.md#4-removal)).

A **deletion** is a regular record of the core kind `deletion`, whose body
lists in `ids` and `addresses` the records and addresses of the same author to
delete:

```json
{
  "kind": "<deletion>",
  "published": "2026-12-08T10:00:00.000Z",
  "body": {
    "ids": ["bafkreibbb2…e4"],
    "addresses": ["ankh:did:key:uoCQVf6g…tppw/<article>/why-ankh"],
    "content": "Posted by mistake."
  },
  …
}
```

Its definition:

```json
{
  "name": "deletion",
  "storage": "regular",
  "deletable": false,
  "fields": {
    "ids": { "type": "array", "of": { "type": "id" }, "min": 1, "max": 256, "unique": true, "index": ["exact"] },
    "addresses": { "type": "array", "of": { "type": "address" }, "min": 1, "max": 256, "unique": true, "index": ["exact"] },
    "content": { "type": "string" }
  }
}
```

- `ids` names regular records, and `addresses` addressable records, which
  deletes every version at each. A deletion names at least one: one that
  has neither is invalid. Both are indexed, so the limit on indexed values
  (§5.4) bounds them together. An id that names a version of an addressable
  record deletes nothing.
- Each address's author MUST equal the deletion's own `author`, its kind
  MUST be deletable (§5.2), and it MUST be in the deletion's own space, or
  outside every space if the deletion has no `space`
  ([11 §2](11-spaces.md#2-records-in-a-space)): a deletion that names any
  other address is invalid; until the verifier has the definition of an address's kind, the
  deletion is unresolved (§2). An id names a record the store may not have,
  so for ids these rules apply when the store has the record, or when it
  arrives: a deletion never removes another author's record, a record of
  a kind that isn't deletable, or a record in another space. Deletions are final, and key records and
  definitions, which aren't deletable either, are what verifiers need to
  check other records.
- A store holding a valid deletion removes the records it names by id, and
  every version at each address it names whose `published` is not later than
  the deletion's `published`. It keeps the deletion as a tombstone, and
  refuses those records if they come again, with `deleted`.
- So it goes by when the address was first published, not when a version was
  made: an edit of what was deleted keeps its `published` (§6.4), and is
  refused however late it was made, by a device that hadn't seen the
  deletion. A version whose `published` is later than the deletion's starts
  the address again.
- `content` MAY give a reason.

Relays SHOULD keep deletions indefinitely and pass them on to other relays,
so deleted records don't come back from somewhere else.

## 9. Nostr's kinds and tags

Ankh carries over the meaning that NIPs give Nostr's kinds and tags, with
these changes:

- Kinds get definitions, and with them names. The ones in common use map as
  follows; others get definitions as they're ported.

  | Nostr | Ankh kind | Storage, slot |
  | --- | --- | --- |
  | `0` profile | `profile` (§10.1) | addressable, `""` |
  | `1` note | `post` | addressable, a random slot |
  | `3` follow list | `follow`, one record per followed identity | addressable, the identity followed |
  | `5` deletion | `deletion` (§8) | regular |
  | `6`, `16` repost | `repost` | addressable, the record reposted |
  | `7` reaction | `reaction` | addressable, the record reacted to |
  | `14` chat message | `chat` | addressable, a random slot |
  | `1111` comment | `comment` | addressable, a random slot |
  | `1984` report | `report` of a record, and `identity-report` of an identity | addressable, the address or the identity reported |
  | `10002` relay list | `relays` | addressable, `""` |
  | `22242` relay auth | `auth` ([05 §4](05-relays.md#4-authentication)) | regular |
  | `30023` long-form article | `article` | addressable, its `d` tag |

- **Tags become body fields named for what they mean**, and `content` becomes
  the body's `content` field. A NIP's `p` mentions become a `mentions` array
  of identities, `t` tags a `topics` array, `e` tags with `root` and `reply`
  markers become `root` and `reply` fields, which hold references (§6.3),
  `a` tags become `ankh:` addresses (§1.2), and tags with several values
  become objects (`imeta` becomes an
  object with `url`, `alt`, `dim` and so on). Each kind's definition names its
  fields.
- Single-letter tags, which Nostr relays index, become fields the kind's
  definition indexes (§5.4), usually `exact`. Text Nostr relays search, such
  as `content` and `title`, is indexed `text`.
- Wherever a NIP puts a public key, Ankh puts an identity.
- A NIP's `d` tag becomes the slot.
- Relay hints stay only in references, as `relays` (§6.3), and only as
  hints: they go stale once signed. Clients find where an identity publishes
  from its `relays` record or its name ([07](07-names.md)).
- These NIPs don't apply, because Ankh replaces them: NIP-04 and NIP-44
  encryption ([06](06-encryption.md) replaces them), NIP-09 deletion (§8), NIP-16 and NIP-33 replaceable events
  (§6), NIP-40 expiration (§7), NIP-26 delegation, and NIP-05 (replaced by
  [07](07-names.md)). NIP-46 remote signing is a protocol over channels
  ([08 §8](08-signers.md#8-remote-signers)), and NIP-47 wallets and other
  kinds for requests and responses would be too ([10](10-channels.md)).
  NIP-29's relay-based groups are spaces ([11](11-spaces.md)), which any
  relay can hold.

## 10. Kinds this specification defines

| Name | Id | Storage, slot | Defined in |
| --- | --- | --- | --- |
| `key` | `bafkreifhkooxi4s2lygoss4csjuh7tk2kvnizsc2nx2zxgpvysjebwdad4` | addressable, the key CID of the key it issues, or the CID of its `allow` and key | [03 §1](03-keys.md#1-the-key-record) |
| `deletion` | `bafkreifulrkrour66osyr4wsdqzbv3pzcphqpd26so4ofofnxm4gmhzg4a` | regular | §8 |
| `auth` | `bafkreibjr67kaov5fhj63cqcnpsjaii5granzzbdveprw3bzqhdtgfhr4m` | regular | [05 §4](05-relays.md#4-authentication) |
| `space` | `bafkreieskqk7cpznveiqiuezcibgjagl6nb5n2v2ve7gpuuo7vzqiqdg7a` | addressable, the owner's choice | [11 §1](11-spaces.md#1-the-space-record) |
| `member` | `bafkreig6vxjynysdxk42y5gv3fmtt5xy3jiqthikpah44t4arztjf6ufky` | addressable, the member's identity | [11 §3](11-spaces.md#3-members) |
| `removal` | `bafkreigntfwax72ufi4fq77vdmcgizfyokdj5p5qgzkfdesp7zmegbdntm` | regular | [11 §4](11-spaces.md#4-removal) |
| `profile` | `bafkreiapujdtzhpao7fmoqlc2ouhjhbls6bj2qogho3xx7lybwcm64yqqa` | addressable, `""` | §10.1 |
| `kind-info` | `bafkreifhq2fikndnmxuvuan7cwj2dbnlmjgpf2sxdh2knno7ncqy6qjiy4` | addressable, the kind it describes | §10.2 |
| `encryption-key` | `bafkreifqjnbbnsg6dbzc3iiko5lht4ecxyb5chou2xvuxuzfwbwtij3opi` | addressable, `""` | [06 §2](06-encryption.md#2-encryption-keys) |
| `channel-message` | `bafkreigazdvbr7yqgxeis4jdniueocfwe4yod46wofgiq7liybykelkjli` | regular | [10 §2](10-channels.md#2-the-channel-message-kind) |

The first six are core (§5.7). The others are ordinary kinds, which relays
know only once someone gives them their definitions; clients that use them
carry their definitions and give them to relays that don't have them
([05 §6](05-relays.md#6-kinds)). The [test vectors](../ref/vectors/) hold
each definition with its id.

### 10.1 Profiles

A **profile** describes its author. It is addressable, its slot is `""`, and
its fields are in the body, with the author's bio, as plain text, in
`content`:

```json
{
  "kind": "<profile>",
  "slot": "",
  "body": {
    "name": "Alice",
    "avatar": { "url": "https://example.com/alice.jpg", "type": "image/jpeg", "width": 400, "height": 400, "alt": "Alice, smiling" },
    "banner": { "url": "https://example.com/banner.jpg", "type": "image/jpeg", "width": 1500, "height": 500 },
    "links": ["https://alice.example", "https://blog.alice.example"],
    "nameAddress": "alice@example.com",
    "lightning": "alice@getalby.com",
    "content": "Post-quantum nerd. Building Ankh."
  },
  …
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `name` | string | The name to show |
| `avatar` | media ([09 §3](09-conventions.md#3-media)) | A square picture of the author |
| `banner` | media | A wide header image |
| `links` | array of urls | Websites, in the order to show them |
| `nameAddress` | string | A name the author claims ([07](07-names.md)) |
| `lightning` | string | A Lightning address for payments, as `user@domain` |
| `bot` | boolean | `true` if the account is automated |
| `content` | string | The bio |

Its fields follow the conventions ([09](09-conventions.md)), and its
definition indexes what people are found by: the start of their name or name
address, and the words of names and bios:

```json
{
  "name": "profile",
  "storage": "addressable",
  "slot": { "type": "string", "max": 0 },
  "types": {
    "media": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 128, "pattern": "[a-z]+/[a-zA-Z0-9.+\\-]+" },
        "hash": { "type": "cid" },
        "size": { "type": "integer" },
        "width": { "type": "integer" },
        "height": { "type": "integer" },
        "durationMs": { "type": "integer" },
        "alt": { "type": "string", "max": 4000 },
        "placeholder": { "type": "string", "max": 128 }
      },
      "required": ["url"]
    }
  },
  "fields": {
    "name": { "type": "string", "max": 256, "index": ["prefix", "text"] },
    "avatar": { "type": "ref", "to": "media" },
    "banner": { "type": "ref", "to": "media" },
    "links": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 16 },
    "nameAddress": { "type": "string", "max": 256, "index": ["prefix"] },
    "lightning": { "type": "string", "max": 256, "pattern": "[a-z0-9._+\\-]+@[a-z0-9\\-]+(\\.[a-z0-9\\-]+)+" },
    "bot": { "type": "boolean" },
    "content": { "type": "string", "max": 10000, "index": ["text"] }
  }
}
```

A profile with a field the definition doesn't name is invalid. More fields
come with a new kind of profile.

### 10.2 Kind information

A definition holds only what relays check, so that it never has to change.
What people need to know about a kind (what it's for, how to show it, what
its fields mean, and which kinds replace it) is published apart, in
**`kind-info`** records, which can be edited. Their slot is the id of the kind
they describe, so each author has one for each kind:

```json
{
  "kind": "<kind-info>",
  "slot": "<post>",
  "body": {
    "title": "Post",
    "summary": "A short public post.",
    "content": "# Post\n\nA post is a short public text. Clients show `content` as plain text, with links…",
    "fields": {
      "content": "The text of the post. Plain text; URLs become links.",
      "mentions": "Identities the post names, which are notified.",
      "reply": "The post this one answers."
    },
    "status": "active",
    "replaces": ["bafkreibe6f…44"],
    "fallback": "content",
    "links": ["https://example.com/kinds/post"]
  },
  …
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `title` | string | The kind's name for people |
| `summary` | string | A sentence about what it's for |
| `content` | string | Documentation, in Markdown |
| `fields` | map of strings | What each body field means |
| `status` | string | `active`, or `deprecated` when it shouldn't be used for new records |
| `replaces` | array of CIDs | Kinds this one takes the place of |
| `replacedBy` | array of CIDs | Kinds that take this one's place |
| `fallback` | string | The body field to show, as text, by a client that doesn't know the kind |
| `icon` | media ([09 §3](09-conventions.md#3-media)) | An icon for the kind |
| `links` | array of urls | Where to read more, or find the source |

```json
{
  "name": "kind-info",
  "storage": "addressable",
  "slot": { "type": "cid" },
  "types": {
    "media": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 128, "pattern": "[a-z]+/[a-zA-Z0-9.+\\-]+" },
        "hash": { "type": "cid" },
        "size": { "type": "integer" },
        "width": { "type": "integer" },
        "height": { "type": "integer" },
        "durationMs": { "type": "integer" },
        "alt": { "type": "string", "max": 4000 },
        "placeholder": { "type": "string", "max": 128 }
      },
      "required": ["url"]
    }
  },
  "fields": {
    "title": { "type": "string", "max": 128, "index": ["prefix", "text"] },
    "summary": { "type": "string", "max": 1000, "index": ["text"] },
    "content": { "type": "string", "index": ["text"] },
    "fields": { "type": "map", "of": { "type": "string" } },
    "status": { "type": "string", "values": ["active", "deprecated"], "index": ["exact"] },
    "replaces": { "type": "array", "of": { "type": "cid" }, "unique": true, "index": ["exact"] },
    "replacedBy": { "type": "array", "of": { "type": "cid" }, "unique": true, "index": ["exact"] },
    "fallback": { "type": "string", "max": 64 },
    "icon": { "type": "ref", "to": "media" },
    "links": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 16 }
  }
}
```

Anyone can publish `kind-info` for any kind, so a kind can have several,
which may disagree. Clients choose whose to believe: the authors of the
kinds they already use, the people the user follows, or their own
developers'. A definition can't name the kinds that replace it, since it
never changes; `replacedBy` can, once they exist. A client that finds a
record of a kind it doesn't know can look for its `kind-info` to show its
`title` and `fallback` field, rather than nothing.

Definitions aren't records, so queries don't find them. Kinds are found by
their `kind-info`: by title, `{"where": {"kind": <kind-info>, "body.title":
{"$prefix": "Post"}}}`, or by text with `$text`. The slot of each record
found is a kind, whose definition is at `/kinds/<kind>` on the relay
([05 §6](05-relays.md#6-kinds)).

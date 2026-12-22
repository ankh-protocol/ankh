# 04 Records

**TL;DR:** A record is a signed JSON object. Its kind is the CID of a
definition: a schema for its body and indexes. Records are regular (fixed)
or addressable (editable).

## 1. Format

| Member | Type | Regular | Addressable | Description |
| --- | --- | --- | --- | --- |
| `id` | CID | required | required | `D(record; id, sig)` |
| `author` | identity | required | required | A DID ([02 §1](02-identity.md#1-the-identity)) |
| `key` | CID or key | required | required | The issuing key record's slot: a key CID, or for a limited key the CID of its `allow` and key ([03 §1](03-keys.md#1-the-key-record)); the root `did:key` in key records only |
| `kind` | CID | required | required | CID of the definition (§3) |
| `published` | timestamp | required | required | First publication, kept across versions (§4.4) ([01 §7](01-encoding.md#7-timestamps)) |
| `updated` | timestamp | not allowed | required | This version; ≥ `published` |
| `slot` | string | not allowed | required | Instance of the kind; ≤ 512 chars, may be `""` |
| `space` | address | optional | optional | Its space ([11](11-spaces.md)) |
| `prev` | array of CIDs | not allowed | optional | Versions replaced (§4.1); 1–16, unique |
| `expires` | timestamp | optional | optional | End of validity (§5); after the record's time |
| `nonce` | integer | optional | optional | Proof of work (§1.3) |
| `body` | object | required | required | Content (§1.1); may be `{}` |
| `sig` | base64url | required | required | Over `id`, context `ankh/v1/record` ([01 §6](01-encoding.md#6-signatures)) |

- A record's **time** is `updated` if addressable, else `published`.
- **Members are closed.** Relays refuse unknown ones
  ([05 §5](05-relays.md#5-relay-information)). `meta` is reserved for
  queries ([05 §2.2](05-relays.md#22-queries)); a record with it is invalid.
- Regular kinds are for records that must never change
  ([09 §4](09-conventions.md#4-storage-references-and-slots)).

```json
{
  "id": "bafkreibbb2…e4",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "kind": "<reply>",
  "published": "2026-12-06T22:33:20.123Z",
  "updated": "2026-12-06T22:33:20.123Z",
  "slot": "p6yqcueapkm3x",
  "body": {
    "content": "Falcon signatures are 666 bytes. Worth it.",
    "topics": ["quantum"],
    "reply": { "author": "did:key:uoCQ1CJy…dKsw", "kind": "<post>", "slot": "nhtbebcwhozq4", "id": "bafkreiaaa3…a4" },
    "root": { "author": "did:key:uoCQ1CJy…dKsw", "kind": "<post>", "slot": "nhtbebcwhozq4", "id": "bafkreiaaa3…a4" }
  },
  "sig": "…666 bytes…"
}
```

`<reply>` and `<post>` stand for the kinds' ids (§7).

### 1.1 The body

1. Values: strings, integers, booleans, objects, arrays. No `null` or floats
   ([01 §1](01-encoding.md#1-json-and-canonical-form)).
2. **Member names are camelCase:** 1–64 chars, a lowercase letter then
   letters and digits. Except inside a `filter` (§3.3).
3. Only what the definition allows (§3.6).
4. ≤ 8 levels deep, counting the body ([01 §9](01-encoding.md#9-limits)).
   Size limits are per relay.

### 1.2 References

| Refers to | Written as |
| --- | --- |
| An identity | its DID |
| A record | a reference (§4.3) |
| An address | an `ankh:` URI ([01 §8](01-encoding.md#8-uris)) |
| The web | an absolute URL |

Values compare as strings ([05 §2.3](05-relays.md#23-joins)).

### 1.3 Proof of work

**Work** is the number of leading zero bits of the id's SHA-256 digest
([01 §2](01-encoding.md#2-hashing)). Clients vary `nonce` (`0` to
`2^53 - 1`) before signing.

- It isn't validity. Relays may demand some, refusing less with
  `work-required` ([05 §1.6](05-relays.md#16-errors)).
- Each version needs its own work. Relays refuse future-dated records.
- `nonce` sorts after `author`, `body`, `expires`, `key` and `kind`, so the
  hash of that prefix can be reused.
- Query it as `meta.work`:

```json
{ "where": { "kind": "<post>", "meta.work": { "$gte": 16 } } }
```

## 2. Validation

A record is **valid** when:

1. It is well formed (§1) and `id` is correct.
2. Its definition is valid (§3.5) and it follows it (§3.6).
3. `sig` verifies with the key `key` names: in a key record, the root (only
   key records may name it); otherwise the key from `author`'s valid key
   record at slot `key`, whose `allow`, if any, the record MUST match
   ([03 §1.1](03-keys.md#11-limited-keys)).
4. The kinds relays act on follow their rules (§3.7); spaces follow
   [11 §2](11-spaces.md#2-records-in-a-space).

| State | When | Handling |
| --- | --- | --- |
| **unresolved** | key record or definition missing | fetch it ([05 §3](05-relays.md#3-keys), [05 §6](05-relays.md#6-kinds)) |
| **unsupported** | `id`, `kind`, `key` or a `prev` is a CID of an unsupported type; `author` or the space owner an unsupported identity; `space` of an unsupported kind; or `key` an unsupported key type | relays refuse with `unsupported` ([05 §2.1](05-relays.md#21-publishing-records)) |
| **invalid** | malformed | refuse |

Body values never make a record unsupported. Records signed by a revoked key
stay valid ([03 §5](03-keys.md#5-what-relays-and-clients-do)).

Everything points at `author`, never at keys: any unlimited key can edit or
delete anything its identity published.

## 3. Kinds

Relays serve and accept definitions at `/kinds/<kind>`
([05 §6](05-relays.md#6-kinds)).

### 3.1 Kind ids

```
kind = D(definition)
```

**A kind never changes**; a change is a new kind. Definitions aren't signed
and belong to nobody. Docs go in `kind-info` (§7.2).

### 3.2 Definitions

| Member | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | string | yes | Hyphenated lowercase words, ≤ 64 chars |
| `storage` | string | yes | `regular` or `addressable` |
| `slot` | type | if addressable | `string`, `identity`, `id`, `address` or `cid` |
| `fields` | map of types | yes | Body fields |
| `required` | array of strings | no | Required fields |
| `closed` | boolean | no | `false` allows unnamed members; default `true` |
| `types` | map of types | no | Named types for `ref` |
| `expires` | string | no | `forbidden`, `optional` (default), `required` |
| `maxLifetime` | integer | no | Max seconds to `expires` |
| `deletable` | boolean | no | Default `true` (§6) |
| `store` | boolean | no | `false`: live only (§5); default `true` |
| `scope` | array of strings | no | ≤ 8 `string`/`url` fields for signers ([08 §2.3](08-signers.md#23-sign)) |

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

| Slot pattern | Slot type | For |
| --- | --- | --- |
| One per target | `identity` or `address` | follows, reactions |
| One per author | `string`, `max` `0` | profiles, settings |
| Named | `string` | articles, lists |
| New each time | random `string` | posts, messages |

### 3.3 Types

| `type` | Holds | Also takes |
| --- | --- | --- |
| `string` | a string | `min`, `max` (code points), `values`, `pattern` |
| `integer` | an integer | `min`, `max` |
| `boolean` | a boolean | |
| `timestamp` | a timestamp ([01 §7](01-encoding.md#7-timestamps)) | |
| `identity` | an identity | |
| `id` | a record id | |
| `address` | an `ankh:` URI | |
| `cid` | any CID | |
| `key` | a `did:key` | |
| `url` | an absolute [WHATWG](https://url.spec.whatwg.org/) URL | `max` |
| `base64url` | unpadded base64url | `max` |
| `array` | elements of `of` | `of`*, `min`, `max`, `unique` |
| `object` | members `fields` names | `fields`*, `required`, `closed` |
| `map` | any member names, values of `of` | `of`*, `max` |
| `ref` | the named type `to` | `to`* |
| `union` | one of `variants` | `variants`*, `tag`, `closed` |
| `filter` | a `where` without `$text`, `$prefix`, subqueries or `meta` | `max` (bytes) |

\* required.

- A type takes nothing else. `min` ≤ `max`. `ref`s resolve in `types`; a
  named type isn't only a `ref`.
- `index` (§3.4) goes only on a field's or member's type, or a tagged union
  that is an array's `of`.
- `identity`, `id`, `address`, `cid` and `key` accept any **well-formed**
  value, supported or not.

**Unclosed objects** (`closed` `false`) may hold unnamed members, which
follow §1.1 and are never indexed.

**Tagged unions** have a `tag`. Each variant is an `object` (or `ref` to
one) not naming the tag; the tag member names the variant:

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

holds `{ "variant": "poll", "options": ["tea", "coffee"] }`. An unknown tag
is invalid unless `closed` is `false`; then only the tag is indexed.
Variant names and tags are member names (§1.1).

**Untagged unions** pick the variant by JSON type, so variants have distinct
ones: one string type (`string`, `timestamp`, `identity`, `id`,
`address`, `cid`, `key`, `url`, `base64url`), one `integer`, one
`boolean`, one `array`, one object type (`object`, `map`, `filter`, tagged
`union`). No untagged union inside another.

```json
"price": { "type": "union", "variants": { "amount": { "type": "integer", "min": 0 }, "free": { "type": "string", "values": ["free"] } } }
```

**Patterns** are I-Regexps ([RFC 9485](https://www.rfc-editor.org/rfc/rfc9485))
matching the whole string; `.` excludes LF and CR. Examples: `[a-z0-9-]+`,
`[0-9a-f]{40}`, `[a-z0-9]+(-[a-z0-9]+)*`.

- ≤ 256 code points. No nested range quantifiers. `{3,2}` and `[z-a]` are
  errors.
- ≤ 256 atoms, counting a quantified atom by its maximum (`n + 1` for
  `{n,}`, 1 for `?`, `*`, `+`): `[a-z]{1,64}` is 64, `[0-9a-f]{128}` 128.
- **Match in linear time** with an automaton (RE2), MUST NOT backtrack.
- Relays MAY refuse costly patterns with `kind-refused`
  ([05 §6](05-relays.md#6-kinds)).

**Filters** are decided from the record alone, indexed or not. Example: a
key record's `allow` ([03 §1.1](03-keys.md#11-limited-keys)).

### 3.4 Indexes

Relays index every envelope member but `sig` and `nonce`, and in the body
only what `index` marks:

| Mode | For | Relays answer |
| --- | --- | --- |
| `exact` | `string`, `integer`, `boolean`, `timestamp`, `identity`, `id`, `address`, `cid`, `key`, `url`, and arrays of them | `$eq`, `$ne`, `$in`, `$nin`, `$all`, ranges, `$exists`, joins ([05 §2.2](05-relays.md#22-queries)) |
| `text` | strings, and arrays of them | `$text` |
| `prefix` | strings, and arrays of them | `$prefix` |
| `sort` | one `exact` type but `boolean`, on a path through no array | `sort` |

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

1. **Paths** join names with `.`, through objects and array elements
   (`media.url`), never through `map`, `ref` or unnamed members.
2. **Unions:** paths enter every variant. A tagged union's `index` is its
   tag's (`attachment.variant`). An untagged union's is its value's, in modes
   all variants but its object allow, never `sort`; an object there is no
   value, but `$exists` sees it, and its members index themselves. A path
   reached via several variants is indexed and sorted one way.
3. **Limits:** ≤ 32 indexed paths per definition; ≤ 256 distinct `exact` or
   `prefix` values per record, or it's invalid.
4. **Unknown modes** are allowed and skipped
   ([05 §2.4](05-relays.md#24-what-relays-index)).

### 3.5 Checking a definition

Valid when it passes this schema (as a body would) and §3.2–§3.4's rules:
`name` is hyphenated lowercase words, `slot` is present only if
addressable, `required` and `scope` name real fields, and no `maxLifetime`
with `expires` `forbidden`.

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

### 3.6 Checking a record against its kind

It matches `storage`, `slot`, `expires`/`maxLifetime`, `required`,
`closed`, every type all the way down, and §3.4's limits.

### 3.7 Kinds relays act on

Relays enforce rules for five of the kinds §7 lists, beyond their
definitions:

| Name | Relays |
| --- | --- |
| `key` | check signatures, enforce revocation |
| `deletion` | remove what it names (§6) |
| `auth` | authenticate the request ([05 §4](05-relays.md#4-authentication)) |
| `space` | restrict reads to members ([11 §1](11-spaces.md#1-the-space-record)) |
| `member` | grant access ([11 §3](11-spaces.md#3-members)) |

Ids are in §7.

## 4. Addresses and versions

### 4.1 Addresses

**Address** = `author` + `kind` + `slot` (+ `space`), as an `ankh:` URI.
Records at one address are versions.

**The current version** has the latest `updated`; ties go to the lowest
`id`. Queries return it ([05 §2.2](05-relays.md#22-queries)).

`prev` is optional and never picks the current version:

- Relays report a version that replaced one it didn't name
  ([05 §2.1](05-relays.md#21-publishing-records)).
- `updated` MUST be later than every version `prev` names (if the clock
  isn't, use the latest plus 1 ms).

### 4.2 Choosing a slot

Reusing a slot replaces what's there (§3.2).

### 4.3 References to records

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
| `author` | yes | Author |
| `kind` | yes | Kind |
| `id` | yes | The version seen |
| `slot` | if addressable | Makes it an address |
| `space` | if in a space | Part of the address |
| `relays` | no | ≤ 4 hint URLs ([05 §1.1](05-relays.md#11-relay-urls)) |

A reference whose parts don't match `id`'s record names nothing. Clients
MUST NOT rely on `relays`.

### 4.4 Rules for storing versions

1. Accept any version unless deleted (§6), with or without `prev`.
2. Each `prev` version the store has MUST share the address, have an
   earlier `updated`, and a `published` no earlier. Else `invalid`.
3. Keep `published` from the version replaced (SHOULD).
4. A later key-record version MUST keep a stored revocation, else `invalid`
   ([03 §4](03-keys.md#4-changing-and-revoking-keys)).
5. Old versions MAY be kept; key records' SHOULD be
   ([03 §3](03-keys.md#3-a-keys-state)).

### 4.5 Order

Sort by `published`, so edits don't bump records.

## 5. Expiration

- After `expires`, the record is invalid and stores MUST NOT serve it.
- Relays MAY only pass on records expiring within a minute.
- Kinds with `store` `false` are only passed to live subscribers
  ([05 §2.5](05-relays.md#25-subscriptions)).

## 6. Deletion

A **deletion** lists the author's own regular records in `ids` and
addresses in `addresses`; in a space, the owner's and moderators' may name
anyone's ([11 §4](11-spaces.md#4-removal)):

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

- At least one of `ids`, `addresses`. An id of an addressable version
  deletes nothing.
- Each address MUST be the author's (or in a space, anyone's: 11 §4), of a
  deletable kind, in the deletion's space (or none); else invalid. Ids
  follow the same rules once the record is known.
- **Stores remove** named ids and every version at each address with
  `published` ≤ the deletion's, keep the deletion as a tombstone, and refuse
  them again with `deleted`. A later `published` starts the address over.
- Relays SHOULD keep deletions forever and pass them on.

## 7. Kinds this specification defines

| Name | Id | Storage, slot | Defined in |
| --- | --- | --- | --- |
| `key` | `bafkreifhkooxi4s2lygoss4csjuh7tk2kvnizsc2nx2zxgpvysjebwdad4` | addressable, the key CID of the key it issues, or the CID of its `allow` and key | [03 §1](03-keys.md#1-the-key-record) |
| `deletion` | `bafkreifulrkrour66osyr4wsdqzbv3pzcphqpd26so4ofofnxm4gmhzg4a` | regular | §6 |
| `auth` | `bafkreibjr67kaov5fhj63cqcnpsjaii5granzzbdveprw3bzqhdtgfhr4m` | regular | [05 §4](05-relays.md#4-authentication) |
| `space` | `bafkreie4whvkweh7dzqh6zvjl4gbrysgz3vwbevz46s5enms2mqk4qyyfi` | addressable, the owner's choice | [11 §1](11-spaces.md#1-the-space-record) |
| `member` | `bafkreig6vxjynysdxk42y5gv3fmtt5xy3jiqthikpah44t4arztjf6ufky` | addressable, the member's identity | [11 §3](11-spaces.md#3-members) |
| `profile` | `bafkreiapujdtzhpao7fmoqlc2ouhjhbls6bj2qogho3xx7lybwcm64yqqa` | addressable, `""` | §7.1 |
| `kind-info` | `bafkreifhq2fikndnmxuvuan7cwj2dbnlmjgpf2sxdh2knno7ncqy6qjiy4` | addressable, the kind it describes | §7.2 |
| `encryption-key` | `bafkreifqjnbbnsg6dbzc3iiko5lht4ecxyb5chou2xvuxuzfwbwtij3opi` | addressable, `""` | [06 §1](06-encryption.md#1-encryption-keys) |
| `channel-message` | `bafkreigazdvbr7yqgxeis4jdniueocfwe4yod46wofgiq7liybykelkjli` | regular | [10 §2](10-channels.md#2-the-channel-message-kind) |
| `post` | `bafkreia7pxqg7vaterspd3rimsd5fn7aibesn3krfrjubn52sfg2q23ffe` | addressable, random | §7.3 |
| `reply` | `bafkreif5izvkbul5aqypwze2y5coclmruq45hmyloh2trrs76jomy3xvuy` | addressable, random | §7.3 |

Relays SHOULD ship with all of them
([05 §6](05-relays.md#6-kinds)), and act on the first five (§3.7). The
[test vectors](../ref/vectors/) hold each definition.

### 7.1 Profiles

Slot `""`; bio in `content`. Fields: `name`, `avatar` and `banner` (media,
[09 §3](09-conventions.md#3-media)), `links`, `nameAddress`
([07](07-names.md)), `lightning`, `bot`.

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

### 7.2 Kind information

Docs for a kind, slot = the kind's id. `fallback` names the body field to
show for unknown kinds; `replacedBy` names successors. Anyone may publish
one. Find kinds by searching them:
`{"where": {"kind": <kind-info>, "body.title": {"$prefix": "Post"}}}`.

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

### 7.3 Posts and replies

A **post** starts a thread and answers nothing: §3.2 defines it, with no
`reply` or `root`. A **reply** answers one thing, a record of any kind or
something outside Ankh, and adds two fields to a post's:

- `reply`, what it answers, and `root`, the first of its thread, both
  required. A reply to the first names it as both
  ([09 §2](09-conventions.md#2-common-fields)).
- Each is a reference (§4.3), or for what isn't a record, its URL or URI:
  a web page (`https://…`), a book (`urn:isbn:…`), a place (`geo:…`). A
  record is named by a reference, never its `ankh:` URI.
- `{"body.root": <url>}` finds a page's thread, `{"body.root.id": <id>}` a
  record's (§3.4).

```json
{
  "name": "reply",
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
      "type": "union",
      "index": ["exact"],
      "variants": {
        "record": {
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
        "external": { "type": "url", "max": 2048 }
      }
    },
    "root": {
      "type": "union",
      "index": ["exact"],
      "variants": {
        "record": {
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
        "external": { "type": "url", "max": 2048 }
      }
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
  "required": ["content", "reply", "root"]
}
```

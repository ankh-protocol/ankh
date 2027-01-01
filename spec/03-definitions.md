# 03 Kind definitions

A record's **kind** is the hash of a **definition**: a JSON document saying what the kind's
records hold, how they're stored, who may read and delete them, and what relays index. Anyone
can write one. A definition travels with every record, so relays check and index
kinds they've never seen before.

```diagram kinds
record and its definition ──▶ relay ── checks the record ──▶ kept, or refused
```

## 1. From definition to query

A definition, for rating anything with a URL:

```json definition
{
  "name": "rating",
  "slot": { "type": "cid", "from": ["body.subject"] },
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "stars": { "type": "integer", "min": 1, "max": 5, "index": ["exact"] },
      "content": { "type": "string", "max": 10000, "index": ["text"] }
    },
    "required": ["subject", "stars"]
  }
}
```

Its hash is the kind, which records name:

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<rating>",
  "slot": "bafkreie7q…2xja",
  "body": { "subject": "https://cafe.example/", "stars": 4, "content": "Good light, slow Wi-Fi." },
  …
}
```

Each author has one rating of each thing, as the slot is made `from` `body.subject`, and a
second is an edit. Relays refuse six stars, and can answer this on a kind they first saw a
second ago:

```json query
{ "where": { "kind": "<rating>", "body.subject": "https://cafe.example/", "body.stars": { "$gte": 4 } } }
```

[Designing a kind](../docs/design.md) has how to write a good one, and [All
kinds](../kinds/README.md) those that already exist.

## 2. Kind ids

```notation
kind = D(definition)
```

`D` is the CID of the canonical form ([05 §2](05-encoding.md#2-hashing)). **A kind never
changes**: a change is a new kind. What its fields mean is documented elsewhere.

**A definition MUST NOT write out a default**, as it would mean the same with another id. One
that does is invalid:

- `expires` is never `optional`, `publish` never `store`, `deleters` never `["author"]`.
- `min` is never 0, and an `integer`'s `max` never `2^53 - 1`.
- `unique` and `ratchet` are never `false`.
- `types`, `required` and `scope` are never empty.

## 3. Members

| Member | Required | Says | Default |
| --- | --- | --- | --- |
| `name` (§3.1) | yes | What it's called | |
| `slot` (§3.2) | no | That its records can be edited, and what tells an author's apart | they never change |
| `body` (§3.3) | yes | The fields | |
| `types` (§3.4) | no | Types used more than once | none |
| `expires`, `maxLifetime` (§3.5) | no | Whether they expire, and when at the latest | `optional`, no limit |
| `deleters` (§3.6) | no | Who may delete them | the author |
| `readers` (§3.7) | no | Who may read them | anyone |
| `unlisted` (§3.8) | no | What one must know to find them | nothing |
| `publish` (§3.9) | no | What relays do with one | `store` |
| `scope` (§3.10) | no | What signers ask about | nothing more |
| `key` (§3.11) | no | Which key signs them, if any | a signing key |

A definition with any other is invalid.

### 3.1 `name`

```json definition
"name": "encryption-key"
```

Lowercase words of letters and digits, joined by single hyphens, at most 64 characters. It's for
people: two kinds may share a name.

### 3.2 `slot`

A kind with one is **addressable**: its records have a `slot` and `updated`, and a new version
at the same address replaces the last ([04 §1](04-versions.md#1-addresses-and-versions)). A kind
without is **regular**: its records have neither, and never change.

It is the type of its records' `slot`: `string`, `identity`, `id`, `address` or `cid`, with what
that type takes (§5). Whatever its `max`, a slot is at most 512 bytes. An author has one record
of the kind for each slot:

| One | Slot | For |
| --- | --- | --- |
| Per author | `{ "type": "string", "max": 0 }` | profiles, settings |
| Per name | `{ "type": "string" }`, perhaps with a `pattern` | articles, lists |
| Per person | `{ "type": "identity" }` | what one keeps about each of the people one knows |
| Per thing | `{ "type": "cid", "from": ["body.subject"] }` | reactions, follows |
| Per thing in each place | `{ "type": "cid", "from": ["body.place", "body.subject"] }` | what someone's role is in each community |
| Each time | `{ "type": "string" }`, chosen at random ([Storage and slots](../docs/design.md#storage-and-slots)) | posts |

**`from`** makes the slot out of the record. It goes on a `cid` slot, and has 1–16 paths (§4).
The slot MUST be `D` of the record with nothing but what it holds at them. A path with nothing
there is left out, and so is `body` if nothing in it is named:

```json definition
"slot": { "type": "cid", "from": ["author", "body.allow", "body.publicKey"] }
```

makes the slot `D({"author": …, "body": {"allow": …, "publicKey": …}})`, or
`D({"author": …, "body": {"publicKey": …}})` in a record without `allow`.

### 3.3 `body`

The type of the body, which MUST be an `object` (§5.13). Its members are the kind's **fields**.

### 3.4 `types`

Types by name, at most 64, each to be used in many places by a `ref` (§5.15):

```json definition
"types": { "point": { "type": "object", "fields": { "x": { "type": "integer" }, "y": { "type": "integer" } }, "required": ["x", "y"] } }
```

One can't itself be only a `ref`.

### 3.5 `expires` and `maxLifetime`

| `expires` | Its records' `expires` ([04 §4](04-versions.md#4-expiration)) |
| --- | --- |
| `optional` (default) | may be there |
| `required` | must be |
| `forbidden` | can't be |

`maxLifetime` is the most seconds from a record's time to its `expires`. Not with `expires`
`forbidden`.

### 3.6 `deleters`

```json definition
"deleters": ["author", "body.to"]
```

Who may delete its records ([04 §5](04-versions.md#5-deletion)): everyone a record holds at
these paths (§4), of which there are at most 8.

- Default `["author"]`. `[]` is no one. The author counts only if listed.
- Paths to body fields go only in regular kinds, as versions at an address may name different
  people in them.

### 3.7 `readers`

```json definition
"readers": ["body.to"]
```

Who relays serve its records to ([08 §12](08-queries.md#12-readers)): everyone a record holds at
these paths (§4), 1 to 8 of them. Absent: anyone.

- The author counts only if listed.
- Each path is `author`, `slot`, or a required field, indexed `exact`.
- The relay itself can read them, unless they're encrypted ([06](06-encryption.md)).

### 3.8 `unlisted`

```json definition
"unlisted": "body.locator"
```

Its records are found only by a filter that names their kind and the value they have at this
path ([08 §12.1](08-queries.md#121-unlisted-records)). Whoever knows the value may read them,
without saying who they are, as in a [Room](../kinds/room.md).

- The path is to a required field of the body, of type `string` or `cid`, indexed `exact`.
- Not with `readers`.
- The value MUST be one that nobody could guess: 32 random bytes, or a hash of such. The relay
  knows it.

### 3.9 `publish`

What a relay does with one that is published to it:

| Value | It |
| --- | --- |
| `store` (default) | keeps it |
| `pass` | sends it to live subscribers, and doesn't keep it ([04 §4](04-versions.md#4-expiration)) |
| `refuse` | refuses it: the kind is only for use elsewhere, as `auth` records are in requests and messages are in room records |

### 3.10 `scope`

At most 8 paths whose values signers ask people about before they sign, and permissions narrow
to ([14 §6.1](14-signers.md#61-asking-the-user)). Each is `slot`, a field of type `string` or
`url`, or one that is an array of `cid`. `auth` has `["body.url", "body.kinds"]`, so people
allow signing in to one service, not to all.

### 3.11 `key`

| Value | Its records are signed by |
| --- | --- |
| absent (default) | one of the author's signing keys |
| `root` | the author's root ([01 §2](01-keys.md#2-keys)) |
| `null` | nobody: they are by `did:null:null`, and unsigned ([02 §6](02-records.md#6-records-by-nobody)) |

**A record's `key` names the root, or is `null`, exactly when its kind says so.** Any other
record is invalid, whatever the `allow` of the key that signed it.

`root` is for what a stolen signing key must not be able to do. It goes only with `deleters`
`[]`, or a signing key could delete what it can't make, and not with `scope`, as signers never
sign one for a client ([14 §3.3](14-signers.md#33-sign)).

`null` goes only without a `slot`, and with `deleters` given. It excludes `scope`, `encrypted`
fields, fields with `deletes`, and the path `author`.

## 4. Paths

Wherever a definition names something its records hold, it gives its path from the top of the
record:

| Path | What is there |
| --- | --- |
| `author` | The record's author |
| `slot` | Its slot, in an addressable kind |
| `body.<field>` | A field of the body, but not one inside another |

| Member | Takes |
| --- | --- |
| `readers` (§3.7), `deleters` (§3.6) | Paths to identities: `author`, not in a kind with `key` `null`; `slot`, of type `identity`; or a field of type `identity`, or an array of them |
| `unlisted` (§3.8) | A field of type `string` or `cid` |
| `from` (§3.2) | `author`, or any field |
| `scope` (§3.10) | `slot`; or a field of type `string` or `url`, or an array of `cid` |
| `to`, `key`, `kind` (§5.19, §5.20) | `slot`, or a required field, of the type given there |

Paths in one list are unique. `required` and `requiredAny` aren't paths: they name members of
the type they are in.

## 5. Types

Every field, and everything inside one, has a **type**: an object with `type` and what that type
takes.

| `type` | Holds | Also takes |
| --- | --- | --- |
| `string` (§5.1) | a string | `min`, `max`, `values`, `pattern`, `ratchet` |
| `integer` (§5.2) | an integer | `min`, `max` |
| `boolean` (§5.3) | `true` or `false` | |
| `timestamp` (§5.4) | a timestamp | |
| `identity` (§5.5) | an identity | `deletes` |
| `id` (§5.6) | a record's id | `deletes` |
| `address` (§5.7) | an `ankh:` address | `deletes` |
| `cid` (§5.8) | any CID | `from`, on a slot |
| `key` (§5.9) | a key | `role` |
| `url` (§5.10) | an absolute URL | `max` |
| `base64url` (§5.11) | bytes | `min`, `max` |
| `array` (§5.12) | elements of one type | `of`*, `min`, `max`, `unique` |
| `object` (§5.13) | members it names | `fields`*, `required`, `requiredAny` |
| `map` (§5.14) | any members, of one type | `of`*, `max` |
| `ref` (§5.15) | what a named type holds | `to`* |
| `union` (§5.16) | one of several objects | `variants`* |
| `filter` (§5.17) | conditions on a record | `max` |
| `ciphertext` (§5.18) | something encrypted, in a way of the kind's own | |
| `encrypted` (§5.19) | a value only the author can open | `of`*, `key`* |
| `sealed` (§5.20) | a signed record only one identity can open | `to`*, `key`*, `kind` |

\* required.

- A type takes nothing else, but for `index` (§7), on those that can be indexed. `min` ≤ `max`.
- `identity`, `id`, `address`, `cid` and `key` accept any **well-formed** value, supported or
  not.

### 5.1 `string`

```json type.fields
"slug": { "type": "string", "min": 1, "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }
"status": { "type": "string", "values": ["active", "deprecated"] }
```

- `min`, `max`: its length, in code points.
- `values`: the only ones it may have, 1–64 of them.
- `pattern`: what the whole string must match.

**Patterns** are I-Regexps ([RFC 9485](https://www.rfc-editor.org/rfc/rfc9485)); `.` excludes LF
and CR. Examples: `[a-z0-9-]+`, `[0-9a-f]{40}`, `[a-z0-9]+(-[a-z0-9]+)*`.

- ≤ 256 code points. No nested range quantifiers. `{3,2}` and `[z-a]` are errors.
- ≤ 256 atoms, counting a quantified atom by its maximum (`n + 1` for `{n,}`, 1 for `?`, `*`,
  `+`): `[a-z]{1,64}` is 64, `[0-9a-f]{128}` 128. A group counts as all the atoms in it, in
  every branch, and at least 1: `(ab|cd){2}` is 8.
- **Match in linear time** with an automaton (RE2), MUST NOT backtrack.

### 5.2 `integer`

```json type.fields
"stars": { "type": "integer", "min": 1, "max": 5 }
```

`0` to `2^53 - 1`, within `min` and `max`.

### 5.3 `boolean`

`true` or `false`.

### 5.4 `timestamp`

A string in the one form of [05 §7](05-encoding.md#7-timestamps), such as
`2026-12-11T21:13:20.123Z`.

### 5.5 `identity`

A DID ([01 §1](01-keys.md#1-the-identity)). For someone who may not be on Ankh, such as whom a
text mentions, use a `url`.

### 5.6 `id`

A record's `id`: one version, and never what replaced it.

### 5.7 `address`

The `ankh:` URI of an addressable record ([02 §5.1](02-records.md#51-a-records-uri)), whatever
its current version. For something that may be of any kind, or not on Ankh, use a `url`.

### 5.8 `cid`

Any CID ([05 §2](05-encoding.md#2-hashing)): a kind, a file, a key's name.

### 5.9 `key`

```json type.fields
"publicKey": { "type": "key", "role": ["signing"] }
```

A key ([05 §5](05-encoding.md#5-keys)). `role` lists one or more of `root`, `signing`,
`encryption` and `file`. A key of a type that [05 §4](05-encoding.md#4-algorithms) lists MUST be
allowed in one of them.

### 5.10 `url`

An absolute URL of any scheme, `ankh:`, `did:` and `nostr:` too, as the [URL
Standard](https://url.spec.whatwg.org/) serializes it, so equal URLs are equal strings:
`https://example.com/`, not `https://example.com` or `HTTPS://Example.com:443/`. Any other form
is invalid. `max` is its length, in code points.

### 5.11 `base64url`

Bytes, as unpadded base64url ([05 §3](05-encoding.md#3-binary-values)). `min` and `max` count
characters, not bytes.

### 5.12 `array`

```json type.fields
"topics": { "type": "array", "of": { "type": "string", "max": 64 }, "max": 32, "unique": true }
```

Elements of the type `of`. `min` and `max` are how many; with `unique`, no two are the same.

### 5.13 `object`

```json type
{ "type": "object",
  "fields": { "url": { "type": "url" }, "title": { "type": "string" }, "summary": { "type": "string" } },
  "required": ["url"],
  "requiredAny": [["title", "summary"]] }
```

The members `fields` names, at most 64, each optional unless `required` lists it, and no others.
`requiredAny` has 1–8 groups of 2–16 members, and an object MUST have at least one of each
group: here, a title or a summary.

### 5.14 `map`

```json type.fields
"names": { "type": "map", "of": { "type": "string", "max": 100 }, "max": 50 }
```

Any member names ([02 §3](02-records.md#3-the-body)), each with a value of the type `of`; at
most `max` of them. Nothing in a map can be indexed.

### 5.15 `ref`

```json type.fields
"avatar": { "type": "ref", "to": "image" }
```

The type that `types` (§3.4) has by that name. It may be inside that type.

### 5.16 `union`

One of several `variants`, which each value names in a member **`variant`**:

```json type.fields
"attachment": {
  "type": "union",
  "index": ["exact"],
  "variants": {
    "image": { "type": "object", "fields": { "url": { "type": "url", "max": 2048, "index": ["exact"] }, "alt": { "type": "string", "max": 4000 } }, "required": ["url"] },
    "poll": { "type": "object", "fields": { "options": { "type": "array", "of": { "type": "string", "max": 100 }, "min": 2, "max": 10 } }, "required": ["options"] }
  }
}
```

holds `{ "variant": "poll", "options": ["tea", "coffee"] }`.

- `variants` has at least one, each by a member name ([02 §3](02-records.md#3-the-body)).
- Each is an `object`, or a `ref` to one, and has no field `variant`.

### 5.17 `filter`

```json type.fields
"allow": { "type": "filter", "max": 8192 }
```

Conditions on one record, decided from the record and its kind's definition alone. Key records
use it to limit keys ([01 §4.1](01-keys.md#41-limited-keys)), and relays to say what they take
([10 §1.1](10-policy.md#11-which-records-it-takes)). `max` is its canonical size in bytes.

It looks like a query's `where` ([08 §2](08-queries.md#2-filters)), but **what it means is all
here**, as whether a record is valid can depend on it. It's an object, and a record matches if
all its members hold, so `{}` matches every record:

| Member | Holds if |
| --- | --- |
| A path, with a value | it equals the value, as with `$eq` |
| A path, with an object of at least one operator | every operator holds |
| `$and`, with an array of at least one filter | all of them match |
| `$or`, with an array of at least one filter | any of them matches |

**A path** is one of:

- A member of the record but `body`, `sig` and `work`. A regular record's `updated` is its
  `published`.
- `body.` and the names of fields, joined by dots. One through an array of objects reaches each
  of them.
- `meta.deletes`, what the record deletes ([02 §4.6](02-records.md#46-metadeletes)).

What's at a path is one value or several: an array is its elements. A path with nothing there,
an empty array or `null` has no values.

| Operator | Holds if |
| --- | --- |
| `$eq` | a value equals this |
| `$ne` | no value equals this |
| `$in` | a value equals one of this array |
| `$nin` | no value equals any of this array |
| `$all` | each of this array, which isn't empty, equals a value |
| `$only` | there are values, and each equals one of this array |
| `$gt`, `$gte`, `$lt`, `$lte` | a value is greater than this, greater or equal, less, or less or equal |
| `$exists` | there are values, with `true`; there are none, with `false` |

- What they compare with is a string, an integer or a boolean, and only equals one of its own
  type. `published`, `updated` and `expires` take only timestamps.
- `$gt`, `$gte`, `$lt` and `$lte` take no booleans, and compare integers by value, and strings
  by code point. A value of the other type doesn't match. Those on one path in one object must
  all hold for one value: `[5, 25]` doesn't match `{"$gte": 10, "$lte": 20}`.
- `$all` and `$only` go only on paths in the body and `meta.deletes`.

**A later version of this specification may add**, and never change:

- **Another operator**, `$` and then a name like a field's ([02 §3](02-records.md#3-the-body)),
  beside a path's operators or beside the paths. A query's `$not`, `$elemMatch`, `$text` and
  `$autocomplete` are such here.
- **Another path**, names like a field's joined by dots, that doesn't start with a member of the
  record.

A filter with one that software doesn't know is well-formed, whatever its value is, and whether
that condition holds is **unknown**. A filter still doesn't match if anything in it fails, and
an `$or` still matches if any of its filters does. If the answer depends on what's unknown, it's
unknown too, and MUST NOT be taken for either.

Whoever makes a filter MUST NOT put in it what they don't know, such as `topics` for
`body.topics`. **Anything else is invalid**, a subquery too.

### 5.18 `ciphertext`

Something encrypted, as base64url, with its type inside it
([06 §2](06-encryption.md#2-sealing)), for what a kind encrypts in a way of its own, as a [Room
record](../kinds/room-record.md) does. A kind MUST NOT have a ciphertext in a `base64url` field.
Relays check only that it's well-formed, and one of an unsupported type passes.

### 5.19 `encrypted`

A value only the record's author can open ([06 §2.2](06-encryption.md#22-encrypted-fields)), for
what an app keeps for its user.

| Member | Value |
| --- | --- |
| `of` | The type of what's in it |
| `key` | The path (§4) to the name of the author's encryption key that opens it ([06 §1](06-encryption.md#1-encryption-keys)), of type `cid` |

```json definition
{
  "name": "example-notes",
  "slot": { "type": "string", "max": 0 },
  "readers": ["author"],
  "body": {
    "type": "object",
    "fields": {
      "key": { "type": "cid" },
      "notes": {
        "type": "encrypted",
        "key": "body.key",
        "of": {
          "type": "object",
          "fields": {
            "text": { "type": "string", "max": 10000 },
            "color": { "type": "string" }
          },
          "required": ["text"]
        }
      }
    },
    "required": ["key", "notes"]
  }
}
```

- It goes only on a field's type, in a kind whose `key` isn't `null`.
- `of` takes no `index`, `deletes`, `ratchet` or `encrypted`, at any depth.
- Relays check only that the field is a well-formed ciphertext (§5.18), of at least 1,588 bytes
  if its type is supported. What's in it never makes a record invalid.
- Whoever opens it checks the value against `of` and [02 §3](02-records.md#3-the-body), and MUST
  NOT use one that fails.

### 5.20 `sealed`

A signed record that only one identity can open ([06 §2.1](06-encryption.md#21-sealed-fields)).
Its members are paths (§4) to what the record it's in tells of it:

| Member | The path to | Its type |
| --- | --- | --- |
| `to` | whom it's sealed to | `identity` |
| `key` | the name of their encryption key that opens it | `cid` |
| `kind` | the kind of the record inside. Optional: without it, relays aren't told | `cid` |

```json type.fields
"ciphertext": { "type": "sealed", "to": "body.to", "key": "body.key", "kind": "body.kind" }
```

- It goes only on a field's type. Relays check what they do of an `encrypted` field (§5.19).
- Software MUST open sealed fields by the definition, in any kind, and not only in kinds it
  knows, such as [Wrap](../kinds/wrap.md).

## 6. Rules on fields

These go only on a field's type, or for `deletes`, on the type of its array's elements.

### 6.1 `ratchet`

```json type.fields
"status": { "type": "string", "values": ["placed", "shipped", "delivered"], "ratchet": true }
```

An address can only move forward: the version whose value is last in `values` is current,
whatever the dates ([04 §1](04-versions.md#1-addresses-and-versions)). Of versions equally far
along, the latest is, so the rest of the record can still be edited. A relay goes by the
versions it has, and one that dropped the address
([10 §1.1](10-policy.md#11-which-records-it-takes)) starts over.

`true` goes on a `string` with `values`, in an addressable kind, and on one field at most.

### 6.2 `deletes`

```json type.fields
"replaces": { "type": "id", "deletes": true }
```

Publishing a record deletes the records it names there, or all of an identity's, if its author
may ([04 §5](04-versions.md#5-deletion)).

- `true` goes on an `id`, an `address` or an `identity`.
- An `identity` is only for a kind with `key` `root` (§3.11), whose records name their author
  ([04 §5.1](04-versions.md#51-deleting-everything)).
- Its kind has no `slot`, `expires` `forbidden`, `deleters` `[]`, `publish` `store`, no
  `readers` or `unlisted`, and not `key` `null`.

## 7. Indexes

Relays index every envelope member but `sig` and `work`, and in the body only what `index`
marks. A query on anything else in the body finds nothing
([08 §2.1](08-queries.md#21-unindexed-paths)).

| Mode | For | Relays answer |
| --- | --- | --- |
| `exact` (§7.1) | `string`, `integer`, `boolean`, `timestamp`, `identity`, `id`, `address`, `cid`, `key`, `url`, and arrays of them | `$eq`, `$ne`, `$in`, `$nin`, `$all`, `$only`, ranges, `$exists`, joins ([08 §2](08-queries.md#2-filters)) |
| `text` (§7.2) | strings, and arrays of them | `$text` |
| `autocomplete` (§7.3) | strings, and arrays of them | `$autocomplete` |
| `sort` (§7.4) | one `exact` type but `boolean`, on a path through no array | `sort` |

A kind with all four:

```json definition
{
  "name": "route",
  "slot": { "type": "string", "min": 1, "max": 128 },
  "body": {
    "type": "object",
    "fields": {
      "title": { "type": "string", "max": 200, "index": ["autocomplete", "text"] },
      "region": { "type": "string", "max": 64, "index": ["exact"] },
      "distanceM": { "type": "integer", "index": ["exact", "sort"] },
      "elevationM": { "type": "array", "of": { "type": "integer" } },
      "content": { "type": "string", "index": ["text"] }
    },
    "required": ["title"]
  }
}
```

`index` goes on the type of a field or of an object's member, or on a union that is an array's
`of`. A mode is a word of the letters `a`–`z`. One a relay doesn't know is allowed, and skipped
([08 §13](08-queries.md#13-what-relays-index)).

### 7.1 `exact`

`{ "body.region": "Alps" }`, or `{ "body.distanceM": { "$lt": 20000 } }`.

### 7.2 `text`

`{ "$text": "ridge -glacier" }` searches all of a record's `text` fields at once
([08 §3](08-queries.md#3-full-text)).

### 7.3 `autocomplete`

`{ "body.title": { "$autocomplete": "hau" } }` finds *Haute Route*, and so do `rou` and
`haute rou` ([08 §2.2](08-queries.md#22-values)). For how a whole string begins, such as a URI,
use a range on an `exact` path.

### 7.4 `sort`

`"sort": { "body.distanceM": 1 }`. Only records that have a value there come back.

### 7.5 Paths in the body

1. Names are joined with `.`, through objects and array elements (`media.url`), never through
   `map` or `ref`.
2. **Unions:** paths enter every variant. A union's `index` is its `variant`'s
   (`attachment.variant`). A path reached via several variants is indexed and sorted one way.

### 7.6 Limits

A definition has at most 32 indexed paths. A record has at most 256 values indexed `exact` or
`autocomplete`: each path's distinct values, added up over all paths. Any over these is invalid.

## 8. Checking

### 8.1 A record against its kind

It matches the kind's `slot` and `from`, `key`, `expires` and `maxLifetime`, `body` and every
type in it, all the way down, and §7.6's limits. An identity in a field with `deletes` is the
author.

### 8.2 A definition

A definition is valid if it passes this schema, as a body would its type, and every rule of §3
to §7, not all of which the schema can state:

```json definition
{
  "types": {
    "type": {
      "type": "object",
      "fields": {
        "type": { "type": "string", "values": ["string", "integer", "boolean", "timestamp", "identity", "id", "address", "cid", "key", "url", "base64url", "ciphertext", "encrypted", "sealed", "array", "object", "map", "ref", "union", "filter"] },
        "min": { "type": "integer" },
        "max": { "type": "integer" },
        "values": { "type": "array", "of": { "type": "string", "max": 256 }, "min": 1, "max": 64, "unique": true },
        "of": { "type": "ref", "to": "type" },
        "fields": { "type": "map", "of": { "type": "ref", "to": "type" }, "max": 64 },
        "required": { "type": "array", "of": { "type": "string", "max": 64 }, "min": 1, "max": 64, "unique": true },
        "requiredAny": { "type": "array", "of": { "type": "array", "of": { "type": "string", "max": 64 }, "min": 2, "max": 16, "unique": true }, "min": 1, "max": 8, "unique": true },
        "unique": { "type": "boolean" },
        "to": { "type": "string", "max": 69 },
        "key": { "type": "string", "max": 69 },
        "kind": { "type": "string", "max": 69 },
        "pattern": { "type": "string", "min": 1, "max": 256 },
        "variants": { "type": "map", "of": { "type": "ref", "to": "type" }, "max": 64 },
        "from": { "type": "array", "of": { "type": "string", "max": 69 }, "min": 1, "max": 16, "unique": true },
        "role": { "type": "array", "of": { "type": "string", "values": ["root", "signing", "encryption", "file"] }, "min": 1, "max": 4, "unique": true },
        "ratchet": { "type": "boolean" },
        "deletes": { "type": "boolean" },
        "index": { "type": "array", "of": { "type": "string", "min": 1, "max": 32 }, "min": 1, "unique": true }
      },
      "required": ["type"]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "name": { "type": "string", "min": 1, "max": 64 },
      "slot": { "type": "ref", "to": "type" },
      "body": { "type": "ref", "to": "type" },
      "expires": { "type": "string", "values": ["forbidden", "optional", "required"] },
      "maxLifetime": { "type": "integer", "min": 1 },
      "deleters": { "type": "array", "of": { "type": "string", "max": 69 }, "max": 8, "unique": true },
      "publish": { "type": "string", "values": ["store", "pass", "refuse"] },
      "key": { "type": "string", "values": ["root", "null"] },
      "types": { "type": "map", "of": { "type": "ref", "to": "type" }, "max": 64 },
      "readers": { "type": "array", "of": { "type": "string", "max": 69 }, "min": 1, "max": 8, "unique": true },
      "unlisted": { "type": "string", "max": 69 },
      "scope": { "type": "array", "of": { "type": "string", "max": 69 }, "min": 1, "max": 8, "unique": true }
    },
    "required": ["name", "body"]
  }
}
```

An invalid definition makes every record of its kind invalid.

## 9. The protocol's own kinds

The protocol's rules name seven kinds:

| Kind | What the protocol does with it | Chapter |
| --- | --- | --- |
| [`signing-key`](../kinds/signing-key.md) | Says which keys sign for an identity, and what they may still sign | [01 §4](01-keys.md#4-key-records) |
| [`encryption-key`](../kinds/encryption-key.md) | Says which key to encrypt to for an identity | [06 §1](06-encryption.md#1-encryption-keys) |
| [`deletion`](../kinds/deletion.md) | Deletes, as any kind can with `deletes` (§6.2), but relays ask less of it | [04 §5](04-versions.md#5-deletion) |
| [`erasure`](../kinds/erasure.md) | Deletes all an identity published. Relays take it whatever their rules, as they do `deletion` | [04 §5.1](04-versions.md#51-deleting-everything) |
| [`auth`](../kinds/auth.md) | Says who a request is from | [09 §1](09-authentication.md#1-the-auth-record) |
| [`homes`](../kinds/homes.md) | Says which relays hold all an identity publishes | [13 §1](13-homes.md#1-the-homes-record) |
| [`live-hello`](../kinds/live-hello.md) | Says who someone in a live channel is, and which key to agree on others with | [15 §4.1](15-live.md#41-the-hello), an experimental draft |

Relays MUST ship with them. They treat all others alike, whoever made them.

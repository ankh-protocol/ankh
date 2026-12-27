# 03 Kind definitions

A record's **kind** is the hash of a **definition**: a JSON
document saying what the kind's records hold, how they're stored, who may read
and delete them, and what relays index. Anyone can write one, without asking.
Definitions travel with the records that need them, so relays check and index
kinds they've never seen before.

```diagram kinds
record and its definition ──▶ relay ── checks the record ──▶ kept, or refused
```

## 1. From definition to query

A definition, for rating anything with a URL:

```json definition
{
  "name": "rating",
  "storage": "addressable",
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

Hash it, and that's the kind. A record of it names the hash:

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<rating>",
  "slot": "bafkreie7q…2xja",
  "body": { "subject": "https://cafe.example", "stars": 4, "content": "Good light, slow Wi-Fi." },
  …
}
```

What each line of the definition does:

| It says | So |
| --- | --- |
| `storage` `addressable` | The author can change their mind: a new version replaces the old. |
| `slot` made `from` `body.subject` | Each author has one rating of each thing. A second is an edit. |
| `stars` is 1 to 5, and required | Relays refuse six stars, or none. |
| `subject` and `stars` indexed `exact`, `content` `text` | Relays can answer what follows, on a kind they first saw a second ago. |

```json query
{ "where": { "kind": "<rating>", "body.subject": "https://cafe.example", "body.stars": { "$gte": 4 } } }
```

It says nothing of deleting or reading, so the defaults hold: the author may
delete it, and anyone may read it.

Definitions are sent with every record published
([07 §2](07-relays.md#2-publishing-records)), and relays serve them at
`/kinds/<kind>` ([07 §4](07-relays.md#4-kinds)).
[Designing a kind](../kinds/design.md) has how to write a good one, and
[All kinds](../kinds/README.md) those that already exist.

## 2. Kind ids

```notation
kind = D(definition)
```

`D` is the CID of the canonical form ([05 §2](05-encoding.md#2-hashing)). **A
kind never changes**; a change is a new kind. Definitions aren't signed and
belong to nobody. What people need to know of one goes in
[Kind info](../kinds/kind-info.md).

## 3. Members

| Member | Required | Says | Default |
| --- | --- | --- | --- |
| `name` (§3.1) | yes | What it's called | |
| `storage` (§3.2) | yes | Whether its records can be edited | |
| `slot` (§3.3) | if addressable | What tells an author's records of it apart | |
| `body` (§3.4) | yes | The fields | |
| `types` (§3.5) | no | Types used more than once | none |
| `expires`, `maxLifetime` (§3.6) | no | Whether they expire, and when at the latest | `optional`, no limit |
| `deleters` (§3.7) | no | Who may delete them | the author |
| `readers` (§3.8) | no | Who may read them | anyone |
| `unlisted` (§3.9) | no | What one must know to find them | nothing |
| `author` (§3.10) | no | Who writes them | anyone |
| `space` (§3.11) | no | Whether they're in a space | `optional` |
| `publish` (§3.12) | no | What relays do with one | `store` |
| `scope` (§3.13) | no | What signers ask about | nothing more |
| `key` (§3.14) | no | Which key signs them | a signing key |

There are no others. A definition with one is invalid.

### 3.1 `name`

```json definition
"name": "payment-methods"
```

Lowercase words of letters and digits, joined by single hyphens, ≤ 64
characters. It's for people: kinds are told apart by their id, and two may
share a name.

### 3.2 `storage`

| Value | Its records |
| --- | --- |
| `addressable` | Have a `slot` and `updated`. A new version at the same address replaces the last ([04 §1](04-versions.md#1-addresses-and-versions)). |
| `regular` | Never change. They have neither. |

### 3.3 `slot`

The type of its records' `slot`: `string`, `identity`, `id`, `address` or
`cid`, with what that type takes (§5). Only in an addressable kind, which MUST
have it.

An author has one record of the kind for each slot, so the slot's type decides
what there can be only one of:

| One | Slot | For |
| --- | --- | --- |
| Per author | `{ "type": "string", "max": 0 }` | profiles, settings |
| Per name | `{ "type": "string" }`, perhaps with a `pattern` | articles, lists |
| Per person | `{ "type": "identity" }` | follows |
| Per thing | `{ "type": "cid", "from": ["body.subject"] }` | reactions, reposts |
| Each time | `{ "type": "string" }`, chosen at random ([Storage and slots](../kinds/design.md#storage-and-slots)) | posts |

**`from`** makes the slot out of the record. It goes on a `cid` slot, and has
1–16 paths (§4): `author`; `space`, but not in a kind with `space` `self`; or
any field. The slot MUST be `D` of the record with nothing but what it holds at
them, so it can't be anything else. A path with nothing there is left out, and
so is `body` if nothing in it is named:

```json definition
"slot": { "type": "cid", "from": ["author", "body.allow", "body.publicKey"] }
```

makes the slot `D({"author": …, "body": {"allow": …, "publicKey": …}})`, or
`D({"author": …, "body": {"publicKey": …}})` in a record without `allow`: a key
record's ([01 §4](01-keys.md#4-key-records)).

### 3.4 `body`

The type of the body, which MUST be an `object` (§5.13). Its members are the
kind's **fields**.

### 3.5 `types`

Types by name, each to be used in many places by a `ref` (§5.15):

```json definition
"types": { "point": { "type": "object", "fields": { "x": { "type": "integer" }, "y": { "type": "integer" } }, "required": ["x", "y"] } }
```

At most 64. One can't itself be only a `ref`.

### 3.6 `expires` and `maxLifetime`

| `expires` | Its records' `expires` ([04 §4](04-versions.md#4-expiration)) |
| --- | --- |
| `optional` (default) | may be there |
| `required` | must be |
| `forbidden` | can't be |

`maxLifetime` is the most seconds from a record's time to its `expires`. Not
with `expires` `forbidden`.

### 3.7 `deleters`

```json definition
"deleters": ["author", "body.to"]
```

Who may delete its records ([04 §5](04-versions.md#5-deletion)): everyone a
record holds at these paths (§4), of which there are at most 8.

- Default `["author"]`. `[]` is no one: such a record is there for good.
- The author counts only if listed.
- Paths to body fields go only in regular kinds: the versions at an address may
  name different people in them. All have one author and one slot.

### 3.8 `readers`

```json definition
"readers": ["body.to"]
```

Who relays serve its records to ([08 §12](08-queries.md#12-readers)): everyone
a record holds at these paths (§4), 1 to 8 of them. Absent: anyone.

- The author counts only if listed.
- Each path is always there: `author`, `slot`, or a required field, indexed
  `exact`.
- Only with `space` `forbidden`. A space has members instead.

It keeps records from a relay's other users, not from the relay. What relays
shouldn't read either is encrypted ([06](06-encryption.md)).

### 3.9 `unlisted`

```json definition
"unlisted": "body.locator"
```

Its records are found only by a filter that names the value they have at this
path (§4), as well as their kind ([08 §12.1](08-queries.md#121-unlisted-records)).
Whoever knows the value may read them, without saying who they are, and relays
don't tell anyone else that they exist.

- The path is to a required field of the body, of type `string` or `cid`,
  indexed `exact`.
- Only with `space` `forbidden`, and not with `readers`.
- The value is the only thing that keeps the records from others, so it MUST be
  one that nobody could guess: 32 random bytes, or a hash of such. The relay
  knows it.

It's for people who share a secret and don't want relays to know who they are,
as in a [Room](../kinds/room.md).

### 3.10 `author`

| Value | Its records are by |
| --- | --- |
| absent (default) | any identity |
| `owner` | the owner of the space they're in ([12 §3](12-spaces.md#3-members)). Only with `space` `required` or `self`. |
| `null` | `did:null:null`, unsigned ([02 §6](02-records.md#6-records-by-nobody)) |

`null` goes only with `storage` `regular`, `space` `forbidden` and `deleters`
given, as a record without an author has nobody to edit, place or delete it. It
excludes everything about an author or a signer: `scope`, `key`, `encrypted`
fields, fields with `deletes`, and the path `author`.

### 3.11 `space`

| Value | Its records are |
| --- | --- |
| `optional` (default) | public, or in a space ([12 §2](12-spaces.md#2-records-in-a-space)) |
| `forbidden` | public |
| `required` | in a space |
| `self` | each the space it's in: its `space` is its own address. Only in an addressable kind. |

### 3.12 `publish`

What a relay does with one that is published to it:

| Value | It |
| --- | --- |
| `store` (default) | keeps it |
| `pass` | sends it to live subscribers, and doesn't keep it ([04 §4](04-versions.md#4-expiration)) |
| `refuse` | refuses it: the kind is only for use elsewhere, as `auth` records are in requests and messages are in room records |

### 3.13 `scope`

For signers ([13 §6.1](13-signers.md#61-asking-the-user)), who ask people before they sign:
≤ 8 paths whose values they ask about, and permissions narrow to. Each is
`slot`, a field of type `string` or `url`, or one that is an array of `cid`.
`auth` has `["body.url", "body.kinds"]`, so people allow signing in to one
service, not to all, and for some of what it does.

### 3.14 `key`

| Value | Its records are signed by |
| --- | --- |
| absent (default) | one of the author's signing keys |
| `root` | the author's root ([01 §2](01-keys.md#2-keys)) |

**A record's `key` names the root exactly when its kind says so.** Any other
record that names it is invalid, and so is one of a `root` kind that a signing
key signed, whatever the key's `allow` says.

`root` is for what a stolen signing key must not be able to do, such as issue
another ([Key records](01-keys.md#4-key-records)). A root is often offline, so
few kinds should have it. It goes:

- only with `deleters` `[]`, or a signing key could delete what it can't make;
- not with `author` `null`, as nobody has no root;
- not with `scope`: signers never sign one because a client asks
  ([13 §6.1](13-signers.md#61-asking-the-user)).

Checking such a record takes no key record, as the root is in its `author`.

## 4. Paths

Wherever a definition names something its records hold, it gives its path from
the top of the record, as queries do ([08 §2](08-queries.md#2-filters)):

| Path | What is there |
| --- | --- |
| `author` | The record's author |
| `space` | Its space |
| `slot` | Its slot, in an addressable kind |
| `body.<field>` | A field of the body, but not one inside another |

| Member | Takes |
| --- | --- |
| `readers`, `deleters`, `target`'s `author` (§6.2) | Paths to identities: `author`, not in a kind with `author` `null`; `slot`, of type `identity`; or a field of type `identity`, or an array of them |
| `unlisted` (§3.9) | A field of type `string` or `cid` |
| `from` (§3.3) | `author`; `space`, not in a kind with `space` `self`; or any field |
| `scope` (§3.13) | `slot`; or a field of type `string` or `url`, or an array of `cid` |
| `to`, `key`, `kind` (§5.18, §5.19) | `slot`, or a required field, of the type given there |

Paths in one list are unique. `required`, `requiredAny` and `tag` aren't paths:
they name members of the type they are in.

## 5. Types

Every field, and everything inside one, has a **type**: an object with `type`
and what that type takes.

| `type` | Holds | Also takes |
| --- | --- | --- |
| `string` (§5.1) | a string | `min`, `max`, `values`, `pattern`, `ratchet` |
| `integer` (§5.2) | an integer | `min`, `max` |
| `boolean` (§5.3) | `true` or `false` | |
| `timestamp` (§5.4) | a timestamp | |
| `identity` (§5.5) | an identity | `deletes` |
| `id` (§5.6) | a record's id | `target`, `deletes` |
| `address` (§5.7) | an `ankh:` address | `target`, `deletes` |
| `cid` (§5.8) | any CID | `from`, on a slot |
| `key` (§5.9) | a key | `role` |
| `url` (§5.10) | an absolute URL | `max` |
| `base64url` (§5.11) | bytes | `min`, `max` |
| `array` (§5.12) | elements of one type | `of`*, `min`, `max`, `unique` |
| `object` (§5.13) | members it names | `fields`*, `required`, `requiredAny`, `closed` |
| `map` (§5.14) | any members, of one type | `of`*, `max` |
| `ref` (§5.15) | what a named type holds | `to`* |
| `union` (§5.16) | one of several types | `variants`*, `tag`, `closed` |
| `filter` (§5.17) | a query's `where` | `max` |
| `encrypted` (§5.18) | a value only the author can open | `of`*, `key`* |
| `sealed` (§5.19) | a signed record only one identity can open | `to`*, `key`*, `kind` |

\* required.

- A type takes nothing else, but for `index` (§7), on those that can be
  indexed. `min` ≤ `max`.
- `identity`, `id`, `address`, `cid` and `key` accept any **well-formed**
  value, supported or not.

### 5.1 `string`

```json type.fields
"slug": { "type": "string", "min": 1, "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }
"status": { "type": "string", "values": ["active", "deprecated"] }
```

- `min`, `max`: its length, in code points.
- `values`: the only ones it may have, 1–64 of them. They can be ordered by a
  `ratchet` (§6.1).
- `pattern`: what the whole string must match.

**Patterns** are I-Regexps ([RFC 9485](https://www.rfc-editor.org/rfc/rfc9485))
matching the whole string; `.` excludes LF and CR. Examples: `[a-z0-9-]+`,
`[0-9a-f]{40}`, `[a-z0-9]+(-[a-z0-9]+)*`.

- ≤ 256 code points. No nested range quantifiers. `{3,2}` and `[z-a]` are
  errors.
- ≤ 256 atoms, counting a quantified atom by its maximum (`n + 1` for
  `{n,}`, 1 for `?`, `*`, `+`): `[a-z]{1,64}` is 64, `[0-9a-f]{128}` 128.
- **Match in linear time** with an automaton (RE2), MUST NOT backtrack.

### 5.2 `integer`

```json type.fields
"stars": { "type": "integer", "min": 1, "max": 5 }
```

`0` to `2^53 - 1` ([05 §1](05-encoding.md#1-json-and-canonical-form)), within
`min` and `max`. There are no fractions: use a smaller unit
([Names](../kinds/design.md#names)).

### 5.3 `boolean`

`true` or `false`. Takes nothing.

### 5.4 `timestamp`

A string in the one form of [05 §7](05-encoding.md#7-timestamps), such as
`2026-12-11T21:13:20.123Z`.

### 5.5 `identity`

A DID ([01 §1](01-keys.md#1-the-identity)), such as `did:key:uoCQ1CJy…dKsw`.
For a record's own people: whom it's to, or who may read it. The people a text
mentions may not be on Ankh, so they are `url`s
([Mentions](../kinds/fields.md#mentions)). With `deletes`, it deletes all of
theirs (§6.3).

### 5.6 `id`

A record's `id`: one version, and never what replaced it. A `target` says what
it must be of (§6.2).

### 5.7 `address`

The `ankh:` URI of an addressable record
([02 §5.1](02-records.md#51-a-records-uri)), whatever its current version. For
something that may be of any kind, or not on Ankh, use a `url`.

### 5.8 `cid`

Any CID ([05 §2](05-encoding.md#2-hashing)): a kind, a file, a key's name.

### 5.9 `key`

```json type.fields
"publicKey": { "type": "key", "role": ["signing"] }
```

A key, its type inside it ([05 §5](05-encoding.md#5-keys)). `role` lists one
or more of `root`, `signing`, `encryption` and `file`. A key of a type
[05 §4](05-encoding.md#4-algorithms) lists MUST be allowed in one of them; a
key of an unsupported type passes.

### 5.10 `url`

An absolute [WHATWG](https://url.spec.whatwg.org/) URL, as that standard
serializes it, of any scheme: also `ankh:`, `did:` and `nostr:` URIs
([02 §5.2](02-records.md#52-referring-to-things)). `max` is its length, in code points.

### 5.11 `base64url`

Bytes, as unpadded base64url ([05 §3](05-encoding.md#3-binary-values)). `min`
and `max` count characters, not bytes.

### 5.12 `array`

```json type.fields
"topics": { "type": "array", "of": { "type": "string", "max": 64 }, "max": 32, "unique": true }
```

Elements of the type `of`. `min` and `max` are how many; with `unique`, no two
are the same.

### 5.13 `object`

```json type
{ "type": "object",
  "fields": { "url": { "type": "url" }, "title": { "type": "string" }, "summary": { "type": "string" } },
  "required": ["url"],
  "requiredAny": [["title", "summary"]] }
```

The members `fields` names, of which there may be 64, each optional unless
`required` lists it. `requiredAny` has 1–8 groups of 2–16 members, and an object
MUST have at least one of each group: here, a title or a summary.

**`closed`** `false` lets it hold members `fields` doesn't name, which only
follow [02 §3](02-records.md#3-the-body) and are never indexed. Otherwise it
MUST NOT have any.

### 5.14 `map`

```json type.fields
"names": { "type": "map", "of": { "type": "string", "max": 100 }, "max": 50 }
```

Any member names ([02 §3](02-records.md#3-the-body)), each with a value of the
type `of`; at most `max` of them. Nothing in a map can be indexed.

### 5.15 `ref`

```json type.fields
"avatar": { "type": "ref", "to": "image" }
```

The type that `types` (§3.5) has by that name. It may be inside that type, for
things that hold their like.

### 5.16 `union`

One of several `variants`.

**Tagged**, with a `tag`: each variant is an `object` (or `ref` to one) not
naming the tag; the tag member names the variant:

```json type.fields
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
Variant names and tags are member names ([02 §3](02-records.md#3-the-body)).

**Untagged**: the variant is picked by JSON type, so variants have distinct
ones: one string type (`string`, `timestamp`, `identity`, `id`, `address`,
`cid`, `key`, `url`, `base64url`), one `integer`, one `boolean`, one `array`,
one object type (`object`, `map`, `filter`, tagged `union`). No untagged union
inside another.

```json type.fields
"price": { "type": "union", "variants": { "amount": { "type": "integer", "min": 0 }, "free": { "type": "string", "values": ["free"] } } }
```

holds `450`, or `"free"`.

### 5.17 `filter`

```json type.fields
"allow": { "type": "array", "of": { "type": "filter", "max": 1024 } }
```

A query's `where` ([08 §2](08-queries.md#2-filters)) on one record by itself,
so without `$text`, `$prefix`, subqueries, or `meta` but `meta.deletes`. It's
decided from the record and its definition alone, indexed or not. `max` is its
canonical size in bytes. Key records use it to limit keys
([01 §4.1](01-keys.md#41-limited-keys)), and relays to say what they take
([10 §1.1](10-policy.md#11-which-records-it-takes)).

### 5.18 `encrypted`

A value only the record's author can open
([06 §2.2](06-encryption.md#22-encrypted-fields)), for what an app keeps for
its user.

| Member | Value |
| --- | --- |
| `of` | The type of what's in it |
| `key` | The path (§4) to the name of the author's encryption key that opens it ([06 §1](06-encryption.md#1-encryption-keys)), of type `cid` |

```json definition
{
  "name": "example-notes",
  "storage": "addressable",
  "slot": { "type": "string", "max": 0 },
  "space": "forbidden",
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
          "required": ["text"],
          "closed": false
        }
      }
    },
    "required": ["key", "notes"]
  }
}
```

- It goes only on a field's type, in a kind whose `author` isn't `null`.
- `of` takes no `index`, `target`, `deletes` or `ratchet`, at any depth, and
  no `encrypted`: nobody else can see what's in it.
- Relays check only that the field is base64url of at least 1,161 bytes. What's
  in it never makes a record invalid, since only its author can tell.
- Whoever opens it checks the value against `of` and
  [02 §3](02-records.md#3-the-body), as if it were the field's, and MUST NOT
  use one that fails.
- The field only ever holds the ciphertext. [06 §2.2](06-encryption.md#22-encrypted-fields)
  says how to encrypt and edit it, and [13 §3.4](13-signers.md#34-decrypt) how
  a client gets what's in it.

### 5.19 `sealed`

A signed record that only one identity can open
([06 §2.1](06-encryption.md#21-sealed-fields)). Its members are paths (§4) to
what the record it's in tells of it:

| Member | The path to | Its type |
| --- | --- | --- |
| `to` | whom it's sealed to | `identity` |
| `key` | the name of their encryption key that opens it | `cid` |
| `kind` | the kind of the record inside. Optional: without it, relays aren't told | `cid` |

```json type.fields
"ciphertext": { "type": "sealed", "to": "body.to", "key": "body.key", "kind": "body.kind" }
```

- It goes only on a field's type.
- Relays check only that the field is base64url of at least 1,161 bytes.
  What's in it never makes a record invalid, since only its reader can tell.
- The field only ever holds the ciphertext. A client gets the record in it from
  its signer ([13 §3.4](13-signers.md#34-decrypt)).
- What to open, and how, is all in the definition. Software MUST NOT open
  sealed fields only in kinds it knows, such as [Wrap](../kinds/wrap.md): anyone may make
  another.

## 6. Rules on fields

Three members of a type give a field a meaning beyond its value. They go only
on a field's type, or for `target` and `deletes`, on the type of its array's
elements.

### 6.1 `ratchet`

```json type.fields
"status": { "type": "string", "values": ["placed", "shipped", "delivered"], "ratchet": true }
```

An address can only move forward: the version whose value is last in `values`
is current ([04 §1](04-versions.md#1-addresses-and-versions)), whatever the
dates. So an order delivered stays delivered, and a key revoked stays revoked.

`true` goes on a `string` with `values`, in an addressable kind, and on one
field at most.

### 6.2 `target`

```json type.fields
"addresses": { "type": "array", "of": { "type": "address", "target": { "author": ["author"], "space": "same" } } }
```

What the record an `id` or `address` names must be:

| Member | Value | The record named |
| --- | --- | --- |
| `author` | 1–8 paths to identities (§4) | is by one of those the record holds there |
| `space` | `same` | is in the record's space, or public with it |

An address shows its author and space, so relays check them. An id's target is
checked once its record is known, by whoever acts on it.

### 6.3 `deletes`

```json type.fields
"replaces": { "type": "id", "target": { "space": "same" }, "deletes": true }
```

Publishing a record deletes the records it names there, or all of an
identity's, if its author may ([04 §5](04-versions.md#5-deletion)). A record
without the field deletes nothing.

- `true` goes on an `id` or `address` beside a `target` with `space` `same`, or
  on an `identity`.
- What is deleted stays deleted, so its kind has `storage` `regular`, `expires`
  `forbidden`, `deleters` `[]`, `publish` `store`, no `readers`, and not
  `author` `null`.
- Its [Kind info](../kinds/kind-info.md) SHOULD say what it deletes.

The protocol's own such kind is `deletion` ([04 §5](04-versions.md#5-deletion)).

## 7. Indexes

Relays index every envelope member but `sig` and `nonce`, and in the body
only what `index` marks. A query on anything else in the body finds nothing
([08 §2.1](08-queries.md#21-unindexed-paths)).

| Mode | For | Relays answer |
| --- | --- | --- |
| `exact` (§7.1) | `string`, `integer`, `boolean`, `timestamp`, `identity`, `id`, `address`, `cid`, `key`, `url`, and arrays of them | `$eq`, `$ne`, `$in`, `$nin`, `$all`, ranges, `$exists`, joins ([08 §2](08-queries.md#2-filters)) |
| `text` (§7.2) | strings, and arrays of them | `$text` |
| `prefix` (§7.3) | strings, and arrays of them | `$prefix` |
| `sort` (§7.4) | one `exact` type but `boolean`, on a path through no array | `sort` |

A kind with all four:

```json definition
{
  "name": "route",
  "storage": "addressable",
  "slot": { "type": "string", "min": 1, "max": 128 },
  "body": {
    "type": "object",
    "fields": {
      "title": { "type": "string", "max": 200, "index": ["prefix", "text"] },
      "region": { "type": "string", "max": 64, "index": ["exact"] },
      "distanceM": { "type": "integer", "index": ["exact", "sort"] },
      "elevationM": { "type": "array", "of": { "type": "integer" } },
      "content": { "type": "string", "index": ["text"] }
    },
    "required": ["title"]
  }
}
```

`index` goes on the type of a field or of an object's member, or on a tagged
union that is an array's `of`. A mode a relay doesn't know is allowed, and
skipped ([08 §13](08-queries.md#13-what-relays-index)).

### 7.1 `exact`

`{ "body.region": "Alps" }`, or `{ "body.distanceM": { "$lt": 20000 } }`. An
array matches if any of its elements does ([08 §2](08-queries.md#2-filters)).

### 7.2 `text`

`{ "$text": "ridge -glacier" }` searches all of a record's `text` fields at once
([08 §3](08-queries.md#3-full-text)).

### 7.3 `prefix`

`{ "body.title": { "$prefix": "hau" } }` finds *Haute Route*: any word that
starts so. For finding things as someone types.

### 7.4 `sort`

`"sort": { "body.distanceM": 1 }`. Only records that have a value there come
back ([08 §2.1](08-queries.md#21-unindexed-paths)).

### 7.5 Paths in the body

1. Names are joined with `.`, through objects and array elements (`media.url`),
   never through `map`, `ref` or unnamed members.
2. **Unions:** paths enter every variant. A tagged union's `index` is its
   tag's (`attachment.variant`). An untagged union's is its value's, in modes
   all variants allow, never `sort`. A path reached via several variants is
   indexed and sorted one way.

### 7.6 Limits

≤ 32 indexed paths in a definition, or it's invalid. ≤ 256 distinct `exact` or
`prefix` values in a record, or it's invalid.

## 8. Checking

### 8.1 A record against its kind

It matches `storage`, `slot` and its `from`, `space`, `author` (by
`did:null:null` exactly when `null`), `key` (the author's root exactly when
`root`), `expires`/`maxLifetime`, `body` and
every type in it, all the way down, with the targets of addresses, and §7.6's
limits. An address in a field with `deletes` is one its author may delete
([04 §5](04-versions.md#5-deletion)), or in a space, one of a kind its owner
or moderators may. An identity in one is the author, or in a space, anyone.

### 8.2 A definition

A definition is valid if it passes the schema below, as a body would its type,
and every rule of §3 to §7: which types and members take what, where each may
go, and what each needs or excludes beside it. The schema can't state those.

```json definition
{
  "types": {
    "type": {
      "type": "object",
      "fields": {
        "type": { "type": "string", "values": ["string", "integer", "boolean", "timestamp", "identity", "id", "address", "cid", "key", "url", "base64url", "encrypted", "sealed", "array", "object", "map", "ref", "union", "filter"] },
        "min": { "type": "integer" },
        "max": { "type": "integer" },
        "values": { "type": "array", "of": { "type": "string", "max": 256 }, "min": 1, "max": 64, "unique": true },
        "of": { "type": "ref", "to": "type" },
        "fields": { "type": "map", "of": { "type": "ref", "to": "type" }, "max": 64 },
        "required": { "type": "array", "of": { "type": "string", "max": 64 }, "max": 64, "unique": true },
        "requiredAny": { "type": "array", "of": { "type": "array", "of": { "type": "string", "max": 64 }, "min": 2, "max": 16, "unique": true }, "min": 1, "max": 8, "unique": true },
        "unique": { "type": "boolean" },
        "to": { "type": "string", "max": 69 },
        "key": { "type": "string", "max": 69 },
        "kind": { "type": "string", "max": 69 },
        "pattern": { "type": "string", "min": 1, "max": 256 },
        "variants": { "type": "map", "of": { "type": "ref", "to": "type" }, "max": 64 },
        "tag": { "type": "string", "max": 64 },
        "closed": { "type": "boolean" },
        "from": { "type": "array", "of": { "type": "string", "max": 69 }, "min": 1, "max": 16, "unique": true },
        "role": { "type": "array", "of": { "type": "string", "values": ["root", "signing", "encryption", "file"] }, "min": 1, "max": 4, "unique": true },
        "ratchet": { "type": "boolean" },
        "target": {
          "type": "object",
          "fields": {
            "author": { "type": "array", "of": { "type": "string", "max": 69 }, "min": 1, "max": 8, "unique": true },
            "space": { "type": "string", "values": ["same"] }
          }
        },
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
      "storage": { "type": "string", "values": ["regular", "addressable"] },
      "slot": { "type": "ref", "to": "type" },
      "body": { "type": "ref", "to": "type" },
      "expires": { "type": "string", "values": ["forbidden", "optional", "required"] },
      "maxLifetime": { "type": "integer", "min": 1 },
      "deleters": { "type": "array", "of": { "type": "string", "max": 69 }, "max": 8, "unique": true },
      "publish": { "type": "string", "values": ["store", "pass", "refuse"] },
      "space": { "type": "string", "values": ["optional", "forbidden", "required", "self"] },
      "author": { "type": "string", "values": ["owner", "null"] },
      "key": { "type": "string", "values": ["root"] },
      "types": { "type": "map", "of": { "type": "ref", "to": "type" }, "max": 64 },
      "readers": { "type": "array", "of": { "type": "string", "max": 69 }, "min": 1, "max": 8, "unique": true },
      "unlisted": { "type": "string", "max": 69 },
      "scope": { "type": "array", "of": { "type": "string", "max": 69 }, "max": 8, "unique": true }
    },
    "required": ["name", "storage", "body"]
  }
}
```

An invalid definition makes every record of its kind invalid.

## 9. The protocol's own kinds

Seven kinds are part of the protocol. Their definitions are like any other, but
its rules name them: someone else couldn't have published them, and had relays
and signers do the same.

| Kind | What the protocol does with it | Chapter |
| --- | --- | --- |
| `key` | Says which keys sign for an identity, and what they may still sign | [01 §4](01-keys.md#4-key-records) |
| `encryption-key` | Says which key to encrypt to for an identity | [06 §1](06-encryption.md#1-encryption-keys) |
| `deletion` | Deletes, as any kind can with `deletes` (§6.3), but relays ask less of it | [04 §5](04-versions.md#5-deletion) |
| `auth` | Says who a request is from | [09 §1](09-authentication.md#1-the-auth-record) |
| `space` | Keeps records to its members | [12 §1](12-spaces.md#1-the-space-record) |
| `member` | Lets someone into a space | [12 §3](12-spaces.md#3-members) |
| `homes` | Says which relays hold all an identity publishes | [11 §1](11-homes.md#1-the-homes-record) |

Relays MUST ship with them ([07 §4](07-relays.md#4-kinds)). **All other kinds
are outside the protocol**, even those these documents define: nothing in it
depends on them, and relays and signers treat them as they do anyone's.
[All kinds](../kinds/README.md) lists both.

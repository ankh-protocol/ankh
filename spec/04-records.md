# 04 Records

**TL;DR:** A record is a signed JSON object. Its kind is the CID of a
definition: a schema for its body and indexes. Records are regular (fixed)
or addressable (editable).

## 1. Format

| Member | Type | Regular | Addressable | Description |
| --- | --- | --- | --- | --- |
| `id` | CID | required | required | `D(record; id, sig)` |
| `author` | identity | required | required | A DID ([02 §1](02-identity.md#1-the-identity)), or `did:null:null` (§1.4) |
| `key` | CID or null | required | required | The name of the key that signed it ([03 §1](03-keys.md#1-the-key-record)): a signing key, or in a key record the author's root; `null` by `did:null:null` (§1.4) |
| `kind` | CID | required | required | CID of the definition (§3) |
| `published` | timestamp | required | required | First publication, kept across versions (§4.4) ([01 §7](01-encoding.md#7-timestamps)) |
| `updated` | timestamp | not allowed | required | This version; ≥ `published` |
| `slot` | string | not allowed | required | Instance of the kind; ≤ 512 chars, may be `""` |
| `space` | address | optional | optional | Its space ([10](10-spaces.md)) |
| `prev` | array of CIDs | not allowed | optional | Versions replaced (§4.1); 1–16, unique |
| `expires` | timestamp | optional | optional | End of validity (§5); after the record's time |
| `nonce` | integer | optional | optional | Proof of work (§1.3) |
| `body` | object | required | required | Content (§1.1); may be `{}` |
| `sig` | base64url or null | required | required | Over `id`, context `ankh/v1/record` ([01 §6](01-encoding.md#6-signatures)); `null` by `did:null:null` (§1.4) |

- A record's **time** is `updated` if addressable, else `published`.
- **`null` only where there's no signature:** `key` and `sig` are `null` in
  a record by `did:null:null` and only there. No other member is ever
  `null`.
- **Members are closed.** Relays refuse unknown ones
  ([05 §5](05-relays.md#5-relay-information)). `meta` is reserved for
  queries ([05 §2.2](05-relays.md#22-queries)); a record with it is invalid.
- Regular kinds are for records that must never change
  ([08 §4](08-conventions.md#4-storage-references-and-slots)).

```json
{
  "id": "bafkreibbb2…e4",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "kind": "<comment>",
  "published": "2026-12-06T22:33:20.123Z",
  "updated": "2026-12-06T22:33:20.123Z",
  "slot": "p6yqcueapkm3x",
  "body": {
    "content": "Falcon signatures are 666 bytes. Worth it.",
    "topics": ["quantum"],
    "mentions": ["did:key:uoCQ1CJy…dKsw"],
    "parent": "ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4",
    "ancestors": ["ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4"],
    "depth": 1,
    "refs": [{ "uri": "ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4", "id": "bafkreiaaa3…a4" }]
  },
  "sig": "…666 bytes…"
}
```

`<comment>` and `<post>` stand for the kinds' ids (§7).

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
| A record or an address | its `ankh:` URI (§4.3, [01 §8](01-encoding.md#8-uris)) |
| Anything else | its URL or URI: `https:`, `nostr:`, `urn:isbn:`… |

Values compare as strings ([05 §2.3](05-relays.md#23-joins)).

### 1.3 Proof of work

**Work** is the number of leading zero bits of the id's SHA-256 digest
([01 §2](01-encoding.md#2-hashing)). Clients vary `nonce` (`0` to
`2^53 - 1`) before signing.

- It isn't validity. Relays may demand some, refusing less with a `work`
  challenge ([05 §4.1](05-relays.md#41-challenges)). An `auth` record's work
  is its request's.
- Each version needs its own work. Relays refuse future-dated records.
- `nonce` sorts after `author`, `body`, `expires`, `key` and `kind`, so the
  hash of that prefix can be reused.
- Query it as `meta.work`:

```json
{ "where": { "kind": "<post>", "meta.work": { "$gte": 16 } } }
```

### 1.4 Records by nobody

A record of a kind with `author` `null` (§3.2) is by **`did:null:null`**
([02 §1.1](02-identity.md#11-nobody)), and its `key` and `sig` are `null`.
Its `id` is still `D(record; id, sig)`. Every record by `did:null:null` is of
such a kind.

```json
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
  space, and says who else may delete it, if anyone (`deleters`, §3.2).
- It is for what a signature would only give away, such as who sent a
  sealed message ([06 §3](06-encryption.md#3-wraps)).

## 2. Validation

A record is **valid** when:

1. It is well formed (§1) and `id` is correct.
2. Its definition is valid (§3.5) and it follows it (§3.6).
3. `sig` verifies with the key `key` names
   ([03 §1](03-keys.md#1-the-key-record)): in a key record, the author's
   root, which no other record may name; otherwise the key from `author`'s
   valid key record at slot `key`, whose `allow`, if any, the record MUST match
   ([03 §1.1](03-keys.md#11-limited-keys)). A record by `did:null:null`
   has no signature, so this step doesn't apply (§1.4).
4. A record in a space follows [10 §2](10-spaces.md#2-records-in-a-space).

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

Definitions are sent with every record published
([05 §2.1](05-relays.md#21-publishing-records)), and relays serve them at
`/kinds/<kind>` ([05 §6](05-relays.md#6-kinds)).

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
| `slot` | type | if addressable | `string`, `identity`, `id`, `address` or `cid`; a `cid` may take `from` |
| `body` | type | yes | The body's: an `object` (§3.3). Its members are the kind's **fields** |
| `types` | map of types | no | Named types for `ref` |
| `expires` | string | no | `forbidden`, `optional` (default), `required` |
| `maxLifetime` | integer | no | Max seconds to `expires` |
| `deleters` | array of strings | no | Who may delete its records (§6). Default `["author"]`; `[]`: no one |
| `publish` | string | no | What relays do with one published: `store` (default), `pass` to live subscribers only (§5), or `refuse` |
| `space` | string | no | Whether its records are in a space ([10 §2](10-spaces.md#2-records-in-a-space)): `optional` (default), `forbidden`, `required`, or `self`: each is the space it's in, its `space` its own address (addressable kinds only) |
| `author` | string | no | `owner`: its records are authored by their space's owner. Only with `space` `required` or `self`. `null`: by `did:null:null`, unsigned (§1.4). Only with `storage` `regular`, `space` `forbidden` and `deleters`, and with no `scope`, `confirm`, `target` with `author`, or `deletes` |
| `readers` | array of strings | no | Who relays serve its records to ([05 §2.8](05-relays.md#28-readers)), at least one. Absent: anyone. Only with `space` `forbidden` |
| `scope` | array of strings | no | ≤ 8 paths whose values signers ask about, and permissions narrow to ([07 §2.3](07-signers.md#23-sign)) |
| `confirm` | boolean | no | Only `true`: signers ask the user every time they sign one, whatever was allowed ([07 §2.3](07-signers.md#23-sign)) |

**Paths.** Wherever a definition names something its records hold, it gives
its path from the top of the record, as queries do
([05 §2.2](05-relays.md#22-queries)):

| Path | What is there |
| --- | --- |
| `author` | The record's author |
| `space` | Its space |
| `slot` | Its slot, in an addressable kind |
| `body.<field>` | A field of the body, but not one inside another |

| Member | Takes |
| --- | --- |
| `readers`, `deleters`, `target`'s `author` (§3.3) | Paths to identities: `author`, not in a kind with `author` `null`; `slot`, of type `identity`; or a field of type `identity`, or an array of them |
| `from` | `author`; `space`, not in a kind with `space` `self`; or any field |
| `scope` | `slot`; or a field of type `string` or `url` |
| `to`, `key`, `kind` (§3.3) | `slot`, or a required field, of the type §3.3 gives |

`required`, `requiredAny` and `tag` aren't paths: they name members of the
type they are in.

**`readers` and `deleters`** list who may (≤ 8, unique): everyone the record
holds at those paths. The author counts only if listed.

- `readers`' fields are required, and indexed `exact`.
- `deleters` has fields only in regular kinds: the versions at an address may
  name different people in them. All have one author and one slot.

```json
{ "readers": ["author", "body.to"], "deleters": ["author", "body.to"] }
```

```json
{
  "name": "post",
  "storage": "addressable",
  "slot": { "type": "string" },
  "types": {
    "image": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 524288 },
        "secret": { "type": "key", "role": ["file"] },
        "width": { "type": "integer", "min": 1 },
        "height": { "type": "integer", "min": 1 },
        "thumbhash": { "type": "base64url", "min": 23, "max": 48 },
        "alt": { "type": "string", "max": 4000 },
        "full": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "secret": { "type": "key", "role": ["file"] },
            "width": { "type": "integer", "min": 1 },
            "height": { "type": "integer", "min": 1 }
          },
          "required": ["url", "type", "cid", "size", "width", "height"]
        }
      },
      "required": ["url", "type", "cid", "size", "width", "height", "thumbhash"]
    },
    "media": {
      "type": "union",
      "tag": "variant",
      "variants": {
        "image": { "type": "ref", "to": "image" },
        "video": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "video/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "secret": { "type": "key", "role": ["file"] },
            "width": { "type": "integer", "min": 1 },
            "height": { "type": "integer", "min": 1 },
            "durationMs": { "type": "integer", "min": 1 },
            "poster": { "type": "ref", "to": "image" },
            "alt": { "type": "string", "max": 4000 },
            "renditions": {
              "type": "array",
              "of": {
                "type": "object",
                "fields": {
                  "url": { "type": "url", "max": 2048 },
                  "type": { "type": "string", "max": 64, "pattern": "video/[a-z0-9.+\\-]+" },
                  "cid": { "type": "cid" },
                  "size": { "type": "integer", "min": 1 },
                  "secret": { "type": "key", "role": ["file"] },
                  "width": { "type": "integer", "min": 1 },
                  "height": { "type": "integer", "min": 1 }
                },
                "required": ["url", "type", "cid", "size", "width", "height"]
              },
              "min": 1,
              "max": 8
            }
          },
          "required": ["url", "type", "cid", "size", "width", "height", "durationMs", "poster"]
        },
        "audio": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "audio/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "secret": { "type": "key", "role": ["file"] },
            "durationMs": { "type": "integer", "min": 1 },
            "alt": { "type": "string", "max": 4000 }
          },
          "required": ["url", "type", "cid", "size", "durationMs"]
        },
        "file": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 255, "pattern": "[a-z0-9!#$&^_.+\\-]+/[a-z0-9!#$&^_.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 0 },
            "secret": { "type": "key", "role": ["file"] },
            "name": { "type": "string", "min": 1, "max": 255 },
            "alt": { "type": "string", "max": 4000 }
          },
          "required": ["url", "type", "cid", "size", "name"]
        }
      }
    },
    "facet": {
      "type": "object",
      "fields": {
        "start": { "type": "integer", "max": 100000 },
        "end": { "type": "integer", "min": 1, "max": 100000 },
        "feature": {
          "type": "union",
          "tag": "variant",
          "variants": {
            "mention": { "type": "object", "fields": { "uri": { "type": "url", "max": 2048 } }, "required": ["uri"] },
            "link": { "type": "object", "fields": { "uri": { "type": "url", "max": 2048 } }, "required": ["uri"] },
            "topic": { "type": "object", "fields": { "topic": { "type": "string", "max": 64 } }, "required": ["topic"] }
          }
        }
      },
      "required": ["start", "end", "feature"]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 256, "unique": true, "index": ["exact"] },
      "topics": { "type": "array", "of": { "type": "string", "max": 64 }, "max": 32, "unique": true, "index": ["exact"] },
      "quote": { "type": "url", "max": 2048, "index": ["exact"] },
      "language": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*", "index": ["exact"] },
      "contentWarning": { "type": "string", "max": 1000 },
      "media": { "type": "array", "of": { "type": "ref", "to": "media" }, "max": 20 },
      "refs": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "uri": { "type": "url", "max": 2048 },
            "id": { "type": "id" },
            "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 4, "unique": true },
            "protocol": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }
          },
          "required": ["uri"]
        },
        "max": 64
      },
      "facets": { "type": "array", "of": { "type": "ref", "to": "facet" }, "max": 256 }
    },
    "required": ["content"]
  }
}
```

**`from`** has 1–16 paths: the slot MUST be `D` of the record with nothing but
what it holds at them, so it can't be anything else. A path with nothing there
is left out, and so is `body` if nothing in it is named:

```json
"slot": { "type": "cid", "from": ["author", "body.allow", "body.publicKey"] }
```

makes the slot `D({"author": …, "body": {"allow": …, "publicKey": …}})`, or
`D({"author": …, "body": {"publicKey": …}})` in a record without `allow`: a key
record's ([03 §1](03-keys.md#1-the-key-record)).

| Slot pattern | Slot type | For |
| --- | --- | --- |
| One per target | `identity` or `address` | follows, reactions |
| One per author | `string`, `max` `0` | profiles, settings |
| Named | `string` | articles, lists |
| New each time | random `string` | posts, messages |

### 3.3 Types

| `type` | Holds | Also takes |
| --- | --- | --- |
| `string` | a string | `min`, `max` (code points), `values`, `pattern`, `ratchet` |
| `integer` | an integer | `min`, `max` |
| `boolean` | a boolean | |
| `timestamp` | a timestamp ([01 §7](01-encoding.md#7-timestamps)) | |
| `identity` | an identity | `deletes` |
| `id` | a record id | `target`, `deletes` |
| `address` | an `ankh:` URI | `target`, `deletes` |
| `cid` | any CID | |
| `key` | a key ([01 §5](01-encoding.md#5-keys)) | `role` |
| `url` | an absolute [WHATWG](https://url.spec.whatwg.org/) URL | `max` |
| `base64url` | unpadded base64url | `min`, `max` (characters) |
| `encrypted` | a value of `of`, encrypted for the author | `of`*, `key`* |
| `sealed` | a signed record, encrypted to someone | `to`*, `key`*, `kind` |
| `array` | elements of `of` | `of`*, `min`, `max`, `unique` |
| `object` | members `fields` names | `fields`*, `required`, `requiredAny`, `closed` |
| `map` | any member names, values of `of` | `of`*, `max` |
| `ref` | the named type `to` | `to`* |
| `union` | one of `variants` | `variants`*, `tag`, `closed` |
| `filter` | a `where` without `$text`, `$prefix`, subqueries, or `meta` but `meta.deletes` | `max` (bytes) |

\* required.

- A type takes nothing else. `min` ≤ `max`. `ref`s resolve in `types`; a
  named type isn't only a `ref`.
- `index` (§3.4) goes only on a field's or member's type, or a tagged union
  that is an array's `of`.
- `identity`, `id`, `address`, `cid` and `key` accept any **well-formed**
  value, supported or not.

**Objects** have the members `fields` names, and no others unless `closed` is
`false`. They MUST have all of `required`, and at least one of each group in
`requiredAny`: 1–8 groups, each of 2–16 members.

```json
"requiredAny": [["ids", "addresses", "identities"]]
```

**Roles:** `role` lists one or more of `root`, `signing`, `encryption` and
`file`. A key of a type [01 §4](01-encoding.md#4-algorithms) lists MUST be
allowed in one of them; a key of an unsupported type passes.

**Ratchets:** `ratchet` `true` goes only on a field of an addressable kind
with `values`, which it orders, and on one field at most. The version whose
value is last in `values` is current (§4.1), so an address moves only forward:
`revoked` in key records, or an order's `placed`, `shipped`, `delivered`.

**Targets:** `target` goes on an `id` or `address` that is a field's type or
its array's elements, and says what the record it names must be:

| Member | Value | The record named |
| --- | --- | --- |
| `author` | 1–8 paths to identities (§3.2) | is by one of those the record holds there |
| `space` | `same` | is in the record's space, or public with it |

An address shows its author and space. An id's target is checked once its
record is known, by whoever acts on it.

```json
"addresses": { "type": "array", "of": { "type": "address", "target": { "author": ["author"], "space": "same" } } }
```

**Deletes:** `deletes` `true` goes on an `id` or `address` beside a `target`
with `space` `same`, or on an `identity`, that is a field's type or its
array's elements. Publishing a record deletes the records it names there, or
all of an identity's, if its author may (§6). A record without the field
deletes nothing:

```json
"replaces": { "type": "id", "target": { "space": "same" }, "deletes": true }
```

What is deleted stays deleted, so a kind with `deletes` has `storage`
`regular`, `expires` `forbidden`, `deleters` `[]`, `publish` `store`, no
`readers`, and not `author` `null`. Its `kind-info` SHOULD say what it
deletes.

**Encrypted fields:** `encrypted` goes only on a field's type, in a kind whose
`author` isn't `null`. The field holds a value only the record's author can
open ([06 §2.2](06-encryption.md#22-encrypted-fields)). `of` is the type of
what's in it, and `key` the path (§3.2) to the name of the author's encryption
key that opens it ([06 §1](06-encryption.md#1-encryption-keys)), of type
`cid`.

```json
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

- `of` takes no `index`, `target`, `deletes` or `ratchet`, at any depth, and
  no `encrypted`: nobody else can see what's in it.
- Relays check only that the field is base64url of at least 1,161 bytes. What's
  in it never makes a record invalid, since only its author can tell.
- Whoever opens it checks the value against `of` and §1.1, as if it were the
  field's, and MUST NOT use one that fails.
- Decrypted, or to be encrypted, the field is `{ "$encrypted": <value> }`. No
  record can hold that (§1.1), so one can't be published by mistake.

**Sealed fields:** `sealed` goes only on a field's type. The field holds a
signed record that only one identity can open
([06 §2.1](06-encryption.md#21-sealed-fields)). Its members are paths (§3.2) to
what the record it's in tells of it:

| Member | The path to | Its type |
| --- | --- | --- |
| `to` | whom it's sealed to | `identity` |
| `key` | the name of their encryption key that opens it | `cid` |
| `kind` | the kind of the record inside. Optional: without it, relays aren't told | `cid` |

```json
"ciphertext": { "type": "sealed", "to": "body.to", "key": "body.key", "kind": "body.kind" }
```

- Relays check only that the field is base64url of at least 1,161 bytes.
  What's in it never makes a record invalid, since only its reader can tell.
- Decrypted, the field is `{ "$encrypted": <the record> }`, as an `encrypted`
  field is.
- What to open, and how, is all in the definition. Software MUST NOT open
  sealed fields only in kinds it knows, such as `wrap`: anyone may make
  another.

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

**Filters** are decided from the record and its definition alone, indexed or
not. Example: a key record's `allow` ([03 §1.1](03-keys.md#11-limited-keys)).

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

1. **Paths** join names with `.`, through objects and array elements
   (`media.url`), never through `map`, `ref` or unnamed members.
2. **Unions:** paths enter every variant. A tagged union's `index` is its
   tag's (`attachment.variant`). An untagged union's is its value's, in modes
   all variants allow, never `sort`. A path reached via several variants is
   indexed and sorted one way.
3. **Limits:** ≤ 32 indexed paths per definition; ≤ 256 distinct `exact` or
   `prefix` values per record, or it's invalid.
4. **Unknown modes** are allowed and skipped
   ([05 §2.4](05-relays.md#24-what-relays-index)).

### 3.5 Checking a definition

Valid when it passes this schema (as a body would) and §3.2–§3.4's rules:
`name` is hyphenated lowercase words, `slot` is present only if addressable,
`body` is an `object`, every path is one §3.2 allows where it is, `from` is
only a slot's, `ratchet` is only on one field of an addressable kind, with
`values`, `target` only on a field's `id` or `address` or its array's
elements, `encrypted` and `sealed` are only a field's type, `deletes` is only
`true`, on a field's `identity` or its array's elements, or beside a `target`
with `space` `same`, in a kind as §3.3 says, `required` and `requiredAny` name
members of their `fields`, `confirm` is only `true`, `space` `self` is only in
an addressable kind, `author` `owner` only with `space` `required` or `self`,
`author` `null` only with `storage` `regular`, `space` `forbidden`,
`deleters`, and no `scope` or `confirm`, `readers` only with `space`
`forbidden`, and no `maxLifetime` with `expires` `forbidden`.

```json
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
      "types": { "type": "map", "of": { "type": "ref", "to": "type" }, "max": 64 },
      "readers": { "type": "array", "of": { "type": "string", "max": 69 }, "min": 1, "max": 8, "unique": true },
      "scope": { "type": "array", "of": { "type": "string", "max": 69 }, "max": 8, "unique": true },
      "confirm": { "type": "boolean" }
    },
    "required": ["name", "storage", "body"]
  }
}
```

### 3.6 Checking a record against its kind

It matches `storage`, `slot` and its `from`, `space`, `author` (by
`did:null:null` exactly when `null`), `expires`/`maxLifetime`, `body` and every
type in it, all the way down, with the targets of addresses, and §3.4's
limits. An address in a field with `deletes`
is one its author may delete (§6), or in a space, one of a kind its owner or
moderators may. An identity in one is the author, or in a space, anyone.

### 3.7 Kinds relays act on

Four of the kinds §7 lists do something to other records, or to requests,
which relays carry out. What makes one valid is in its definition, as for any
kind:

| Name | Relays |
| --- | --- |
| `key` | decide what its key may still sign: `until` and revocation ([03 §5](03-keys.md#5-what-relays-and-clients-do)) |
| `auth` | authenticate a request, if its `url` is the relay's base URL ([05 §4](05-relays.md#4-authentication)); other services do too ([12](12-http-auth.md)) |
| `space` | restrict reads to members ([10 §1](10-spaces.md#1-the-space-record)) |
| `member` | grant access ([10 §3](10-spaces.md#3-members)) |

Ids are in §7. Deleting isn't one kind's: any kind may, by a field with
`deletes` (§3.3, §6).

## 4. Addresses and versions

### 4.1 Addresses

**Address** = `author` + `kind` + `slot` (+ `space`), as an `ankh:` URI.
Records at one address are versions.

**The current version** is, of all at the address:

1. those furthest along the kind's `ratchet` (§3.3), if it has one: the field's
   value is last in `values`, and having none comes before the first;
2. of these, the one with the latest `updated`;
3. of any that tie, the one with the lowest `id`.

It doesn't depend on the order they arrive in. Queries return it
([05 §2.2](05-relays.md#22-queries)).

`prev` is optional and never picks the current version:

- Relays report a version that replaced one it didn't name
  ([05 §2.1](05-relays.md#21-publishing-records)).
- `updated` MUST be later than every version `prev` names (if the clock
  isn't, use the latest plus 1 ms).

### 4.2 Choosing a slot

Reusing a slot replaces what's there (§3.2).

### 4.3 References to records

**A record refers to another by its URI**
([01 §8](01-encoding.md#8-uris)): an addressable record's address, or a
regular record's `ankh:<identity>/<id>`. What it refers to outside Ankh, it
names by URL or URI. One field, one string, compared as a string: queries
and joins use it as it is (`meta.uri`,
[05 §2.2](05-relays.md#22-queries)).

What else it knows of them goes in `refs`, which isn't indexed:

```json
{ "quote": "ankh:did:key:uoCQ1CJy…dKsw/<article>/why-ankh",
  "refs": [{ "uri": "ankh:did:key:uoCQ1CJy…dKsw/<article>/why-ankh",
             "id": "bafkreiaaa3…a4",
             "relays": ["https://relay.example.com"] }] }
```

| Member | Required | Meaning |
| --- | --- | --- |
| `uri` | yes | A URI the body names |
| `id` | no | The version seen |
| `relays` | no | ≤ 4 hint URLs ([05 §1.1](05-relays.md#11-relay-urls)), Ankh relays or another protocol's |
| `protocol` | no | What an https URI speaks besides the web, so clients fetch it so: `activitypub` |

`refs` describes a URI wherever the body names it, in any field or facet
([08 §8](08-conventions.md#8-facets)), once.

An entry whose `uri` the body doesn't name, or whose `id` isn't of that URI's
record, says nothing. Clients MUST NOT rely on `relays`.

URIs outside Ankh have one form each, so they compare: URLs as the URL
Standard serializes them, without a fragment; Nostr events, addresses and people as
`nostr:note1…`, `nostr:naddr1…` and `nostr:npub1…`, with no relays in them
(not `nevent1…` or `nprofile1…`): the relays go in `refs`.

### 4.4 Rules for storing versions

1. Accept any version unless deleted (§6), with or without `prev`.
2. Each `prev` version the store has MUST share the address, have an
   earlier `updated`, and a `published` no earlier. Else `invalid`.
3. Keep `published` from the version replaced (SHOULD).
4. A version is **overwritten** if one that doesn't name it in `prev` becomes
   current in its place, or was current when it arrived. Relays MUST keep it
   for at least 7 days from then, unless it's deleted, expires, goes with
   its address ([05 §5.1](05-relays.md#51-which-records-it-takes)), or is named
   in a `prev` that arrives: whoever overwrote it may not have seen it, and needs
   it to merge.
5. Other old versions MAY be kept.

### 4.5 Order

Sort by `published`, so edits don't bump records.

## 5. Expiration

- After `expires`, the record is invalid and stores MUST NOT serve it.
- Relays MAY only pass on records expiring within a minute.
- Kinds with `publish` `pass` are only passed to live subscribers
  ([05 §2.5](05-relays.md#25-subscriptions)). Kinds with `publish` `refuse`
  are used only where the protocol carries them, as `auth` records are in
  requests: relays refuse them published, with `invalid`.

## 6. Deletion

A **deletion** is a record that names others in a field with `deletes`
(§3.3): regular records by id, or addresses, in its space or none; or
identities, for all of their records (§6.1). It deletes those its author may:

| Who | May delete |
| --- | --- |
| Whoever the kind's `deleters` name (§3.2), by default the author | a regular record, by id |
| Whoever they name by `author` or `slot`, by default the author | an address |
| In a space, its owner and moderators | anyone's of either, by [10 §4](10-spaces.md#4-removal) |

Whatever its kind, a deletion does the same, and the kinds of what it names
say who may. The kind `deletion` is for only deleting:

```json
{
  "name": "deletion",
  "storage": "regular",
  "expires": "forbidden",
  "deleters": [],
  "body": {
    "type": "object",
    "fields": {
      "ids": {
        "type": "array",
        "of": { "type": "id", "target": { "space": "same" }, "deletes": true },
        "min": 1, "max": 256, "unique": true, "index": ["exact"]
      },
      "addresses": {
        "type": "array",
        "of": { "type": "address", "target": { "space": "same" }, "deletes": true },
        "min": 1, "max": 256, "unique": true, "index": ["exact"]
      },
      "identities": {
        "type": "array",
        "of": { "type": "identity", "deletes": true },
        "min": 1, "max": 256, "unique": true, "index": ["exact"]
      },
      "content": { "type": "string" }
    },
    "requiredAny": [["ids", "addresses", "identities"]]
  }
}
```

- Naming an address its author may not delete makes a deletion `invalid`
  (§3.6); in a space, [10 §4](10-spaces.md#4-removal) says who may.
- An id of an addressable version, or of a record the deletion's author may
  not delete, deletes nothing. A relay that gets the deletion first keeps it,
  and checks when the record arrives.
- **Deletions are public**, even of records with `readers`: anyone sees who
  deleted which id, or which address, which shows its kind and slot.
- **Stores remove** named ids and every version at each address with
  `published` ≤ the deletion's, keep the deletion as a tombstone, and refuse
  them again with `deleted`. A later `published` starts the address over.
- Relays MUST keep every deletion that deleted something they had, or it could
  come back, and SHOULD keep the rest, but those §6.1 removes. They pass them
  on. `meta.deletes` finds them, of every kind
  ([05 §2.2](05-relays.md#22-queries)): `{"meta.deletes": {"$exists": true}}`,
  or with an id, address or identity, what deleted it.
- Clients SHOULD use the kind `deletion` unless a record says more than that
  something is gone: relays ask less of it
  ([05 §4.1](05-relays.md#41-challenges), [10 §6.1](10-spaces.md#61-publishing)).

### 6.1 Deleting everything

Someone who wants to be forgotten names themselves:

```json
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<deletion>",
  "published": "2026-12-23T12:00:00.000Z",
  "body": { "identities": ["did:key:uoCQVf6g…tppw"] },
  …
}
```

A deletion that names an identity deletes these, if `published` ≤ its own:

| It names | In | It deletes |
| --- | --- | --- |
| Its author | no space | every record they may delete, public or in any space, and their public deletions |
| Its author | a space | every record they may delete in that space |
| Someone else | a space | every record that identity wrote there that its author may remove, as owner or moderator ([10 §4](10-spaces.md#4-removal)) |
| Someone else | no space | nothing: it is `invalid` (§3.6) |

- **What they may delete** is every record whose kind's `deleters` name them:
  by default all they wrote, and also what others wrote that names them, such
  as wraps to them ([06 §3](06-encryption.md#3-wraps)). An owner's or
  moderator's power over others' records doesn't count.
- It goes by `published`, which edits keep: every version at an address goes,
  or none. What they publish later is taken as usual.
- **Stores remove** them all, remember the identity and the time, and refuse
  with `deleted` any that arrive later, whether or not they had them.
- **Public deletions go too**, whatever their kinds say in `deleters`: a
  public deletion reaches only what this one does. In a space they stay, since
  a moderator's may have removed others' records.
- **What stays:** key records, which verify the deletion itself, and all
  others of kinds with `deleters` `[]`; and what others wrote about them.
- A space's record is its owner's, so an owner who deletes everything, or
  everything in the space, deletes the space
  ([10 §5](10-spaces.md#5-deleting-a-space)).
- It is for every relay: it can't name some of them. Clients SHOULD send it to
  each relay that may have the identity's records.
- Relays that don't follow it, and people who kept copies, still have them.

## 7. Kinds this specification defines

| Name | Id | Storage, slot | Defined in |
| --- | --- | --- | --- |
| `key` | `bafkreighfywmsde5k5p6xnrh5kdxkv3w4e2gnhexfvqnenbojgn7i3bolm` | addressable, the name of the key it issues | [03 §1](03-keys.md#1-the-key-record) |
| `deletion` | `bafkreiaotke7h5ldz6s7lkpyqsifiaexb4lvkaemgc7u67evkiecw7ui2e` | regular | §6 |
| `auth` | `bafkreigajx7wow6ml5yhvoflkdngzhykrrisenvyulgjewzihcfn57dj44` | regular | [12 §1](12-http-auth.md#1-the-auth-record) |
| `space` | `bafkreigi5su2sozicslzrdmc5z347tnnr7kbab5sh5qknpmofwb7zxowva` | addressable, the owner's choice | [10 §1](10-spaces.md#1-the-space-record) |
| `member` | `bafkreic2ovcjzljh7rbuj3pebtsc3h4ewya4q7upsp6dqrrh6r5o44t2ju` | addressable, the member's identity | [10 §3](10-spaces.md#3-members) |
| `profile` | `bafkreicfgmrywtnd4pijjpsknsohqjxjmmpul6o6czpldaqkd2hb6exdim` | addressable, `""` | §7.1 |
| `payment-methods` | `bafkreierof6ocz3n2yjdufzirvseejmat6m44vs5zvly4t6crpqnn7ojlm` | addressable, `""` | §7.4 |
| `kind-info` | `bafkreidzomchbirvhaefg3jjy6v3zlir7rqte5p67xoe5pncgxoivlvl24` | addressable, the kind it describes | §7.2 |
| `encryption-key` | `bafkreidfminih7m5he6p4wyax42g7vimlxhs2ks63tojnofhhg64aglc2i` | addressable, the name of the key | [06 §1](06-encryption.md#1-encryption-keys) |
| `channel-message` | `bafkreiccgsx3dcpmvasnyghmgtenkra26fryqvvx3ezuepnpqgpzttms64` | regular | [09 §2](09-channels.md#2-the-channel-message-kind) |
| `wrap` | `bafkreicgydnwckku547bccwn4ncantvhab3xbqq3sm64xjmwglfjhclxgm` | regular, by nobody | [06 §3](06-encryption.md#3-wraps) |
| `message` | `bafkreidzqdkvskqebz2vswrt4k3tryg5tyrdlpzbkr42hmhlbhlbqgxdcq` | regular, never published | [06 §4](06-encryption.md#4-messages) |
| `post` | `bafkreihzvzxylwnhslrlzls4vhhp3jyfeacnldaecej5d33vunmvmd5wtu` | addressable, random | §7.3 |
| `comment` | `bafkreiavysfqneqeq6x3zcfs3kiw2eoebzjuf2zj4qamy3ijdgvhb3i45u` | addressable, random | §7.3 |
| `site` | `bafkreiguxjekpsmiy2nqdu6lacw5ryavlcionj3wcsnuefgf23cgrosrzi` | addressable, `""` or the site's name | [11 §1](11-sites.md#1-the-site-record) |

Relays MUST ship with all of them ([05 §6](05-relays.md#6-kinds)), and act
on `key`, `auth`, `space` and `member` (§3.7). The [test
vectors](../ref/vectors/) hold each definition.

### 7.1 Profiles

Slot `""`; bio in `content`. Fields: `name`, `avatar` and `banner` (an
`avatar` and an `image`, [08 §3](08-conventions.md#3-media)), `website`, `bot`. How to pay its
author is in their payment methods (§7.4), so a profile stays small.

```json
{
  "name": "profile",
  "storage": "addressable",
  "slot": { "type": "string", "max": 0 },
  "types": {
    "avatar": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 131072 },
        "width": { "type": "integer", "min": 1 },
        "height": { "type": "integer", "min": 1 },
        "thumbhash": { "type": "base64url", "min": 23, "max": 48 },
        "alt": { "type": "string", "max": 4000 }
      },
      "required": ["url", "type", "cid", "size", "width", "height", "thumbhash"]
    },
    "image": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 524288 },
        "width": { "type": "integer", "min": 1 },
        "height": { "type": "integer", "min": 1 },
        "thumbhash": { "type": "base64url", "min": 23, "max": 48 },
        "alt": { "type": "string", "max": 4000 },
        "full": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "width": { "type": "integer", "min": 1 },
            "height": { "type": "integer", "min": 1 }
          },
          "required": ["url", "type", "cid", "size", "width", "height"]
        }
      },
      "required": ["url", "type", "cid", "size", "width", "height", "thumbhash"]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "name": { "type": "string", "max": 256, "index": ["prefix", "text"] },
      "avatar": { "type": "ref", "to": "avatar" },
      "banner": { "type": "ref", "to": "image" },
      "website": { "type": "url", "max": 2048 },
      "bot": { "type": "boolean" },
      "content": { "type": "string", "max": 10000, "index": ["text"] }
    }
  }
}
```

### 7.2 Kind information

Docs for a kind, slot = the kind's id. `definition` is its definition, in
canonical form ([01 §1](01-encoding.md#1-json-and-canonical-form)), as a string.
It's how to find those of kinds that relays never hold a record of, such as
ones only published sealed ([06 §2.1](06-encryption.md#21-sealed-fields)), and
SHOULD be given for them. Whoever uses it MUST check that its CID is the slot,
and otherwise ignore it; relays don't check. `fallback` lists paths
(§3.2), the first of which that a record has is what to show of it where its
kind is unknown; `replacedBy` names successors. Anyone may publish
one. Find kinds by searching them:
`{"where": {"kind": <kind-info>, "body.title": {"$prefix": "Post"}}}`.

```json
{
  "name": "kind-info",
  "storage": "addressable",
  "slot": { "type": "cid" },
  "types": {
    "avatar": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 131072 },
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
      "title": { "type": "string", "max": 128, "index": ["prefix", "text"] },
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
      "content": { "type": "string", "index": ["text"] },
      "fields": { "type": "map", "of": { "type": "string" } },
      "definition": { "type": "string", "max": 65536 },
      "status": { "type": "string", "values": ["active", "deprecated"], "index": ["exact"] },
      "replaces": { "type": "array", "of": { "type": "cid" }, "unique": true, "index": ["exact"] },
      "replacedBy": { "type": "array", "of": { "type": "cid" }, "unique": true, "index": ["exact"] },
      "fallback": { "type": "array", "of": { "type": "string", "max": 69 }, "min": 1, "max": 8, "unique": true },
      "icon": { "type": "ref", "to": "avatar" },
      "links": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 16 }
    }
  }
}
```

### 7.3 Posts and comments

A **post** starts a thread and answers nothing: §3.2 defines it. A
**comment** answers one thing, a record of any kind or something outside
Ankh, by its URI (§4.3), and adds three fields to a post's:

- `parent`: what it answers.
- `ancestors`: every URI above it, the first of its thread first and
  `parent` last; ≤ 32. Deeper, keep the first and the nearest 31.
- `depth`: 1 if it answers the first of its thread, else its parent's plus
  1. It stays true when `ancestors` is cut.
- It SHOULD mention the author of `parent`, if a record, so they are told
  ([08 §2](08-conventions.md#2-common-fields)).

Both keep `content` plain text, and mark ranges of it in `facets`
([08 §8](08-conventions.md#8-facets)): a mention, a link or a topic, by code
points. `mentions` names people by URI, an Ankh identity or an account
elsewhere, and `mentions` and `topics` stay what queries find:

```json
"body": {
  "content": "🚀 Thanks @ivy and @fiatjaf: ankh.dev/why #Quantum",
  "mentions": ["did:key:uoCQ1CJy…dKsw", "nostr:npub180cvv07t…jh6w6"],
  "topics": ["quantum"],
  "facets": [
    { "start": 9, "end": 13, "feature": { "variant": "mention", "uri": "did:key:uoCQ1CJy…dKsw" } },
    { "start": 18, "end": 26, "feature": { "variant": "mention", "uri": "nostr:npub180cvv07t…jh6w6" } },
    { "start": 28, "end": 40, "feature": { "variant": "link", "uri": "https://ankh.dev/why-ankh-uses-falcon" } },
    { "start": 41, "end": 49, "feature": { "variant": "topic", "topic": "quantum" } }
  ]
}
```

| Finds | Query |
| --- | --- |
| A thread | `{"body.ancestors": <first>}` |
| Replies to one thing | `{"body.parent": <uri>}` |
| Everything under a comment, however deep | `{"body.ancestors": <comment's URI>}` |
| A thread to depth 3 | `{"body.ancestors": <first>, "body.depth": {"$lte": 3}}`; under a comment at depth d, `d + 3` |
| A thread a level at a time | `"sort": {"body.depth": 1}` with a `limit` |
| Comments on someone's posts | `{"body.parent": {"$in": {"$from": {"kind": <post>, "author": …}, "$select": "meta.uri"}}}` |

```json
{
  "name": "comment",
  "storage": "addressable",
  "slot": { "type": "string" },
  "types": {
    "image": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 524288 },
        "secret": { "type": "key", "role": ["file"] },
        "width": { "type": "integer", "min": 1 },
        "height": { "type": "integer", "min": 1 },
        "thumbhash": { "type": "base64url", "min": 23, "max": 48 },
        "alt": { "type": "string", "max": 4000 },
        "full": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "secret": { "type": "key", "role": ["file"] },
            "width": { "type": "integer", "min": 1 },
            "height": { "type": "integer", "min": 1 }
          },
          "required": ["url", "type", "cid", "size", "width", "height"]
        }
      },
      "required": ["url", "type", "cid", "size", "width", "height", "thumbhash"]
    },
    "media": {
      "type": "union",
      "tag": "variant",
      "variants": {
        "image": { "type": "ref", "to": "image" },
        "video": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "video/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "secret": { "type": "key", "role": ["file"] },
            "width": { "type": "integer", "min": 1 },
            "height": { "type": "integer", "min": 1 },
            "durationMs": { "type": "integer", "min": 1 },
            "poster": { "type": "ref", "to": "image" },
            "alt": { "type": "string", "max": 4000 },
            "renditions": {
              "type": "array",
              "of": {
                "type": "object",
                "fields": {
                  "url": { "type": "url", "max": 2048 },
                  "type": { "type": "string", "max": 64, "pattern": "video/[a-z0-9.+\\-]+" },
                  "cid": { "type": "cid" },
                  "size": { "type": "integer", "min": 1 },
                  "secret": { "type": "key", "role": ["file"] },
                  "width": { "type": "integer", "min": 1 },
                  "height": { "type": "integer", "min": 1 }
                },
                "required": ["url", "type", "cid", "size", "width", "height"]
              },
              "min": 1,
              "max": 8
            }
          },
          "required": ["url", "type", "cid", "size", "width", "height", "durationMs", "poster"]
        },
        "audio": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "audio/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "secret": { "type": "key", "role": ["file"] },
            "durationMs": { "type": "integer", "min": 1 },
            "alt": { "type": "string", "max": 4000 }
          },
          "required": ["url", "type", "cid", "size", "durationMs"]
        },
        "file": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 255, "pattern": "[a-z0-9!#$&^_.+\\-]+/[a-z0-9!#$&^_.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 0 },
            "secret": { "type": "key", "role": ["file"] },
            "name": { "type": "string", "min": 1, "max": 255 },
            "alt": { "type": "string", "max": 4000 }
          },
          "required": ["url", "type", "cid", "size", "name"]
        }
      }
    },
    "facet": {
      "type": "object",
      "fields": {
        "start": { "type": "integer", "max": 100000 },
        "end": { "type": "integer", "min": 1, "max": 100000 },
        "feature": {
          "type": "union",
          "tag": "variant",
          "variants": {
            "mention": { "type": "object", "fields": { "uri": { "type": "url", "max": 2048 } }, "required": ["uri"] },
            "link": { "type": "object", "fields": { "uri": { "type": "url", "max": 2048 } }, "required": ["uri"] },
            "topic": { "type": "object", "fields": { "topic": { "type": "string", "max": 64 } }, "required": ["topic"] }
          }
        }
      },
      "required": ["start", "end", "feature"]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 256, "unique": true, "index": ["exact"] },
      "topics": { "type": "array", "of": { "type": "string", "max": 64 }, "max": 32, "unique": true, "index": ["exact"] },
      "parent": { "type": "url", "max": 2048, "index": ["exact"] },
      "ancestors": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 32, "unique": true, "index": ["exact"] },
      "depth": { "type": "integer", "min": 1, "index": ["exact", "sort"] },
      "quote": { "type": "url", "max": 2048, "index": ["exact"] },
      "language": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*", "index": ["exact"] },
      "contentWarning": { "type": "string", "max": 1000 },
      "media": { "type": "array", "of": { "type": "ref", "to": "media" }, "max": 20 },
      "refs": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "uri": { "type": "url", "max": 2048 },
            "id": { "type": "id" },
            "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 4, "unique": true },
            "protocol": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }
          },
          "required": ["uri"]
        },
        "max": 64
      },
      "facets": { "type": "array", "of": { "type": "ref", "to": "facet" }, "max": 256 }
    },
    "required": ["content", "parent", "ancestors", "depth"]
  }
}
```

### 7.4 Payment methods

Slot `""`. `methods` lists how to pay the author, each a URI of its
scheme's own, the one to use first first: `lightning:` with a Lightning
address or an LNURL, `bitcoin:` ([BIP 21](https://github.com/bitcoin/bips/blob/master/bip-0021.mediawiki)),
`monero:`, `ethereum:` ([EIP-681](https://eips.ethereum.org/EIPS/eip-681)).

- A client offers the first it can pay, and ignores the rest.
- Methods are public and stay put, so an on-chain one SHOULD be an address
  that can be paid many times unlinked: a silent-payment address (`sp1…`,
  [BIP 352](https://github.com/bitcoin/bips/blob/master/bip-0352.mediawiki)),
  not an address every payment would reuse.
- A wallet's key can be limited to this kind
  ([03 §1.1](03-keys.md#11-limited-keys)), so it keeps them current and can't
  touch the rest.

```json
"body": {
  "methods": [
    "lightning:heidi@getalby.com",
    "bitcoin:sp1qqgste7k9hx0qftg6qmwlkqtwuy6cycyavzmzj85c6qdfhjdpdjtdgqjuexzk6murw56suy3e0rd2cgqvycxttddwsvgxe2usfpxumr70xc9pkqwv",
    "monero:4AdUndXHHZ6cfufTMvppY6JwXNouMBzSkbLYfpAV5Usx3skxNgYeYTRj5UzqtReoS44qo9mtmXCqY45DJ852K5Jv2684Rge"
  ]
}
```

```json
{
  "name": "payment-methods",
  "storage": "addressable",
  "slot": { "type": "string", "max": 0 },
  "body": {
    "type": "object",
    "fields": {
      "methods": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 16, "unique": true }
    },
    "required": ["methods"]
  }
}
```

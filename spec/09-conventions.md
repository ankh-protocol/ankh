# 09 Conventions

**TL;DR:** how kinds SHOULD name and shape common things, so one query
(`{"body.mentions": <me>}`) works across kinds and clients can show kinds
they don't know. Relays enforce none of it; the kinds this spec defines
follow it.

## 1. Names

- **camelCase** ([04 §1.1](04-records.md#11-the-body)): `contentWarning`.
- Plurals for arrays (`mentions`, `links`), singular otherwise (`reply`).
- **Units in the name** when not obvious: `durationMs`, `distanceM`. `size`
  is bytes. No floats: integers in the smallest unit (msat, cents, ms, m).
- Kind `name`s: lowercase, hyphenated, Nostr's name where there is one
  (`post`, `reaction`, `repost`, `article`).
- A tagged union's tag ([04 §3.3](04-records.md#33-types)) is `variant`;
  variants are named for what they hold (`image`, `poll`, `link`).
- Members added to open bodies or objects: names that won't collide
  (`dittoTheme`, not `theme`).

## 2. Common fields

Use these names, types and indexes for these meanings, and not for others:

| Field | Type | Index | Meaning |
| --- | --- | --- | --- |
| `content` | `string` | `text` | Main text. Plain, unless `kind-info` says Markdown. |
| `title` | `string` | `prefix`, `text` | Title of a work. |
| `name` | `string` | `prefix`, `text` | Name of a person, group or thing. |
| `summary` | `string` | `text` | A sentence or two about it. |
| `mentions` | `array` of `identity`, `unique` | `exact` | Identities named; clients notify them. |
| `topics` | `array` of `string`, `unique` | `exact` | Hashtags: lowercase, no `#`. |
| `reply` | reference (§4) | `exact` on its members | The record this directly answers. |
| `root` | reference | `exact` on its members | First record of the thread. |
| `quote` | reference | `exact` on its members | A quoted record. |
| `language` | `string` | `exact` | BCP 47 tag ([RFC 5646](https://www.rfc-editor.org/rfc/rfc5646)) of `content`: `en`, `pt-BR`. |
| `contentWarning` | `string` | | Why to hide `content`; empty for no reason. |
| `links` | `array` of `url` | | Related web pages. |
| `image` | media (§3) | | The one image that stands for it. |
| `media` | `array` of media (§3) | | Attached files, in order. |
| `start`, `end` | `timestamp` | `exact` | When, in UTC ([01 §7](01-encoding.md#7-timestamps)). |
| `timezone` | `string` | | IANA zone to show times in: `America/Chicago`. |
| `geohash` | `string`, with a pattern | `exact`, `prefix` | [Geohash](https://en.wikipedia.org/wiki/Geohash); `$prefix` finds what's near. |
| `amount` | `integer` | `exact` | Money, in the smallest unit of `currency`. |
| `currency` | `string` | `exact` | `msat` (millisatoshis) or ISO 4217 (`USD`, in cents). |

`reply`/`root` follow NIP-10: a reply to a reply names both; a reply to the
root names it as both. In a `reply`, either may be a URL instead, for what
isn't a record ([04 §7.3](04-records.md#73-posts-and-replies)).

Typical constraints:

```json
{
  "content": { "type": "string", "max": 100000, "index": ["text"] },
  "title": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
  "mentions": { "type": "array", "of": { "type": "identity" }, "max": 256, "unique": true, "index": ["exact"] },
  "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lo}\\p{N}_]+" }, "max": 32, "unique": true, "index": ["exact"] },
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
  "language": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*", "index": ["exact"] },
  "geohash": { "type": "string", "min": 1, "max": 12, "pattern": "[0-9b-hjkmnp-z]+", "index": ["exact", "prefix"] }
}
```

## 3. Media

Every file a record points to is a **media object**:

| Member | Type | Required | Meaning |
| --- | --- | --- | --- |
| `url` | `url` | yes | Where to fetch it. |
| `type` | `string` | no | Media type: `image/jpeg`. |
| `hash` | `cid` | no | SHA-256 of the file as a `raw` CID ([01 §2](01-encoding.md#2-hashing)); same hash Blossom uses in hex. |
| `size` | `integer` | no | Bytes. |
| `width`, `height` | `integer` | no | Pixels. |
| `durationMs` | `integer` | no | Length of sound or video. |
| `alt` | `string` | no | Description for those who can't see or hear it. |
| `placeholder` | `string` | no | A [BlurHash](https://blurha.sh/). |

Declare it once as a named type:

```json
{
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
    "image": { "type": "ref", "to": "media" },
    "media": { "type": "array", "of": { "type": "ref", "to": "media" }, "max": 20 }
  }
}
```

Single pictures (an avatar, an icon) are media objects named for what they are.

## 4. Storage, references and slots

- **Make kinds addressable** by default. Regular only when records must
  never change: deletions ([04 §6](04-records.md#6-deletion)),
  authentications ([05 §4](05-relays.md#4-authentication)).
- A field that refers to a record is a **reference**
  ([04 §4.3](04-records.md#43-references-to-records)), written out in each
  field as `reply` is in §2 (indexes can't reach through a named type,
  [04 §3.4](04-records.md#34-indexes)):

  | Member | Type | Required | Meaning |
  | --- | --- | --- | --- |
  | `author` | `identity` | yes | Whose record. |
  | `kind` | `cid` | yes | Its kind. |
  | `id` | `id` | yes | The record, or the version of the address, seen. |
  | `slot` | `string` | if addressable | Makes it a reference to the address. |
  | `space` | `address` | if in a space | Its space ([11 §2](11-spaces.md#2-records-in-a-space)). |
  | `relays` | `array` of `url` | no | Up to four relay hints. |

  Records get references; people get `identity`. Never one field for both.
- **A kind about one target** (follow, reaction, repost, report) puts the
  target's identity or address in the slot, so there's one per author per
  target and deleting undoes it ([04 §3.2](04-records.md#32-definitions)).
  Targets are people or records, not both: two report kinds.

| Pattern | Slot | Examples |
| --- | --- | --- |
| One per author | `""` | profiles, settings, relay lists |
| Named | author's choice; for links, a pattern like `[a-z0-9]+(-[a-z0-9]+)*` | articles, lists |
| New each time | random, unique among the author's slots of the kind | posts, comments, messages |

**New-each-time slots** SHOULD be 13 random characters from lowercase
base32 (`a`–`z`, `2`–`7`; [01 §2](01-encoding.md#2-hashing)), 65 bits.
Reusing one overwrites a record ([04 §4.1](04-records.md#41-addresses)).

## 5. Indexes

- `exact`: `mentions`, and the `author`, `kind`, `slot`, `space`, `id` of
  every reference queries follow (`reply`, `root`, `quote`…).
- `prefix` + `text`: names, titles. `text`: `content`, `summary`.
- `exact` what people filter by (`topics`, `start`, `amount`); add `sort` for
  what they sort by. Nothing else: indexes cost every relay and can't change
  without a new kind.

## 6. Patterns

Use `pattern` ([04 §3.3](04-records.md#33-types)) for fixed forms: codes,
hashes, slugs, foreign IDs. Never for human text.

## 7. Kinds over time

- Publish a `kind-info` for every kind
  ([04 §7.2](04-records.md#72-kind-information)): `title`, `summary`, field
  meanings, `fallback`.
- Kinds never change. To change one: new definition, `replaces` ↔
  `replacedBy`, then `deprecated`. Read both with
  `{"kind": {"$in": [<old>, <new>]}}`.
- For extensibility without a new kind, leave a body, object or tagged union
  open ([04 §3.3](04-records.md#33-types)). Extras are stored but not checked
  or indexed.

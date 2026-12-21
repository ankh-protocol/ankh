# 09 Conventions

Anyone can define a kind ([04 §5](04-records.md#5-kinds)), and nothing makes
two kinds name the same thing the same way. This document recommends how
they should, so that what works for one kind works for others:

- **Queries across kinds.** "Everything that mentions me" is one query,
  `{"body.mentions": <me>}`, only if every kind that mentions people calls
  the field `mentions`, gives it the same type, and indexes it the same way
  ([05 §2.2](05-relays.md#22-queries)).
- **Kinds a client doesn't know.** A client that finds `title`, `content`
  and `image` in an unfamiliar kind can still show something sensible.
- **Porting from Nostr.** Each tag Nostr uses across many kinds has one
  name here.

Relays enforce none of this. A kind that departs from it is still valid; it
just works with fewer apps. Definitions SHOULD follow it unless they have a
reason not to, and the kinds this specification defines do.

## 1. Names

- **camelCase**, as member names must be ([04 §1.1](04-records.md#11-the-body)):
  `contentWarning`, `durationMs`.
- **Plurals for arrays**, singular names for single values: `mentions`,
  `topics`, `links`; `reply`, `image`.
- **Units in the name** when a number has one and it isn't obvious:
  `durationMs`, `distanceM`; a `size` is always in bytes. Ankh has no floating
  point, so quantities are integers in their smallest unit: millisatoshis,
  cents, milliseconds, meters.
- **Kinds' `name`s** are lowercase words joined by hyphens, and the name
  Nostr uses where there is one: `post`, `reaction`, `repost`, `article`.
- **`variant` for tags.** A tagged union's tag
  ([04 §5.3](04-records.md#53-types)) is `variant`, so a client can tell
  which variant a value is without knowing its kind, and variants are named
  for what they hold: `image`, `poll`, `link`.
- **Names that won't collide** for members a kind doesn't name, in a body or
  object that isn't closed ([04 §5.3](04-records.md#53-types)). Other apps
  may add the same name to the same records, meaning something else, and
  nothing checks either: a name that says whose it is or exactly what it
  holds, `dittoTheme` rather than `theme`, is less likely to be taken.

## 2. Common fields

A kind with a field that means one of these SHOULD give it this name, type
and index, and SHOULD NOT use these names for anything else:

| Field | Type | Index | Meaning |
| --- | --- | --- | --- |
| `content` | `string` | `text` | The main text a person reads. Plain text, with URLs as they are, unless the kind's `kind-info` says it's Markdown. |
| `title` | `string` | `prefix`, `text` | The title of a work: an article, a list, a gathering. |
| `name` | `string` | `prefix`, `text` | The name of a person, group or thing. |
| `summary` | `string` | `text` | A sentence or two about it. |
| `mentions` | `array` of `identity`, `unique` | `exact` | Identities the record names, whom clients notify. |
| `topics` | `array` of `string`, `unique` | `exact` | Hashtags: lowercase, without `#`. |
| `reply` | reference (§4) | `exact` on its members | The record this answers directly. |
| `root` | reference | `exact` on its members | The first record of the thread `reply` is in. |
| `quote` | reference | `exact` on its members | A record quoted. |
| `language` | `string` | `exact` | The language of `content`, as a BCP 47 tag ([RFC 5646](https://www.rfc-editor.org/rfc/rfc5646)): `en`, `pt-BR`. |
| `contentWarning` | `string` | | Why clients hide `content` until the reader asks; empty for no reason given. |
| `links` | `array` of `url` | | Web pages it relates to, in order. |
| `image` | media (§3) | | The one image that stands for it: a cover, a logo. |
| `media` | `array` of media (§3) | | Files attached to it, in order. |
| `start`, `end` | `timestamp` | `exact` | When something happens, in UTC ([01 §7](01-encoding.md#7-timestamps)). |
| `timezone` | `string` | | The IANA time zone to show `start` and `end` in: `America/Chicago`. |
| `geohash` | `string`, with a pattern | `exact`, `prefix` | Where it is, as a [geohash](https://en.wikipedia.org/wiki/Geohash), so that `$prefix` finds what's near. |
| `amount` | `integer` | `exact` | An amount of money, in the smallest unit of `currency`. |
| `currency` | `string` | `exact` | `msat` for bitcoin, in millisatoshis, or an ISO 4217 code: `USD`, in cents. |

`reply` and `root` follow Nostr's NIP-10 markers: a reply to a reply names
both, a reply to the first record names it as both.

Typical constraints, for definitions to copy:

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

Every file a record points to, an image, a video, a sound, a document, is a
**media object**, of one shape wherever it appears:

| Member | Type | Required | Meaning |
| --- | --- | --- | --- |
| `url` | `url` | yes | Where to fetch it. |
| `type` | `string` | no | Its media type: `image/jpeg`, `video/mp4`. |
| `hash` | `cid` | no | The SHA-256 of the file, as a CID of bytes, `raw` ([01 §2](01-encoding.md#2-hashing)), so that clients can check what they fetched, and find copies elsewhere: Blossom servers name files by the same hash in hex. |
| `size` | `integer` | no | Its size in bytes. |
| `width`, `height` | `integer` | no | Its size in pixels, for images and video, so clients can make room before it loads. |
| `durationMs` | `integer` | no | Its length, for sound and video. |
| `alt` | `string` | no | A description for those who can't see or hear it. |
| `placeholder` | `string` | no | A [BlurHash](https://blurha.sh/) to show while it loads. |

Definitions declare it once, as a named type, and refer to it:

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

A field that is one picture of something, a profile's avatar, a group's
icon, is a media object too, named for what it is.

## 4. Storage, references and slots

- **Kinds are addressable unless there's a good reason for them not to be.**
  An addressable record can be fixed, rolled back, merged and deleted by
  address, and allowing it costs nothing: a reference that mustn't move pins
  the version it saw. A kind is regular only when its records must never
  change: a deletion, which has to be final for relays to act on it
  ([04 §8](04-records.md#8-deletion)), or an authentication, which proves
  something once ([05 §4](05-relays.md#4-authentication)). Being seldom
  edited isn't a reason: posts, comments and messages rarely change, but
  their authors fix typos.
- A field that refers to a record is a **reference**, an object of one shape
  wherever it appears ([04 §6.3](04-records.md#63-references-to-records)):

  | Member | Type | Required | Meaning |
  | --- | --- | --- | --- |
  | `author` | `identity` | yes | Whose record it is. |
  | `kind` | `cid` | yes | Its kind. |
  | `id` | `id` | yes | The record seen: a regular record, or the version of an address. |
  | `slot` | `string` | if addressable | With it, the reference is to the address. |
  | `space` | `address` | if in a space | The space it is in ([11 §2](11-spaces.md#2-records-in-a-space)). |
  | `relays` | `array` of `url` | no | Up to four relays where it was found, as hints. |

  Definitions write it out in each field, since an index can't be reached
  through a named type ([04 §5.4](04-records.md#54-indexes)):

  ```json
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
  }
  ```

  A field refers to records or to people, never either: references for
  records, `identity` for people, as `mentions` does.
- A kind that is about one thing, a follow, a reaction, a repost, a report,
  puts that thing in its slot, not in a field: then each author has at most
  one per target, and deleting it undoes it
  ([04 §5.2](04-records.md#52-definitions)). The slot is the identity, or
  the record's address. A kind is about people or about records: a report
  of a record and a report of an identity are two kinds.
- **One per author**, what Nostr calls a replaceable event, is an addressable
  kind whose slot is `""`: profiles, settings, relay lists.
- **Named**, what Nostr calls a parameterized replaceable or addressable
  record, is an addressable kind whose slot the author chooses: articles,
  lists. A slot meant to appear in links SHOULD have a pattern, such as
  `[a-z0-9]+(-[a-z0-9]+)*`.
- **New each time**, for things there can be many of, posts, comments, chat
  messages, is an addressable kind whose slot is a `string` the client makes
  up at random when the record is first published. It needs only to differ
  from the author's other slots of that kind, and a client that repeats one
  forks the address rather than overwriting it
  ([04 §6.1](04-records.md#61-addresses)). Clients SHOULD
  use 13 characters drawn at random from base32's alphabet in lowercase,
  `a`–`z` and `2`–`7` ([01 §2](01-encoding.md#2-hashing)), 65 bits, which
  even an author of a million posts is unlikely ever to repeat, and which
  an address writes as they are ([01 §8](01-encoding.md#8-uris)).

## 5. Indexes

- Index `exact` every reference that queries or joins follow: `mentions`,
  and the `author`, `kind`, `slot`, `space` and `id` of `reply`, `root`,
  `quote` and the like, so that relays can find replies to an address whatever version
  they saw ([04 §6.3](04-records.md#63-references-to-records)).
- Index names and titles `prefix` and `text`; `content` and `summary` `text`.
- Index what people filter by, `topics`, `start`, `amount`, `exact`, and
  what they sort by, a `start` or a `price`, `sort` too, and nothing else.
  Every indexed value costs every relay that keeps the record, and a kind's
  index can never be changed without making a new kind.
- Don't index large arrays of numbers, binary data, or URLs nobody looks up.

## 6. Patterns

Use `pattern` ([04 §5.3](04-records.md#53-types)) for strings that have a
fixed form: codes, hashes, slugs, identifiers from other systems. Don't use
it to restrict what people write: names and text in every language belong in
fields without one.

## 7. Kinds over time

- Publish a `kind-info` for every kind ([04 §10.2](04-records.md#102-kind-information)),
  with a `title`, a `summary`, what each field means, and the `fallback`
  field clients that don't know the kind should show.
- A kind never changes. To fix or extend one, publish a new definition, list
  the old kind in the new one's `replaces`, and the new kind in the old one's
  `replacedBy`, and mark the old one `deprecated` once apps have moved.
- Reading both while apps move costs a query on two kinds,
  `{"kind": {"$in": [<old>, <new>]}}`, and parsing each by its own
  definition.
- To let apps add to a kind's records without a new kind, leave the body, or
  an object in it, not closed, or a tagged union not closed, which takes
  variants it doesn't name ([04 §5.3](04-records.md#53-types)). What they add is stored and served
  but neither checked nor indexed. A member that catches on belongs in the
  next version of the kind, named, typed and perhaps indexed.

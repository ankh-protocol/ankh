# 08 Conventions

**TL;DR:** how kinds SHOULD name and shape common things, so one query
(`{"body.mentions": <me>}`) works across kinds and clients can show kinds
they don't know. Relays enforce none of it; the kinds this spec defines
follow it.

## 1. Names

- **camelCase** ([04 §1.1](04-records.md#11-the-body)): `durationMs`.
- Plurals for arrays (`mentions`, `ancestors`), singular otherwise (`parent`).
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
| `name` | `string` | `prefix`, `text` | Name of a person, group or thing; a file's, with its extension (§3). |
| `summary` | `string` | `text` | A sentence or two about it. |
| `mentions` | `array` of URI, `unique` | `exact` | People named, by URI (§8); clients notify them. |
| `facets` | `array` of facets (§8) | | Mentions, links, topics, custom emoji and styles in `content`, by code points. |
| `emojis` | `array` of `emoji` (§3.1) | | Custom emoji that `facets` or `reactions` name. |
| `topics` | `array` of `string`, `unique` | `exact` | Hashtags: lowercase, no `#`; letters, digits and `_`. |
| `parent` | URI (§4) | `exact` | What this directly answers. |
| `ancestors` | `array` of URI, `unique` | `exact` | Everything above it in its thread, first first, `parent` last. |
| `depth` | `integer`, `min` 1 | `exact`, `sort` | How far below the first of its thread: 1 for a reply to it. |
| `quote` | URI | `exact` | What it quotes. |
| `subject` | URI | `exact` | The one thing this is about, from which its slot is made (§4). |
| `refs` | `array` of refs (§4) | | What else is known of the URIs it names: the versions seen, where to find them, previews. |
| `languages` | `array` of `string`, `unique` | `exact` | BCP 47 tags ([RFC 5646](https://www.rfc-editor.org/rfc/rfc5646)) of `content`, the main one first: `en`, `pt-BR`. |
| `labels` | `array` of `string`, `unique` | `exact` | What its author says it is, to hide or mark it by (§2.1). |
| `links` | `array` of `{url, title}` | | Related web pages, the main one first, each with what to call it, if not its host. |
| `location` | `string` | | Where a person or thing is, in words: `Lisbon`. |
| `image` | `image` (§3) | | The one image that stands for it. |
| `media` | `array` of `media` (§3) | | Attached files, in order. |
| `start`, `end` | `timestamp` | `exact` | When, in UTC ([01 §7](01-encoding.md#7-timestamps)). |
| `timezone` | `string` | | IANA zone to show times in: `America/Chicago`. |
| `geohash` | `string`, with a pattern | `exact`, `prefix` | [Geohash](https://en.wikipedia.org/wiki/Geohash); `$prefix` finds what's near. |
| `amount` | `integer` | `exact` | Money, in the smallest unit of `currency`. |
| `currency` | `string` | `exact` | `msat` (millisatoshis) or ISO 4217 (`USD`, in cents). |

What answers something, or is about it (`parent`, `subject`), SHOULD name its
author in `mentions`, so they are told ([13](13-social.md)): a URI's author
isn't a value of its own.

Typical constraints, `image` being the type in §3:

```json
{
  "content": { "type": "string", "max": 100000, "index": ["text"] },
  "title": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
  "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 256, "unique": true, "index": ["exact"] },
  "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_]+" }, "max": 32, "unique": true, "index": ["exact"] },
  "parent": { "type": "url", "max": 2048, "index": ["exact"] },
  "subject": { "type": "url", "max": 2048, "index": ["exact"] },
  "ancestors": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 32, "unique": true, "index": ["exact"] },
  "refs": {
    "type": "array",
    "of": {
      "type": "object",
      "fields": {
        "uri": { "type": "url", "max": 2048 },
        "id": { "type": "id" },
        "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 4, "unique": true },
        "protocol": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" },
        "title": { "type": "string", "min": 1, "max": 256 },
        "summary": { "type": "string", "max": 1000 },
        "image": { "type": "ref", "to": "image" }
      },
      "required": ["uri"]
    },
    "max": 64
  },
  "languages": { "type": "array", "of": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*" }, "max": 8, "unique": true, "index": ["exact"] },
  "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] },
  "links": { "type": "array", "of": { "type": "object", "fields": { "url": { "type": "url", "max": 2048 }, "title": { "type": "string", "min": 1, "max": 128 } }, "required": ["url"] }, "max": 16 },
  "geohash": { "type": "string", "min": 1, "max": 12, "pattern": "[0-9b-hjkmnp-z]+", "index": ["exact", "prefix"] }
}
```

### 2.1 Labels

`labels` are lowercase words with hyphens. Each is what the author says of
their own record; what others say of it is for kinds of theirs.

| Label | Means | Clients SHOULD |
| --- | --- | --- |
| `spoiler` | Gives away a story | hide `content`, `media` and previews until asked |
| `sensitive` | Is to be hidden for a reason without a label here | the same |
| `graphic-media` | Shows violence or injury | hide `media` and previews until asked, or as the reader set |
| `nudity` | Shows nudity that isn't sexual | the same |
| `sexual` | Is sexual, without being explicit | the same |
| `porn` | Is sexually explicit | the same, and never show it to those who may be minors |
| `ai-generated` | Has text or media made by AI | say so |
| `sponsored` | Its author was paid or rewarded for it | say so |
| `bot` | On a profile: a program writes its records | say so |
| `parody` | On a profile: isn't who it seems to be | say so |

- On a profile, one that hides something means all its author publishes.
- Others may be used. A client ignores those it doesn't know.

## 3. Media

Every file a record points to is one of four variants: `image`, `video`,
`audio`, or `file`, for a file of any type, offered to open or save rather
than shown. A record says what each costs to load, and an image is small
enough to load unasked. One that isn't makes its record invalid
([04 §3.6](04-records.md#36-checking-a-record-against-its-kind)).

| Member | Type | Variants | Required | Meaning |
| --- | --- | --- | --- | --- |
| `url` | `url` | all | yes | Where to fetch it. |
| `type` | `string` | all | yes | Media type, lowercase, without parameters. Of its own top-level type for an image, video or audio (`image/webp`, `video/mp4`, `audio/ogg`); any for a file (`application/pdf`). |
| `cid` | `cid` | all | yes | SHA-256 of the bytes at `url` as a `raw` CID ([01 §2](01-encoding.md#2-hashing)); the hash Blossom writes in hex. |
| `size` | `integer` | all | yes | Bytes, exactly. At most 524,288 (512 KiB) for an image or captions, and 131,072 (128 KiB) for an avatar. |
| `secret` | `key` | all | by kind | Opens the file, which is encrypted if this is there ([06 §5](06-encryption.md#5-encrypted-files)). `size` is then of the file before that. |
| `width`, `height` | `integer` | image, video | yes | Pixels. |
| `durationMs` | `integer` | video, audio | yes | Length. |
| `name` | `string` | file | yes | File name, to show and to save it as: `minutes.pdf`. |
| `thumbhash` | `base64url` | image | yes, but for a custom emoji (§3.1) | A [ThumbHash](https://evanw.github.io/thumbhash/) to show until it loads. |
| `poster` | image | video | yes | The picture to show before it plays; its `thumbhash` stands for the video's. |
| `alt` | `string` | all | no | Description for those who can't see, hear or open it. A custom emoji has none. |
| `full` | object | image | no | The same picture, larger, of any size, for a reader who opens it: `url`, `type`, `cid`, `size`, `width` and `height`, all required, and `secret`. |
| `renditions` | `array` | video | no | The same video, smaller, up to 8 of them, each with the members of `full`. |
| `captions` | `array` | video, audio | no | Its words, timed, up to 32 files, each with a `language` (a BCP 47 tag) and `url`, `type`, `cid` and `size`, all required, and `secret`. |
| `loop` | `boolean` | video | no | `true` for a moving picture, as a GIF is: played over and over, without sound or controls. |

**Writing:**

- Clients SHOULD write images as `image/jpeg`, `image/png`, `image/webp`,
  `image/avif` or `image/gif`. `type` is a pattern, not a list, so new
  formats need no new kinds.
- An image over the limit is scaled down or compressed further, with the
  larger one as `full` if it's worth having. A moving picture over it is a
  `video` with `loop`.
- What can't be made to fit, or is to be sent exactly as it is, is a `file`,
  which may be of any type, `image/png` too.
- Clients SHOULD remove what a camera adds, such as where a picture was
  taken, from every copy, `full` included.
- Captions SHOULD be [WebVTT](https://www.w3.org/TR/webvtt1/), `text/vtt`.
- To encrypt a file is to encrypt its `full`, `poster`, `renditions` and
  `captions` too, each under its own `secret`.

**Reading:** what a record says of a file is only its author's claim.

- Clients MUST NOT read more than `size` bytes of an image, and SHOULD NOT of
  anything else. They SHOULD check the `cid` of a file they have whole.
- One that is longer than `size`, or doesn't match its `cid`, SHOULD NOT be
  shown. An image's `thumbhash` stays in its place.
- Clients MUST NOT fetch a `file` or `full` until the reader asks. They show a
  file by `name`, `type` and `size`, and once asked MAY show it as a picture
  or in a player.
- Clients SHOULD NOT fetch a video or audio until the reader asks, or has
  chosen to have them play by themselves. `size` and `durationMs` give what
  each second costs, by which to choose among a video and its `renditions`.
- Clients SHOULD NOT render `image/svg+xml` from others. They MUST NOT use
  `name` as a path, or run or open a file without the reader asking.

Declare `avatar` for a picture always shown small (an avatar, an icon),
`emoji` for a custom emoji (§3.1), `image` for any other single picture (a
banner), and `media`, a union whose `variant` says which, for a list of files.
Fields are named for what they hold.

Whether files may be encrypted, a kind says by `secret`: optional, as here, if
its records can be public or in a space, like posts and profiles; required, in
every object with a `cid`, if they're never public, like messages
([06 §4](06-encryption.md#4-messages)); left out if its files are for
everyone, like a site's icon.

```json
{
  "types": {
    "avatar": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 131072 },
        "secret": { "type": "key", "role": ["file"] },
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
    "emoji": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 131072 },
        "secret": { "type": "key", "role": ["file"] },
        "width": { "type": "integer", "min": 1 },
        "height": { "type": "integer", "min": 1 },
        "name": { "type": "string", "min": 1, "max": 64, "pattern": "[\\p{L}\\p{M}\\p{N}_\\-]+" }
      },
      "required": ["url", "type", "cid", "size", "width", "height", "name"]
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
            },
            "captions": {
              "type": "array",
              "of": {
                "type": "object",
                "fields": {
                  "language": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*" },
                  "url": { "type": "url", "max": 2048 },
                  "type": { "type": "string", "max": 64, "pattern": "text/[a-z0-9.+\\-]+" },
                  "cid": { "type": "cid" },
                  "size": { "type": "integer", "min": 1, "max": 524288 },
                  "secret": { "type": "key", "role": ["file"] }
                },
                "required": ["language", "url", "type", "cid", "size"]
              },
              "min": 1,
              "max": 32
            },
            "loop": { "type": "boolean" }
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
            "alt": { "type": "string", "max": 4000 },
            "captions": {
              "type": "array",
              "of": {
                "type": "object",
                "fields": {
                  "language": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*" },
                  "url": { "type": "url", "max": 2048 },
                  "type": { "type": "string", "max": 64, "pattern": "text/[a-z0-9.+\\-]+" },
                  "cid": { "type": "cid" },
                  "size": { "type": "integer", "min": 1, "max": 524288 },
                  "secret": { "type": "key", "role": ["file"] }
                },
                "required": ["language", "url", "type", "cid", "size"]
              },
              "min": 1,
              "max": 32
            }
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
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "icon": { "type": "ref", "to": "avatar" },
      "media": { "type": "array", "of": { "type": "ref", "to": "media" }, "max": 20 },
      "emojis": { "type": "array", "of": { "type": "ref", "to": "emoji" }, "max": 32 }
    }
  }
}
```

```json
"media": [
  {
    "variant": "image",
    "url": "https://blossom.example/b5f3….webp", "type": "image/webp", "cid": "bafkrei…", "size": 183412, "width": 1600, "height": 1200,
    "thumbhash": "1QcSHQRnh493V4dIh4eXh1h4kJUI",
    "alt": "The ankh on a whiteboard",
    "full": { "url": "https://blossom.example/02ce….jpg", "type": "image/jpeg", "cid": "bafkrei…", "size": 4120338, "width": 4032, "height": 3024 }
  },
  {
    "variant": "video",
    "url": "https://blossom.example/9a1c….mp4", "type": "video/mp4", "cid": "bafkrei…", "size": 31457280, "width": 1920, "height": 1080, "durationMs": 42000,
    "poster": { "url": "https://blossom.example/77e0….jpg", "type": "image/jpeg", "cid": "bafkrei…", "size": 96120, "width": 1280, "height": 720, "thumbhash": "3OcRJYB4d3h_iIeHeEh3eIhw-j3A" },
    "renditions": [
      { "url": "https://blossom.example/e8d4….mp4", "type": "video/mp4", "cid": "bafkrei…", "size": 5242880, "width": 854, "height": 480 }
    ]
  },
  { "variant": "file", "url": "https://blossom.example/c41d….pdf", "type": "application/pdf", "cid": "bafkrei…", "size": 183204, "name": "minutes.pdf" }
]
```

### 3.1 Custom emoji

A **custom emoji** is a small picture in the place of a character. It has a
`name`, which does for `thumbhash` and `alt`, and otherwise the members of an
`avatar`. A record has up to 32, in `emojis`:

```json
"emojis": [
  { "name": "blobcat", "url": "https://emoji.example/blobcat.webp", "type": "image/webp", "cid": "bafkrei…", "size": 8412, "width": 128, "height": 128 }
]
```

- **Its `cid` is which emoji it is.** An `emoji` facet (§8) and a reaction
  ([13 §5](13-social.md#5-reactions)) name it by that, never by `name`, which
  many may share. Of entries with the same `cid`, the first counts.
- `name`: letters, digits, `_` and `-`. In `content` it's written `:name:`,
  under its facet, which is what readers see until it loads, or if it can't be
  shown, what screen readers say, and what clients show that don't show custom
  emoji.
- Clients show it as tall as the text around it, and MAY show a post of
  nothing else larger. They SHOULD let readers turn off those that move.
- Encrypted ones, in a space or a message, each have a `cid` of their own, as
  their `secret` differs ([06 §5](06-encryption.md#5-encrypted-files)). To use
  one again, copy the entry whole.

## 4. Storage, references and slots

- **Make kinds addressable** by default. Regular only when records must
  never change: kinds that delete ([04 §6](04-records.md#6-deletion)),
  authentications ([12](12-http-auth.md)).
- **A log**, whose readers must all take the same records in the same order,
  is a regular kind with `expires` `forbidden` and `deleters` `[]`, so none
  goes missing. It names one relay, and is read there by `meta.seq`
  ([05 §2.2](05-relays.md#22-queries)), as each relay has its own order.
- A field that refers to something holds its **URI**, as a `url`
  ([04 §4.3](04-records.md#43-references-to-records)): a record's `ankh:`
  URI, or a web page's, a Nostr event's, a book's. What else the record knows
  of a URI (the version seen, relay hints, its protocol, a preview) goes in
  `refs`, one entry per URI wherever the body names it, written out as in §2.

  | Member | Type | Required | Meaning |
  | --- | --- | --- | --- |
  | `uri` | `url` | yes | A URI the body names. |
  | `id` | `id` | no | The version of that record seen. |
  | `relays` | `array` of `url` | no | Up to four relay hints: homes of its author ([14](14-homes.md)). |
  | `protocol` | `string` | no | What an https URI speaks besides the web: `activitypub`. |
  | `title` | `string` | no | What a web page is called (§4.1). |
  | `summary` | `string` | no | A sentence or two about it. |
  | `image` | `image` (§3) | no | A picture that stands for it. |

  A record's own people (its author, a space's members, the identity a
  follow is of) are `identity`. The people a body talks about are URIs, in
  `mentions`, so an account elsewhere is named as an Ankh identity is.
- **A kind about one target** has one record per author and target, and
  deleting it undoes it ([04 §3.2](04-records.md#32-definitions)):
  - If the target can only be an identity, or only a kind, it's the slot: a
    [follow](13-social.md#2-follows), a space's member, `kind-info`.
  - If it can be anything with a URI, it's in `subject`, and the slot is a
    `cid` made `from` `["body.subject"]`: reactions, reposts, reports. One kind
    is for people, records and the rest of the web alike. The URI itself may
    not fit a slot.

| Pattern | Slot | Examples |
| --- | --- | --- |
| One per author | `""` | profiles, settings, homes |
| Named | author's choice; for links, a pattern like `[a-z0-9]+(-[a-z0-9]+)*` | articles, lists |
| One per target | the target's identity; or made from `subject` | follows; reactions, reposts |
| New each time | random, unique among the author's slots of the kind | posts, comments, messages |

**New-each-time slots** SHOULD be 13 random characters from lowercase
base32 (`a`–`z`, `2`–`7`; [01 §2](01-encoding.md#2-hashing)), 65 bits.
Reusing one overwrites a record ([04 §4.1](04-records.md#41-addresses)).

### 4.1 Previews

A web page's **preview** is its `title`, `summary` and `image` in `refs`. Its
author's client fetches the page and writes them, so readers' needn't, and the
page's server doesn't learn who reads about it:

```json
"refs": [
  { "uri": "https://ankh.dev/why", "title": "Why Ankh uses Falcon", "summary": "Signatures, compared.",
    "image": { "url": "https://blossom.example/4be0….webp", "type": "image/webp", "cid": "bafkrei…", "size": 48120, "width": 1200, "height": 630, "thumbhash": "1QcSHQRnh493V4dIh4eXh1h4kJUI" } }
]
```

- **With a record's text**, a client shows one: of `quote`, if it's a web page,
  or else of the first `link` facet (§8) whose URI has a `title` in `refs`.
  Without a `title` there is no preview.
- **A page that is a record's `subject` or `parent`** is shown by its preview
  wherever a record would be shown itself.
- To show one of a page that isn't in the text, name the page in `quote`.
- **It's only what the author says of the page.** Clients MUST show the URI's
  host with it, and SHOULD NOT fetch the page to check until the reader opens
  it.
- An Ankh record is shown as itself. A client MUST NOT show an `ankh:` URI's
  `title`, `summary` or `image` as the record's.
- The `image` is a copy, on a server the author chose: not the page's own URL,
  which would tell its server who reads. In a kind whose files are encrypted,
  this one is too.

## 5. Indexes

- `exact`: `mentions`, `topics`, `labels`, and every URI queries follow (`parent`,
  `ancestors`, `quote`, `subject`…). Never `refs`.
- `prefix` + `text`: names, titles. `text`: `content`, `summary`.
- `exact` what people filter by (`topics`, `start`, `amount`); add `sort` for
  what they sort by. Nothing else: indexes cost every relay and can't change
  without a new kind.

## 6. Patterns

Use `pattern` ([04 §3.3](04-records.md#33-types)) for fixed forms: codes,
hashes, slugs, foreign IDs. Never for human text.

## 7. Kinds over time

- Publish a `kind-info` for every kind
  ([04 §7.1](04-records.md#71-kind-information)): `title`, `summary`, field
  meanings, `fallback`.
- Kinds never change. To change one: new definition, `replaces` ↔
  `replacedBy`, then `deprecated`. Read both with
  `{"kind": {"$in": [<old>, <new>]}}`.
- For extensibility without a new kind, leave a body, object or tagged union
  open ([04 §3.3](04-records.md#33-types)). Extras are stored but not checked
  or indexed.

## 8. Facets

**`content` stays plain text; `facets` mark ranges of it**: mentions, links,
topics, custom emoji and styles. A client that knows none shows
the text as it is.

| Member | Type | Meaning |
| --- | --- | --- |
| `start`, `end` | `integer` | Code points of `content`, `start` up to but not `end`: the unit `max` counts ([04 §3.3](04-records.md#33-types)). |
| `styles` | `array` of `string`, `unique` | How it looks: `bold`, `italic`, `strikethrough`, `code`. |
| `feature` | tagged union (`variant`), not closed | What the range is. |

A facet has `styles`, a `feature`, or both:

```json
"facets": [
  { "start": 0, "end": 4, "styles": ["bold"] },
  { "start": 5, "end": 13, "styles": ["bold", "italic"], "feature": { "variant": "link", "uri": "https://ankh.dev/why" } }
]
```

| Variant | Members | Means |
| --- | --- | --- |
| `mention` | `uri` | A person, by the URI in `mentions`. |
| `link` | `uri` | A link: a web page, or a record by its `ankh:` URI. |
| `topic` | `topic` | A hashtag, as in `topics`. |
| `emoji` | `cid` | A custom emoji (§3.1), by its `cid` in `emojis`. Its picture is shown in place of the text. |

A kind has the variants whose fields it has: messages, which have no `mentions`
or `topics`, take only `link` and `emoji`
([06 §4](06-encryption.md#4-messages)).

A client goes through the facets in order, and skips one unless:

1. it starts where the last one not skipped ends, or later, so facets are
   sorted and don't overlap; and
2. it ends after it starts, and within `content`.

Of the rest, it leaves out:

- styles it doesn't know;
- a feature it doesn't know, and one whose mention's `uri` isn't in
  `mentions`, topic's `topic` not in `topics`, or emoji's `cid` not in
  `emojis`.

What is left of a facet is shown, and all other text is plain. Relays can't
check these rules, since a definition relates no field to another, so a record
that breaks them is valid.

- **Styles over part of a link** split it in two facets with the same `uri`.
  Clients SHOULD show facets that touch and have the same mention, link or
  topic as one.
- **The text is the author's:** `@ivy`, `Ivy Moss` and `@Ivy@ivy.example` all
  mention her; `#Quantum` is the topic `quantum`; `ankh.dev/why` can link a
  longer URL.
- **A mention's URI is the account's one form**, so equal people are equal
  strings: an Ankh identity as an identity is written
  ([02 §1](02-identity.md#1-the-identity)); Nostr `nostr:npub1…`, with no
  relays; ActivityPub the actor's id; Bluesky the DID; else the profile's URL
  ([04 §4.3](04-records.md#43-references-to-records)).
- **Facets only place a URI in the text.** What else is known of it goes in
  its `refs` entry (§4), as for a URI in any field: relay hints for a
  `nostr:npub1…`, and `protocol` for an https URI that is more than a web
  page, as an ActivityPub actor's id is. Without one, or with one a client
  doesn't know, an https mention is a profile to open.
- **Apps may add features and styles** without a new kind, as those a client
  doesn't know are only text to it. Give them names that won't collide (§1).

## 9. Private data

What an app keeps for its user alone (settings, drafts, notes) goes in a
kind of its own, in an `encrypted` field
([04 §3.3](04-records.md#33-types)):

- **The kind is what people allow apps to decrypt**
  ([07 §3](07-signers.md#3-permissions)). Name it for the app and what's in it,
  `example-notes` not `data`. What is more sensitive than the rest gets its own
  kind, so allowing settings never allows passwords.
- What several apps share, such as private bookmarks, has one kind for all of
  them.
- Give it `readers` `["author"]` ([05 §2.8](05-relays.md#28-readers)), so
  nobody but relays learns the record exists. They still see its kind, slot and
  times.
- Leave `of` open (`closed` `false`): the app can add members without a new
  kind, which people would have to allow again.

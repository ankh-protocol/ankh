# Media and emoji

A record names files by URL, with their hash, size and dimensions.
An image is small enough to load unasked, or its record is invalid; anything
heavier waits until the reader asks. Custom emoji are files too.

Every file a record points to is one of four variants: `image`, `video`,
`audio`, or `file`, for a file of any type, offered to open or save rather
than shown. A record says what each costs to load, and an image is small
enough to load unasked. One that isn't makes its record invalid
([03 §8.1](../spec/03-definitions.md#81-a-record-against-its-kind)).

## What a record says of a file

| Member | Type | Variants | Required | Meaning |
| --- | --- | --- | --- | --- |
| `variant` | `string` | all | in `media` | Which of the four it is: `image`, `video`, `audio` or `file`. Only in a list of files; a field for one picture, such as `avatar` or `poster`, has none. |
| `url` | `url` | all | yes | Where to fetch it. |
| `type` | `string` | all | yes | Media type, lowercase, without parameters. Of its own top-level type for an image, video or audio (`image/webp`, `video/mp4`, `audio/ogg`); any for a file (`application/pdf`). |
| `cid` | `cid` | all | yes | SHA-256 of the bytes at `url` as a `raw` CID ([05 §2](../spec/05-encoding.md#2-hashing)); the hash Blossom writes in hex. |
| `size` | `integer` | all | yes | Bytes, exactly. At most 524,288 (512 KiB) for an image or captions, and 131,072 (128 KiB) for an avatar. |
| `secret` | `key` | all | by kind | Opens the file, which is encrypted if this is there ([06 §3](../spec/06-encryption.md#3-encrypted-files)). `size` is then of the file before that. |
| `width`, `height` | `integer` | image, video | yes | Pixels. |
| `durationMs` | `integer` | video, audio | yes | Length. |
| `name` | `string` | file | yes | File name, to show and to save it as: `minutes.pdf`. |
| `thumbhash` | `base64url` | image | yes, but for a custom emoji ([Custom emoji](#custom-emoji)) | A [ThumbHash](https://evanw.github.io/thumbhash/) to show until it loads. |
| `poster` | image | video | yes | The picture to show before it plays; its `thumbhash` stands for the video's. |
| `alt` | `string` | all | no | Description for those who can't see, hear or open it. A custom emoji has none. |
| `full` | object | image | no | The same picture, larger, of any size, for a reader who opens it: `url`, `type`, `cid`, `size`, `width` and `height`, all required, and `secret`. |
| `renditions` | `array` | video | no | The same video, smaller, up to 8 of them, each with the members of `full`. |
| `captions` | `array` | video, audio | no | Its words, timed, up to 32 files, each with a `language` (a BCP 47 tag, as in [Languages](fields.md#languages)) and `url`, `type`, `cid` and `size`, all required, and `secret`. |
| `loop` | `boolean` | video | no | `true` for a moving picture, as a GIF is: played over and over, without sound or controls. |

## Writing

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

## Reading

What a record says of a file is only its author's claim.

- Clients MUST NOT read more than `size` bytes of an image, and SHOULD NOT of
  anything else. They SHOULD check the `cid` of a file they have whole.
- One that is longer than `size`, or doesn't match its `cid`, SHOULD NOT be
  shown. An image's `thumbhash` stays in its place.
- If `url` fails, or sends other bytes, clients MAY get the file from anywhere
  else that has it, by its `cid`.
- Clients MUST NOT fetch a `file` or `full` until the reader asks. They show a
  file by `name`, `type` and `size`, and once asked MAY show it as a picture
  or in a player.
- Clients SHOULD NOT fetch a video or audio until the reader asks, or has
  chosen to have them play by themselves. `size` and `durationMs` give what
  each second costs, by which to choose among a video and its `renditions`.
- Clients SHOULD NOT render `image/svg+xml` from others. They MUST NOT use
  `name` as a path, or run or open a file without the reader asking.

## Uploading

A [Blossom](https://github.com/hzrd149/blossom) server that takes Ankh's
tokens ([09](../spec/09-authentication.md)) does so in place of Nostr events,
in the same header, and names these operations
([09 §8](../spec/09-authentication.md#8-operations)), for the actions of
[BUD-11](https://github.com/hzrd149/blossom/blob/master/buds/11.md):

| Operation | Action |
| --- | --- |
| `blossom-get` | `get` |
| `blossom-list` | `list` |
| `blossom-upload` | `upload`, mirroring too |
| `blossom-delete` | `delete` |
| `blossom-media` | `media` |

- **One token does for many files**, for up to 10 minutes: an album is one
  signature. To limit one to a single file, as BUD-11's `x` tags do, bind it to
  its request ([09 §4](../spec/09-authentication.md#4-one-request)), which has
  the file's hash in its path, or as its body's `cid`. `PUT /mirror` has it in
  neither, so mirror with `POST /<sha256>`
  ([BUD-13](https://github.com/hzrd149/blossom/blob/master/buds/13.md)).
- A file is its uploader's by the token's `author`, not its key, so it stays
  theirs when they change keys.
- **Listing** is `GET /list/<identity>`, with the identity
  percent-encoded: `/list/did%3Akey%3Au…`. The server decodes it once, and
  MUST answer `403` unless it's the token's `author`.

## In a definition

Declare `avatar` for a picture always shown small (an avatar, an icon),
`emoji` for a custom emoji ([Custom emoji](#custom-emoji)), `image` for any
other single picture (a banner). A list of files is `media`, an array of a union
whose `variant` says which each is. With `index` on the union, in the field
itself, `{"body.media.variant": "video"}` finds the records with a video. Fields
are named for what they hold.

Whether files may be encrypted, a kind says by `secret`: optional, as here, if
its records can be public or in a space, like posts and profiles; required, in
every object with a `cid`, if they're never public, like messages
([Message](message.md)); left out if its files are for
everyone, like a site's icon.

```json definition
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
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "icon": { "type": "ref", "to": "avatar" },
      "media": {
        "type": "array",
        "of": {
          "type": "union",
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
                      "language": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" },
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
                      "language": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" },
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
          },
          "index": ["exact"]
        },
        "max": 20
      },
      "emojis": { "type": "array", "of": { "type": "ref", "to": "emoji" }, "max": 32 }
    }
  }
}
```

A record's `media`, with one of each but audio:

```json post.body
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

## Custom emoji

A **custom emoji** is a small picture in the place of a character. It has a
`name`, which does for `thumbhash` and `alt`, and otherwise the members of an
`avatar`. A record has up to 32, in `emojis`, a reaction up to 16, and a
profile up to 8:

```json post.body
"emojis": [
  { "name": "blobcat", "url": "https://emoji.example/blobcat.webp", "type": "image/webp", "cid": "bafkrei…", "size": 8412, "width": 128, "height": 128 }
]
```

- **Its `cid` is which emoji it is.** An `emoji` facet
  ([Facets](fields.md#facets)) and a reaction ([Reaction](reaction.md)) name
  it by that, never by `name`, which many may share. Of entries with the same
  `cid`, the first counts.
- `name`: letters, digits, `_` and `-`. In `content` it's written `:name:`,
  under its facet, which is what readers see until it loads, or if it can't be
  shown, what screen readers say, and what clients show that don't show custom
  emoji.
- Clients show it as tall as the text around it, and MAY show a post of
  nothing else larger. They SHOULD let readers turn off those that move.
- Encrypted ones, in a space or a message, each have a `cid` of their own, as
  their `secret` differs ([06 §3](../spec/06-encryption.md#3-encrypted-files)). To use
  one again, copy the entry whole.

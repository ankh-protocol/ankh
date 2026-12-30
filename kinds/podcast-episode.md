# Podcast episode

One episode of a [Podcast](podcast.md), to hear or to watch.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<podcast-episode>",
  "slot": "w7tkq3xzm5cna",
  "published": "2026-12-14T06:00:00.000Z",
  "updated": "2026-12-14T06:00:00.000Z",
  "body": {
    "podcast": "ankh:did:key:uoCQVf6g…tppw/<podcast>/above-the-trees",
    "title": "The last hut before the pass",
    "summary": "Ivy spent a winter as its keeper.",
    "season": 1,
    "number": 7,
    "audio": {
      "url": "https://files.example.com/files/bafkrei….mp3", "type": "audio/mpeg", "cid": "bafkrei…", "size": 38117376, "durationMs": 2382000,
      "captions": [{ "language": "en", "url": "https://files.example.com/files/bafkrei….vtt", "type": "text/vtt", "cid": "bafkrei…", "size": 61240 }]
    },
    "chapters": [
      { "startMs": 0, "title": "Up by sledge" },
      { "startMs": 754000, "title": "What the wind takes" }
    ],
    "credits": [{ "name": "Ivy Moss", "role": "guest", "uri": "did:key:uoCQ1CJy…dKsw" }],
    "mentions": ["did:key:uoCQ1CJy…dKsw"]
  },
  …
}
```

The slot is random ([Storage and slots](design.md#storage-and-slots)), so the address stays
when a title or a number is mended.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `podcast` | `address` | yes | The [Podcast](podcast.md) it's an episode of, by its address |
| `title` | `string` | yes | What it's called, without its number |
| `audio` | `audio` | no | The sound ([Media and emoji](media.md)), its `captions` being the transcript |
| `video` | `video` | no | The same to watch, or in place of `audio` |
| `type` | `string` | no | `trailer` or `bonus`. Without it, it's an episode like any other. Others may be used |
| `season`, `number` | `integer` | no | Which it is, to show and to sort by |
| `chapters` | `array` of `{startMs, title, url}` | no | Its parts, 1 to 200, by where they start, and a web page for one if there is any |
| `summary` | `string` | no | A sentence or two, to show in a list |
| `content` | `string` | no | Its notes, in [Markdown](fields.md#markdown) |
| `image` | `image` | no | Its picture, if not the podcast's |
| `credits` | `array` of credits | no | Who is in this one, up to 32: guests, and hosts if they aren't the podcast's ([Credits](fields.md#credits)) |
| `identifiers` | `array` of URI | no | What it's known by elsewhere, such as the GUID in its RSS feed, if that's a URL ([Identifiers](fields.md#identifiers)) |
| `links` | `array` of `{url, title}` | no | Web pages, the main one first |
| `mentions` | `array` of URI | no | Up to 64. SHOULD have those in `credits` who have a URI, so they are told |
| `topics` | `array` of `string` | no | What it's about: lowercase, no `#` |
| `languages` | `array` of `string` | no | What it's spoken in, if not the podcast's |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as: `explicit`, for its words ([Labels](fields.md#labels)) |

It has an `audio`, a `video`, or both. Apps may add fields of their own
([An app's own fields](fields.md#an-apps-own-fields)).

**Only a podcast's author adds to it.** An episode whose `author` isn't the one in its
`podcast` is none of that podcast's. Clients MUST ignore it.

## Reading

- `chapters` are sorted by `startMs`. Clients ignore those that aren't, or that start
  after the end.
- **A part of one** to pass on is a [Highlight](highlight.md), with its `startMs` and
  `endMs`.
- How far someone has listened is theirs alone, in a kind of the app's own
  ([Private data](design.md#private-data)).

## Queries

`<uri>` is the podcast's address, and `<them>` its author:

| Finds | Query |
| --- | --- |
| Its episodes, the newest first | `{"kind": <podcast-episode>, "author": <them>, "body.podcast": <uri>}` |
| Its trailers | the same with `"body.type": "trailer"` |
| Those with someone in them, of any podcast | `{"kind": <podcast-episode>, "body.credits.uri": <them>}` |

New episodes of the podcasts one follows, with the podcasts:

```json query
{ "where": {
    "kind": "<podcast-episode>",
    "body.podcast": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.subject": { "$gte": "ankh:", "$lt": "ankh;" } }, "$select": "body.subject" } } },
  "include": [{ "where": { "meta.uri": { "$in": { "$select": "body.podcast" } } } }] }
```

It may also find some by others than the podcast's author, which the client leaves out.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "podcast-episode",
  "slot": { "type": "string", "max": 128, "pattern": "[A-Za-z0-9._~\\-]+" },
  "types": {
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
      "podcast": { "type": "address", "index": ["exact"] },
      "title": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
      "audio": {
        "type": "object",
        "fields": {
          "url": { "type": "url", "max": 2048 },
          "type": { "type": "string", "max": 64, "pattern": "audio/[a-z0-9.+\\-]+" },
          "cid": { "type": "cid" },
          "size": { "type": "integer", "min": 1 },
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
                "size": { "type": "integer", "min": 1, "max": 524288 }
              },
              "required": ["language", "url", "type", "cid", "size"]
            },
            "min": 1,
            "max": 32
          }
        },
        "required": ["url", "type", "cid", "size", "durationMs"]
      },
      "video": {
        "type": "object",
        "fields": {
          "url": { "type": "url", "max": 2048 },
          "type": { "type": "string", "max": 64, "pattern": "video/[a-z0-9.+\\-]+" },
          "cid": { "type": "cid" },
          "size": { "type": "integer", "min": 1 },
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
                "size": { "type": "integer", "min": 1, "max": 524288 }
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
      "type": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*", "index": ["exact"] },
      "season": { "type": "integer", "min": 1, "index": ["exact", "sort"] },
      "number": { "type": "integer", "index": ["exact", "sort"] },
      "chapters": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": { "startMs": { "type": "integer" }, "title": { "type": "string", "min": 1, "max": 256 }, "url": { "type": "url", "max": 2048 } },
          "required": ["startMs", "title"]
        },
        "min": 1,
        "max": 200
      },
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "image": { "type": "ref", "to": "image" },
      "credits": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "name": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
            "role": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" },
            "uri": { "type": "url", "max": 2048, "index": ["exact"] }
          },
          "required": ["name"]
        },
        "max": 32
      },
      "identifiers": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 16, "unique": true, "index": ["exact"] },
      "links": {
        "type": "array",
        "of": { "type": "object", "fields": { "url": { "type": "url", "max": 2048 }, "title": { "type": "string", "min": 1, "max": 128 } }, "required": ["url"] },
        "max": 16
      },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 64, "unique": true, "index": ["exact"] },
      "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+" }, "max": 32, "unique": true, "index": ["exact"] },
      "languages": { "type": "array", "of": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" }, "max": 8, "unique": true, "index": ["exact"] },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] }
    },
    "required": ["podcast", "title"],
    "requiredAny": [["audio", "video"]],
    "open": true
  }
}
```

# Music track

A song, or another piece of music. An album or a playlist is a
[List](#albums-and-playlists) of them. What's spoken is a
[Podcast episode](podcast-episode.md), or a sound in a [Post](post.md).

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<music-track>",
  "slot": "r5mkw3ztq2yha",
  "published": "2026-12-11T08:00:00.000Z",
  "updated": "2026-12-11T08:00:00.000Z",
  "body": {
    "title": "Snow on the line",
    "credits": [
      { "name": "Ivy Moss", "role": "artist", "uri": "did:key:uoCQ1CJy…dKsw" },
      { "name": "Olivia", "role": "lyricist", "uri": "did:key:uoCQQb8w…k2lQ" }
    ],
    "audio": {
      "url": "https://files.example.com/files/bafkrei….ogg", "type": "audio/ogg", "cid": "bafkrei…", "size": 4210688, "durationMs": 252000,
      "captions": [{ "language": "en", "url": "https://files.example.com/files/bafkrei….vtt", "type": "text/vtt", "cid": "bafkrei…", "size": 2904 }]
    },
    "image": {
      "url": "https://files.example.com/files/bafkrei….webp", "type": "image/webp", "cid": "bafkrei…", "size": 120344, "width": 1000, "height": 1000,
      "thumbhash": "3OcRJYB4d3h_iIeHeEh3eIhw-j3A", "alt": "Mountains at sunset"
    },
    "released": "2026-12-11T00:00:00.000Z",
    "license": "CC-BY-4.0",
    "topics": ["folk"]
  },
  …
}
```

The slot is random ([Storage and slots](design.md#storage-and-slots)), so the address stays
when the title is mended.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title` | `string` | yes | What it's called |
| `credits` | `array` of credits | yes | Who made it, 1 to 32. Those with the role `artist` are shown beside the title ([Credits](fields.md#credits)) |
| `audio` | `audio` | yes | The sound: `url`, `type`, `cid`, `size` and `durationMs`, and its words, timed, as `captions` ([Media and emoji](media.md)) |
| `image` | `image` | no | Its cover |
| `content` | `string` | no | About it, in [Markdown](fields.md#markdown) |
| `released` | `timestamp` | no | When it first came out, at midnight UTC of its date |
| `identifiers` | `array` of URI | no | What the recording is known by elsewhere ([Identifiers](fields.md#identifiers)) |
| `license` | `string` | no | How it may be used, as an [SPDX](https://spdx.org/licenses/) expression: `CC-BY-4.0` |
| `links` | `array` of `{url, title}` | no | Web pages, the main one first: where to buy it |
| `mentions` | `array` of URI | no | Up to 64. SHOULD have those in `credits` who have a URI, so they are told |
| `topics` | `array` of `string` | no | Its genres, and what it's about: lowercase, no `#` |
| `languages` | `array` of `string` | no | What it's sung in |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as: `explicit`, for its words, or `ai-generated` ([Labels](fields.md#labels)) |

Apps may add fields of their own ([An app's own fields](fields.md#an-apps-own-fields)).

## Words

Lyrics are the `captions` of `audio`, a file for each language, timed so that a player can
show each line as it's sung. Those that aren't timed go in `content`.

## Albums and playlists

Both are [List](list.md)s, whose [items](list-item.md) are tracks, by their addresses, in
the order of `position`:

| `type` | Is |
| --- | --- |
| `album` | What came out together. Its author SHOULD be its tracks' |
| `playlist` | What anyone put together |

- A track is on as many as people like, and says nothing of them. Its album is found by
  asking which lists of type `album` by its author it's on.
- **A track that isn't on Ankh** can be on one too, by its URI.

## Reading

- `credits` are its author's word ([Credits](fields.md#credits)). Clients MUST show who
  published it where that isn't one of its artists.
- To pay for one is to [tip](tip.md) its author, or whoever is in its `credits`.

## Queries

| Finds | Query |
| --- | --- |
| All by an artist, whoever published it | `{"kind": <music-track>, "body.credits.uri": <them>}` |
| An artist's own | `{"kind": <music-track>, "author": <them>}` |
| Of a genre, the newest first | `{"kind": <music-track>, "body.topics": "folk"}`, sorted by `body.released` |
| As someone types | `{"kind": <music-track>, "$or": [{"body.title": {"$prefix": "sno"}}, {"body.credits.name": {"$prefix": "sno"}}]}` |

**An album**, `<uri>` being its address, with its tracks:

```json query
{ "where": { "kind": "<list-item>", "author": "<them>", "body.list": "<uri>" },
  "sort": { "body.position": 1 },
  "include": [{ "where": { "meta.uri": { "$in": { "$select": "body.subject" } } } }] }
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "music-track",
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
      "title": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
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
        "max": 32,
        "min": 1
      },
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
      "image": { "type": "ref", "to": "image" },
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "released": { "type": "timestamp", "index": ["exact", "sort"] },
      "identifiers": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 16, "unique": true, "index": ["exact"] },
      "license": { "type": "string", "min": 1, "max": 256, "index": ["exact"] },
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
    "required": ["title", "credits", "audio"],
    "open": true
  }
}
```

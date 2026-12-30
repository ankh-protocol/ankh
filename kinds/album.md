# Album

Songs, or other pieces of music, that came out together: an album, an EP, a soundtrack. They're all in
this one record, in their order. A song that came out by itself is a [Music track](music-track.md).

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<album>",
  "slot": "snow",
  "published": "2026-12-18T08:00:00.000Z",
  "updated": "2026-12-18T08:00:00.000Z",
  "body": {
    "title": "Snow",
    "credits": [{ "name": "Ivy Moss", "role": "artist", "uri": "did:key:uoCQ1CJy…dKsw" }],
    "image": {
      "url": "https://files.example.com/files/bafkrei….webp", "type": "image/webp", "cid": "bafkrei…", "size": 120344, "width": 1000, "height": 1000,
      "thumbhash": "3OcRJYB4d3h_iIeHeEh3eIhw-j3A", "alt": "Mountains at sunset"
    },
    "tracks": [
      {
        "title": "Dawn",
        "audio": { "url": "https://files.example.com/files/bafkrei….ogg", "type": "audio/ogg", "cid": "bafkrei…", "size": 3120422, "durationMs": 187000 }
      },
      {
        "title": "Snow on the line",
        "audio": { "url": "https://files.example.com/files/bafkrei….ogg", "type": "audio/ogg", "cid": "bafkrei…", "size": 4210688, "durationMs": 252000 }
      },
      {
        "title": "Thaw",
        "audio": { "url": "https://files.example.com/files/bafkrei….ogg", "type": "audio/ogg", "cid": "bafkrei…", "size": 3904512, "durationMs": 233000 },
        "credits": [{ "name": "Ivy Moss", "role": "artist", "uri": "did:key:uoCQ1CJy…dKsw" }, { "name": "Olivia", "role": "artist", "uri": "did:key:uoCQQb8w…k2lQ" }]
      }
    ],
    "released": "2026-12-18T00:00:00.000Z",
    "topics": ["folk"]
  },
  …
}
```

The slot is a name its author chooses, 1 to 128 letters, digits, `-`, `.`, `_` and `~`, so
that its address reads well. It stays when the title changes.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title` | `string` | yes | What it's called |
| `credits` | `array` of credits | yes | Who made it, 1 to 32. Those with the role `artist` are shown beside the title ([Credits](fields.md#credits)) |
| `tracks` | `array` of tracks | yes | What's on it, in order, 1 to 200 ([Tracks](#tracks)) |
| `image` | `image` | no | Its cover ([Media and emoji](media.md)) |
| `content` | `string` | no | About it, in [Markdown](fields.md#markdown) |
| `released` | `timestamp` | no | When it first came out, at midnight UTC of its date |
| `identifiers` | `array` of URI | no | What it's known by elsewhere ([Identifiers](fields.md#identifiers)) |
| `license` | `string` | no | How it may be used, as an [SPDX](https://spdx.org/licenses/) expression: `CC-BY-4.0` |
| `links` | `array` of `{url, title}` | no | Web pages, the main one first: where to buy it |
| `mentions` | `array` of URI | no | Up to 64. SHOULD have those in `credits`, its tracks' too, who have a URI, so they are told |
| `topics` | `array` of `string` | no | Its genres, and what it's about: lowercase, no `#` |
| `languages` | `array` of `string` | no | What it's sung in |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as ([Labels](fields.md#labels)) |

Apps may add fields of their own ([An app's own fields](fields.md#an-apps-own-fields)).

## Tracks

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title` | `string` | yes | What it's called |
| `audio` | `audio` | yes | The sound, and its words, timed, as `captions` ([Words](music-track.md#words)) |
| `credits` | `array` of credits | no | Who made this one, all of them. Without it, those of the album |
| `identifiers` | `array` of URI | no | What this recording is known by elsewhere: its page on MusicBrainz |
| `labels` | `array` of `string` | no | What to hide this one for, or mark it as: `explicit` |

- The place in `tracks` is the only number a track has. An album of several discs goes on from one to the next.
- **A track has no address of its own.** A [Reaction](reaction.md), a [Comment](comment.md) or a playlist
  names the album, or the recording by the first of its `identifiers`. Whoever wants a song to have an address publishes
  it as a [Music track](music-track.md) too, with the same `audio`.

## Writing

- **Say what an edit replaces** ([07 §2.1](../spec/07-relays.md#21-replacing-a-version)).
- **A long one may be refused**, as with an [Article](article.md#writing). A track takes some 300 bytes, and more with
  credits and words.

## Reading

`credits` are its author's word ([Credits](fields.md#credits)). Clients MUST show who
published it where that isn't one of its artists.

## Queries

| Finds | Query |
| --- | --- |
| All by an artist, whoever published it | `{"kind": <album>, "body.credits.uri": <them>}` |
| Those that an artist is on a track of | `{"kind": <album>, "body.tracks.credits.uri": <them>}` |
| The one that a song is on, by its sound | `{"kind": <album>, "body.tracks.audio.cid": <cid>}` |
| As someone types | `{"kind": <album>, "$or": [{"body.title": {"$prefix": "sno"}}, {"body.tracks.title": {"$prefix": "sno"}}]}` |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "album",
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
      "tracks": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "title": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
            "audio": {
              "type": "object",
              "fields": {
                "url": { "type": "url", "max": 2048 },
                "type": { "type": "string", "max": 64, "pattern": "audio/[a-z0-9.+\\-]+" },
                "cid": { "type": "cid", "index": ["exact"] },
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
            "identifiers": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 16, "unique": true, "index": ["exact"] },
            "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] }
          },
          "required": ["title", "audio"]
        },
        "min": 1,
        "max": 200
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
    "required": ["title", "credits", "tracks"],
    "open": true
  }
}
```

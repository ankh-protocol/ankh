# Review

What someone thinks of a book, an app, a café, a relay, or anything else with a URI, with
a rating if they like.

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<review>",
  "slot": "bafkreia4p…6vke",
  "published": "2026-12-22T20:00:00.000Z",
  "updated": "2026-12-22T20:00:00.000Z",
  "body": {
    "subject": "urn:isbn:9783161484100",
    "rating": 9,
    "content": "I packed it, and then I packed for half of the huts in it.",
    "languages": ["en"],
    "refs": [{ "uri": "urn:isbn:9783161484100", "title": "Huts of the high Alps" }]
  },
  …
}
```

The slot is made from `subject` ([Storage and slots](design.md#storage-and-slots)), so each
person has one review of each thing, which they can change, and a count of them counts
people.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | What it's of ([What to name](#what-to-name)) |
| `rating` | `integer` | no | 1 to 10, in half stars: 9 is four and a half of five |
| `content` | `string` | no | What they think, in [Markdown](fields.md#markdown) |
| `media` | `array` of `media` | no | Pictures and other files, up to 20 ([Media and emoji](media.md)) |
| `mentions` | `array` of URI | no | Up to 8. SHOULD have whoever made it, if known, so they are told ([Mentions](fields.md#mentions)) |
| `languages` | `array` of `string` | no | What the text is in, the main one first |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as: `spoiler`, `sponsored` ([Labels](fields.md#labels)) |
| `refs` | `array` of refs | no | The version seen, or what a thing outside Ankh is called, and its picture ([References](fields.md#references)) |

It has a `rating`, a `content`, or both.

## What to name

People find each other's reviews only if they name a thing the same way:

| Of | `subject` |
| --- | --- |
| What has a well-known identifier: a book, a film, a recording, a place | that ([Identifiers](fields.md#identifiers)) |
| What's on Ankh: an [App](app.md), a [Podcast](podcast.md), a [Music track](music-track.md) | its address, if it has no such identifier |
| A relay, a website, a shop online | its URL |
| A person, for work they did | their URI ([Mentions](fields.md#mentions)) |

- An app's versions share its reviews. Which one it was can be said in `content`.
- **A thing outside Ankh SHOULD have its `title` in `refs`**, as `urn:isbn:…` says nothing to
  a reader.

## Reading

- **One person can have many identities**, so an average over all is easily bought.
  Clients SHOULD show first the reviews of those the reader follows, and MUST NOT show an
  average without how many it's of.
- One by the thing's own author isn't a review. Clients SHOULD leave it out of averages.
- One that was paid for has the label `sponsored`, which clients MUST show.

## Queries

| Finds | Query |
| --- | --- |
| Reviews of something | `{"kind": <review>, "body.subject": <uri>}` |
| Someone's | `{"kind": <review>, "author": <them>}` |

**An average takes one count**, and no records: how many gave it each rating
([08 §11.2](../spec/08-queries.md#112-for-each-of-several-values)).

```json count-query
{ "where": { "kind": "<review>", "body.subject": "urn:isbn:9783161484100",
             "body.rating": { "$in": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] } },
  "by": "body.rating" }
```

Reviews by those one follows:

```json query
{ "where": {
    "kind": "<review>", "body.subject": "urn:isbn:9783161484100",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.subject": { "$gte": "did:key:", "$lt": "did:key;" } }, "$select": "body.subject" } } } }
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "review",
  "slot": { "type": "cid", "from": ["body.subject"] },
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
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "rating": { "type": "integer", "min": 1, "max": 10, "index": ["exact", "sort"] },
      "content": { "type": "string", "max": 100000, "index": ["text"] },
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
            "file": {
              "type": "object",
              "fields": {
                "url": { "type": "url", "max": 2048 },
                "type": { "type": "string", "max": 255, "pattern": "[a-z0-9!#$&^_.+\\-]+/[a-z0-9!#$&^_.+\\-]+" },
                "cid": { "type": "cid" },
                "size": { "type": "integer", "min": 0 },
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
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 8, "unique": true, "index": ["exact"] },
      "languages": { "type": "array", "of": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" }, "max": 8, "unique": true, "index": ["exact"] },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] },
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
      }
    },
    "required": ["subject"],
    "requiredAny": [["rating", "content"]]
  }
}
```

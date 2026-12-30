# Classified ad

Something offered or wanted: a bicycle, a room, an evening's work, a home for a kitten.
What's agreed on is between the people.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<classified-ad>",
  "slot": "q5zmt2xwk7ypa",
  "published": "2026-12-27T10:00:00.000Z",
  "updated": "2026-12-28T08:00:00.000Z",
  "expires": "2027-01-27T10:00:00.000Z",
  "body": {
    "title": "Touring skis, 170 cm",
    "type": "sale",
    "content": "Two winters old. The bindings are new.",
    "media": [{
      "variant": "image", "url": "https://files.example.com/files/bafkrei….webp", "type": "image/webp", "cid": "bafkrei…", "size": 183412, "width": 1500, "height": 500,
      "thumbhash": "3OcRJYB4d3h_iIeHeEh3eIhw-j3A", "alt": "The mountain they were last on"
    }],
    "price": { "amount": 18000, "currency": "CHF" },
    "condition": "used",
    "location": "Chur",
    "geohash": "u0qf8",
    "topics": ["skiing"]
  },
  …
}
```

- The slot is random ([Storage and slots](design.md#storage-and-slots)).
- **`expires` SHOULD be there** ([04 §4](../spec/04-versions.md#4-expiration)), a month or so
  ahead, so that what was forgotten goes away. Clients offer to publish it again before then.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title` | `string` | yes | What it is |
| `type` | `string` | yes | What sort of offer ([Types](#types)) |
| `content` | `string` | no | All about it, in [Markdown](fields.md#markdown) |
| `media` | `array` of `media` | no | Pictures and other files, up to 20. The first stands for it ([Media and emoji](media.md)) |
| `price` | `{amount, currency, per}` | no | What's asked, or in one of type `wanted` offered ([Money](fields.md#money)). Without it, it's to be agreed on |
| `condition` | `string` | no | Of a thing: `new`, `like-new`, `used`, `for-parts`. Others may be used |
| `state` | `string` | no | `reserved` or `closed`. Without it, it's still to be had |
| `location` | `string` | no | Where it is, in words |
| `geohash` | `string` | no | Where that is on a map, as a [geohash](https://en.wikipedia.org/wiki/Geohash). Five characters say the area, and not the house |
| `links` | `array` of `{url, title}` | no | Web pages, the main one first: a shop's page to order it on |
| `topics` | `array` of `string` | no | What it is: lowercase, no `#` |
| `languages` | `array` of `string` | no | What the text is in, the main one first |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as ([Labels](fields.md#labels)) |

Apps may add fields of their own ([An app's own fields](fields.md#an-apps-own-fields)).

- **For nothing** is an `amount` of `0`, in the currency its author would have asked for, so whoever looks for
  what's cheap in that one finds it.
- **`per`** in `price` is `hour`, `day`, `week`, `month` or `year`, if the amount is for each.
  Without it, it's for the whole.

## Types

| `type` | Is |
| --- | --- |
| `sale` | A thing for money, or for nothing |
| `rent` | Something to use for a while: a room, a car |
| `service` | Work that someone does |
| `job` | Work that someone wants done, for pay |
| `swap` | A thing for another |
| `wanted` | A thing that someone looks for |

Others may be used. A client shows one that it doesn't know as it is.

## Answering, and closing

- **To answer**, start a [Room](room.md) with its author. A [Comment](comment.md) is for what
  everyone may read.
- **Once it's gone**, set `state` to `closed`, so that whoever comes by a link is told.
  Clients MUST show it, and SHOULD leave closed ones out of searches.
- **Clients MUST warn** that it's public before `location` says a street, or a `geohash` has
  more than 6 characters. It's often someone's home.
- Nothing here holds money until a thing arrives. Clients SHOULD tell a buyer so before
  they pay someone they don't know.

## Queries

| Finds | Query |
| --- | --- |
| Near a place, still to be had | `{"kind": <classified-ad>, "body.geohash": {"$prefix": "u0qf"}, "body.state": {"$exists": false}}` |
| With these words | `{"kind": <classified-ad>, "$text": "touring skis"}` |
| Someone's | `{"kind": <classified-ad>, "author": <them>}` |

Skis for up to 200 francs, the cheapest first. Amounts compare only within one
`currency`, so the query names it:

```json query
{ "where": {
    "kind": "<classified-ad>", "body.type": "sale", "body.topics": "skiing",
    "body.price.currency": "CHF", "body.price.amount": { "$lte": 20000 },
    "body.state": { "$ne": "closed" } },
  "sort": { "body.price.amount": 1 } }
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "classified-ad",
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
      "type": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*", "index": ["exact"] },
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
                "size": { "type": "integer" },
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
      "price": {
        "type": "object",
        "fields": {
          "amount": { "type": "integer", "index": ["exact", "sort"] },
          "currency": { "type": "string", "min": 1, "max": 256, "index": ["exact"] },
          "per": { "type": "string", "values": ["hour", "day", "week", "month", "year"], "index": ["exact"] }
        },
        "required": ["amount", "currency"]
      },
      "condition": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*", "index": ["exact"] },
      "state": { "type": "string", "values": ["reserved", "closed"], "index": ["exact"] },
      "location": { "type": "string", "min": 1, "max": 512, "index": ["text"] },
      "geohash": { "type": "string", "min": 1, "max": 12, "pattern": "[0-9b-hjkmnp-z]+", "index": ["exact", "prefix"] },
      "links": {
        "type": "array",
        "of": { "type": "object", "fields": { "url": { "type": "url", "max": 2048 }, "title": { "type": "string", "min": 1, "max": 128 } }, "required": ["url"] },
        "max": 16
      },
      "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+" }, "max": 32, "unique": true, "index": ["exact"] },
      "languages": { "type": "array", "of": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" }, "max": 8, "unique": true, "index": ["exact"] },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] }
    },
    "required": ["title", "type"],
    "open": true
  }
}
```

# Fundraiser

What someone is raising money for, how much, and how to give. It's for any means of paying,
as a [Tip](tip.md) is.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<fundraiser>",
  "slot": "a-roof-for-the-hut",
  "published": "2026-12-20T09:00:00.000Z",
  "updated": "2026-12-28T09:00:00.000Z",
  "body": {
    "title": "A roof for the hut",
    "summary": "The storm took it. We want it back before spring.",
    "content": "The wood is paid for. What's missing is **a helicopter**.",
    "goal": 1200000,
    "raised": 740000,
    "currency": "CHF",
    "end": "2027-03-01T00:00:00.000Z",
    "image": {
      "url": "https://files.example.com/files/bafkrei….webp", "type": "image/webp", "cid": "bafkrei…", "size": 164220, "width": 1500, "height": 500,
      "thumbhash": "3OcRJYB4d3h_iIeHeEh3eIhw-j3A", "alt": "Mountains at sunset"
    },
    "location": "Above Chur",
    "topics": ["mountains"]
  },
  …
}
```

The slot is a name its author chooses, 1 to 128 letters, digits, `-`, `.`, `_` and `~`, so
that its address reads well. It stays when the title changes.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title` | `string` | yes | What it's for |
| `summary` | `string` | no | A sentence or two about it |
| `content` | `string` | no | The whole story, in Markdown, as an [Article](article.md#the-text) has it |
| `goal` | `integer` | no | How much it takes, in the unit of `currency` ([Money](fields.md#money)) |
| `raised` | `integer` | no | How much has come in, by every means, as its author counts ([What was raised](#what-was-raised)) |
| `currency` | `string` | no | Of what `goal` and `raised` are: `CHF`, `msat`. MUST be there with either |
| `end` | `timestamp` | no | When it ends or ended |
| `methods` | `array` of URI | no | How to give, 1 to 16 ways, as in [Payment methods](payment-methods.md). Without it, its author's own |
| `image` | `image` | no | The one picture that stands for it ([Media and emoji](media.md)) |
| `media` | `array` of `media` | no | The files in the text, up to 20 ([Pictures](article.md#pictures)) |
| `location` | `string` | no | Where it is, in words |
| `geohash` | `string` | no | Where that is on a map, as a [geohash](https://en.wikipedia.org/wiki/Geohash) |
| `links` | `array` of `{url, title}` | no | Web pages, the main one first |
| `mentions` | `array` of URI | no | Whom it's for, and who else is part of it, up to 128 ([Mentions](fields.md#mentions)) |
| `topics` | `array` of `string` | no | What it's about: lowercase, no `#` |
| `languages` | `array` of `string` | no | What the text is in, the main one first |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as ([Labels](fields.md#labels)) |
| `refs` | `array` of refs | no | What else it knows of the URIs it names ([References](fields.md#references)) |

Apps may add fields of their own ([An app's own fields](fields.md#an-apps-own-fields)).

## Giving

1. Pay by one of its `methods`, or else its author's [Payment methods](payment-methods.md).
2. **To say so in public**, publish a [Tip](tip.md) whose `subject` is the fundraiser's address,
   and whose `recipient` is its author. They confirm it with a [Tip receipt](tip-receipt.md).

Whoever would rather not be seen to give stops after the first.

## What was raised

| | Counts | By whom |
| --- | --- | --- |
| `raised` | All that came in, also in cash, by bank and from those who don't say | its author, or their wallet or server |
| Confirmed tips | Only gifts that both sides made public | the client |

- **Clients show `raised`, as its author's word**, or without it the sum of the confirmed
  tips. They MUST NOT add the two up, as the tips are in `raised` already.
- A method that hides what comes in, such as a silent payment, is no hindrance to `raised`.
  Its author counts.
- A program can keep it current, with a key limited to this kind
  ([01 §4.1](../spec/01-keys.md#41-limited-keys)). It says which version it replaces
  ([07 §2.1](../spec/07-relays.md#21-replacing-a-version)), so as not to undo an edit of the text.
- **To end it early**, set `end` to now. After it, clients MUST show that it's over, and
  not offer to give.

## Reading

**Anyone can ask for money, for anything**, in anyone's name. Clients MUST show who asks, with
the account that's checked, if there is one ([The account shown](profile.md#the-account-shown)),
and SHOULD say it when they aren't someone whom the reader or those they follow follow.

News of it are [Post](post.md)s that quote it.

## Queries

`<now>` is the time:

| Finds | Query |
| --- | --- |
| Those not over that have an end | `{"kind": <fundraiser>, "body.end": {"$gt": <now>}}` |
| On a topic | `{"kind": <fundraiser>, "body.topics": "mountains"}` |
| Someone's | `{"kind": <fundraiser>, "author": <them>}` |
| Its confirmed tips | in [Tip](tip.md#queries), with its address as `subject` |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "fundraiser",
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
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "goal": { "type": "integer", "min": 1 },
      "raised": { "type": "integer" },
      "currency": { "type": "string", "min": 1, "max": 256, "index": ["exact"] },
      "end": { "type": "timestamp", "index": ["exact", "sort"] },
      "methods": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 16, "unique": true },
      "image": { "type": "ref", "to": "image" },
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
      "location": { "type": "string", "min": 1, "max": 512, "index": ["text"] },
      "geohash": { "type": "string", "min": 1, "max": 12, "pattern": "[0-9b-hjkmnp-z]+", "index": ["exact", "prefix"] },
      "links": {
        "type": "array",
        "of": { "type": "object", "fields": { "url": { "type": "url", "max": 2048 }, "title": { "type": "string", "min": 1, "max": 128 } }, "required": ["url"] },
        "max": 16
      },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 128, "unique": true, "index": ["exact"] },
      "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+" }, "max": 32, "unique": true, "index": ["exact"] },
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
    "required": ["title"],
    "open": true
  }
}
```

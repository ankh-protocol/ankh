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
    "goal": { "amount": 1200000, "currency": "CHF" },
    "end": "2027-03-01T00:00:00.000Z",
    "methods": ["bitcoin:bc1q…"],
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
| `content` | `string` | no | The whole story, in [Markdown](fields.md#markdown) |
| `goal` | `{amount, currency}` | no | How much it takes ([Money](fields.md#money)). Without it, it's for as much as comes |
| `end` | `timestamp` | no | When it ends or ended |
| `methods` | `array` of URI | no | How to give, 1 to 16 ways, as in [Payment methods](payment-methods.md). Without it, its author's own |
| `image` | `image` | no | The one picture that stands for it ([Media and emoji](media.md)) |
| `media` | `array` of `media` | no | The files in the text, up to 20 ([Pictures](fields.md#pictures)) |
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
   and whose `recipient` is its author. It counts once its payment is found
   ([Checking the payment](tip.md#checking-the-payment)).

Whoever would rather not be seen to give stops after the first.

## What was raised

Clients find it out themselves, so a gift shows as soon as it's made, and its author
needn't be there. They add up:

1. **All that came to its own public addresses**: those among its `methods` where anyone can
   see what comes in, such as an ordinary Bitcoin or Ethereum address. That has the gifts of those who
   don't say so, too. It's what came in, not what's left, and without change from what was
   sent out.
2. **Tips for it that were paid any other way**, to its author, once their payment is found
   ([Checking the payment](tip.md#checking-the-payment)). One whose `transaction` is among the
   first is in the sum already.

- **If it has no `methods`**, its author's own are for other things too, so only tips count.
- **It's at least that much**, and clients SHOULD say so: gifts in cash, by bank, or to a method that
  hides what comes in don't count unless a tip can be checked. Its author can tell of them in the
  text.
- What isn't in the goal's `currency` is converted, and the sum shown as an estimate.
- What isn't in a block yet is shown as on its way.

## Writing

- **For a total that is right at once**, put a new, ordinary address in `methods`, used for nothing
  else. Everyone can then see each gift to it, and where the money goes from there. A silent-payment
  address hides that, but then only gifts whose givers prove them count
  ([Silent payments](tip.md#silent-payments)).
- **Keep its addresses in `methods`** for as long as it's there, or what came to them no longer counts.
- A goal in the currency that's collected, such as `msat`, needs no converting.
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
| Tips for it | in [Tip](tip.md#queries), with its address as `subject` |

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
      "goal": {
        "type": "object",
        "fields": {
          "amount": { "type": "integer", "min": 1, "index": ["exact", "sort"] },
          "currency": { "type": "string", "min": 1, "max": 256, "index": ["exact"] }
        },
        "required": ["amount", "currency"]
      },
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

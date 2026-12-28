# Article

A text with a title, in Markdown: an essay, a guide, a story, a newsletter. What
is short and has no title is a [Post](post.md).

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<article>",
  "slot": "why-ankh",
  "published": "2026-12-20T08:00:00.000Z",
  "updated": "2026-12-21T17:30:00.000Z",
  "body": {
    "title": "Why Ankh uses Falcon",
    "summary": "Signatures that last, and what they cost.",
    "content": "A signature has to outlive the machine that made it.\n\n## The sizes\n\nThanks to [Heidi](did:key:uoCQVf6g…tppw), who measured them.",
    "image": {
      "url": "https://files.example.com/files/bafkrei….webp", "type": "image/webp", "cid": "bafkrei…", "size": 183412, "width": 1600, "height": 900,
      "thumbhash": "1QcSHQRnh493V4dIh4eXh1h4kJUI", "alt": "The ankh on a whiteboard"
    },
    "mentions": ["did:key:uoCQVf6g…tppw"],
    "topics": ["quantum", "cryptography"],
    "languages": ["en"]
  },
  …
}
```

- **The slot is a name its author chooses**, 1 to 128 letters, digits, `-`, `.`,
  `_` and `~`, so that its address reads well. It stays when the title changes.
- An edit is a new version, at the same address. What answers or quotes it stays
  with it.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title` | `string` | yes | What it's called, up to 256 characters. It isn't repeated in `content` |
| `content` | `string` | yes | The text, in Markdown ([The text](#the-text)) |
| `summary` | `string` | no | A sentence or two, to show where the text isn't |
| `image` | `image` | no | The one picture that stands for it, shown with its title ([Media and emoji](media.md)) |
| `mentions` | `array` of URI | no | The people named, on Ankh or elsewhere, up to 128 ([Mentions](fields.md#mentions)) |
| `topics` | `array` of `string` | no | What it's about: lowercase, no `#` |
| `media` | `array` of `media` | no | The files in the text, up to 20 ([Pictures](#pictures)) |
| `languages` | `array` of `string` | no | What the text is in, the main one first: `pt-BR` |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as ([Labels](fields.md#labels)) |
| `refs` | `array` of refs | no | What else it knows of the URIs it names: versions, relays ([References](fields.md#references)) |

Apps may add fields of their own ([An app's own fields](fields.md#an-apps-own-fields)).

## The text

`content` is [CommonMark](https://spec.commonmark.org/), with the tables and
strikethrough of [GitHub's](https://github.github.com/gfm/).

- **No HTML.** Clients MUST show any in it as text, or leave it out. They MUST NOT
  put it in a page.
- **Links** are to `https:`, `http:`, `mailto:` and `ankh:` URIs, and people's.
  Clients MUST NOT open any other, such as `javascript:`.
- **A person** is mentioned by a link to their URI in `mentions`, as Heidi is
  above: `[Heidi](did:key:…)`. A client shows any other link to a person as a link.
- **A record** is linked to by its `ankh:` URI. One that's alone in a paragraph
  SHOULD be shown as the record itself.
- Headings start at `##`, since the title is the first. There are no facets:
  Markdown says what they would.

### Pictures

Pictures, videos and sounds are written `![what it shows](URL)`. A client loads
one only if its URL is that of an entry in `media`, which says its size, type and
hash, and shows the rest as links. So a text can't make its readers' clients fetch
from a server it doesn't say.

## Writing

- **Say what an edit replaces** ([07 §2.1](../spec/07-relays.md#21-replacing-a-version)),
  so that two devices don't undo each other's.
- **A draft** is an article in a hidden space of the author's own
  ([12 §1.1](../spec/12-spaces.md#11-owners)). To publish it, publish the same in
  public, and delete the draft.
- **A long one may be refused.** Every relay takes records up to the `maxBytes` its
  rules say ([10 §1.1](../spec/10-policy.md#11-which-records-it-takes)), often
  65,536 bytes. A client SHOULD say so before, not after. A book is several articles, on a
  [List](list.md).

## Queries

| Finds | Query |
| --- | --- |
| Someone's articles | `{"kind": <article>, "author": <them>}` |
| Articles on a topic | `{"kind": <article>, "body.topics": "quantum"}` |
| Articles with these words | `{"kind": <article>, "$text": "falcon signatures"}` |

For a page of titles, leave out the text with `fields`
([08 §6](../spec/08-queries.md#6-fields)):

```json query
{ "where": { "kind": "<article>" }, "fields": { "body.content": 0 }, "limit": 20 }
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "article",
  "slot": { "type": "string", "max": 128, "pattern": "[A-Za-z0-9._~\\-]+" },
  "types": {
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
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "title": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
      "content": { "type": "string", "max": 1000000, "index": ["text"] },
      "image": { "type": "ref", "to": "image" },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 128, "unique": true, "index": ["exact"] },
      "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+" }, "max": 32, "unique": true, "index": ["exact"] },
      "languages": {
        "type": "array",
        "of": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" },
        "max": 8,
        "unique": true,
        "index": ["exact"]
      },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] },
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
    "required": ["title", "content"],
    "open": true
  }
}
```

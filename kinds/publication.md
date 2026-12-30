# Publication

A work with pages, and the files to read it in: a book, an issue of a magazine, a comic, a
paper, a zine. What's read in the app itself is an [Article](article.md).

```json record
{
  "author": "did:key:uoCQQb8w…k2lQ",
  "kind": "<publication>",
  "slot": "huts-of-the-high-alps",
  "published": "2026-12-03T09:00:00.000Z",
  "updated": "2026-12-03T09:00:00.000Z",
  "body": {
    "title": "Huts of the high Alps",
    "summary": "Forty of them, with who keeps them and how to get there.",
    "credits": [
      { "name": "Heidi", "role": "author", "uri": "did:key:uoCQVf6g…tppw" },
      { "name": "Olivia", "role": "editor", "uri": "did:key:uoCQQb8w…k2lQ" }
    ],
    "image": {
      "url": "https://files.example.com/files/bafkrei….webp", "type": "image/webp", "cid": "bafkrei…", "size": 98112, "width": 800, "height": 1200,
      "thumbhash": "3OcRJYB4d3h_iIeHeEh3eIhw-j3A", "alt": "Mountains at sunset"
    },
    "files": [
      { "name": "huts.epub", "url": "https://files.example.com/files/bafkrei….epub", "type": "application/epub+zip", "cid": "bafkrei…", "size": 6291456 },
      { "name": "huts.pdf", "url": "https://files.example.com/files/bafkrei….pdf", "type": "application/pdf", "cid": "bafkrei…", "size": 18874368 }
    ],
    "identifiers": ["urn:isbn:9783161484100"],
    "released": "2026-12-03T00:00:00.000Z",
    "languages": ["en"]
  },
  …
}
```

The slot is a name its author chooses, 1 to 128 letters, digits, `-`, `.`, `_` and `~`, so
that its address reads well. It stays when the title changes.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title` | `string` | yes | What it's called. An issue's has the magazine's name: `Ridge, winter 2026` |
| `credits` | `array` of credits | no | Who wrote it, drew it, translated it or put it out, up to 32 ([Credits](fields.md#credits)) |
| `files` | `array` of files | no | What there is to read, 1 to 16 ([Files](#files)) |
| `image` | `image` | no | Its cover ([Media and emoji](media.md)) |
| `summary` | `string` | no | A sentence or two about it |
| `content` | `string` | no | All about it, in [Markdown](fields.md#markdown) |
| `released` | `timestamp` | no | When it first came out, at midnight UTC of its date |
| `identifiers` | `array` of URI | no | What it's known by elsewhere: its ISBN or DOI ([Identifiers](fields.md#identifiers)) |
| `license` | `string` | no | How it may be used, as an [SPDX](https://spdx.org/licenses/) expression: `CC-BY-4.0` |
| `links` | `array` of `{url, title}` | no | Web pages, the main one first: where to buy it |
| `mentions` | `array` of URI | no | Up to 64. SHOULD have those in `credits` who have a URI, so they are told |
| `topics` | `array` of `string` | no | What it's about: lowercase, no `#` |
| `languages` | `array` of `string` | no | What it's written in, the main one first |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as ([Labels](fields.md#labels)) |

Apps may add fields of their own ([An app's own fields](fields.md#an-apps-own-fields)).

## Files

Each has `name`, `url`, `type`, `cid` and `size`, all required, as a `file` in `media`
([Media and emoji](media.md#what-a-record-says-of-a-file)).

- **They're one work in several forms**, such as EPUB, PDF and CBZ. A translation, or
  another edition, is a publication of its own.
- Clients MUST NOT fetch one until the reader asks, and SHOULD show it without running
  scripts or loading anything from elsewhere, as an EPUB can ask for both.
- One that's only sold has no `files`, and says where in `links`.

## Magazines and series

A magazine, a series or a comic with many issues is a [List](list.md) of type `series`,
whose items are its publications, the first first. Whoever wants to hear of new ones
[follows](follow.md) the list. Those changed last, with their publications:

```json query
{ "where": {
    "kind": "<list>", "body.type": "series",
    "meta.uri": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.subject": { "$gte": "ankh:", "$lt": "ankh;" } }, "$select": "body.subject" } } },
  "sort": { "updated": -1 },
  "include": [{ "where": { "meta.uri": { "$in": { "$select": "body.items.subject" } } } }] }
```

## What people say of it

- A [Review](review.md) is of its identifier if it has one, or else of its address. Clients
  ask for both.
- A shelf is a [List](list.md#slots-that-apps-share) of type `books`.

## Queries

| Finds | Query |
| --- | --- |
| All by an author, whoever put it out | `{"kind": <publication>, "body.credits.uri": <them>}` |
| The one with an ISBN | `{"kind": <publication>, "body.identifiers": "urn:isbn:9783161484100"}` |
| As someone types | `{"kind": <publication>, "$or": [{"body.title": {"$prefix": "hut"}}, {"body.credits.name": {"$prefix": "hut"}}]}` |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "publication",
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
        "max": 32
      },
      "files": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 255, "pattern": "[a-z0-9!#$&^_.+\\-]+/[a-z0-9!#$&^_.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "name": { "type": "string", "min": 1, "max": 255 }
          },
          "required": ["url", "type", "cid", "size", "name"]
        },
        "min": 1,
        "max": 16
      },
      "image": { "type": "ref", "to": "image" },
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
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
    "required": ["title"],
    "open": true
  }
}
```

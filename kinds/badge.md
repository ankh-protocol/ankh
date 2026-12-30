# Badge

Something to award people: for finishing a course, for helping out, for being there. This
record says what it is. Who has earned it is in [Badge award](badge-award.md)s.

```json record
{
  "author": "did:key:uoCQQb8w…k2lQ",
  "kind": "<badge>",
  "slot": "first-light",
  "published": "2026-12-01T09:00:00.000Z",
  "updated": "2026-12-01T09:00:00.000Z",
  "body": {
    "name": "First light",
    "summary": "Was there when Lantern was first lit.",
    "icon": {
      "url": "https://files.example.com/files/bafkrei….webp", "type": "image/webp", "cid": "bafkrei…", "size": 14208, "width": 256, "height": 256,
      "thumbhash": "1QcSHQRnh493V4dIh4eXh1h4kJUI", "alt": "A small flame"
    }
  },
  …
}
```

The slot is a name its author chooses, 1 to 128 letters, digits, `-`, `.`, `_` and `~`.
It stays when `name` changes.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | `string` | yes | What it's called |
| `icon` | `avatar` | yes | What it looks like, always shown small ([Media and emoji](media.md)) |
| `image` | `image` | no | The same, or more of it, for whoever opens it |
| `summary` | `string` | no | What it's for, in a sentence or two |
| `content` | `string` | no | All about it, and what it takes to earn one, in Markdown, as an [Article](article.md#the-text) has it |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as ([Labels](fields.md#labels)) |

## What it's worth

- **It's worth what its author's word is.** Anyone can make a badge with any name and
  picture. So clients MUST show whose a badge is, wherever they show more than its icon.
- **Software doesn't go by it.** What lets people in, or lets them do more, is a
  [Standing](standing.md).
- **An edit changes every one that was awarded.** Clients MAY show when a badge changed after
  it was. One that's to mean something else is a badge of its own.

## Queries

| Finds | Query |
| --- | --- |
| Someone's badges, to award | `{"kind": <badge>, "author": <them>}` |
| Who has earned one | in [Badge award](badge-award.md#queries) |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "badge",
  "slot": { "type": "string", "max": 128, "pattern": "[A-Za-z0-9._~\\-]+" },
  "types": {
    "avatar": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 131072 },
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
      "name": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
      "icon": { "type": "ref", "to": "avatar" },
      "image": { "type": "ref", "to": "image" },
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] }
    },
    "required": ["name", "icon"]
  }
}
```

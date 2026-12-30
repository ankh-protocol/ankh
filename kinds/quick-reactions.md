# Quick reactions

The reactions someone wants at hand, in their order, for all their apps to offer first. They are
encrypted, so only their author can read them.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<quick-reactions>",
  "slot": "",
  "published": "2026-12-14T18:40:00.000Z",
  "updated": "2026-12-14T18:40:00.000Z",
  "body": { "key": "bafkreid7…", "quick": "gMAC…" },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `key` | `cid` | yes | The name of the author's encryption key that opens `quick` ([06 §1](../spec/06-encryption.md#1-encryption-keys)) |
| `quick` | `encrypted` | yes | The reactions ([below](#what-is-in-it)), which only the author can open |

## What is in it

```json quick-reactions.body.quick
{ "reactions": ["❤️", "🔥", "bafkreiddd4…k2"],
  "emojis": [{ "name": "blobcat", "url": "https://emoji.example/blobcat.webp", "type": "image/webp", "cid": "bafkreiddd4…k2", "size": 8412, "width": 128, "height": 128 }] }
```

| Member | Type | Required | Meaning |
| --- | --- | --- | --- |
| `reactions` | `array` of `string` | yes | Up to 32, the first first, each as in a [Reaction](reaction.md): an emoji, or the `cid` of a custom one |
| `emojis` | `array` of `emoji` | no | The custom ones ([Custom emoji](media.md#custom-emoji)) |

- **The first is what one tap gives**, such as a heart button's. Without this record, or
  with none in it, an app offers what it likes.
- An app with room for fewer shows as many as it has room for, from the start.
- It's open: apps may add members of their own, and MUST keep those they don't
  know when they edit it.

## Writing

- Say which version an edit replaces, or `null` for the first
  ([07 §2.1](../spec/07-relays.md#21-replacing-a-version)).
- Publish it to its author's homes ([11 §3](../spec/11-homes.md#3-publishing)), and nowhere else.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "quick-reactions",
  "slot": { "type": "string", "max": 0 },
  "readers": ["author"],
  "types": {
    "emoji": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 131072 },
        "width": { "type": "integer", "min": 1 },
        "height": { "type": "integer", "min": 1 },
        "name": { "type": "string", "min": 1, "max": 64, "pattern": "[\\p{L}\\p{M}\\p{N}_\\-]+" }
      },
      "required": ["url", "type", "cid", "size", "width", "height", "name"]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "key": { "type": "cid" },
      "quick": {
        "type": "encrypted",
        "key": "body.key",
        "of": {
          "type": "object",
          "fields": {
            "reactions": { "type": "array", "of": { "type": "string", "min": 1, "max": 128 }, "max": 32, "unique": true },
            "emojis": { "type": "array", "of": { "type": "ref", "to": "emoji" }, "max": 32 }
          },
          "required": ["reactions"],
          "open": true
        }
      }
    },
    "required": ["key", "quick"]
  }
}
```

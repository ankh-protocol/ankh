# Message reaction

Someone's reactions to one thing in a [Room](room.md): what a
[Reaction](reaction.md) is elsewhere. It is never published by itself, only in
a [Room record](room-record.md).

| Kind | `message-reaction` |
| --- | --- |
| Id | `bafkreieo57fkxwcfidg5r5fojs7a4f52eqcmwo3jsmowmzv2iisb5tmgnm` |
| Storage | addressable |
| Slot | made from `subject` |
| In a space | never |
| Published | never by itself: relays refuse it |
| Read by | the room's members |
| Deleted by | its author |

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<message-reaction>",
  "slot": "bafkreif2…",
  "body": {
    "locator": "Zk1x…",
    "subject": "ankh:did:key:uoCQVf6g…tppw/<message>/p6yqcueapkm3x",
    "reactions": ["❤️"]
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `locator` | `string` | yes | The room's ([Kinds for rooms](room.md#kinds-for-rooms)) |
| `subject` | URI | yes | What it's to: a message, by its address |
| `reactions` | `array` of `string` | yes | Emoji, or the `cid` of a custom one in `emojis`, as in a [Reaction](reaction.md) |
| `emojis` | `array` of `emoji` | no | The custom ones, each encrypted ([Custom emoji](media.md#custom-emoji)) |

- Its slot is made from its subject, so each person has one record of what they
  think of a message, and another version changes it.
- **To take back the last**, publish a version with no `reactions`. A deletion
  is public, so there are none in rooms.

## Definition

The exact definition, whose hash is the kind's id
([02 §2](../spec/02-definitions.md#2-kind-ids)):

```json definition
{
  "name": "message-reaction",
  "storage": "addressable",
  "slot": { "type": "cid", "from": ["body.subject"] },
  "publish": "refuse",
  "space": "forbidden",
  "types": {
    "emoji": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 131072 },
        "secret": { "type": "key", "role": ["file"] },
        "width": { "type": "integer", "min": 1 },
        "height": { "type": "integer", "min": 1 },
        "name": { "type": "string", "min": 1, "max": 64, "pattern": "[\\p{L}\\p{M}\\p{N}_\\-]+" }
      },
      "required": ["url", "type", "cid", "size", "secret", "width", "height", "name"]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "locator": { "type": "string", "pattern": "[A-Za-z0-9_\\-]{43}" },
      "subject": { "type": "url", "max": 2048 },
      "reactions": { "type": "array", "of": { "type": "string", "min": 1, "max": 128 }, "max": 16, "unique": true },
      "emojis": { "type": "array", "of": { "type": "ref", "to": "emoji" }, "max": 32 }
    },
    "required": ["locator", "subject", "reactions"]
  }
}
```

# Message

Something said in a [Room](room.md): a direct message, or one to a group. It is
never published by itself, only in a [Room record](room-record.md).

| Kind | `message` |
| --- | --- |
| Id | `bafkreigclojwo7dn3eb4dbujdgu2vk5tjf7gafuinnxjen6xnzqqdnxvmu` |
| Storage | addressable |
| Slot | random |
| In a space | never |
| Published | never by itself: relays refuse it |
| Read by | the room's members |
| Deleted by | its author, by [a last version](#editing-and-deleting) |

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<message>",
  "slot": "p6yqcueapkm3x",
  "published": "2026-12-20T11:02:44.519Z",
  "updated": "2026-12-20T11:02:44.519Z",
  "body": {
    "locator": "Zk1x…",
    "content": "Lunch?"
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `locator` | `string` | yes | The room's ([Kinds for rooms](room.md#kinds-for-rooms)) |
| `content` | `string` | yes | The text |
| `state` | `string` | no | `deleted`: this is the last version ([below](#editing-and-deleting)) |
| `parent` | URI | no | The message it answers, by its address ([01 §5.1](../spec/01-records.md#51-a-records-uri)) |
| `mentions` | `array` of URIs | no | People it names ([Mentions](fields.md#mentions)) |
| `facets` | `array` of facets | no | Mentions, links, custom emoji and styles in the text ([Facets](fields.md#facets)) |
| `media` | `array` of `media` | no | Files, as in a post, each encrypted ([Media and emoji](media.md)) |
| `emojis` | `array` of `emoji` | no | Custom emoji, each encrypted ([Custom emoji](media.md#custom-emoji)) |
| `refs` | `array` of refs | no | Previews of its links, each `image` encrypted, so a reader's client needn't tell a page's server of it ([Previews](fields.md#previews)) |

- **Every file is encrypted**
  ([11 §3](../spec/11-encryption.md#3-encrypted-files)): one without a
  `secret` makes the message invalid. So a custom emoji's server doesn't see
  which one was sent.
- An app that shows only `content` shows the message. All else is optional to
  support.
- Relays take room records of up to 64 KiB
  ([08 §1.2](../spec/08-policy.md#12-limits)), so a message is at most 32 KiB
  with its padding. Longer text goes in a file.

## Editing and deleting

- **To edit** it, send a new version, with `prev`
  ([04 §1](../spec/04-versions.md#1-addresses-and-versions)).
- **To delete** it, send a version with `state` `deleted`, `content` `""` and no
  other field but `locator`. It stays the current version, whatever comes after.
  Clients MUST then drop what the others said. Relays still hold those,
  encrypted, unless they're deleted too
  ([Deleting](room-record.md#deleting)).
- **To have it go by itself**, give it `expires`
  ([04 §4](../spec/04-versions.md#4-expiration)): relays drop it, and clients
  too.

## Definition

The exact definition, whose hash is the kind's id
([02 §2](../spec/02-definitions.md#2-kind-ids)):

```json definition
{
  "name": "message",
  "storage": "addressable",
  "slot": { "type": "string", "min": 1 },
  "publish": "refuse",
  "space": "forbidden",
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
          "required": ["url", "type", "cid", "size", "secret", "width", "height"]
        }
      },
      "required": ["url", "type", "cid", "size", "secret", "width", "height", "thumbhash"]
    },
    "media": {
      "type": "union",
      "tag": "variant",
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
                "required": ["url", "type", "cid", "size", "secret", "width", "height"]
              },
              "min": 1,
              "max": 8
            },
            "captions": {
              "type": "array",
              "of": {
                "type": "object",
                "fields": {
                  "language": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*" },
                  "url": { "type": "url", "max": 2048 },
                  "type": { "type": "string", "max": 64, "pattern": "text/[a-z0-9.+\\-]+" },
                  "cid": { "type": "cid" },
                  "size": { "type": "integer", "min": 1, "max": 524288 },
                  "secret": { "type": "key", "role": ["file"] }
                },
                "required": ["language", "url", "type", "cid", "size", "secret"]
              },
              "min": 1,
              "max": 32
            },
            "loop": { "type": "boolean" }
          },
          "required": ["url", "type", "cid", "size", "secret", "width", "height", "durationMs", "poster"]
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
                  "language": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*" },
                  "url": { "type": "url", "max": 2048 },
                  "type": { "type": "string", "max": 64, "pattern": "text/[a-z0-9.+\\-]+" },
                  "cid": { "type": "cid" },
                  "size": { "type": "integer", "min": 1, "max": 524288 },
                  "secret": { "type": "key", "role": ["file"] }
                },
                "required": ["language", "url", "type", "cid", "size", "secret"]
              },
              "min": 1,
              "max": 32
            }
          },
          "required": ["url", "type", "cid", "size", "secret", "durationMs"]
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
          "required": ["url", "type", "cid", "size", "secret", "name"]
        }
      }
    },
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
    },
    "facet": {
      "type": "object",
      "fields": {
        "start": { "type": "integer", "max": 100000 },
        "end": { "type": "integer", "min": 1, "max": 100000 },
        "styles": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "min": 1, "max": 8, "unique": true },
        "feature": {
          "type": "union",
          "tag": "variant",
          "variants": {
            "mention": { "type": "object", "fields": { "uri": { "type": "url", "max": 2048 } }, "required": ["uri"] },
            "link": { "type": "object", "fields": { "uri": { "type": "url", "max": 2048 } }, "required": ["uri"] },
            "emoji": { "type": "object", "fields": { "cid": { "type": "cid" } }, "required": ["cid"] }
          },
          "closed": false
        }
      },
      "required": ["start", "end"],
      "requiredAny": [["styles", "feature"]]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "locator": { "type": "string", "pattern": "[A-Za-z0-9_\\-]{43}" },
      "content": { "type": "string", "max": 100000 },
      "state": { "type": "string", "values": ["deleted"], "ratchet": true },
      "parent": { "type": "url", "max": 2048 },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 64, "unique": true },
      "media": { "type": "array", "of": { "type": "ref", "to": "media" }, "max": 20 },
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
      },
      "emojis": { "type": "array", "of": { "type": "ref", "to": "emoji" }, "max": 32 },
      "facets": { "type": "array", "of": { "type": "ref", "to": "facet" }, "max": 256 }
    },
    "required": ["locator", "content"]
  }
}
```

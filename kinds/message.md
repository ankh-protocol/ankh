# Message

Something private, to 1–64 people. It is never published by itself: each of
its readers gets it in a [Wrap](wrap.md).

| Kind | `message` |
| --- | --- |
| Id | `bafkreihi22ivds63pudptf2ntqkxnc3wy6yyvt24fcak6uzzooir4vmb5y` |
| Storage | regular |
| In a space | never |
| Published | never by itself: relays refuse it |
| Read by | its author, and whoever it names in `to` |
| Deleted by | its author |

```json
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<message>",
  "published": "2026-12-20T11:02:44.519Z",
  "body": {
    "to": ["did:key:uoCQ1CJy…dKsw"],
    "content": "Lunch?"
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `to` | `array` of `identity` | yes | Whom it's to. Its conversation is its author and `to`, as a set |
| `content` | `string` | yes | The text |
| `parent` | URI | no | The message it answers, `ankh:<author>/<id>` ([01 §5.1](../spec/01-records.md#51-a-records-uri)) |
| `facets` | `array` of facets | no | Links, custom emoji and styles in the text ([Facets](fields.md#facets)) |
| `media` | `array` of `media` | no | Files, as in a post, each encrypted ([Media and emoji](media.md)) |
| `emojis` | `array` of `emoji` | no | Custom emoji, each encrypted ([Custom emoji](media.md#custom-emoji)) |
| `refs` | `array` of refs | no | Previews of its links, each `image` encrypted, so a reader's client needn't tell a page's server of it ([Previews](fields.md#previews)) |

- **Every file is encrypted**
  ([11 §3](../spec/11-encryption.md#3-encrypted-files)): one without a
  `secret` makes the message invalid. So a custom emoji's server doesn't see
  which one was sent.
- No edits or deletions yet ([to do](../docs/todo.md#messages)).

## Definition

The exact definition, whose hash is the kind's id
([02 §2](../spec/02-definitions.md#2-kind-ids)):

<details>
<summary>Show it</summary>

```json
{
  "name": "message",
  "storage": "regular",
  "publish": "refuse",
  "space": "forbidden",
  "readers": ["author", "body.to"],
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
      "to": { "type": "array", "of": { "type": "identity" }, "min": 1, "max": 64, "unique": true, "index": ["exact"] },
      "content": { "type": "string", "max": 100000 },
      "parent": { "type": "url", "max": 2048 },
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
    "required": ["to", "content"]
  }
}
```

</details>

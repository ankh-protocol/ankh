# Issue

Something to do or discuss about a [Repository](repository.md): a bug, an idea, a
question. Anyone can write one.

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<issue>",
  "slot": "t4m2kqzvwx7ha",
  "published": "2026-12-22T09:12:00.000Z",
  "updated": "2026-12-22T09:12:00.000Z",
  "body": {
    "repository": "ankh:did:key:uoCQVf6g…tppw/<repository>/lantern",
    "title": "The light goes out when the window is small",
    "content": "Below 320 pixels, the lantern isn't drawn.\n\n1. Open `/home`\n2. Make the window narrow",
    "topics": ["bug"],
    "mentions": ["did:key:uoCQVf6g…tppw"]
  },
  …
}
```

The slot is random ([Storage and slots](design.md#storage-and-slots)), so a
bridge can use an issue's number on another site.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `repository` | `address` | yes | The [Repository](repository.md) it's about, by its address |
| `title` | `string` | yes | What it's about, in a line |
| `content` | `string` | yes | The rest, in Markdown; `""` if the title says it all |
| `topics` | `array` of `string` | no | What sort of issue its author says it is, lowercase, no `#`: `bug` |
| `mentions` | `array` of URI | no | SHOULD have the repository's author, so they are told, and anyone the text names ([Mentions](fields.md#mentions)) |
| `media` | `array` of `media` | no | Screenshots and other files, up to 20 ([Media and emoji](media.md)) |
| `refs` | `array` of refs | no | What else it knows of the URIs it names ([References](fields.md#references)) |
| `withdrawn` | `boolean` | no | `true` if its author no longer asks for anything |

What became of it is its [Issue status](issue-status.md), which is the
repository's to say. All that its own author can do is withdraw it, edit it, or
delete it.

## Writing

- Publish it to the homes of the repository's author too
  ([11 §3](../spec/11-homes.md#3-publishing)), or they may never find it.
- An issue of a repository in a space is in that space.
- **What answers it is a [Comment](comment.md)**, whose first ancestor is the
  issue's address. Agreeing is a [Reaction](reaction.md).
- Markdown is someone else's. Clients MUST NOT run HTML that's in it, and SHOULD
  NOT fetch images it names until asked, as their servers would learn who reads.
  Those in `media` are named by their CIDs.

## Queries

| Finds | Query |
| --- | --- |
| All of a repository's | `{"kind": <issue>, "body.repository": <its address>}` |
| Those with some words | the same with `"$text": "window light"` |
| Someone's | `{"kind": <issue>, "author": <them>}` |
| What's said of one | `{"kind": <comment>, "body.ancestors": <its address>}` |

**Those that are open** are the ones neither withdrawn nor closed, which is a join
with what the repository's author said ([08 §8](../spec/08-queries.md#8-joins)):

```json query
{
  "where": {
    "kind": "<issue>",
    "body.repository": "ankh:did:key:uoCQVf6g…tppw/<repository>/lantern",
    "body.withdrawn": { "$ne": true },
    "meta.uri": {
      "$nin": {
        "$from": {
          "kind": "<issue-status>",
          "author": "did:key:uoCQVf6g…tppw",
          "body.repository": "ankh:did:key:uoCQVf6g…tppw/<repository>/lantern",
          "body.status": { "$in": ["closed", "merged"] }
        },
        "$select": "body.subject"
      }
    }
  }
}
```

A relay may refuse that for a repository with over 10,000 closed ones
([10 §1.2](../spec/10-policy.md#12-limits)). This works for any: it sends the
status of each issue of a page, and the client leaves out the closed
([08 §9](../spec/08-queries.md#9-includes)):

```json query
{
  "where": {
    "kind": { "$in": ["<issue>", "<pull-request>"] },
    "body.repository": "ankh:did:key:uoCQVf6g…tppw/<repository>/lantern"
  },
  "include": [{ "where": { "kind": "<issue-status>", "author": "did:key:uoCQVf6g…tppw", "body.subject": { "$in": { "$select": "meta.uri" } } } }]
}
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "issue",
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
      "repository": { "type": "address", "index": ["exact"] },
      "title": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 128, "unique": true, "index": ["exact"] },
      "topics": {
        "type": "array",
        "of": {
          "type": "string",
          "max": 64,
          "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+"
        },
        "max": 32,
        "unique": true,
        "index": ["exact"]
      },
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
                      "language": {
                        "type": "string",
                        "max": 35,
                        "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*"
                      },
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
                      "language": {
                        "type": "string",
                        "max": 35,
                        "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*"
                      },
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
      },
      "withdrawn": { "type": "boolean", "index": ["exact"] }
    },
    "required": ["repository", "title", "content"]
  }
}
```

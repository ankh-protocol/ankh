# 13 Social media

**TL;DR:** the kinds a social app is made of: profiles, follows, posts,
comments, reactions, reposts and payment methods, and the queries that make
feeds of them. Reactions and reposts are of anything with a URI: a record, a
person, a web page.

Fields these kinds share, labels, media, custom emoji, previews and facets are in
[08](08-conventions.md); the kinds' ids are in
[04 §7](04-records.md#7-kinds-this-specification-defines).

**In a space**, everything about a record stays with it: a comment on, a
reaction to or a repost of a record in a space SHOULD be in that space
([10 §2](10-spaces.md#2-records-in-a-space)). A public one would show its
address to everyone.

## 1. Profiles

Who an identity is. Slot `""`; bio in `content`, with `facets`, `mentions`,
`topics` and `emojis` as a post has (§3). `avatar` and `banner` are an `avatar`
and an `image` ([08 §3](08-conventions.md#3-media)). `links` are the person's
web pages, the main one first; that they're theirs is only what they say.
`location` is in their own words. `labels` say what the account is, such as
`bot` ([08 §2.1](08-conventions.md#21-labels)).

Feeds load a profile for every author, so it stays small: a bio mentions at most
8, and how to pay its author is in their payment methods (§8).

```json
{
  "name": "profile",
  "storage": "addressable",
  "slot": { "type": "string", "max": 0 },
  "types": {
    "avatar": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 131072 },
        "secret": { "type": "key", "role": ["file"] },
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
      "required": ["url", "type", "cid", "size", "width", "height", "name"]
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
            "topic": { "type": "object", "fields": { "topic": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_]+" } }, "required": ["topic"] },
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
      "name": { "type": "string", "max": 256, "index": ["prefix", "text"] },
      "avatar": { "type": "ref", "to": "avatar" },
      "banner": { "type": "ref", "to": "image" },
      "content": { "type": "string", "max": 10000, "index": ["text"] },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 8, "unique": true, "index": ["exact"] },
      "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_]+" }, "max": 32, "unique": true, "index": ["exact"] },
      "emojis": { "type": "array", "of": { "type": "ref", "to": "emoji" }, "max": 8 },
      "facets": { "type": "array", "of": { "type": "ref", "to": "facet" }, "max": 256 },
      "links": { "type": "array", "of": { "type": "object", "fields": { "url": { "type": "url", "max": 2048 }, "title": { "type": "string", "min": 1, "max": 128 } }, "required": ["url"] }, "max": 16 },
      "location": { "type": "string", "max": 128 },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] }
    }
  }
}
```

### 1.1 In a space

A member MAY have another profile in a space, at an address of its own
([10 §2](10-spaces.md#2-records-in-a-space)).

- In the space, clients SHOULD show it in place of the public one. For someone
  without one there, such as a `reader`, who can't publish it, they show the
  public one.
- It replaces the public one whole. Clients MUST NOT fill in what it lacks from
  the public one: it may have been left out on purpose.
- Clients MUST NOT show it outside the space.
- Its pictures are encrypted as any file in a space is
  ([06 §5](06-encryption.md#5-encrypted-files)).

Payment methods (§8) in a space work the same way.

## 2. Follows

A **follow** says that its author follows an identity, which is its slot. The
body is empty. To unfollow, delete it.

```json
{
  "name": "follow",
  "storage": "addressable",
  "slot": { "type": "identity" },
  "body": { "type": "object", "fields": {} }
}
```

| Finds | Query |
| --- | --- |
| Whom someone follows | `{"kind": <follow>, "author": <them>}` |
| Someone's followers | `{"kind": <follow>, "slot": <them>}`; counted, how many |
| Which of someone's followers one follows | `{"kind": <follow>, "slot": <them>, "author": {"$in": {"$from": {"kind": <follow>, "author": <me>}, "$select": "slot"}}}`; with oneself as `<them>`, who follows back |
| Whom of a page's authors one follows | an include by `slot` ([05 §2.9](05-relays.md#29-includes)) |

- `published` says since when.
- It goes to the homes of whom it's of too
  ([14 §3](14-homes.md#3-publishing)), so they are told, and
  can find their followers there.
- **To follow in private**, put it in a personal space
  ([10 §1.1](10-spaces.md#11-owners)). It then goes nowhere else, and tells
  no one.
- What else an app keeps of someone followed, such as a name of one's own for
  them, or whether to show their reposts, is private data
  ([08 §9](08-conventions.md#9-private-data)).

## 3. Posts

A **post** starts a thread and answers nothing. Its slot is random
([08 §4](08-conventions.md#4-storage-references-and-slots)).

`content` is plain text, and `facets` mark ranges of it
([08 §8](08-conventions.md#8-facets)), by code points: a mention, a link, a
topic or a custom emoji, and styles such as bold. `mentions` names people by URI, an Ankh identity or an
account elsewhere, and `mentions` and `topics` stay what queries find.
`emojis` holds the custom emoji ([08 §3.1](08-conventions.md#31-custom-emoji)).

- `quote` is what the post passes on with something to say: a record, or a web
  page.
- `refs` has a web page's preview, for a link in the text or in `quote`
  ([08 §4.1](08-conventions.md#41-previews)).
- `labels` say what to hide it for, or mark it as
  ([08 §2.1](08-conventions.md#21-labels)).

```json
"body": {
  "content": "🚀 Thanks @ivy and @fiatjaf: ankh.dev/why #Quantum :blobcat:",
  "mentions": ["did:key:uoCQ1CJy…dKsw", "nostr:npub180cvv07t…jh6w6"],
  "topics": ["quantum"],
  "emojis": [{ "name": "blobcat", "url": "https://emoji.example/blobcat.webp", "type": "image/webp", "cid": "bafkreiddd4…k2", "size": 8412, "width": 128, "height": 128 }],
  "facets": [
    { "start": 9, "end": 13, "feature": { "variant": "mention", "uri": "did:key:uoCQ1CJy…dKsw" } },
    { "start": 18, "end": 26, "feature": { "variant": "mention", "uri": "nostr:npub180cvv07t…jh6w6" } },
    { "start": 28, "end": 40, "feature": { "variant": "link", "uri": "https://ankh.dev/why-ankh-uses-falcon" } },
    { "start": 41, "end": 49, "feature": { "variant": "topic", "topic": "quantum" } },
    { "start": 50, "end": 59, "feature": { "variant": "emoji", "cid": "bafkreiddd4…k2" } }
  ]
}
```

```json
{
  "name": "post",
  "storage": "addressable",
  "slot": { "type": "string" },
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
                  "language": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*" },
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
                  "language": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*" },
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
      "required": ["url", "type", "cid", "size", "width", "height", "name"]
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
            "topic": { "type": "object", "fields": { "topic": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_]+" } }, "required": ["topic"] },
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
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 256, "unique": true, "index": ["exact"] },
      "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_]+" }, "max": 32, "unique": true, "index": ["exact"] },
      "quote": { "type": "url", "max": 2048, "index": ["exact"] },
      "languages": { "type": "array", "of": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*" }, "max": 8, "unique": true, "index": ["exact"] },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] },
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
    "required": ["content"]
  }
}
```

## 4. Comments

A **comment** answers one thing, a record of any kind or something outside
Ankh, by its URI ([04 §4.3](04-records.md#43-references-to-records)), and adds
three fields to a post's:

- `parent`: what it answers.
- `ancestors`: every URI above it, the first of its thread first and
  `parent` last; ≤ 32. Deeper, keep the first and the nearest 31.
- `depth`: 1 if it answers the first of its thread, else its parent's plus
  1. It stays true when `ancestors` is cut.
- It SHOULD mention the author of `parent`, if a record, so they are told
  ([08 §2](08-conventions.md#2-common-fields)).

| Finds | Query |
| --- | --- |
| A thread | `{"body.ancestors": <first>}` |
| Replies to one thing | `{"body.parent": <uri>}` |
| Everything under a comment, however deep | `{"body.ancestors": <comment's URI>}` |
| A thread to depth 3 | `{"body.ancestors": <first>, "body.depth": {"$lte": 3}}`; under a comment at depth d, `d + 3` |
| A thread a level at a time | `"sort": {"body.depth": 1}` with a `limit` |
| Comments on someone's posts | `{"body.parent": {"$in": {"$from": {"kind": <post>, "author": …}, "$select": "meta.uri"}}}` |

```json
{
  "name": "comment",
  "storage": "addressable",
  "slot": { "type": "string" },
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
                  "language": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*" },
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
                  "language": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*" },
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
      "required": ["url", "type", "cid", "size", "width", "height", "name"]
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
            "topic": { "type": "object", "fields": { "topic": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_]+" } }, "required": ["topic"] },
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
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 256, "unique": true, "index": ["exact"] },
      "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_]+" }, "max": 32, "unique": true, "index": ["exact"] },
      "parent": { "type": "url", "max": 2048, "index": ["exact"] },
      "ancestors": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 32, "unique": true, "index": ["exact"] },
      "depth": { "type": "integer", "min": 1, "index": ["exact", "sort"] },
      "quote": { "type": "url", "max": 2048, "index": ["exact"] },
      "languages": { "type": "array", "of": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*" }, "max": 8, "unique": true, "index": ["exact"] },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] },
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
    "required": ["content", "parent", "ancestors", "depth"]
  }
}
```

## 5. Reactions

A **reaction** is all of an author's reactions to one thing, its `subject`: a
record of any kind, an identity, or anything else with a URI.

```json
"body": {
  "subject": "ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4",
  "reactions": ["❤️", "bafkreiddd4…k2"],
  "emojis": [{ "name": "blobcat", "url": "https://emoji.example/blobcat.webp", "type": "image/webp", "cid": "bafkreiddd4…k2", "size": 8412, "width": 128, "height": 128 }],
  "mentions": ["did:key:uoCQ1CJy…dKsw"],
  "refs": [{ "uri": "ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4", "id": "bafkreiaaa3…a4" }]
}
```

- `subject`: its URI, in its one form
  ([04 §4.3](04-records.md#43-references-to-records)). An identity's is its DID
  ([02 §1](02-identity.md#1-the-identity)). The slot is made from it, so there
  is one record per author and subject.
- `reactions`: 1 to 16 different ones, each either
  - an emoji: one, and nothing else, as Unicode's
    [emoji-test.txt](https://unicode.org/Public/emoji/latest/emoji-test.txt)
    writes it fully qualified, so that equal emoji are equal strings (`❤️` is
    U+2764 U+FE0F, not U+2764 alone); or
  - the `cid` of a custom emoji in `emojis`
    ([08 §3.1](08-conventions.md#31-custom-emoji)).
- It SHOULD mention the subject's author, or the subject if it's an identity,
  so they are told ([08 §2](08-conventions.md#2-common-fields)).
- `refs` says which version was reacted to: its author may edit it later.

**Writing:**

- An app with one button to like something writes `❤️`.
- To add or take back one of several, publish the record again with the rest,
  and with `prev` ([04 §4.1](04-records.md#41-addresses)), so that one from
  another device isn't lost. To take back the last, delete it.
- To react as others have with a custom emoji, copy their entry of `emojis`
  whole. The same picture from elsewhere has the same `cid` only if its bytes
  are the same.

**Reading:** relays can't check what's in `reactions`. Clients SHOULD NOT show
an element that is neither an emoji nor in `emojis`. An app that shows only one
reaction per person shows the first.

| Finds | Query |
| --- | --- |
| Reactions to something | `{"kind": <reaction>, "body.subject": <uri>}`; counted, the people who reacted |
| One reaction to it | the same with `"body.reactions": "❤️"`, or a custom emoji's `cid`; counted, the people who chose it |
| What someone reacted to | `{"kind": <reaction>, "author": …}` |
| One's own, to a page of posts | an include by `body.subject` ([05 §2.9](05-relays.md#29-includes)) |

```json
{
  "name": "reaction",
  "storage": "addressable",
  "slot": { "type": "cid", "from": ["body.subject"] },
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
      "required": ["url", "type", "cid", "size", "width", "height", "name"]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "reactions": { "type": "array", "of": { "type": "string", "min": 1, "max": 128 }, "min": 1, "max": 16, "unique": true, "index": ["exact"] },
      "emojis": { "type": "array", "of": { "type": "ref", "to": "emoji" }, "max": 32 },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 256, "unique": true, "index": ["exact"] },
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
    "required": ["subject", "reactions"]
  }
}
```

Reactions to messages need a kind of their own
([to do](../docs/todo.md#messages)): these are public, or a space's.

## 6. Reposts

A **repost** passes something on to its author's followers. `subject`,
`mentions` and `refs` are as in a reaction (§5), so each thing is reposted
once by each author. It holds nothing of the subject: a reader fetches that, by
the relays in `refs` if need be, or shows a web page by its preview there
([08 §4.1](08-conventions.md#41-previews)).

- To take it back, delete it. To repost it again, as new, delete it and
  publish another: feeds go by `published`, which edits keep
  ([04 §4.5](04-records.md#45-order)).
- A repost with something to say is a post with a `quote` (§3).

```json
{
  "name": "repost",
  "storage": "addressable",
  "slot": { "type": "cid", "from": ["body.subject"] },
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
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 256, "unique": true, "index": ["exact"] },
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
    "required": ["subject"]
  }
}
```

## 7. Feeds

A home feed is one query: posts and reposts by those someone follows
([05 §2.3](05-relays.md#23-joins)), with what was reposted or quoted, the
profiles of everyone who wrote any of it, and the reader's own reactions to it
([05 §2.9](05-relays.md#29-includes)):

```json
{ "where": {
    "kind": { "$in": ["<post>", "<repost>"] },
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>" }, "$select": "slot" } } },
  "limit": 20,
  "include": [
    { "where": { "meta.uri": { "$in": { "$select": "body.subject" } } } },
    { "where": { "meta.uri": { "$in": { "$select": "body.quote" } } } },
    { "where": { "kind": "<profile>", "slot": "", "author": { "$in": { "$select": "author" } } } },
    { "where": { "kind": "<reaction>", "author": "<me>", "body.subject": { "$in": { "$select": "meta.uri" } } } }
  ] }
```

- Private follows (§2) are only in a feed that asks for them: an `$or` of two
  conditions on `author`, the second's subquery naming their `space`.
- **In a space**, filters name it, in subqueries and includes too. For
  profiles, include the public ones as well, for members who have none there
  (§1.1).
- What several people reposted comes once for each. Clients SHOULD show it
  once.
- **Notifications** are what mentions the reader, whatever its kind, and
  follows of them, on each of the reader's homes
  ([14 §4](14-homes.md#4-reading)):
  `{"$or": [{"body.mentions": <me>}, {"kind": <follow>, "slot": <me>}]}`.
  Mentions are their authors' claims, so clients SHOULD check that a comment,
  reaction or repost is of something of the reader's before saying so.

## 8. Payment methods

Slot `""`. `methods` lists how to pay the author, each a URI of its
scheme's own, the one to use first first: `lightning:` with a Lightning
address or an LNURL, `bitcoin:` ([BIP 21](https://github.com/bitcoin/bips/blob/master/bip-0021.mediawiki)),
`monero:`, `ethereum:` ([EIP-681](https://eips.ethereum.org/EIPS/eip-681)).

- A client offers the first it can pay, and ignores the rest.
- Methods are public and stay put, so an on-chain one SHOULD be an address
  that can be paid many times unlinked: a silent-payment address (`sp1…`,
  [BIP 352](https://github.com/bitcoin/bips/blob/master/bip-0352.mediawiki)),
  not an address every payment would reuse.
- A wallet's key can be limited to this kind
  ([03 §1.1](03-keys.md#11-limited-keys)), so it keeps them current and can't
  touch the rest.

```json
"body": {
  "methods": [
    "lightning:heidi@getalby.com",
    "bitcoin:sp1qqgste7k9hx0qftg6qmwlkqtwuy6cycyavzmzj85c6qdfhjdpdjtdgqjuexzk6murw56suy3e0rd2cgqvycxttddwsvgxe2usfpxumr70xc9pkqwv",
    "monero:4AdUndXHHZ6cfufTMvppY6JwXNouMBzSkbLYfpAV5Usx3skxNgYeYTRj5UzqtReoS44qo9mtmXCqY45DJ852K5Jv2684Rge"
  ]
}
```

```json
{
  "name": "payment-methods",
  "storage": "addressable",
  "slot": { "type": "string", "max": 0 },
  "body": {
    "type": "object",
    "fields": {
      "methods": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 16, "unique": true }
    },
    "required": ["methods"]
  }
}
```

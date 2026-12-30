# User status

What someone is doing now, in a few words, to show beside their name. It always
ends, so none is left there from last year.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<user-status>",
  "slot": "listening",
  "published": "2026-12-28T20:00:00.000Z",
  "updated": "2026-12-28T20:31:00.000Z",
  "expires": "2026-12-28T20:35:12.000Z",
  "body": {
    "content": "Snow on the line :blobcat:",
    "quote": "ankh:did:key:uoCQ1CJy…dKsw/<music-track>/r5mkw3ztq2yha",
    "emojis": [{ "name": "blobcat", "url": "https://emoji.example/blobcat.webp", "type": "image/webp", "cid": "bafkreiddd4…ky", "size": 8412, "width": 128, "height": 128 }],
    "facets": [{ "start": 17, "end": 26, "feature": { "variant": "emoji", "cid": "bafkreiddd4…ky" } }]
  },
  …
}
```

- **The slot is what sort of thing they're doing**, in a lowercase word, so a player that
  says what's on never writes over what its user wrote.
- **`expires`** ([04 §4](../spec/04-versions.md#4-expiration)) is when it ends, at most 30
  days from its time. Whoever is away for longer has their app publish it again.

| Slot | Is |
| --- | --- |
| `general` | What someone writes themselves: `At the lake until Friday` |
| `listening` | What they're listening to |
| `watching`, `reading`, `playing` | The same, for what they watch, read or play |

Others may be used. A client that shows only one takes `general`, or else the one
changed last.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `content` | `string` | yes | What they're doing, plain text, up to 256 characters. It makes sense without `quote` |
| `quote` | URI | no | What it's about, to open: a [Music track](music-track.md), a web page, a [Live stream](live-stream.md) |
| `emojis` | `array` of `emoji` | no | Up to 8 that its facets name ([Custom emoji](media.md#custom-emoji)) |
| `facets` | `array` of facets | no | Links, custom emoji and styles in `content`, up to 32 ([Facets](fields.md#facets)) |
| `refs` | `array` of refs | no | What else it knows of `quote`, such as a web page's preview ([References](fields.md#references)) |

There is no `mentions`, as a status isn't sent to anyone.

## Writing

- To end one early, delete it.
- **A program that writes one** sets `expires` to when it will be over, such as the end of a
  song. If the program stops, so does the status.
- **It's public**, and so is each one before it to whoever kept it. Clients MUST ask
  before they publish by themselves what their user hears, watches, reads or plays.
- A program's key can be limited to it ([01 §4.1](../spec/01-keys.md#41-limited-keys)):
  `{"kind": <user-status>, "slot": "listening"}`.

## Queries

| Finds | Query |
| --- | --- |
| What someone is doing | `{"kind": <user-status>, "author": <them>}` |
| Who is listening to something | `{"kind": <user-status>, "body.quote": <uri>}` |

A feed gets those of its authors with their profiles, by one more entry in its `include`
([A home feed](feeds.md#a-home-feed)):

```json query
{ "where": { "kind": "<post>" },
  "include": [{ "where": { "kind": "<user-status>", "slot": "general", "author": { "$in": { "$select": "author" } } } }] }
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "user-status",
  "slot": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" },
  "expires": "required",
  "maxLifetime": 2592000,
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
    },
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
    },
    "facet": {
      "type": "object",
      "fields": {
        "start": { "type": "integer", "max": 100000 },
        "end": { "type": "integer", "min": 1, "max": 100000 },
        "styles": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "min": 1, "max": 8, "unique": true },
        "feature": {
          "type": "union",
          "variants": {
            "link": { "type": "object", "fields": { "uri": { "type": "url", "max": 2048 } }, "required": ["uri"] },
            "emoji": { "type": "object", "fields": { "cid": { "type": "cid" } }, "required": ["cid"] }
          },
          "open": true
        }
      },
      "required": ["start", "end"],
      "requiredAny": [["styles", "feature"]]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "content": { "type": "string", "max": 256, "index": ["text"] },
      "quote": { "type": "url", "max": 2048, "index": ["exact"] },
      "emojis": { "type": "array", "of": { "type": "ref", "to": "emoji" }, "max": 8 },
      "facets": { "type": "array", "of": { "type": "ref", "to": "facet" }, "max": 32 },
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
    "required": ["content"]
  }
}
```

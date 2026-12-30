# Live chat message

Something said in the chat beside a [Live stream](live-stream.md), as it goes by. It's
public.

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<live-chat-message>",
  "slot": "y2wkx5zqm7tda",
  "published": "2026-12-28T17:21:08.300Z",
  "updated": "2026-12-28T17:21:08.300Z",
  "body": {
    "stream": "ankh:did:key:uoCQVf6g…tppw/<live-stream>/m4xqz7wtk2rna",
    "content": "Is that a fox? :blobcat:",
    "emojis": [{ "name": "blobcat", "url": "https://emoji.example/blobcat.webp", "type": "image/webp", "cid": "bafkreiddd4…ky", "size": 8412, "width": 128, "height": 128 }],
    "facets": [{ "start": 15, "end": 24, "feature": { "variant": "emoji", "cid": "bafkreiddd4…ky" } }]
  },
  …
}
```

What's to be read later too, such as a question under the recording, is a
[Comment](comment.md) on the stream. What only some may read is a [Message](message.md).

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `stream` | `address` | yes | The [Live stream](live-stream.md) it's said beside |
| `content` | `string` | yes | The text, plain, up to 2,000 characters |
| `parent` | URI | no | The one it answers |
| `mentions` | `array` of URI | no | The people named, up to 8 ([Mentions](fields.md#mentions)). Whoever streams needn't be |
| `emojis` | `array` of `emoji` | no | The custom emoji its facets name ([Custom emoji](media.md#custom-emoji)) |
| `facets` | `array` of facets | no | Mentions, links, custom emoji and styles in `content`, up to 64 ([Facets](fields.md#facets)) |
| `refs` | `array` of refs | no | Relays, and versions ([References](fields.md#references)). It has no previews |

## Writing

- **It goes to the homes of the stream's author** ([11 §3](../spec/11-homes.md#3-publishing)),
  where everyone reads the chat, as well as its own author's.
- **`expires`** ([04 §4](../spec/04-versions.md#4-expiration)) MAY be there, for those who
  don't want it kept with the recording.

## Reading

- A client shows the newest hundred or so, and what comes after. When more come than
  can be read, it MAY leave some out, but not those of whom its user follows.
- **With a recording**, each is shown as long after the stream's `start` as its `published` is.
- **[Tip](tip.md)s for the stream**, by its address, belong in the chat too, once
  their payment is found ([Checking the payment](tip.md#checking-the-payment)).
- **The host keeps out** a person, or one message, with a [Standing](standing.md) of `excluded`, by the
  stream's author. Its `place` is the stream, or the author's identity for all their streams, and
  with `expires` it's for a while. Clients SHOULD leave out what is excluded, and what those who are say,
  and take it away if it was there already, for which they subscribe to the standings too.
- **Someone who helps the host** can have a key of theirs that does only that
  ([01 §4.1](../spec/01-keys.md#41-limited-keys)): `{"kind": <standing>, "body.place": <the stream>}`.

## Queries

The chat, from the newest back, and live ([08 §10](../spec/08-queries.md#10-subscriptions)),
without what the host keeps out:

```json query
{ "where": {
    "kind": "<live-chat-message>",
    "body.stream": "ankh:did:key:uoCQVf6g…tppw/<live-stream>/m4xqz7wtk2rna",
    "author": { "$nin": {
      "$from": {
        "kind": "<standing>", "author": "did:key:uoCQVf6g…tppw", "body.standing": "excluded",
        "body.place": { "$in": ["ankh:did:key:uoCQVf6g…tppw/<live-stream>/m4xqz7wtk2rna", "did:key:uoCQVf6g…tppw"] } },
      "$select": "body.subject" } },
    "meta.uri": { "$nin": {
      "$from": {
        "kind": "<standing>", "author": "did:key:uoCQVf6g…tppw", "body.standing": "excluded",
        "body.place": { "$in": ["ankh:did:key:uoCQVf6g…tppw/<live-stream>/m4xqz7wtk2rna", "did:key:uoCQVf6g…tppw"] } },
      "$select": "body.subject" } } },
  "limit": 100 }
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "live-chat-message",
  "slot": { "type": "string", "max": 128, "pattern": "[A-Za-z0-9._~\\-]+" },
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
            "mention": { "type": "object", "fields": { "uri": { "type": "url", "max": 2048 } }, "required": ["uri"] },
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
      "stream": { "type": "address", "index": ["exact"] },
      "content": { "type": "string", "min": 1, "max": 2000, "index": ["text"] },
      "parent": { "type": "url", "max": 2048, "index": ["exact"] },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 8, "unique": true, "index": ["exact"] },
      "emojis": { "type": "array", "of": { "type": "ref", "to": "emoji" }, "max": 32 },
      "facets": { "type": "array", "of": { "type": "ref", "to": "facet" }, "max": 64 },
      "refs": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "uri": { "type": "url", "max": 2048 },
            "id": { "type": "id" },
            "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 4, "unique": true },
            "protocol": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }
          },
          "required": ["uri"]
        },
        "max": 64
      }
    },
    "required": ["stream", "content"]
  }
}
```

# Highlight

A passage that someone picked out of an article, a book, a web page or an episode, to
keep or to pass on.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<highlight>",
  "slot": "c6tzq4mwx2kfa",
  "published": "2026-12-21T19:00:00.000Z",
  "updated": "2026-12-21T19:00:00.000Z",
  "body": {
    "quote": "ankh:did:key:uoCQ1CJy…dKsw/<article>/why-ankh",
    "passage": "A signature has to outlive the machine that made it.",
    "after": "The sizes",
    "content": "The whole argument, in one line.",
    "mentions": ["did:key:uoCQ1CJy…dKsw"],
    "refs": [{ "uri": "ankh:did:key:uoCQ1CJy…dKsw/<article>/why-ankh", "id": "bafkreiaaa5…c7" }]
  },
  …
}
```

The slot is random ([Storage and slots](design.md#storage-and-slots)), as someone may pick
many passages from one thing.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `quote` | URI | yes | What it's from: a record, a web page without its fragment, a book ([Identifiers](fields.md#identifiers)) |
| `passage` | `string` | no | The words, as a reader sees them there ([below](#finding-the-passage)) |
| `before`, `after` | `string` | no | Up to 256 characters each of what's right before and after, to find it by |
| `startMs`, `endMs` | `integer` | no | Where it is in a sound or a video. Without `endMs`, it says only where it starts |
| `content` | `string` | no | What its author says of it, plain text |
| `mentions` | `array` of URI | no | Up to 8. SHOULD have whoever wrote it, so they are told ([Mentions](fields.md#mentions)) |
| `topics` | `array` of `string` | no | What it's about: lowercase, no `#` |
| `languages` | `array` of `string` | no | What the passage is in ([Languages](fields.md#languages)) |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as: `spoiler` ([Labels](fields.md#labels)) |
| `refs` | `array` of refs | no | The version it's from, relays, or a web page's preview ([References](fields.md#references)) |

It has a `passage`, a `startMs`, or both.

## Finding the passage

`passage`, `before` and `after` are plain text: what's shown, without Markdown or HTML,
each run of spaces and line breaks one space.

1. A client looks for `passage` in the text, made plain the same way.
2. If it's there more than once, it takes the one with the most of `before` and `after`
   beside it. They're needed for a passage that repeats, and SHOULD be there for a short one.
3. If it isn't there, the text has changed since. A client MUST NOT mark another in its
   place. With the `id` in `refs`, it MAY show the version that has it.

## Reading

- **It's what its author says that someone wrote.** Clients MUST show whose highlight it is,
  and SHOULD NOT show the passage as its writer's until they found it there.
- To say more about a passage than a few words, [quote](post.md) the highlight.

## Queries

| Finds | Query |
| --- | --- |
| What was picked from something | `{"kind": <highlight>, "body.quote": <uri>}` |
| What someone picked | `{"kind": <highlight>, "author": <them>}` |
| Passages with these words | `{"kind": <highlight>, "$text": "signature machine"}` |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "highlight",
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
      "quote": { "type": "url", "max": 2048, "index": ["exact"] },
      "passage": { "type": "string", "min": 1, "max": 10000, "index": ["text"] },
      "before": { "type": "string", "min": 1, "max": 256 },
      "after": { "type": "string", "min": 1, "max": 256 },
      "startMs": { "type": "integer" },
      "endMs": { "type": "integer", "min": 1 },
      "content": { "type": "string", "max": 10000, "index": ["text"] },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 8, "unique": true, "index": ["exact"] },
      "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+" }, "max": 32, "unique": true, "index": ["exact"] },
      "languages": { "type": "array", "of": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" }, "max": 8, "unique": true, "index": ["exact"] },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] },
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
    "required": ["quote"],
    "requiredAny": [["passage", "startMs"]]
  }
}
```

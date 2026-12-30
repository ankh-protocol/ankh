# Podcast

A show with [episodes](podcast-episode.md), to hear or to watch. This record says what the
show is, and doesn't change when there's a new episode.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<podcast>",
  "slot": "above-the-trees",
  "published": "2026-11-02T06:00:00.000Z",
  "updated": "2026-11-02T06:00:00.000Z",
  "body": {
    "title": "Above the trees",
    "summary": "People who live where nothing grows, and why.",
    "image": {
      "url": "https://files.example.com/files/bafkrei….webp", "type": "image/webp", "cid": "bafkrei…", "size": 164220, "width": 1400, "height": 1400,
      "thumbhash": "3OcRJYB4d3h_iIeHeEh3eIhw-j3A", "alt": "Mountains at sunset"
    },
    "credits": [{ "name": "Heidi", "role": "host", "uri": "did:key:uoCQVf6g…tppw" }],
    "identifiers": ["https://heidi.example/podcast.xml"],
    "topics": ["mountains"],
    "languages": ["en"]
  },
  …
}
```

- The slot is a name its author chooses, 1 to 128 letters, digits, `-`, `.`, `_` and `~`.
  It stays when the title changes.
- **One author can have several**. To hand one on is to publish it anew, as an episode names
  its podcast by its address, which has its author in it.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title` | `string` | yes | What it's called |
| `image` | `image` | yes | Its cover, which is shown for every episode without one. SHOULD be a square |
| `summary` | `string` | no | A sentence or two about it |
| `content` | `string` | no | All about it, in [Markdown](fields.md#markdown) |
| `credits` | `array` of credits | no | Its hosts, and who else makes it, up to 32 ([Credits](fields.md#credits)) |
| `identifiers` | `array` of URI | no | What it's known by elsewhere: the URL of its RSS feed, and its GUID as `urn:uuid:…` ([Identifiers](fields.md#identifiers)) |
| `links` | `array` of `{url, title}` | no | Web pages, the main one first |
| `mentions` | `array` of URI | no | Up to 64. SHOULD have those in `credits` who have a URI, so they are told |
| `topics` | `array` of `string` | no | What it's about: lowercase, no `#` |
| `languages` | `array` of `string` | no | What it's spoken in, the main one first |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as ([Labels](fields.md#labels)) |

Apps may add fields of their own ([An app's own fields](fields.md#an-apps-own-fields)).

## Following one

- To follow a podcast, [follow](follow.md) its address.
- **Whoever follows its RSS feed** follows that URL, with the `protocol` `rss` in `refs`. A client that
  finds a podcast with it in `identifiers` MAY offer to follow that instead. It MUST ask, as
  anyone can name any feed there. The feed names the podcast back if one of its links is to it.

## Queries

| Finds | Query |
| --- | --- |
| Podcasts on a topic | `{"kind": <podcast>, "body.topics": "mountains"}` |
| Those with someone in them | `{"kind": <podcast>, "body.credits.uri": <them>}` |
| The one that has a feed | `{"kind": <podcast>, "body.identifiers": "https://heidi.example/podcast.xml"}` |
| Its episodes, and new ones of all one follows | in [Podcast episode](podcast-episode.md#queries) |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "podcast",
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
      "title": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
      "image": { "type": "ref", "to": "image" },
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "credits": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "name": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
            "role": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" },
            "uri": { "type": "url", "max": 2048, "index": ["exact"] }
          },
          "required": ["name"]
        },
        "max": 32
      },
      "identifiers": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 16, "unique": true, "index": ["exact"] },
      "links": {
        "type": "array",
        "of": { "type": "object", "fields": { "url": { "type": "url", "max": 2048 }, "title": { "type": "string", "min": 1, "max": 128 } }, "required": ["url"] },
        "max": 16
      },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 64, "unique": true, "index": ["exact"] },
      "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+" }, "max": 32, "unique": true, "index": ["exact"] },
      "languages": { "type": "array", "of": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" }, "max": 8, "unique": true, "index": ["exact"] },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] }
    },
    "required": ["title", "image"],
    "open": true
  }
}
```

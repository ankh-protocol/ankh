# Live stream

Something shown as it happens: a game, a concert, a talk, a radio show. It can be there
before it starts, and stay once it's over, with its recording.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<live-stream>",
  "slot": "m4xqz7wtk2rna",
  "published": "2026-12-27T09:00:00.000Z",
  "updated": "2026-12-28T17:20:00.000Z",
  "body": {
    "title": "Sunset from the ridge",
    "summary": "A camera, a thermos, and whoever walks by.",
    "start": "2026-12-28T15:30:00.000Z",
    "liveUntil": "2026-12-28T17:30:00.000Z",
    "streams": [{ "url": "https://live.example/heidi/index.m3u8", "type": "application/vnd.apple.mpegurl" }],
    "viewers": 41,
    "topics": ["mountains"]
  },
  …
}
```

- **It's live until `liveUntil`**, which whatever sends the stream keeps putting off
  ([Whether it's live](#whether-its-live)). If that stops, so does the stream, and nothing
  is left that says it's still on.
- The slot is random ([Storage and slots](design.md#storage-and-slots)). Each time is a
  stream of its own, with its own chat, which is [Live chat message](live-chat-message.md)s.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title` | `string` | yes | What it's called |
| `start` | `timestamp` | yes | When it starts or started |
| `liveUntil` | `timestamp` | no | It's live up to then, unless this is put off again. Not there before it starts, nor once it's over |
| `end` | `timestamp` | no | When it ended. Before that, it isn't there |
| `streams` | `array` of `{url, type}` | no | Where to watch it, 1 to 8, the best first ([Streams](#streams)) |
| `recording` | URI | no | Where to watch it afterwards: a web page, a video file, or a [Post](post.md) or a [Podcast episode](podcast-episode.md) that has it |
| `viewers` | `integer` | no | How many are watching, as its author counts |
| `summary` | `string` | no | A sentence or two, to show in a list |
| `content` | `string` | no | All about it, in [Markdown](fields.md#markdown) |
| `image` | `image` | no | The one picture that stands for it ([Media and emoji](media.md)) |
| `links` | `array` of `{url, title}` | no | Web pages, the main one first |
| `mentions` | `array` of URI | no | Who is in it, up to 128. They're told ([Mentions](fields.md#mentions)) |
| `topics` | `array` of `string` | no | What it's about: lowercase, no `#` |
| `languages` | `array` of `string` | no | What's spoken, the main one first |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as ([Labels](fields.md#labels)) |
| `refs` | `array` of refs | no | What else it knows of the URIs it names ([References](fields.md#references)) |

Apps may add fields of their own ([An app's own fields](fields.md#an-apps-own-fields)).

## Whether it's live

| | `liveUntil` | `end` |
| --- | --- | --- |
| To come | not there | not there |
| Live | later than now | not there |
| Over | not there, or past | there, or if the program stopped, not |

- **While it's live**, the program publishes a new version every 5 minutes or so, with
  `liveUntil` 10 minutes ahead. It MUST NOT be more than an hour ahead.
- **When it ends**, it takes `liveUntil` out and sets `end`. If it couldn't, it does so
  when it next runs, with `end` the last `liveUntil`.
- If the picture is lost for a moment, it stays as it is, and a player tries again.
- A client goes by its own clock and the version it has, and SHOULD subscribe to the stream's
  address while it shows it ([08 §10](../spec/08-queries.md#10-subscriptions)).
- The program's key can be limited to this kind
  ([01 §4.1](../spec/01-keys.md#41-limited-keys)): `{"kind": <live-stream>}`.

## Streams

`type` is the media type of what's at `url`, so that a client knows whether it can play it:

| `type` | Is |
| --- | --- |
| `application/vnd.apple.mpegurl` | HLS, which most players take |
| `application/dash+xml` | DASH |
| `audio/mpeg`, `audio/ogg`, `audio/aac` | Sound alone, as internet radio sends it |
| `text/html` | A web page to watch it on |

A client plays the first that it can, and only once the reader asks, or chose to have
them play by themselves: whoever runs the server sees who watches.

## Reading

`viewers` and that it's live are its author's word. Clients SHOULD NOT rank streams by
`viewers` alone.

## Queries

`<now>` is the time, to the minute, so that relays can answer many from a cache:

| Finds | Query |
| --- | --- |
| **What's live now** | `{"kind": <live-stream>, "body.liveUntil": {"$gt": <now>}}` |
| What's to come | `{"kind": <live-stream>, "body.start": {"$gt": <now>}}` |
| Someone's streams | `{"kind": <live-stream>, "author": <them>}` |

Who of those one follows is live:

```json query
{ "where": {
    "kind": "<live-stream>",
    "body.liveUntil": { "$gt": "2026-12-28T17:21:00.000Z" },
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.subject": { "$gte": "did:key:", "$lt": "did:key;" } }, "$select": "body.subject" } } },
  "sort": { "body.start": -1 } }
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "live-stream",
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
      "start": { "type": "timestamp", "index": ["exact", "sort"] },
      "liveUntil": { "type": "timestamp", "index": ["exact"] },
      "end": { "type": "timestamp", "index": ["exact"] },
      "streams": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": { "url": { "type": "url", "max": 2048 }, "type": { "type": "string", "max": 255, "pattern": "[a-z0-9!#$&^_.+\\-]+/[a-z0-9!#$&^_.+\\-]+" } },
          "required": ["url", "type"]
        },
        "min": 1,
        "max": 8
      },
      "recording": { "type": "url", "max": 2048 },
      "viewers": { "type": "integer" },
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "image": { "type": "ref", "to": "image" },
      "links": {
        "type": "array",
        "of": { "type": "object", "fields": { "url": { "type": "url", "max": 2048 }, "title": { "type": "string", "min": 1, "max": 128 } }, "required": ["url"] },
        "max": 16
      },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 128, "unique": true, "index": ["exact"] },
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
    "required": ["title", "start"],
    "open": true
  }
}
```

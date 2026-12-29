# Calendar event

Something that happens at a time: a meetup, a concert, a call, a holiday. Who is
coming is in [RSVP](rsvp.md)s.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<calendar-event>",
  "slot": "k7wq2mzhx4tna",
  "published": "2026-12-28T09:00:00.000Z",
  "updated": "2026-12-28T09:00:00.000Z",
  "body": {
    "title": "Signatures and soup",
    "summary": "An evening on post-quantum signatures. There is soup.",
    "content": "Doors open at half past five. Bring a laptop if you want to **sign something**.",
    "start": "2027-01-16T17:00:00.000Z",
    "end": "2027-01-16T20:00:00.000Z",
    "timezone": "Europe/Zurich",
    "location": "Town library, Chur",
    "geohash": "u0qf8bs70",
    "links": [{ "url": "https://heidi.example/soup", "title": "How to get there" }],
    "topics": ["quantum"]
  },
  …
}
```

- **The slot is random** ([Storage and slots](design.md#storage-and-slots)), so the
  address stays when the title or the time changes, and so do the answers to it.
- It's public. One for only some people is [to do](../docs/todo.md#standard-kinds).

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title` | `string` | yes | What it's called |
| `start` | `timestamp` | yes | When it starts ([When it is](#when-it-is)) |
| `end` | `timestamp` | no | When it ends. Without it, nobody has said |
| `allDay` | `boolean` | no | `true` if it's on whole days, not at a time ([All day](#all-day)) |
| `timezone` | `string` | no | The time zone of where it is, by its IANA name: `Europe/Zurich`. SHOULD be there if it's at a place and a time |
| `location` | `string` | no | Where it is, in words, as one would tell a guest: a name, an address |
| `geohash` | `string` | no | Where that is on a map, as a [geohash](https://en.wikipedia.org/wiki/Geohash). Nine characters are a few meters, five a few kilometers |
| `links` | `array` of `{url, title}` | no | Web pages, the main one first: where to join it online, get a ticket, or read more |
| `cancelled` | `boolean` | no | `true` if it won't happen ([Changing it](#changing-it)) |
| `summary` | `string` | no | A sentence or two, to show in a list |
| `content` | `string` | no | All about it, in Markdown, as an [Article](article.md#the-text) has it |
| `image` | `image` | no | The one picture that stands for it ([Media and emoji](media.md)) |
| `mentions` | `array` of URI | no | Who is invited, or has a part in it, up to 128. They're told ([Mentions](fields.md#mentions)) |
| `topics` | `array` of `string` | no | What it's about: lowercase, no `#` |
| `media` | `array` of `media` | no | The files in the text, up to 20 ([Pictures](article.md#pictures)) |
| `languages` | `array` of `string` | no | What it's held in, the main one first |
| `labels` | `array` of `string` | no | What to hide it for, or mark it as ([Labels](fields.md#labels)) |
| `refs` | `array` of refs | no | What else it knows of the URIs it names ([References](fields.md#references)) |

Apps may add fields of their own ([An app's own fields](fields.md#an-apps-own-fields)).

## When it is

`start` and `end` are moments, in UTC, so events everywhere are sorted and found by
one clock. It's on from `start` up to, but not at, `end`.

- Clients SHOULD show the time in the event's `timezone` if it's at a place, and say
  which that is where the reader's own differs. One that's only online is shown in the
  reader's.
- Clients MUST ignore an `end` that isn't after `start`, and a `timezone` they don't
  know.
- `timezone` moves nothing. If a country changes its clocks, the author corrects
  `start`.

### All day

A holiday is on a date, wherever one is. With `allDay`, `start` is the first day, and
`end` the day after the last, each at midnight UTC. These are two days, the 24th and
25th:

```json calendar-event.body
{ "title": "Snow festival", "allDay": true, "start": "2027-01-24T00:00:00.000Z", "end": "2027-01-26T00:00:00.000Z" }
```

- **Clients MUST show the dates as they are in UTC**, never converted to a time zone,
  or people west of Greenwich would see the day before.
- Without `end`, it's one day.
- If either isn't at midnight, its date counts, and its time doesn't.

### One that repeats

**Each time is a record of its own**, as each can move, be cancelled and be answered by
itself. A client that offers "every Tuesday" publishes the next few, and more as they
pass. What keeps them together is a [List](list.md) of type `events`.

## Calendars

A calendar is a [List](list.md) of type `events`: a club's, a town's, what someone
picked out. Anyone's events can be on it, and whoever wants to hear of new ones
[follows](follow.md) it.

## Changing it

- **An edit is a new version**, at the same address. Clients SHOULD tell a user who
  said they're coming when `start`, `location` or `cancelled` changes. An answer says
  which `start` it was for ([If the time changes](rsvp.md#if-the-time-changes)).
- **To call it off, set `cancelled`** and leave the rest, so that whoever comes to look
  is told. A deleted one is only missing. Clients MUST show that it's cancelled wherever
  they show it.
- **Don't use `expires`** ([04 §4](../spec/04-versions.md#4-expiration)) for its end: it
  would take the event, and what was said there, away.

## Before publishing

- Anyone can read where it is. Clients SHOULD say so when `location` or `geohash` is
  given, as it may be someone's home. A short `geohash` says only the area, and the
  address can be sent to those who come in a [Room](room.md).
- **What's said of it** are [Comment](comment.md)s, whose first ancestor is its address.
- To have it in feeds, [quote](post.md) it.

## Queries

`<from>` and `<to>` are the first and last moments that a calendar shows:

| Finds | Query |
| --- | --- |
| Someone's events | `{"kind": <calendar-event>, "author": <them>}` |
| Those one is invited to | `{"kind": <calendar-event>, "body.mentions": <me>}` |
| Those on a topic | `{"kind": <calendar-event>, "body.topics": "quantum"}` |
| Those near a place | `{"kind": <calendar-event>, "body.geohash": {"$prefix": "u0qf"}}` |
| Those not cancelled | `{"kind": <calendar-event>, "body.cancelled": {"$ne": true}}` |

**What's on in some days**, the first to start first. The last condition also finds
events that say no `end`:

```json query
{ "where": {
    "kind": "<calendar-event>",
    "body.start": { "$lt": "<to>" },
    "$or": [{ "body.end": { "$gt": "<from>" } }, { "body.start": { "$gte": "<from>" } }] },
  "sort": { "body.start": 1 } }
```

- `<from>` is when the reader's day starts, even for what's on now. By the hour, today's
  events for all day would be gone too soon.
- It may also find one for all day on the date before or after, as the reader's days
  aren't UTC's. Clients leave those out.
- **Near a border of its cell**, a place has a `geohash` unlike its neighbor's. So clients
  SHOULD ask for the eight cells around too, each in an `$or`.

**What's on a calendar** ([List item](list-item.md)), `<them>` being its author:

```json query
{ "where": {
    "kind": "<calendar-event>",
    "meta.uri": { "$in": {
      "$from": { "kind": "<list-item>", "author": "<them>", "body.list": "ankh:did:key:uoCQVf6g…tppw/<list>/meetups" },
      "$select": "body.subject" } } },
  "sort": { "body.start": 1 } }
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "calendar-event",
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
      "summary": { "type": "string", "max": 1000, "index": ["text"] },
      "content": { "type": "string", "max": 100000, "index": ["text"] },
      "start": { "type": "timestamp", "index": ["exact", "sort"] },
      "end": { "type": "timestamp", "index": ["exact"] },
      "allDay": { "type": "boolean", "index": ["exact"] },
      "timezone": { "type": "string", "max": 64, "pattern": "[A-Za-z0-9_+\\-]+(/[A-Za-z0-9_+\\-]+)*" },
      "location": { "type": "string", "min": 1, "max": 512, "index": ["text"] },
      "geohash": { "type": "string", "min": 1, "max": 12, "pattern": "[0-9b-hjkmnp-z]+", "index": ["exact", "prefix"] },
      "links": { "type": "array", "of": { "type": "object", "fields": { "url": { "type": "url", "max": 2048 }, "title": { "type": "string", "min": 1, "max": 128 } }, "required": ["url"] }, "max": 16 },
      "cancelled": { "type": "boolean", "index": ["exact"] },
      "image": { "type": "ref", "to": "image" },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 128, "unique": true, "index": ["exact"] },
      "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+" }, "max": 32, "unique": true, "index": ["exact"] },
      "languages": {
        "type": "array",
        "of": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" },
        "max": 8,
        "unique": true,
        "index": ["exact"]
      },
      "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] },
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
                      "language": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" },
                      "url": { "type": "url", "max": 2048 },
                      "type": { "type": "string", "max": 64, "pattern": "text/[a-z0-9.+\\-]+" },
                      "cid": { "type": "cid" },
                      "size": { "type": "integer", "min": 1, "max": 524288 }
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
                "durationMs": { "type": "integer", "min": 1 },
                "alt": { "type": "string", "max": 4000 },
                "captions": {
                  "type": "array",
                  "of": {
                    "type": "object",
                    "fields": {
                      "language": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" },
                      "url": { "type": "url", "max": 2048 },
                      "type": { "type": "string", "max": 64, "pattern": "text/[a-z0-9.+\\-]+" },
                      "cid": { "type": "cid" },
                      "size": { "type": "integer", "min": 1, "max": 524288 }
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
      }
    },
    "required": ["title", "start"],
    "open": true
  }
}
```

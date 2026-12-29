# RSVP

Whether someone is coming to a [Calendar event](calendar-event.md). Its slot is made
from the event, so each person has one answer to it, and can change it.

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<rsvp>",
  "slot": "bafkreid4n…6vte",
  "published": "2026-12-28T11:30:00.000Z",
  "updated": "2026-12-28T11:30:00.000Z",
  "body": {
    "subject": "ankh:did:key:uoCQVf6g…tppw/<calendar-event>/k7wq2mzhx4tna",
    "status": "accepted",
    "start": "2027-01-16T17:00:00.000Z",
    "content": "I'll bring bread.",
    "mentions": ["did:key:uoCQVf6g…tppw"]
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | The event, by its address, or by its URI elsewhere ([02 §5.2](../spec/02-records.md#52-referring-to-things)) |
| `status` | `string` | yes | `accepted`, `tentative` or `declined`: they're coming, may come, or aren't |
| `start` | `timestamp` | no | The event's `start` when they answered ([below](#if-the-time-changes)). SHOULD be there |
| `content` | `string` | no | Something to say with it, plain text |
| `mentions` | `array` of URI | no | Up to 8. SHOULD have the event's author, so they are told ([Mentions](fields.md#mentions)) |
| `refs` | `array` of refs | no | Which version was seen, and relays ([References](fields.md#references)). It has no previews |

- It goes to the homes of the event's author too
  ([11 §3](../spec/11-homes.md#3-publishing)), where answers are best counted.
- To take it back, delete it. That says nothing, where `declined` says no.

## It's public

An RSVP tells everyone where someone will be, and when. **Clients MUST say so before the
first.** Whoever would rather not can tell the host in a [Room](room.md).

## What it's worth

- **Anyone can answer**, invited or not, and one person can have many identities. So a
  count is of answers, not of chairs. Clients SHOULD show first those whom the reader
  follows.
- **It isn't a ticket.** Who gets in is the host's to say, by other means, such as a
  page in the event's `links`.

## If the time changes

An answer whose `start` isn't the event's was to another time. Clients SHOULD ask its
author again, and SHOULD show it to the host apart from the rest. It's a string to
compare, and not when the event is, which only the event says.

## Queries

`<uri>` is the event's address:

| Finds | Query |
| --- | --- |
| Who is coming | `{"kind": <rsvp>, "body.subject": <uri>, "body.status": "accepted"}`; counted, how many |
| Those who answered to another time | the same with `"body.start": {"$ne": <its start>}` |
| One's own answer | `{"kind": <rsvp>, "author": <me>, "body.subject": <uri>}` |

**What someone is going to**, from today ([08 §8](../spec/08-queries.md#8-joins)). With
whom one follows as the inner `author`, it's where friends will be:

```json query
{ "where": {
    "kind": "<calendar-event>",
    "body.start": { "$gte": "<today>" },
    "meta.uri": { "$in": {
      "$from": { "kind": "<rsvp>", "author": "<me>", "body.status": { "$in": ["accepted", "tentative"] } },
      "$select": "body.subject" } } },
  "sort": { "body.start": 1 } }
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "rsvp",
  "slot": { "type": "cid", "from": ["body.subject"] },
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "status": { "type": "string", "values": ["accepted", "tentative", "declined"], "index": ["exact"] },
      "start": { "type": "timestamp", "index": ["exact"] },
      "content": { "type": "string", "max": 10000, "index": ["text"] },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 8, "unique": true, "index": ["exact"] },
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
    "required": ["subject", "status"]
  }
}
```

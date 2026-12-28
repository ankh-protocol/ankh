# Vote

What someone chose in a [Poll](poll.md). Its slot is made from the poll, so each
person has one vote in it, and can change it until the poll ends.

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<vote>",
  "slot": "bafkreif8k…2wpd",
  "published": "2026-12-26T13:10:00.000Z",
  "updated": "2026-12-26T13:10:00.000Z",
  "body": {
    "subject": "ankh:did:key:uoCQVf6g…tppw/bafkreiccc3…d8",
    "choices": [0]
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | The poll's URI ([02 §5.1](../spec/02-records.md#51-a-records-uri)) |
| `choices` | `array` of `integer` | yes | The places of the options chosen, from 0, each once |

- It goes to the homes of the poll's author too
  ([11 §3](../spec/11-homes.md#3-publishing)), where votes are best counted, or if the
  poll is in a space, into the space.
- It's public, with who cast it. There's no `mentions`: a poll's author isn't
  told of each.
- To take it back, delete it.

## Which count

A vote counts if:

1. it has no more `choices` than the poll's `maxChoices`, or one if there's none, and each is
   the place of an option; and
2. its `updated` isn't after the poll's `end`.

Clients ignore others. A relay counts them all the same, as it can't compare a
vote with its poll.

`updated` is the voter's to choose, so someone can vote late and say it was early.
If it matters, ask a relay for what it had `received` by then
([02 §4](../spec/02-records.md#4-meta)): it can't be backdated, but another relay
may have a different answer.

## Queries

| Finds | Query |
| --- | --- |
| Votes in a poll | `{"kind": <vote>, "body.subject": <uri>}`; counted, the people who voted |
| Those for one option | the same with `"body.choices": 0`; counted, how many chose it |
| Those in time | the same with `"updated": {"$lte": <end>}`, or `"meta.received"` |
| One's own | the same with `"author": <me>` |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "vote",
  "slot": { "type": "cid", "from": ["body.subject"] },
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "choices": { "type": "array", "of": { "type": "integer", "max": 19 }, "min": 1, "max": 20, "unique": true, "index": ["exact"] }
    },
    "required": ["subject", "choices"]
  }
}
```

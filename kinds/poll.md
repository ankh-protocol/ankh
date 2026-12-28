# Poll

A question, with answers to choose from. Each person's choice is a
[Vote](vote.md). A poll is regular: it can't be edited, so nobody's vote comes to
mean something else.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<poll>",
  "published": "2026-12-26T12:00:00.000Z",
  "body": {
    "content": "Which signature would you use for a chat app?",
    "options": ["Falcon-512", "ML-DSA-44", "Whatever is smallest"],
    "end": "2026-12-29T12:00:00.000Z",
    "languages": ["en"]
  },
  …
}
```

To ask one, publish it, then a [Post](post.md) that quotes it (`quote`). The post is
what's in feeds, and it can say more, be answered, and be edited.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `content` | `string` | yes | The question, plain text |
| `options` | `array` of `string` | yes | 2 to 20 different answers. A vote names them by their places, from 0 |
| `maxChoices` | `integer` | no | How many a vote may choose, if more than one |
| `end` | `timestamp` | no | When voting ends. Without it, never |
| `languages` | `array` of `string` | no | What it's in, the main one first |

- `end` isn't `expires`: the poll and its votes stay. A poll with
  `expires` ([04 §4](../spec/04-versions.md#4-expiration)) goes, whatever its
  votes.
- To correct one, delete it and ask again. Its votes then count for nothing.

## The result

It's the votes counted by [the rules of a vote](vote.md#which-count).

- **It's a poll, not an election.** One person can have many identities, and a relay
  can leave votes out ([08 §11](../spec/08-queries.md#11-counts)). Clients
  MUST NOT decide anything by a count alone.
- **To know whom it asked**, count only the votes of some: those someone follows,
  a space's members, or those with a [Standing](standing.md).
- Votes are public, with who cast them. Clients SHOULD say so before the first.

## Queries

| Finds | Query |
| --- | --- |
| Someone's polls | `{"kind": <poll>, "author": <them>}` |
| Polls that are open | `{"kind": <poll>, "body.end": {"$gt": <now>}}` |
| The posts that ask one | `{"kind": <post>, "body.quote": <its URI>}` |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "poll",
  "body": {
    "type": "object",
    "fields": {
      "content": { "type": "string", "min": 1, "max": 1000, "index": ["text"] },
      "options": { "type": "array", "of": { "type": "string", "min": 1, "max": 200 }, "min": 2, "max": 20, "unique": true },
      "maxChoices": { "type": "integer", "min": 1, "max": 20 },
      "end": { "type": "timestamp", "index": ["exact"] },
      "languages": {
        "type": "array",
        "of": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" },
        "max": 8,
        "unique": true,
        "index": ["exact"]
      }
    },
    "required": ["content", "options"]
  }
}
```

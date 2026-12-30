# Label

What its author says of a person, a record or anything else with a URI, in a word
or a few: `explainer`, `satire`, `spam`. It's for whoever chooses to go by its
author, a **labeler**: an app, a community, or a friend.

```json record
{
  "author": "did:key:uoCQQb8w…k2lQ",
  "kind": "<label>",
  "slot": "bafkreib2x…4tne",
  "published": "2026-12-22T10:00:00.000Z",
  "updated": "2026-12-22T10:00:00.000Z",
  "body": {
    "subject": "ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4",
    "words": ["explainer"],
    "content": "A good place to start.",
    "refs": [{ "uri": "ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4", "id": "bafkreiaaa3…a4" }]
  },
  …
}
```

| To say | Use |
| --- | --- |
| what your own record is | its `labels` ([Labels](fields.md#labels)) |
| what someone else's is, to all | a label |
| that someone should look at it | a [Report](report.md), which only they can read |
| that someone is let in, or that they or what they wrote is kept out | a [Standing](standing.md) |
| that someone has earned something | a [Badge award](badge-award.md) |
| what you think of it, or how good it is | a [Review](review.md) |

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | What it's of, in its one form ([02 §5.2](../spec/02-records.md#52-referring-to-things)): a person as in `mentions` ([Mentions](fields.md#mentions)), a record, a web page |
| `words` | `array` of `string` | yes | 1 to 16 different ones: lowercase words of letters and digits, joined by hyphens |
| `content` | `string` | no | Why, for people |
| `refs` | `array` of refs | no | Which version was seen, as its author may edit it later ([References](fields.md#references)). It has no previews |

There is no `mentions`, as a label isn't sent to whoever it's of.

**The words** are those of `labels` in [Shared fields](fields.md#labels), where one
fits, and of a [report's reasons](report.md#reasons). Any others are the labeler's own,
who says elsewhere what they mean.

## Writing

- There's one record for each labeler and subject. To add or take back a word,
  publish it again with the rest, saying which version it replaces
  ([07 §2.1](../spec/07-relays.md#21-replacing-a-version)). To take back all, delete it.
- `expires` ([04 §4](../spec/04-versions.md#4-expiration)) ends one by itself.
- **A labeler SHOULD be an identity of its own**, so that following its labels isn't
  following a person's.
- **It's public**, and so is who said it. Clients MUST say so before a user
  labels a person.

## For clients

- **Anyone can label anything.** A client MUST go only by labelers that its user or
  its maker chose, and name them in every query.
- It SHOULD say whose word it is, and MUST NOT show one as the author's own.
- What each word does is the user's to choose, as for the author's own labels:
  hide, mark, or nothing.
- A label whose `refs` names another version than the one shown MAY no longer
  fit.
- One of a person is of all they publish.

## Queries

| Finds | Query |
| --- | --- |
| What a labeler says of something | `{"kind": <label>, "author": <labeler>, "body.subject": <uri>}` |
| All they call a word | `{"kind": <label>, "author": <labeler>, "body.words": "spam"}` |

An include ([08 §9](../spec/08-queries.md#9-includes)) sends the labels of a page's
records with it, and of their authors:

```json query
{ "where": { "kind": "<post>" },
  "include": [
    { "where": { "kind": "<label>", "author": "<labeler>", "body.subject": { "$in": { "$select": "meta.uri" } } } },
    { "where": { "kind": "<label>", "author": "<labeler>", "body.subject": { "$in": { "$select": "author" } } } }
  ] }
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "label",
  "slot": { "type": "cid", "from": ["body.subject"] },
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "words": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "min": 1, "max": 16, "unique": true, "index": ["exact"] },
      "content": { "type": "string", "max": 10000, "index": ["text"] },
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
    "required": ["subject", "words"]
  }
}
```

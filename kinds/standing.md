# Standing

What someone is in an app or a community, in a word: `member`, `trusted`,
`suspended`. Its author is a **turnstile**, a program that lets people in, or
whoever else decides. Apps that go by it show only what people of some standings
write. [Moderation](../docs/moderation.md) says how to build one.

```json record
{
  "author": "did:key:uoCQQb8w…k2lQ",
  "kind": "<standing>",
  "slot": "did:key:uoCQVf6g…tppw",
  "published": "2026-12-27T10:00:00.000Z",
  "updated": "2026-12-27T10:00:00.000Z",
  "body": { "standing": "member" },
  …
}
```

- **The slot is whose standing it is.** Each has one with each author. A change
  is a new version, which replaces the last.
- **`expires`** ends one by itself ([04 §4](../spec/04-versions.md#4-expiration)),
  for those who have to come back.
- It does nothing to what anyone writes, which stays theirs, and on every relay
  that had it. Another app may go by another author, and find them of another
  standing, or none.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `standing` | `string` | yes | The standing: lowercase words of letters and digits, joined by hyphens |

Its author chooses the words, and says elsewhere what they mean.

## Writing

- **Use an identity for each app or community.** Two that share one would
  overwrite each other's standings, as each person has one slot.
- Publish it to its author's homes ([11 §3](../spec/11-homes.md#3-publishing)),
  and to every relay that is to go by it in queries.
- **It's public, and so is that it changed.** It says that someone uses the app,
  so whoever asks to be let in SHOULD be told. It has no field for a reason: that
  is between its author and them.
- To take a standing away, publish another, such as `suspended`. Deleting the
  record leaves them with none, as if they had never come.

## For clients

- **It's one identity's word.** Anyone can publish standings of anyone, so a
  client MUST name the authors it goes by in every query for them.
- It MUST name the standings it lets through, not those it leaves out, or whoever
  has none gets in.
- A relay finds only the standings it has. One that has none answers as if nobody
  had been let in.

## Queries

`<turnstile>` is the identity whose word the app goes by:

| Finds | Query |
| --- | --- |
| Someone's standing | `{"kind": <standing>, "author": <turnstile>, "slot": <them>}` |
| Everyone of one | `{"kind": <standing>, "author": <turnstile>, "body.standing": "member"}` |
| Posts by them | `{"kind": <post>, "author": {"$in": {"$from": <the last>, "$select": "slot"}}}` |

An include ([08 §9](../spec/08-queries.md#9-includes)) sends the standings of
those who wrote a page's records:

```json query
{ "where": { "kind": "<post>" },
  "include": [{ "where": { "kind": "<standing>", "author": "<turnstile>", "slot": { "$in": { "$select": "author" } } } }] }
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "standing",
  "slot": { "type": "identity" },
  "body": {
    "type": "object",
    "fields": {
      "standing": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*", "index": ["exact"] }
    },
    "required": ["standing"]
  }
}
```

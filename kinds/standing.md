# Standing

What someone or something is in a place, in a word: `member`, `trusted`, `excluded`. A place
is an app, or a community. Its author is a **turnstile**, a
program that lets people in, or whoever else decides there. [Moderation](../docs/moderation.md) says how
to build an app that shows only what those let in write.

```json record
{
  "author": "did:key:uoCQQb8w…k2lQ",
  "kind": "<standing>",
  "slot": "bafkreic7z…3hqa",
  "published": "2026-12-27T10:00:00.000Z",
  "updated": "2026-12-27T10:00:00.000Z",
  "body": {
    "place": "did:key:uoCQQb8w…k2lQ",
    "subject": "did:key:uoCQVf6g…tppw",
    "standing": "member"
  },
  …
}
```

- **The slot is made from the place and the subject** ([03 §3.2](../spec/03-definitions.md#32-slot)),
  so each has one standing in each place, with each author. A change is a new version, which replaces
  the last.
- **`expires`** ends one by itself ([04 §4](../spec/04-versions.md#4-expiration)),
  for those who have to come back, or are kept out for a while.
- It does nothing to what anyone writes, which stays theirs, and on every relay
  that had it. Another app may go by another author, and find them of another
  standing, or none.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `place` | URI | yes | Where it counts, in its one form ([02 §5.2](../spec/02-records.md#52-referring-to-things)): the author's own identity, for all that's theirs, or one thing of theirs, such as one of several apps |
| `subject` | URI | yes | Whose standing it is, or what's: a person as in `mentions` ([Mentions](fields.md#mentions)), or a record |
| `standing` | `string` | yes | The standing: lowercase words of letters and digits, joined by hyphens |

Its author chooses the words, and says elsewhere what they mean, but for one: **`excluded`** is for whom
or what isn't to be shown there.

## Closed and open places

| A place is | It shows | Such as |
| --- | --- | --- |
| **closed** | only those with a standing that it lets through | a community that one asks to join |
| **open** | everyone, but for who or what is `excluded` | an app for anyone |

- **In a closed place**, a client MUST name the standings it lets through, not those it leaves out, or
  whoever has none gets in. It MAY leave out records that are `excluded` as well.
- **In an open place**, only `excluded` does anything. Someone who is excluded by the place's owner for all
  that's theirs is so in each place of theirs, whatever their standing there.
- Whoever has the place says which it is.

## Writing

- **Whoever has several apps or communities** gives each a `place` of its own, or an identity of its own.
- Publish it to its author's homes ([11 §3](../spec/11-homes.md#3-publishing)),
  and to every relay that is to go by it in queries.
- **It's public, and so is that it changed.** It says that someone uses the app,
  so whoever asks to be let in SHOULD be told. It has no field for a reason: that
  is between its author and them.
- **To take a standing away** in a closed place, publish another, such as `suspended`. Deleting the
  record leaves them with none, as if they had never come. In an open one, that lets them back in.

## For clients

- **It's one identity's word.** Anyone can publish standings of anyone, anywhere, so a
  client MUST name the authors it goes by, and the place, in every query for them.
- **In an open place, that's whose place it is**, and nobody else. The user
  chose them by coming. In a closed one, it's whom the app was made to go by.
- A relay finds only the standings it has. One that has none answers as if nobody
  had been let in, or excluded.

## Queries

`<turnstile>` is the identity whose word the app goes by, and `<place>` where, which may be the same:

| Finds | Query |
| --- | --- |
| Someone's standing | `{"kind": <standing>, "author": <turnstile>, "body.place": <place>, "body.subject": <them>}` |
| Everyone of one | `{"kind": <standing>, "author": <turnstile>, "body.place": <place>, "body.standing": "member"}` |
| Posts by them | `{"kind": <post>, "author": {"$in": {"$from": <the last>, "$select": "body.subject"}}}` |

Posts on a topic in an open place, without what its owner keeps out, there or in all that's theirs:

```json query
{ "where": {
    "kind": "<post>",
    "body.topics": "quantum",
    "author": { "$nin": {
      "$from": { "kind": "<standing>", "author": "<owner>", "body.standing": "excluded", "body.place": { "$in": ["<place>", "<owner>"] } },
      "$select": "body.subject" } },
    "meta.uri": { "$nin": {
      "$from": { "kind": "<standing>", "author": "<owner>", "body.standing": "excluded", "body.place": { "$in": ["<place>", "<owner>"] } },
      "$select": "body.subject" } } } }
```

An include ([08 §9](../spec/08-queries.md#9-includes)) sends the standings of
those who wrote a page's records:

```json query
{ "where": { "kind": "<post>" },
  "include": [{ "where": { "kind": "<standing>", "author": "<turnstile>", "body.place": "<place>", "body.subject": { "$in": { "$select": "author" } } } }] }
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "standing",
  "slot": { "type": "cid", "from": ["body.place", "body.subject"] },
  "body": {
    "type": "object",
    "fields": {
      "place": { "type": "url", "max": 2048, "index": ["exact"] },
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "standing": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*", "index": ["exact"] }
    },
    "required": ["place", "subject", "standing"]
  }
}
```

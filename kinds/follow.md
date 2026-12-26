# Follow

Says that its author follows an identity, which is its slot. To unfollow,
delete it.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<follow>",
  "slot": "did:key:uoCQ1CJy…dKsw",
  "published": "2026-12-14T18:12:40.000Z",
  "updated": "2026-12-14T18:12:40.000Z",
  "body": {},
  …
}
```

The body is empty.

- `published` says since when.
- **Also publish it to the homes** of whom it's of
  ([11 §3](../spec/11-homes.md#3-publishing)), so they are told, and can find
  their followers there.
- **To follow in private**, put it in a personal space
  ([12 §1.1](../spec/12-spaces.md#11-owners)). It then goes nowhere else, and
  tells no one.
- **What accounts they had** when followed is kept in private, so a change shows
  ([Known accounts](known-accounts.md)).
- What else an app keeps of someone followed, such as a name of one's own for
  them, or whether to show their reposts, is
  [Private data](design.md#private-data).

## Queries

| Finds | Query |
| --- | --- |
| Whom someone follows | `{"kind": <follow>, "author": <them>}` |
| Someone's followers | `{"kind": <follow>, "slot": <them>}`; counted, how many |
| Which of someone's followers one follows | `{"kind": <follow>, "slot": <them>, "author": {"$in": {"$from": {"kind": <follow>, "author": <me>}, "$select": "slot"}}}`; with oneself as `<them>`, who follows back |
| Whom of a page's authors one follows | an include by `slot` ([08 §9](../spec/08-queries.md#9-includes)) |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "follow",
  "slot": { "type": "identity" },
  "body": { "type": "object", "fields": {} }
}
```

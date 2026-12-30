# Deletion

Deletes records: a post taken back, a follow undone, a reaction withdrawn. Relays remove
what it names, keep the deletion, and refuse those records from then on.

This is one of [the protocol's own kinds](README.md#core). The rules are in
[04 §5](../spec/04-versions.md#5-deletion).

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<deletion>",
  "published": "2026-12-14T18:40:00.000Z",
  "body": {
    "addresses": ["ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x"],
    "content": "The link was wrong."
  },
  …
}
```

- **Only one's own records**, but for kinds that say otherwise, such as a [Wrap](wrap.md),
  which whoever it's to may delete ([03 §3.6](../spec/03-definitions.md#36-deleters)).
- **It's for good.** A deletion can't be deleted, so to undo one, publish the record anew,
  with a later `published`. Only one that a thief made can be undone, by the root, for 30
  days, and until then relays have what it deleted, but give it to nobody
  ([04 §5.2](../spec/04-versions.md#52-what-can-come-back)).
- To delete everything at once, there's an [Erasure](erasure.md).

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `ids` | `array` of `id` | no | Records without a slot to delete, by id, up to 256, if published no later than the deletion |
| `addresses` | `array` of `address` | no | Addresses to delete, up to 256, with every version there up to the deletion's `published` |
| `content` | `string` | no | Why, for people, up to 1,000 characters |

It has `ids`, `addresses` or both.

## Writing

- **It's public**, whatever it deletes: anyone sees who deleted which id or address, and an
  address shows a kind and a slot.
- **Date it no earlier than what it deletes**, or it does nothing. If the clock is behind,
  as after deleting on one device what another just published, use the record's `published`.
- Publish it wherever the record went, other people's homes among them
  ([11 §3](../spec/11-homes.md#3-publishing)).
- It doesn't reach copies that people kept, or relays that never get it.

## Queries

Other kinds can delete too ([03 §6.2](../spec/03-definitions.md#62-deletes)), so ask by what's
deleted, and not by this kind:

| Finds | Query |
| --- | --- |
| What deleted a record | `{"meta.deletes": <its id or address>}` |
| All that someone deleted | `{"author": <them>, "meta.deletes": {"$exists": true}}` |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "deletion",
  "expires": "forbidden",
  "deleters": [],
  "body": {
    "type": "object",
    "fields": {
      "ids": {
        "type": "array",
        "of": { "type": "id", "deletes": true },
        "min": 1, "max": 256, "unique": true
      },
      "addresses": {
        "type": "array",
        "of": { "type": "address", "deletes": true },
        "min": 1, "max": 256, "unique": true
      },
      "content": { "type": "string", "max": 1000 }
    },
    "requiredAny": [["ids", "addresses"]]
  }
}
```

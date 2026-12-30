# Topic follow

A topic someone wants to read about, whoever writes on it. Only they and their relays
know.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<topic-follow>",
  "slot": "z3kq7wmvt5xna",
  "published": "2026-12-15T09:00:00.000Z",
  "updated": "2026-12-15T09:00:00.000Z",
  "body": { "topic": "quantum" },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `topic` | `string` | yes | The topic, as in a record's `topics` ([Shared fields](fields.md#all-of-them)): lowercase, no `#` |

People, threads and blogs are followed by their URIs, with [Follow](follow.md). A topic
has none.

## Writing

- **The slot MUST be random** ([Storage and slots](design.md#storage-and-slots)), as a
  [Mute](mute.md#writing)'s is. Deletions are public, and show the slots of what they
  delete ([04 §5](../spec/04-versions.md#5-deletion)), so one made from the topic would
  tell what it was.
- So there may be two of one topic, from two devices, which mean no more than one. **To
  unfollow, delete them all.**
- Publish it to its author's homes ([11 §3](../spec/11-homes.md#3-publishing)), and
  nowhere else.
- To say in public what one cares about, put it in the `topics` of a
  [Profile](profile.md).

## Queries

**Posts on the topics one follows**, authenticated as the reader
([08 §12](../spec/08-queries.md#12-readers)):

```json query
{ "where": {
    "kind": "<post>",
    "body.topics": { "$in": { "$from": { "kind": "<topic-follow>", "author": "<me>" }, "$select": "body.topic" } } } }
```

- With a home feed's `author` beside it, in an `$or`, it's one feed of both
  ([A home feed](feeds.md#a-home-feed)).
- **On a relay that isn't a home**, name the topics in the query. The relay then learns
  them, but not from whom unless the request is authenticated.
- Anyone can write on a topic, so clients SHOULD be stricter with what comes only by one
  than with what those followed write ([Moderation](../docs/moderation.md)).

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "topic-follow",
  "slot": { "type": "string", "max": 128, "pattern": "[A-Za-z0-9._~\\-]+" },
  "readers": ["author"],
  "body": {
    "type": "object",
    "fields": {
      "topic": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+", "index": ["exact"] }
    },
    "required": ["topic"]
  }
}
```

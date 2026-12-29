# Private follow

Says that its author wants to see what someone or something publishes, as a
[Follow](follow.md) does, but only they and their relays know. To unfollow, delete
it.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<private-follow>",
  "slot": "k3vqy6tkc2wna",
  "published": "2026-12-28T09:15:00.000Z",
  "updated": "2026-12-28T09:15:00.000Z",
  "body": {
    "subject": "did:key:uoCQ1CJy…dKsw",
    "protocol": "ankh"
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | What is followed, as in a [Follow](follow.md#fields) |
| `protocol` | `string` | yes | What to get it by, as in a [Follow](follow.md#fields) |

## Writing

- **The slot MUST be random**
  ([Storage and slots](design.md#storage-and-slots)), and tell nothing of the
  subject. Deletions are public, and show the slots of what they delete
  ([04 §5](../spec/04-versions.md#5-deletion)), so a slot made from the subject
  would tell everyone who was followed, once they no longer are.
- So there may be several of one subject, from two devices, which mean no more than
  one. **To unfollow, delete them all.**
- Publish it to its author's homes ([11 §3](../spec/11-homes.md#3-publishing)), and
  **not to those of whom it's of**. Clients SHOULD NOT publish it to other relays
  unless the user asks: each would learn whom they follow.
- To follow in public after all, publish a [Follow](follow.md), and delete these.

## What it doesn't hide

- The user's homes read it, as they need to for a feed. What they shouldn't know
  either, an app keeps encrypted ([Private data](design.md#private-data)), and asks
  for by naming each author itself.
- **Any relay that is asked for someone's posts learns that they're read.** A client
  that gets them from the author's homes SHOULD NOT say who is asking
  ([09 §7.1](../spec/09-authentication.md#71-as-whom)).
- Answers, reactions and mentions are as public as ever.

## Queries

Each is authenticated as the author, the only one who may read them
([08 §12](../spec/08-queries.md#12-readers)):

| Finds | Query |
| --- | --- |
| All one's private follows | `{"kind": <private-follow>, "author": <me>}` |
| Those of someone, to delete | the same with `"body.subject": <them>` |
| Posts by all one follows, in public or not | below |

```json query
{
  "where": {
    "kind": "<post>",
    "author": { "$in": { "$from": { "kind": { "$in": ["<follow>", "<private-follow>"] }, "author": "<me>", "body.protocol": "ankh" }, "$select": "body.subject" } }
  }
}
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "private-follow",
  "slot": { "type": "string", "max": 128, "pattern": "[A-Za-z0-9._~\\-]+" },
  "readers": ["author"],
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "protocol": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*", "index": ["exact"] }
    },
    "required": ["subject", "protocol"]
  }
}
```

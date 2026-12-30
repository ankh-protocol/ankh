# Mute

Says that its author wants to see nothing more of a person or a thread. Only
they and their relays know. To unmute, delete it.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<mute>",
  "slot": "x4mzq7ctn2wkd",
  "published": "2026-12-14T18:30:00.000Z",
  "updated": "2026-12-14T18:30:00.000Z",
  "expires": "2026-12-21T18:30:00.000Z",
  "body": { "subject": "did:key:uoCQ1CJy…dKsw" },
  …
}
```

- **`expires`** ends a mute that is only for a while
  ([04 §4](../spec/04-versions.md#4-expiration)). Without it, the mute lasts until
  it's deleted.
- Words and topics are muted by another kind,
  [Muted words](muted-words.md).

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | Whom or what is muted, in its one form ([02 §5.2](../spec/02-records.md#52-referring-to-things)): a person as in `mentions` ([Mentions](fields.md#mentions)), or a thread by the URI of its first post, or of whatever else it's about |

## Writing

- **The slot MUST be random**
  ([Storage and slots](design.md#storage-and-slots)), and tell nothing of the
  subject. Deletions are public, and show the slots of what they delete
  ([04 §5](../spec/04-versions.md#5-deletion)), so a slot made from the subject
  would tell everyone who was muted, once they no longer are.
- So there may be several mutes of one subject, from two devices, which mean no
  more than one. **To unmute, delete them all.**
- Publish it to its author's homes ([11 §3](../spec/11-homes.md#3-publishing)),
  and **not to those of whom it's of**. Clients SHOULD NOT publish it to other
  relays unless the user asks: each would learn whom they mute.

## What a client hides

- **Of a person:** all they wrote, their reactions and reposts, what others
  repost of theirs, and quotes of them, though not the post that quotes them.
  In a [Room](room.md), what they say, and rooms they start.
- **Of a thread:** its first post, and everything that has the subject among its
  `ancestors`, as its `subject`, or as the `stream` it's said beside. Muting a comment hides what's under it, but only
  as deep as `ancestors` reaches ([Comment](comment.md#fields)).

In a thread, clients SHOULD show that something is hidden, and let the user see
it. Whoever opens a muted person's profile asked to see it.

It hides them from the user, and not the user from them: they can still read,
answer and mention whom they like.

## Queries

The user's homes have the mutes, so a query there, authenticated as the user,
can leave out who and what is muted
([08 §8](../spec/08-queries.md#8-joins)). Notifications SHOULD be asked for so
([Notifications](feeds.md#notifications)), as a phone shows what is pushed to
it. What comes from other relays, the client leaves out by itself.

| Finds | Query |
| --- | --- |
| All one's mutes | `{"kind": <mute>, "author": <me>}` |
| The mutes of someone, to delete | the same with `"body.subject": <them>` |
| Posts by anyone not muted | `{"kind": <post>, "author": {"$nin": {"$from": {"kind": <mute>, "author": <me>}, "$select": "body.subject"}}}` |

**With thousands of mutes**, such a query may be over the relay's
`maxSubqueryValues` ([10 §1.2](../spec/10-policy.md#12-limits)), which each
different subquery in it counts towards. Then a client SHOULD leave out subqueries, that
of muted authors last, and hide the rest itself.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "mute",
  "slot": { "type": "string", "max": 128, "pattern": "[A-Za-z0-9._~\\-]+" },
  "readers": ["author"],
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] }
    },
    "required": ["subject"]
  }
}
```

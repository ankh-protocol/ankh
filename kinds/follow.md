# Follow

Says that its author follows something: a person, on Ankh or elsewhere, a
thread, a blog, or anything else with a URI. To unfollow, delete it.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<follow>",
  "slot": "bafkreih2m…5xqe",
  "published": "2026-12-14T18:12:40.000Z",
  "updated": "2026-12-14T18:12:40.000Z",
  "body": {
    "subject": "did:key:uoCQ1CJy…dKsw",
    "protocol": "ankh"
  },
  …
}
```

There is one record per author and subject, so a count of them counts people.
`published` says since when.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | What is followed, in its one form ([02 §5.2](../spec/02-records.md#52-referring-to-things)): a person as in `mentions` ([Mentions](fields.md#mentions)), a thread by the URI of its first post, a blog by the URL of its feed |
| `protocol` | `string` | yes | What to get it by ([Protocols](fields.md#protocols)): `ankh`, `nostr`, `activitypub` |

`protocol` is there to find follows by, as a URI doesn't always tell: a
fediverse account, a blog's feed and a web page are all `https:`.

## Writing

- **Write the protocol [Protocols](fields.md#protocols) gives for the subject.**
  Feeds ask for follows by it, so with another they miss this one.
- **One of an Ankh identity goes to its homes too**
  ([11 §3](../spec/11-homes.md#3-publishing)), so they are told, and can find
  their followers there. People elsewhere aren't told.
- **A topic** has no URI, and is followed by another kind, [Topic follow](topic-follow.md).
- **To follow in private**, publish a [Private follow](private-follow.md) instead,
  which only its author and their relays can read.
- **What accounts they had** when followed is kept in private, so a change shows
  ([Known accounts](known-accounts.md)).
- What else an app keeps of someone followed, such as a name of one's own for
  them, or whether to show their reposts, is
  [Private data](design.md#private-data).

## Reading

- A relay's feed has only what is on Ankh ([A home feed](feeds.md#a-home-feed)).
  The rest, a client gets by each one's protocol, and MAY show in the same feed.
- A client SHOULD list follows by a protocol it doesn't know, as links, and MUST
  NOT delete them for that.
- Someone may be followed twice, on Ankh and by an account elsewhere. If the two
  are linked ([Checking](linked-account.md#checking)), clients SHOULD show them as one
  person, and unfollow both at once.
- `protocol` is its author's claim, and relays can't check it. Followers are
  found by `subject` alone.

## Queries

| Finds | Query |
| --- | --- |
| All someone follows | `{"kind": <follow>, "author": <them>}` |
| What they follow by one protocol | the same with `"body.protocol": "nostr"`; by several, with `$in` |
| Someone's followers | `{"kind": <follow>, "body.subject": <them>}`; counted, how many |
| Which of someone's followers one follows | `{"kind": <follow>, "body.subject": <them>, "author": {"$in": {"$from": {"kind": <follow>, "author": <me>, "body.protocol": "ankh"}, "$select": "body.subject"}}}`; with oneself as `<them>`, who follows back |
| Whom of a page's authors one follows | an include by `body.subject` ([08 §9](../spec/08-queries.md#9-includes)) |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "follow",
  "slot": { "type": "cid", "from": ["body.subject"] },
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

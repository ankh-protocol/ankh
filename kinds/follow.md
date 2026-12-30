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
    "subject": "did:key:uoCQ1CJy…dKsw"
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
| `refs` | `array` of refs | no | What to get it by, if its URI doesn't tell, relays to find it on, or a web page's preview ([References](fields.md#references)) |

Someone on the fediverse, whose URI looks like any web page's:

```json follow.body
{ "subject": "https://mastodon.social/users/Gargron",
  "refs": [{ "uri": "https://mastodon.social/users/Gargron", "protocol": "activitypub" }] }
```

## Writing

- **Say in `refs` what an `https:` URI is**, by the `protocol` that
  [Protocols](fields.md#protocols) gives for it. A fediverse account, a blog's feed
  and a web page look the same without. A `did:web:` needs it too, as several
  networks have those. `did:key:`, `ankh:`, `nostr:` and `at:` tell by themselves.
- **A blog SHOULD have its `title` there**, so apps can show its name without asking its
  server. A person has none: it would be a name that others gave them.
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
- A client SHOULD list follows by a protocol it doesn't know, or that don't say
  which, as links, and MUST NOT delete them for that.
- Someone may be followed twice, on Ankh and by an account elsewhere. If the two
  are linked ([Checking](linked-account.md#checking)), clients SHOULD show them as one
  person, and unfollow both at once.
- What `refs` says is its author's claim, and relays can't check it.

## Queries

| Finds | Query |
| --- | --- |
| All someone follows | `{"kind": <follow>, "author": <them>}` |
| Part of it, by how its URIs begin | the same with a range on `body.subject` ([below](#by-how-a-uri-begins)) |
| Someone's followers | `{"kind": <follow>, "body.subject": <them>}`; counted, how many |
| Which of someone's followers one follows | `{"kind": <follow>, "body.subject": <them>, "author": {"$in": {"$from": {"kind": <follow>, "author": <me>}, "$select": "body.subject"}}}`; with oneself as `<them>`, who follows back |
| Whom of a page's authors one follows | an include by `body.subject` ([08 §9](../spec/08-queries.md#9-includes)) |

### By how a URI begins

Ranges compare text by code point ([08 §2.2](../spec/08-queries.md#22-values)), and `;` is
the one after `:`. So a range from one to the other has all that begins so:

| Finds those followed | `body.subject` |
| --- | --- |
| On Ankh: people | `{"$gte": "did:key:", "$lt": "did:key;"}` |
| On Ankh: threads, podcasts, lists and other records | `{"$gte": "ankh:", "$lt": "ankh;"}` |
| On Nostr | `{"$gte": "nostr:", "$lt": "nostr;"}` |
| On the fediverse, blogs and web pages | `{"$gte": "https:", "$lt": "https;"}`, which `refs` tells apart |

A feed's subquery SHOULD have the first ([A home feed](feeds.md#a-home-feed)).

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "follow",
  "slot": { "type": "cid", "from": ["body.subject"] },
  "types": {
    "image": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 524288 },
        "width": { "type": "integer", "min": 1 },
        "height": { "type": "integer", "min": 1 },
        "thumbhash": { "type": "base64url", "min": 23, "max": 48 },
        "alt": { "type": "string", "max": 4000 },
        "full": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "width": { "type": "integer", "min": 1 },
            "height": { "type": "integer", "min": 1 }
          },
          "required": ["url", "type", "cid", "size", "width", "height"]
        }
      },
      "required": ["url", "type", "cid", "size", "width", "height", "thumbhash"]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "refs": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "uri": { "type": "url", "max": 2048 },
            "id": { "type": "id" },
            "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 4, "unique": true },
            "protocol": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" },
            "title": { "type": "string", "min": 1, "max": 256 },
            "summary": { "type": "string", "max": 1000 },
            "image": { "type": "ref", "to": "image" }
          },
          "required": ["uri"]
        },
        "max": 64
      }
    },
    "required": ["subject"]
  }
}
```

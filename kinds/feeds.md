# Feeds and notifications

Each feed is one query over the social kinds.

## A home feed

Posts and reposts by those someone follows on Ankh
([08 §8](../spec/08-queries.md#8-joins)), with what was reposted or quoted,
the profiles of everyone who wrote any of it, and the reader's own reactions
to it ([08 §9](../spec/08-queries.md#9-includes)):

```json query
{ "where": {
    "kind": { "$in": ["<post>", "<repost>"] },
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.subject": { "$gte": "did:key:", "$lt": "did:key;" } }, "$select": "body.subject" } } },
  "limit": 20,
  "include": [
    { "where": { "meta.uri": { "$in": { "$select": "body.subject" } } } },
    { "where": { "meta.uri": { "$in": { "$select": "body.quote" } } } },
    { "where": { "kind": "<profile>", "slot": "", "author": { "$in": { "$select": "author" } } } },
    { "where": { "kind": "<reaction>", "author": "<me>", "body.subject": { "$in": { "$select": "meta.uri" } } } }
  ] }
```

- **An app that shows more kinds** adds them to `kind`, such as [articles](article.md),
  [polls](poll.md), [highlights](highlight.md), [episodes](podcast-episode.md) and
  [events](calendar-event.md). The people on a [List](list-item.md#queries) can take the place of
  those followed.
- **To have posts on the topics one follows too**, put a second condition beside `author`, in
  an `$or` ([Topic follow](topic-follow.md#queries)).
- **From several relays**, ask a few for the newest posts, all for the ids of the page,
  and get the rest once ([Several relays](../docs/several-relays.md)).
- **What is followed elsewhere** ([Follow](follow.md#reading)) isn't on the relay.
  The range on `body.subject` finds only people on Ankh
  ([By how a URI begins](follow.md#by-how-a-uri-begins)), so the rest doesn't count towards
  the relay's `maxSubqueryValues` ([10 §1.2](../spec/10-policy.md#12-limits)).
- **To have those followed in private too** ([Private follow](private-follow.md)), the
  subquery's `kind` is `{"$in": [<follow>, <private-follow>]}`. Only one's homes have
  those, and only the author may read them, so the request is authenticated.
- **Who and what is muted** ([Mute](mute.md)), the client leaves out, as it does
  reposts and quotes of them. Feeds often come from relays that aren't the
  reader's homes, and needn't know whom they mute.
- What several people reposted comes once for each. Clients SHOULD show it
  once.

## Notifications

What mentions the reader, whatever its kind, and follows of them, on each of
the reader's homes ([11 §4](../spec/11-homes.md#4-reading)), but nothing by those
they have muted ([Mute](mute.md)):

```json query
{ "where": {
    "author": { "$nin": { "$from": { "kind": "<mute>", "author": "<me>" }, "$select": "body.subject" } },
    "$or": [{ "body.mentions": "<me>" }, { "kind": "<follow>", "body.subject": "<me>" }] } }
```

It MUST be authenticated as the reader, as nobody else may read their mutes
([08 §12](../spec/08-queries.md#12-readers)).

Mentions are their authors' claims, so clients SHOULD check that a comment,
reaction or repost is of something of the reader's before saying so. A
[Tip](tip.md) is one too, until the client finds its payment
([Checking the payment](tip.md#checking-the-payment)).

**As push notifications**, an app registers the same with each home
([13 §1.1](../spec/13-push.md#11-registering)), and for new private
conversations, which start with a wrap ([Room](room.md)). As every push is shown, the queries leave out what
the reader wouldn't want to see: their own, those of people they have muted, and
what is said in threads they have muted, or of them:

```json push-queries
{ "mentions": { "where": {
    "body.mentions": "<me>",
    "author": { "$ne": "<me>", "$nin": { "$from": { "kind": "<mute>", "author": "<me>" }, "$select": "body.subject" } },
    "$or": [
      { "kind": { "$nin": ["<comment>", "<live-chat-message>", "<reaction>", "<repost>", "<rsvp>", "<review>", "<tip>", "<issue-status>"] } },
      { "kind": "<comment>", "body.ancestors": { "$nin": { "$from": { "kind": "<mute>", "author": "<me>" }, "$select": "body.subject" } } },
      { "kind": "<live-chat-message>", "body.stream": { "$nin": { "$from": { "kind": "<mute>", "author": "<me>" }, "$select": "body.subject" } } },
      { "kind": { "$in": ["<reaction>", "<repost>", "<rsvp>", "<review>", "<tip>", "<issue-status>"] }, "body.subject": { "$nin": { "$from": { "kind": "<mute>", "author": "<me>" }, "$select": "body.subject" } } }] } },
  "follows": { "where": {
    "kind": "<follow>", "body.subject": "<me>",
    "author": { "$nin": { "$from": { "kind": "<mute>", "author": "<me>" }, "$select": "body.subject" } } } },
  "rooms": { "where": { "kind": "<wrap>", "body.to": "<me>", "body.kind": "<room>" } } }
```

- **What notifies is the app's to ask for.** To hear of no RSVPs, say, it takes `<rsvp>` out of
  the last list, and leaves it in the first. A kind of which nobody should be told has no `mentions`, such
  as a [Poll vote](poll-vote.md).
- **Conditions on `ancestors`, `stream` and `subject` go beside the kinds that have
  them.** These are all of those here that have `mentions`. An app that knows others that are about
  one thing SHOULD add them, as what isn't named comes through even if that thing is muted.
  On its own, `$nin` finds no record of a kind that doesn't index the
  field ([08 §2.1](../spec/08-queries.md#21-unindexed-paths)), so there would be no
  mentions in posts.
- Relays can't tell who started a room, as wraps are by nobody. The app opens
  the wrap to know whether they're muted.

What is said in rooms is registered for apart from these
([Push notifications](room.md#push-notifications)).

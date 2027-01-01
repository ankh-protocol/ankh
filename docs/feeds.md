# Feeds and notifications

How an app shows what people post, soon and for little data: the query for a home feed, how to
ask several relays at once, and what to notify someone of.

In this guide, `<me>` stands for the user's identity.

## A home feed

Posts and reposts by those the user follows on Ankh
([08 §8](../spec/08-queries.md#8-joins)), with what was reposted or quoted,
the profiles of everyone who wrote any of it, and the user's own reactions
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

- **Ask one of the user's homes**, if its information document says that it follows by the
  kind that the query does ([13 §4.1](../spec/13-homes.md#41-what-a-home-gets-for-its-users)). It
  has the posts of all whom they follow, as far back as its `keep`. What was reposted or
  quoted may be by others, and is found where its `refs` say
  ([References](../kinds/fields.md#references)).
- **If none does**, ask [several relays](#from-several-relays).
- **An app that shows more kinds** adds them to `kind`.
- **What is followed elsewhere** ([Follow](../kinds/follow.md#reading)) isn't on the relay.
  The range on `body.subject` finds only people on Ankh
  ([By how a URI begins](../kinds/follow.md#by-how-a-uri-begins)), so the rest doesn't count towards
  the relay's `maxSubqueryValues` ([10 §1.2](../spec/10-policy.md#12-limits)).
- **Who and what is muted** ([Mute](../kinds/mute.md)), the client leaves out, as it does
  reposts and quotes of them. A relay that isn't one of the user's homes needn't know whom
  they mute.
- What several people reposted comes once for each. Clients SHOULD show it
  once.

**Be ready before the user is:**

- Show what the app kept from last time at once, and ask relays after.
- Connect as the app starts, by getting each relay's information document. A new connection
  takes two round trips before it can ask anything.
- Keep key records, profiles and definitions, and don't ask for them again. Most of what's sent
  is proof, not text: a page of 20 posts by 9 people is 104 KB with their keys and profiles, and
  17 KB without.

## From several relays

A record has the same `id` everywhere, so every relay can say which it has, and only one need
send each. And an answer needn't be complete to be shown: what a slow relay adds comes in later.

Three relays are usually enough. Stop asking one that never has a record that the others lack.

### A few whole, and the ids of the page

**Send two queries at the same moment.** One is for the newest 5 posts, whole, that
are newer than the newest the app kept. Send it to three relays at most, those that
are usually the fastest:

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.subject": { "$gte": "did:key:", "$lt": "did:key;" } }, "$select": "body.subject" } },
    "published": { "$gt": "2026-12-22T14:20:37.054Z" } },
  "limit": 5 }
```

The other is for the ids and times of the whole page. Send it to every relay, as a subscription
([08 §10](../spec/08-queries.md#10-subscriptions)), so that it also brings whatever is new
later:

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.subject": { "$gte": "did:key:", "$lt": "did:key;" } }, "$select": "body.subject" } } },
  "limit": 20,
  "fields": { "published": 1 } }
```

Then:

1. **Show the first posts to come**, as soon as their signatures are checked. Wait for
   no other relay.
2. **As each list of ids comes in**, load from its relay what the app lacks and hasn't
   asked for yet, and what that relay isn't already sending whole:

   ```json query
   { "versions": "all", "where": { "id": { "$in": ["bafkreibbb2…44", "bafkreiccc3…"] } }, "limit": 100 }
   ```

3. **Half a second after the first answer that isn't empty**, or twice as long as that answer
   took, if that's longer, stop waiting. The page is whatever has come. What a slow relay lists
   later is shown as new.

In simulations of a phone and three relays, this shows the first 5 of 20 new posts in 104 ms, for
33 KB. Asking all three for the whole page takes 178 ms and 51 KB, and asking for ids first 239 ms
and 23 KB. So to use the least data, leave out the first query.

- With nothing kept, leave out `published` in the first query.
- **The subquery is answered from each relay's own copy of the follows**
  ([08 §8](../spec/08-queries.md#8-joins)). So send the user's follows to all the
  relays the app uses, or one that lacks them finds nothing.
- **Remember every relay that listed an id.** If the one asked for the record fails, or takes
  three times as long as its list did, ask the next.
- **If a stream breaks**, or is silent for longer than its 30-second comments, open it again.
- A new follow applies only to later records, so ask for the page again when the
  user follows someone.

### Keys and profiles

A post can't be checked, so not shown, without its author's key record. The app has those of
authors it knows. For a new one, ask the relay that sent the post, **with a request for each
key**, all at the same time. They're 9 KB each, so this way each post is shown when its own key is
there:

```json query
{ "where": { "kind": "<signing-key>", "slot": "bafkreig3y…3ekm" }, "limit": 1 }
```

Ask for all the profiles that the app lacks in one request:

```json query
{ "where": { "kind": "<profile>", "slot": "", "author": { "$in": ["did:key:uoCQ1CJy…dKsw"] } }, "limit": 100 }
```

- **Don't `include` either when asking several relays**, or each of them sends them.
- **Subscribe to the keys that the app keeps**, by the same `slot`s, to hear of
  revocations ([07 §3](../spec/07-relays.md#3-keys)).

### Merging

- **Check everything as if no other relay had sent it**
  ([02 §8](../spec/02-records.md#8-validation)). That two relays have a record
  proves nothing.
- **Of several versions at one address, show the current one**
  ([04 §1](../spec/04-versions.md#1-addresses-and-versions)). Remember the ids of the old ones,
  so as not to get them again.
- **Don't move what the user is reading.** Once they've scrolled, say that there are new posts,
  and let them bring those in.

### Deleted on one, not on the other

A record that one relay has and another doesn't may be new, or refused there, or
**deleted**, with the deletion not yet on the first. So before showing one that only
some have, ask those that lack it whether something deleted it
([02 §4.6](../spec/02-records.md#46-metadeletes)), by its URI or, if it's regular, its
`id`, and by its author, for an erasure. One request does for a whole page:

```json query
{ "where": { "meta.deletes": { "$in": ["ankh:did:key:uoCQ1CJy…dKsw/<post>/p6yqcueapkm3x", "did:key:uoCQ1CJy…dKsw"] } }, "limit": 100 }
```

Check that a deletion is valid, that its author may delete the record, and if it
names an address or an author, that its `published` isn't before the record's
([04 §5](../spec/04-versions.md#5-deletion)). Then leave the record out, unless a stolen
key signed the deletion, and it was undone
([01 §8.1](../spec/01-keys.md#81-undoing-what-a-stolen-key-did)). If the relay doesn't answer
soon, show the record, and take it back if need be.

### The next page

**The newest 20 of all relays are among the newest 20 of each.** So with 20 from
each, the first 20 of them merged are right, and any after those may have gaps. Keep
them for later.

For the next page, ask every relay for the ids of what's as old as the last one shown,
or older, and load what the app lacks, as before. Do it before the user gets to the end of
this one:

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.subject": { "$gte": "did:key:", "$lt": "did:key;" } }, "$select": "body.subject" } },
    "published": { "$lte": "2026-12-22T14:20:37.054Z" } },
  "limit": 20,
  "fields": { "published": 1 } }
```

- Go on by time, as `next` is one relay's own ([08 §5](../spec/08-queries.md#5-paging)).
- `$lte`, not `$lt`, as several may have that time. Leave out those shown.
- **A page may be short and still have `next`.** Then what that relay sent is
  complete only down to its last record. Follow its `next` until there are 20, or no
  more.

### With TypeScript

The heart of it, with [`@ankh-protocol/ankh`](typescript.md): each relay lists its ids, and only the
first to list one is asked for the record.

```ts
import {
  currentOf, POST_DEFINITION, SIGNING_KEY_KIND, uriOf, validateRecord,
} from '@ankh-protocol/ankh'
import type { AnkhRecord, Filter, RelayClient } from '@ankh-protocol/ankh'

export async function newestPosts(relays: RelayClient[], where: Filter) {
  const asked = new Set<string>()
  const posts = new Map<string, AnkhRecord>()

  const load = async (relay: RelayClient) => {
    const fields = { published: 1 }
    const listed = await relay.query({ where, limit: 20, fields })
    const ids = listed.map((r) => r.id).filter((id) => !asked.has(id))
    if (ids.length === 0) return
    for (const id of ids) asked.add(id)

    const records = await relay.query({
      versions: 'all',
      where: { id: { $in: ids } },
      limit: 100,
    })
    const slots = [...new Set(records.map((r) => r.key))]
    const keys = await relay.query({
      where: { kind: SIGNING_KEY_KIND, slot: { $in: slots } },
      limit: 100,
    })

    for (const post of records) {
      if (!validateRecord(post, keys).valid) continue
      // Two relays may have two versions of one post.
      const uri = uriOf(post)
      const versions = [posts.get(uri) ?? post, post]
      posts.set(uri, currentOf(versions, POST_DEFINITION)!)
    }
  }

  // One that fails, or doesn't answer, leaves the others'.
  await Promise.allSettled(relays.map(load))
  return [...posts.values()]
    .sort((a, b) => (a.published < b.published ? 1 : -1))
    .slice(0, 20)
}
```

An app adds the rest: it shows posts as they come and not at the end, stops waiting for a slow
relay, asks another when one fails, looks for deletions, and keeps the key records.

## Notifications

What mentions the user, whatever its kind, and follows of them, on each of
the user's homes ([13 §4](../spec/13-homes.md#4-reading)), but nothing by those
they have muted ([Mute](../kinds/mute.md)):

```json query
{ "where": {
    "author": { "$nin": { "$from": { "kind": "<mute>", "author": "<me>" }, "$select": "body.subject" } },
    "$or": [{ "body.mentions": "<me>" }, { "kind": "<follow>", "body.subject": "<me>" }] } }
```

It MUST be authenticated as the user, as nobody else may read their mutes
([08 §12](../spec/08-queries.md#12-readers)).

Mentions are their authors' claims, so clients SHOULD check that a comment,
reaction or repost is of something of the user's before saying so. A
tip is a claim too, until the client finds its payment
([Tips](../kinds/payment-methods.md#tips)).

**As push notifications**, an app registers the same with each home
([12 §1.1](../spec/12-push.md#11-registering)), and for new private
conversations, which start with a wrap ([Room](../kinds/room.md)). As every push is shown, the queries leave out what
the user wouldn't want to see: their own, those of people they have muted, and
what is said in threads they have muted, or of them:

```json push-queries
{ "mentions": { "where": {
    "body.mentions": "<me>",
    "author": { "$ne": "<me>", "$nin": { "$from": { "kind": "<mute>", "author": "<me>" }, "$select": "body.subject" } },
    "$or": [
      { "kind": { "$nin": ["<comment>", "<reaction>", "<repost>", "<lightning-tip>", "<bitcoin-tip>", "<monero-tip>"] } },
      { "kind": "<comment>", "body.ancestors": { "$nin": { "$from": { "kind": "<mute>", "author": "<me>" }, "$select": "body.subject" } } },
      { "kind": { "$in": ["<reaction>", "<repost>", "<lightning-tip>", "<bitcoin-tip>", "<monero-tip>"] }, "body.subject": { "$nin": { "$from": { "kind": "<mute>", "author": "<me>" }, "$select": "body.subject" } } }] } },
  "follows": { "where": {
    "kind": "<follow>", "body.subject": "<me>",
    "author": { "$nin": { "$from": { "kind": "<mute>", "author": "<me>" }, "$select": "body.subject" } } } },
  "rooms": { "where": { "kind": "<wrap>", "body.to": "<me>", "body.kind": "<room>" } } }
```

- **What notifies is the app's to ask for.** To hear of no reposts, say, it takes `<repost>` out of
  the last list, and leaves it in the first. A kind of which nobody should be told has no `mentions`, such
  as a [Report](../kinds/report.md).
- **Conditions on `ancestors` and `subject` go beside the kinds that have
  them.** These are all of those here that have `mentions`. An app that knows others that are about
  one thing SHOULD add them, as what isn't named comes through even if that thing is muted.
  On its own, `$nin` finds no record of a kind that doesn't index the
  field ([08 §2.1](../spec/08-queries.md#21-unindexed-paths)), so there would be no
  mentions in posts.
- Relays can't tell who started a room, as wraps are by nobody. The app opens
  the wrap to know whether they're muted.

What is said in rooms is registered for apart from these
([Push notifications](../kinds/room.md#push-notifications)).

## Trusting a relay

An app can do less with a relay that it trusts:

| If it won't | Leave out | Which saves |
| --- | --- | --- |
| Leave things out | The other relays, or ask them only now and then | About 6 KB a page for each that sends 5 whole, and 1 KB for each other |
| Make things up | Signatures and key records | 14 KB a page and 9 KB for each new key, and checking them |

A relay earns the second only from whoever knows its operator: the user's own, or
the app developer's. **Never give it to a relay because a link or a record named
it.** Such a relay, or whoever breaks into it, can put words in anyone's mouth, and
the app wouldn't notice. So let the user decide, and turn it off.

### Leaving out signatures

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.subject": { "$gte": "did:key:", "$lt": "did:key;" } }, "$select": "body.subject" } } },
  "limit": 20,
  "fields": { "sig": 0 } }
```

- **The `id` can still be checked** ([02 §2](../spec/02-records.md#2-the-envelope)). It shows
  that nothing was changed since the id was made, not who wrote it.
- **The proof can come later**, for one record, when it matters. Put `sig` back, and it's the
  whole record, to check like any other:

  ```json query
  { "versions": "all", "where": { "id": "bafkreibbb2…44" }, "fields": { "sig": 1 } }
  ```

- **A record without its `sig` isn't one** ([08 §6](../spec/08-queries.md#6-fields)).
  Show it, but don't store it, pass it on or publish it.

An app can also ask for only the members that it draws, but then not even the `id` can be
checked:

```json query
{ "where": { "kind": "<profile>" }, "limit": 20,
  "fields": { "author": 1, "body.name": 1 } }
```

### What to check anyway

Whatever the relay, get the whole record and check it before the app:

- **encrypts to a key** ([06 §1](../spec/06-encryption.md#1-encryption-keys)), as
  a false one gives away the message
- pays someone, by their [payment methods](../kinds/payment-methods.md)
- lets someone in, or gives them a right, by a record
- opens a sealed or encrypted record: relays can't check what's inside, so nobody has
- deletes something it keeps, or replaces it with another version
- signs something that rests on it, such as an edit of the user's own record

**Check a few at random, too.** Now and then, ask for the `sig` of a record that was
shown, and check it. If one fails, stop trusting the relay, and tell the user.

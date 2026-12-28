# Several relays

How to read from several relays nearly as fast as from the fastest of them, and
for little more data than from one. Then how to keep copies in step, between an
app and a relay and between relays, and what an app can leave out when it trusts
a relay.

Three things make it work:

- **A record has the same `id` everywhere.** So every relay says which it
  has, and only one sends each.
- **An answer needn't be complete to be shown.** What a slow relay adds comes in
  later.
- **Most of what's sent is proof**, not text: signatures, and the key records that
  they're checked with. An app needs each only once.

This is what a page of 20 posts by 9 people costs, as relays compress it:

| Asked for | KB |
| --- | --- |
| Posts, profiles and key records | 104.4 |
| Posts and profiles | 24.3 |
| Posts | 17.3 |
| Posts without `sig` | 3.4 |
| Only `author`, `published` and `content` | 2.7 |
| Only ids and times | 1.1 |

In this guide, `<me>` stands for the user's identity.

## Is it what you need?

| To | Do |
| --- | --- |
| Show a feed from the relays the app uses | §1 to §4 |
| Show one person's records | Ask one of their homes, and the next if it's slow: each has everything ([11 §4](../spec/11-homes.md#4-reading)) |
| Show how many reactions something has | Show the largest count ([08 §11](../spec/08-queries.md#11-counts)) |
| Keep a copy on a device, or of a device on a relay | §5 |
| Run a relay that has what others have | §6 |
| Use less data, with a relay you trust | §7 |

## 1. Be ready before the user is

The fastest answer is the one that's there already.

- **Show what the app kept** from last time at once, and ask relays after.
- **Connect to the app's relays as it starts**, before it knows what to ask. A new
  connection usually takes two round trips before it can ask anything, and
  everything after shares it ([07 §1.3](../spec/07-relays.md#13-requests-and-responses)).
  Getting `/info` does that, and the app needs it anyway.
- **Use few relays.** Each one more is less likely to have something new. Count how
  often a relay had a record that no other did, and stop asking one that never
  does.
- **Keep key records, profiles and definitions.** Definitions never change, and
  key records seldom do.

## 2. Ask all for ids, and load from the first

**Send every relay the same query at the same moment, for ids and times alone:**

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.protocol": "ankh" }, "$select": "body.subject" } } },
  "limit": 20,
  "fields": { "published": 1 } }
```

Then:

1. **As soon as the first list is there, load from that relay** what the app lacks of
   it, and show it. Wait for no other:

   ```json query
   { "versions": "all", "where": { "id": { "$in": ["bafkreibbb2…44", "bafkreiccc3…"] } }, "limit": 100 }
   ```

2. **As each other list comes in**, load from its relay what no list before had.
   Usually that's nothing, and that relay is done.
3. **Start a short timer at the first list**, and when it ends, cancel the lists that
   haven't come. The page is then whatever the others had.

No relay has to be chosen beforehand, and nothing kept about how fast each is. The
fastest is whichever answers first, this time. If one is down, another is first.

The subquery is answered from each relay's own copy of the follows
([08 §8](../spec/08-queries.md#8-joins)). So send the user's follows to all the
relays the app uses, or one that lacks them finds nothing.

### What it costs

Say relay A takes 80 ms to answer anything, B 120 ms and C 900 ms:

| | First posts | If A is down | KB | KB, if the app has 15 of the 20 |
| --- | --- | --- | --- | --- |
| Whole records from all, shown once all are in | 900 ms | when the app gives up on it | 51.9 | 51.9 |
| Whole records from all, shown as they come | 80 ms | 120 ms | 51.9 | 51.9 |
| Ids from all, records from the first | 160 ms | 240 ms | 20.6 | 7.6 |

So it takes **one more round trip** than the fastest relay alone, and that's all. An
app that shows what it kept (§1) has something on the screen meanwhile, and asks only
for what's new.

**With nothing kept**, as on a first start, there's nothing to compare the ids with
yet. An app MAY then ask two relays for whole records at once, and show whichever
comes first. That saves the round trip, for 17.3 KB more at most.

### The timer

- **How long:** 200 ms, say, or as long as the first list took, if that's longer. On a
  slow network every relay is slow, and a fixed time would cut off all but one.
- **An empty list doesn't start it.** A relay with nothing is always fast, and would
  cut off those that have something. If all that come are empty, give up after a few
  seconds.
- **What a relay had that was cut off isn't lost.** A stream (§4) or the next sync
  (§5) brings it, and the app shows it as new.
- **It ends only the wait for lists.** Records that are on their way go on loading.
- A relay that's cut off nearly every time isn't worth asking. Sync with it in the
  background instead.

### When a relay doesn't send what it listed

Remember every relay that listed an id, not only the first. If the records don't come
in about twice the time that the list took, or the relay answers with an error, ask
the next one that listed them. Take whichever comes first, and cancel the other.

### The profiles and keys

**On a first load**, `include` them where the records are asked for
([08 §9](../spec/08-queries.md#9-includes)), as that saves round trips:

```json query
{ "versions": "all",
  "where": { "id": { "$in": ["bafkreibbb2…44", "bafkreiccc3…"] } },
  "limit": 100,
  "include": [
    { "where": { "kind": "<profile>", "slot": "", "author": { "$in": { "$select": "author" } } } },
    { "where": { "kind": "<key>", "slot": { "$in": { "$select": "key" } } } }
  ] }
```

After that, the app has most of them, and `include` would send them again: 80 KB of
keys for the page at the top. So leave it out, and ask only for those the app lacks:

```json query
{ "where": { "kind": "<key>", "slot": { "$in": ["bafkreig3y…3ekm"] } }, "limit": 100 }
```

**Subscribe to the keys that the app keeps**, by the same `slot`s, to hear of
revocations ([07 §3](../spec/07-relays.md#3-keys)).

## 3. Merge what comes

- **One record from several relays is one**, by its `id`. Check it once.
- **Of several versions at one address, show the current one**
  ([04 §1](../spec/04-versions.md#1-addresses-and-versions)). Relays may differ in
  which they have. Remember the ids of the old ones, so as not to get them again.
- **Check everything as if no other relay had sent it**
  ([02 §8](../spec/02-records.md#8-validation)). That two relays have a record
  proves nothing.
- **Don't move what the user is reading.** Before they scroll, put late records in
  their place. After that, say that there are new ones, and let the user bring them
  in.
- **Limit how much a relay can make the app get.** One that lists ids it can't give
  the records of isn't worth asking.

### Deleted on one, not on the other

A record that one relay has and another doesn't may be new, or refused there, or
**deleted**, with the deletion not yet on the first. So before showing one that only
some have, ask those that lack it whether something deleted it
([02 §4.6](../spec/02-records.md#46-metadeletes)), by its URI or, if it's regular, its
`id`, and by its author, for an erasure:

```json query
{ "where": { "meta.deletes": { "$in": ["ankh:did:key:uoCQ1CJy…dKsw/<post>/p6yqcueapkm3x", "did:key:uoCQ1CJy…dKsw"] } }, "limit": 100 }
```

Check that a deletion is valid, that its author may delete the record, and if it
names an address or an author, that its `published` isn't before the record's
([04 §5](../spec/04-versions.md#5-deletion)). Then leave the record out.
The app MAY publish the deletion to the relay that lacks it, as anyone can.

It takes one request for a whole page. If the relay doesn't answer soon, show the
record, and take it back if need be.

### The next page

**The newest 20 of all relays are among the newest 20 of each.** So with 20 from
each, the first 20 of them merged are right, and any after those may have gaps. Keep
them for later.

For the next page, ask every relay for what's as old as the last one shown, or
older, and go on as in §2:

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.protocol": "ankh" }, "$select": "body.subject" } },
    "published": { "$lte": "2026-12-22T14:20:37.054Z" } },
  "limit": 20,
  "fields": { "published": 1 } }
```

- `next` is one relay's own ([08 §5](../spec/08-queries.md#5-paging)), and its place
  in the feed isn't the others'. A time is the same on all.
- `$lte`, not `$lt`, as several may have that time. Leave out those shown.
- **A page may be short and still have `next`.** Then what that relay sent is
  complete only down to its last record. Follow its `next` until there are 20, or no
  more.
- Go by the relays that answered in time (§2). One that was cut off is asked again
  here, as it may only have been slow once.
- Ask for it before the user gets to the end of this one.

## 4. Stay up to date

Make the query for ids a subscription on each relay
([08 §10](../spec/08-queries.md#10-subscriptions)), and the one request brings the
page and then whatever is new:

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.protocol": "ankh" }, "$select": "body.subject" } } },
  "limit": 20,
  "fields": { "published": 1, "meta.seq": 1 } }
```

- **Load each new record from the first relay that names it.** The others name it a
  moment later, and it's there already.
- When several come at once, ask for them in one request.
- **The timer of §2 closes no stream.** It only ends the wait for the page. What a slow
  relay names later is shown as new.
- If a stream breaks, or is silent for longer than its 30-second comments, open it
  again. The other relays' streams go on meanwhile.
- A new follow applies only to later records, so ask for the page again when the
  user follows someone.
- Close streams that nobody is looking at. For an app that isn't running, there are
  push notifications ([14](../spec/14-push.md)).

## 5. Between an app and a relay

An app that keeps a copy of something, such as all the user wrote, or a week of
their feed, wants it to be what the relay has. That takes both ways in
[07 §6](../spec/07-relays.md#6-syncing): **following** for what's new, which is
quick, and **comparing** for what following missed.

### When the app opens

1. Show the copy.
2. Get the newest page (§2), so that the user sees today first.
3. In the background, get what the relay stored since last time, from the last
   `meta.seq` the app read there:

   ```json query
   { "where": { "author": "<me>", "meta.seq": { "$gt": 1797271800000000 } },
     "sort": { "meta.seq": 1 }, "limit": 100, "fields": { "id": 1, "meta.seq": 1 } }
   ```

4. Follow `next` until there's none, and get those it lacks, by id (§2).

- **Keep a `meta.seq` for each relay and each query.** It means nothing on another
  relay ([02 §4.2](../spec/02-records.md#42-metaseq)). Save it only once the records
  before it are saved.
- **With several relays**, get the ids from all, and each record from the fastest
  that has it.
- With nothing kept yet, leave out `"id": 1` to get whole records, since the app has
  none of them.
- **After a long time away**, a feed doesn't need all that was missed. Get the newest
  page, and older ones only as the user scrolls.

### Compare now and then

Once a day or so, ask for the fingerprints of what the app has
([08 §11.1](../spec/08-queries.md#111-splitting-by-time)):

```json count-query
{ "where": { "author": "<me>" }, "split": 16 }
```

If they're the app's own, nothing is missing, and that took one request of about
1 KB, for 10,000 records too. Where one differs,
[07 §6.2](../spec/07-relays.md#62-comparing) says how to find which.

- **Fingerprint only what the query can find.** Records in spaces, of kinds with
  `readers`, and unlisted ones aren't in the relay's
  ([08 §2.3](../spec/08-queries.md#23-spaces-readers-and-unlisted-records)), so
  leave them out of the app's too, or it never matches. Compare those with queries
  that name them.
- Only current versions, and none that have expired.
- **To compare a feed**, give its times: `published` from a week ago on. That checks
  200 posts that the app kept for 0.3 KB.

### What the relay lacks

A relay can't ask an app, so the app has to find both. In a range that differs,
what the relay lists and the app hasn't is to get, and **what the app has and the
relay doesn't list is to publish**. If the relay answers with no ranges, that's
everything.

**Don't count on comparing for what the user has just written.** Keep each new
record in a queue until each relay it goes to has taken it
([11 §3](../spec/11-homes.md#3-publishing)). Comparing finds what the queue lost, or
what the relay did.

Publish key records first, then deletions, then the rest
([07 §2](../spec/07-relays.md#2-publishing-records)):

| Answer | Do |
| --- | --- |
| Stored, or `duplicate` | Take it off the queue |
| `deleted` | Get the deletion (§3), check it, and delete the app's copy too |
| `key-missing` | Publish the key record, and send it again |
| `rate-limited`, or `503` | Wait as long as `Retry-After` says |
| `refused`, `restricted`, `too-large` | Don't send it there again. Count it as the relay's when comparing. If the relay is a home, tell the user |

## 6. Between relays

Two relays that want the same records each ask the other. Nobody pushes, and
neither has to know of the other beforehand.

### Starting from nothing

Read everything whole, from the first, in the order it was stored:

```json query
{ "where": { "meta.seq": { "$gt": 0 } },
  "sort": { "meta.seq": 1 }, "limit": 500, "fields": { "meta.seq": 1 } }
```

A record's key was stored before it, so it's there already when it's needed. Get
each kind's definition once, from `/files/`
([07 §4.1](../spec/07-relays.md#41-serving-definitions)).

### Following

Then the same as a subscription, from the last `meta.seq`. Whether to ask for whole
records or ids depends on how many the relay would have already:

| The relay follows | Ask for | Why |
| --- | --- | --- |
| One other | Whole records | Nearly all are new |
| Several that share much | Ids from all, then each record from the first that named it | A record comes once, not once from each |

An id with its `meta.seq` is about 45 bytes, compressed, and a post about 900. So
ids cost less as soon as one record in 20 is one that the relay has.

- **Get records by id in batches**: whatever was named in the last tenth of a second
  or so, in one request.
- **A record goes round once.** One that a relay already has isn't stored again, so
  those that follow it don't hear of it again. So relays can follow each other in
  circles, and each needs to follow only a few.
- **Check each as if its author had sent it**
  ([07 §2](../spec/07-relays.md#2-publishing-records)), whoever it came from. Trust
  in the other relay (§7) doesn't change that.

### Comparing

Following can't find what was missed before. Most of that is recent, so compare
what's recent more often. For example:

| Compare | Every |
| --- | --- |
| The last hour | 5 minutes |
| The last day | hour |
| Everything | week |

- **Compare only what the relay would take** by its own rules
  ([10 §1.1](../spec/10-policy.md#11-which-records-it-takes)), one kind at a time if
  they differ by kind. If either drops records after some days, compare only what's
  newer than that.
- **To sync some authors**, name them in `$in`, up to 1,000 at a time, in a `POST`.
  A subquery would go by the other relay's records, not one's own.
- **Remember what was refused**, and count it
  ([07 §6.2](../spec/07-relays.md#62-comparing)). Otherwise every comparison finds it
  again.
- What only some may read has to be asked for as one of them, so relays can't copy
  it from each other as they do the rest.
- **Spread the load.** Compare with one relay after another, and heed `Retry-After`.
  A relay's first split of everything reads the id of every record it has.
- **Never connect to private addresses**, if the other relay's URL came from a record
  ([11 §6](../spec/11-homes.md#6-security-considerations)).

## 7. When you trust a relay

Trust is of two kinds, and each saves something else:

| You trust it not to | You can leave out | Which saves |
| --- | --- | --- |
| Leave things out | The other relays (§2), or ask them only now and then. With one relay, ask it for whole records at once | 1.1 KB a page for each, and a round trip |
| Make things up | Signatures and key records | 14 KB a page, 9 KB for each new key, and checking them |

A relay earns the second only from whoever knows its operator: the user's own, or
the app developer's. **Never give it to a relay because a link or a record named
it.** Such a relay, or whoever breaks into it, can put words in anyone's mouth, and
the app wouldn't notice. So let the user decide, and turn it off.

### Leave out the signatures

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.protocol": "ankh" }, "$select": "body.subject" } } },
  "limit": 20,
  "fields": { "sig": 0 } }
```

That's 3.4 KB in place of 17.3, and no key records at all.

**The `id` can still be checked**, as it's the hash of everything but itself and `sig`
([02 §2](../spec/02-records.md#2-the-envelope)). It shows that nothing was changed
since the id was made, not who wrote it. That's worth doing, as it makes two more
things possible:

- **Ask for the proof later**, for one record, when it matters:

  ```json query
  { "versions": "all", "where": { "id": "bafkreibbb2…44" }, "fields": { "sig": 1 } }
  ```

  Put `sig` back, and it's the whole record, to check like any other with its key
  record.
- **Get the text from anywhere.** If the relay you trust gives the ids, any other can
  send the records without `sig`, whichever is faster or nearer. The hash shows that
  they're the same.

**A record without its `sig` isn't one** ([08 §6](../spec/08-queries.md#6-fields)).
Show it, but don't store it, pass it on or publish it. Complete it before the app
keeps it.

### Ask only for what's shown

An app can name just the members that it draws, as for a list of articles:

```json query
{ "where": { "kind": "<article>" }, "limit": 20,
  "fields": { "author": 1, "published": 1, "body.title": 1 } }
```

Then not even the `id` can be checked. It saves little on short posts, 2.7 KB in
place of 3.4, but a lot where bodies are long. Includes take `fields` too, such as
only the name and avatar of each profile.

### Have the relay do the work

- A count in place of the records, to say how many
  ([08 §11](../spec/08-queries.md#11-counts)).
- One record of each author, to show who wrote on a topic
  ([08 §5.1](../spec/08-queries.md#51-one-of-each-author)).
- Mutes in the query, as with
  [notifications](../kinds/feeds.md#notifications), so that what's hidden isn't
  sent. The relay has to have their mutes, and the query has to be signed in as the
  user, so the relay knows who is reading.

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
shown, and check it. A relay that sends false ones is found out sooner or later. If
one fails, stop trusting the relay, and tell the user.

## What to do first

For an app that does none of this, in the order of what it gains:

1. Show the first answer, not the last.
2. Keep key records, and don't ask for them again.
3. Ask for ids first, and load only what the app lacks.
4. Cut off relays that are much slower than the first.
5. Show what was kept, before asking.

# Several relays

How to read from several relays nearly as fast as from the fastest of them, and
for little more data than from one. Then how to keep copies in step, between an
app and a relay and between relays, and what an app can leave out when it trusts
a relay.

Three things make it work:

- **A record has the same `id` everywhere.** So every relay says which it
  has, and only one sends each. Only the first few are worth getting from several.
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
| Show a feed from one of the user's homes, which gets it for them ([13 §4.1](../spec/13-homes.md#41-what-a-home-gets-for-its-users)) | One query, and what §4 says of streams |
| Show a feed from several relays | §1 to §4 |
| Show one person's records | Ask one of their homes, and the next if it's slow: each has everything ([13 §4](../spec/13-homes.md#4-reading)) |
| Show how many reactions something has | Show the largest count ([08 §11](../spec/08-queries.md#11-counts)) |
| Keep a copy on a device, or of a device on a relay | §5 |
| Run a relay that has what others have, or what its users follow | §6 |
| Use less data, with a relay you trust | §7 |

## 1. Be ready before the user is

The fastest answer is the one that's there already.

- **Show what the app kept** from last time at once, and ask relays after.
- **Connect to the app's relays as it starts**, before it knows what to ask. A new
  connection usually takes two round trips before it can ask anything, and
  everything after shares it ([07 §1.3](../spec/07-relays.md#13-requests-and-responses)).
  Getting its information document does that, and the app needs it anyway.
- **Use few relays.** Each one more is less likely to have something new. Count how
  often a relay had a record that no other did, and stop asking one that never
  does.
- **Keep key records, profiles and definitions.** Definitions never change, and
  key records seldom do.

## 2. Ask for a few whole, and for the ids of the page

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

The other is for the ids and times of the whole page. Send it to every relay:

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
   asked for yet, and what that relay isn't already sending whole. After the first
   list that's usually nothing:

   ```json query
   { "versions": "all", "where": { "id": { "$in": ["bafkreibbb2…44", "bafkreiccc3…"] } }, "limit": 100 }
   ```

3. **Start a timer at the first answer that isn't empty**, and when it ends, cancel
   what hasn't come of the two queries. The page is then whatever the others had.

With nothing kept, leave out `published` in the first query. The list has no such
limit, so it also finds older posts that the app missed.

The subquery is answered from each relay's own copy of the follows
([08 §8](../spec/08-queries.md#8-joins)). So send the user's follows to all the
relays the app uses, or one that lacks them finds nothing.

### What it costs

These are from simulations of three relays, each lacking some posts and now and then
slow or down. The times are medians, in ms, until posts are checked and can be shown.
On a phone, with 90 ms to a relay and back, and 10 Mbit/s:

| All 20 posts are new | First post | First 5 | All 20 | KB |
| --- | --- | --- | --- | --- |
| Whole page from all | 145 | 178 | 239 | 50.5 |
| Whole page from the fastest, ids from the others | 145 | 181 | 276 | 36.4 |
| Ids from all, then the records | 195 | 239 | 297 | 23.2 |
| **5 whole and ids, from all** | **82** | **104** | **234** | **32.9** |

| 3 posts are new | First post | All 3 | KB |
| --- | --- | --- | --- |
| Whole page from all | 145 | 160 | 50.5 |
| Ids from all, then the records | 149 | 165 | 7.2 |
| **5 whole and ids, from all** | **81** | **94** | **12.9** |

On a slow network, with 200 ms and 1.5 Mbit/s, the order is the same: the first 5 of
20 new posts take 209 ms, not 411 for whole pages or 490 for ids first.

- **Why it's faster than asking for everything:** a server sends about 14 KB at first,
  then waits to hear that it arrived. A page of 20 whole posts is more than that, so it
  takes another round trip. Five posts and a list of ids aren't.
- **Why 5:** they fill a screen. With 3, the rest of the screen waits for a second
  round trip, and with 8 it's no sooner.
- **Why three relays:** one of the three is nearly always quick. With 8 relays,
  asking all of them for whole posts costs 63.9 KB a page and is no faster than
  asking three, at 40.1.
- **To use the least data**, such as when the user asks the device to save it, leave
  out the first query. That's ids first: about 10 KB less a page, for one more round
  trip.

**To know which are usually the fastest**, keep how long each took to answer lately.
It matters little if that's wrong: the lists still come from all, and whichever is
first is loaded from.

### The timer

- **How long:** 500 ms, or twice as long as the first answer took, if that's longer. On
  a slow network every relay is slow, and a fixed time would cut off all but one.
- **It holds nothing up**, as posts are shown when they come. So there's little to gain
  from a short one. Where relays each lack 3 in 10 posts, on the slow network above,
  200 ms or as long as the first answer missed 5% of the page. This misses 0.3%.
- **An empty answer doesn't start it.** A relay with nothing is always fast, and would
  cut off those that have something. If all that come are empty, give up after a few
  seconds.
- **What a relay had that was cut off isn't lost.** A stream (§4) or the next sync
  (§5) brings it, and the app shows it as new.
- **It ends only the wait for the two queries.** Records asked for by id go on loading.
- A relay that's cut off nearly every time isn't worth asking. Sync with it in the
  background instead.

### When a relay doesn't send what it listed

Remember every relay that listed an id, not only the first. If the records don't come
in about three times as long as the list took, or the relay answers with an error, ask
the next one that listed them.

### The keys and profiles

A post can't be checked, so not shown, without its author's key record. **For authors
the app knows, it has that already.** For a new one it takes one more round trip, once.

**Ask for each key that's lacking in a request of its own**, all at the same time, from
the relay that sent the post, and those of the newest posts first. They are 9 KB each, compressed,
so this way each post can be shown when its key is there, not when all are:

```json query
{ "where": { "kind": "<signing-key>", "slot": "bafkreig3y…3ekm" }, "limit": 1 }
```

**Don't `include` keys in the first query** ([08 §9](../spec/08-queries.md#9-includes)).
It seems to save a round trip, but then every relay sends them. On a first start, with
no keys at all, the first post takes 166 ms on the phone above and the page 132 KB. With
keys included it's 188 ms and 203 KB.

Ask for the profiles the app lacks in the same way, in one request:

```json query
{ "where": { "kind": "<profile>", "slot": "", "author": { "$in": ["did:key:uoCQ1CJy…dKsw"] } }, "limit": 100 }
```

**With one relay, include them in a first load**, when the app has none: with nobody
else to send them twice, it saves the round trip. Later, don't.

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
([04 §5](../spec/04-versions.md#5-deletion)). Then leave the record out, unless a stolen
key signed the deletion, and it was undone
([01 §8.1](../spec/01-keys.md#81-undoing-what-a-stolen-key-did)).
The app MAY publish the deletion to the relay that lacks it, as anyone can.

It takes one request for a whole page. If the relay doesn't answer soon, show the
record, and take it back if need be.

### The next page

**The newest 20 of all relays are among the newest 20 of each.** So with 20 from
each, the first 20 of them merged are right, and any after those may have gaps. Keep
them for later.

For the next page, ask every relay for the ids of what's as old as the last one shown,
or older, and load what the app lacks as in §2. Ask before the user gets to the end of
this one. Then the extra round trip isn't noticed, and none need come whole:

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.subject": { "$gte": "did:key:", "$lt": "did:key;" } }, "$select": "body.subject" } },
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

## 4. Stay up to date

Make §2's query for ids a subscription on each relay
([08 §10](../spec/08-queries.md#10-subscriptions)), and the one request brings the
page and then whatever is new:

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.subject": { "$gte": "did:key:", "$lt": "did:key;" } }, "$select": "body.subject" } } },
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
  push notifications ([12](../spec/12-push.md)).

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

- **Fingerprint only what the query can find.** Records of kinds with
  `readers`, and unlisted ones, aren't in the relay's
  ([08 §2.3](../spec/08-queries.md#23-readers-and-unlisted-records)), so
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
([13 §3](../spec/13-homes.md#3-publishing)). Comparing finds what the queue lost, or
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
  ([13 §6](../spec/13-homes.md#6-security-considerations)).

### For a relay's users

A home gets what those its users follow publish
([13 §4.1](../spec/13-homes.md#41-what-a-home-gets-for-its-users)). It's following as above, of
authors, at many relays:

```json query
{ "where": { "author": { "$in": ["did:key:uoCQ1CJy…dKsw", "did:key:uoCQVf6g…tppw"] }, "meta.seq": { "$gt": 1797271800000000 } },
  "sort": { "meta.seq": 1 }, "limit": 500, "fields": { "meta.seq": 1 } }
```

- **One stream for all who are followed at a relay**, up to 1,000 authors. Ask for whole
  records, as each author is followed at one relay, so nearly all are new.
- **Put new authors in a second, small stream.** It has to be opened again for each, and naming
  1,000 authors again is some 100 KB.
- **For someone new, compare** what they have from the last 30 days, and what has an empty slot,
  while the stream is open already. It's one comparison for up to 1,000 of them.
- **Come back soon after a relay does.** It stored nothing while it was down, so whoever resumes
  at once has missed nothing, and it has little to look through. Those who wait have
  missed what came meanwhile.
- **Over 1,000 authors for each subscription the relay allows**, follow everything there, and
  leave out what isn't wanted before checking it.

**A relay that many follow** keeps its streams by the authors they name. A record is then
checked only against those it's for, and not against thousands. To resume a stream of many authors,
pass over all that arrived since, if that isn't much, rather than look up what each author
published.

## 7. When you trust a relay

Trust is of two kinds, and each saves something else:

| You trust it not to | You can leave out | Which saves |
| --- | --- | --- |
| Leave things out | The other relays (§2), or ask them only now and then. With one relay, ask it for whole records, and no ids | About 6 KB a page for each that sends 5 whole, and 1 KB for each other |
| Make things up | Signatures and key records | 14 KB a page and 9 KB for each new key, compressed, and checking them |

A relay earns the second only from whoever knows its operator: the user's own, or
the app developer's. **Never give it to a relay because a link or a record named
it.** Such a relay, or whoever breaks into it, can put words in anyone's mouth, and
the app wouldn't notice. So let the user decide, and turn it off.

### Leave out the signatures

```json query
{ "where": {
    "kind": "<post>",
    "author": { "$in": { "$from": { "kind": "<follow>", "author": "<me>", "body.subject": { "$gte": "did:key:", "$lt": "did:key;" } }, "$select": "body.subject" } } },
  "limit": 20,
  "fields": { "sig": 0 } }
```

That's 3.4 KB in place of 17.3, and no key records at all.

**The `id` can still be checked**, as it's the hash of everything but itself, `work`
and `sig` ([02 §2](../spec/02-records.md#2-the-envelope)). It shows that nothing was changed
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

An app can name just the members that it draws, as for a list of people:

```json query
{ "where": { "kind": "<profile>" }, "limit": 20,
  "fields": { "author": 1, "body.name": 1 } }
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
- pays someone, by what a record says of how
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
3. Ask for only the newest 5 whole, and for the ids of the page.
4. Load the rest by id, each from one relay, and only what the app lacks.
5. Show what was kept, before asking.
6. Cut off relays that are much slower than the first.

# Syncing

How to keep a copy of what a relay has, on a device or on another relay, and miss nothing.

It takes both ways in [07 §6](../spec/07-relays.md#6-syncing): **following** for what's new, which
is quick, and **comparing** for what following missed. A record has the same `id` everywhere, so
each side asks only for what it lacks.

In this guide, `<me>` stands for the user's identity.

## An app and a relay

For an app that keeps a copy of something, such as all the user wrote, or a week of their
[feed](feeds.md).

### When the app opens

Show the copy, and the newest page of the feed. Then, in the background, get what the relay
stored since last time, from the last `meta.seq` the app read there:

```json query
{ "where": { "author": "<me>", "meta.seq": { "$gt": 1797271800000000 } },
  "sort": { "meta.seq": 1 }, "limit": 100, "fields": { "id": 1, "meta.seq": 1 } }
```

Follow `next` until there's none, and get those the app lacks, by id.

- **Keep a `meta.seq` for each relay and each query.** It means nothing on another
  relay ([02 §4.2](../spec/02-records.md#42-metaseq)). Save it only once the records
  before it are saved.
- With several relays, get the ids from all, and each record from the fastest that has it.
- With nothing kept yet, leave out `"id": 1` to get whole records.
- **After a long time away**, a feed doesn't need all that was missed. Get older posts only as
  the user scrolls.

### Compare now and then

Once a day or so, ask for the fingerprints of what the app has
([08 §11.1](../spec/08-queries.md#111-splitting-by-time)):

```json count-query
{ "where": { "author": "<me>" }, "split": 16 }
```

If they're the app's own, nothing is missing, and that took one request of about 1 KB, for
10,000 records too. Where one differs, [07 §6.2](../spec/07-relays.md#62-comparing) says how to
find which.

- **Fingerprint only what the query can find.** Records of kinds with `readers`, and unlisted
  ones, aren't in the relay's
  ([08 §2.3](../spec/08-queries.md#23-readers-and-unlisted-records)), nor are those that have
  expired.
- **To compare a feed**, give its times: `published` from a week ago on.

### With TypeScript

`findMissing`, of [`@ankh-protocol/ankh`](typescript.md), compares until it knows each record that
the relay has and the app doesn't:

```ts
import { findMissing, timeOf } from '@ankh-protocol/ankh'
import type { AnkhRecord, Filter, RelayClient } from '@ankh-protocol/ankh'

/**
 * What a relay has that matches `where`, but for what the app has of it.
 * Check each before it's used.
 */
export async function catchUp(
  relay: RelayClient,
  where: Filter,
  held: AnkhRecord[],
) {
  const ids = await findMissing(
    {
      split: (query) => relay.split(query),
      page: (query, after) => relay.page(query, { after }),
    },
    held.map((r) => ({ id: r.id, updated: timeOf(r) })),
    { where },
  )
  const records: AnkhRecord[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const where = { id: { $in: ids.slice(i, i + 100) } }
    records.push(...(await relay.query({ where, limit: 100 })))
  }
  return records
}
```

### What the relay lacks

A relay can't ask an app, so the app finds both. In a range that differs, **what the app has and
the relay doesn't list is to publish**. If the relay answers with no ranges, that's everything.

**Don't count on comparing for what the user has just written.** Keep each new record in a queue
until each relay it goes to has taken it ([13 §3](../spec/13-homes.md#3-publishing)):

| Answer | Do |
| --- | --- |
| Stored, or `duplicate` | Take it off the queue |
| `deleted` | Get the [deletion](feeds.md#deleted-on-one-not-on-the-other), check it, and delete the app's copy too |
| `key-missing` | Publish the key record, and send it again |
| `rate-limited`, or `503` | Wait as long as `Retry-After` says |
| `refused`, `restricted`, `too-large` | Don't send it there again. Count it as the relay's when comparing. If the relay is a home, tell the user |

## Two relays

Two relays that want the same records each ask the other. Nobody pushes.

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

The same as a subscription, from the last `meta.seq`.

- **From one other relay, ask for whole records**, as nearly all are new. **From several that
  share much, ask for ids**, and get each record from the first that names it. An id costs about
  a twentieth of a post.
- **A record goes round once.** One that a relay already has isn't stored again, so
  those that follow it don't hear of it again. So relays can follow each other in
  circles, and each needs to follow only a few.
- **Check each as if its author had sent it**
  ([07 §2](../spec/07-relays.md#2-publishing-records)), whoever it came from.
- **Never connect to private addresses**, if the other relay's URL came from a record
  ([13 §6](../spec/13-homes.md#6-security-considerations)).

### Comparing

Most of what following missed is recent, so compare that more often: the last hour every 5
minutes, say, the last day every hour, and everything once a week.

- **Compare only what the relay would take** by its own rules
  ([10 §1.1](../spec/10-policy.md#11-which-records-it-takes)). If either drops records after some
  days, compare only what's newer than that.
- **To sync some authors**, name them in `$in`, up to 1,000 at a time, in a `POST`.
  A subquery would go by the other relay's records, not one's own.
- **Compare with one relay after another**, and heed `Retry-After`.
  A relay's first split of everything reads the id of every record it has.

## A home and those its users follow

A home gets what those its users follow publish
([13 §4.1](../spec/13-homes.md#41-what-a-home-gets-for-its-users)). It follows authors, at many
relays:

```json query
{ "where": { "author": { "$in": ["did:key:uoCQ1CJy…dKsw", "did:key:uoCQVf6g…tppw"] }, "meta.seq": { "$gt": 1797271800000000 } },
  "sort": { "meta.seq": 1 }, "limit": 500, "fields": { "meta.seq": 1 } }
```

- **One stream for all who are followed at a relay**, up to 1,000 authors, of whole records. Over
  1,000 for each subscription the relay allows, follow everything there, and leave out what isn't
  wanted before checking it.
- **Put new authors in a second, small stream**, as it has to be opened again for each.
- **For someone new, compare** what they have from the last 30 days, and what has an empty slot,
  while the stream is open already.
- **A relay that many follow** keeps its streams by the authors they name, so that a record is
  checked only against those it's for. To resume a stream of many authors, it passes over all that
  arrived since, if that isn't much, rather than look up what each author published.

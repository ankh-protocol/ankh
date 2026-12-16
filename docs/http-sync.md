# Query sync and relay repair

A proposal for [05 Relays](../spec/05-relays.md), from
[#16 §§7–8](https://github.com/ankh-protocol/ankh/pull/16).

Ask for the two newest posts. The relay sends `A` and `B`. When `A` expires,
the answer is `B` and `C`, though nobody has published anything. A
[subscription](../spec/05-relays.md#25-subscriptions) sends stored events
and then new arrivals. Even if it resumes exactly where it left off, `C`
need never arrive. **Query sync** tells the client which posts belong in the
answer now.

Two relays can agree on the newest post and still disagree on its history.
One may have a concurrent edit the other lacks. **Repair** finds the missing
versions, including the ones that don't make the first page of any feed.

## 1. Requests

A relay lists `"query_sync": true` in `GET /info` for the first two requests
and `"repair": true` for the other three. It can offer either or both.
Without query sync a client can repeat `/query`. Without repair it can still
ask for versions it knows to look for.

| `POST` to | Body | `200` response |
| --- | --- | --- |
| `/sync/view` | `{query, base?}` | One checkpoint (§2) |
| `/sync/subscribe` | `{query, base?}` | Checkpoints as Server-Sent Events (§2.2) |
| `/sync/repair` | `{lane, scope}` | An inventory (§3.1) |
| `/sync/repair/page` | `{snapshot, bucket, after?}` | A page of ids (§3.1) |
| `/sync/repair/fetch` | `{lane, scope, ids}` | Signed events (§3.2) |

These are JSON objects. `?` means the member may be absent. No other members
are allowed. The [HTTP rules](../spec/05-relays.md#1-http) apply, with
`Cache-Control: no-store` on every response. Relays bound request and response
sizes after decompression, open streams and outstanding snapshots. They answer
`429 rate-limited` with `Retry-After` when a client asks for too much work.

Query sync takes the same permission as `/query`. Repair requires the two
relays to agree beforehand on what one may copy from the other. The receiver
connects to the source's configured HTTPS URL and
[authenticates](../spec/05-relays.md#4-authentication) on every request,
even for public events. Neither a cursor nor a snapshot grants access.

## 2. Keeping a query up to date

```http
POST /sync/view HTTP/2
Content-Type: application/json

{"query":{"where":{"kind":"post"},"limit":2}}
```

The **view** is the list of distinct event ids on the first page of
[the query](../spec/05-relays.md#22-queries), in order, at one instant.
The same rules for visibility, joins, versions, sorting, ties, `default_limit`
and `max_limit` apply. A `limit` of `0` gives an empty list. A relay that
can't maintain the query answers `422 unsupported`. If the list exceeds the
relay's view limit (at most 16,384 ids), it answers `413 too-large` rather
than shortening it. A view has no `next`.

### 2.1 Checkpoints

The client saves the list and its `root` together, by relay URL, identity
(or anonymous) and canonical query. To ask what's changed it sends the saved
root as `base`. The relay checks access and runs the query before answering,
even if it knows the base.

| `type` | Other members | What the client does |
| --- | --- | --- |
| `snapshot` | `root`, `ids` | Replace the list with `ids`, which may be empty. |
| `same` | `root` | Keep the list. Only on the first answer, with `root` equal to the requested `base`. |
| `delta` | `base`, `root`, `steps` | Build a new list from the one with root `base`. |

Without a base the relay sends a snapshot. It can always send one, for
example if it no longer has the old list or a delta would take more bytes.

For the two posts above, the relay can answer as follows (ids and roots
abbreviated):

```json
{"type":"snapshot","root":"r1","ids":["A","B"]}
```

After `A` expires, a request with `"base":"r1"` can get:

```json
{"type":"delta","base":"r1","root":"r2","steps":[{"copy":[1,1]},{"ids":["C"]}]}
```

Start with an empty list. Each step appends either a nonempty `ids` array or
`count` ids from the **old** list starting at `start`, written
`{"copy":[start,count]}`. Both are safe integers, `start` counts from zero,
`count` is positive and the whole run must fit. Append nothing else. No
steps gives the empty list.

The root is a [digest](../spec/01-encoding.md#2-hashing), written like an
event id. `raw` drops the two multihash prefix bytes, leaving 32 bytes.
`||` joins bytes. For an empty list the input ends at the zero byte.

```
root = digest(UTF8("ankh/http-view/v1") || 0x00 || raw(id₀) || … || raw(idₙ₋₁))
```

Check the base before copying, the size before each append, and the ids,
uniqueness and root before saving anything. The root checks the list, not
whether the relay left anything out. If a delta fails or the client lost its
list, stop the stream and ask once without `base`. Reject a bad snapshot.

**Getting the events.** Even after `same`, the client may lack some events.
Ask `/query` for them with `versions: "all"` and `where: {id: {$in: […]}}`,
in batches up to `max_query_values`, following `next`. Check the events and
[their keys](../spec/05-relays.md#3-keys). A late answer doesn't put a post
back in the view. Hide expired and deleted events and apply the
[key warnings](../spec/03-keys.md#5-what-relays-and-clients-do) without
editing the saved list. Leaving the view doesn't delete an event.

### 2.2 Subscribing

`/sync/subscribe` sends a checkpoint on one `data` line per `view` message:

```
event: view
data: {"type":"same","root":"r1"}

event: view
data: {"type":"delta","base":"r1","root":"r2","steps":[{"copy":[1,1]},{"ids":["C"]}]}

```

The first message answers the request as `/sync/view` would. There's no
`live`. Each later delta starts from the last list **sent**. The relay may
skip intermediate lists and needn't send unchanged ones.

The relay starts watching for changes at the same instant it takes the first
view, or replays changes since that instant. If `A` expires while the relay
is sending the first list, it still owes the client `[B,C]` if nothing else
changes. Edits, deletions, joins and changes in visibility can all change the
answer. Recheck access before sending. Discard stale queued answers. If the
client loses access or its authentication expires, send `closed` with the
applicable error. Use the usual subscription heartbeats and `closed` rules.

If the relay falls behind and can no longer account for changes, it drops
the connection. After a drop the client sends the last root it **saved**,
ignoring any partial message. Neither SSE `id` nor `Last-Event-ID` is used.

## 3. Copying missing versions

A receiver pulls from one source. It doesn't send its own inventory, though
the source sees which ids it asks for. To copy both ways, run two pulls.
The source's omissions never tell the receiver to remove anything.

`scope` is `{"author":"<identity>"}` or `{"all":true}`. The latter requires
permission to copy all authors. Refuse a scope the source can't serve or
hasn't granted. Don't silently narrow it. Pull one `lane` at a time:

| `lane` | Byte | What the source lists |
| --- | --- | --- |
| `keys` | `0` | Every retained version of each `key`, including revocations. |
| `deletions` | `1` | Each `deletion`, even when the events it removed are gone. |
| `data` | `2` | All other retained versions, including `encryption-key` events. |

Only public events the source allows this receiver to copy count, including
when fetching dependencies. Exclude deleted or expired events, live-only
deliveries, `auth` events and file bytes. Apply these rules before counting,
hashing or sending anything.

### 3.1 Comparing ids

`/sync/repair` takes a snapshot of the lane and answers with
`{snapshot, buckets}`. Group ids by the first hex digit **after** `1220`.
For each nonempty group, in order from `"0"` to `"f"`, `buckets` has one
`{bucket, count, root}`. `bucket` is that one lowercase digit and `count`
is a positive safe integer. An empty lane gives `[]` for `buckets`.

Sort the distinct ids by ascending digest bytes. Hash them as in §2.1, with
a different prefix and two single bytes, the lane above and the bucket's
numeric value (0 to 15):

```
root = digest(UTF8("ankh/http-repair-bucket/v1") || 0x00 ||
              lane_byte || bucket_byte || raw(id₀) || … || raw(idₙ₋₁))
```

For each listed bucket:

1. Compare with the versions the receiver has already accepted in that scope,
   lane and bucket. Skip it if both count and root match. The receiver can
   also page every bucket.
2. Ask `/sync/repair/page` for `snapshot` and `bucket`. The answer is
   `{ids, next?}`. Each page has at least one id. Send `next` as `after` on
   the next request until the source omits `next`.
3. Check that the ids belong to the bucket and increase strictly, including
   across pages. Check the final count and root. Stop on any mismatch or
   repeated cursor. Bound time, pages and bytes independently of `count`.
4. Fetch the ids the receiver lacks. A matching inventory says nothing about
   events still waiting for a key or a previous version.

`snapshot` and `next` are opaque nonempty strings. A snapshot belongs to one
source, receiver, lane and scope. A cursor also belongs to one snapshot and
bucket. New arrivals wait for the next pull. If the snapshot expires or the
source can no longer serve it, as when a listed post is deleted, it answers
`409` with `{"error":"sync-reset"}`. Discard the unfinished comparison and
start that lane again after a delay. Keep accepted events. Loss of permission
gets the usual access error instead. Repeat pulls periodically.

### 3.2 Fetching and storing events

`/sync/repair/fetch` takes 1 to 256 distinct ids. The source checks permission
and availability again and returns `{events:[…]}`, in any order, at most one
per requested id. Omit an unavailable id just as for one the receiver can't
read. A receiver can ask for predecessors outside the snapshot under the same
rules. A signing key's digest is a slot, **not** a key event id. Look up all
its versions by author and slot ([05 §3](../spec/05-relays.md#3-keys)).

Check each returned id, author, lane and signature. A bad copy from one
source doesn't rule out a good copy elsewhere. Apply the same rules as for
[publishing](../spec/05-relays.md#21-publishing-forks-and-merges), including
local policy. Process keys before deletions and deletions before data. Keep
known revocations. Apply signed deletions to local versions too. Keep both
heads of a fork until a signed version replaces them.

Keep events waiting for missing keys or predecessors apart from accepted
ones. Bound the wait, storage, retries and dependency walks. Report what was
fetched, what was accepted (including duplicates), what was refused and what
still waits. List unavailable ids separately from the events waiting for them.

For example, `B` replaces `P`, `C` and `D` both replace `B`, and `M` merges
`C` and `D`. The source has kept only `C`, `D` and `M`:

| Receiver already has | Fetches | Can store | Still needs |
| --- | --- | --- | --- |
| `P`, `B` | `M`, `D`, `C` | `D` and `C`, then `M` | Nothing |
| Neither | `M`, `D`, `C` | Nothing | `B` |
| Neither | Those three, then `B` from an archive | Nothing | `P` |

Once an authorized archive supplies `P`, the second receiver can store the
whole chain. It can't make `C` a first version by dropping `prev`. That
would change what the author signed.

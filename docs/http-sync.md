# HTTP query sync and relay repair

Draft for discussion. This adapts [#16 §§7–8](https://github.com/ankh-protocol/ankh/pull/16)
to [the HTTP relay binding](../spec/05-relays.md). It does not change signed
event bytes, publish rules, or the existing arrivals-only `/subscribe`.
There are two optional operations: maintaining one ordered query result
and importing public history from a peer. Neither substitutes for the other.

## 1. HTTP binding

Relays advertise `"query_sync": true` and/or `"repair": true` in
`GET /info`. These advertise only implementation, not permission. All the
requests below use JSON and the existing authentication, compression, error
body, and relay base URL rules. All responses, including SSE, use
`Cache-Control: no-store`. Limit resource use before allocation, including
decoded request bytes, concurrent subscriptions, pinned snapshots, and
response sizes. Use `429 rate-limited` and `Retry-After` for load limits.
Clients facing relays without these capabilities can query again or
retrieve known dependencies from an authorized archive; don't advertise equivalent recovery guarantees.

| Method and path | Request | Successful response |
| --- | --- | --- |
| `POST /sync/view` | `{query, base?}` | One JSON checkpoint |
| `POST /sync/subscribe` | `{query, base?}` | SSE checkpoints |
| `POST /sync/repair` | `{lane, scope}` | One inventory manifest |
| `POST /sync/repair/page` | `{snapshot, bucket, after?}` | One page of IDs |
| `POST /sync/repair/fetch` | `{lane, scope, ids}` | Available signed events |

Omitted fields are absent JSON members. Extra members are invalid. The
first two endpoints use ordinary query authorization. The last three
require an explicit replication grant, including for public events. The
client authenticates the source as its configured HTTPS endpoint; the
source authenticates the puller with the existing relay auth (§4). Cursor
and snapshot tokens do not grant access.

## 2. Maintain an ordered query result

Evaluate the same query as `/query`, including visibility, versions,
joins, order, and limit, at one consistent instant. Use the existing tie
break. There is no paging inside a view: if the full result at the query's
chosen limit exceeds the relay's view cap (at most 16,384 IDs), refuse with
`413 too-large`; do not silently substitute a smaller result. Queries a
relay can't maintain are `422 unsupported`. A limit of zero is a valid
empty window. Expiry, deletion, replacement, changing join matches and
access changes can alter a view even without a new matching event.

### 2.1 Checkpoints

The view is an ordered list of distinct event IDs. IDs below are the
ordinary Ankh JSON multihash strings. `raw(id)` means the 32 digest bytes
after removing the multihash prefix. `||` denotes byte concatenation.
A view root has the same multihash spelling as an ID but is **not** an ID:

```text
root = digest(UTF8("ankh/http-view/v1") || 0x00 || raw(id₀) || … || raw(idₙ₋₁))
```

where `digest` is [01 §2](../spec/01-encoding.md#2-digests). The empty
list hashes just the domain and its zero terminator. Keep each checkpoint
with its relay, authenticated principal (or anonymous scope), and canonical
query bytes. Never reuse it in another scope. The root is a checksum of the
list, not proof of completeness or a right to load its events.

A request's optional `base` is the root of a full list the client has
**committed**, not its latest SSE transport cursor. Recheck access and
evaluate current state before any comparison. The response is one of:

| `type` | Other members | Meaning |
| --- | --- | --- |
| `same` | `root` | Current root equals the supplied base. First response only. |
| `snapshot` | `root, ids` | Replace with this full ordered list, including `[]`. |
| `delta` | `base, root, steps` | Rebuild from the previously committed list. |

Each delta step is either `{"copy":[start,count]}` (zero-based, positive
count, safe integer bounds checked against the **base** list) or
`{"ids":[…]}` (nonempty literals). Concatenate the outputs in step order;
nothing is carried over implicitly. For `[A,B,C,D] → [X,A,B,D]`, the steps
are literal `[X]`, copy `[0,2]`, copy `[3,1]`. A relay can always send a
snapshot instead, including on a base cache miss or when it is smaller
than a delta. It need not keep a durable per-client base cache.

Require a matching base, valid and distinct output IDs, the view cap, and
the recomputed root before atomically committing the new list and root.
Wrong or partial checkpoints never advance it. On a bad delta or a lost
local base, retry once without `base` and require a snapshot; repeated
failure is an error. This checkpoint tracks membership and order, not
whether the client has the record bytes. Use ordinary authorized
`/query` with `versions:"all"` and batches of ID `$in` to fill holes.
Use canonical GET query URLs where they fit, follow paging when present,
and respect the relay's query value limits.
Keep missing IDs after a `same` or cache eviction, and verify fetched
records and keys. A late fetch never changes the current ordered list.
Absence from a view does not prove signed deletion. Verified deletion,
local expiry and known revocation still apply to cached records; keep
those local exclusions separate from the list used to apply deltas.

### 2.2 SSE cut and reconnect

`/sync/subscribe` emits one complete checkpoint per `event: view` SSE
message. The first message uses the request's base, if any. Following
messages use the last emitted checkpoint, in order; an unchanged result
needs no message. The first complete checkpoint is the initial ready
barrier; no separate `live` is used. Capture the initial result and enroll
for subsequent invalidations at the same consistency point, or replay
invalidations after that point. A write during the first response must
affect the next evaluation. A relay may coalesce unstarted updates; a view
is not a log of every transition. Never use `published` or `updated` as a
resume position.

Send heartbeats and `closed` as in [05 §2.5](../spec/05-relays.md#25-subscriptions).
Do not use SSE `id:` or `Last-Event-ID` for this endpoint. Reconnect with
the last **locally committed** base; a dropped partial SSE message does
not change that base. A proxy or process restart can always fall back to
a fresh snapshot. Recheck current access before emitting a checkpoint;
if access changes invalidate queued output, discard it and end the stream
with the applicable access error. If the relay loses its change position
or exceeds its queue budget, close instead of continuing with a stale base.
This does not replay every event while the client was away.

## 3. Pull public history from a peer

Repair compares an **unordered** exportable inventory, not query views or
the receiver's heads. It never uploads the receiver's inventory or deletes
a local event merely because the source lacks it. Run a pull in each
direction if both peers want to repair. Use one lane per snapshot:

| Lane | Records |
| --- | --- |
| `keys` | Retained root-signed `key` versions, including revocations |
| `deletions` | Retained signed `deletion` records still eligible for export, even when the targets are gone |
| `data` | Other eligible retained public events, including `encryption-key` |

`scope` is `{"author": <identity>}` or `{"all": true}`. All-author
export needs an explicit all-author grant. Refuse an unsupported or
unauthorized scope instead of silently narrowing it. Export policy
applies *before* inventory or fetch, including to dependencies. Include
every eligible retained version in the scope, not just heads. Exclude
deleted or expired versions, ephemeral deliveries, auth events, nonpublic
events, and file bytes. There are no joins, ranked results, or wall-clock
cutoffs. One snapshot inventories what one source can export, not a
claim that it has every version ever published.

### 3.1 Manifest and pages

For each lane, group IDs by the first hexadecimal digit of their raw
digest, 0 to f. Sort each bucket's IDs by ascending raw digest bytes. The
manifest is `{snapshot, buckets}`; `buckets` is an array sorted by the
bucket label containing `{bucket, count, root}` for each nonempty bucket.
Missing buckets are empty. `count` is an exact positive safe integer.
The root is:

```text
digest(UTF8("ankh/http-repair-bucket/v1") || 0x00 ||
       lane_byte || bucket_byte || raw(id₀) || … || raw(idₙ₋₁))
```

Lane bytes are 0 for keys, 1 for deletions, 2 for data; bucket byte is
the numeric value 0–15. A receiver can skip a matching bucket with the
same count and root. Compare against what it already holds locally,
not what it sees in a top-N query. A receiver can instead request pages
for every bucket for an exact comparison. Neither comparison is proof
of trust, completeness, or successful import. The source never needs
the receiver's list or fingerprints; lookups still reveal requested IDs.

`snapshot` is opaque, expiring, and bound to the source, authenticated
puller, scope, lane, and pinned inventory. `POST /sync/repair/page`
returns `{ids, next?}` for one bucket. `after` is the prior page's
`next` token; it is scoped to the same snapshot and bucket. Return IDs
in ascending order without duplicates and omit `next` on the last page.
Continue to the end and check count and root before calling the bucket
reconciled. A gap, malformed page, inconsistency or scope mismatch is
not an empty page or a finished comparison. Budget pages, bytes and time
before accepting a peer's advertised counts.

New arrivals alone don't alter a pinned inventory. If it can no longer be
served safely (e.g. an inventoried record is now deleted or expires, or
the snapshot expires), answer `409` with `{"error":"sync-reset"}` and
discard unfinished comparison state; rerun the manifest with backoff.
If the grant is lost, refuse with the existing authentication/access
error, not a reset that implies permission to retry unchanged. Previously
verified imports need not be undone. No persistent per-peer journal is
required for periodic repair.

### 3.2 Fetch and ordinary admission

`POST /sync/repair/fetch` takes 1–256 distinct IDs and returns
`{events:[…]}` with zero or one record per requested ID, in any order.
Recheck the current grant and export policy at delivery. Omit an
inaccessible or unavailable ID in the same way. Reject wrong lanes,
scopes, IDs or signatures at the receiver; a successful response only
means that lookup ended. The receiver can use the same endpoint for
authorized dependencies outside the first snapshot; it is not permission
to widen the scope. Avoid retrying unchanged omissions indefinitely.

Pull keys, deletions, then data, and stage out-of-order versions. Check
the actual current [key-history rules](../spec/03-keys.md#5-what-relays-and-clients-do),
expiry, deletion cutoffs, local policy, and
[same-address predecessor rules](../spec/04-events.md#64-rules-for-storing-versions)
at admission. Known revocations cannot be forgotten to make data pass.
Import accepted forks as separate heads under ordinary publish rules.
Only an authorized signed merge replaces multiple heads. Apply accepted
deletions to covered local versions even when they came from another
peer. If required controls or ancestors aren't available, report that
gap; never quietly treat a later version as a first version. A bad
signature from one source does not globally poison the ID.

Track **fetched**, **staged**, and **admitted** (including known duplicates)
separately, along with unavailable, unresolved, and refused records.
Report the missing dependency IDs separately from fetched records blocked
on them. Bound staging, attempts, and dependency walks. A source may have
pruned a predecessor body it still knows locally: a warm receiver can
admit a fetched suffix, while a cold one with exactly the same fetched
bytes may need an authorized archive. A completed manifest scan is not
completed import: even a matching local fingerprint does not establish that
previously staged records were admitted. Blobs and their retention decisions remain separate.

Repeat repair periodically to cover arrivals or policy changes since the
snapshot. A future authorized SSE hint feed could reduce delay, but a
hint would only trigger fetching; it must never substitute for comparison
or authorize deletion, revocation or admission. A multi-round range
protocol is likewise optional future work if bucket pages prove too
expensive on large inventories.

## 4. Conformance cases

- Capture a top-two snapshot; delete one item or expire it while its SSE
  checkpoint is in flight. The next view includes the next-ranked item.
  Reconnect after dropping that next message and after evicting the
  server's base cache; the client converges from its last committed list.
- A digest mismatch or an out-of-range copy cannot commit any part of a
  view. Reordering the same IDs changes its root. An expired or revoked
  grant cannot resume a saved view.
- Two relays return the same top-one head `A`. One additionally holds
  concurrent signed head `B`. The data inventory distinguishes them;
  repair admits `B` without replacing `A`.
- Source history is `P → B → {C,D} → M`. A retained suffix exports
  `C,D,M` but not `P,B`. A warm receiver with `P,B` admits all three.
  A cold receiver fetches all three but exposes none as accepted until
  an authorized archive supplies the missing chain.

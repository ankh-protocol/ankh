# 08 Queries

A query is a JSON object with a filter, `where`, modelled on
MongoDB's. The same query is answered once, as a page, or streamed as records
arrive, or counted. Subqueries join records of different kinds, and includes
send what a page's records lead to.

```diagram queries
app ── query ──▶ relay ── matching records ──▶ app
```

## 1. A query

`GET /query?q=<query>`. **One URL per query.** Any other form of `q` is
`400 invalid`:

- `q` is the canonical form ([05 §1](05-encoding.md#1-json-and-canonical-form)).
- Percent-encode every UTF-8 byte except `A`–`Z` `a`–`z` `0`–`9` `-` `.` `_`
  `~` as uppercase `%XX` (Python's `quote(s, safe="")`). Space is `%20`.
  `encodeURIComponent` and `curl` need fixing up.
- `q` first, then optional `after`. Nothing else.

The [test vectors](../ref/vectors/) have valid and invalid URLs.

**`POST /query` takes the query as the body**, in any spacing and order: for one
whose URL would be over 8,000 bytes
([07 §1.3](07-relays.md#13-requests-and-responses)), or one written by hand. A
relay MUST take short ones too, but no cache answers them.

Answer, or an error ([07 §1.6](07-relays.md#16-errors)):

```json page
{ "records": [{ "id": "bafkreiccc3…", … }, { "id": "bafkreibbb2…44", … }], "next": "c2FtcGxl" }
```

| Member | Req. | Meaning |
| --- | --- | --- |
| `where` | yes | Filter (§2); `{}` matches all |
| `sort` | no | One of `published`, `updated`, `meta.seq`, a `sort`-indexed body path ([03 §7.4](03-definitions.md#74-sort)), or a `meta` field of the relay's own that it marks with `sort` ([02 §4.8](02-records.md#48-a-relays-own)), in order `1` or `-1`; or `{"meta.score": -1}`, with `$text`, best first. Default `{"published": -1}`, or `{"updated": -1}` with `versions: "all"` |
| `limit` | no | At least 1, but for a subscription, where `0` skips what's stored (§10). Capped at `maxLimit` ([10 §1.2](10-policy.md#12-limits)). Default 20 |
| `versions` | no | `"current"` (default) or `"all"` |
| `distinct` | no | `"author"`: only one record of each author (§5.1) |
| `fields` | no | Projection (§6) |
| `accept` | no | Forms the client can use (§7) |
| `include` | no | Records to send with the page's (§9) |

Other members, or other `sort` fields, are `invalid`. A `meta` field that this
specification doesn't define, and that the relay doesn't give or doesn't mark with
`sort`, is `unsupported`, as another relay may.

## 2. Filters

**Paths** name what a condition is on: `author`, `body.a.b`, `meta.x`
([02 §4](02-records.md#4-meta)). Paths through arrays of objects reach each
element. `<post>` means the kind named `post`.

Members are ANDed. A scalar means equality; an object applies
operators. This section, not MongoDB, defines the semantics.

| Operator | Field… |
| --- | --- |
| `$eq` / `$ne` | equals / doesn't, or absent |
| `$in` / `$nin` | equals any / none (or absent) of an array or subquery (§8) |
| `$all` | has every one of an array of values |
| `$only` | has values, all of them in an array of values |
| `$gt` `$gte` `$lt` `$lte` | compares |
| `$exists` | present (`true`) / absent (`false`) |
| `$elemMatch` | array with one element matching the filter |
| `$not` | doesn't match the operators |
| `$prefix` | has a word that starts so, or several in a row (§2.2) |

`$and` and `$or` take arrays of filters, at top level and in
`$elemMatch`. A condition on an array matches if any element does, but range
bounds in **one** condition must hold for one value: against `[5, 25]`,
`{"$gte": 10, "$lte": 20}` fails, two conditions in `$and` match. Use
`$elemMatch` for several fields of one object.

Example, follows at any work and strangers with 20 bits:

```json query
{ "where": { "kind": "<post>", "$or": [
    { "author": { "$in": { "$from": { "kind": "<follow>", "author": "did:key:uoCQVf6g…tppw" }, "$select": "body.subject" } } },
    { "meta.work.hashwx": { "$gte": 20 } } ] } }
```

### 2.1 Unindexed paths

A body-path condition is decided only where the kind
indexes the path (`prefix` for `$prefix`, `exact` otherwise,
[03 §7](03-definitions.md#7-indexes)); elsewhere it's **unknown**, like SQL
`NULL` (three-valued `$and`, `$or`, `$not`). A record matches only
when the filter is true, so neither `{"body.topics": "x"}` nor its `$ne`
matches unindexed kinds. In `$elemMatch` the joined path must be indexed.

**An error if nothing could match:** a filter whose top-level `kind` condition names
only kinds the relay knows, by value, `$eq` or `$in`, with a condition or sort
on a body path that none of them indexes for it, is `invalid`. So a misspelt path
isn't taken for an empty answer. That goes for subqueries and includes too.

Sorts by a body path include only records indexed `sort` with a value; integers
before strings. Those by a relay's own field include only records with a value.

### 2.2 Values

- Operands are strings, integers, booleans; never arrays or objects.
- Ranges compare same types only: integers by value, strings by code point.
  Timestamps ([05 §7](05-encoding.md#7-timestamps)) are strings.
- `published`, `updated`, `expires`, `meta.received` against non-timestamps:
  `invalid`.
- A regular record's `updated` is its `published`.
- A `null` member is absent: `{"key": {"$exists": false}}` finds records by
  `did:null:null` ([02 §6](02-records.md#6-records-by-nobody)).
- `$all` and `$only` on single-valued members (`id`, `author`, `kind`, `slot`…): `invalid`.
- An array with nothing in it is absent: `{"$exists": false}`, `$ne` and `$nin` match it.
- `$prefix` takes one word or more. A string matches if it has them in a row, the
  last perhaps only started: `haute rou` finds *The Haute Route*, `haut route`
  doesn't. Case, and what's between words, don't matter, so `acme/to` finds
  `acme/tools`. As with `$text` (§3), what a word is, is the relay's.
- An empty array of values: `$in`, `$all` and `$only` match nothing, and `$nin` what
  isn't unknown (§2.1).
- Unsupported: `$regex`, `$where`, `$expr`, `$size`, `$type`, aggregation.

### 2.3 Readers and unlisted records

**Readers.** Records of a kind with `readers` match only a filter with a
top-level `kind` condition naming it, and only for their readers (§12).

**Unlisted records** match only a filter that also names the value they're
found by (§12.1).

## 3. Full text

`$text` searches all `text`-indexed paths. Top level of
`where` only, once, not in subqueries:

```json query
{ "where": { "kind": "<article>", "$text": "\"post-quantum signatures\" -lattices" },
  "sort": { "meta.score": -1 } }
```

| Term | Text must |
| --- | --- |
| `word` | contain it |
| `"a phrase"` | contain it in order, in one field |
| `-word`, `-"a phrase"` | not contain it |

- All terms must match. `-` counts only at a term's start; `post-quantum` is
  two required words.
- Terms without words are ignored. Nothing positive to find, or an unclosed
  quote: `invalid`.
- Case, tokenizing, stemming and typos are the relay's. `meta.score` doesn't
  compare across relays and is never a condition.

## 4. Versions

`"current"` returns an address's current version
([04 §1](04-versions.md#1-addresses-and-versions)) only if it matches; older ones aren't
substituted. Versions keep their address's `published`
([04 §3](04-versions.md#3-order)). `"all"` returns every version (history).
Relays MUST NOT return deleted or expired records.

## 5. Paging

If more match, the answer has `next`; repeat with `after`:

```
GET  /query?q=<query>&after=<cursor>
POST /query?after=<cursor>
```

- Records that tie are in this order on every relay, in the sort's direction: by
  `published`, if they're sorted by a body path, `meta.score` or a relay's own field,
  and then by `id`, as strings. So the comments of one level
  (`"sort": {"body.depth": 1}`) are the oldest first.
- No `next` means the end. Short or empty pages may still have `next`.
- Cursors are opaque, URL-unreserved, valid for their query only. Relays MUST
  make them a position (sort value, `published` and `id`), not an offset.
- That position may be of a record that isn't sent, as where a relay stopped reading.
  So relays MUST encrypt it, or keep it and give a random name for it. They MUST refuse a cursor of another query as `invalid`.
  `limit`, `fields` and `include` may change from page to page.
- Records arriving before the position are missed; streams (§10) miss nothing.
- Sorted by a relay's own field ([02 §4.8](02-records.md#48-a-relays-own)), a record
  whose value changed since the last page may come again, or be missed. Clients leave
  out those they have.

### 5.1 One of each author

`"distinct": "author"` sends only the first match of each author, in the query's
order. Here, the latest post of everyone who wrote on a topic:

```json query
{ "where": { "kind": "<post>", "body.topics": "quantum" }, "distinct": "author" }
```

- **First of all that match,** not of a page: over all the pages, each author is
  there once. A match with another of its author's before it, on whatever page that
  is, isn't sent.
- So if someone gets a new first match after a page was sent, it's missed, as any
  record that arrives before the position is, and nothing older of theirs is sent.
- Records by `did:null:null` ([02 §6](02-records.md#6-records-by-nobody)) are left
  out: nobody is no author.
- `limit` and `include` (§9) are of the records sent.
- `invalid`: any other value, with a sort by `meta.score`, or in a subscription
  (§10), where what's first changes.

## 6. Fields

A projection of paths to `1` or `0`:

- Record paths: all `1` or all `0`; mixed, overlapping (`body` and
  `body.title`) or `{"id": 0}` is `invalid`. `id` is always sent.
- `meta` paths take `1` only and add a `meta` member, never sent otherwise.
- Any body path works, indexed or not. Missing values and emptied
  objects/arrays are left out; a `null` `key` or `sig` is sent as it is.

`{"published": 1, "body.title": 1, "meta.uri": 1}` sends:

```json result
{ "id": "bafkreic4d3…6a", "published": "2026-12-06T22:33:20.123Z",
  "body": { "title": "Why Ankh" },
  "meta": { "uri": "ankh:did:key:uoCQVf6g…tppw/<article>/why-ankh" } }
```

**A projection isn't a record:** it can't be verified. Never store, forward
or publish one (relays refuse it). A whole record minus `meta` is the signed
record.

## 7. Accept

Records the client can't check ([02 §8](02-records.md#8-validation)), and keys it
can't encrypt to, aren't sent:

| Member | Lists | Record sent only if | Default |
| --- | --- | --- | --- |
| `did` | DID methods | `author`'s method listed | `["key"]` |
| `root` | Root key types ([05 §4](05-encoding.md#4-algorithms)) | `author`'s root listed | `["slhdsa-sha2-128s-pub"]` |
| `signing` | Signing key types | Signing key listed; records signed by a root ([03 §3.11](03-definitions.md#311-key)) exempt | `["falcon-512-pub"]` |
| `encryption` | Encryption key types | It isn't an `encryption-key` record ([06 §1](06-encryption.md#1-encryption-keys)), or its `publicKey`'s type is listed | `["mlkem-1024-pub"]` |
| `cid` | CID codec/hash ([05 §2](05-encoding.md#2-hashing)) | `id`, `kind`, `key` listed | `["raw/sha2-256"]` |

- **Defaults never change** in later versions.
- Unknown values and members are ignored; a member left empty passes nothing
  it governs. Known members are string arrays, else `invalid`.
- Applies to everything read, in subqueries and includes (§9) too.
- A record by `did:null:null` has nothing for `did`, `root` and `signing` to
  check, and passes them; `cid` applies to its `id` and `kind`.

## 8. Joins

`$in` and `$nin` may take a **subquery**:

```json subquery
{ "$from": <filter>, "$select": <field> }
```

The values of `$select` (member or body path, arrays flattened) from the
current versions matching `$from` form the set. Home feed minus mutes:

```json filter
{ "kind": "<post>",
  "author": {
    "$in":  { "$from": { "kind": "<follow>", "author": "did:key:uoCQVf6g…tppw" }, "$select": "body.subject" },
    "$nin": { "$from": { "kind": "<mute>",   "author": "did:key:uoCQVf6g…tppw" }, "$select": "body.subject" } } }
```

Slots and fields that name an identity compare with `author`; those that name a
record or an address, with `meta.uri`
([02 §5.2](02-records.md#52-referring-to-things)). A field may hold other URIs
too, which match nothing, but count towards the limits.

1. No `sort`, `limit` or `versions`. Matches current, undeleted, unexpired
   versions.
2. Sees only what this client could, with the query's `accept`.
3. May nest, within the limits in [10 §1.2](10-policy.md#12-limits).
4. Too many values: `unsupported`. **Never truncate.** The same subquery (of the
   same canonical form) counts once towards the limits, however often a query has it.
5. In a subscription, sets track arrivals, replacements, deletions and
   expirations; new values apply to later records only.

## 9. Includes

`include` sends, with a page, records that the page's lead to: here what
posts quote, the profiles of everyone who wrote any of it, and the keys that
signed it all.

```json query
{ "where": { "kind": "<post>" },
  "limit": 20,
  "include": [
    { "where": { "meta.uri": { "$in": { "$select": "body.quote" } } } },
    { "where": { "kind": "<profile>", "slot": "", "author": { "$in": { "$select": "author" } } } },
    { "where": { "kind": "<signing-key>", "slot": { "$in": { "$select": "key" } } } }
  ] }
```

```json page
{ "records": [{ "id": "bafkreiccc3…", … }, …],
  "included": [{ "id": "bafkreibbb2…44", … }, …],
  "next": "c2FtcGxl" }
```

Each **include** is an object:

| Member | Req. | Meaning |
| --- | --- | --- |
| `where` | yes | Filter, with one `$select` that has no `$from` |
| `versions`, `fields` | no | As in a query (§6), for what it finds |

- **`$select` without `$from`** is the values at that path in the page's
  records, and in those the includes before it found. It's read as a
  subquery's is (§8), from whole records, whatever `fields` says.
- It goes in one `$in`, at the top level of `where`. Other conditions, beside
  that `$in` too, and subqueries are as in any filter, and count towards the
  query's limits. `$text` is `invalid`.
- So order matters: with keys last, everything can be checked.
- Clients SHOULD include keys only on a first load, when they have none. A key
  record is some 9 KB compressed, against 1 for a post, and doesn't change but to be
  revoked.

**An include is a lookup**: each value finds at most one address, or one
record. Any other is `invalid`:

| `$in` on | `where` also has | Finds |
| --- | --- | --- |
| `id`, `meta.uri` | | what a record refers to |
| `author` | one `kind` and one `slot` | authors' profiles |
| `slot` | one `kind` and one `author` | what someone has published about each of the page's authors, in a kind whose slot is an identity |
| `body.<field>` | one `kind` and one `author`, and one of each other body field that the kind's slot is made `from` | someone's reactions to the page ([Reaction](../kinds/reaction.md)), whom of its authors they follow ([Follow](../kinds/follow.md)), or the standings they gave them in a place ([Standing](../kinds/standing.md)) |
| `slot` | one `kind`, whose slot is made `from` its `author` ([03 §3.2](03-definitions.md#32-slot)) | key records |

"One" is the value, a string, or `$eq` with it. The body fields hold one value each, not an array,
and the kind's slot is made `from` the one looked up, and from nothing else but `author` and those that
`where` has one of ([03 §3.2](03-definitions.md#32-slot)). A kind the relay doesn't know
finds nothing.

**The answer** has `included`, which may be `[]`:

- What each include found, in the order of `include`; for each, in a query's
  default order (§1).
- Each record once, and none that's in `records`.
- `limit`, `sort` and `next` are of `records` alone.
- A record that isn't there may not exist, or may not be this client's to
  see.

**Limits:** an include selects at most `maxQueryValues` values, and all of
them find at most `maxIncluded` records ([10 §1.2](10-policy.md#12-limits)).
For more, the relay sends a shorter page, with `next`. If a page of one record
is still too much, it sends what fits, with `"incomplete": true`.

**In a subscription** (§10):

- What's included for a record comes before it, as `included` events, each
  record once per stream. One may also come later as a `record`, if it
  matches.
- After that, a new record or version that an include would find, by a value
  selected earlier in the stream, is sent as `included`: an edited profile, a
  revoked key.
- A relay MAY end a stream, without `closed`, once it has more than
  `maxSubqueryValues` values and records to remember since `live`.

## 10. Subscriptions

A **subscription** is a query with `Accept: text/event-stream` (any method):
stored matches, `live`, then new matches. `Accept` decides (a stream only if
it names `text/event-stream` with `q` not `0`; `*/*` gets JSON). Errors are
JSON ([07 §1.6](07-relays.md#16-errors)). Otherwise `200`,
`text/event-stream`, `Cache-Control: no-store`, `Vary: Accept`, and
[Server-Sent Events](https://html.spec.whatwg.org/multipage/server-sent-events.html):

```stream
event: record
data: {"id":"bafkreiccc3…","author":"did:key:uoCQVf6g…tppw",…}

event: live
data: {}

: nothing new for a while
```

| Event | `data` | Meaning |
| --- | --- | --- |
| `record` | Record | A match, shaped by `fields` |
| `included` | Record | One that `include` finds (§9), shaped by its `fields` |
| `incomplete` | `{"id": …}` | The record that follows, with this id, has more to include than the relay's limits allow |
| `gone` | `{"id": …}` | A record that matched was deleted, or replaced by a version that doesn't match (§10.1) |
| `live` | `{}` | Stored records done |
| `closed` | Error | Relay ended it; don't reopen unchanged |

- Stored records first, in order, up to `limit` (`0` skips), and never fewer
  if more match, as a page may have. `after` is `invalid`.
- Then every stored or passing-through match `accept` allows: with
  `"current"`, each version that becomes current. `$text` live results are
  unsorted.
- After `live`, stored records are sent in the order of `meta.seq`,
  whatever the query's `sort`.
- Sorted by a relay's own field ([02 §4.8](02-records.md#48-a-relays-own)), only
  records that have a value as they're stored are sent after `live`, and nothing is
  sent when a value changes. To see a new order, ask again.
- One `data` line per message, and no `id` lines. Relays MUST send a `:`
  comment after 30 s idle, and SHOULD send `X-Accel-Buffering: no`.
- Ended without `closed`: reopen it. It starts over, and clients leave out the
  records they have. To miss nothing, go on from the last `meta.seq`, as below.
- `EventSource` can't send headers; call `close()` on `closed`.
- Over `maxSubscriptions`: `rate-limited`.
- They end with the connection. An app that isn't running hears of records by
  push notifications ([13](13-push.md)).

**To follow everything in the order it arrived**, open a subscription from
the last `meta.seq` read, with `meta.seq` in `fields`:

```json query
{ "where": { "kind": "<post>", "meta.seq": { "$gt": 1797271800000000 } },
  "sort": { "meta.seq": 1 }, "limit": 100, "fields": { "meta.seq": 1 } }
```

- If it sends `limit` records before `live`, or as many as `maxLimit`
  ([10 §1.2](10-policy.md#12-limits)), there may be more: open it again from
  the last.
- Otherwise nothing is missing, and it goes on with what arrives. Once it ends,
  open it again from the last.

How to define a kind that must be read whole and in order is in
[Storage and slots](../kinds/design.md#storage-and-slots).

### 10.1 Records that go

After `live`, `gone` says that something the client may be showing isn't there now:

```stream
event: gone
data: {"id":"bafkreiccc3…"}
```

- Relays SHOULD send it for each record that the query matched, once another
  record deletes it ([04 §5](04-versions.md#5-deletion)). They MAY leave it out where
  one deletes many, as when someone deletes all of theirs.
- With `"current"`, also for an address's version that matched, once a new version
  that doesn't match takes its place. One that does comes as a `record`, and is all
  that's sent.
- When a stolen key's actions are undone
  ([01 §8.1](01-keys.md#81-undoing-what-a-stolen-key-did)), it's sent for what is gone, as
  for what's deleted. What comes back, and a version that's current again, comes as a
  `record`.
- Only who could read the record is told (§12).
- It goes by the filter, not by what the stream sent, so clients leave out ids they
  don't know. Nothing is sent when a record expires, as its `expires` says when, or
  when a relay drops it by its rules.
- **It's the relay's word**, as nobody signed it. Clients SHOULD hide the record, but
  MUST NOT delete their own copy, or tell others that it's deleted, before they have
  the deletion. `{"meta.deletes": <what it names>}` finds it, and
  `{"meta.uri": <address>}` the new version.

## 11. Counts

`/count?q=<query>` takes a query as `/query` does, and may refuse
it the same way. It answers `{"count": 42}`.

- Joins allowed. `sort`, `limit`, `fields` or `include`: `invalid`. No pages.
- `distinct` counts people, as below.
- Counts what `accept` allows; never deleted or expired records.
- `"current"`: regular records plus addresses whose current version matches.
  `"all"`: every version. Follows and reactions are one address per author
  and target ([03 §3.2](03-definitions.md#32-slot)), so they count people.
- A relay MAY estimate, with `"approximate": true`.

**From several relays,** clients show the largest count, never the sum, as
relays hold the same records. It may be too low
([rationale](../docs/rationale.md#a-count-is-one-relays)).

- What's sent to someone's homes ([11 §3](11-homes.md#3-publishing)), such as
  follows of them and reactions to what they wrote, is best counted there.
- To know exactly, fetch the records, and count each address, or regular
  record's id, once.
- A count is a relay's word. It MUST NOT decide anything, such as a ranking, a
  payment or who gets in: a relay can say what it likes, and one person can have
  many identities.

**To count people, not records,** add `"distinct": "author"`. The count is then of
the authors of what matches, each once, but for `did:null:null`. Here, who posted
with an app on one day:

```json count-query
{ "where": { "kind": "<post>", "client": "ankh:did:key:uoCQVf6g…tppw/<app>/lantern",
             "updated": { "$gte": "2026-12-27T00:00:00.000Z", "$lt": "2026-12-28T00:00:00.000Z" } },
  "versions": "all", "distinct": "author" }
```

- Such counts can't be added up: whoever is in two days is in both. Ask for the
  month.
- `"all"` also finds those whose version of that day was replaced since, if the
  relay keeps it.

### 11.1 Splitting by time

With `split`, a count comes in ranges of time, each with a **fingerprint** of the
records in it. Whoever has the same records gets the same fingerprints, so two
relays can find where they differ without listing what they have
([07 §6](07-relays.md#6-syncing)):

```json count-query
{ "where": { "kind": "<post>" }, "split": 4 }
```

```json count
{
  "count": 10000,
  "ranges": [
    { "from": "2026-12-01T00:03:11.482Z", "count": 2500, "fingerprint": "bafkreia4x…" },
    { "from": "2026-12-08T15:20:45.107Z", "count": 2500, "fingerprint": "bafkreih7q…" },
    { "from": "2026-12-15T12:01:09.330Z", "count": 2500, "fingerprint": "bafkreik2m…" },
    { "from": "2026-12-22T02:44:51.918Z", "count": 2500, "fingerprint": "bafkreic7t…" }
  ]
}
```

`split` is the most ranges to send, from 2 to 256; anything else is `invalid`.
Only counts have it. The relay:

1. Takes every record the count counts, in order of `updated` (a regular
   record's `published`, §2.2), and of `id` as strings where that's the same.
2. Puts `count` ÷ `split` of them, rounded up, in each range, from the oldest
   on. Records with the same `updated` as a range's last are in it too, so no
   time is in two ranges. The last range has what's left.

| Member of a range | Meaning |
| --- | --- |
| `from` | The `updated` of its first record. It ends before the next one's `from` |
| `count` | How many records it has, at least 1 |
| `fingerprint` | A hash of their ids, in that order, as below |

To make a fingerprint:

1. Cut the range's ids into **pieces**: one ends after each id that ends in
   `aa`, about one in 256, and the last has what's left, if anything is.
2. Take the CID ([05 §2](05-encoding.md#2-hashing)) of the canonical form of
   each piece, an array of its ids.
3. The fingerprint is the CID of the canonical form of an array of those CIDs,
   in order, though there's only one.

So whoever keeps the CIDs of its pieces hashes again only those that changed
([rationale](../docs/rationale.md#relays-compare-by-ranges-of-time)).

- Nothing counted: `"ranges": []`.
- It MUST be exact: no `approximate`.
- `split` with `distinct`: `invalid`. An author may be in several ranges.
- What the filter can't find (§2.3) is in neither the counts nor the
  fingerprints.
- The first time, it takes reading the id and time of every match. Relays SHOULD
  have an index with both, and keep the pieces of what's asked for often. They
  MAY limit how often someone asks (`rate-limited`).

### 11.2 For each of several values

With `by`, a count also says how many match with each value of an `$in`. Here,
the reactions to each post on a page, in one request:

```json count-query
{ "where": { "kind": "<reaction>",
             "body.subject": { "$in": ["ankh:did:key:uoCQVf6g…tppw/bafkreiccc3…", "ankh:did:key:uoCQ1CJy…dKsw/bafkreibbb2…44"] } },
  "by": "body.subject" }
```

```json count
{ "count": 42, "by": [30, 12] }
```

- `by` names a path that `where` has, at its top level, a condition with `$in` on,
  and an array of values, not a subquery. Anything else is `invalid`, as it is
  with `split`.
- The answer's `by` has a number for each value, in the order of `$in`: what `count`
  would be with that value alone in it. With `distinct`, they're of authors.
- A record with several of the values is counted for each, but once in `count`.
- Values that nobody named, such as a day's most common topics, can't be asked for.

## 12. Readers

A kind's `readers` ([03 §3.7](03-definitions.md#37-readers)) list who may
read its records: everyone a record holds at the paths listed. Only a
record's **readers** may read it:

```json query
{ "where": { "kind": "<wrap>", "body.to": "did:key:uoCQ1CJy…dKsw" } }
```

authenticated ([09 §7](09-authentication.md#7-relays)) as
`did:key:uoCQ1CJy…dKsw`, finds the wraps sent to them
([Wrap](../kinds/wrap.md)).

- To anyone else they don't exist: queries, subscriptions, counts,
  subqueries (§8 rule 2), and publish answers' `current`
  ([07 §2](07-relays.md#2-publishing-records)) leave them out.
  Nor does anything else in an answer show that there is one: a page ends, and a
  query is refused, where it would be without them, and they change no other
  record's `meta.score`. Two things may still tell of one: a gap in `meta.seq`, and,
  to whoever may read an old version, that the current one isn't sent.
  Records of kinds with `publish` `pass` go only to subscriptions
  authenticated as a reader.
- **A filter matches them only if it names their kind**, with a top-level
  `kind` condition: the kind, or `$eq` or `$in` with it. So no other
  filter's answer depends on who asked.
- To name one that the relay knows only in a filter's `$and` or `$or` is `invalid`,
  as it would find none of them.
- Answers to filters that name such a kind depend on who asked
  ([07 §1.5](07-relays.md#15-caching)).
- If a query isn't authenticated, and any filter in it names a kind that the
  relay knows to have readers, the relay MUST answer `auth-required`. An empty
  answer would look like there was nothing to read. If the relay learns such a
  kind while a subscription that names it is open, it MUST end it, with `closed`
  and `auth-required`, unless it's authenticated.
- It hides records from the relay's other users, not from the relay, which
  sees who reads what. Deletions of them are public
  ([04 §5](04-versions.md#5-deletion)).

### 12.1 Unlisted records

A kind with `unlisted` ([03 §3.8](03-definitions.md#38-unlisted)) names a field
by which alone its records are found. A filter matches one only if it has, both
at its top level:

- a `kind` condition that names the kind, as for readers; and
- a condition on that field that names the record's value: the value itself, or
  `$eq` or `$in` with it.

```json query
{ "where": { "kind": "<room-record>", "body.locator": { "$in": ["Zk1x…", "p0Qa…"] } } }
```

- No other filter finds them: not `{"kind": "<room-record>"}`, nor one by `id`,
  a range, `$exists` or `$ne`. That goes for queries, subscriptions, counts,
  subqueries and includes alike.
- An `$in` that is a subquery (§8) names the values it finds. It finds only what
  whoever asks could read, so it tells them nothing new.
- As with readers, where a page ends, what is refused and other records'
  `meta.score` MUST NOT show that there is one, but for what §12 excepts.
- **It isn't an error.** What else a filter matches, it still matches, and what
  it leaves out isn't told, as that would show there is something.
- Reading them needs no authentication for its own sake. A relay that asks for
  it of every request (`auth.read`, [10 §1](10-policy.md#1-relay-information))
  asks for it here too.
- Relays SHOULD NOT log these values, and MUST NOT give them to anyone.

## 13. What relays index

What each kind's definition says ([03 §7](03-definitions.md#7-indexes)), every
envelope member but `sig` and `work`, `meta.uri` and `meta.deletes`. A
relay MUST support every mode (`exact`, `text`, `prefix`, `sort`). If a
record's definition has a mode it doesn't know, it takes the record, and its
answer ([07 §2](07-relays.md#2-publishing-records)) lists what it skips, by path:

```json published
{ "id": "bafkreiccc3…", "unindexed": { "body.title": ["prefix"] } }
```

A relay MAY refuse (`422 unsupported`, with a `message`) only queries beyond
[07 §5](07-relays.md#5-what-every-relay-supports) or over its limits
([10 §1.2](10-policy.md#12-limits)). It may return short pages with `next`
instead. It MUST NOT refuse a query for what makes its answer smaller: `accept`,
`fields`, or a range of `meta.bytes` at the top level.

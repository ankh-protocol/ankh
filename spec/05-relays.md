# 05 Relays

**TL;DR:** A relay is an HTTPS base URL. `POST` records, query with `GET`
(MongoDB-style filters, §2.2), and stream live results as Server-Sent Events.
JSON everywhere.

## 1. HTTP

### 1.1 Relay URLs

A **base URL** is `https`, with no user info, query, fragment or trailing
`/`. It may have a path (`https://example.com/ankh`). Write it in one form so
URLs compare as strings: lowercase scheme and host, no default port, path
normalized per [RFC 3986 §6.2.2](https://www.rfc-editor.org/rfc/rfc3986#section-6.2.2).
Relays MUST use HTTPS; clients MAY use `http` on loopback.

### 1.2 Endpoints

Paths append to the base URL. Relays MUST serve all of them; other paths are
the operator's.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/info` | Information document (§5) |
| `POST` | `/records` | Publish (§2.1) |
| `GET`, `POST` | `/query` | Query (§2.2), or stream (§2.5) |
| `GET`, `POST` | `/count` | Count (§2.6) |
| `GET` | `/kinds/<kind>` | Kind definitions (§6) |

A record by id or address is a query: `{"versions": "all", "where": {"id": <id>}}`
or `{"where": {"author": …, "kind": …, "slot": …}}`.

### 1.3 Requests and responses

Bodies are JSON ([01 §1](01-encoding.md#1-json-and-canonical-form)),
`application/json`, except streams (§2.5) and `/kinds/<kind>`'s exact bytes (§6).

- **Compression:** relays MUST support `gzip` and `zstd`, and MAY support
  others:
  - They compress responses over 1 KB, and streams, in one that the request's
    `Accept-Encoding` allows, flushing streams at `live` and after each later
    message.
  - They take request bodies in them. Clients SHOULD compress those. A body
    in another encoding gets `415`, with an `Accept-Encoding` that lists what
    the relay takes
    ([RFC 9110 §12.5.3](https://www.rfc-editor.org/rfc/rfc9110#section-12.5.3)).
- Relays MUST serve HTTP/2 or HTTP/3 at their base URL, or a proxy in front of
  them does. Over HTTP/1.1, browsers open about six connections to a host, so
  few subscriptions.
- **Size:** relays MUST accept request targets up to 8,000 bytes and headers
  up to 8 KB. Longer queries use `POST` (§2.2).
- Clients make one cacheable request per thing; relays SHOULD rate-limit by
  cost.

### 1.4 CORS

Relays MUST allow cross-origin requests to every endpoint
([CORS](https://fetch.spec.whatwg.org/#http-cors-protocol)):

- Every response, errors too: `Access-Control-Allow-Origin: *`,
  `Access-Control-Expose-Headers: Location, ETag, Retry-After, WWW-Authenticate, Accept-Encoding`.
- `OPTIONS` → `204` with `Access-Control-Allow-Origin: *`,
  `Access-Control-Allow-Methods: GET, POST`,
  `Access-Control-Allow-Headers: Authorization, Content-Type, Content-Encoding`,
  `Access-Control-Max-Age: 86400`.
- No cookies; auth is a header (§4). A `GET` without it needs no preflight.

### 1.5 Caching

Standard HTTP caching ([RFC 9111](https://www.rfc-editor.org/rfc/rfc9111));
freshness is the relay's choice.

- Query answers carry `Vary: Accept`; streams `Cache-Control: no-store`.
  Behind a cache that ignores `Vary`, don't let it cache queries.
- `/kinds/<kind>`: `public, max-age=29030400, immutable`, `ETag` = the kind.
- Answers that depend on who asked (spaces, [10 §6.4](10-spaces.md#64-caching);
  readers, §2.8) MUST NOT be marked for shared caches: no `public`, no
  `s-maxage`.

### 1.6 Errors

```json
{ "error": "key-missing", "message": "publish the key record first", "key": "bafkreig3y…3ekm" }
```

Clients act on `error`. `message` is optional.

| Code | Status | Meaning |
| --- | --- | --- |
| `invalid` | `400` | Malformed or invalid |
| `auth-required` | `401` | Authenticate, or auth refused (§4); sends `WWW-Authenticate: Ankh` |
| `blocked` | `403` | Author or client blocked |
| `restricted` | `403` | Identity or author not allowed |
| `key-revoked` | `403` | Key compromised, so nothing more is taken from it ([03 §5](03-keys.md#5-what-relays-and-clients-do)) |
| `key-expired` | `403` | Made after the key's `until` |
| `future` | `403` | Time >10 min ahead of the relay's clock (§2.1) |
| `challenge-required` | `403` | Meet one of `challenges` first (§4.1) |
| `refused` | `403` | None of the relay's rules takes the record (§5.1) |
| `key-missing` | `409` | No key record (§3); `key`: the record's `key` |
| `not-found` | `404` | No definition at this path (§6.1) |
| `space-missing` | `409` | Space unknown or hidden ([10 §6.1](10-spaces.md#61-publishing)); `space`: its address |
| `deleted` | `410` | Record deleted; or its address, or all its author's or a deleter's records, deleted after it was first published ([04 §6](04-records.md#6-deletion)) |
| `expired` | `410` | Expired ([04 §5](04-records.md#5-expiration)) |
| `too-large` | `413` | Over limits (§5.2), or a rule's `maxBytes` (§5.1) |
| `unsupported` | `422` | Query refused (§2.4); unsupported forms (§2.1); unsupported kind CID (§6) |
| `rate-limited` | `429` | Too many requests or subscriptions; see `Retry-After` |
| `error` | `500` | Relay failure; `503` + `Retry-After` if temporary |

HTTP's own errors (`405`, `415`…) use `invalid`. Treat unknown codes by
status.

## 2. Records and queries

### 2.1 Publishing records

`POST /records`, body the record and the definitions it's checked against
([04 §3](04-records.md#3-kinds)):

```json
{ "record": { "id": "bafkreiccc3…", "kind": "bafkreianoe5zg5wvqhhcsordonlxlofyphihhmwahjv3tz4wjhrpfsodvy", … },
  "definitions": [{ "name": "poll", "storage": "regular", "body": { "type": "object", "fields": { "question": { "type": "string", "max": 280 } } } }] }
```

`definitions` MUST hold, each once and in any order, the definitions of:

- the record's kind;
- the kind of every address the record names in a field with `deletes`
  ([04 §6](04-records.md#6-deletion)).

**Every request carries all of them**, those of the kinds
[04 §7](04-records.md#7-kinds-this-specification-defines) lists included. If
one is missing, a relay MUST refuse the request as `invalid`, even if it has
that definition, or the record. So a request that lacks one fails on every
relay, not only on those that don't know the kind.

- Also `invalid`: a definition the record doesn't need, one given twice, an
  invalid one ([04 §3.5](04-records.md#35-checking-a-definition)), or any
  other member.
- A relay finds which kind each is of by hashing its canonical form
  ([04 §3.1](04-records.md#31-kind-ids)). They needn't be sent in that form.
- A relay learns the kinds with the record. If it refuses the record, it MUST
  NOT learn them from it.
- Together they are at most `maxDefinitionBytes` in canonical form (§5.2), or
  `too-large`. A deletion that needs more is sent as several.

A relay MUST validate the record ([04 §2](04-records.md#2-validation)) before
storing or relaying it, copies from other relays included.

| Situation | Answer |
| --- | --- |
| Unsupported forms (hash, DID method, key algorithm) | `unsupported`, not `invalid` |
| Definitions missing or not needed (checked first) | `invalid` |
| No key record (records by `did:null:null` need none) | `key-missing` |
| Its kind says `publish` `refuse` ([04 §5](04-records.md#5-expiration)) | `invalid` |
| Key's `allow` doesn't match ([03 §1.1](03-keys.md#11-limited-keys)) | `invalid` |
| Key compromised / record made after the key's `until` | `key-revoked` / `key-expired` |
| Space checks fail | [10 §6.1](10-spaces.md#61-publishing) |
| Time >10 min in the future | `future` (taken once its time comes) |
| None of the relay's rules takes it / the author isn't let in / it's too large | `refused` / `restricted` / `too-large` (§5.1) |
| The author must meet a challenge | `challenge-required` (§4.1) |

**Records by nobody** ([04 §1.4](04-records.md#14-records-by-nobody)) have
no author to limit, so a relay limits the request instead:

- It SHOULD answer `auth-required` unless the request is authenticated
  (§4), and limits and challenges (§4.1) the identity it authenticates as,
  which may be one made for the relay (§4.2).
- It MUST NOT limit, grant or count `did:null:null` as one author: that
  would let one sender stop everyone's.

Then [04 §4.4](04-records.md#44-rules-for-storing-versions) applies. Stored:
`201`, `Location` = the query for its id (§2.2):

```http
HTTP/2 201
Location: https://relay.example.com/query?q=%7B%22versions%22%3A%22all%22%2C%22where%22%3A%7B%22id%22%3A%22bafkreiccc3…%22%7D%7D

{ "id": "bafkreiccc3…" }
```

| Member | Meaning |
| --- | --- |
| `id` | Always |
| `duplicate` | `true` if already held (status `200`; no `overwrote`/`current`) |
| `overwrote` | Previous current version, not named in `prev` |
| `current` | Current version, when this isn't it (kept as an old version) |
| `unindexed` | Indexes its kind asks for that the relay skips (§2.4) |

Kinds with `publish` `pass` ([04 §5](04-records.md#5-expiration)): validated,
sent to subscriptions, `202` with `id` and any `unindexed`, no `Location`.

A version is taken whatever its `prev` names, and
[04 §4.1](04-records.md#41-addresses) says which is current. On `overwrote`, a
client that cares publishes a merge whose `prev` names both. It can read the
one it overwrote for at least 7 days
([04 §4.4](04-records.md#44-rules-for-storing-versions)).

### 2.2 Queries

`GET /query?q=<query>`. **One URL per query.** Any other form is `400 invalid`:

- `q` is the canonical form ([01 §1](01-encoding.md#1-json-and-canonical-form)).
- Percent-encode every UTF-8 byte except `A`–`Z` `a`–`z` `0`–`9` `-` `.` `_`
  `~` as uppercase `%XX` (Python's `quote(s, safe="")`). Space is `%20`.
  `encodeURIComponent` and `curl` need fixing up.
- `q` first, then optional `after`. Nothing else.

The [test vectors](../ref/vectors/) have valid and invalid URLs.

Over 8,000 bytes (§1.3): `POST` the query as the body, any JSON form. A relay
MUST take shorter ones too, but no cache answers them.

Answer, or an error (§1.6):

```json
{ "records": [{ "id": "bafkreiccc3…", … }, { "id": "bafkreibbb2…44", … }], "next": "c2FtcGxl" }
```

| Member | Req. | Meaning |
| --- | --- | --- |
| `where` | yes | Filter (below); `{}` matches all |
| `sort` | no | One of `published`, `updated`, `meta.seq`, a `sort`-indexed body path ([04 §3.4](04-records.md#34-indexes)), or `meta.score` with `$text`; `1` or `-1`. Default `{"published": -1}`, or `{"updated": -1}` with `versions: "all"` |
| `limit` | no | Capped at `maxLimit`; default `defaultLimit` (§5.2) |
| `versions` | no | `"current"` (default) or `"all"` |
| `fields` | no | Projection (Fields) |
| `accept` | no | Checkable forms (Accept) |
| `include` | no | Records to send with the page's (§2.9) |

Other members, or other `sort` fields, are `invalid`.

**Accept.** Records the client can't check aren't sent
([04 §2](04-records.md#2-validation)):

| Member | Lists | Record sent only if | Default |
| --- | --- | --- | --- |
| `did` | DID methods | `author`'s and `space` owner's method listed | `["key"]` |
| `root` | Root key types ([01 §4](01-encoding.md#4-algorithms)) | `author`'s and `space` owner's root listed | `["slhdsa-sha2-128s-pub"]` |
| `alg` | Signing key types | Signing key listed; key records exempt | `["falcon-512-pub"]` |
| `cid` | CID codec/hash ([01 §2](01-encoding.md#2-hashing)) | `id`, `kind`, `key`, each `prev`, `space`'s kind listed | `["raw/sha2-256"]` |

- **Defaults never change** in later versions.
- Unknown values and members are ignored; a member left empty passes nothing
  it governs. Known members are string arrays, else `invalid`.
- Applies to everything read, in subqueries and includes (§2.9) too.
- A record by `did:null:null` has nothing for `did`, `root` and `alg` to
  check, and passes them; `cid` applies to its `id` and `kind`.

**Paths.** `author`, `body.a.b`, `meta.x`. Paths through arrays of objects
reach each element. `<post>` means the kind named `post`.

**Meta.** A virtual member (no record has one), usable in conditions,
`$select` and `fields`. Unsigned, so a key's `allow` can't use it, but for
`meta.deletes`, which the record and its definition fix.

| Path | Type | Value | Given by |
| --- | --- | --- | --- |
| `meta.address` | string | `ankh:` URI of the address ([01 §8](01-encoding.md#8-uris)); absent if regular | all |
| `meta.uri` | string | `ankh:` URI of the record: its address, or if regular, `ankh:<identity>/<id>` ([01 §8](01-encoding.md#8-uris)) | all |
| `meta.bytes` | integer | Canonical size, `sig` included | all |
| `meta.deletes` | array of strings | The ids, then the addresses, then the identities, it names in fields with `deletes` ([04 §6](04-records.md#6-deletion)), each once; absent if none | all |
| `meta.seq` | integer | Its place in the order this relay stored records (Arrival) | all |
| `meta.received` | timestamp | This relay's clock when it stored it | all |
| `meta.work` | integer | Work ([04 §1.3](04-records.md#13-proof-of-work)) | all |
| `meta.score` | integer | `$text` relevance, relay's scale; `sort` and `fields` only | all, with `$text` |

Relays may add their own (named per [04 §1.1](04-records.md#11-the-body),
listed in §5). Unknown `meta` paths are `unsupported`. Records have no size
limit ([01 §9](01-encoding.md#9-limits)): clients bound size with
`{"meta.bytes": {"$lte": 4096}}`.

**Arrival.** `meta.seq` numbers the records a relay stores, in one order for
everyone who asks:

- Once a relay has served a record, every record it stores later MUST get a
  higher number, whichever of its servers takes it.
- A number is given once: never to another record, though the first is gone or
  the relay was restored from a backup. The clock in microseconds, or one more
  than the last number if the clock isn't past that, does this.
- Gaps mean nothing.

So a client that has read up to some `meta.seq` finds what came since with
`$gt`, and never has to look back (§2.5). What was stored before can still
become readable later: to a new member of a space, say.

`meta.received` is for people to read, and isn't an order: clocks are set back.
Neither changes while the relay holds the record, and neither compares across
relays.

**Matching.** Members are ANDed. A scalar means equality; an object applies
operators. This section, not MongoDB, defines the semantics.

| Operator | Field… |
| --- | --- |
| `$eq` / `$ne` | equals / doesn't, or absent |
| `$in` / `$nin` | equals any / none (or absent) of an array or subquery (§2.3) |
| `$all` | is an array with every value |
| `$gt` `$gte` `$lt` `$lte` | compares |
| `$exists` | present (`true`) / absent (`false`) |
| `$elemMatch` | array with one element matching the filter |
| `$not` | doesn't match the operators |
| `$prefix` | has a word starting with the text |

`$and`, `$or`, `$nor` take arrays of filters, at top level and in
`$elemMatch`. A condition on an array matches if any element does, but range
bounds in **one** condition must hold for one value: against `[5, 25]`,
`{"$gte": 10, "$lte": 20}` fails, two conditions in `$and` match. Use
`$elemMatch` for several fields of one object.

Example, follows at any work and strangers with 20 bits:

```json
{ "where": { "kind": "<post>", "$or": [
    { "author": { "$in": { "$from": { "kind": "<follow>", "author": "did:key:uoCQVf6g…tppw" }, "$select": "slot" } } },
    { "meta.work": { "$gte": 20 } } ] } }
```

**Unindexed paths.** A body-path condition is decided only where the kind
indexes the path (`prefix` for `$prefix`, `exact` otherwise,
[04 §3.4](04-records.md#34-indexes)); elsewhere it's **unknown**, like SQL
`NULL` (three-valued `$and`, `$or`, `$not`, `$nor`). A record matches only
when the filter is true, so neither `{"body.topics": "x"}` nor its `$ne`
matches unindexed kinds. In `$elemMatch` the joined path must be indexed.
Sorts include only records indexed `sort` with a value; integers before
strings.

**Full text.** `$text` searches all `text`-indexed paths. Top level of
`where` only, once, not in subqueries:

```json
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

**Rules.**

- Operands are strings, integers, booleans; never arrays or objects.
- Ranges compare same types only: integers by value, strings by code point.
  Timestamps ([01 §7](01-encoding.md#7-timestamps)) are strings.
- `published`, `updated`, `expires` against non-timestamps: `invalid`.
- A regular record's `updated` is its `published`.
- A `null` member is absent: `{"key": {"$exists": false}}` finds records by
  `did:null:null` ([04 §1.4](04-records.md#14-records-by-nobody)).
- `$all` on single-valued members (`id`, `author`, `kind`, `slot`…): `invalid`.
- Unsupported: `$regex`, `$where`, `$expr`, `$size`, `$type`, aggregation.

**Spaces.** Records in a space ([10](10-spaces.md)) match only a filter with
a top-level `space` condition: an address, `$eq`/`$in` of addresses, or
`$exists: true`. Otherwise only public records match, in `where`, `$from`
and a key's `allow` ([03 §1.1](03-keys.md#11-limited-keys)). Results are
limited to readable spaces ([10 §6.2](10-spaces.md#62-reading)).

**Readers.** Records of a kind with `readers` match only a filter with a
top-level `kind` condition naming it, and only for their readers (§2.8).

**Versions.** `"current"` returns an address's current version
([04 §4.1](04-records.md#41-addresses)) only if it matches; older ones aren't
substituted. Versions keep their address's `published`
([04 §4.5](04-records.md#45-order)). `"all"` returns every version (history).
Relays MUST NOT return deleted or expired records.

**Paging.** If more match, the answer has `next`; repeat with `after`:

```
GET  /query?q=<query>&after=<cursor>
POST /query?after=<cursor>
```

- Ties sort by `id` as strings, in the sort's direction, on every relay.
- No `next` means the end. Short or empty pages may still have `next`.
- Cursors are opaque, URL-unreserved, valid for their query only. Relays MUST
  make them a position (sort value and `id`), not an offset.
- Records arriving before the position are missed; streams (§2.5) miss nothing.

**Fields.** A projection of paths to `1` or `0`:

- Record paths: all `1` or all `0`; mixed, overlapping (`body` and
  `body.title`) or `{"id": 0}` is `invalid`. `id` is always sent.
- `meta` paths take `1` only and add a `meta` member, never sent otherwise.
- Any body path works, indexed or not. Missing values and emptied
  objects/arrays are left out; a `null` `key` or `sig` is sent as it is.

`{"published": 1, "body.title": 1, "meta.address": 1}` sends:

```json
{ "id": "bafkreic4d3…6a", "published": "2026-12-06T22:33:20.123Z",
  "body": { "title": "Why Ankh" },
  "meta": { "address": "ankh:did:key:uoCQVf6g…tppw/<article>/why-ankh" } }
```

**A projection isn't a record:** it can't be verified. Never store, forward
or publish one (relays refuse it). A whole record minus `meta` is the signed
record.

### 2.3 Joins

`$in` and `$nin` may take a **subquery**:

```json
{ "$from": <filter>, "$select": <field> }
```

The values of `$select` (member or body path, arrays flattened) from the
current versions matching `$from` form the set. Home feed minus mutes:

```json
{ "kind": "<post>",
  "author": {
    "$in":  { "$from": { "kind": "<follow>", "author": "did:key:uoCQVf6g…tppw" }, "$select": "slot" },
    "$nin": { "$from": { "kind": "<mute>",   "author": "did:key:uoCQVf6g…tppw" }, "$select": "slot" } } }
```

Slots hold identities as `author` does ([04 §1.2](04-records.md#12-references)),
or addresses, which compare with `meta.address`; fields that refer to
records hold their URIs, which compare with `meta.uri`
([04 §4.3](04-records.md#43-references-to-records)).

1. No `sort`, `limit` or `versions`. Matches current, undeleted, unexpired
   versions.
2. Sees only what this client could, with the query's `accept`.
3. May nest, within the limits in §5.2.
4. Too many values: `unsupported`. **Never truncate.**
5. In a subscription, sets track arrivals, replacements and deletions; new
   values apply to later records only.

### 2.4 What relays index

What each kind's definition says ([04 §3.4](04-records.md#34-indexes)), every
envelope member but `sig` and `nonce`, `meta.address`, `meta.uri` and
`meta.deletes`. A
relay MUST support every mode (`exact`, `text`, `prefix`, `sort`). If a
record's definition has a mode it doesn't know, it takes the record, and its
answer (§2.1) lists what it skips, by path:

```json
{ "id": "bafkreiccc3…", "unindexed": { "body.title": ["prefix"] } }
```

A relay MAY refuse (`422 unsupported`, with a `message`) only queries beyond
§7 or over its limits (§5.2). It may return short pages with
`next` instead. It MUST always apply `accept`, top-level `meta.bytes` ranges
and `fields`.

### 2.5 Subscriptions

A **subscription** is a query with `Accept: text/event-stream` (any method):
stored matches, `live`, then new matches. `Accept` decides (a stream only if
it names `text/event-stream` with `q` not `0`; `*/*` gets JSON). Errors are
JSON (§1.6). Otherwise `200`, `text/event-stream`, `Cache-Control: no-store`,
`Vary: Accept`, and [Server-Sent Events](https://html.spec.whatwg.org/multipage/server-sent-events.html):

```
event: record
id: 8f2k1
data: {"id":"bafkreiccc3…","author":"did:key:uoCQVf6g…tppw",…}

event: live
data: {}

: nothing new for a while
```

| Event | `data` | Meaning |
| --- | --- | --- |
| `record` | Record | A match, shaped by `fields` |
| `included` | Record | One that `include` finds (§2.9), shaped by its `fields` |
| `incomplete` | `{"id": …}` | The record that follows, with this id, has more to include than the relay's limits allow |
| `live` | `{}` | Stored records done |
| `closed` | Error | Relay ended it; don't reopen unchanged |

- Stored records first, in order, up to `limit` (`0` skips), and never fewer
  if more match, as a page may have. `after` is `invalid`.
- Then every stored or passing-through match `accept` allows: with
  `"current"`, each version that becomes current. `$text` live results are
  unsorted.
- After `live`, stored records are sent in the order of `meta.seq`,
  whatever the query's `sort`.
- One `data` line per message, and no `id` lines. Relays MUST send a `:`
  comment after 30 s idle, and SHOULD send `X-Accel-Buffering: no`.
- Ended without `closed`: reopen it. It starts over, and clients leave out the
  records they have. To miss nothing, go on from the last `meta.seq` (below).
- `EventSource` can't send headers; call `close()` on `closed`.
- Over `maxSubscriptions`: `rate-limited`.

**To follow everything in the order it arrived**, open a subscription from
the last `meta.seq` read, with `meta.seq` in `fields`:

```json
{ "where": { "kind": "<post>", "meta.seq": { "$gt": 1797271800000000 } },
  "sort": { "meta.seq": 1 }, "limit": 100, "fields": { "meta.seq": 1 } }
```

- If it sends `limit` records before `live`, or as many as `maxLimit` (§5.2),
  there may be more: open it again from the last.
- Otherwise nothing is missing, and it goes on with what arrives. Once it ends,
  open it again from the last.

How to define a kind that must be read whole and in order is in
[08 §4](08-conventions.md#4-storage-references-and-slots).

### 2.6 Counts

`/count?q=<query>` takes a query as `/query` does, and may refuse it the same
way. It answers `{"count": 42}`.

- Joins allowed. `sort`, `limit`, `fields` or `include`: `invalid`. No pages.
- Counts what `accept` allows; never deleted or expired records.
- `"current"`: regular records plus addresses whose current version matches.
  `"all"`: every version. Follows and reactions are one address per author
  and target ([04 §3.2](04-records.md#32-definitions)), so they count people.
- A relay MAY estimate, with `"approximate": true`.
- Don't add counts across relays: merge them (§2.7), or show the largest.

### 2.7 Merging counts across relays

Every `"current"` count carries **HyperLogLog** registers that merge without
double-counting:

```json
{ "count": 2044, "hll": "BwUFBggGBQUIBgcHBwcGCQ0ICwYFCQYHBwsHCQYGBgsH…" }
```

256 one-byte registers start at `0`. For each counted item:

```
h = SHA-256(C(query) ‖ item)
```

- `C(query)`: the count query's canonical form
  ([01 §1](01-encoding.md#1-json-and-canonical-form)). `item`: the address's
  `ankh:` URI ([01 §8](01-encoding.md#8-uris)), or a regular record's id.
  Both UTF-8.
- `h[0]` picks the register; the value is the leading zero bits of `h[1..31]`
  plus one. Keep the max.
- `hll` is the registers in order, base64url
  ([01 §3](01-encoding.md#3-binary-values)), 342 characters.
- **Merge** by taking each register's max across relays. Records fetched
  elsewhere are one more count, with registers of their own.
- No registers with `"all"`.

With `m = 256` registers `M[0]`…`M[255]`, `V` of them zero:

```
α = 0.7213 / (1 + 1.079 / m)
E = α · m² / Σ 2^(−M[j])
estimate = round(m · ln(m / V))   if E ≤ 2.5 · m and V > 0
           round(E)               otherwise
```

Error ≈ 6.5%. The merged count is the estimate, kept within what the relays
counted:

```
merged = min(max(estimate, the largest count), the sum of the counts)
```

- Clients MUST keep it so. Authors choose their slots and ids, so they can
  find a few whose hashes make the registers estimate millions
  ([rationale](../docs/rationale.md#merged-counts-stay-within-what-was-counted)).
- If a count is `approximate`, so are these bounds.
- A merged count is for people to see. It MUST NOT decide anything, such as a
  ranking, a payment or who gets in: a relay can say what it likes, and one
  person can have many identities.

See the [test vectors](../ref/vectors/).

### 2.8 Readers

A kind's `readers` ([04 §3.2](04-records.md#32-definitions)) list who may
read its records: everyone a record holds at the paths listed. Only a
record's **readers** may read it:

```json
{ "where": { "kind": "<wrap>", "body.to": "did:key:uoCQ1CJy…dKsw" } }
```

authenticated (§4) as `did:key:uoCQ1CJy…dKsw`, finds the wraps sent to
them ([06 §3](06-encryption.md#3-wraps)).

- To anyone else they don't exist: queries, subscriptions, counts,
  HyperLogLog registers, subqueries (§2.3 rule 2), and publish answers'
  `overwrote` and `current` (§2.1) leave them out. Records of kinds with
  `publish` `pass` go only to subscriptions authenticated as a reader.
- **A filter matches them only if it names their kind**, with a top-level
  `kind` condition: the kind, or `$eq` or `$in` with it. So no other
  filter's answer depends on who asked.
- Answers to filters that name such a kind depend on who asked (§1.5).
- If a query isn't authenticated, and any filter in it names a kind that the
  relay knows to have readers, the relay MUST answer `auth-required`. An empty
  answer would look like there was nothing to read.
- It hides records from the relay's other users, not from the relay, which
  sees who reads what. Deletions of them are public
  ([04 §6](04-records.md#6-deletion)).

### 2.9 Includes

`include` sends, with a page, records that the page's lead to: here what
posts quote, the profiles of everyone who wrote any of it, and the keys that
signed it all.

```json
{ "where": { "kind": "<post>" },
  "limit": 20,
  "include": [
    { "where": { "meta.uri": { "$in": { "$select": "body.quote" } } } },
    { "where": { "kind": "<profile>", "slot": "", "author": { "$in": { "$select": "author" } } } },
    { "where": { "kind": "<key>", "slot": { "$in": { "$select": "key" } } } }
  ] }
```

```json
{ "records": [{ "id": "bafkreiccc3…", … }, …],
  "included": [{ "id": "bafkreibbb2…44", … }, …],
  "next": "c2FtcGxl" }
```

Each **include** is an object:

| Member | Req. | Meaning |
| --- | --- | --- |
| `where` | yes | Filter, with one `$select` that has no `$from` |
| `versions`, `fields` | no | As in a query (§2.2), for what it finds |

- **`$select` without `$from`** is the values at that path in the page's
  records, and in those the includes before it found. It's read as a
  subquery's is (§2.3), from whole records, whatever `fields` says.
- It goes in one `$in`, at the top level of `where`. Other conditions, beside
  that `$in` too, and subqueries are as in any filter, and count towards the
  query's limits. `$text` is `invalid`.
- So order matters: with keys last, everything can be checked.

**An include is a lookup**: each value finds at most one address, or one
record. Any other is `invalid`:

| `$in` on | `where` also has | Finds |
| --- | --- | --- |
| `id`, `meta.uri`, `meta.address` | | what a record refers to |
| `author` | one `kind` and one `slot` | authors' profiles |
| `slot` | one `kind` and one `author` | whom of the page's authors someone follows |
| `body.<field>` | one `kind` and one `author` | someone's reactions to the page ([13 §4](13-social.md#4-reactions)) |
| `slot` | one `kind`, whose slot is made `from` its `author` ([04 §3.2](04-records.md#32-definitions)) | key records |

"One" is the value, or `$eq` with it. With `author`, `slot` or a body field,
`space` is one address, or absent. The body field holds one value, not an array,
and the kind's slot is made `from` it, and from nothing else but `author` or
`space` ([04 §3.2](04-records.md#32-definitions)). A kind the relay doesn't know
finds nothing.

**The answer** has `included`, which may be `[]`:

- What each include found, in the order of `include`; for each, in a query's
  default order (§2.2).
- Each record once, and none that's in `records`.
- `limit`, `sort` and `next` are of `records` alone.
- A record that isn't there may not exist, or may not be this client's to
  see.

**Limits:** an include selects at most `maxQueryValues` values, and all of
them find at most `maxIncluded` records (§5.2). For more, the relay sends a
shorter page, with `next`. If a page of one record is still too much, it
sends what fits, with `"incomplete": true`.

**In a subscription** (§2.5):

- What's included for a record comes before it, as `included` events, each
  record once per stream. One may also come later as a `record`, if it
  matches.
- After that, a new record or version that an include would find, by a value
  selected earlier in the stream, is sent as `included`: an edited profile, a
  revoked key.
- A relay MAY end a stream, without `closed`, once it has more than
  `maxSubqueryValues` values and records to remember since `live`.

## 3. Keys

A record's `key` is the slot of its key record
([03 §1](03-keys.md#1-the-key-record)), which only its author can have a key
record at. Its current version is all that checking a record takes
([03 §3](03-keys.md#3-a-keys-state)):

```json
{ "where": { "kind": "<key>", "slot": "bafkreig3y…3ekm" } }
```

| To get the key records | `where` has |
| --- | --- |
| Of many records, whoever wrote them | `"slot": {"$in": [<each one's key>, …]}` |
| Of all an identity's keys | `"author"`, and no `slot` |

Answers have key records only if asked: a client gets those it lacks.

- Key records are ~12 KB ([Sizes](../docs/rationale.md#sizes)) and seldom
  change, so clients SHOULD keep them.
- `include` (§2.9) gets them with a page. Use it when lacking most of a
  page's keys, as on a first load: it sends those the client has too.
- Asked for one key at a time, answers are shared by everyone's caches. One
  query for several is a single request, but few others ask for the same
  ones.
- A subscription (§2.5) to the slots of the keys a client keeps brings their
  new versions, revocations among them.
- With a feed joined from follows (§2.3), the same subquery on `author` gets
  their key records, or profiles, at the same time as the feed.

### 3.1 What relays do with key records

- MUST refuse deletions of key records ([04 §6](04-records.md#6-deletion)).
- MUST take key records without authentication: a request can only be
  authenticated once they're there. They may still challenge them (§4.1).
- MUST keep the key records of every identity whose records they keep;
  others they MAY drop (§4.2).
- MUST keep an identity's `homes` record as long as its key records
  ([14 §2](14-homes.md#2-finding-them)), and drop them together.
- Unknown key: `409 key-missing`; the client publishes the key record and
  retries. A relay MAY fetch it itself.

## 4. Authentication

A request may carry an `auth` token
([12](12-http-auth.md)), whose `url` is the relay's base URL (§1.1):

```http
Authorization: Ankh eyJhdXRob3Ii….l3Vh…
```

- The relay checks it as any service does
  ([12 §3](12-http-auth.md#3-what-a-service-checks)), and treats the request
  as from its `author`. It looks for the key among its own records.
- It MUST NOT ask for tokens bound to one request
  ([12 §4](12-http-auth.md#4-one-request)), but checks those that are.
- It decides space access ([10 §6](10-spaces.md#6-what-relays-do)).
- Its work ([04 §1.3](04-records.md#13-proof-of-work)) is the request's.

Refusals are as in §1.6, with `WWW-Authenticate: Ankh` on a `401` and no
parameters: a client knows the relay's URL, and publishes its key record
there.

| Situation | Answer |
| --- | --- |
| No `Authorization` | Anonymous |
| Auth needed, or checks fail | `401 auth-required` |
| No key record for it | `key-missing` |
| Identity not let in (§5) | `403 restricted` |
| Identity must meet a challenge | `403 challenge-required` (§4.1) |

Subscriptions are authenticated at opening. A relay MUST end one with
`closed` and `auth-required` when its token expires.

### 4.1 Challenges

A relay MAY refuse any request until an identity meets a **challenge**: the
record's `author` when publishing, otherwise, and for a record by
`did:null:null`, the auth record's. A request
without auth that would be challenged gets `auth-required` first.

```json
{
  "error": "challenge-required",
  "challenges": [
    { "type": "work", "id": "bafkreiccc3…", "bits": 22 },
    { "type": "url", "url": "https://relay.example.com/challenges/9f3kq2…", "expires": "2026-12-14T18:10:00.000Z",
      "description": "1,000 requests",
      "payment": ["monero:8BxyzQ…?tx_amount=0.002", "lightning:lnbc5u1p…"] }
  ]
}
```

Meeting any one will do. Clients MUST ignore types, and members, that they don't
know.

| Type | Members | Met by |
| --- | --- | --- |
| `work` | `id`, the record short of work: the one published, or the auth record; `bits` | Sending the request again with that record remade to `bits` of work ([04 §1.3](04-records.md#13-proof-of-work)) |
| `url` | `url`; `expires`; optional `description`, what meeting it gives, for people; optional `payment` (below) | Doing what the page asks (a captcha, a payment, an invite code, the relay's rules), then sending again |

A `url` challenge:

- Is made for one identity; its URL is unguessable. Whoever finishes the
  page does so for that identity.
- Is a page for `Accept: text/html`. For `application/json` it answers
  `{"status": "pending"}`, `"done"` or `"expired"`, with no auth,
  `Cache-Control: no-store`, `Vary: Accept` and CORS (§1.4).
- Is polled by the client while the page is open, or a payment it made is
  pending: every 2 s, or as `Retry-After` says. On `done`, send again; on `expired` or after
  `expires`, send again for a new challenge.

**`payment`** lets a client pay without the page. It lists URIs in the forms of
[13 §7](13-social.md#7-payment-methods), each made for this challenge alone and
with the amount in it. Paying any one meets the challenge.

- The page offers the same payments, for clients that can't make them.
- A client uses only schemes it knows to be for payments. It MUST NOT pay
  without asking the user, unless it's within a budget they set for that relay.
- It MUST NOT pay a challenge twice. Until one it paid is `done`, it MUST NOT
  pay the relay another for that identity without asking the user.
- The relay repeats the same challenge to an identity until it's met or
  expires. Once it has seen a payment, it answers `pending` until it accepts
  it, and then `done`, even after `expires`. When to accept one is the relay's
  choice: as soon as it's seen, say, or once it's confirmed.
- A payment that comes after `expires` still counts.

What passing lets through, and for how long, is the relay's. When that ends
it challenges again.

- Subscriptions are challenged at opening. A relay MAY end one with `closed`
  and `challenge-required` when what let it through ends.
- Relays MUST NOT challenge these from an identity whose key records they
  hold: a key record that revokes a key
  ([03 §4](03-keys.md#4-changing-and-revoking-keys)), and records of kinds
  `deletion` and `homes`. Other kinds that delete ([04 §6](04-records.md#6-deletion)) may carry
  anything, so they are challenged as any record is.

### 4.2 Identities for one relay

Without an identity, or not wanting to use one, a client makes one for the
relay ([02 §1](02-identity.md#1-the-identity)) with one signing key, publishes
its key record and authenticates with it.

- Reuse it with that relay. One per relay keeps relays from linking them;
  each costs a root and a signed key record.
- A key record of an identity the relay doesn't know is where it SHOULD
  challenge hardest, and where it may limit by network address.
- A relay MAY drop the key records of an identity that has no other records
  there but `homes`, once unused, unless one revokes a key: whoever has the key could then
  publish an older version. The identity gets `key-missing` and publishes it
  again.

### 4.3 Work under load

`work` (§5, §5.1) is the least a relay asks. A `work` challenge may ask more: of an
identity, from an address, or under load. Clients learn it from the refusal.

- A relay MUST take work that meets any `bits` it asked of that identity for
  that kind in the last 10 minutes, so work done while the price rose isn't
  lost.
- It SHOULD change what it asks by at most 1 bit a minute.

Work refused costs little: each bit doubles the work, so 16 bits refused is
a sixteenth of the 20 then done.

## 5. Relay information

Every relay does all of §7. `GET /info` says what else it does, and what it
asks. All but `ankh` is optional: `{"ankh": 1}` is a relay that takes every
record, from anyone, for free.

```json
{
  "ankh": 1,
  "name": "Example Relay",
  "description": "A relay for examples.",
  "icon": "https://relay.example.com/icon.png",
  "operator": "did:key:uoCQVf6g…tppw",
  "contact": "mailto:relay@example.com",
  "terms": "https://relay.example.com/terms",
  "software": { "url": "https://example.com/relay", "version": "0.1.0" },
  "limits": { "maxLimit": 500, "maxSubscriptions": 50 },
  "auth": { "read": false, "work": 8, "challenges": ["work", "url"] },
  "publish": [
    { "where": { "kind": "<key>" }, "work": 16, "challenges": ["work", "url"] },
    { "where": { "kind": "<post>" }, "work": 16, "maxBytes": 8192, "history": "forever" },
    { "where": { "space": { "$exists": true } }, "authors": "restricted" },
    { "where": {}, "work": 8, "keep": 30 }
  ],
  "meta": {
    "lang": { "type": "string", "description": "The language of the record's text, as a BCP 47 tag, when the relay can tell" }
  },
  "features": { "https://example.com/translation": { "languages": ["en", "pt"] } }
}
```

| Member | Meaning | Absent |
| --- | --- | --- |
| `ankh` | The version of this specification it supports, and so every earlier one: all of §7. Now `1` | required |
| `name`, `description`, `icon` | For people. `icon` is an image's URL | |
| `operator` | The identity of who runs it | |
| `contact`, `terms` | URLs: how to reach them, and the relay's rules in words | |
| `software` | `url` and `version` of what it runs | |
| `limits` | §5.2 | the least §5.2 allows |
| `auth` | What it asks of requests (below) | nothing |
| `publish` | Which records it takes, and on what terms (§5.1) | every record |
| `meta` | The relay's own `meta` fields (§2.2): `type` (`integer`, `string`, `boolean`, `timestamp`) and `description` | none |
| `accept` | The forms it takes: `did`, `root`, `alg` and `cid` as in §2.2, `members` of a record ([04 §1](04-records.md#1-format)) and `indexModes` ([04 §3.4](04-records.md#34-indexes)). Each lists all of version 1's, and later ones. Others are `unsupported` | version 1's |
| `features` | What it does beyond its version, by name, each with an object of its own settings, which may be `{}` | none |

`auth` has:

| Member | Meaning | Absent |
| --- | --- | --- |
| `read` | Whether queries, streams and counts need authentication | `false` |
| `identities` | `"restricted"`: only those it lets in may authenticate, others get `restricted` | anyone |
| `work` | The least work an `auth` record needs (§4.3) | `0` |
| `challenges` | The types of challenge it may ask (§4.1) | `["work"]` with `work`, otherwise none |

- Clients MUST ignore members they don't know, at any depth.
- **A feature** is named by a later document with a name like a body field's
  ([04 §1.1](04-records.md#11-the-body)), or by anyone else with a URL that
  describes it. Nothing in §7 is one, so clients never check for that.
- It's the same for everyone who asks, and MUST NOT give away what a relay
  hides, such as a space ([10 §6.3](10-spaces.md#63-hiding)).
- It's for clients to know beforehand. The answer to a request is what
  counts: a relay may ask more or less of some (§4.3). A client that gets a
  refusal it didn't expect SHOULD fetch `/info` again.

### 5.1 Which records it takes

`publish` is an array of **rules**. A record goes by the first whose `where`
matches it, and by no other. If none does, the relay refuses it, as `refused`.

| Member | Meaning | Absent |
| --- | --- | --- |
| `where` | A filter on one record ([04 §3.3](04-records.md#33-types)) | required |
| `authors` | `"restricted"`: only from those it lets in, others get `restricted`. Of a record by nobody, who sends it (§2.1) | anyone |
| `work`, `challenges` | As in `auth`, of the record | none |
| `maxBytes` | The largest, as `meta.bytes`; over it, `too-large` | `maxRecordBytes` |
| `keep` | Days it keeps them after they arrive, at least, or `"forever"` | `"forever"` |
| `history` | Days it keeps old versions after they're replaced, at least, or `"forever"`: as long as their address | as [04 §4.4](04-records.md#44-rules-for-storing-versions) says |

- As anywhere, a filter that names no space matches only public records (§2.2).
  A relay that takes records in spaces has rules that name them.
- **Whatever its rules say**, a relay takes these from an identity whose key
  records it holds: records of kinds `deletion` and `homes`
  ([14 §2](14-homes.md#2-finding-them)), and key records that revoke a key.
- A relay that takes an author's records MUST take their key records.
- After `keep`, the relay may drop a record. That deletes nothing: it's taken
  again if someone publishes it. An address goes with all its versions, by the
  rule of its current one, counting from when the last of them arrived.
- `keep` never drops records that delete others, key records and `homes`
  (§3.1), or space and member records of a space it holds.
- Without `keep`, a relay drops no record for its age.

### 5.2 Limits

A relay's limits MUST be at least these, and are these if `limits` leaves them
out:

| Limit | Of | At least |
| --- | --- | --- |
| `maxRecordBytes` | A record, as `meta.bytes`; key records are ~12 KB ([03 §1](03-keys.md#1-the-key-record)) | 65,536 |
| `maxDefinitionBytes` | A request's definitions together (§2.1) | 65,536 |
| `defaultLimit` | Records sent without `limit` | 20 |
| `maxLimit` | Records sent, whatever `limit` | 100 |
| `maxSubscriptions` | Open subscriptions per client | 20 |
| `maxQueryBytes` | A query's body, before any `Content-Encoding`; over it, `too-large` | 4,194,304 |
| `maxConditions` | Operators in all of a query's filters: each that starts with `$`, but `$from` and `$select`, and each value compared by itself | 100 |
| `maxQueryValues` | Values per `$in`, `$nin`, `$all`, include | 1,000 |
| `maxSubqueryDepth` | Subqueries in one another (§2.3) | 2 |
| `maxSubqueries` | Subqueries per query | 4 |
| `maxSubqueryValues` | Values of all of a query's subqueries | 10,000 |
| `maxIncludes` | Includes per query (§2.9) | 8 |
| `maxIncluded` | Records they find for a page | 1,000 |

`{"kind": "<post>", "meta.bytes": {"$gt": 1, "$lt": 9}}` has three conditions.

## 6. Kinds

A kind is the CID of its definition's canonical form
([04 §3.1](04-records.md#31-kind-ids)). Relays check records against it
([04 §3.6](04-records.md#36-checking-a-record-against-its-kind)), MUST
ship with every kind these documents define
([04 §7](04-records.md#7-kinds-this-specification-defines)), and learn
others from the records published to them (§2.1).

### 6.1 Serving definitions

A relay MUST serve every kind it has, as the exact canonical UTF-8 bytes
([01 §1](01-encoding.md#1-json-and-canonical-form)):

```http
GET /ankh/kinds/bafkreighfywmsde5k5p6xnrh5kdxkv3w4e2gnhexfvqnenbojgn7i3bolm HTTP/1.1

HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: public, max-age=29030400, immutable
ETag: "bafkreighfywmsde5k5p6xnrh5kdxkv3w4e2gnhexfvqnenbojgn7i3bolm"

{"body":{…},"confirm":true,"deleters":[],"expires":"forbidden","name":"key",…}
```

- `If-None-Match` gets `304`.
- Unknown kind, or a path under one: `404 not-found`. Never fetched elsewhere
  to answer.
- A query string, or a malformed CID ([01 §2](01-encoding.md#2-hashing)):
  `invalid`.
- MUST keep the definitions a record came with while it holds the record:
  passing the record on takes them.

Anyone may fetch a definition from any relay or IPFS gateway
(`/ipfs/<kind>`) and check its hash. Relays don't learn the kinds of records
that are only sealed in others: a `kind-info` record may hold their definitions
([04 §7.1](04-records.md#71-kind-information)).

## 7. What every relay supports

A relay claiming `"ankh": 1` supports all of this, or MUST NOT claim it
([rationale](../docs/rationale.md#a-high-floor)):

- **HTTP:** the endpoints, HTTPS, HTTP/2, compression, CORS and caching (§1).
- **Records:** publishing (§2.1), kinds and their definitions (§6), key records
  (§3.1), records by nobody
  ([04 §1.4](04-records.md#14-records-by-nobody)), overwritten versions
  ([04 §4.4](04-records.md#44-rules-for-storing-versions)), expiration and
  deletion ([04 §5](04-records.md#5-expiration), [§6](04-records.md#6-deletion)).
- **Algorithms:** every DID method, type of key and type of CID that `accept`
  has by default (§2.2).
- **Queries:** every member, operator, index mode and `meta` path in §2.2 and
  §2.4, joins (§2.3), subscriptions (§2.5), counts with HyperLogLog (§2.6,
  §2.7) and includes (§2.9).
- **Access:** authentication (§4), readers (§2.8) and spaces
  ([10 §6](10-spaces.md#6-what-relays-do)).

Within its limits (§5.2) it MUST answer any such query (§2.4).

Not refusals: short pages, `rate-limited`, requiring auth, challenges, and
records its rules don't take (§5.1). Optional: own `meta` fields, features,
more encodings, higher limits, keeping old versions longer.

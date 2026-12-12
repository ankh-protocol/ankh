# 05 Relays

Ankh relays speak a WebSocket protocol modeled on
[NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md): JSON
arrays, the first element naming the message. Queries use MongoDB's filter
syntax (§2.2).

> **Moving to HTTP.** Relays are to speak HTTP, with compressed JSON, instead
> of WebSockets. The messages below will become requests and responses; see
> the [to-do list](../docs/todo.md#http-transport).

## 1. Messages

From client to relay:

| Message | Purpose |
| --- | --- |
| `["EVENT", <event>]` | Publish an event. |
| `["REQ", <sub id>, <query>]` | Subscribe to events (§2.2). |
| `["CLOSE", <sub id>]` | End a subscription. |
| `["AUTH", <event>]` | Authenticate (§4). |

From relay to client:

| Message | Purpose |
| --- | --- |
| `["EVENT", <sub id>, <event>]` | An event matching a subscription. |
| `["EOSE", <sub id>]` | End of stored events for a subscription. |
| `["CLOSED", <sub id>, <code>, <details>?]` | The relay ended or refused a subscription. |
| `["OK", <id>, <code>, <details>?]` | Result of `EVENT` or `AUTH`. The code says whether it succeeded. |
| `["AUTH", <challenge>]` | An authentication challenge. |
| `["NOTICE", <code>, <details>?]` | Informational notice or a failure without a usable request identifier. |

### 1.1 Response status and details

Ankh uses the status classes and meanings of
[HTTP Semantics, RFC 9110 §15](https://www.rfc-editor.org/rfc/rfc9110.html#section-15)
and [RFC 6585 §4](https://www.rfc-editor.org/rfc/rfc6585.html#section-4).
The wire code is an integer from 100 to 599. The code describes the Ankh
operation, not the underlying transport. In particular, a status on an open
subscription is not a second HTTP response.

`details`, when present, is an object. Its optional `message` string is for
people and MAY be localized or omitted. Clients MUST NOT parse it. For
operation results, clients use the status class when they do not recognize
the exact status. For example, an unrecognized 4xx remains a client error;
it is not success and does not imply a specific recovery action. A
`CLOSED` always ends the subscription, regardless of status. An unrecognized
`reason` falls back to the status alone. Unknown detail members are ignored.

| Status | Name | Typical Ankh use |
| --- | --- | --- |
| 200 | OK | Successful `AUTH`, an already-stored publish, a normal subscription end, or an informational `NOTICE`. |
| 201 | Created | A new event was stored. Optional `unindexed` (§2.4). |
| 400 | Bad Request | Malformed data or failed validation. |
| 401 | Unauthorized | Authenticate before trying again. |
| 403 | Forbidden | Relay policy, insufficient permission, or a signing key the relay cannot accept. |
| 409 | Conflict | The relay's current state prevents this publish; see `reason`. |
| 410 | Gone | This event cannot be accepted because it was deleted or expired. |
| 413 | Content Too Large | The request exceeds a byte-size limit. |
| 422 | Unprocessable Content | A validly encoded request exceeds a semantic limit, such as a query's subquery budget. |
| 429 | Too Many Requests | The relay rate-limited the request. |
| 500 | Internal Server Error | An unexpected relay failure prevented the operation. |
| 501 | Not Implemented | The relay does not implement a required feature, such as a query its indexes cannot serve. |
| 503 | Service Unavailable | The relay temporarily cannot process the request. |

Use the registered numeric `reason` for Ankh-specific cases below, not
another status code. The name is for documentation only.

| Status | Reason | Name | Further details |
| --- | --- | --- | --- |
| 409 | 1 | `HEAD_CONFLICT` | Required `heads`: IDs of the current event heads (§2.1). |
| 409 | 2 | `KEY_MISSING` | Required `key`: the signing key digest (§3). |
| 403 | 3 | `KEY_REVOKED` | The signing key was revoked ([03 §5](03-keys.md#5-what-relays-and-clients-do)). |
| 403 | 4 | `KEY_EXPIRED` | The signing key is past its `until` by the relay's clock ([03 §5](03-keys.md#5-what-relays-and-clients-do)). |
| 410 | 5 | `DELETED` | The event predates deletion of its address ([04 §8](04-events.md#8-deletion)). |
| 410 | 6 | `EXPIRED` | The event has expired ([04 §7](04-events.md#7-expiration)). |

A relay MUST NOT include details a client is not authorized to see. If
sending a conflict would reveal hidden heads, use an appropriate policy
failure instead. An HTTP binding MUST still obey HTTP rules (for example,
a real HTTP 401 requires an authentication challenge); this table does not
define how to map a subscription or authentication exchange to HTTP.

## 2. Events and queries

### 2.1 Publishing and conflicts

`["EVENT", <event>]` publishes an event. A relay MUST validate it
([04 §2](04-events.md#2-validation)) before storing or relaying it. If the
event is unresolved because the relay lacks its key event, it answers with
`KEY_MISSING` (§3). If the event's key is revoked or past its `until`, it
answers with `KEY_REVOKED` or `KEY_EXPIRED`
([03 §5](03-keys.md#5-what-relays-and-clients-do)).

A relay then applies the rules for storing versions
([04 §6.4](04-events.md#64-rules-for-storing-versions)). When the event can't
be stored because its address already has heads it doesn't replace (a first
version where one exists, or a `prev` that isn't a head), the relay answers
with `409` / `HEAD_CONFLICT` and the IDs of all current heads:

```json
["OK", "1220ccc3…", 409, { "reason": 1, "heads": ["1220bbb2…41"], "message": "Previous version is not a current head." }]
```

If the relay has no version at the address (the client is publishing an edit
whose earlier versions the relay never received), `heads` is empty and the
client publishes the earlier versions first.

The client fetches the head, merges its own change into it, and publishes a
new version with that head as `prev`. Publishing an event the relay already
has is not a conflict; the relay answers `200`.

### 2.2 Queries

`REQ` carries one query. `EOSE` and `CLOSE` work as in NIP-01.

```json
["REQ", "feed", {
  "where": { "kind": { "$in": ["note", "repost"] }, "author": { "$in": ["did:key:z4cyVf6g…tppm", "did:key:z4cyRCtS…nGP4"] } },
  "sort": { "published": -1 },
  "limit": 50
}]
```

| Member | Required | Meaning |
| --- | --- | --- |
| `where` | yes | Which events match: a filter in MongoDB's syntax, below. `{}` matches everything. |
| `sort` | no | One field and a direction, `1` (ascending) or `-1` (descending), or `{"score": -1}`, best matches first, with `$text`. The default is `{"published": -1}`, or `{"updated": -1}` with `versions: "all"`. |
| `limit` | no | At most this many stored events. |
| `versions` | no | `"heads"` (the default) or `"all"`. |

No other members are allowed.

**Fields.** A filter names an event's members by their names (`author`,
`kind`, `slot`, `published`…) and body fields by dotted paths from `body`
(`body.topics`, `body.image.width`). A path through an array of objects
reaches into each of them (`body.media.url`). A body path is found only in
events whose `index` names it ([04 §1.3](04-events.md#13-indexes)), as below.

**Matching.** A filter is an object. Its members are ANDed. A member whose
value is a string, integer or boolean matches events where the field equals
it; a member whose value is an object of operators applies them all:

| Operator | Matches when the field… |
| --- | --- |
| `$eq` | equals the value |
| `$ne` | doesn't equal the value, or is absent |
| `$in` | equals any of the values in an array, or of a subquery (§2.3) |
| `$nin` | equals none of them, or is absent |
| `$all` | is an array containing every one of the values |
| `$gt`, `$gte`, `$lt`, `$lte` | is greater or less than the value |
| `$exists` | is present (`true`) or absent (`false`) |
| `$elemMatch` | is an array with at least one element matching the filter given, so that several conditions hold for the same element |
| `$not` | doesn't match the operators given |
| `$prefix` | contains a word starting with the given text, for autocomplete |

At the top level of a filter, and inside `$elemMatch`, `$and`, `$or` and
`$nor` take arrays of filters.

As in MongoDB, when a field holds an array, a condition matches if any
element matches it, so `{"body.topics": "quantum"}` finds every event whose
`topics` include `quantum`, and `$all` asks for several at once:

```json
{ "kind": "article", "body.topics": { "$all": ["quantum", "nostr"] },
  "published": { "$gte": "2026-12-01T00:00:00.000Z" } }
```

Each condition finds its own element. Against `"scores": [5, 25]`,
`{"body.scores": {"$gte": 10, "$lte": 20}}` matches, because 25 is at least 10
and 5 is at most 20. To make one element meet both, use `$elemMatch`:
`{"body.scores": {"$elemMatch": {"$gte": 10, "$lte": 20}}}`.

**Unindexed paths.** A condition on a body path is decided only for events
that index the path in the mode it needs: `prefix` for `$prefix`, and `exact`
for every other operator ([04 §1.3](04-events.md#13-indexes)). For any other
event it is unknown, as SQL treats `NULL`: `$not` and `$nor` of an unknown are
unknown; `$and` is false if any part is false, and otherwise unknown if any
part is; `$or` is true if any part is true; and an event matches only when
the whole filter is true. So a note that doesn't index `topics` never matches
`{"body.topics": "quantum"}`, nor `{"body.topics": {"$ne": "quantum"}}`, and a
relay never has to look through events that don't index a path to answer a
condition on it. Conditions on paths inside `$elemMatch` need the path they
make, `body.media.url` for `{"body.media": {"$elemMatch": {"url": …}}}`, to be
indexed. Sorting on a body path considers only events that index it `exact`.

**Full text.** `$text` searches an event's text, as in MongoDB and NIP-50,
rather than one field: every path its `index` marks `text`
([04 §1.3](04-events.md#13-indexes)), together. It goes at the top level of
`where`, at most once, and not in a subquery:

```json
{ "where": { "kind": "article", "body.topics": "nostr", "$text": "post-quantum signatures" },
  "sort": { "score": -1 } }
```

An event matches when its text contains every word given. Case and how text
splits into words are up to the relay. `{"score": -1}` sorts the best matches
first: how well an event matches is the relay's judgment, as NIP-45 counts
are its claim, so relays may order the same results differently. Without
`$text`, `score` can't be sorted on.

Rules:

- Values compared are strings, integers and booleans. A filter can't match a
  whole array or object, so `$eq`, `$in` and the others don't take one.
- Ranges compare values of the same type: integers by value, strings in
  Unicode code point order. Timestamps ([01 §7](01-encoding.md#7-timestamps))
  are strings, so they compare as times. A range never matches a value of
  another type.
- A comparison of `published`, `updated` or `expires` with anything but a
  timestamp makes the query invalid.
- `$all` on a member with one value (`id`, `author`, `kind`, `slot`…) makes
  the query invalid: it could never match.
- Not supported: `$regex`, `$where`, `$expr`, `$size`, `$type`, and
  MongoDB's aggregation pipeline.

**Versions.** With `versions: "heads"`, the relay returns only the current
heads at each matching address. Because every version carries the address's
`published` ([04 §6.5](04-events.md#65-order)), editing an old post doesn't
bring it into a window on `published`. With `versions: "all"`, it returns every
version it has, which is how clients fetch edit history:

```json
["REQ", "h1", { "where": { "author": "did:key:z4cyRCtS…nGP4", "kind": "note",
                           "slot": "01kbx4m2qzc2v8d0h7w3n5r9tf" }, "versions": "all" }]
```

Relays MUST NOT return deleted or expired events.

### 2.3 Joins

`$in` and `$nin` may take a **subquery** instead of an array. MongoDB has
nothing like it (its joins are part of the aggregation pipeline), so this
operator is Ankh's own:

```json
{ "$from": <filter>, "$select": <field> }
```

The relay finds the current versions of the events matching `$from`, takes
the values of `$select` from each (a member name or a body path; array
values are flattened), and uses the set of them as `$in` or `$nin` would use
an array.

A home feed, without the client sending its follows, and without muted
accounts:

```json
{ "kind": "note",
  "author": {
    "$in":  { "$from": { "kind": "follow", "author": "did:key:z4cyVf6g…tppm" }, "$select": "slot" },
    "$nin": { "$from": { "kind": "mute",   "author": "did:key:z4cyVf6g…tppm" }, "$select": "slot" } } }
```

A follow's slot is the identity it follows, written as `author` is
([04 §1.2](04-events.md#12-references)), so the values compare directly. More
uses:

```json
{ "kind": "note",
  "author": { "$in": { "$from": { "kind": "approval", "author": "<a publication's bot>" }, "$select": "slot" } } }
```

```json
{ "kind": "profile",
  "author": { "$in": { "$from": { "kind": "reaction", "slot": "ankh://did:key:z4cyRCtS…nGP4/note/01kbx4m2qzc2v8d0h7w3n5r9tf" }, "$select": "author" } } }
```

Subqueries are for anything that depends on other events: feeds, mutes,
notifications, and moderation, such as a publication's allow list or the
reports of moderators it trusts.

Rules:

1. A subquery is only a set: it has no `sort`, `limit` or `versions`, and it
   matches current, undeleted, unexpired versions.
2. A subquery sees only what the relay would return to this client for the
   same filter.
3. Subqueries may contain subqueries. Each relay sets the deepest nesting, the
   number of subqueries in a query, and the number of values they may
   produce, and advertises them (§5). A suggested default depth of 2 covers
   "people followed by people I follow."
4. A subquery that produces more values than the relay allows makes it refuse
   the query with `422`. It never truncates the set: a truncated
   follow list would silently drop people from a feed.
5. While a subscription is open, the relay keeps each subquery's set up to
   date: an event that arrives, or is replaced or deleted, adds or removes
   the values it contributes. New values apply to events that arrive from
   then on; a client that wants the stored events they now match sends a new
   query.

### 2.4 What relays index

Relays index what each event's `index` says ([04 §1.3](04-events.md#13-indexes)),
and every member of the header but `sig` and `index`. Nobody has to guess what
a kind's fields hold: the author has said it.

- A relay MUST index the paths an event marks `exact`.
- A relay SHOULD index the paths marked `text` and `prefix`, and says in its
  information document which modes it supports (§5).
- When a relay accepts an event without indexing everything its `index`
  asks, because it doesn't support a mode or doesn't know it, it lists what
  it left out in the `OK`, in the shape of `index`:

  ```json
  ["OK", "1220bbb2…e1", 201, { "unindexed": { "title": "prefix" } }]
  ```

How a relay stores its indexes is up to it. It may, for example, key long
values by their hash, as long as conditions match as §2.2 says.

A relay answers only queries its indexes can serve. It refuses any other
query at once, with `CLOSED` and `501`:

```json
["CLOSED", "feed", 501, { "message": "No index on body.price sorted by updated." }]
```

A relay never scans every event it holds to answer a query, and MAY refuse
queries it judges too costly: too many values in `$in` or `$all`, too many
branches in `$or`, subqueries too deep or too large. When refusing a query
for exceeding such a limit, use `422`.

**What every relay answers.** A relay MUST answer a query whose `where` has,
besides conditions on `author` and `kind`, at most one condition: on a header
member, or on a body path with `$eq`, `$in`, `$all`, a range or `$exists`, and
that is sorted by `published` or `updated`. Anything more (conditions on
several body paths, other sorts, negations, `$text`, `$prefix`) is up to the
relay, which refuses what it can't serve.

## 3. Keys

Key events ([03](03-keys.md)) are events like any other: each key's versions
are at the address (author, `key`, the key's digest). To check an event, a
client fetches the key event its `key` names:

```json
["REQ", "k1", { "where": { "author": "did:key:z4cyVf6g…tppm", "kind": "key", "slot": "1220dbc6…6453" } }]
```

or every key event of an identity, with `"where": {"author": …, "kind": "key"}`.

A relay sends only what a query asks for. It doesn't add key events to an
answer on its own, so a client that lacks the key events for the events it
received asks for them in a second request.

Key events are what make an identity's events checkable, so relays treat them
specially:

- Relays MUST refuse deletions of key events ([04 §8](04-events.md#8-deletion)),
  and versions that drop or soften a revocation
  ([04 §6.4](04-events.md#64-rules-for-storing-versions)).
- Relays SHOULD store the key events of every identity whose events they keep.
- When an event names a key the relay has no key event for, the relay answers
  `["OK", <id>, 409, {"reason": 2, "key": <key digest>}]`. The client publishes the
  key event and tries again. A relay MAY fetch it itself from other relays
  instead.

## 4. Authentication

As in [NIP-42](https://github.com/nostr-protocol/nips/blob/master/42.md): the
relay sends `["AUTH", <challenge>]`, and the client answers with
`["AUTH", <event>]`, where the event is of kind `auth`, with a new slot each
time, an `expires` at most ten minutes after its `updated`, and a body with
`relay` (the relay's URL) and `challenge` (the challenge). The relay validates
it as any event, checks that it hasn't expired and that `updated` is within
ten minutes of its own clock, and treats the connection as authenticated as
the event's `author`. Relays don't store auth events.

## 5. Relay information

A relay serves an information document at its URL over HTTPS when asked with
`Accept: application/ankh+json`:

```json
{
  "name": "Example Relay",
  "description": "A relay for examples.",
  "software": "https://example.com/relay",
  "version": "0.1.0",
  "ankh": 1,
  "limits": {
    "max_event_bytes": 65536,
    "max_subscriptions": 50,
    "max_query_values": 1000,
    "max_subquery_depth": 2,
    "max_subqueries": 4,
    "max_subquery_values": 10000,
    "auth_required": false
  },
  "index_modes": ["exact", "text", "prefix"],
  "keeps_versions": true
}
```

- `max_query_values` is the most values `$in`, `$nin` or `$all` may list.
- `max_subquery_depth`, `max_subqueries` and `max_subquery_values` are the
  limits of §2.3: the deepest nesting, the number of subqueries in a query,
  and the number of values all of them together may produce.
- `index_modes` lists the modes of [04 §1.3](04-events.md#13-indexes) the
  relay indexes. `exact` is always among them.
- `keeps_versions` says whether the relay keeps replaced versions (edit
  history) or only heads.

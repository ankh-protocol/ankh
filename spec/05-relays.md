# 05 Relays

Ankh relays speak a WebSocket protocol modeled on
[NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md): CBOR
arrays, the first element naming the message. Queries use MongoDB's filter
syntax (§2.2), and Ankh adds messages for private envelopes.

## 1. Messages

Each binary WebSocket message contains exactly one
[deterministic CBOR](01-encoding.md#1-binary-encoding-and-json) array.
Reject text messages, including JSON. The tables and examples use array
notation to show the values, not the transmitted bytes.

- `<event>` is a byte string containing a [complete binary event](04-events.md#1-format),
  including in `AUTH`.
- `<envelope>` is the [envelope map](06-encryption.md#4-private-envelopes)
  itself, not a byte string.
- `<id>` in `OK` is the 32-byte event or envelope id as a byte string.
  Identifiers inside messages such as `conflict:` and `key-missing:` use
  `aevt1…` and `akey1…` text respectively.
- Message names, subscription ids, challenges and messages for people are
  text. Queries, filters and details are maps. Filter identifiers stay
  text, and protocol times are integer Unix milliseconds.

From client to relay:

| Message | Purpose |
| --- | --- |
| `["EVENT", <event>]` | Publish an event. |
| `["REQ", <sub id>, <query>]` | Subscribe to events (§2.2). |
| `["CLOSE", <sub id>]` | End a subscription. |
| `["SEAL", <envelope>]`, `["SEALED", <sub id>, <filter>]` | Publish or subscribe to private envelopes (§4). |
| `["AUTH", <event>]` | Authenticate (§5). |

From relay to client:

| Message | Purpose |
| --- | --- |
| `["EVENT", <sub id>, <event>]` | An event matching a subscription. |
| `["EOSE", <sub id>]` | End of stored events for a subscription. |
| `["CLOSED", <sub id>, <message>]` | The relay ended or refused a subscription. |
| `["OK", <id>, <true or false>, <message>, <details>?]` | Result of `EVENT`, `SEAL` or `AUTH`. `details` is optional (§2.4). |
| `["SEALED", <sub id>, <envelope>]` | An envelope matching a subscription (§4). |
| `["AUTH", <challenge>]` | An authentication challenge. |
| `["NOTICE", <message>]` | A message for people. |

`OK` and `CLOSED` messages use NIP-01's machine-readable prefixes (`invalid:`,
`blocked:`, `rate-limited:`, `auth-required:`, `restricted:`, `error:`...)
plus:

| Prefix | Meaning |
| --- | --- |
| `key-missing:` | The relay doesn't have the key event for the event's key (§3). |
| `key-revoked:` | The event's key has been revoked ([03 §5](03-keys.md#5-what-relays-and-clients-do)). |
| `key-expired:` | The event's key is past its `until` time, by the relay's clock ([03 §5](03-keys.md#5-what-relays-and-clients-do)). |
| `conflict:` | The event can't replace what the relay has at its address (§2.1). |
| `deleted:` | The event's address was deleted after it was made ([04 §8](04-events.md#8-deletion)). |
| `expired:` | The event has expired ([04 §7](04-events.md#7-expiration)). |
| `unsupported:` | The relay can't answer the query from its indexes, or it's over the relay's limits (§2.4). |

## 2. Events and queries

### 2.1 Publishing and conflicts

`["EVENT", <event>]` publishes an event. A relay MUST validate it
([04 §2](04-events.md#2-validation)) before storing or relaying it. If the
event is unresolved because the relay lacks its key event, it answers with
`key-missing:` (§3). If the event's key is revoked or past its `until`, it
answers with `key-revoked:` or `key-expired:`
([03 §5](03-keys.md#5-what-relays-and-clients-do)).

A relay then applies the rules for storing versions
([04 §6.4](04-events.md#64-rules-for-storing-versions)). When the event can't
be stored because its address already has heads it doesn't replace (a first
version where one exists, or a `prev` that isn't a head), the relay answers
with `conflict:` followed by the ids of the current heads, separated by
commas, and optionally a space and an explanation:

```text
["OK", <id>, false, "conflict: aevt1xr… prev is not the current version"]
```

If the relay has no version at the address (the client is publishing an edit
whose earlier versions the relay never received), no ids are given, and the
client publishes the earlier versions first. Clients recognize the ids as a
comma-separated list of `aevt1…` ids right after `conflict: `.

The client fetches the head, merges its own change into it, and publishes a
new version with that head as `prev`. Publishing an event the relay already
has is not a conflict; the relay answers `true`.

### 2.2 Queries

`REQ` carries one query. `EOSE` and `CLOSE` work as in NIP-01.

```json
["REQ", "feed", {
  "where": { "kind": { "$in": ["note", "repost"] }, "author": { "$in": ["ankh1hdvp…", "ankh1sa…"] } },
  "sort": { "published": -1 },
  "limit": 50
}]
```

| Member | Required | Meaning |
| --- | --- | --- |
| `where` | yes | Which events match: a filter in MongoDB's syntax, below. `{}` matches everything. |
| `sort` | no | One field and a direction, `1` (ascending) or `-1` (descending). The default is `{"published": -1}`, or `{"updated": -1}` with `versions: "all"`. |
| `limit` | no | At most this many stored events. |
| `versions` | no | `"heads"` (the default) or `"all"`. |

No other members are allowed.

Break sort ties by ascending raw 32-byte event id, even for descending
sorts. Do not compare Bech32m spellings to break ties.

**Fields.** A filter names an event's members by their names (`author`,
`kind`, `slot`, `published`…) and body fields by dotted paths from `body`
(`body.topics`, `body.image.width`). A path through an array of objects
reaches into each of them (`body.media.url`).

Queries and subqueries see `author`, `id`, `prev` and `key` as their
[Bech32m strings](01-encoding.md#3-binary-values), not byte strings.
Use the JSON spelling of typed keys. Queries cannot name `sig`. Time
fields are integers, including `body.until` on a `key` event.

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
| `$text` | contains every word given, as text the relay searches (case and how it splits words are up to the relay) |
| `$prefix` | contains a word starting with the given text, for autocomplete |

At the top level of a filter, and inside `$elemMatch`, `$and`, `$or` and
`$nor` take arrays of filters.

As in MongoDB, when a field holds an array, a condition matches if any
element matches it, so `{"body.topics": "quantum"}` finds every event whose
`topics` include `quantum`, and `$all` asks for several at once:

```text
{ "kind": "article", "body.topics": { "$all": ["quantum", "nostr"] },
  "published": { "$gte": 1796083200000 } }
```

Rules:

- Values compared are strings, integers and booleans. A filter can't match a
  whole array or object, so `$eq`, `$in` and the others don't take one.
- Ranges compare values of the same type: integers by value, strings in
  Unicode code point order. A range never matches a value of another type.
- A comparison of `published`, `updated` or `expires` with anything but a
  [timestamp](01-encoding.md#7-timestamps) makes the query invalid.
  In a JSON rendering, these three fields take ISO timestamp strings.
  Body literals retain their types, so a filter on `body.until` for
  `key` events uses milliseconds even in JSON.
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
["REQ", "h1", { "where": { "author": "ankh1sa…", "kind": "note",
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
    "$in":  { "$from": { "kind": "follow", "author": "ankh1hdvp…" }, "$select": "slot" },
    "$nin": { "$from": { "kind": "mute",   "author": "ankh1hdvp…" }, "$select": "slot" } } }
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
  "author": { "$in": { "$from": { "kind": "reaction", "slot": "ankh1sa…:note:01kbx4m2qzc2v8d0h7w3n5r9tf" }, "$select": "author" } } }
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
   produce, and advertises them (§6). A suggested default depth of 2 covers
   "people followed by people I follow."
4. A subquery that produces more values than the relay allows makes it refuse
   the query with `unsupported:`. It never truncates the set: a truncated
   follow list would silently drop people from a feed.
5. While a subscription is open, the relay keeps each subquery's set up to
   date: an event that arrives, or is replaced or deleted, adds or removes
   the values it contributes. New values apply to events that arrive from
   then on; a client that wants the stored events they now match sends a new
   query.

### 2.4 What relays index

A relay answers only queries its indexes can serve. It refuses any other
query at once, with `CLOSED` and `unsupported:`, and a reason:

```json
["CLOSED", "feed", "unsupported: body.price is not indexed for ranges"]
```

A relay never scans every event it holds to answer a query, and MAY refuse
queries it judges too costly: too many values in `$in` or `$all`, too many
branches in `$or`, subqueries too deep or too large.

Relays SHOULD index every member of the event but `sig`, and every string
value in a body that could be a reference: identities, event ids and
addresses ([04 §1.2](04-events.md#12-references)). Beyond that, what a relay
indexes, and how (exact values, ranges, full text, prefixes), is up to it,
for every kind or for some. Not indexing a field is allowed, as not keeping
an event is. A relay MAY say what it left out of the indexes when it accepts
an event, for debugging:

```text
["OK", <id>, true, "", { "unindexed": ["body.content", "body.image"] }]
```

## 3. Keys

Key events ([03](03-keys.md)) are events like any other: each key's versions
are at the address (author, `key`, the key's digest). To check an event, a
client fetches the key event its `key` names:

```json
["REQ", "k1", { "where": { "author": "ankh1hdvp…", "kind": "key", "slot": "akey1qp…" } }]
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
  `["OK", <id>, false, "key-missing: <key digest>"]`. The client publishes the
  key event and tries again. A relay MAY fetch it itself from other relays
  instead.

## 4. Envelopes

Private envelopes ([06 §4](06-encryption.md#4-private-envelopes)) use:

| Message | Purpose |
| --- | --- |
| `["SEAL", <envelope>]` | Publish an envelope. The relay answers `OK` with the envelope's `id`. |
| `["SEALED", <sub id>, <filter>]` | Subscribe to envelopes. The filter requires `to` (`ankh1…` text). Optional fields are `since` and `until` (Unix milliseconds compared with `sent`, inclusive) and `limit`. |
| `["SEALED", <sub id>, <envelope>]` | From the relay: an envelope matching a subscription, followed by `EOSE` when stored ones run out. `CLOSE` ends the subscription. |

Relays SHOULD require authentication as the `to` identity before serving
envelopes, and MAY require authentication or proof of work to accept them.

## 5. Authentication

As in [NIP-42](https://github.com/nostr-protocol/nips/blob/master/42.md): the
relay sends `["AUTH", <challenge>]`, and the client answers with
`["AUTH", <event>]`, where the event is of kind `auth`, with a new slot each
time, an `expires` at most ten minutes after its `updated`, and a body with
`relay` (the relay's URL) and `challenge` (the challenge). The relay validates
it as any event, checks that it hasn't expired and that `updated` is within
ten minutes of its own clock, and treats the connection as authenticated as
the event's `author`. Relays don't store auth events.

## 6. Relay information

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
  "keeps_versions": true
}
```

- `max_event_bytes` counts the complete binary event, without the CBOR
  message or WebSocket framing.
- `max_query_values` is the most values `$in`, `$nin` or `$all` may list.
- `max_subquery_depth`, `max_subqueries` and `max_subquery_values` are the
  limits of §2.3: the deepest nesting, the number of subqueries in a query,
  and the number of values all of them together may produce.
- `keeps_versions` says whether the relay keeps replaced versions (edit
  history) or only heads.

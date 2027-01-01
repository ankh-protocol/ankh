# 10 Relay policy

What a relay may choose: whom it lets in, which records it takes, what it asks for them, how
long it keeps them, and its limits. Its information document says it beforehand. **Challenges**
ask for work, or whatever a page can ask for.

```diagram policy
record ──▶ relay’s rules ── taken ──▶ kept
└──▶ relay’s rules ── not taken ──▶ refused, or asked for work
```

## 1. Relay information

A relay's **information document** is at `/.well-known/ankh/relay.json`
([07 §1.2](07-relays.md#12-endpoints)). All but `path` is optional: `{"path": ""}` is a relay
that takes every record, from anyone, for free.

```json info
{
  "path": "/ankh",
  "name": "Example Relay",
  "description": "A relay for examples.",
  "icon": "https://relay.example.com/icon.png",
  "operator": "did:key:uoCQVf6g…tppw",
  "contact": "mailto:relay@example.com",
  "terms": "https://relay.example.com/terms",
  "limits": { "maxLimit": 500, "maxSubscriptions": 50 },
  "auth": { "read": false, "work": { "hashwx": 8 } },
  "publish": [
    { "where": { "kind": "<signing-key>" }, "work": { "hashwx": 16 } },
    { "where": { "kind": "<post>" }, "work": { "hashwx": 16 }, "maxBytes": 8192, "history": "forever" },
    { "where": { "kind": "<comment>" }, "restricted": true },
    { "where": {}, "work": { "hashwx": 8 }, "keep": 30 }
  ],
  "meta": {
    "lang": { "type": "string", "description": "The language of the record's text, as a BCP 47 tag, when the relay can tell" },
    "hot": { "type": "integer", "sort": true, "description": "How many people reacted to it or commented on it, and how new it is" }
  },
  "https://example.com/translation": { "languages": ["en", "pt"] }
}
```

| Member | Meaning | Absent |
| --- | --- | --- |
| `path` | Where its endpoints are, after its URL ([07 §1.2](07-relays.md#12-endpoints)) | required |
| `name`, `description`, `icon` | For people. `icon` is an image's URL | |
| `operator` | The identity of who runs it | |
| `contact`, `terms` | URLs: how to reach them, and the relay's rules in words | |
| `limits` | §1.2 | the least §1.2 allows |
| `auth` | What it asks of requests: see below | nothing |
| `publish` | Which records it takes, and on what terms (§1.1) | every record |
| `meta` | The relay's own `meta` fields ([02 §4](02-records.md#4-meta)): `type` (`integer`, `string`, `boolean`, `timestamp`), `description`, and `sort`, `true` if queries can sort by it, which none of type `boolean` can | none |
| `accept` | The forms it takes: `did`, `root`, `signing`, `encryption` and `cid` as in [08 §7](08-queries.md#7-accept), `members` of a record ([02 §2.13](02-records.md#213-members-added-later)) and `indexModes` ([03 §7](03-definitions.md#7-indexes)). Each lists all it takes. Records in others are `unsupported`, but index modes are only skipped ([08 §13](08-queries.md#13-what-relays-index)) | what every relay takes ([07 §5](07-relays.md#5-what-every-relay-supports)) |

`auth` has:

| Member | Meaning | Absent |
| --- | --- | --- |
| `read` | Whether queries, streams and counts need authentication | `false` |
| `restricted` | Whether only those it lets in may authenticate; others get `restricted` | `false` |
| `work` | The least work an `auth` record needs, as for a record (§1.1, §4) | none |

- **A relay that anyone may read SHOULD NOT set `read`**, as it ties all that people read there
  to one identity.
- Clients MUST ignore members they don't know, at any depth.
- **Anything else a relay does is a member of its own**, an object of its settings, which may be
  `{}`: `files` ([11 §7](11-files.md#7-what-it-says-of-itself)), `follows`
  ([13 §4.1](13-homes.md#41-what-a-home-gets-for-its-users)), `live`
  ([15 §2](15-live.md#2-channels)) and `nostr`
  ([07 §5.2](07-relays.md#52-relays-that-are-on-nostr-too)). A later document gives it a name
  like a body field's ([02 §3](02-records.md#3-the-body)); anyone else, a URL that describes it.
- It's the same for everyone who asks, and MUST NOT give away what a relay hides, such as
  records with readers.
- The answer to a request is what counts: a relay may ask more or less of some (§4). A client
  that gets a refusal it didn't expect SHOULD fetch the document again.

### 1.1 Which records it takes

`publish` is an array of **rules**. A record goes by the first whose `where` matches it, and by
no other. If none does, the relay refuses it, as `refused`. A client that can't tell whether one
matches ([03 §5.17](03-definitions.md#517-filter)) goes by the relay's answer.

| Member | Meaning | Absent |
| --- | --- | --- |
| `where` | A `filter` ([03 §5.17](03-definitions.md#517-filter)) | required |
| `restricted` | Whether only from authors it lets in; others get `restricted`. Of a record by nobody, who sends it ([07 §2](07-relays.md#2-publishing-records)) | `false` |
| `work` | The least work the record needs (§4), in bits by algorithm ([02 §7](02-records.md#7-proof-of-work)), at least one | none |
| `maxBytes` | The largest, as `meta.bytes`; over it, `too-large`. It may be more than 65,536, or less | 65,536 |
| `keep` | Days it keeps them after they arrive, at least, or `"forever"` | `"forever"` |
| `history` | Days it keeps old versions after they're replaced, at least 30, or `"forever"`: as long as their address. Those that were current for less than an hour it MAY drop sooner ([04 §2](04-versions.md#2-storing-versions)) | 30 |

- **Where `work` names several algorithms, enough by any one is enough.** Clients ignore those
  they don't know. A relay SHOULD name more than one only while clients move to a new one, as
  it's as cheap to flood as the cheapest it takes.
- **Whatever its rules say**, a relay takes these from an identity whose key records it holds:
  records of kinds `deletion`, `erasure` and `homes`, and key records that revoke a key, each of
  up to 65,536 bytes.
- A relay that takes an author's records MUST take their key records.
- **A place it keeps, it keeps for all who know it.** Once a relay holds a record by nobody of
  an unlisted kind ([03 §3.8](03-definitions.md#38-unlisted)), it SHOULD take others of that
  kind with the same value without authentication, challenge or `restricted`, so that people in
  one conversation needn't say who they are. The rule's other members still apply. A relay MAY
  limit how much it takes at one value (`rate-limited`).
- After `keep`, the relay may drop a record, but never ones that delete others, key records or
  `homes`. That deletes nothing: it's taken again if someone publishes it. An address goes with
  all its versions, by the rule of its current one, counting from when the last of them arrived.

### 1.2 Limits

A relay's limits MUST be at least these, and are these if `limits` leaves them out:

| Limit | Of | At least |
| --- | --- | --- |
| `maxDefinitionBytes` | A request's definition ([07 §2](07-relays.md#2-publishing-records)) | 65,536 |
| `maxLimit` | Records sent, whatever `limit` | 100 |
| `maxSubscriptions` | Open subscriptions per client | 20 |
| `maxQueryBytes` | A query's body, before any `Content-Encoding`; over it, `too-large` | 4,194,304 |
| `maxConditions` | Operators in all of a query's filters: each that starts with `$`, but `$from` and `$select`, and each value compared by itself | 100 |
| `maxQueryValues` | Values per `$in`, `$nin`, `$all`, `$only`, include | 1,000 |
| `maxSubqueries` | Subqueries per query, also those in one another, the same one counted once ([08 §8](08-queries.md#8-joins)) | 4 |
| `maxSubqueryValues` | Values of all of a query's subqueries, the same one's counted once | 10,000 |
| `maxIncludes` | Includes per query ([08 §9](08-queries.md#9-includes)) | 8 |
| `maxIncluded` | Records they find for a page | 1,000 |
| `maxScheduled` | Records an identity has scheduled, failed ones too ([07 §7](07-relays.md#7-scheduled-records)) | 100 |
| `maxScheduleDays` | Days ahead that a record can be scheduled | 90 |
| `maxRegistrations` | An identity's registrations for push notifications ([12 §1](12-push.md#1-registrations)) | 20 |
| `maxPushQueries` | Queries in one | 10 |
| `maxPushBytes` | One, in canonical form | 65,536 |

`{"kind": "<post>", "meta.bytes": {"$gt": 1, "$lt": 9}}` has three conditions.

## 2. Challenges

A relay MAY refuse any request until an identity meets a **challenge**: the record's `author`
when publishing, otherwise, and for a record by `did:null:null`, the auth record's. A request
without auth that would be challenged gets `auth-required` first.

```json error
{
  "error": {
    "code": "challenge-required",
    "challenges": [
      { "type": "work", "alg": "hashwx", "id": "bafkreiccc3…", "bits": 22 },
      { "type": "url", "url": "https://relay.example.com/challenges/9f3kq2…", "expires": "2026-12-14T18:10:00.000Z",
        "description": "30 days of access" }
    ]
  }
}
```

Meeting any one will do. Clients MUST ignore types, and members, that they don't know.

| Type | Members | Met by |
| --- | --- | --- |
| `work` | `alg`, the algorithm; `id`, the record short of work: the one published, or the auth record; `bits` | Sending the request again, with a proof by `alg` that gives that record `bits` of work ([02 §7](02-records.md#7-proof-of-work)). It isn't signed again. Clients ignore an `alg` they don't know, as they do a type. A relay that takes several has a challenge for each |
| `url` | `url`; `expires`; optional `description`, what meeting it gives, for people | Doing whatever the page asks (a captcha, an invite code, the relay's rules, a payment in Monero), then sending again |

A `url` challenge:

- Is made for one identity; its URL is unguessable. Whoever finishes the page does so for that
  identity.
- Is a page for `Accept: text/html`. For `application/json` it answers `{"status": "pending"}`,
  `"done"` or `"expired"`, with no auth, `Cache-Control: no-store`, `Vary: Accept` and CORS
  ([07 §1.4](07-relays.md#14-cors)). While `pending` it has the challenge's `expires`, and its
  `description` if it has one.
- Is polled by the client while the page is open: every 2 s, or as `Retry-After` says. On
  `done`, send again; on `expired` or after `expires`, send again for a new challenge.

What passing lets through, and for how long, is the relay's.

- Subscriptions are challenged at opening. A relay MAY end one with `closed` and
  `challenge-required` when what let it through ends.
- Relays MUST NOT challenge these from an identity whose key records they hold: a key record
  that revokes a key, and records of kinds `deletion`, `erasure` and `homes`.

## 3. Identities for one relay

When a relay wants a request authenticated, and it needn't be as the user
([09 §7.1](09-authentication.md#71-as-whom)), a client makes an identity for the relay with one
signing key, publishes its key record and authenticates with it, without asking the user. It
uses the same one again with that relay, and with no other.

- A key record of an identity the relay doesn't know, or anything else its root signed, is where
  it SHOULD challenge hardest, and where it may limit by network address.
- A relay MAY drop the key records of an identity once unused, unless one revokes a key, or the
  identity has anything else there: records but `homes`, scheduled records, files, registrations
  for push notifications, or a user who follows it. The identity gets `key-missing` and
  publishes it again.

## 4. Work under load

`work` (§1, §1.1) is the least a relay asks. A `work` challenge may ask more: of an identity,
from an address, or under load.

- A relay MUST take work that meets any `bits` it asked of that identity, by that `alg`, for
  that kind in the last 10 minutes.
- It SHOULD change what it asks by at most 1 bit a minute, by each algorithm.
- Where it asks more than 10 bits by `hashwx`, it SHOULD offer a `url` challenge too, as
  browsers without WebAssembly do work some 100 times slower.

The work of a request and of the record it publishes are apart: neither counts for the other.

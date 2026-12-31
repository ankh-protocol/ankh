# 10 Relay policy

What a relay may choose: whom it lets in, which records it takes,
what it asks for them, how long it keeps them, and its limits. Its information document says
it beforehand, in filters on a record. **Challenges** ask for work, or
whatever a page can ask for, from identities rather than addresses.

```diagram policy
record ──▶ relay’s rules ── taken ──▶ kept
└──▶ relay’s rules ── not taken ──▶ refused, or asked for work
```

## 1. Relay information

Every relay does all of [07 §5](07-relays.md#5-what-every-relay-supports), but for one that
stores files alone ([07 §5.1](07-relays.md#51-relays-for-files-alone)).
Its **information document**, at `/.well-known/ankh/relay.json` ([07 §1.2](07-relays.md#12-endpoints)),
says where its endpoints are, what else it does, and what it asks. All but `path` is optional:
`{"path": ""}` is a relay that takes every record, from anyone, for free.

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

- **A relay that anyone may read SHOULD NOT set `read`.** It has readers sign
  for what's public, ties all they read there to one identity, rooms too
  ([08 §12.1](08-queries.md#121-unlisted-records)), and keeps answers from
  shared caches ([07 §1.5](07-relays.md#15-caching)). Under load, it can ask
  only those who ask too much of it.
- Clients MUST ignore members they don't know, at any depth.
- **Anything else a relay does is a member of its own**, an object of its
  settings, which may be `{}`. A later document gives it a name like a body
  field's ([02 §3](02-records.md#3-the-body)); anyone else, a URL that
  describes it. Nothing in [07 §5](07-relays.md#5-what-every-relay-supports)
  has one, so clients never check for that. `files` is one,
  which says that the relay stores files, and which
  ([14 §7](14-files.md#7-what-it-says-of-itself)). `follows` says that it gets what those
  whom its users follow publish ([11 §4.1](11-homes.md#41-what-a-home-gets-for-its-users)). `nostr` says that it's a
  Nostr relay too, at the same host
  ([07 §5.2](07-relays.md#52-relays-that-are-on-nostr-too)).
- **What a relay is for is in `publish` and `files`**, and there's no other member for it:
  one with neither stores records alone, one with `files` stores files as well, and one for files alone has
  a `publish` that takes only key records.
- It's the same for everyone who asks, and MUST NOT give away what a relay
  hides, such as records with readers ([08 §12](08-queries.md#12-readers)).
- It's for clients to know beforehand. The answer to a request is what
  counts: a relay may ask more or less of some (§4). A client that gets a
  refusal it didn't expect SHOULD fetch the document again.

### 1.1 Which records it takes

`publish` is an array of **rules**. A record goes by the first whose `where`
matches it, and by no other. If none does, the relay refuses it, as `refused`. A client that
can't tell whether one matches ([03 §5.17](03-definitions.md#517-filter)) can't know the rule
beforehand, and goes by the relay's answer.

| Member | Meaning | Absent |
| --- | --- | --- |
| `where` | A `filter` ([03 §5.17](03-definitions.md#517-filter)) | required |
| `restricted` | Whether only from authors it lets in; others get `restricted`. Of a record by nobody, who sends it ([07 §2](07-relays.md#2-publishing-records)) | `false` |
| `work` | The least work the record needs (§4), in bits by algorithm ([02 §7](02-records.md#7-proof-of-work)), at least one | none |
| `maxBytes` | The largest, as `meta.bytes`; over it, `too-large`. It may be more than 65,536, or less | 65,536 |
| `keep` | Days it keeps them after they arrive, at least, or `"forever"` | `"forever"` |
| `history` | Days it keeps old versions after they're replaced, at least 30, or `"forever"`: as long as their address. Those that were current for less than an hour it MAY drop sooner ([04 §2](04-versions.md#2-storing-versions)) | 30 |

- **Where `work` names several algorithms, enough by any one is enough.** Each has bits of its own,
  as those of two don't compare. A client does whichever it can do fastest, and
  ignores those it doesn't know.
- A relay SHOULD name more than one only while clients move to a new one, as it's as cheap to
  flood as the cheapest it takes.
- **Whatever its rules say**, a relay takes these from an identity whose key
  records it holds: records of kinds `deletion`, `erasure` and `homes`
  ([11 §2](11-homes.md#2-finding-them)), and key records that revoke a key, each
  of up to 65,536 bytes.
- A relay that takes an author's records MUST take their key records.
- **A place it keeps, it keeps for all who know it.** Once a relay holds a
  record by nobody of an unlisted kind
  ([03 §3.8](03-definitions.md#38-unlisted)), it SHOULD take others of that kind
  with the same value without authentication, challenge or `restricted`. So people
  in one conversation needn't say who they are, or all be let in. The rule's
  other members still apply. To bound it, a relay counts them against whoever
  published the first, or limits how much it takes at one value, by refusing
  with `rate-limited`.
- What a relay got by itself, for its users, it takes and keeps by other terms
  ([11 §4.1](11-homes.md#41-what-a-home-gets-for-its-users)).
- After `keep`, the relay may drop a record. That deletes nothing: it's taken
  again if someone publishes it. An address goes with all its versions, by the
  rule of its current one, counting from when the last of them arrived, and with
  them how far along its `ratchet` it was
  ([03 §6.1](03-definitions.md#61-ratchet)).
- `keep` never drops records that delete others, key records or `homes`
  ([07 §3.1](07-relays.md#31-what-relays-do-with-key-records)).
- Without `keep`, a relay drops no record for its age.

### 1.2 Limits

A relay's limits MUST be at least these, and are these if `limits` leaves them
out:

| Limit | Of | At least |
| --- | --- | --- |
| `maxDefinitionBytes` | A request's definitions together ([07 §2](07-relays.md#2-publishing-records)) | 65,536 |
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
| `maxRegistrations` | An identity's registrations for push notifications ([13 §1](13-push.md#1-registrations)) | 20 |
| `maxPushQueries` | Queries in one | 10 |
| `maxPushBytes` | One, in canonical form | 65,536 |

`{"kind": "<post>", "meta.bytes": {"$gt": 1, "$lt": 9}}` has three conditions.

## 2. Challenges

A relay MAY refuse any request until an identity meets a **challenge**: the
record's `author` when publishing, otherwise, and for a record by
`did:null:null`, the auth record's. A request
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

Meeting any one will do. Clients MUST ignore types, and members, that they don't
know.

| Type | Members | Met by |
| --- | --- | --- |
| `work` | `alg`, the algorithm; `id`, the record short of work: the one published, or the auth record; `bits` | Sending the request again, with a proof by `alg` that gives that record `bits` of work ([02 §7](02-records.md#7-proof-of-work)). It isn't signed again. Clients ignore an `alg` they don't know, as they do a type. A relay that takes several has a challenge for each |
| `url` | `url`; `expires`; optional `description`, what meeting it gives, for people | Doing whatever the page asks (a captcha, an invite code, the relay's rules, a payment in Monero), then sending again |

A `url` challenge:

- Is made for one identity; its URL is unguessable. Whoever finishes the
  page does so for that identity.
- Is a page for `Accept: text/html`. For `application/json` it answers
  `{"status": "pending"}`, `"done"` or `"expired"`, with no auth,
  `Cache-Control: no-store`, `Vary: Accept` and CORS
  ([07 §1.4](07-relays.md#14-cors)). While `pending` it has the challenge's
  `expires`, and its `description` if it has one.
- Is polled by the client while the page is open: every 2 s, or as
  `Retry-After` says. On `done`, send again; on `expired` or after
  `expires`, send again for a new challenge.

What passing lets through, and for how long, is the relay's. When that ends
it challenges again.

- Subscriptions are challenged at opening. A relay MAY end one with `closed`
  and `challenge-required` when what let it through ends.
- Relays MUST NOT challenge these from an identity whose key records they
  hold: a key record that revokes a key
  ([01 §7](01-keys.md#7-changing-and-revoking-keys)), and records of kinds
  `deletion`, `erasure` and `homes`. Other kinds that delete
  ([04 §5](04-versions.md#5-deletion)) may carry anything, so they are
  challenged as any record is.

**Offered early:** a relay MAY offer an identity a `url` challenge before it
would refuse it, as when what let it through is about to end. It puts the
challenge's URL in a header of a successful answer:

```http
Ankh-Challenge: https://relay.example.com/challenges/9f3kq2…
```

- It's for the identity a challenge to that request would be asked of, and
  only on answers to publishing and to requests with auth. It MUST NOT be on
  one that shared caches may keep ([07 §1.5](07-relays.md#15-caching)).
- The request went through, and clients MAY ignore the header. One that
  doesn't gets the URL as JSON for what to tell the user, and opens the page
  only if they choose to.
- Meeting it early MUST NOT lose the identity any of what it has left.
- If the relay refuses the identity while the challenge is open, it SHOULD
  list that same one, so nobody does it twice.

## 3. Identities for one relay

When a relay wants a request authenticated, and it needn't be as the user
([09 §7.1](09-authentication.md#71-as-whom)), a client makes an identity for the
relay ([01 §1](01-keys.md#1-the-identity)) with one signing key, publishes
its key record and authenticates with it. It does so by itself, without asking
the user, whether or not they have an identity.

- Reuse it with that relay. One per relay keeps relays from linking them;
  each costs a root and a signed key record.
- A key record of an identity the relay doesn't know, or anything else its root
  signed, is where it SHOULD challenge hardest, and where it may limit by
  network address.
- A relay MAY drop the key records of an identity that has no other records
  there but `homes`, nothing scheduled
  ([07 §7](07-relays.md#7-scheduled-records)), no files ([14 §1](14-files.md#1-relays-that-store-files)),
  no user there who follows it
  and no registration for push
  notifications ([13 §1](13-push.md#1-registrations)), once unused, unless one
  revokes a key: whoever has the key could then publish an older version. The identity gets `key-missing` and publishes it
  again.

## 4. Work under load

`work` (§1, §1.1) is the least a relay asks. A `work` challenge may ask more: of an
identity, from an address, or under load. Clients learn it from the refusal.

- A relay MUST take work that meets any `bits` it asked of that identity, by that `alg`, for
  that kind in the last 10 minutes, so work done while the price rose isn't
  lost.
- It SHOULD change what it asks by at most 1 bit a minute, by each algorithm.
- Where it asks more than 10 bits by `hashwx`, it SHOULD offer a `url` challenge too. Some browsers,
  set to be safer, have no WebAssembly, and do work some 100 times slower.

Work refused costs little: each bit doubles the work, so 16 bits refused is
a sixteenth of the 20 then done.

The work of a request and of the record it publishes are apart: neither counts for
the other.

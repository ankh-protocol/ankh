# 07 Relays

A relay is at an origin, and stores records, files or both. `POST` records to it, each with
the definition of its kind, and `GET` queries ([08](08-queries.md)). What a relay asks of
clients is its own choice ([10](10-policy.md)). What it does isn't (§5). Files are in
[11](11-files.md).

```diagram relays
app ── publishes a record ──▶ relay ── answers queries ──▶ other apps
```

## 1. HTTP

### 1.1 Relay URLs

A **relay's URL** is an origin and a `/`, with nothing after it: `https://example.com/`, or
`https://example.com:8443/` if its port isn't 443. It names the relay wherever something does,
in the one form of a `url` ([03 §5.10](03-definitions.md#510-url)). An origin has one relay at
most.

**Relays MUST use HTTPS,** but for `http` on loopback and at `.onion` addresses. The key
exchange SHOULD be post-quantum, or what's private could be recorded now and read later.

### 1.2 Endpoints

A relay's information document ([10 §1](10-policy.md#1-relay-information)) is at
`GET /.well-known/ankh/relay.json`, at its origin. Its **`path`** says where everything else is:

```json info
{ "path": "/ankh" }
```

- `path` is `""`, or segments that each start with `/`, of `A`–`Z`, `a`–`z`, `0`–`9`, `-`, `.`,
  `_` and `~`, none of them `.` or `..`.
- The relay's **base URL** is its origin with `path` after it, joined as strings:
  `https://example.com/ankh`. Endpoints are after that in turn:
  `https://example.com/ankh/records`.
- **Clients MUST fetch the document before they use an endpoint,** and SHOULD keep it as HTTP
  caching allows (§1.5). They MUST NOT follow a redirect from it. If there's no valid document
  there, there's no relay.
- All else under `/.well-known/ankh/` is kept for other documents of Ankh's.
- When an endpoint answers `404` with no error of a relay's (§1.6), a client SHOULD fetch the
  document again. An operator SHOULD never change `path`, as records have the URLs of files.

Relays MUST serve all of these after their base URL, but for what one for files alone leaves out
(§5.1). Those that store files serve more ([11 §1](11-files.md#1-relays-that-store-files)),
and those that have live channels take WebSockets at `/live` ([15 §6.2](15-live.md#62-transports)).

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/records` | Publish (§2) |
| `GET`, `POST` | `/query` | Query ([08 §1](08-queries.md#1-a-query)), or stream ([08 §10](08-queries.md#10-subscriptions)) |
| `GET`, `POST` | `/count` | Count ([08 §11](08-queries.md#11-counts)) |
| `GET` | `/files/<kind>` | Kind definitions (§4.1) |
| `GET`, `POST` | `/scheduled` | List and schedule records to be published later (§7) |
| `GET`, `DELETE` | `/scheduled/<id>` | Get one, or cancel it (§7.3) |
| `GET`, `POST` | `/push` | List and register for push notifications ([12 §1](12-push.md#1-registrations)) |
| `DELETE` | `/push/<id>` | Stop them ([12 §1.3](12-push.md#13-removing)) |

A record by id or address is a query: `{"versions": "all", "where": {"id": <id>}}` or
`{"where": {"author": …, "kind": …, "slot": …}}`.

### 1.3 Requests and responses

Bodies are JSON ([05 §1](05-encoding.md#1-json-and-canonical-form)), `application/json`, except
files and streams.

- **Compression:** relays MUST support `gzip` and `zstd`, and MAY support others.
  - They compress responses over 1 KB, and streams, in one that the request's `Accept-Encoding`
    allows. They flush streams after each stored record, with what's included for it before it,
    at `live`, and after each later message.
  - They take request bodies in them. A body in another encoding gets `415`, with an
    `Accept-Encoding` that lists what the relay takes.
- Relays MUST serve HTTP/2 or HTTP/3, or have a proxy that does.
- Relays MUST accept request targets up to 8,000 bytes and headers up to 8 KB. Longer queries
  use `POST`.

### 1.4 CORS

Relays MUST allow cross-origin requests to the information document and every endpoint
([CORS](https://fetch.spec.whatwg.org/#http-cors-protocol)):

- Every response, errors too: `Access-Control-Allow-Origin: *`,
  `Access-Control-Expose-Headers: *`.
- `OPTIONS` → `204` with `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: *`,
  `Access-Control-Allow-Headers: *, Authorization`, `Access-Control-Max-Age: 86400`.

### 1.5 Caching

Standard HTTP caching ([RFC 9111](https://www.rfc-editor.org/rfc/rfc9111)); freshness is the
relay's choice.

- Query answers carry `Vary: Accept`; streams `Cache-Control: no-store`.
- Answers that depend on who asked, as of kinds with readers
  ([08 §12](08-queries.md#12-readers)), MUST NOT be marked for shared caches: no `public`, no
  `s-maxage`.

### 1.6 Errors

```json error
{ "error": { "code": "key-missing", "message": "publish the key record first", "key": "bafkreig3y…3ekm" } }
```

Clients act on `code`, and treat unknown ones by status. `message` is optional, for people.

| Code | Status | Meaning |
| --- | --- | --- |
| `invalid` | `400` | Malformed or invalid |
| `auth-required` | `401` | Authenticate, or auth refused ([09 §7](09-authentication.md#7-relays)); sends `WWW-Authenticate: Ankh` |
| `blocked` | `403` | Author, client or file blocked ([11 §3](11-files.md#3-uploading)) |
| `restricted` | `403` | Identity or author not allowed, or the token is for other operations ([09 §8](09-authentication.md#8-operations)) |
| `key-revoked` | `403` | Key compromised, so nothing more is taken from it ([01 §8](01-keys.md#8-what-relays-and-clients-do)) |
| `key-expired` | `403` | Made after the key's `until` |
| `future` | `403` | Time >10 min ahead of the relay's clock (§2), or too far ahead to schedule (§7.1) |
| `challenge-required` | `403` | Meet one of `challenges` first ([10 §2](10-policy.md#2-challenges)) |
| `refused` | `403` | None of the relay's rules takes the record ([10 §1.1](10-policy.md#11-which-records-it-takes)), or it doesn't take files of the type ([11 §3](11-files.md#3-uploading)) |
| `key-missing` | `409` | No key record (§3); `key`: the record's `key` |
| `not-found` | `404` | No such definition (§4.1), file ([11 §2](11-files.md#2-reading)), scheduled record (§7.3) or registration ([12 §1.3](12-push.md#13-removing)) |
| `conflict` | `409` | The version it replaces isn't the current one (§2.1); `current`: the one that is |
| `deleted` | `410` | Record deleted; or its address, or all its author's or a deleter's records, deleted after it was first published ([04 §5](04-versions.md#5-deletion)) |
| `expired` | `410` | Expired, or a later version has ([04 §4](04-versions.md#4-expiration)) |
| `too-large` | `413` | Over a rule's `maxBytes` ([10 §1.1](10-policy.md#11-which-records-it-takes)), or another limit ([10 §1.2](10-policy.md#12-limits)) |
| `unsupported` | `422` | Query refused ([08 §13](08-queries.md#13-what-relays-index)); unsupported forms (§2); unsupported kind CID (§4); an endpoint for what the relay doesn't store (§5.1, [11 §1](11-files.md#1-relays-that-store-files)), or live channels that it hasn't ([15 §2](15-live.md#2-channels)) |
| `rate-limited` | `429` | Too many requests, subscriptions, scheduled records or registrations, or changes to a key's `since` ([01 §8.1](01-keys.md#81-undoing-what-a-stolen-key-did)); a live channel that's full, or one too many ([15 §3](15-live.md#3-joining)); see `Retry-After` |
| `failed` | `500` | Relay failure; `503` + `Retry-After` if temporary |

HTTP's own errors (`405`, `415`…) use `invalid`.

### 1.7 Schemas

Relays SHOULD link their answers to what describes them, in `Link` headers ([RFC
8288](https://www.rfc-editor.org/rfc/rfc8288)):

```http
GET /.well-known/ankh/relay.json HTTP/2
Host: relay.example.com

HTTP/2 200
Content-Type: application/json
Link: </ankh.schema.json#/$defs/info>; rel="describedby", </openapi.json>; rel="service-desc"
```

| `rel` | On | Links to |
| --- | --- | --- |
| `describedby` | Every answer whose body is JSON, errors too | The [JSON Schema](https://json-schema.org/) of that body, which may be a part of a file, named after a `#` |
| `service-desc` ([RFC 8631](https://www.rfc-editor.org/rfc/rfc8631)) | The information document | The [OpenAPI](https://spec.openapis.org/oas/v3.1.1.html) document of the relay's endpoints |

The relay SHOULD serve both itself, at paths it chooses, so that they're of the version it runs.
**Clients MUST work without them**, and show what they say as plain text.

## 2. Publishing records

`POST /records`, body the record, the definition of its kind
([03](03-definitions.md)), and optionally what it `replaces` (§2.1):

```json publish
{ "record": { "id": "bafkreiccc3…", "kind": "bafkreicdfpvr74wghkuzxbkmme6odihlxiqqyy3jhgm657exz3wliy645q", … },
  "definition": { "name": "riddle", "body": { "type": "object", "fields": { "question": { "type": "string", "max": 280 } } } } }
```

**Every request carries `definition`**, also for the protocol's own kinds. Without it, a relay
MUST refuse the request as `invalid`, even if it has that definition, or the record.

- Also `invalid`: another kind's definition, an invalid one
  ([03 §8.2](03-definitions.md#82-a-definition)), or any other member.
- It needn't be sent in canonical form. In it, it's at most `maxDefinitionBytes`
  ([10 §1.2](10-policy.md#12-limits)), or `too-large`.
- A relay learns the kind with the record. If it refuses the record, it MUST NOT learn it.

A relay MUST validate the record ([02 §8](02-records.md#8-validation)) before storing or
relaying it, copies from other relays included.

It answers as §1.6 says, and checks first that `definition` is right. Where it's not plain
which error it is:

| Situation | Answer |
| --- | --- |
| A form of record, hash, DID or key that the relay doesn't know, or an `encryption-key` record whose `publicKey` is of an unsupported type | `unsupported` |
| The key's `allow` doesn't match ([01 §4.1](01-keys.md#41-limited-keys)) / whether it does depends on something the relay doesn't know | `invalid` / `unsupported` |
| Its kind says `publish` `refuse` | `invalid` |

**Records by nobody** ([02 §6](02-records.md#6-records-by-nobody)) have no author to limit. A
relay SHOULD answer `auth-required` unless the request is authenticated, and limits and
challenges the identity it authenticates as, which may be one made for the relay
([10 §3](10-policy.md#3-identities-for-one-relay)). One for a place it already keeps, it takes
from anyone ([10 §1.1](10-policy.md#11-which-records-it-takes)).

Stored: `201`, `Location` = the query for its id:

```http published
HTTP/2 201
Location: https://relay.example.com/query?q=%7B%22versions%22%3A%22all%22%2C%22where%22%3A%7B%22id%22%3A%22bafkreiccc3…%22%7D%7D

{ "id": "bafkreiccc3…" }
```

| Member | Meaning |
| --- | --- |
| `id` | Always |
| `duplicate` | `true` if already held (status `200`; no `current`), even if a proof of this one's is kept, for its work ([02 §7](02-records.md#7-proof-of-work)) |
| `current` | Current version, when this isn't it (kept as an old version) |
| `unindexed` | Indexes its kind asks for that the relay skips ([08 §13](08-queries.md#13-what-relays-index)) |

Records of kinds with `publish` `pass` are validated and sent to subscriptions, and answered
`202` with `id` and any `unindexed`, no `Location`.

### 2.1 Replacing a version

A request may say which version its record takes the place of, so that no edit is lost to one
that was made without seeing it:

```json publish
{ "record": { "id": "bafkreieee5…ce", "slot": "", "updated": "2026-12-15T08:30:12.007Z", … },
  "definition": { "name": "profile", … },
  "replaces": "bafkreiddd4…b4" }
```

| `replaces` | The relay takes the record only if |
| --- | --- |
| absent | nothing more is asked: whatever is there |
| an id | that version is current at its address, or none is |
| `null` | no version is current at its address |

- With `replaces`, the record MUST also become the current version itself, by
  [04 §1](04-versions.md#1-addresses-and-versions).
- Otherwise the relay MUST NOT store it, and answers `conflict` with the version that is
  current:

  ```json error
  { "error": { "code": "conflict", "message": "another version is current", "current": "bafkreifff6…dy" } }
  ```

- A relay checks this last, in one step with storing the record. A record it already has is a
  `duplicate`, and a deleted one `deleted`, whatever `replaces` says, so a request whose answer
  was lost can be sent again.
- If the request may not read the record, for its readers ([08 §12](08-queries.md#12-readers)),
  a relay answers one with `replaces` with `auth-required`, or `restricted` if it's
  authenticated.
- `invalid` with a regular record, or if it's neither `null` nor a well-formed CID.

`replaces` isn't in the record, and isn't signed. Whoever passes a record on SHOULD leave it
out.

**On `conflict`, a client:**

1. Gets the version `current` names.
2. If that is the version it edited or an older one, the relay lacks what the client has seen.
   It sends the same record again, with that id as `replaces`.
3. If not, someone changed it in the meantime. It makes the user's change to that version, signs
   the result, and publishes it with that id as `replaces`.

A client SHOULD send `null` for a record it believes to be the first at its address, unless the
slot is random. It SHOULD leave `replaces` out of what has to be taken whatever is there, such
as a key record that revokes a key.

## 3. Keys

A record's `key` is the slot of its key record ([01 §4](01-keys.md#4-key-records)):

```json query
{ "where": { "kind": "<signing-key>", "slot": "bafkreig3y…3ekm" } }
```

| To get the key records | `where` has |
| --- | --- |
| Of many records, whoever wrote them | `"slot": {"$in": [<each one's key>, …]}` |
| Of all an identity's keys | `"author"`, and no `slot` |

Clients get the key records they lack, and SHOULD keep them, as they're about 12 KB and seldom
change. When lacking most of a page's keys, as on a first load, use `include`
([08 §9](08-queries.md#9-includes)). A subscription to the slots of the keys a client keeps
brings revocations.

### 3.1 What relays do with key records

- MUST undo what they received from a compromised key after its `since`
  ([01 §8.1](01-keys.md#81-undoing-what-a-stolen-key-did)).
- MUST take key records without authentication, as a request can only be authenticated once
  they're there. They may still challenge them ([10 §2](10-policy.md#2-challenges)).
- MUST keep the key records of every identity whose records they keep; others they MAY drop
  ([10 §3](10-policy.md#3-identities-for-one-relay)).
- MUST keep an identity's `homes` record as long as its key records, and drop them together.

On `key-missing`, the client publishes the key record and tries again. A relay MAY fetch it
itself.

## 4. Kinds

Relays learn kinds from the records published to them (§2), and MUST ship with the protocol's
own ([03 §9](03-definitions.md#9-the-protocols-own-kinds)). Nothing a relay does with any other
is by its name.

### 4.1 Serving definitions

A definition is a file: its exact canonical UTF-8 bytes, whose CID is the kind. A relay MUST
serve that of every kind it has as it would any file ([11 §2](11-files.md#2-reading)):

```http definition
GET /ankh/files/bafkreico4g46vb6ztzacsfy62ayizioz2ehsza367bqdo2newyfsjdwjvu HTTP/2

HTTP/2 200
Content-Type: application/json
Cache-Control: public, max-age=31536000, immutable
ETag: "bafkreico4g46vb6ztzacsfy62ayizioz2ehsza367bqdo2newyfsjdwjvu"
…

{"body":{…},"deleters":[],"expires":"forbidden","key":"root","name":"signing-key",…}
```

- Its type is always `application/json`, also if it was uploaded as a file.
- MUST keep the definition a record came with while it holds the record, even if the file is
  deleted.

Relays don't learn the kinds of records that are only sealed in others, so apps need those
beforehand.

## 5. What every relay supports

**Every relay MUST support all that this specification says of relays**
([rationale](../docs/rationale.md#a-high-floor)), but for what it says they MAY or SHOULD do,
and what one for files alone leaves out (§5.1). That includes every algorithm, operator, index
mode and `meta` path, joins, streams, counts, scheduling and push notifications. Within its
limits ([10 §1.2](10-policy.md#12-limits)) it MUST answer any such query
([08 §13](08-queries.md#13-what-relays-index)).

**A relay that isn't for files alone and answers `unsupported` to such a query is of a later
version, which has replaced this one's queries.** A client MUST NOT take that for an empty
answer. If none of the relays it uses answers, it SHOULD tell the user that the app is too old
and has to be updated.

It's not a refusal to send short pages, answer `rate-limited`, require authentication,
challenge, or refuse records its rules don't take. Storing files is optional
([11](11-files.md)), and so are live channels ([15](15-live.md)), an experimental draft, and being
on Nostr (§5.2).

### 5.1 Relays for files alone

A relay that stores files, and whose rules take only key records:

- MUST answer `unsupported` at `/query`, `/count`, `/scheduled` and `/push`, as an empty answer
  would tell readers that someone has published nothing.
- MAY refuse every other record as `refused`, also those that
  [10 §1.1](10-policy.md#11-which-records-it-takes) has a relay take whatever its rules say.
- Keeps key records as any service that takes tokens does
  ([09 §3.1](09-authentication.md#31-key-records)).

The rest is as for every relay: its document, publishing, and all of §1.

### 5.2 Relays that are on Nostr too

A relay MAY also be a [Nostr](https://github.com/nostr-protocol/nips) relay, at the same host.

- **Its Nostr URL is its URL with `wss` for `https`,** whatever its `path`:
  `https://relay.example.com/` is `wss://relay.example.com/`. `ws` stands for `http`. A Nostr
  relay whose URL has a path can't be an Ankh relay there.
- **Its information document MUST have a member `nostr`**
  ([10 §1](10-policy.md#1-relay-information)), an object, which may be `{}`. What its Nostr side
  does and asks is in its [NIP-11](https://github.com/nostr-protocol/nips/blob/master/11.md)
  document.
- **Its NIP-11 document SHOULD have a member `ankh`,** an object, which may be `{}`. It's only a
  hint: a client that finds it fetches Ankh's document. One that doesn't MAY try that anyway.
- It MUST take WebSockets over HTTP/1.1 there, beside HTTP/2 or HTTP/3, as many Nostr clients
  open them only so. Answers to `GET /` carry `Vary: Accept`.
- Ankh's rules, tokens, challenges and deletions say nothing of Nostr events, nor Nostr's of
  records.

## 6. Syncing

How a relay, or a client with a copy of its own, gets the records another has. It takes both
ways to miss nothing:

| | Finds | Costs |
| --- | --- | --- |
| Following (§6.1) | What the other stores from now on | Every id, also of what it has |
| Comparing (§6.2) | Whatever is missing, however old | Little, if little is missing |

Either is of what one query matches: a kind, some authors, or with `{"where": {}}` all that's
public. Each side asks only for what it lacks itself. [Syncing](../docs/syncing.md)
says when to do which.

### 6.1 Following

Subscribe from the last `meta.seq` read ([08 §10](08-queries.md#10-subscriptions)).

### 6.2 Comparing

1. **Ask for a count of the query, split** ([08 §11.1](08-queries.md#111-splitting-by-time)),
   such as in 16:

   ```json count-query
   { "where": { "kind": "<post>" }, "split": 16 }
   ```

2. **Fingerprint your own** records that match the query, over the same ranges. The first range
   starts where what you asked for does, and the last ends where it does, whatever `from` says.
   A range whose fingerprint is the same has nothing you lack.
3. **Split each range that differs again**, by adding its times to the query:

   ```json count-query
   {
     "where": {
       "kind": "<post>",
       "$and": [{ "updated": { "$gte": "2026-12-22T12:01:09.330Z", "$lt": "2026-12-23T02:44:51.918Z" } }]
     },
     "split": 16
   }
   ```

4. **Once a range has no more than a page of records**, or didn't split, ask for their ids, and
   see which you lack:

   ```json query
   {
     "where": {
       "kind": "<post>",
       "$and": [{ "updated": { "$gte": "2026-12-22T14:00:02.771Z", "$lt": "2026-12-22T14:20:37.054Z" } }]
     },
     "fields": { "id": 1 },
     "sort": { "updated": 1 },
     "limit": 100
   }
   ```

5. **Get those by id**, with `"versions": "all"`, and the definitions you lack (§4.1), and take
   them as if they were published to you (§2): key records first, then deletions, then the rest.

- **Remember what you don't keep.** A record you refuse, or an old version you dropped, makes
  its range differ every time. Keep its id and `updated`, and count it in your own fingerprints.
  Limit how many you keep for each relay.
- Compare `"current"` versions, the default, as relays keep different old ones.
- What only its readers may read is compared by asking as one of them.

## 7. Scheduled records

A record can be signed now and published later. Its time ([02 §2.7](02-records.md#27-updated))
is still to come, and a relay **holds** it until then.

| Request | Does |
| --- | --- |
| `POST /scheduled` | Schedules a record (§7.1) |
| `GET /scheduled` | Lists those of the identity (§7.3) |
| `GET /scheduled/<id>` | Gives one whole (§7.3) |
| `DELETE /scheduled/<id>` | Cancels one (§7.3) |

All need authentication ([09 §7](09-authentication.md#7-relays)). Their answers MUST have
`Cache-Control: no-store`.

**A scheduled record is of the identity that scheduled it**, by the key that signed the
request's `auth` record. A limited key ([01 §4.1](01-keys.md#41-limited-keys)) sees and cancels
only what it scheduled itself.

Until it's published, the record is in no answer, count or stream, and a kind the relay knows
only from it isn't served.

### 7.1 Scheduling

`POST /scheduled` takes what `POST /records` does (§2), `replaces` too:

```json publish
{ "record": { "id": "bafkreiccc3…", "kind": "<post>", "published": "2026-12-31T23:59:59.000Z", "updated": "2026-12-31T23:59:59.000Z", … },
  "definition": { "name": "post", … } }
```

The relay checks it as if it were published at its time, and refuses it as §2 says, but:

| Situation | Answer |
| --- | --- |
| The request isn't by the record's author | `restricted` |
| The record is by nobody | taken from any identity |
| Its time isn't later than the relay's clock | `invalid`: publish it instead |
| Its time is over `maxScheduleDays` ahead ([10 §1.2](10-policy.md#12-limits)) | `future` |
| The identity has `maxScheduled` records there already, failed ones too | `rate-limited`, without `Retry-After`, as one has to be canceled first |
| `replaces` isn't the current version | taken: that's checked when it's published |

Scheduled, it answers `201`:

```http published
HTTP/2 201
Location: https://relay.example.com/scheduled/bafkreiccc3…

{ "id": "bafkreiccc3…" }
```

If the relay holds the record for the identity already, or it's published, it answers `200` with
`duplicate`. If it still waits, the later request's `replaces` takes the place of the first's.

- Challenges are asked now, and never when it's published.
- Nothing can be scheduled for later than its key's `until`. Renew the key first.
- An edit SHOULD say what it `replaces` (§2.1), or it undoes whatever its author changes between
  now and then.

### 7.2 When its time comes

The relay MUST NOT publish a record before its time, by its own clock, and SHOULD as soon as it
comes, or once it can. Of several that are due, the earliest goes first.

**It checks the record again, as if the identity that scheduled it had just sent it** to
`POST /records`, with the `replaces` it has. If it's refused, it failed. The relay doesn't try
again, and keeps the record in the list with its error (§7.3), for at least 30 days unless it's
canceled.

A record that's published, by the relay or by another request, is scheduled no longer.

### 7.3 Listing and canceling

`GET /scheduled` lists those that wait and those that failed, the earliest first:

```json scheduled
{ "scheduled": [
  { "id": "bafkreieee5…ce", "kind": "<profile>", "time": "2026-12-24T08:00:00.000Z",
    "error": { "code": "conflict", "message": "another version is current", "current": "bafkreifff6…dy" } },
  { "id": "bafkreiccc3…", "kind": "<post>", "time": "2026-12-31T23:59:59.000Z" }
] }
```

| Member | Meaning |
| --- | --- |
| `id`, `kind` | The record's |
| `time` | When it's to be published: the record's time |
| `error` | Why it failed (§1.6). Absent: it waits |

- `GET /scheduled/<id>` gives one as it was sent: its `record`, `definition` and any
  `replaces`.
- `DELETE /scheduled/<id>` cancels it, or clears one that failed. It answers `204`, without a
  body.
- Either answers `not-found` for one that isn't there, or is published by now.

A canceled one can be scheduled again. **To change one,** a client schedules another, then
cancels the first.

A relay that takes an erasure ([04 §5.1](04-versions.md#51-deleting-everything)) MUST also
cancel, of those the identity scheduled, each that the erasure would delete if it were published
already, whatever its time, and those by nobody.

### 7.4 What clients do

- Schedule a record on each relay that it goes to ([13 §3](13-homes.md#3-publishing)), and
  cancel it on each.
- Schedule a record by nobody as an identity made for the relay
  ([10 §3](10-policy.md#3-identities-for-one-relay)), or the relay learns whose it is.

### 7.5 Security considerations

- **The relay has a signed record**, which it could show or publish early, or though it's
  canceled. A deletion takes back what's published.
- **A stolen key can schedule records.** Revoking it as `compromised` stops them, and its
  owner's own: those have to be signed again with another key.

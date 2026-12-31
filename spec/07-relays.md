# 07 Relays

A relay is at an HTTPS origin, and stores records, files or both. `POST` records to
it, with the definitions of their kinds, and `GET` queries ([08](08-queries.md)). JSON
everywhere, but for files, which [14](14-files.md) is about. What
a relay asks of clients is its own choice ([10](10-policy.md)); what it does isn't (§5).

```diagram relays
app ── publishes a record ──▶ relay ── answers queries ──▶ other apps
```

## 1. HTTP

### 1.1 Relay URLs

A **relay's URL** is an origin, and nothing after it: `https://`, a host, and `:` and a
port if it isn't 443, as `https://example.com` or `https://example.com:8443`. No path, and
no `/` at the end. It's in the one form of a `url`
([03 §5.10](03-definitions.md#510-url)), so relays' URLs compare as strings.
Relays MUST use HTTPS; clients MAY use `http` on loopback.

- **It's what names the relay** wherever something does: homes ([11](11-homes.md)), links
  ([02 §5.3](02-records.md#53-links)), tokens ([09 §1](09-authentication.md#1-the-auth-record))
  and all else that has a relay's URL.
- An origin has one relay at most, and may have a website or anything else beside it.
- An app MAY show it as the host alone, and take that from whoever types one.

**The key exchange is post-quantum:** relays MUST support TLS 1.3 with
`X25519MLKEM768` ([RFC 10024](https://www.rfc-editor.org/rfc/rfc10024)), or a
proxy in front of them does, and clients SHOULD use it. Otherwise what's private
could be recorded now and read later.

### 1.2 Endpoints

**What a relay says of itself is at one place on every relay:**
`GET /.well-known/ankh`, at its URL. That's its information document
([10 §1](10-policy.md#1-relay-information)), and its **`path`** says where
everything else is:

```json info
{ "path": "/ankh" }
```

- `path` is `""`, or segments that each start with `/`, of `A`–`Z`, `a`–`z`, `0`–`9`,
  `-`, `.`, `_` and `~`, none of them `.` or `..`. So it doesn't end in `/`.
- The relay's **base URL** is its URL with `path` after it: `https://example.com/ankh`.
  It's made by joining the strings, not by resolving a link. Endpoints are after that in turn:
  `https://example.com/ankh/records`.
- **Clients MUST fetch the document before they use an endpoint,** and SHOULD keep
  it as HTTP caching allows (§1.5). They MUST NOT follow a redirect from it: only what's at an
  origin speaks for it. If there's no valid document there, there's no relay.
- When an endpoint answers `404` with no error of a relay's (§1.6), a client SHOULD fetch the
  document again, as `path` may have changed. An operator SHOULD choose it once, as the URLs
  of files in records have it ([14 §1](14-files.md#1-relays-that-store-files)).

Relays MUST serve all of these after their base URL, but for what one for
files alone leaves out (§5.1). Those that store files serve more under `/files`
([14 §1](14-files.md#1-relays-that-store-files)), and those that have live channels take
WebSockets at `/live` ([15 §6.2](15-live.md#62-transports)). Other paths are the operator's.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/records` | Publish (§2) |
| `GET`, `POST` | `/query` | Query ([08 §1](08-queries.md#1-a-query)), or stream ([08 §10](08-queries.md#10-subscriptions)) |
| `GET`, `POST` | `/count` | Count ([08 §11](08-queries.md#11-counts)) |
| `GET` | `/files/<kind>` | Kind definitions (§4.1) |
| `GET`, `POST` | `/scheduled` | List and schedule records to be published later (§7) |
| `GET`, `DELETE` | `/scheduled/<id>` | Get one, or cancel it (§7.3) |
| `GET`, `POST` | `/push` | List and register for push notifications ([13 §1](13-push.md#1-registrations)) |
| `DELETE` | `/push/<id>` | Stop them ([13 §1.3](13-push.md#13-removing)) |

A record by id or address is a query: `{"versions": "all", "where": {"id": <id>}}`
or `{"where": {"author": …, "kind": …, "slot": …}}`.

### 1.3 Requests and responses

Bodies are JSON ([05 §1](05-encoding.md#1-json-and-canonical-form)),
`application/json`, except streams ([08 §10](08-queries.md#10-subscriptions)).

- **Compression:** relays MUST support `gzip` and `zstd`, and MAY support
  others:
  - They compress responses over 1 KB, and streams, in one that the request's
    `Accept-Encoding` allows. They flush streams after each stored record, with
    what's included for it before it, at `live`, and after each later message.
  - They take request bodies in them. Clients SHOULD compress those. A body
    in another encoding gets `415`, with an `Accept-Encoding` that lists what
    the relay takes
    ([RFC 9110 §12.5.3](https://www.rfc-editor.org/rfc/rfc9110#section-12.5.3)).
- Relays MUST serve HTTP/2 or HTTP/3, or a proxy in front of
  them does. Over HTTP/1.1, browsers open about six connections to a host, so
  few subscriptions.
- **Size:** relays MUST accept request targets up to 8,000 bytes and headers
  up to 8 KB. Longer queries use `POST` ([08 §1](08-queries.md#1-a-query)).
- Clients make one cacheable request per thing; relays SHOULD rate-limit by
  cost.

### 1.4 CORS

Relays MUST allow cross-origin requests to the information document and every endpoint
([CORS](https://fetch.spec.whatwg.org/#http-cors-protocol)):

- Every response, errors too: `Access-Control-Allow-Origin: *`,
  `Access-Control-Expose-Headers: *`.
- `OPTIONS` → `204` with `Access-Control-Allow-Origin: *`,
  `Access-Control-Allow-Methods: *`,
  `Access-Control-Allow-Headers: *, Authorization`,
  `Access-Control-Max-Age: 86400`.
- `Authorization` is named as `*` doesn't cover it.
- No cookies; auth is a header ([09 §7](09-authentication.md#7-relays)). A
  `GET` without it needs no preflight.

### 1.5 Caching

Standard HTTP caching ([RFC 9111](https://www.rfc-editor.org/rfc/rfc9111));
freshness is the relay's choice.

- Query answers carry `Vary: Accept`; streams `Cache-Control: no-store`.
  Behind a cache that ignores `Vary`, don't let it cache queries.
- Definitions never change, and are cached as files are ([14 §2](14-files.md#2-reading)).
- Answers that depend on who asked, as of kinds with readers
  ([08 §12](08-queries.md#12-readers)), MUST NOT be marked for shared caches: no
  `public`, no `s-maxage`.

### 1.6 Errors

```json error
{ "error": { "code": "key-missing", "message": "publish the key record first", "key": "bafkreig3y…3ekm" } }
```

Clients act on `code`. `message` is optional, for people. What else a code comes with
is in the table.

| Code | Status | Meaning |
| --- | --- | --- |
| `invalid` | `400` | Malformed or invalid |
| `auth-required` | `401` | Authenticate, or auth refused ([09 §7](09-authentication.md#7-relays)); sends `WWW-Authenticate: Ankh` |
| `blocked` | `403` | Author, client or file blocked ([14 §3](14-files.md#3-uploading)) |
| `restricted` | `403` | Identity or author not allowed, or the token is for other operations ([09 §8](09-authentication.md#8-operations)) |
| `key-revoked` | `403` | Key compromised, so nothing more is taken from it ([01 §8](01-keys.md#8-what-relays-and-clients-do)) |
| `key-expired` | `403` | Made after the key's `until` |
| `future` | `403` | Time >10 min ahead of the relay's clock (§2), or too far ahead to schedule (§7.1) |
| `challenge-required` | `403` | Meet one of `challenges` first ([10 §2](10-policy.md#2-challenges)) |
| `refused` | `403` | None of the relay's rules takes the record ([10 §1.1](10-policy.md#11-which-records-it-takes)), or it doesn't take files of the type ([14 §3](14-files.md#3-uploading)) |
| `key-missing` | `409` | No key record (§3); `key`: the record's `key` |
| `not-found` | `404` | No such definition (§4.1), file ([14 §2](14-files.md#2-reading)), scheduled record (§7.3) or registration ([13 §1.3](13-push.md#13-removing)) |
| `conflict` | `409` | The version it replaces isn't the current one (§2.1); `current`: the one that is |
| `deleted` | `410` | Record deleted; or its address, or all its author's or a deleter's records, deleted after it was first published ([04 §5](04-versions.md#5-deletion)) |
| `expired` | `410` | Expired ([04 §4](04-versions.md#4-expiration)) |
| `too-large` | `413` | Over a rule's `maxBytes` ([10 §1.1](10-policy.md#11-which-records-it-takes)), or another limit ([10 §1.2](10-policy.md#12-limits)) |
| `unsupported` | `422` | Query refused ([08 §13](08-queries.md#13-what-relays-index)); unsupported forms (§2); unsupported kind CID (§4); an endpoint for what the relay doesn't store (§5.1, [14 §1](14-files.md#1-relays-that-store-files)), or live channels that it hasn't ([15 §2](15-live.md#2-channels)) |
| `rate-limited` | `429` | Too many requests, subscriptions, scheduled records or registrations, or changes to a key's `since` ([01 §8.1](01-keys.md#81-undoing-what-a-stolen-key-did)); a live channel that's full, or one too many ([15 §3](15-live.md#3-joining)); see `Retry-After` |
| `failed` | `500` | Relay failure; `503` + `Retry-After` if temporary |

HTTP's own errors (`405`, `415`…) use `invalid`. Treat unknown codes by
status.

### 1.7 Schemas

Relays SHOULD link their answers to what describes them, for people who look
at one and tools that don't know Ankh, in `Link` headers
([RFC 8288](https://www.rfc-editor.org/rfc/rfc8288)):

```http
GET /.well-known/ankh HTTP/2
Host: relay.example.com

HTTP/2 200
Content-Type: application/json
Link: </ankh.schema.json#/$defs/info>; rel="describedby", </openapi.json>; rel="service-desc"
```

| `rel` | On | Links to |
| --- | --- | --- |
| `describedby` | Every answer whose body is JSON, errors too | The [JSON Schema](https://json-schema.org/) of that body, which may be a part of a file, named after a `#` |
| `service-desc` ([RFC 8631](https://www.rfc-editor.org/rfc/rfc8631)) | The information document | The [OpenAPI](https://spec.openapis.org/oas/v3.1.1.html) document of the relay's endpoints |

- The relay SHOULD serve both itself, at paths it chooses, so that they're of
  the version it runs. They can also describe what it adds, such as its own
  `meta` fields.
- They're for anyone: no authentication, and CORS as anywhere (§1.4).
- **Clients MUST work without them**, and MUST NOT take a schema's word over
  this specification's. What a schema says is the relay's own text, so a client
  that shows it shows it as plain text.

## 2. Publishing records

`POST /records`, body the record, the definitions it's checked against
([03](03-definitions.md)), and optionally what it `replaces` (§2.1):

```json publish
{ "record": { "id": "bafkreiccc3…", "kind": "bafkreicdfpvr74wghkuzxbkmme6odihlxiqqyy3jhgm657exz3wliy645q", … },
  "definitions": [{ "name": "riddle", "body": { "type": "object", "fields": { "question": { "type": "string", "max": 280 } } } }] }
```

`definitions` MUST hold, each once and in any order, the definitions of:

- the record's kind;
- the kind of every address the record names in a field with `deletes`
  ([04 §5](04-versions.md#5-deletion)).

**Every request carries all of them**, those of the protocol's own kinds
([03 §9](03-definitions.md#9-the-protocols-own-kinds)) included. If one is
missing, a relay MUST refuse the request as `invalid`, even if it has that
definition, or the record. So a request that lacks one fails on every relay,
not only on those that don't know the kind.

- Also `invalid`: a definition the record doesn't need, one given twice, an
  invalid one ([03 §8.2](03-definitions.md#82-a-definition)), or any
  other member.
- A relay finds which kind each is of by hashing its canonical form
  ([03 §2](03-definitions.md#2-kind-ids)). They needn't be sent in that form.
- A relay learns the kinds with the record. If it refuses the record, it MUST
  NOT learn them from it.
- Together they are at most `maxDefinitionBytes` in canonical form
  ([10 §1.2](10-policy.md#12-limits)), or `too-large`. A deletion that needs
  more is sent as several.

A relay MUST validate the record ([02 §8](02-records.md#8-validation)) before
storing or relaying it, copies from other relays included.

| Situation | Answer |
| --- | --- |
| Unsupported forms (member of a record, hash, DID method, key algorithm) | `unsupported`, not `invalid` |
| An `encryption-key` record whose `publicKey` is of an unsupported type, which it couldn't tell clients' `accept` applies to ([08 §7](08-queries.md#7-accept)) | `unsupported` |
| Definitions missing or not needed (checked first) | `invalid` |
| No key record (records signed by a root, or by `did:null:null`, need none) | `key-missing` |
| Its kind says `publish` `refuse` ([04 §4](04-versions.md#4-expiration)) | `invalid` |
| Key's `allow` doesn't match ([01 §4.1](01-keys.md#41-limited-keys)) | `invalid` |
| Key compromised / record made after the key's `until` | `key-revoked` / `key-expired` |
| Time >10 min in the future | `future`: it's taken once its time comes, or can be scheduled (§7) |
| None of the relay's rules takes it / the author isn't let in / it's too large | `refused` / `restricted` / `too-large` ([10 §1.1](10-policy.md#11-which-records-it-takes)) |
| The author must meet a challenge | `challenge-required` ([10 §2](10-policy.md#2-challenges)) |

**Records by nobody** ([02 §6](02-records.md#6-records-by-nobody)) have
no author to limit, so a relay limits the request instead:

- It SHOULD answer `auth-required` unless the request is authenticated
  ([09 §7](09-authentication.md#7-relays)), and limits and challenges
  ([10 §2](10-policy.md#2-challenges)) the identity it authenticates as, which
  may be one made for the relay
  ([10 §3](10-policy.md#3-identities-for-one-relay)).
- It MUST NOT limit, grant or count `did:null:null` as one author: that
  would let one sender stop everyone's.
- One for a place it already keeps, it takes from anyone
  ([10 §1.1](10-policy.md#11-which-records-it-takes)).

Then [04 §2](04-versions.md#2-storing-versions) applies. Stored:
`201`, `Location` = the query for its id ([08 §4](08-queries.md#4-versions)):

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

Kinds with `publish` `pass` ([04 §4](04-versions.md#4-expiration)): validated,
sent to subscriptions, `202` with `id` and any `unindexed`, no `Location`.

### 2.1 Replacing a version

A request may say which version its record takes the place of, so that no edit
is lost to one that was made without seeing it:

```json publish
{ "record": { "id": "bafkreieee5…ce", "slot": "", "updated": "2026-12-15T08:30:12.007Z", … },
  "definitions": [{ "name": "profile", … }],
  "replaces": "bafkreiddd4…b4" }
```

| `replaces` | The relay takes the record only if |
| --- | --- |
| absent | nothing more is asked: whatever is there |
| an id | that version is current at its address, or none is |
| `null` | no version is current at its address |

- With `replaces`, the record MUST also become the current version itself, by
  [04 §1](04-versions.md#1-addresses-and-versions).
- Otherwise the relay MUST NOT store it, and answers `conflict` with the
  version that is current:

  ```json error
  { "error": { "code": "conflict", "message": "another version is current", "current": "bafkreifff6…dy" } }
  ```

- A relay checks this last, in one step with storing the record, so that of
  two requests that replace one version, it takes one. A record it already has
  is a `duplicate`, and a deleted one `deleted`, whatever `replaces` says. So
  a request whose answer was lost can be sent again as it was.
- What is current is told only to those who may read it. If the request may
  not read the record, for its readers ([08 §12](08-queries.md#12-readers)), a relay answers one with
  `replaces` with `auth-required`, or `restricted` if it's authenticated.
- `invalid` with a regular record, or if it's neither `null` nor a well-formed
  CID.

**`replaces` isn't in the record, and isn't signed.** It's between one client
and one relay. Whoever passes a record on SHOULD leave it out, so every relay
that gets the same versions has the same one current.

**On `conflict`, a client:**

1. Gets the version `current` names.
2. If that is the version it edited or an older one, the relay lacks what the
   client has seen. It sends the same record again, with that id as
   `replaces`.
3. If not, someone changed it in the meantime. It makes the user's change to that
   version, signs the result, and publishes it with that id as `replaces`. If
   both changed the same thing, it MAY ask the user which to keep.

A client SHOULD send `null` for a record it believes to be the first at its
address, unless the slot is random. It SHOULD leave `replaces` out of what has
to be taken whatever is there, such as a key record that revokes a key.

## 3. Keys

A record's `key` is the slot of its key record
([01 §4](01-keys.md#4-key-records)), which only its author can have a key
record at. Its current version is all that checking a record takes
([01 §6](01-keys.md#6-a-keys-state)):

```json query
{ "where": { "kind": "<signing-key>", "slot": "bafkreig3y…3ekm" } }
```

| To get the key records | `where` has |
| --- | --- |
| Of many records, whoever wrote them | `"slot": {"$in": [<each one's key>, …]}` |
| Of all an identity's keys | `"author"`, and no `slot` |

Answers have key records only if asked: a client gets those it lacks.

- Key records are ~12 KB ([Sizes](../docs/rationale.md#sizes)) and seldom
  change, so clients SHOULD keep them.
- `include` ([08 §9](08-queries.md#9-includes)) gets them with a page. Use it
  when lacking most of a page's keys, as on a first load: it sends those the
  client has too.
- Asked for one key at a time, answers are shared by everyone's caches. One
  query for several is a single request, but few others ask for the same
  ones.
- A subscription ([08 §10](08-queries.md#10-subscriptions)) to the slots of
  the keys a client keeps brings their new versions, revocations among them.
- With a feed joined from follows ([08 §8](08-queries.md#8-joins)), the same
  subquery on `author` gets their key records, or profiles, at the same time
  as the feed.

### 3.1 What relays do with key records

- MUST refuse deletions of key records ([04 §5](04-versions.md#5-deletion)).
- MUST undo what they received from a compromised key after its `since`
  ([01 §8.1](01-keys.md#81-undoing-what-a-stolen-key-did)).
- MUST take key records without authentication: a request can only be
  authenticated once they're there. They may still challenge them
  ([10 §2](10-policy.md#2-challenges)).
- MUST keep the key records of every identity whose records they keep;
  others they MAY drop ([10 §3](10-policy.md#3-identities-for-one-relay)).
- MUST keep an identity's `homes` record as long as its key records
  ([11 §2](11-homes.md#2-finding-them)), and drop them together.
- Unknown key: `409 key-missing`; the client publishes the key record and
  retries. A relay MAY fetch it itself.

## 4. Kinds

A kind is the CID of its definition's canonical form
([03 §2](03-definitions.md#2-kind-ids)). Relays check records against it
([03 §8.1](03-definitions.md#81-a-record-against-its-kind)), and learn kinds
from the records published to them (§2).

They MUST ship with the protocol's own kinds
([03 §9](03-definitions.md#9-the-protocols-own-kinds)), whose rules they carry
out. Every other kind they can learn, and MAY ship with. Nothing a relay does
with one is by its name, so a new kind takes no new relay.

### 4.1 Serving definitions

A definition is a file: its exact canonical UTF-8 bytes
([05 §1](05-encoding.md#1-json-and-canonical-form)), whose CID is the kind. A
relay MUST serve that of every kind it has as it would any file
([14 §2](14-files.md#2-reading)):

```http definition
GET /ankh/files/bafkreic6n44bdyrchxr5jbcxpucik3wb4tff2g7pm3ptwg4amaxerntney HTTP/2

HTTP/2 200
Content-Type: application/json
Cache-Control: public, max-age=31536000, immutable
ETag: "bafkreic6n44bdyrchxr5jbcxpucik3wb4tff2g7pm3ptwg4amaxerntney"
…

{"body":{…},"deleters":[],"expires":"forbidden","key":"root","name":"signing-key",…}
```

- Its type is always `application/json`, also if it was uploaded as a file.
- **Uploading one teaches a relay nothing.** It learns kinds only from records
  (§2).
- MUST keep the definitions a record came with while it holds the record:
  passing the record on takes them. Deleting the file
  ([14 §6](14-files.md#6-deleting)) doesn't change that.
- A relay needn't have any other file. Whether it stores them is in its
  information document ([14 §7](14-files.md#7-what-it-says-of-itself)).

Anyone may fetch a definition from any relay or IPFS gateway that
has it, and check its hash. Any host of static files can have them too, each as a
file named `<kind>` in `/files/`, with whatever type it gives them. Relays don't learn the kinds of records
that are only sealed in others, so apps need the definitions of those
beforehand.

## 5. What every relay supports

Every relay but one for files alone (§5.1) MUST support all of this
([rationale](../docs/rationale.md#a-high-floor)):

- **HTTP:** the information document and the endpoints, HTTPS, HTTP/2, compression, CORS and caching (§1).
- **Records:** every member of one ([02 §2](02-records.md#2-the-envelope)), publishing (§2), kinds and their definitions (§4), key records
  (§3.1), records by nobody
  ([02 §6](02-records.md#6-records-by-nobody)), replacing a version (§2.1),
  expiration and deletion ([04 §4](04-versions.md#4-expiration), [04 §5](04-versions.md#5-deletion)),
  and scheduling (§7).
- **Algorithms:** every DID method, type of key and type of CID that `accept`
  has by default ([08 §7](08-queries.md#7-accept)).
- **Queries:** every member, operator, index mode and `meta` path in
  [08 §2](08-queries.md#2-filters) and
  [08 §13](08-queries.md#13-what-relays-index), one record of each author
  ([08 §5.1](08-queries.md#51-one-of-each-author)), joins
  ([08 §8](08-queries.md#8-joins)), subscriptions
  ([08 §10](08-queries.md#10-subscriptions)), counts
  ([08 §11](08-queries.md#11-counts)), also split by time
  ([08 §11.1](08-queries.md#111-splitting-by-time)), and includes
  ([08 §9](08-queries.md#9-includes)).
- **Push notifications** ([13](13-push.md)).
- **Access:** authentication ([09 §7](09-authentication.md#7-relays)), readers
  and unlisted records ([08 §12](08-queries.md#12-readers)).

Within its limits ([10 §1.2](10-policy.md#12-limits)) it MUST answer any such
query ([08 §13](08-queries.md#13-what-relays-index)).

Not refusals: short pages, `rate-limited`, requiring auth, challenges, and
records its rules don't take
([10 §1.1](10-policy.md#11-which-records-it-takes)). Optional: own `meta`
fields, more forms, whatever else its document names
([10 §1](10-policy.md#1-relay-information)), more encodings, higher limits,
keeping old versions longer. Storing files
([14](14-files.md)) is optional too, and relays SHOULD. So are live channels
([15](15-live.md)), an experimental draft, and being on Nostr (§5.2).

### 5.1 Relays for files alone

A relay that stores files, and whose rules take only key records
([14 §7](14-files.md#7-what-it-says-of-itself)), has nothing to be asked for.

- It MUST answer `unsupported` at `/query`, `/count`, `/scheduled` and `/push`. An empty
  answer would tell readers that someone has published nothing, and they'd ask no other
  relay ([11 §4](11-homes.md#4-reading)).
- It MAY refuse every other record as `refused`, also those that
  [10 §1.1](10-policy.md#11-which-records-it-takes) has a relay take whatever its
  rules say.
- It keeps key records as any service that takes tokens does
  ([09 §3.1](09-authentication.md#31-key-records)).
- The rest is as for every relay: its document, publishing, and all of §1.

No other relay may leave out any of §5, whatever it takes.

### 5.2 Relays that are on Nostr too

A relay MAY also be a [Nostr](https://github.com/nostr-protocol/nips) relay, at the same
host. So a Nostr relay can become an Ankh relay too, and everything that names it still
leads to it.

- **Its Nostr URL is its URL with `wss` for `https`,** whatever its `path`:
  `https://relay.example.com` is `wss://relay.example.com`. It
  MUST be there, with or without a `/` at the end. On loopback, `ws` stands for `http`.
- **Its information document MUST have a member `nostr`** ([10 §1](10-policy.md#1-relay-information)), an
  object, which may be `{}`. A relay without one isn't on Nostr. Clients MUST ignore members
  of it that they don't know. What its Nostr side does and asks is in its
  [NIP-11](https://github.com/nostr-protocol/nips/blob/master/11.md) document, at the same
  URL.
- **Its NIP-11 document SHOULD have a member `ankh`,** an object, which may be `{}`. It tells
  Nostr clients that there's an Ankh relay at that URL, with `https` for `wss` and no `/` at
  the end. It's only a hint: a client that finds it fetches Ankh's document, which counts. One
  that doesn't find it MAY try that anyway, as not all Nostr software can add it. A Nostr
  relay whose URL has a path can't be an Ankh relay there.
- It MUST take WebSockets over HTTP/1.1 there, beside HTTP/2 or HTTP/3 (§1.3), as many
  Nostr clients open them only so.
- A `GET` of `/` may be for a page or for the NIP-11 document, so answers to it
  carry `Vary: Accept`.
- **The two are apart.** Ankh's rules, tokens, challenges and deletions say nothing of Nostr
  events, nor Nostr's of records. A relay MAY make records of events, or the other way
  round, but `nostr` doesn't say that it does.
- It's still a whole Ankh relay: it does all of §5, or of §5.1 if it's for files alone.

## 6. Syncing

How a relay gets the records another has. A client with a copy of its own does
the same. There are two ways, and it takes both to miss nothing:

| | Finds | Costs |
| --- | --- | --- |
| Following (§6.1) | What the other stores from now on | Every id, also of what it has |
| Comparing (§6.2) | Whatever is missing, however old | Little, if little is missing |

Either is of what one query matches: a kind, some authors, or with
`{"where": {}}` all that's public. Each asks only for what it lacks itself, so
two relays that want the same records each ask the other.
[Several relays](../docs/several-relays.md) says when to do which, and how to read
from many at once.

### 6.1 Following

Subscribe from the last `meta.seq` read
([08 §10](08-queries.md#10-subscriptions)). It can't find what was
missed before then, such as a record that was refused for want of its key, or
lost with a disk.

### 6.2 Comparing

1. **Ask for a count of the query, split**
   ([08 §11.1](08-queries.md#111-splitting-by-time)), such as in 16:

   ```json count-query
   { "where": { "kind": "<post>" }, "split": 16 }
   ```

2. **Fingerprint your own** records that match the query, over the same ranges.
   The first range starts where what you asked for does, and the last ends
   where it does, whatever `from` says. A range whose fingerprint is the same has nothing you lack.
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

4. **Once a range has no more than a page of records**, or didn't split, ask for
   their ids, and see which you lack:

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

5. **Get those by id**, with `"versions": "all"`, and the definitions you lack
   (§4.1), and take them as if they were published to you (§2): key records
   first, then deletions, then the rest.

Each request stands alone. The relay asked keeps nothing between them, and one
may stop at any of them, or go on with another relay.

- **Remember what you don't keep.** A record you refuse, or an old version you
  dropped, makes its range differ every time. Keep its id and `updated`, and
  count it in your own fingerprints. Limit how many you keep for each relay.
- **A range can differ because you have more**, and then nothing in it is missing.
- **Compare what's recent often, and everything seldom.** Most of what's missing
  is recent, and the first split may read the id of all that matches.
- Compare `"current"` versions, the default. Relays keep different old ones
  ([04 §2](04-versions.md#2-storing-versions)), so with `"all"` they'd never
  match.
- What only its readers may read is compared by asking as one of them
  ([08 §12](08-queries.md#12-readers)).
- The other relay may lie, but only to hide what it has: a fingerprint decides
  what to ask for, never what to take.

## 7. Scheduled records

A record can be signed now and published later, though its author's devices are
off by then. It's a record like any other, whose time
([02 §2.7](02-records.md#27-updated)) is still to come. A relay **holds** it,
and publishes it when that time comes.

| Request | Does |
| --- | --- |
| `POST /scheduled` | Schedules a record (§7.1) |
| `GET /scheduled` | Lists those of the identity (§7.3) |
| `GET /scheduled/<id>` | Gives one whole (§7.3) |
| `DELETE /scheduled/<id>` | Cancels one (§7.3) |

All need authentication ([09 §7](09-authentication.md#7-relays)), or get
`auth-required`. Their answers MUST have `Cache-Control: no-store`.

**A scheduled record is of the identity that scheduled it**, by the key that
signed the request's `auth` record. **A limited key**
([01 §4.1](01-keys.md#41-limited-keys)) sees and cancels only what it scheduled
itself: to it, others don't exist.

**Until it's published, the relay doesn't have the record**, as far as anyone
else can tell: it's in no answer, count or stream, its `meta.seq` and
`meta.received` aren't given yet, and a kind the relay knows only from it isn't
served (§4.1).

### 7.1 Scheduling

`POST /scheduled` takes what `POST /records` does (§2), `replaces` too:

```json publish
{ "record": { "id": "bafkreiccc3…", "kind": "<post>", "published": "2026-12-31T23:59:59.000Z", "updated": "2026-12-31T23:59:59.000Z", … },
  "definitions": [{ "name": "post", … }] }
```

The relay checks it as if it were published at its time, and refuses it as §2
says, but:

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

If the relay holds the record for the identity already, or it's published, it
answers `200` with `duplicate`. If it still waits, the later request's
`replaces` takes the place of the first's.

- **Challenges** ([10 §2](10-policy.md#2-challenges)) are asked now, and never
  when it's published.
- A key signs nothing after its `until`, so nothing can be scheduled for later
  than that. Renew the key first
  ([01 §7](01-keys.md#7-changing-and-revoking-keys)).
- **An edit SHOULD say what it `replaces`** (§2.1). Without that, it undoes
  whatever its author changes between now and then.

### 7.2 When its time comes

The relay MUST NOT publish a record before its time, by its own clock, and
SHOULD as soon as it comes. If it couldn't then, it does so once it can. Of
several that are due, the earliest goes first.

**It checks the record again, as if the identity that scheduled it had just
sent it** to `POST /records`, with the `replaces` it has. The key may have been
revoked since, say.

- **If it's taken,** it's stored, or only passed on, as any other is. It's
  scheduled no longer.
- **If it's refused, it failed.** The relay doesn't try again. It keeps the
  record in the list with its error (§7.3), for at least 30 days unless it's
  canceled.

If the record is published by another request, it's scheduled no longer either.

### 7.3 Listing and canceling

`GET /scheduled` lists those that wait and those that failed, the earliest
first:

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

- `GET /scheduled/<id>` gives one as it was sent: its `record`, `definitions`
  and any `replaces`. Another of the user's devices can show and change it.
- `DELETE /scheduled/<id>` cancels it, or clears one that failed. It answers
  `204`, without a body.
- Either answers `not-found` for one that isn't there, or is published by now.

**Canceling isn't deleting.** Nothing is published, so nobody learns that there
was a record, and it can be scheduled again. A record that's published by now
takes a deletion ([04 §5](04-versions.md#5-deletion)).

**To change one,** a client signs another and schedules it, then cancels the
first. In that order, a failure between the two loses nothing.

**Deleting everything cancels too.** A relay that takes an erasure
([04 §5.1](04-versions.md#51-deleting-everything)) MUST also cancel, of those the
identity scheduled, each that the erasure would delete if it were published
already, whatever its time, and those by nobody.

### 7.4 What clients do

- Schedule a record on each relay that it goes to
  ([11 §3](11-homes.md#3-publishing)), and cancel it on each. The copies are one
  record, so nobody sees it twice.
- Afterwards, look in the list for any that failed, and tell the user.
- Schedule a record by nobody as an identity made for the relay
  ([10 §3](10-policy.md#3-identities-for-one-relay)), or the relay learns whose
  it is.

### 7.5 Security considerations

- **The relay can read what it holds**, and could show it to others early.
  Other relays refuse it until its time, but people needn't. What must not be
  known before then shouldn't be scheduled.
- **Canceling is up to the relay.** It has a signed record, which it could
  publish anyway, and so could anyone it gave it to. A deletion after the
  record's time takes that back.
- **A stolen key can schedule records**, for after the theft is noticed.
  Revoking it as `compromised` stops them, and its owner's own: those fail, and
  have to be signed again with another key.

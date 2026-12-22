# 05 Relays

Relays speak HTTP. A relay is a base URL with a fixed set of endpoints under
it: clients publish records with `POST`, fetch them by id or by query with
`GET`, and follow a query live by asking for its answer as a stream of
Server-Sent Events. Requests
and responses are JSON, compressed on the wire, and queries use a filter
syntax modeled on MongoDB's (§2.2).

Being plain HTTP, relays work with what the web already has: `fetch` in
browsers, `curl`, CDNs and caches, load balancers, and any web server's logs.

## 1. HTTP

### 1.1 Relay URLs

A relay is named by its **base URL**: an `https` URL with no user
information, query or fragment, and no `/` at the end. It may have a path, so
that one host can serve several relays, or a relay next to a website:

```
https://relay.example.com
https://example.com/ankh
```

A relay URL is written in one form, so that relay URLs compare as strings:
the scheme and host in lowercase, no default port, and the path normalized
as [RFC 3986 §6.2.2](https://www.rfc-editor.org/rfc/rfc3986#section-6.2.2)
says. Relays MUST use HTTPS, except that clients MAY use `http` for a relay on
a loopback address, for development.

### 1.2 Endpoints

The URL of each endpoint is the base URL followed by its path:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/info` | The relay's information document (§5). |
| `POST` | `/records` | Publish a record (§2.1). |
| `GET`, `POST` | `/query` | The stored records that match a query (§2.2), and, asked for as a stream, then new ones as they arrive (§2.5). |
| `GET`, `POST` | `/count` | How many records match a query (§2.6). |
| `GET`, `PUT` | `/kinds/<kind>` | The definition of a kind, at the kind; and giving the relay one (§6). |

So the relay at `https://example.com/ankh` takes records at
`https://example.com/ankh/records`, and serves the definition of the kind
`bafkreifhkoox…` at `https://example.com/ankh/kinds/bafkreifhkoox…`. Relays MUST serve every endpoint. The base
URL itself, and every other path, are the operator's to use as they like,
for example for a web page about the relay.

There is no endpoint for a record by id, or for an address. Each is a query
(§2.2), `{"versions": "all", "where": {"id": <id>}}` or
`{"where": {"author": …, "kind": …, "slot": …}}`, with one URL, cached like
any other answer (§1.5). A second path for the same
answer would be a second cache entry, and a path clients would have to know
to use.

### 1.3 Requests and responses

Request and response bodies are JSON objects ([01 §1](01-encoding.md#1-json-and-canonical-form))
with `Content-Type: application/json`, except the answer to a query asked for
as a stream, which is `text/event-stream` (§2.5). A kind's definition at
`/kinds/<kind>` is JSON too, as the exact bytes the kind names (§6).

**Compression.** Records are large, mostly because of their signatures
([Sizes](../docs/rationale.md#sizes)), and much of what's in them (authors,
keys, kinds) repeats from one record to the next, so it compresses
well.

- Relays SHOULD compress responses with whichever of `zstd`, `br` and `gzip`
  the request's `Accept-Encoding` allows, and clients that set the header
  themselves SHOULD offer all three. Browsers set it for them.
- HTTP gives a client no way to learn which encodings a server accepts in a
  request, so a relay lists them in its information document (§5). Clients
  SHOULD compress request bodies with one of them, with `Content-Encoding`.
  A relay answers `415` to an encoding it doesn't accept.
- Relays SHOULD compress streams (§2.5) too. A stream is one response, with
  one compression context, so its records compress together as an answer's
  do. A relay that compresses one flushes at `live` and after each message
  that follows, so the compression doesn't hold records back; the stored
  records before `live` need no flush between them.

**Versions of HTTP.** Relays SHOULD serve HTTP/2 or HTTP/3. Over HTTP/1.1 each
open subscription holds a connection, and browsers open at most six to a
host.

**Size.** Relays MUST accept request targets, the path and query of the URL,
of up to 8,000 bytes, as [RFC 9110 §4.1](https://www.rfc-editor.org/rfc/rfc9110#section-4.1)
recommends, and request headers of up to 8 KB in all. Longer queries are sent
with `POST` (§2.2).

**Many small requests.** Over HTTP/2 and HTTP/3 a client's requests to a
relay share one connection and run at once: TLS is negotiated once, and a
header repeated on every request, such as `Authorization`, is compressed to a
few bytes after the first. So clients make one request per thing they want,
such as a count for each post on screen (§2.6), rather than batching, and
each request keeps a URL of its own that a cache can answer. Relays SHOULD
therefore limit clients by what their requests cost (queries run, index
entries read, records sent), not by how many requests they make, and refuse
the rest with `rate-limited` and `Retry-After`.

### 1.4 CORS

Web clients talk to relays directly, from any origin, so relays MUST allow
cross-origin requests to every endpoint, by the
[CORS protocol](https://fetch.spec.whatwg.org/#http-cors-protocol):

- Every response, errors included, carries
  `Access-Control-Allow-Origin: *` and
  `Access-Control-Expose-Headers: Location, ETag, Retry-After, WWW-Authenticate`.
- A preflight request (`OPTIONS`) is answered with `204` and
  `Access-Control-Allow-Origin: *`,
  `Access-Control-Allow-Methods: GET, POST, PUT`, with `QUERY` for a relay
  that takes it (§2.2),
  `Access-Control-Allow-Headers: Authorization, Content-Type, Content-Encoding, Last-Event-ID`
  and `Access-Control-Max-Age: 86400`. The headers are listed by name,
  because `*` doesn't cover `Authorization`.
- Relays don't use cookies, or any other credentials a browser keeps.
  Authentication is a header the client sets itself (§4), so `*` is enough,
  and clients make requests without credentials.

A `GET` without `Authorization` needs no preflight at all, which, with
caching (§1.5), is why queries are made with `GET` (§2.2).

### 1.5 Caching

Answers can be cached with ordinary HTTP caching
([RFC 9111](https://www.rfc-editor.org/rfc/rfc9111)), by browsers and CDNs, so
that many clients asking the same thing needn't all reach the relay. Each
query has one URL (§2.2), so every client that asks the same question shares
a cached answer. Relays say what may be cached, and for how long, with
`Cache-Control`, and may give answers an `ETag`, so that clients and caches
can check whether an answer has changed with `If-None-Match`. How long an
answer stays fresh is the relay's choice. A record never changes, but an
answer holding it can: a relay stops returning a record once it is deleted
or expires (§2.2), and caches keep serving it until the answer goes stale. So
freshness is as long as the relay is willing to see a deletion take effect.

A query is answered as JSON or as a stream depending on the request's
`Accept` (§2.5), so relays send `Vary: Accept` with every answer to a query,
and streams with `Cache-Control: no-store`. A cache that ignores `Vary`, as
CDNs configured to cache everything by URL do, can serve a cached JSON answer
to a client that asked for a stream, so a relay behind one doesn't let it
cache answers to queries.

What a relay serves at `/kinds/<kind>` never changes, since the kind is a
hash of it, so relays mark it `public, max-age=29030400, immutable`, with the
kind as its `ETag` (§6).

An answer that depends on who asked, as answers that reach into a space do
([11 §6.4](11-spaces.md#64-caching)), MUST NOT be marked for shared caches:
not `public`, and without `s-maxage`. Shared caches don't reuse answers to
requests with `Authorization` unless they're told they may
([RFC 9111 §3.5](https://www.rfc-editor.org/rfc/rfc9111#section-3.5)).

### 1.6 Errors

A relay that refuses a request answers with an error status and a JSON body
saying why:

```json
{ "error": "missing", "message": "publish the versions it replaces first", "missing": ["bafkreibbb2…44"] }
```

- `error` is a code from the table below, for software. Clients act on the
  code, since several share a status.
- `message`, optional, is for people.
- Some codes add members of their own, as the table says.

| Code | Status | Meaning |
| --- | --- | --- |
| `invalid` | `400` | The request, the record or the query is malformed or invalid. |
| `auth-required` | `401` | The request has to be authenticated, or its authentication was refused (§4). The response carries `WWW-Authenticate: Ankh`. |
| `blocked` | `403` | The relay doesn't take records from this author, or requests from this client. |
| `restricted` | `403` | The authenticated identity, or the record's author, isn't allowed to do this. |
| `key-revoked` | `403` | The record's key has been revoked, and the record was made after, or the key was compromised and the root didn't endorse the record ([03 §5](03-keys.md#5-what-relays-and-clients-do)). |
| `key-expired` | `403` | The record was made after its key's `until` time ([03 §5](03-keys.md#5-what-relays-and-clients-do)). |
| `future` | `403` | The record's time is more than ten minutes after the relay's clock (§2.1). |
| `work-required` | `403` | The record has less work ([04 §1.3](04-records.md#13-proof-of-work)) than the relay asks for its kind (§5). `work` is the number of bits it asks for. |
| `kind-refused` | `403` | The relay doesn't take records of this kind, or this definition (§6). |
| `missing` | `409` | The record replaces versions the relay doesn't have (§2.1). `missing` lists their ids. |
| `key-missing` | `409` | The relay doesn't have the key record for the record's key (§3). `key` is the record's `key`, the key record's slot. |
| `kind-missing` | `409` | The relay doesn't have the definition of the record's kind (§6). `kind` is the kind. |
| `not-found` | `404` | No definition is at this path: the relay doesn't have the kind, or the path goes under one (§6.1). |
| `space-missing` | `409` | The relay doesn't have the space the record is in, or won't say it does, since the request may not see it ([11 §6.1](11-spaces.md#61-publishing)). `space` is the space's address. |
| `deleted` | `410` | The record was deleted, or its address was deleted after it was made ([04 §8](04-records.md#8-deletion)). |
| `expired` | `410` | The record has expired ([04 §7](04-records.md#7-expiration)). |
| `too-large` | `413` | The record or the request is over the relay's limits (§5). |
| `unsupported` | `422` | The relay won't answer the query, or it's over the relay's limits (§2.4); or the record is in forms the relay doesn't support, such as another hash function or DID method (§2.1); or the kind is a CID of a codec or hash function it doesn't support (§6). |
| `rate-limited` | `429` | Too many requests, or too many open subscriptions. `Retry-After` says when to try again. |
| `error` | `500` | The relay failed. With `503` and `Retry-After`, it's unavailable for a while. |

Errors HTTP defines for itself, such as `405` for a method an endpoint doesn't
take and `415` for an encoding the relay doesn't accept, carry the code `invalid`. A client treats a code it doesn't know by its status.

## 2. Records and queries

### 2.1 Publishing, forks and merges

A client publishes a record by `POST`ing it to `/records`:

```http
POST /records HTTP/2
Host: relay.example.com
Content-Type: application/json
Content-Encoding: zstd

{"id": "bafkreiccc3…", "author": "did:key:uoCQVf6g…tppw", …}
```

A relay MUST validate it ([04 §2](04-records.md#2-validation)) before storing
or relaying it. If the record is unsupported, written in forms a later
version adds that the relay can't check, such as an id of another hash
function, an author of another DID method or a key of another algorithm, it
answers `unsupported`, not `invalid`, so that the client knows the relay is
older than the record rather than the record malformed:

```json
{ "error": "unsupported", "message": "this relay doesn't support the DID method web" }
```

If the record is unresolved because the relay lacks the
definition of its kind, it answers with `kind-missing` (§6); if it lacks its
key record, with `key-missing` (§3). If it lacks both, it answers
`kind-missing` first. A record its key's `allow` doesn't match is invalid
([03 §1.1](03-keys.md#11-limited-keys)), and gets `invalid` like any other,
even if its signature checks. If the record's key is revoked or
past its `until`, the relay takes it only if it was made before, by its
time ([04 §1](04-records.md#1-format)), or, for a compromised key, if the root endorsed it; otherwise it
answers `key-revoked` or `key-expired`
([03 §5](03-keys.md#5-what-relays-and-clients-do)). If the record is in a
space, the relay checks that the request may see the space and that the
record's author may publish there
([11 §6.1](11-spaces.md#61-publishing)). Records copied from
another relay are judged the same way as new ones.

A relay refuses a record whose time ([04 §1](04-records.md#1-format)) is more
than ten minutes after its own clock, with `future`. Whoever signs a record
chooses its time, and nothing but the relays' clocks stops a record dated
next year from heading every feed sorted by time until then, or a deletion
dated next week from removing every version its address gets meanwhile
([04 §8](04-records.md#8-deletion)). The record isn't invalid: once its time
comes, the relay takes it. Records dated in the past are taken, as imports
and copies from other relays are.

A relay then applies the rules for storing versions
([04 §6.4](04-records.md#64-rules-for-storing-versions)). When it stores the
record, it answers `201 Created`, with the URL of the query for the record by
its id (§2.2) in `Location`:

```http
HTTP/2 201
Location: https://relay.example.com/query?q=%7B%22versions%22%3A%22all%22%2C%22where%22%3A%7B%22id%22%3A%22bafkreiccc3…%22%7D%7D
Content-Type: application/json

{ "id": "bafkreiccc3…" }
```

| Member | Meaning |
| --- | --- |
| `id` | The record's id. Always present. |
| `duplicate` | `true` if the relay already had the record. The status is then `200`. |
| `forked` | The address's other heads, when the record didn't replace them all (below). |

A record of a kind that isn't stored ([04 §7](04-records.md#7-expiration)) is
validated the same way, passed to the subscriptions it matches (§2.5), and
answered `202 Accepted`, with its `id` and no `Location`: there is no query
that would find it.

The rest of this section is about addressable records. When the record's `prev` names versions the relay doesn't have (it never
received the earlier versions of an edit, or one branch of a merge), the
relay answers `409` with `missing`, listing their ids:

```json
{ "error": "missing", "message": "publish the versions it replaces first", "missing": ["bafkreibbb2…44"] }
```

The client publishes those versions, oldest first, fetching them from other
relays if it must, and tries again.

When the relay accepts a record that doesn't replace every head at its
address (an edit of a version that was already replaced, or a second first
version), the address forks ([04 §6.1](04-records.md#61-addresses)). The relay
says so with `forked`, the ids of the address's other heads:

```json
{ "id": "bafkreiccc3…", "forked": ["bafkreibbb2…44"] }
```

The client fetches those heads, merges its change with theirs, and publishes
a version whose `prev` names them all, its own record included. Where Nostr
lets the last write win, a client that edits without having seen the latest
version learns so at once, and nothing either device wrote is lost meanwhile.

`forked` lists the other heads when the relay stored the record, and only
then: publishing the same record again answers `duplicate` without it. A
client that lost the first answer can't take the missing `forked` to mean
the address has one head; it queries the address's heads (§2.2) instead.

### 2.2 Queries

A client sends a query to `/query`, preferably with `GET`, in the URL
parameter `q`:

```sh
curl -G https://relay.example.com/query \
  --data-urlencode 'q={"limit":20,"where":{"body.topics":"ankh","kind":"bafkrei…"}}'
```

**One URL for each query.** A cache finds an answer by the exact bytes of its
URL, so two ways of writing the same query would be two entries, and clients
that wrote queries their own way would never share an answer. So a query has
exactly one URL, and relays refuse every other:

- `q` is the query's canonical form ([01 §1](01-encoding.md#1-json-and-canonical-form)),
  which every client already makes to check signatures.
- It is percent-encoded byte by byte: each UTF-8 byte is written as itself if
  it is one of RFC 3986's unreserved characters, `A`–`Z`, `a`–`z`, `0`–`9`,
  `-`, `.`, `_` and `~`, and otherwise as `%` and two uppercase hex digits.
  That is what Python's `quote(s, safe="")` does. JavaScript's
  `encodeURIComponent` leaves `!`, `'`, `(`, `)` and `*` as they are, and
  `curl --data-urlencode` writes a space as `+`, so clients using them fix
  those up. A space is `%20`, never `+`.
- `q` comes first, then `after` if the client wants a later page (below), and
  there are no other parameters.

A relay answers `400` with `invalid` to a query URL in any other form, even
one it could read. The [test vectors](../ref/vectors/) give query URLs in
the one form and in others.

A query whose URL would be longer than 8,000 bytes (§1.3), such as one with a
long `$in`, is sent with `POST` instead, as the body, in any JSON form. A
relay MAY refuse a `POST` of a query that would fit in a URL, with `invalid`,
so that its answers can be cached:

```http
POST /query HTTP/2
Host: relay.example.com
Content-Type: application/json

{"where": {"kind": "<post>", "author": {"$in": ["did:key:uoCQVf6g…tppw", …]}}}
```

A relay MAY also take the query in the body with `QUERY`
([RFC 10008](https://www.rfc-editor.org/info/rfc10008)), which means what this
`POST` does, a query that is safe and can be repeated, and is answered the same
way. It is new, and not every proxy passes it, so a relay that takes it says
so in its information document, with `queryMethod` (§5), clients use it only
with those, and relays take `POST` all the same.

All are answered the same way, but only a `GET` can be cached (§1.5), and
only a `GET` without `Authorization` is made without a CORS preflight
(§1.4). The relay answers `200` with the matching records in order, and a
cursor if there are more (below), and with `keys`, the key records to check
them (§3.1):

```json
{ "records": [{ "id": "bafkreiccc3…", … }, { "id": "bafkreibbb2…44", … }], "next": "c2FtcGxl" }
```

or refuses the query with an error (§1.6), such as `invalid` or
`unsupported` (§2.4). A client that asks for the answer as a stream, with
`Accept: text/event-stream`, gets the same records and then each new one that
matches as it arrives (§2.5).

A query is a JSON object:

```json
{
  "where": { "kind": { "$in": ["<post>", "<repost>"] }, "author": { "$in": ["did:key:uoCQVf6g…tppw", "did:key:uoCQ1CJy…dKsw"] } },
  "sort": { "published": -1 },
  "limit": 50
}
```

| Member | Required | Meaning |
| --- | --- | --- |
| `where` | yes | Which records match: a filter, modeled on MongoDB's, below. `{}` matches everything. |
| `sort` | no | One field and a direction, `1` (ascending) or `-1` (descending): `published`, `updated`, or a body path the kinds index `sort` ([04 §5.4](04-records.md#54-indexes)); or `{"meta.score": -1}`, best matches first, with `$text`. Any other is `invalid`. The default is `{"published": -1}`, or `{"updated": -1}` with `versions: "all"`. |
| `limit` | no | At most this many records. A relay returns no more than its own `maxLimit`, and `defaultLimit` when `limit` is absent (§5). |
| `versions` | no | `"heads"` (the default) or `"all"`. |
| `fields` | no | What to send of each record, and which `meta` values to send with it (Fields, below). Without it, each record is sent whole. |
| `accept` | no | What the client can check: the DID methods, types of key and CIDs of the records it can take (Accept, below). Without it, what this version of Ankh defines. |
| `keys` | no | `true` to send with the page the key records that check its records (§3.1), in a member `keys` of the answer. The default is `false`. |
| `maxBytes` | no | The largest record to send, in bytes of its canonical form (Sizes, below). Without it, records of any size. |

No other members are allowed.

**Accept.** A later version of Ankh may add types of key, hash functions,
codecs and DID methods ([01](01-encoding.md), [02 §1](02-identity.md#1-the-identity)),
and a client written before it can't check records that use them. So a
query says what the client can check, and a relay sends only records it can,
leaving out each record that would be unsupported to the client for what
it names ([04 §2](04-records.md#2-validation)):

```json
{ "where": { "kind": "<post>" },
  "accept": { "did": ["key"], "root": ["slhdsa-sha2-128s-pub"], "alg": ["falcon-512-pub"], "cid": ["raw/sha2-256"] } }
```

| Member | Holds | A record is sent only if | Without it |
| --- | --- | --- | --- |
| `did` | DID methods, as the DID writes them | its `author`'s method, and its `space`'s owner's, is one of them | `["key"]` |
| `root` | types of root key, as multicodec names ([01 §4](01-encoding.md#4-algorithms)) | its `author`'s root, and its `space`'s owner's, is of one of them | `["slhdsa-sha2-128s-pub"]` |
| `alg` | types of signing key, as multicodec names | the key that signed it is of one of them, unless it is a key record, which its root signed | `["falcon-512-pub"]` |
| `cid` | types of CID, codec, hash function and any length ([01 §2](01-encoding.md#2-hashing)) | its `id`, its `kind`, its `key` (the slot, in a key record), each element of its `prev` and its `space`'s kind are of one of them | `["raw/sha2-256"]` |

- **The defaults are fixed.** A member that is absent means what this
  version of Ankh defines, the values in the table, and always will: a
  later version that adds a type of key doesn't add it to them. So a client
  that never says `accept` gets only what it was written to check, and a
  client that wants more names everything it can check, old and new.
- **Unknown values are ignored.** A relay drops the values it doesn't know,
  and answers as if the client had named only the rest, so a client written
  after it still gets what both know. A member left empty, or with only
  values the relay doesn't know, lets no record through that it decides: an
  empty `alg` leaves only key records.
- **Unknown members are ignored.** `accept` is the one object in a query
  whose members a later version may add to without old relays refusing the
  query. Each member this specification defines is an array of strings, and
  any other value is `invalid`.
- **It applies to everything the query reads**: the records it returns, the
  records its subqueries select from (§2.3), the records a subscription sends
  (§2.5), those a count counts (§2.6) and the key records sent with `keys`
  (§3.1).

A key record is signed by its author's root, so `root` decides it, not
`alg`: a client that names only `"alg": ["falcon-512-pub"]` still gets the
key records it needs to check what it receives. A key record that issues a
key of a type the client can't check is sent all the same, since the client
can check the key record, but the records the key signs aren't sent.

**Paths.** A filter names a record's members by their names (`author`,
`kind`, `slot`, `published`…), body fields by dotted paths from `body`
(`body.topics`, `body.image.width`), and what the relay knows about the
record by dotted paths from `meta` (`meta.bytes`, below). A path through an
array of objects reaches into each of them (`body.media.url`). A body path is
found only in records whose kind indexes it
([04 §5.4](04-records.md#54-indexes)), as below. Examples write kinds as
`<post>` for the id of a kind named `post`
([04 §1](04-records.md#1-format)).

**Meta.** A query runs over each record as if it had one more member,
`meta`, holding what the relay knows about it: what can be read from the
record, such as its size, and what only the relay can say, such as when it
received it. No record has a member named `meta`
([04 §1](04-records.md#1-format)), so the name is the relay's, and its paths
work wherever a record's do: in conditions, in `$select`
(§2.3) and in `fields`, where they ask the relay to send the values (below).
This specification defines these:

| Path | Type | Value | Given by |
| --- | --- | --- | --- |
| `meta.address` | string | An addressable record's address, as its `ankh:` URI ([01 §8](01-encoding.md#8-uris)): the same for every version at it. Absent in a regular record. | every relay |
| `meta.bytes` | integer | The record's size in bytes of its canonical form ([01 §1](01-encoding.md#1-json-and-canonical-form)), `sig` and all, as `maxRecordBytes` measures it (§5). | every relay |
| `meta.work` | integer | The record's work, the leading zero bits of its id's hash ([04 §1.3](04-records.md#13-proof-of-work)). | relays that list it (§5) |
| `meta.received` | timestamp | When this relay stored the record. | relays that list it |
| `meta.score` | integer | How well the record matches the query's `$text`, higher better, on the relay's own scale: for `sort` and `fields` only, with `$text` (Full text, below). | relays that answer `$text` |

A relay may give fields of its own, such as the language it detects in a
record's text or how likely it judges a record to be spam, and lists them in
its information document with their types (§5). Their names follow the
rules for body fields ([04 §1.1](04-records.md#11-the-body)). A query that
names a `meta` field the relay doesn't give is refused with `unsupported`.

A client can check the first three itself, from the record. The others are
the relay's claims, as counts are (§2.6). None of them is part of the record
or its signature, and filters on one record by itself, such as a key's
`allow` ([03 §1.1](03-keys.md#11-limited-keys)), can't use them.

`meta.address` makes an address something a query can compare: so
`{"meta.address": "ankh:did:key:uoCQ1CJy…dKsw/<article>/why-ankh"}` finds what
its `author`, `kind` and `slot` do, and an address in a slot compares with
the record it names (§2.3).

**Sizes.** Ankh sets no limit on a record's size
([01 §9](01-encoding.md#9-limits)), so a client protects itself by asking
only for what it can take, with `maxBytes`: the relay sends no record larger,
in bytes of its canonical form, `sig` and all, as `meta.bytes` measures it.
A client that takes records of at most 16 KB:

```json
{ "where": { "kind": "<post>" }, "maxBytes": 16384 }
```

- It bounds what is **sent**: the records of an answer and of a stream, and
  with `keys` the key records (§3.1). A record whose key records aren't all
  within it isn't sent either, as it couldn't be checked; a key record is
  about 12 KB, so a client asking for keys sets `maxBytes` above that.
- It doesn't bound what a query reads to choose by: a subquery (§2.3)
  selects from records of every size, so a follow list too large to send
  still chooses a feed, and a feed never loses people for it.
- A count (§2.6) sends no records, so a count with `maxBytes` is `invalid`.

`meta.bytes` is the same size as a value to ask about, a condition like any
other, where `maxBytes` is a limit on the whole answer: so
`{"$or": [{"author": …}, {"meta.bytes": {"$lte": 2048}}]}` lets the people a
client follows through at any size, and strangers only when small.

What forms it can check it says with `accept` (above), the one way a query
names forms: there are no `meta` paths for a record's DID method, types of
key or types of CID. A relay can ignore what it was asked, so a client still
checks what it receives, and stops reading an answer that runs past what it
expected.

**Matching.** A filter is an object. Its members are ANDed. A member whose
value is a string, integer or boolean matches records where the field equals
it; a member whose value is an object of operators applies them all:

| Operator | Matches when the field… |
| --- | --- |
| `$eq` | equals the value |
| `$ne` | doesn't equal the value, or is absent |
| `$in` | equals any of the values in an array, or of a subquery (§2.3) |
| `$nin` | equals none of them, or is absent |
| `$all` | is an array containing every one of the values |
| `$gt`, `$gte`, `$lt`, `$lte` | is greater or less than the value; the bounds in one condition are met by the same value |
| `$exists` | is present (`true`) or absent (`false`) |
| `$elemMatch` | is an array with at least one element matching the filter given, so that several conditions hold for the same element |
| `$not` | doesn't match the operators given |
| `$prefix` | contains a word starting with the given text, for autocomplete |

Full-text search is `$text`, which applies to a whole record rather than to
one field, so it goes at the top level of `where` (Full text, below).

The syntax is modeled on MongoDB's, so it reads as developers expect, but
this section, not MongoDB, says what a filter means. Where they differ:
`$in` and `$nin` take subqueries (§2.3); a condition on a body path a
record's kind doesn't index is unknown, not false (Unindexed paths, below);
the bounds of a range in one condition are met by one value (below);
`$text` goes only at the top level, and `$prefix` is Ankh's own; and much of
MongoDB isn't supported (Rules, below).

**Work.** A record's work is read from its id, as `meta.work`:
`{"meta.work": {"$gte": 16}}` finds records with at least 16 bits
([04 §1.3](04-records.md#13-proof-of-work)), and
`{"meta.work": {"$lt": 16}}` those with less. A spam filter that lets
through the people a user follows whatever their work, and strangers only
with some:

```json
{ "where": { "kind": "<post>", "$or": [
    { "author": { "$in": { "$from": { "kind": "<follow>", "author": "did:key:uoCQVf6g…tppw" }, "$select": "slot" } } },
    { "meta.work": { "$gte": 20 } } ] } }
```

Relays that answer conditions on `meta.work` list it in their information
document (§5), and others refuse them with `unsupported`.

At the top level of a filter, and inside `$elemMatch`, `$and`, `$or` and
`$nor` take arrays of filters.

As in MongoDB, when a field holds an array, a condition matches if any
element matches it, so `{"body.topics": "quantum"}` finds every record whose
`topics` include `quantum`, and `$all` asks for several at once:

```json
{ "kind": "<article>", "body.topics": { "$all": ["quantum", "nostr"] },
  "published": { "$gte": "2026-12-01T00:00:00.000Z" } }
```

Each condition finds its own element, except that the bounds of a range in
one condition are met by the same value: against `"scores": [5, 25]`,
`{"body.scores": {"$gte": 10, "$lte": 20}}` doesn't match, since no score is
from 10 to 20, while `{"$and": [{"body.scores": {"$gte": 10}}, {"body.scores": {"$lte": 20}}]}`
does. This is where Ankh differs from MongoDB, whose bounds each find their
own element. To make one element of an array of objects meet conditions on
several of its fields, use `$elemMatch`:
`{"body.media": {"$elemMatch": {"type": "image/png", "width": {"$gte": 1000}}}}`.

**Unindexed paths.** A condition on a body path is decided only for records
whose kind indexes the path in the mode it needs: `prefix` for `$prefix`, and
`exact` for every other operator ([04 §5.4](04-records.md#54-indexes)). For any other
record it is unknown, as SQL treats `NULL`: `$not` and `$nor` of an unknown are
unknown; `$and` is false if any part is false, and otherwise unknown if any
part is; `$or` is true if any part is true; and a record matches only when
the whole filter is true. So a post of a kind that doesn't index `topics` never matches
`{"body.topics": "quantum"}`, nor `{"body.topics": {"$ne": "quantum"}}`, and a
relay never has to look through records whose kinds don't index a path to
answer a condition on it. Conditions on paths inside `$elemMatch` need the path they
make, `body.media.url` for `{"body.media": {"$elemMatch": {"url": …}}}`, to be
indexed. Sorting on a body path considers only records whose kinds index it
`sort` and that have a value there. Values of different types, from
different kinds, sort integers before strings.

**Full text.** `$text` searches a record's text, as in MongoDB and NIP-50,
rather than one field: every path its kind's definition marks `text`
([04 §5.4](04-records.md#54-indexes)), together. It goes at the top level of
`where`, at most once, and not in a subquery:

```json
{ "where": { "kind": "<article>", "body.topics": "nostr", "$text": "post-quantum signatures" },
  "sort": { "meta.score": -1 } }
```

A search is terms separated by spaces, as in MongoDB's `$text` and search
engines:

| Term | A record matches when its text… |
| --- | --- |
| `signatures` | contains the word |
| `"post-quantum signatures"` | contains the words of the phrase together and in order, within one field |
| `-lattices` | doesn't contain the word |
| `-"key sizes"` | doesn't contain the phrase |

A record matches when every term does: `"post-quantum" signatures -lattices`
finds records with the phrase and the word, and without `lattices`. A `-`
excludes a term only at its start, so `post-quantum` is a term of two words,
`post` and `quantum`, both needed but not as a phrase. Terms with no words in
them, such as `!!!` or a lone `-`, are ignored. A search with nothing to find,
only words to exclude, or with a quote that is never closed, makes the query
`invalid`; a relay never has to look through everything to find what lacks
a word.

Case, how text splits into words, and whether a word also matches its other
forms (stemming) are up to the relay, as is tolerating typos: they only make
more records match. `{"meta.score": -1}` sorts the best matches first: how
well a record matches is the relay's judgment, as NIP-45 counts are its
claim, so relays may order the same results differently, and give their own
numbers, which `fields` can ask for. The scale is each relay's own: a score
orders that relay's results, and means nothing beside another relay's. Without `$text`, `meta.score` can't be
sorted on or sent, and it is never a condition.

A `$text` query can be a subscription (§2.5), which sends each new record that
matches as it arrives, or a count (§2.6).

Rules:

- Values compared are strings, integers and booleans. A filter can't match a
  whole array or object, so `$eq`, `$in` and the others don't take one.
- Ranges compare values of the same type: integers by value, strings in
  Unicode code point order. Timestamps ([01 §7](01-encoding.md#7-timestamps))
  are strings, so they compare as times. A range never matches a value of
  another type.
- A comparison of `published`, `updated` or `expires` with anything but a
  timestamp makes the query invalid.
- A regular record has no `updated`. Conditions and sorts on `updated` treat
  its `published` as its `updated`, so that a query over every version of
  many kinds sorts them all by when they were made.
- `$all` on a member with one value (`id`, `author`, `kind`, `slot`…)
  makes the query invalid: it could never match.
- Not supported: `$regex`, `$where`, `$expr`, `$size`, `$type`, and
  MongoDB's aggregation pipeline.

**Spaces.** A filter matches a record in a space ([11](11-spaces.md)) only
when it names spaces, with a condition on `space` at its top level: an
address, `$eq` or `$in` with addresses, or `$exists: true`. Any other filter
matches only public records, wherever filters are used: in `where`, in a
subquery's `$from` (§2.3), and in a key's `allow`
([03 §1.1](03-keys.md#11-limited-keys)). A query then matches only what is in
the spaces the client may read ([11 §6.2](11-spaces.md#62-reading)), so
`{"space": {"$exists": true}}` is every space it may read.

**Versions.** With `versions: "heads"`, the relay returns only the current
heads at each matching address: one, or several where the address has
forked. A regular record is its own head. Because every version carries the
address's `published` ([04 §6.5](04-records.md#65-order)), editing an old
article doesn't bring it into a window on `published`. With
`versions: "all"`, it returns every version it has, which is how clients
fetch edit history:

```json
{ "where": { "author": "did:key:uoCQ1CJy…dKsw", "kind": "<article>", "slot": "why-ankh" },
  "versions": "all" }
```

Relays MUST NOT return deleted or expired records.

**Paging.** When more records match than an answer holds, because of `limit`
or the relay's `maxLimit`, the answer has `next`, a cursor. The client gets
the next page by repeating the request with the cursor in the URL parameter
`after`, with any method:

```
GET   /query?q=<query>&after=<cursor>
POST  /query?after=<cursor>
QUERY /query?after=<cursor>
```

Records with the same sort value are ordered by `id`, compared as strings,
in the sort's direction, so that every relay puts the same records in the
same order and a client can merge or compare their answers. The order means
nothing else: it isn't the order of ids' bytes or hashes, and needn't be,
only the same everywhere.

An answer without `next` is the last page. A page may hold fewer records
than `limit`, or none, and still have `next`: a relay may stop reading for
one page before it has found enough. A cursor is the relay's own
string of unreserved characters, written in the URL as it is, which clients
don't interpret, and it goes only with the query that
produced it. Relays MUST make it a position in the query's order (the last
record's sort value and `id`), not a count of records to skip, so that records
arriving between requests don't make a page repeat or skip records. Records
that arrive meanwhile and sort before that position aren't on any later page;
a client that must miss nothing reads the query as a stream (§2.5), which
sends them as they arrive.

**Fields.** `fields` says what to send of each record, as MongoDB's
projection does. It names paths, each with `1` or `0`:

- Record paths, members and body paths, are all `1`, to send only those, or
  all `0`, to send all but those. A mix is `invalid`, as in MongoDB, since it
  would be ambiguous.
- `id` is always sent, so `{"id": 0}` is `invalid`. `{"id": 1}` sends ids
  alone.
- `meta` paths are `1`, and attach their values to what is sent, as a member
  `meta`, whichever record paths there are. That is how MongoDB treats its
  `$meta` values in a projection. `meta` is never sent unless asked for, so
  a `meta` path with `0` is `invalid`.
- Any body path can be named, indexed or not, and a path through an array of
  objects names the field in each of them. A path the record doesn't have is
  left out, as is an object or array left empty.
- Paths that overlap, such as `body` and `body.title`, are `invalid`.
- With `keys` (§3.1), any `fields` is `invalid`: what it sends can't be
  checked, so the key records to check it would be of no use.

A search, sending each record whole with its score and, from a relay that
gives `meta.lang`, its language:

```json
{ "where": { "kind": "<post>", "$text": "post-quantum" },
  "sort": { "meta.score": -1 },
  "fields": { "meta.lang": 1, "meta.score": 1 } }
```

```json
{ "id": "bafkreibbb2…e4", "author": "did:key:uoCQVf6g…tppw", "key": "bafkreig3y…3ekm", "kind": "<post>",
  "published": "2026-12-06T22:33:20.123Z", "updated": "2026-12-06T22:33:20.123Z", "slot": "p6yqcueapkm3x",
  "body": { "content": "Falcon signatures are 666 bytes. Worth it." },
  "sig": "…666 bytes…",
  "meta": { "lang": "en", "score": 7 } }
```

The titles of an author's articles, with their addresses, and nothing else:

```json
{ "where": { "kind": "<article>", "author": "did:key:uoCQVf6g…tppw" },
  "fields": { "published": 1, "body.title": 1, "body.image.url": 1, "meta.address": 1 } }
```

```json
{ "id": "bafkreic4d3…6a", "published": "2026-12-06T22:33:20.123Z",
  "body": { "title": "Why Ankh", "image": { "url": "https://example.com/cover.jpg" } },
  "meta": { "address": "ankh:did:key:uoCQVf6g…tppw/<article>/why-ankh" } }
```

A feed without signatures, from a relay the client trusts, which saves half
of each short post: `{"sig": 0}`. Or everything but long text:
`{"body.content": 0}`.

**What is sent with `fields` isn't a record.** With a member left out, it
can't be checked: without `sig`, a client can still recompute `id` from what
it received, which catches corruption, but not who wrote it. So it is only as
good as the relay that sent it. A client asks for less than whole records only
from relays it trusts, and never stores, passes on or publishes what it
receives as a record: it fetches the whole record by its id (§1.2) when it
needs one. Relays refuse such a thing if it is published, since it lacks
members a record has, or has `meta`, which no record has. `meta` values are
the relay's, attached to a whole record without changing it: removing `meta`
gives the record back as it was signed.

### 2.3 Joins

`$in` and `$nin` may take a **subquery** instead of an array. MongoDB has
nothing like it (its joins are part of the aggregation pipeline), so this
operator is Ankh's own:

```json
{ "$from": <filter>, "$select": <field> }
```

The relay finds the current versions of the records matching `$from`, takes
the values of `$select` from each (a member name or a body path; array
values are flattened), and uses the set of them as `$in` or `$nin` would use
an array.

A home feed, without the client sending its follows, and without muted
accounts:

```json
{ "kind": "<post>",
  "author": {
    "$in":  { "$from": { "kind": "<follow>", "author": "did:key:uoCQVf6g…tppw" }, "$select": "slot" },
    "$nin": { "$from": { "kind": "<mute>",   "author": "did:key:uoCQVf6g…tppw" }, "$select": "slot" } } }
```

A follow's slot is the identity it follows, written as `author` is
([04 §1.2](04-records.md#12-references)), so the values compare directly. More
uses:

```json
{ "kind": "<post>",
  "author": { "$in": { "$from": { "kind": "<approval>", "author": "<a publication's bot>" }, "$select": "slot" } } }
```

```json
{ "kind": "<profile>",
  "author": { "$in": { "$from": { "kind": "<reaction>", "slot": "ankh:did:key:uoCQ1CJy…dKsw/<post>/nhtbebcwhozq4" }, "$select": "author" } } }
```

A reaction's slot is the address of the record it is about, and a
reference names a record by its parts ([04 §6.3](04-records.md#63-references-to-records)).
The posts a user reacted to; the replies to a user, with no join; and the
replies to the versions of a user's posts that are current:

```json
{ "meta.address": { "$in": { "$from": { "kind": "<reaction>", "author": "did:key:uoCQVf6g…tppw" }, "$select": "slot" } } }
```

```json
{ "kind": "<post>", "body.reply.author": "did:key:uoCQVf6g…tppw" }
```

```json
{ "kind": "<post>",
  "body.reply.id": { "$in": { "$from": { "kind": "<post>", "author": "did:key:uoCQVf6g…tppw" }, "$select": "id" } } }
```

Subqueries are for anything that depends on other records: feeds, mutes,
notifications, and moderation, such as a publication's allow list or the
reports of moderators it trusts.

Rules:

1. A subquery is only a set: it has no `sort`, `limit` or `versions`, and it
   matches current, undeleted, unexpired versions.
2. A subquery sees only what the relay would return to this client for the
   same filter, with the query's `accept` (§2.2): a follow the client couldn't
   check never chooses what its feed holds.
3. Subqueries may contain subqueries. Each relay sets the deepest nesting, the
   number of subqueries in a query, and the number of values they may
   produce, and advertises them (§5). A suggested default depth of 2 covers
   "people followed by people I follow."
4. A subquery that produces more values than the relay allows makes it refuse
   the query with `unsupported`. It never truncates the set: a truncated
   follow list would silently drop people from a feed.
5. While a subscription (§2.5) is open, the relay keeps each subquery's set up to
   date: a record that arrives, or is replaced or deleted, adds or removes
   the values it contributes. New values apply to records that arrive from
   then on; a client that wants the stored records they now match sends a new
   query.

### 2.4 What relays index

Relays index what each kind's definition says ([04 §5.4](04-records.md#54-indexes)),
every member of the envelope but `sig` and `nonce`, and every addressable
record's `meta.address` (§2.2). Nobody has to guess
what a kind's fields hold: its definition says. An index says what a query
can ask about a record (§2.2), not how a relay keeps it.

- A relay MUST support every mode of [04 §5.4](04-records.md#54-indexes):
  `exact`, `text`, `prefix` and `sort` (§7). It says in its information
  document which modes it supports (§5), which a later version may add to.
- When a relay accepts a kind's definition without indexing everything it
  asks, because it doesn't know a mode, it lists what
  it leaves out in its answer to the definition (§6), as body paths and
  modes:

  ```json
  { "cid": "bafkreicxde…74", "unindexed": { "title": ["prefix"] } }
  ```

A relay MAY refuse a query that goes beyond what every relay answers (§7),
or over limits of its own above the least §7 allows, with `422` and
`unsupported`, and a reason:

```json
{ "error": "unsupported", "message": "too many branches in $or" }
```

Which other queries it answers, and how it answers any of them, are up to
it. A page may come back short,
or empty, with `next` (§2.2), so a relay can bound what one request costs it
without refusing.

To any query it answers, a relay MUST also apply its `accept`, `maxBytes`
and `fields` (§2.2). A client's only protection against records too large
to take or written in ways it can't check is to ask for what it can, so a
relay can't refuse to be asked.

### 2.5 Subscriptions

A **subscription** is a query kept open: everything `/query` answers, and
then more. The relay sends the stored records that match, marks where they
end, and then sends each new record that matches as it arrives, until either
side closes it. A client opens one by asking `/query` (§2.2) for its answer as
a stream, with `text/event-stream` in `Accept`, by any method:

```sh
curl -N -H 'Accept: text/event-stream' -G https://relay.example.com/query \
  --data-urlencode 'q={"where":{"kind":"bafkrei…"}}'
```

A relay answers with a stream when `Accept` names `text/event-stream` (with
a `q` other than `0`), and as JSON otherwise, `*/*` included, so `fetch` and
`curl` get JSON unless they ask, and browsers' `EventSource`, which sends that
header by itself, gets a stream. It doesn't choose between them as it likes:
the client decides.

The relay checks the query before it starts. If it refuses the query, it
answers with an error (§1.6), as it would for JSON. Otherwise it answers `200`
with `Content-Type: text/event-stream`, `Cache-Control: no-store` and
`Vary: Accept` (§1.5), and sends
[Server-Sent Events](https://html.spec.whatwg.org/multipage/server-sent-events.html):

```
event: record
id: 8f2k1
data: {"id":"bafkreiccc3…","author":"did:key:uoCQVf6g…tppw",…}

event: live
data: {}

: nothing new for a while

event: record
id: 8f2kq
data: {"id":"bafkreidd43…","author":"did:key:uoCQ1CJy…dKsw",…}
```

| Event | `data` | Meaning |
| --- | --- | --- |
| `record` | A record | A record that matches the query, shaped by its `fields` (§2.2). |
| `key` | A key record | With `keys` (§3.1), a version of the key record that checks a record the stream sends. |
| `live` | `{}` | The stored records have all been sent. What follows arrives live. |
| `closed` | An error (§1.6) | The relay has ended the subscription, and says why. The response ends after it. |

- Stored records come first, in the query's order, at most `limit` of them,
  as the first page of the JSON answer would hold. A `limit` of `0` skips
  them. A stream doesn't page, so a stream with `after` is `invalid`; a client
  that wants older records pages the JSON answer (§2.2).
- After `live`, the relay sends each record it stores that the query matches,
  and each record of a kind that isn't stored as it passes through, but only
  those its `accept` lets through (§2.2).
  With `versions: "heads"`, that is each new head. With `$text`, live records
  aren't sorted by `meta.score`: they come as they arrive.
- With `keys` (§3.1), before the first record a key signed, stored or live,
  the relay sends every version of its key record, a `key` message each,
  oldest first, and it sends each key's versions only once in a stream. After that, it
  sends each new version of a key record it has sent as it arrives, such as a
  revocation, in a `key` message too. `key` messages have no `id`.
- Each message's JSON is on one `data` line.
- The relay SHOULD send a comment (a line starting with `:`) after 30 seconds
  with nothing to send, so that proxies don't close the connection as idle,
  and SHOULD send `X-Accel-Buffering: no`, so that proxies that buffer
  responses, as nginx does, pass each message on as it comes.
- A client ends a subscription by closing the response.
- A relay may end one at any time. With `closed` (a subquery that has grown
  past the relay's limits, for example, or an expired authentication), the
  client doesn't open it again unchanged. When a response ends without
  `closed` (the relay restarting, the network dropping), the client opens it
  again and resumes it (below).

**Resuming.** A relay MAY give each `record` message an `id`, a cursor of its
own, which means something only on a stream of the same query. A client that
opens a subscription again sends the last one it received in `Last-Event-ID`,
and the relay resumes after it: it sends only the records that matched since,
then `live`. A relay that can't resume from that cursor (it's too old, or the
relay doesn't keep them) answers as to a new subscription. Either way,
clients drop records they already have, by id. A resumed stream is a new
stream, so with `keys` it sends the key records again before the records
they check, and the client drops those it has too.

**In browsers.** `EventSource` opens a `GET` subscription, reopens it after
it drops, and sends `Last-Event-ID` itself, but it can't send headers, so it
serves only queries anyone may make. A client that has to authenticate (§4),
or send its query in the body, reads the stream from `fetch` instead, and
reopens it itself, with `Last-Event-ID`. A client using `EventSource` calls
`close()` when it receives `closed`, since `EventSource` would otherwise
reopen it.

A relay limits how many subscriptions one client may have open at once
(§5), and refuses more with `rate-limited`.

### 2.6 Counts

`/count` answers how many records a query matches, without sending them: the
reactions to a post, an identity's followers, the replies in a thread.

```sh
curl -G https://relay.example.com/count \
  --data-urlencode 'q={"where":{"kind":"bafkrei…","slot":"ankh:did:key:uoCQ1CJy…dKsw/bafkrei…/nhtbebcwhozq4"}}'
```

```json
{ "count": 42 }
```

The query is sent as to `/query` (§2.2): with `GET` in its one URL, or with
`POST` (or `QUERY`) if it's too long, and the relay may refuse it with `unsupported`
(§2.4), as it may the same query. Joins are allowed, so
a client can count reactions from the people it follows. A count query has
no `sort`, `limit`, `fields`, `keys` or `maxBytes`, which make it `invalid`, and its answer has no pages.
It counts only what its `accept` lets through (§2.2), so a client written
for a later version, which names more, may get a larger count than one
that doesn't.

**What is counted.** With `versions: "heads"`, the default, a count is of
regular records that match, and of addresses with a head that matches, so an
address that has forked counts once. With `versions: "all"`, it is of
records, every version counted. Deleted and expired records
aren't counted. A follow, a reaction or a repost is one address per author
and target, its slot naming the target ([04 §5.2](04-records.md#52-definitions)),
so counting them counts people: one per follower, one per person reacting.

**Estimates.** Exact counts of large sets are costly, so a relay MAY answer
with an estimate (from a HyperLogLog, say, or a count it keeps up to date
only now and then) and says so:

```json
{ "count": 18400, "approximate": true }
```

**Trust.** A count is the relay's claim, as NIP-45's are: a client can't check
it without fetching the records, and relays that hold different records give
different counts. A client that asks several relays doesn't add their counts
up, which would count the same records more than once. It merges their
HyperLogLog registers where they give them (§2.7), and otherwise shows the
largest count, or one relay's.

**Fetching counts.** Clients SHOULD fetch the counts of what's on screen,
as it scrolls into view, one request each (§1.3). Each count has one URL, so
a popular post's counts are cached once for all its readers (§1.5). Clients
SHOULD make count requests without `Authorization`, unless the relay
requires it (§4): a request with it needs a CORS preflight (§1.4), and
browsers keep preflights per URL, so every count would cost two requests.

### 2.7 Merging counts across relays

Each relay sees part of the network, so the count a person cares about, how
many people reacted to a post, is the size of the union of what several
relays hold. Adding their counts would count every record they share more than
once. Instead a relay gives, with each count of `versions: "heads"`,
**HyperLogLog** registers for it, as NIP-45's `hll` does: 256 bytes that
estimate how many distinct things were counted, and that merge across relays
without counting any twice.

```json
{ "count": 2044, "hll": "BwUFBggGBQUIBgcHBwcGCQ0ICwYFCQYHBwsHCQYGBgsH…" }
```

**Registers.** A relay starts with 256 registers, each a byte, all `0`. For
each thing the count counts, it takes

```
h = SHA-256(C(query) ‖ item)
```

where `C(query)` is the count query's canonical form
([01 §1](01-encoding.md#1-json-and-canonical-form)), and `item` an
addressable record's address, as its `ankh:` URI ([01 §8](01-encoding.md#8-uris)),
or a regular record's id, both in UTF-8. The first byte
of `h` picks a register, and the number of leading zero bits in the other 31
bytes, plus one, is a value. If the value is greater than the register's, it
replaces it. `hll` is the 256 registers in order, written in base64url
([01 §3](01-encoding.md#3-binary-values)), 342 characters.

Every relay hashes the same strings, since a query, an address and an id
each have one form, so registers for the same query from different relays describe the
same items. The query is part of the hash so that each query has registers
of its own: an author or a slot ground to hash with many leading zeros, to
make a count look bigger, works against one query only, which is the role
NIP-45's offset plays. Relays can keep registers for common queries, such as
the reactions to a post, up to date as records arrive, rather than counting.

**Merging.** A client merges registers from several relays by taking, for
each register, the greatest value any of them has. The result is exactly the
registers of the union of what they counted. A client can add records it
fetched itself, from a relay that doesn't give registers, the same way.

**The estimate.** With `m = 256` registers `M[0]`…`M[255]`, of which `V` are
zero:

```
α = 0.7213 / (1 + 1.079 / m)
E = α · m² / Σ 2^(−M[j])
estimate = round(m · ln(m / V))   if E ≤ 2.5 · m and V > 0
           round(E)               otherwise
```

That is HyperLogLog's estimate with linear counting for small sets. Its
typical error with 256 registers is about 6.5%, and small sets come out
nearly exact. Every client computes the same number from the same registers;
the [test vectors](../ref/vectors/) give registers and their estimates.

**Limits.** Registers estimate distinct addresses and regular records, so they count what `count`
counts with `versions: "heads"`, and there are none with `versions: "all"`. A
flood of real-looking identities inflates any count, merged or not, so
clients take counts that matter from relays that keep out spam. A relay says
in its information document whether it gives registers (§5).

## 3. Keys

Key records ([03](03-keys.md)) are records like any other: each key's versions
are at the address (author, the kind `key`, the key's CID, or for a limited key the CID of its limits and key). To check a record, a
client fetches every version of the key record its `key` names, since a key's
state comes from all of them ([03 §3](03-keys.md#3-a-keys-state)):

```json
{ "versions": "all", "where": { "author": "did:key:uoCQVf6g…tppw", "kind": "<key>", "slot": "bafkreig3y…3ekm" } }
```

or every key record of an identity, with `"where": {"author": …, "kind": "<key>"}`.

A relay sends only what a query asks for. It doesn't add key records to an
answer on its own: a client asks for them with `keys` (§3.1), or in a
request of their own.

### 3.1 Keys with a page

A query with `"keys": true` (§2.2) asks the relay to send, with the page,
every version of the key record of each key that signed a record on it, in a
member `keys` of the answer:

```json
{ "records": [{ "id": "bafkreiccc3…", "key": "bafkreig3y…3ekm", … }, …],
  "keys": [{ "id": "bafkreih7k…2q", "kind": "<key>", "slot": "bafkreig3y…3ekm", … }, …],
  "next": "c2FtcGxl" }
```

- **Matched by address.** A record's key record is the one at its `author`,
  the kind `key`, and its `key` as the slot, never one found by the slot
  alone, which another identity's key record may have too.
- **Every version.** A key's state comes from all of them
  ([03 §3](03-keys.md#3-a-keys-state)), so a relay sends them all, not only
  the heads, whatever the query's `versions`.
- **Each page stands alone.** A page carries the key records of its own
  records, though an earlier page sent them, so that each page can be
  checked by itself, from a cache or not, and the relay remembers nothing
  between them.
- **In one order.** Each key's versions are sent once, keys in order of
  `author` and then slot, and each key's versions oldest first, by `updated`
  and then `id`, all compared as strings, as ids are (§2.2), so that every
  relay sends the same page the same way.
- **What is checked by the root brings nothing.** A key record is signed by
  its author's root, so key records on the page add none to `keys`. A page
  with nothing on it, or only key records, has `keys` empty.
- **What `accept` lets through** (§2.2): a record the client can't check isn't
  sent, and nor is its key record; a key record the client can't check isn't
  sent either.
- **What `maxBytes` bounds** (§2.2): key records too. A record whose key
  records aren't all within it isn't sent, as it couldn't be checked.
- `keys` sends whole records to check, so a query with `keys` and `fields` is
  `invalid`, as is a count with `keys` (§2.6). A stream sends key records as
  messages of their own (§2.5).

Relays MUST answer `keys`: they hold the key record of every record they
take (below), and finding it is a lookup by address.

**When to ask.** A key record is about 12 KB, signed by the root
([Sizes](../docs/rationale.md#sizes)), and a short post about 1.3 KB, so a
page of 20 posts by 20 people carries some 240 KB of key records. A client
keeps the key records it has checked, and each key's query has one URL, cached
for everyone who reads that identity (§1.5), while a page's keys are cached
again with every page that holds them. So a client asks with `keys` when it
has few of the keys a page will need, as when it starts with nothing, opens a
feed or a profile it hasn't seen, or follows a link to a record, which saves
a round trip before anything can be checked. Otherwise it asks without, and
fetches the key records it lacks with the query above.

### 3.2 What relays do with key records

Key records are what make an identity's records checkable, so relays treat them
specially:

- Relays MUST refuse deletions of key records
  ([04 §8](04-records.md#8-deletion)),
  and versions that drop or soften a revocation
  ([04 §6.4](04-records.md#64-rules-for-storing-versions)).
- Relays SHOULD store the key records of every identity whose records they keep.
- When a record names a key the relay has no key record for, the relay answers
  `409` with `key-missing` and the key's CID, and the client publishes the
  key record and tries again. A relay MAY fetch it itself from other relays
  instead.

  ```json
  { "error": "key-missing", "message": "publish the key record first", "key": "bafkreig3y…3ekm" }
  ```

## 4. Authentication

Each request is authenticated on its own, by an `auth` record in its
`Authorization` header, as base64url
([01 §3](01-encoding.md#3-binary-values)) of its JSON in UTF-8:

```http
GET /query?q=… HTTP/2
Host: relay.example.com
Authorization: Ankh eyJhdXRob3IiOiJkaWQ6a2V5OnVvQ1FWZjZn…
```

The record is a regular record of the core kind `auth`
([04 §5.7](04-records.md#57-core-kinds)), with an `expires` at most ten
minutes after its `published`, and a body with `relay`, the relay's base URL
(§1.1):

```json
{
  "kind": "<auth>",
  "published": "2026-12-14T18:00:00.000Z",
  "expires": "2026-12-14T18:10:00.000Z",
  "body": { "relay": "https://relay.example.com" },
  …
}
```

Its definition, whose `scope` is what signers ask about
([08 §2.3](08-signers.md#23-sign)):

```json
{
  "name": "auth",
  "storage": "regular",
  "expires": "required",
  "maxLifetime": 600,
  "fields": {
    "relay": { "type": "url" }
  },
  "required": ["relay"],
  "scope": ["relay"]
}
```

The relay validates it as any record it is sent, refusing it if it is dated
in the future (§2.1), checks that `relay` is its own base URL and that it
hasn't expired, and treats the request as made by the record's `author`. A
client uses one auth record for every request to a relay until it nears its
`expires`, then signs another, so it signs once every few minutes, not once
a request. Signed with a signing key, an auth record is about 1.3 KB, and its
header about 1.8 KB. Relays don't store auth records.

Until it expires, an auth record lets whoever holds it make requests to that
relay as its author, so clients send it only over HTTPS and only to the relay
it names. Because it names the relay, no other relay can use it. That and its
short life do what NIP-42's challenge did, without a round trip, and without
the relay keeping state that every server behind a load balancer would have
to share.

Authentication is also how a relay knows who may read a space, and who is
sending records into one ([11 §6](11-spaces.md#6-what-relays-do)).

A request without `Authorization` is anonymous. A relay that needs to know who
is asking answers `401` with `auth-required` and `WWW-Authenticate: Ankh`, as
it does when an auth record fails these checks, with a message saying why. If
the relay lacks the key record for the auth record's key, it answers
`key-missing` (§3). A relay that knows who is asking and won't allow it
answers `403` with `restricted`.

A subscription (§2.5) is authenticated as of when it opens. A relay MAY end it
with `closed` and `auth-required` once its auth record expires, and the client
opens it again with a new one.

## 5. Relay information

`GET /info` answers with the relay's information document:

```json
{
  "name": "Example Relay",
  "description": "A relay for examples.",
  "software": "https://example.com/relay",
  "version": "0.1.0",
  "ankh": 1,
  "limits": {
    "maxRecordBytes": 65536,
    "defaultLimit": 100,
    "maxLimit": 500,
    "maxSubscriptions": 50,
    "maxQueryValues": 1000,
    "maxSubqueryDepth": 2,
    "maxSubqueries": 4,
    "maxSubqueryValues": 10000,
    "authRequired": false
  },
  "work": { "default": 0, "kinds": { "<post>": 16, "<reaction>": 8 } },
  "meta": {
    "work": { "type": "integer" },
    "received": { "type": "timestamp" },
    "lang": { "type": "string", "description": "The language of the record's text, as a BCP 47 tag, when the relay can tell" },
    "spam": { "type": "integer", "description": "How likely the relay judges the record to be spam, from 0 to 100" }
  },
  "requestEncodings": ["zstd", "br", "gzip"],
  "countHll": true,
  "queryMethod": true,
  "indexModes": ["exact", "text", "prefix", "sort"],
  "keepsVersions": true,
  "members": ["id", "author", "key", "kind", "published", "updated", "slot", "space", "prev", "expires", "nonce", "body", "sig"],
  "accept": { "did": ["key"], "root": ["slhdsa-sha2-128s-pub"], "alg": ["falcon-512-pub"], "cid": ["raw/sha2-256"] },
  "kinds": "any"
}
```

- `ankh` is the version of Ankh the relay speaks, `1` for this one. Saying
  so says it supports everything every relay of the version supports (§7).
- `maxRecordBytes` is the largest record the relay accepts, in bytes of
  its canonical form ([01 §1](01-encoding.md#1-json-and-canonical-form)), as
  `meta.bytes` gives it (§2.2). It refuses larger ones with `too-large`. Without it, the relay doesn't say, and a client
  learns its limit only by being refused. A key record is about 12 KB
  ([03 §1](03-keys.md#1-the-key-record)), so a relay whose limit is below
  that can't hold any identity's keys, and can't check any record signed by
  them.
- `work` is how much work the relay asks of the records it takes
  ([04 §1.3](04-records.md#13-proof-of-work)): `default` bits of every
  record, and of those of the kinds in `kinds`, the number given there. A
  relay refuses records with less with `work-required` (§1.6), so a client
  that didn't read this learns from the answer, does the work and publishes
  again. Without `work`, the relay asks none. A relay MAY ask less of
  identities it knows, such as its members. Asking work of key records and
  deletions holds back what other records need: a
  revocation or a deletion a relay refuses leaves what it would stop in
  place there.
- `meta` lists the `meta` fields the relay gives (§2.2) besides those every
  relay gives, `meta.address` and `meta.bytes`, and besides `meta.score`, which comes with `$text`: each with its `type`
  (`integer`, `string`, `boolean` or `timestamp`), and for fields of its own,
  a `description` for people. The relay answers conditions on them at the top
  level of `where`, and sends them with `fields`. Without `meta`, it gives
  none.
- `defaultLimit` is how many records a query returns without a `limit`, and
  `maxLimit` the most it returns with one (§2.2).
- `maxSubscriptions` is how many subscriptions one client may have open at
  once (§2.5).
- `maxQueryValues` is the most values `$in`, `$nin` or `$all` may list.
- `maxSubqueryDepth`, `maxSubqueries` and `maxSubqueryValues` are the
  limits of §2.3: the deepest nesting, the number of subqueries in a query,
  and the number of values all of them together may produce.
- `requestEncodings` lists the `Content-Encoding`s the relay accepts in
  request bodies (§1.3). Without it, the relay accepts none.
- `indexModes` lists the modes of [04 §5.4](04-records.md#54-indexes) the
  relay indexes: every one this version defines (§7), and any a later
  version adds that it supports.
- `members` lists the members of a record the relay accepts
  ([04 §1](04-records.md#1-format)): every member this version defines (§7),
  `space` among them, and any a later version adds that it supports. It
  refuses records with any other.
- `accept` lists what the relay supports, in the members of a query's
  `accept` (§2.2): the DID methods, types of root and signing key, and types
  of CID of the records it takes and can check. It refuses records in
  other forms with `unsupported` (§2.1), and holds none, so a client that
  names others in a query gets none of them from it.
- `kinds` is `"any"` if the relay takes any valid kind definition within its
  limits, or an array of the kinds it takes (§6).
- `keepsVersions` says whether the relay keeps replaced versions (edit
  history) or only heads.
- `countHll` says whether the relay gives HyperLogLog registers with counts
  (§2.7). Every relay does (§7), so it is `true`.
- `queryMethod` says whether the relay takes queries and counts with `QUERY`
  (§2.2). Without it, it doesn't.

## 6. Kinds

A relay checks every record against its kind's definition
([04 §5.6](04-records.md#56-checking-a-record-against-its-kind)), so it needs
the definition first. It has the core kinds built in
([04 §5.7](04-records.md#57-core-kinds)), and learns every other kind when
someone gives it the definition. A kind is a CID of its definition's
canonical form ([04 §5.1](04-records.md#51-kind-ids)), so a relay serves each
definition, and takes it, at one URL named by its kind: `/kinds/<kind>`.

### 6.1 Serving definitions

A relay MUST serve the definition of every kind it has, the core kinds
included, at `/kinds/<kind>`: the exact bytes the kind names, which are the
definition's canonical form ([01 §1](01-encoding.md#1-json-and-canonical-form))
in UTF-8.

```http
GET /ankh/kinds/bafkreifhkooxi4s2lygoss4csjuh7tk2kvnizsc2nx2zxgpvysjebwdad4 HTTP/1.1
Host: example.com

HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: public, max-age=29030400, immutable
ETag: "bafkreifhkooxi4s2lygoss4csjuh7tk2kvnizsc2nx2zxgpvysjebwdad4"

{"deletable":false,"expires":"forbidden","fields":{…},"name":"key",…}
```

- The `Content-Type` is `application/json`, and the bytes may be compressed
  like any answer (§1.3).
- What the relay serves there never changes, so it marks it
  `Cache-Control: public, max-age=29030400, immutable`, gives the kind in
  quotes as its `ETag`, and answers `If-None-Match` with `304` (§1.5).
- It answers a kind it doesn't have with `404` and `not-found`. It never
  fetches from anywhere else to answer: it serves what it has. Each kind has
  one URL, so it answers paths under a kind (`/kinds/<kind>/<path>`) with
  `not-found`, and a query string, or a `<kind>` that isn't a well-formed
  CID ([01 §2](01-encoding.md#2-hashing)), with `invalid`.
- A relay SHOULD keep a kind's definition as long as it holds records of the
  kind, so that whoever fetches them can learn their kind.

Anyone who has a kind and not its definition, such as a client that fetched a
record of a kind it doesn't know, a signer
([08 §2.3](08-signers.md#23-sign)) or a relay asked to take one, fetches it
from the relay the record came from, from any other, or from any IPFS gateway
that has it, at `/ipfs/<kind>`, since a kind is a CID IPFS's tools read as it
is ([01 §2](01-encoding.md#2-hashing)), and checks that its bytes hash to the
kind. Wherever they came
from, bytes that hash to the kind are its definition. A relay MAY fetch a
definition this way itself, instead of answering `kind-missing`.

### 6.2 Giving a relay a definition

When a record's kind is one the relay has no definition for, it answers
`409` with `kind-missing` and the kind:

```json
{ "error": "kind-missing", "message": "publish the kind's definition first", "kind": "bafkreic44yk6dspvt5rxdj7obuhlpjwhquvtwwqc4vipy7zircbwywsvra" }
```

The client puts the definition's bytes at the kind's URL, and publishes the
record again:

```http
PUT /ankh/kinds/bafkreic44yk6dspvt5rxdj7obuhlpjwhquvtwwqc4vipy7zircbwywsvra HTTP/1.1
Host: example.com
Content-Type: application/json

{"fields":{"question":{"max":280,"type":"string"}},"name":"poll","storage":"regular"}

HTTP/1.1 201 Created
Content-Type: application/json
Location: https://example.com/ankh/kinds/bafkreic44yk6dspvt5rxdj7obuhlpjwhquvtwwqc4vipy7zircbwywsvra

{ "cid": "bafkreic44yk6dspvt5rxdj7obuhlpjwhquvtwwqc4vipy7zircbwywsvra" }
```

- The body is the bytes the kind names: the definition's canonical form. The
  same definition written another way, indented or with its members in
  another order, is other bytes, with another CID, which is no kind's. It
  may be compressed like any request body (§1.3), and is at most
  `maxRecordBytes` (§5).
- The relay hashes the body, and refuses with `invalid` bytes that don't
  hash to the CID, bytes that aren't a valid definition
  ([04 §5.5](04-records.md#55-checking-a-definition)), and a valid
  definition that isn't in canonical form, even at the CID of its own bytes.
  It refuses with `unsupported` a well-formed CID of a codec or hash
  function this version doesn't support
  ([01 §2](01-encoding.md#2-hashing)), such as `json`, since it can't check
  that the bytes hash to it in the form 01 allows.
- It answers `201` with a `Location` for a kind it learned, and `200` with
  `duplicate` for one it had already:

  | Member | Meaning |
  | --- | --- |
  | `cid` | The CID. Always present. |
  | `duplicate` | `true` if the relay already had the definition. The status is then `200`. |
  | `unindexed` | What of the kind's indexes the relay leaves out (§2.4). |

- A definition carries no signature and needs none: its CID shows that it
  is the kind's, whoever sent it. A relay MAY take definitions only from
  authenticated requests (§4), to know who sends them and limit how many,
  and answers others with `auth-required`.
- A relay MAY refuse kinds it doesn't want to carry, or definitions that
  would cost it too much to index, with `kind-refused`, whether when their
  definition arrives or when their records do. It says in its information
  document whether it takes any kind or only some (§5).

Clients carry the definitions of the kinds they publish, as they carry the
key records of the keys that signed them, so that they can bring any relay
up to date.

## 7. What every relay supports

Everything below is what an Ankh relay is. A client can count on all of it
from any relay that says it speaks this version, with `"ankh": 1` in its
information document (§5), so an app works on every relay or on none, and
nothing has to fall back to what the weakest relay does
([rationale](../docs/rationale.md#a-high-floor)). A relay that lacks any of
it MUST NOT say it speaks this version.

- **HTTP**: every endpoint (§1.2), over HTTPS, with CORS (§1.4) and the
  caching headers of §1.5.
- **Publishing**: validating every record, the core kinds' rules, forks and
  merges (§2.1), and taking definitions (§6.2).
- **Queries**: every operator and member of a query (§2.2), on every member
  of the envelope, `meta.address`, `meta.bytes` and every body path a kind
  indexes, with `versions`, paging, `fields`, `accept`, `maxBytes` and `keys` (§3.1).
- **Indexes**: every mode of [04 §5.4](04-records.md#54-indexes), `exact`,
  `text`, `prefix` and `sort`, so `$text` with `meta.score`, `$prefix` and
  sorting by any field a kind sorts by (§2.4).
- **Joins**: subqueries in `$in` and `$nin` (§2.3).
- **Subscriptions** over Server-Sent Events (§2.5).
- **Counts**, with HyperLogLog registers (§2.6, §2.7).
- **Authentication** (§4).
- **Spaces**: records with `space`, and who may read, write and see them
  ([11 §6](11-spaces.md#6-what-relays-do)).

Within these limits, a relay MUST answer any such query, and MUST NOT
refuse one with `unsupported` (§2.4). It lists its own limits in its
information document (§5), each at least:

| Limit | At least |
| --- | --- |
| `maxRecordBytes` | 65,536 |
| `maxLimit` | 100 |
| `maxSubscriptions` | 20 |
| `maxQueryValues` | 1,000 |
| `maxSubqueryDepth` | 2 |
| `maxSubqueries` | 4 |
| `maxSubqueryValues` | 10,000 |

A relay keeps control of what it spends: it may send a short page with
`next` rather than read on (§2.4), refuse a client that asks too much with
`rate-limited`, ask for authentication or work (§4, §5), and refuse kinds it
doesn't want to carry (§6.2). None of these is a refusal of what a query
asks.

What a relay MAY add is said in its information document: `meta` fields of
its own, keeping replaced versions (`keepsVersions`), `QUERY` (`queryMethod`),
resuming subscriptions (§2.5), compressed request bodies
(`requestEncodings`), limits above the least, and the work it asks.

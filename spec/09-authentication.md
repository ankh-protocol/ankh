# 09 Authentication

Any HTTP service can know who a request is from, by a signed
record in its `Authorization` header. The record names the service, lasts at
most 10 minutes, and may be for some operations only (§8), or bound to one
request (§4). Relays use it (§7), and so can any website or API.

```http
GET /account HTTP/2
Host: api.example.com
Authorization: Ankh eyJpZCI6ImJhZmty…
```

```diagram auth
app ── signed token ──▶ service ── checks it ──▶ the user, let in
```

## 1. The `auth` record

A whole one, good for any request to `https://api.example.com/` for 10
minutes:

```json record
{
  "id": "bafkreihg6…rcs4",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "kind": "<auth>",
  "published": "2026-12-14T18:09:58.412Z",
  "expires": "2026-12-14T18:19:58.412Z",
  "body": {
    "url": "https://api.example.com/"
  },
  "sig": "…666 bytes…"
}
```

Its `body` has:

| Field | Required | Meaning |
| --- | --- | --- |
| `url` | yes | The service's URL, an origin in the form of a relay's ([07 §1.1](07-relays.md#11-relay-urls)) |
| `kinds` | no | The operations it's for, up to 32, each by its kind (§8). Absent: all |
| `request` | no | The one request it's for (§4). Absent: any to the service |

Its definition:

```json definition
{
  "name": "auth",
  "publish": "refuse",
  "expires": "required",
  "maxLifetime": 600,
  "body": {
    "type": "object",
    "fields": {
      "url": { "type": "url", "max": 2048 },
      "kinds": { "type": "array", "of": { "type": "cid" }, "min": 1, "max": 32, "unique": true },
      "request": {
        "type": "object",
        "fields": {
          "method": { "type": "string", "min": 1, "max": 32 },
          "target": { "type": "string", "max": 4096 },
          "cid": { "type": "cid" }
        },
        "required": ["method", "target"]
      }
    },
    "required": ["url"]
  },
  "scope": ["body.url", "body.kinds"]
}
```

`expires` is at most 10 minutes after `published`. The record is never
published: relays refuse it ([03 §3.9](03-definitions.md#39-publish)).

## 2. The token

A **token** is the whole record, in base64url
([05 §3](05-encoding.md#3-binary-values)):

```notation
token = base64url(UTF-8(JSON(record)))
Authorization: Ankh <token>
```

- The header at the top of this page carries the record in §1. Whole tokens,
  with nothing cut short, are in the [test vectors](../ref/vectors/auth.json).
- `Ankh` is compared without regard to case, as HTTP's schemes are.
- A token is about 1.7 KB. Services MUST accept headers up to 8 KB.

**It's a bearer token.** Whoever has it can use it until it expires, so a
client MUST send it only to URLs of the origin in its `url`, and over `http` only where
a relay may use that ([07 §1.1](07-relays.md#11-relay-urls)). That goes for redirects too.

**It's also lasting evidence.** `expires` ends its use, not its signature.
Whoever keeps a token can show anyone that the identity's key signed in to
`url` at that time, and with `kinds` (§8) or `request` (§4), for what. A
service's logs are only its word. So clients don't sign as the user where they
needn't (§7.1).

## 3. What a service checks

The service MUST refuse a token unless:

1. The record's `kind` is `auth`'s. Any other may be signed for something
   else, and published where anyone can take it.
2. The record is valid ([02 §8](02-records.md#8-validation)), by the key
   record it has (§3.1).
3. A relay would take a record of its time from its key
   ([01 §8](01-keys.md#8-what-relays-and-clients-do)).
4. `url` is the service's own, compared as a string. A service
   goes by the URL it's configured with, not by the `Host` header.
5. `published` is at most 10 minutes from now, and `expires` is still to
   come.
6. If it has `request`, that is this request (§4).
7. If it has `kinds`, what the request does is among them (§8).

The request is then from the record's `author`. What they may do is the
service's to say.

- Unless the service asks for `request`, a client SHOULD use one token for
  many requests, until near its expiry.
- A service MAY remember a token it has checked until it expires, and check
  only 4 to 7 again. Revocations then take effect as late as that.
- A service MAY give its own session in exchange for a token.

### 3.1 Key records

A key record is about 12 KB, too large for a header, so a client sends it
apart, once for each key. When a service refuses a request (§5), it says where
in `keys`, a URL. The client publishes the record there as it would to a
relay ([07 §2](07-relays.md#2-publishing-records)): `POST <keys>/records`, with
the definition of `signing-key`, and no token. It has the record from its signer
([12 §3.1](12-signers.md#31-connect)).

**A service can take them itself.** It then needs no relay, and makes no
requests of its own:

- It takes records of kind `signing-key` alone, and answers `refused` to others. It
  checks and answers as a relay does
  ([01 §5](01-keys.md#5-checking-a-key-record),
  [07 §2](07-relays.md#2-publishing-records)).
- Of the versions it's sent, it MUST go by the current one
  ([04 §1](04-versions.md#1-addresses-and-versions)). So a revoked key stays
  revoked, whatever it's sent later.
- It MAY drop them, as `key-missing` brings them back. It MUST NOT drop one
  that revokes a key while it has anything of that identity's: whoever has the
  key could send an older version.
- When it learns that a key is revoked, it SHOULD end the sessions that the key
  began.

**Or `keys` is a relay's base URL** ([07 §1.2](07-relays.md#12-endpoints)), and the service asks that relay by the
record's `key` ([07 §3](07-relays.md#3-keys)):

- It MUST check what it gets itself, and MUST NOT go by what it got more than
  10 minutes ago, unless it's subscribed to the key's slot.
- It MUST NOT ask a relay because the request names it: anyone could then have
  it fetch any URL.

### 3.2 Revoked keys

A service knows that a key is revoked once it's told. So **a client SHOULD send
each service it signs in to every key record that revokes one of the
identity's keys**, once, to the same `keys`. It gets them from one of the
identity's homes ([11](11-homes.md)).

Until then, whoever has a stolen key can sign in there as the user, up to the
key's `until` ([01 §7](01-keys.md#7-changing-and-revoking-keys)). A service with
more to lose MAY also ask relays of its choice for newer versions.

## 4. One request

With `request`, a token is good for one request and no other:

| Field | Value |
| --- | --- |
| `method` | The request's method, as sent |
| `target` | The path and query of the request's URL, as sent, whatever part of them all the service's requests share: at least `/`, and at most 4,096 characters |
| `cid` | The CID ([05 §2](05-encoding.md#2-hashing)) of the body's bytes, before any `Content-Encoding`. Absent exactly when there's no body, or an empty one |

```json auth.body
{
  "url": "https://api.example.com/",
  "request": {
    "method": "POST",
    "target": "/transfers?notify=1",
    "cid": "bafkreic6n44bdyrchxr5jbcxpucik3wb4tff2g7pm3ptwg4amaxerntney"
  }
}
```

- **A service that takes tokens MUST check `request` when it's there**, on
  every one, even if it never asks for it. It MUST NOT act on the body before
  checking `cid`.
- Strings are compared as they are. Nothing is decoded or normalized.
- A query whose `target` would be longer goes as the body of a `POST`
  ([08 §1](08-queries.md#1-a-query)), which `cid` covers.
- A service MAY ask for it (§5), for requests that spend or delete, say.
- The same request sent twice carries the same token. To stop that, a service
  MAY refuse a record's `id` it has taken before, until it expires. A client
  that means to send a request again signs again, with a later `published`: two
  that are the same but for their `work` have one `id`.

## 5. Refusals

A service that needs a token, or refuses the one it got, answers `401` with

```http
WWW-Authenticate: Ankh url="https://api.example.com/", keys="https://api.example.com/ankh"
```

| Parameter | Sent | Meaning |
| --- | --- | --- |
| `url` | always | What to put in `url` |
| `keys` | always | Where to send key records (§3.1): the URL that `/records` goes after, with no `/` at its end |
| `bind` | if needed | `"request"`: the token must have `request` (§4) |
| `error` | when it applies | `key-missing`, `key-revoked` or `key-expired`, as in [07 §1.6](07-relays.md#16-errors) |
| `key` | with `key-missing` | The record's `key` |

- **A client MUST check that `url` has the origin it sent the request to**
  before signing. Otherwise a service could get a token for another.
- On `key-missing`, the client sends the key record to `keys` (§3.1), and the
  request again. On `key-expired`, it does so if it has a later version of the
  key record than it sent there.
- Clients ignore parameters they don't know, and refuse a `bind` they don't
  know.
- An identity that isn't allowed what it asks gets `403`, and so does a token
  whose `kinds` don't have it (§8).
- If `keys` is a relay that the service can't reach, `503`.
- Relays answer in their own way (§7).

**CORS:** a service for web pages of other origins allows the
`Authorization` header in preflights, and exposes `WWW-Authenticate`
(`Access-Control-Expose-Headers`).

## 6. Signing in anywhere

`auth` is one kind for every service, so what may be signed is narrowed by
`url`:

- Signers show it when they ask, and allow the kind only by `url`
  ([12 §4](12-signers.md#4-permissions)).
- A limited key's filter that takes in `auth` SHOULD have a condition on
  `body.url` ([01 §4.1](01-keys.md#41-limited-keys)). Without one, the key
  signs in everywhere.
- Both can be narrowed further, to some of a service's operations (§8).

## 7. Relays

A request to a relay may carry a token (§2), whose `url` is the relay's base
URL ([07 §1.1](07-relays.md#11-relay-urls)):

```http
Authorization: Ankh eyJpZCI6ImJhZmty…
```

- The relay checks it as any service does
  (§3), and treats the request
  as from its `author`. It looks for the key among its own records.
- It MUST NOT ask for tokens bound to one request
  (§4), but checks those that are.
- It decides which records it may read ([08 §12](08-queries.md#12-readers)).
- Its work ([02 §7](02-records.md#7-proof-of-work)) is the request's.

Refusals are as in [07 §1.6](07-relays.md#16-errors), with
`WWW-Authenticate: Ankh` on a `401` and no parameters: a client knows the
relay's URL, and publishes its key record there.

| Situation | Answer |
| --- | --- |
| No `Authorization` | Anonymous |
| Auth needed, or checks fail | `401 auth-required` |
| No key record for it | `409 key-missing` |
| Identity not let in ([10 §1](10-policy.md#1-relay-information)) | `403 restricted` |
| The token is for other operations (§8.1) | `403 restricted` |
| Identity must meet a challenge | `403 challenge-required` ([10 §2](10-policy.md#2-challenges)) |

Subscriptions are authenticated at opening. A relay MUST end one with
`closed` and `auth-required` when its token expires.

### 7.1 As whom

A token ties a network address, and all that's asked with it, to an identity.
**A client MUST NOT authenticate to a relay as the user unless what it asks for
depends on who they are:**

- records that only their readers may read
  ([08 §12](08-queries.md#12-readers)), such as the user's wraps;
- the user's scheduled records, but for those by nobody
  ([07 §7.4](07-relays.md#74-what-clients-do));
- the user's registrations for push notifications, but for those
  [13 §4](13-push.md#4-what-an-app-does) keeps apart;
- the user's files, to upload, list or delete them, but for those
  [14 §9](14-files.md#9-what-clients-do) keeps apart;
- a relay that lets in only those it knows
  ([10 §1](10-policy.md#1-relay-information)), if the user has said that they're
  one of them, or one that has granted them something
  ([10 §2](10-policy.md#2-challenges)) that they choose to use.

Even then, only the requests that need it carry the user's token. Others to the
same relay go without. If the relay refuses one with `auth-required`, the client
authenticates as an identity made for that relay
([10 §3](10-policy.md#3-identities-for-one-relay)).

This doesn't hide the user from a relay that sees both kinds of request come
from one address. It gives the relay a guess, not a signature.

## 8. Operations

With `kinds`, a token is good for some of what a service does, and nothing
else. An app that uploads files can hold one that doesn't delete them:

```json auth.body
{
  "url": "https://files.example.com/",
  "kinds": ["<file-upload>"]
}
```

**An operation is named by a kind**, as records' types are, so anyone can add
one. No record is ever made of it. Its definition is this, with its own
`name`, which SHOULD begin with the sort of service it's for, as the same name
is the same operation everywhere:

```json definition
{
  "name": "relay-query",
  "body": { "type": "object", "fields": {} }
}
```

- **A service that takes tokens MUST check `kinds` when it's there**, on every
  one. If what the request does isn't in it, the service MUST refuse with
  `403`. So one that names no operations refuses every token with `kinds`.
- The service goes by what the request does, never by a name the client gives.
  If it does several of its operations, all must be in `kinds`, or none is
  done.
- Kinds the service doesn't know allow nothing, and aren't an error.
- **Without `kinds`, a token is for everything** the service lets its author
  do. Clients SHOULD list the operations they need, if the service names any.
- `kinds` and `request` may be together, and then both must hold.

A service says in its own documentation which operations it names.

### 8.1 A relay's

| Operation | Requests ([07 §1.2](07-relays.md#12-endpoints)) |
| --- | --- |
| `relay-publish` | `POST /records` |
| `relay-query` | `/query`, streams too |
| `relay-count` | `/count` |
| `relay-schedule` | `/scheduled` and `/scheduled/<id>`, by any method |
| `relay-push` | `/push` and `/push/<id>`, by any method |
| `relay-live` | `/live`, to open a channel, if it has them ([15 §3](15-live.md#3-joining)) |
| `file-upload`, `file-list`, `file-delete` | Those for files, if it stores them ([14 §8](14-files.md#8-who-may-upload)) |

Other requests to a relay need no token, and it ignores one sent with them.
The kinds of these are in the [test vectors](../ref/vectors/auth.json).

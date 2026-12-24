# 12 HTTP authentication

**TL;DR:** any HTTP service can know who a request is from, by a signed
record in its `Authorization` header. The record names the service, lasts at
most 10 minutes, and may be bound to one request. Relays use it
([05 §4](05-relays.md#4-authentication)), and so can any website or API.

```http
GET /account HTTP/1.1
Host: api.example.com
Authorization: Ankh eyJhdXRob3Ii….l3Vh…
```

## 1. The `auth` record

| Field | Required | Meaning |
| --- | --- | --- |
| `url` | yes | The service's base URL, in the form of [05 §1.1](05-relays.md#11-relay-urls) |
| `request` | no | The one request it's for (§4). Absent: any to the service |

```json
{
  "name": "auth",
  "storage": "regular",
  "publish": "refuse",
  "space": "forbidden",
  "expires": "required",
  "maxLifetime": 600,
  "body": {
    "type": "object",
    "fields": {
      "url": { "type": "url", "max": 2048 },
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
  "scope": ["body.url"]
}
```

`expires` is at most 10 minutes after `published`. The record is never
published: relays refuse it ([04 §3.2](04-records.md#32-definitions)).

## 2. The token

A **token** is the record without what the service can work out, then its
signature:

```
token = base64url(UTF-8(JSON(record without id, kind and sig))) ‖ "." ‖ sig
Authorization: Ankh <token>
```

- `sig` is as in the record, already base64url
  ([01 §3](01-encoding.md#3-binary-values)), so it isn't encoded twice.
- The service adds `kind`, this version's `auth`, then computes `id`
  ([04 §1](04-records.md#1-format)).
- A token whose JSON has an `id`, `kind` or `sig` MUST be refused. A later
  version's `auth` kind will be named by `kind`.
- `Ankh` is compared without regard to case, as HTTP's schemes are.

A token is about 1.2 KB. Services MUST accept headers up to 8 KB.

**It's a bearer token.** Whoever has it can use it until it expires, so a
client MUST send it only over HTTPS (or to loopback), and only to URLs under
its `url`: those that are `url`, or start with it and then `/` or `?`. That
goes for redirects too.

## 3. What a service checks

The service MUST refuse a token unless:

1. The record is valid ([04 §2](04-records.md#2-validation)), by the key
   records it finds (§3.1).
2. A relay would take a record of its time from its key
   ([03 §5](03-keys.md#5-what-relays-and-clients-do)).
3. `url` is the service's own base URL, compared as a string. A service
   goes by the URL it's configured with, not by the `Host` header.
4. `published` is at most 10 minutes from now, and `expires` is still to
   come.
5. If it has `request`, that is this request (§4).

The request is then from the record's `author`. What they may do is the
service's to say.

- Unless the service asks for `request`, a client SHOULD use one token for
  many requests, until near its expiry.
- A service MAY remember a token it has checked until it expires, and check
  only 3 to 5 again. Revocations then take effect as late as that.
- A service MAY give its own session in exchange for a token.

### 3.1 Finding the key

A key record is about 12 KB, too large for a header, so the service looks it
up on a relay of its choice, by the record's `key`
([05 §3](05-relays.md#3-keys)), every version. It says which relay when it
refuses (§5), and a client whose key record isn't there publishes it there.

- The service MUST check the key records itself
  ([03 §2](03-keys.md#2-checking-a-key-record)).
- It MAY keep them. It MUST NOT go by ones it got more than 10 minutes ago,
  unless it's subscribed to their slot, or a revoked key would still sign in.
- It MUST NOT look on a relay that the request names: anyone could then have
  it fetch any URL.

## 4. One request

With `request`, a token is good for one request and no other:

| Field | Value |
| --- | --- |
| `method` | The request's method, as sent |
| `target` | What follows `url` in the request's URL, as sent: path and query, or `""` |
| `cid` | The CID ([01 §2](01-encoding.md#2-hashing)) of the body's bytes, before any `Content-Encoding`. Absent exactly when there's no body, or an empty one |

```json
{
  "url": "https://api.example.com",
  "request": {
    "method": "POST",
    "target": "/transfers?notify=1",
    "cid": "bafkreid3yl5h7qdhwiqqinmskekmchr5ypmkkc7spg2bd3n6saaxles6qi"
  }
}
```

- **A service that takes tokens MUST check `request` when it's there**, on
  every one, even if it never asks for it. It MUST NOT act on the body before
  checking `cid`.
- Strings are compared as they are. Nothing is decoded or normalized.
- A service MAY ask for it (§5), for requests that spend or delete, say.
- The same request sent twice carries the same token. To stop that, a service
  MAY refuse a record's `id` it has taken before, until it expires. A client
  that means to send a request again signs again; two made in the same
  millisecond differ by `nonce`.

## 5. Refusals

A service that needs a token, or refuses the one it got, answers `401` with

```http
WWW-Authenticate: Ankh url="https://api.example.com", relay="https://relay.example.com"
```

| Parameter | Sent | Meaning |
| --- | --- | --- |
| `url` | always | What to put in `url` |
| `relay` | always | Where it looks for key records (§3.1), by base URL |
| `bind` | if needed | `"request"`: the token must have `request` (§4) |
| `error` | when it applies | `key-missing`, `key-revoked` or `key-expired`, as in [05 §1.6](05-relays.md#16-errors) |
| `key` | with `key-missing` | The record's `key` |

- **A client MUST check that the URL it requested is under `url`** (§2)
  before signing. Otherwise a service could get a token for another.
- On `key-missing`, the client publishes the key record to `relay`
  ([05 §2.1](05-relays.md#21-publishing-records)), and sends the request
  again.
- Clients ignore parameters they don't know, and refuse a `bind` they don't
  know.
- An identity that isn't allowed what it asks gets `403`.
- If the service can't reach its relay, `503`.
- Relays answer in their own way ([05 §4](05-relays.md#4-authentication)).

**CORS:** a service for web pages of other origins allows the
`Authorization` header in preflights, and exposes `WWW-Authenticate`
(`Access-Control-Expose-Headers`).

## 6. Signing in anywhere

`auth` is one kind for every service, so what may be signed is narrowed by
`url`:

- Signers show it when they ask, and allow the kind only by `url`
  ([07 §3](07-signers.md#3-permissions)).
- A limited key's filter that takes in `auth` SHOULD have a condition on
  `body.url` ([03 §1.1](03-keys.md#11-limited-keys)). Without one, the key
  signs in everywhere.

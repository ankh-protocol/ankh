# 14 Push notifications

**TL;DR:** an app **registers** with a relay the queries it wants to hear of
while it isn't running, and where to reach the device. The relay then sends
what matches as [Web Push](https://www.rfc-editor.org/rfc/rfc8030), encrypted
to the app: to a browser's push service, or to a **gateway** that its
developer runs, which passes it on to Apple or Google.

```
relay ── Web Push ──> a browser's push service ──────────> web app
      └─ Web Push ──> the app's gateway ──> Apple, Google ──> phone app
```

A push only wakes the app. What the relay stores is what counts, and an app
that opens queries it as if no push had come.

## 1. Registrations

A **registration** is of one app on one device, for one identity, on one
relay. An identity may have many, each with its own queries.

| Request | Does |
| --- | --- |
| `POST /push` | Registers, or replaces what was registered (§1.1) |
| `GET /push` | Lists the identity's registrations (§1.2) |
| `DELETE /push/<id>` | Removes one (§1.3) |

All need authentication ([07 §7](07-authentication.md#7-relays)), or get
`auth-required`. Their answers MUST have `Cache-Control: no-store`.

They're for the identity that the request authenticates, by the key that
signed its `auth` record. **A limited key**
([03 §4.1](03-keys.md#41-limited-keys)) sees and removes only the
registrations it made last: to it, others don't exist.

### 1.1 Registering

```json registration
{
  "name": "Example on Ivy's phone",
  "target": {
    "url": "https://push.example.com/push/kq3v…",
    "p256dh": "BCVxsr7N…",
    "auth": "BTBZMqHH…",
    "vapid": "yfWPiYE-…"
  },
  "queries": {
    "mentions": { "where": { "body.mentions": "<me>", "author": { "$ne": "<me>" } } },
    "wraps": { "where": { "kind": "<wrap>", "body.to": "<me>" } }
  }
}
```

| Member | Meaning |
| --- | --- |
| `name` | What people know the app and device by, 1 to 100 characters |
| `target` | Where to push, and the keys to do it with (§2) |
| `queries` | At least one [query](06-queries.md#1-a-query), by names of the app's choice: 1 to 32 of `A`–`Z` `a`–`z` `0`–`9` `-` `_` |

All are required. Others, in `target` too, are `invalid`.

- A query here has `where`, and may have `accept`. Others of its members are
  `invalid`.
- A registration's **id** is the CID ([13 §2](13-encoding.md#2-hashing)) of
  `target.url`'s UTF-8 bytes, so it's the same on every relay.
- One with the same id, of the same identity, is replaced whole. Nothing else
  of it is kept but `created` (§1.2).

The relay answers `200`:

```json registered
{ "id": "bafkreid7…", "expires": "2027-01-23T10:00:00.000Z" }
```

`expires` MUST be at least 30 days away. An app SHOULD register again when
it's opened and less than half of that is left, or when something in its
registration has changed.

**Limits** ([08 §1.2](08-policy.md#12-limits)): over `maxPushBytes` for the
body, `too-large`; over `maxPushQueries`, or a query over a query's own
limits, `unsupported`; a new registration over `maxRegistrations`,
`rate-limited`, without `Retry-After`, as one has to be removed first.

### 1.2 Listing

```json registrations
{ "registrations": [
  { "id": "bafkreid7…", "name": "Example on Ivy's phone", "host": "push.example.com",
    "key": "bafkreig3y…3ekm",
    "queries": { "wraps": { "where": { "kind": "<wrap>", "body.to": "<me>" } } },
    "created": "2026-12-24T10:00:00.000Z", "expires": "2027-01-23T10:00:00.000Z" }
] }
```

- `host`: `target.url`'s, with its port if it has one. A relay MUST NOT give
  anything else of `target`: whoever has it all can push to the device.
- `key`: the name of the signing key that registered it last.
- `created`: when it was first registered. The latest comes first.

To show someone all their devices, an app asks each relay they may be
registered with, their homes ([09](09-homes.md)) first, and shows each id
once. To remove a device, it removes it from each.

### 1.3 Removing

`DELETE /push/<id>` answers `204`, without a body, or `not-found`.

### 1.4 When they end

A relay MUST stop pushing to a registration, and drop it:

- at `expires`;
- once it wouldn't take a new record from the key that registered it
  ([03 §8](03-keys.md#8-what-relays-and-clients-do)), which is compromised,
  past its `until`, or no longer on the relay;
- when its target is gone (§3.2).

An app that signs someone out SHOULD remove their registration everywhere, and
then unsubscribe from its push service.

## 2. Targets

A target is a Web Push subscription, as a browser gives a web app
([Push API](https://www.w3.org/TR/push-api/)) and a gateway a phone app (§5):

| Member | Is |
| --- | --- |
| `url` | Its endpoint: `https`, with no user info or fragment, at most 2,048 characters |
| `p256dh` | The app's public key for encryption: 65 bytes, an uncompressed P-256 point |
| `auth` | The secret that goes with it: 16 bytes |
| `vapid` | The private key that pushes to it are signed with ([RFC 8292](https://www.rfc-editor.org/rfc/rfc8292)): 32 bytes, a P-256 scalar |

- All but `url` are base64url
  ([13 §3](13-encoding.md#3-binary-values)). A malformed target is `invalid`.
- **The app makes `vapid`** when it subscribes, gives the push service its
  public key (as `applicationServerKey` in a browser), and gives every relay
  it registers with the same private one. It MUST be a new one for each
  subscription, and used for nothing else.
- Web Push fixes these algorithms. What keeps a push's contents safe from
  quantum computers is `auth`
  ([rationale](../docs/rationale.md#push-is-web-push)). So the app MUST make
  it of 16 new random bytes, unless its browser does, and send it to nobody but
  relays.

## 3. What a relay sends

### 3.1 Which records

A registration's queries are as subscriptions
([06 §10](06-queries.md#10-subscriptions)) that begin after `live`: they match
what arrives, joins, spaces and readers included, as the registration's
identity may read it at that moment. A record is pushed once for each
registration, however many of its queries match. It isn't pushed:

- if its time ([01 §2.7](01-records.md#27-updated)) is over 3 days ago: old
  records arrive when someone moves to the relay;
- by a query that the address's previous version, if the relay has it, matches
  too: an edit isn't news.

A query that has come to be over the relay's limits, by what its subqueries
find, matches nothing until it isn't.

**Bursts.** A relay MAY hold back once it has sent a registration
`maxPushes` pushes ([08 §1.2](08-policy.md#12-limits)) within 10 minutes. The
last of them MUST then be a **catch-up**, with neither `record` nor `id`
(§3.3): there may be more than it says. If more matches after that, the relay
MUST send another once the 10 minutes are over.

### 3.2 The request

One `POST` to `url`, as
[RFC 8030 §5](https://www.rfc-editor.org/rfc/rfc8030#section-5) says:

```http
POST /push/kq3v… HTTP/1.1
Host: push.example.com
Authorization: vapid t=eyJ0eXAi…, k=BP4z9KsN…
Content-Encoding: aes128gcm
Content-Type: application/octet-stream
TTL: 259200
Urgency: high

…2,800 bytes…
```

- **Body:** the message (§3.3), encrypted to `p256dh` and `auth`
  ([RFC 8291](https://www.rfc-editor.org/rfc/rfc8291)) and padded so that the
  body is **exactly 2,800 bytes**.
- **`Authorization`:** a token signed with `vapid`
  ([RFC 8292](https://www.rfc-editor.org/rfc/rfc8292)). `aud` is `url`'s
  origin, `exp` at most 24 hours away, and `sub` the relay's `contact`
  ([08 §1](08-policy.md#1-relay-information)) if it has one, otherwise its
  base URL.
- **`TTL`:** 3 days, in seconds.
- No `Topic`, which would tell the push service what goes together.

| Answer | The relay |
| --- | --- |
| `2xx` | Is done |
| `429`, `5xx`, none | SHOULD try again, after `Retry-After` if there is one, until the `TTL` is over. SHOULD drop a registration that failed for 3 days |
| `404`, `410`, any other | MUST drop the registration |

### 3.3 The message

JSON, in UTF-8:

```json push-message
{ "relay": "https://relay.example.com", "identity": "did:key:uoCQ1CJy…dKsw",
  "queries": ["mentions"], "record": { "id": "bafkreiccc3…", … } }
```

| Member | Meaning |
| --- | --- |
| `relay` | The relay's base URL |
| `identity` | Whose registration it is: several of an app's accounts may have one target |
| `queries` | The names of the queries that matched |
| `record` | The record, whole and without `meta`, if the message then fits |
| `id` | Otherwise, its id, to query it by |

To get it by its `id`, an app adds that to the `where` of a query that matched:
a record of a kind with `readers`, or an unlisted one, isn't found by `id`
alone ([06 §12](06-queries.md#12-readers)).

It fits if it's at most **2,697 bytes**, which is what 2,800 leave after Web
Push's own 103. A post usually does. A wrap doesn't. A catch-up (§3.1) has
only the first three.

## 4. What an app does

- **Decrypts** the push, and discards one that doesn't open: whoever has the
  target's `url` and `vapid` can send it anything, but without `auth` nothing
  that opens.
- **Checks the record** as any other ([01 §8](01-records.md#8-validation)),
  and gets one it has only the `id` of. If it can't do either in the time the
  system gives it, it says only that there's something new.
- **Shows each record once.** The same one comes from each relay the app
  registered with.
- **On a catch-up**, queries the relay for what's new.
- **Registers with each of the user's homes**
  ([09 §4](09-homes.md#4-reading)), as what others send them may reach only
  one, and with any other relay it wants to hear of, such as a space's. When
  the homes change, so do these.
- **Keeps apart what relays shouldn't tie to the user**, as unlisted records
  ([02 §3.9](02-definitions.md#39-unlisted)) are for. It registers for those as
  an identity made for the relay
  ([08 §3](08-policy.md#3-identities-for-one-relay)), with a target of their
  own: one `url` in two registrations shows that they're of one device. Other
  devices can't list these.
- **Leaves out what it wouldn't show**, by its queries: the user's own
  records, and those they have muted
  ([06 §8](06-queries.md#8-joins)). Browsers and Apple require something to be
  shown for every push, or most.

## 5. Gateways

Apple and Google take pushes to an app only from its developer. So the
developer runs a gateway: a push service, as relays see it, that passes on
what it gets.

- It MUST take the requests of §3.2, answer them as
  [RFC 8030](https://www.rfc-editor.org/rfc/rfc8030#section-5) says, and check
  that they're signed with the key the subscription was made with
  ([RFC 8292 §4](https://www.rfc-editor.org/rfc/rfc8292#section-4)).
- It MUST answer `404` or `410` only when the device's token no longer works.
  Trouble with its own credentials is a `5xx`, or relays would drop everyone.
- It MUST let a device subscribe more than once, and give it URLs that don't show
  they're the same one's (§4).
- It can't read what it passes on, and MUST NOT ask the app for the keys.
- 2,800 bytes are 3,734 in base64url, which leaves room for the rest in the
  4,096 that Apple and Google take.

How an app subscribes with its own gateway is between the two. A
[reference gateway](../push/) does it for both, and says how each platform's
apps receive pushes.

## 6. Security considerations

- **What others learn:**

  | Who | Learns |
  | --- | --- |
  | The push service, Apple or Google | That the app on this device got a push, and when. From browsers' push services: from which relay's address |
  | The gateway | The same, for all of the app's users |
  | The relay | The device's name and target, and what it wants to hear of |

  None but the relay learns whose it is, what matched, or its size.
- **Relays send requests to URLs that anyone gives them.** They MUST NOT
  connect to private or loopback addresses, checking the address they connect
  to and not only the name, MUST NOT follow redirects, and SHOULD ignore the
  answer's body. As anything but a push service refuses the first push, it
  gets no second (§3.2).
- **A stolen signing key** can register a thief's device, which then hears of
  what the relay lets the identity read. The list (§1.2) shows it, and
  revoking the key ends it (§1.4).
- **A stolen `target`** lets someone push false messages to the app. They can't
  forge a record's signature, so an app MUST NOT act on anything but a record
  it has checked.

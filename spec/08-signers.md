# 08 Signers

A **signer** holds an identity's secrets and signs for apps that shouldn't
hold them: a browser or an extension signing for web pages, a program on the
computer signing for other programs, an app on a phone signing for other
apps, or a service elsewhere signing for whoever it's paired with. The app it
signs for is its **client**.

Nostr grew one interface for each of these (NIP-07, NIP-46, NIP-55 and
NIP-5F), each with its own names, parameters, account model and errors.
Ankh has one: the same methods, parameters, permissions and errors, carried
by four transports (§5 to §8). A client written against one moves to another
by changing how it sends a request, nothing else.

## 1. Model

- A client **holds** an identity once the user has connected it to that
  identity (§2.1), and until it disconnects (§2.2) or the user takes it back.
  A client may hold several. There is no "current" identity: every call that
  acts as an identity names it, and a call naming one the client doesn't hold
  fails with `not-found`, without asking anyone.
- The client keeps the identities it was given. The signer never lists them:
  a client finds out that it no longer holds one when a call naming it fails
  with `not-found`, and then forgets it.
- The signer knows each client by a **client name** that the transport gives
  it, never by what the client says about itself:

  | Transport | Client name |
  | --- | --- |
  | Browser (§5) | the origin of the page or worker, such as `https://example.com` |
  | Unix socket (§6) | the secret it was given at its first connection |
  | Android (§7) | the package name, such as `com.example.app` |
  | Remote (§8) | the connection |

- For each client and each identity it holds, the signer keeps what the
  client may do without asking (§3), and asks the user about the rest.
- The signer signs; it never publishes. The client publishes what it gets
  back, to whichever relays it likes.

## 2. Methods

A request is a method and its parameters, and is answered with a result or
an error (§4). On the wire, as on the Unix socket and to remote signers:

```json
{ "id": "7", "method": "sign", "params": { "identity": "did:key:z4cyRCtS…nGP4", "record": { … } } }
{ "id": "7", "result": { "id": "1220bbb2…e1", "author": "did:key:z4cyRCtS…nGP4", … } }
{ "id": "7", "error": { "code": "not-allowed", "message": "the user declined" } }
```

- `id` is a string the client chooses, unique among its requests in flight,
  and the response repeats it. Responses can come in any order.
- `params` is an object. A signer ignores members it doesn't know, so a
  client can send what a later version reads. A member it knows with the
  wrong type is `invalid`.
- Identities are DIDs ([02 §1](02-identity.md#1-the-identity)), and payloads
  base64url ([01 §3](01-encoding.md#3-binary-values)), as everywhere in Ankh.

| Method | Params | Result | Asks the user |
| --- | --- | --- | --- |
| `connect` | `permissions?`, `client?`, `secret?` | `{ "identity": … }` | always |
| `disconnect` | `identity` | `true` | never |
| `sign` | `identity`, `record`, `definition?` | the signed record | unless allowed (§3) |
| `derive` | `identity`, `info` | a 32-byte secret, base64url | unless allowed (§3) |
| `issue` | `identity`, `key`, `name?`, `until?` | a key record | always; optional |
| `issueLimited` | `identity`, `key`, `allow`, `name?`, `until?` | a key record | always; optional |
| `revoke` | `identity`, `key`, `allow?`, `revoked`, `endorsed?` | a key record | always; optional |

`encrypt` and `decrypt` are reserved for when private messages are specified
(§2.6). A method the signer doesn't support, or doesn't know, is
`unsupported`.

### 2.1 `connect`

Asks the user to give the client an identity. The signer MUST ask, even if
the client already holds identities, and the user chooses which. It answers
`{ "identity": <the identity> }`, which the client now holds. Choosing one the
client already holds is not an error. If the user declines, it is
`not-allowed`.

| Param | Means |
| --- | --- |
| `permissions` | An array of what the client would like to do without asking (§3). |
| `client` | `{ "name", "url", "image" }`, each optional: the client's name, its web address, and an icon's URL, for the signer to show. They are the client's own words, so the signer shows them as such, beneath the client name the transport gives. In a browser the origin says who the client is, and the signer MAY ignore them. |
| `secret` | The pairing secret, on the remote transport only (§8.5). |

The one exception to asking is on the remote transport, where pairing with a
URI the user made counts as their answer (§8.5).

### 2.2 `disconnect`

The client stops holding `identity`, and what it was allowed to do as that
identity without asking is forgotten. It answers `true` whether or not the
client held it, and MUST NOT ask the user. After it, every call naming that
identity is `not-found` until the client connects it again.

### 2.3 `sign`

Signs a record as `identity`. `record` is a **template**: a record without
the members the signer fills in.

| Member | In the template |
| --- | --- |
| `kind`, `body` | Required. |
| `expires` | Optional. |
| `slot`, `prev`, `published` | Optional in an addressable kind; not allowed in a regular one. |
| `id`, `author`, `key`, `updated`, `sig` | Not allowed. |

The signer needs the kind's definition ([04 §5](04-records.md#5-kinds)), to
check what it signs and to show it. It has the core kinds, and keeps the
definitions it has been given. A client that signs a kind the signer may not
have passes its definition in `definition`; the signer checks that it hashes
to the template's `kind` ([04 §5.1](04-records.md#51-kind-ids)), and answers
`invalid` if it doesn't. Without either, the signer answers `unsupported`.

The signer:

1. Refuses, with `invalid`, a template with a member it doesn't allow, or of
   kind `key`, whose records only the root signs (§2.5).
2. Fills in `author` with `identity`, and `key` with the slot of the key
   record of the signing key it signs with: its key digest, or for a limited
   key the digest of its limits and key ([02 §3](02-identity.md#3-how-a-record-proves-its-author)).
3. For a regular kind, fills in `published` with the time by its own clock.
   For an addressable kind, fills in `updated` with the time by its own
   clock; `slot`, if the template has none, with a new lowercase ULID if the
   kind's slot is a `ulid`, or for kind `def` with the digest of the body
   ([04 §5.7](04-records.md#57-core-kinds)); and `published`, if the template has none,
   with `updated`. A template with `prev` and no `published` is `invalid`,
   since a new version carries the `published` of its address
   ([04 §1](04-records.md#1-format)).
4. Computes `id` and `sig`, and MUST check that the result is a valid record
   that follows its kind ([04 §2](04-records.md#2-validation)) before
   answering with it. A template that can't make one (a body its definition
   doesn't allow, a missing slot, `expires` not after the record's time) is
   `invalid`.

A signer that holds no usable signing key for the identity (none issued to
it, or each revoked, past its `until`, or limited to records other than this
one, [03 §1.1](03-keys.md#11-limited-keys)) answers `unavailable`. A signer
SHOULD make sure the key record of the key it signs with is on the identity's
relays, so that relays and readers can check what it signs
([05 §3](05-relays.md#3-keys)).

**Scope fields.** Some records are worth only as much as one of their body
fields says: an `auth` record lets whoever holds it act as the author at the
relay in its `relay` field ([05 §4](05-relays.md#4-authentication)), so
allowing a client to sign `auth` outright would let it act as the user at
any relay. A kind's definition names such fields in `scope`, as its **scope
fields** ([04 §5.2](04-records.md#52-definitions)); `auth`'s is `relay`. A
signer asks about a record of such a kind in terms of its scope fields'
values ("Allow example.com to sign in to relay.example.com?"), and a
permission can be narrowed to some values of them (§3).

### 2.4 `derive`

Answers with a 32-byte secret, base64url, that only this client can get,
for this identity and `info`, and that is the same every time and from every
signer for the identity. Apps use it for what they would otherwise need a
secret of their own for: a key to encrypt their own data or settings, a seed
for a wallet, an identifier unlinkable across apps.

```
secret = HKDF-SHA256(ikm  = the identity's derivation key,
                     salt = "",
                     info = "ankh/v1/derive" ‖ 0x00 ‖ UTF-8(namespace) ‖ 0x00 ‖ UTF-8(info),
                     length = 32)
```

- The derivation key is the one [02 §5](02-identity.md#5-managing-keys-non-normative)
  derives from the identity's seed. A signer without one answers
  `unsupported`.
- `info` is 1 to 256 characters, with no NUL. Anything else is `invalid`.
- `namespace` keeps clients' secrets apart. It is the client name in a
  browser (the origin), and `android:` followed by the package name on
  Android. On the Unix socket and the remote transport, which can't verify
  who a client is, it is the origin of the `url` the client gave at
  `connect`, which the user saw when they connected it. A client there that
  gave none can't derive, and gets `invalid`. Signers SHOULD tell the user,
  when they ask, that such a name is the client's claim (§10).

### 2.5 `issue` and `revoke`

Optional, for signers that hold the identity's root, or its seed. They sign
key records ([03](03-keys.md)) with the root, and answer with the key record,
which the client publishes.

- **`issue`** `{ identity, key, name?, until? }` issues `key`, a signing key
  as a `did:key`, with the body fields of the same names
  ([03 §1](03-keys.md#1-the-key-record)). If the identity has already issued
  that key, it is a new version of its key record, which changes its `name`
  or `until`.
- **`issueLimited`** `{ identity, key, allow, name?, until? }` issues `key`
  limited to what the filters in `allow` match
  ([03 §1.1](03-keys.md#11-limited-keys)), for an app that keeps a key of
  its own. The app makes a new key pair for it and sends only the public
  key. The signer shows the user what the filters allow, in words: the kinds,
  the slots, the values they require or refuse, and whether the key may
  replace or delete what's already published. A malformed `allow` is
  `invalid`. It is a method of its own, not a parameter of `issue`, so that
  a signer that doesn't know it answers `unsupported` rather than ignore
  `allow` and issue a key without limits; a client MUST NOT fall back to
  `issue`. The client checks that the key record it gets back has the `allow`
  it asked for before publishing it.
- **`revoke`** `{ identity, key, allow?, revoked, endorsed? }` revokes `key`,
  or with `allow`, the key as limited by it, with
  `revoked` `retired` or `compromised`
  ([03 §4](03-keys.md#4-changing-and-revoking-keys)), endorsing the record
  ids in `endorsed` ([03 §5](03-keys.md#5-what-relays-and-clients-do)). Revoking
  a revoked key again, with the same `revoked` or `compromised`, endorses more.

The signer MUST ask the user every time, and MUST NOT let a permission allow
any of them. A signer without the root answers `unsupported`. A new version names
the version it replaces in `prev`, so the signer fetches the key record's
latest version from the identity's relays first, if it doesn't keep it.
Disconnecting an app doesn't revoke a limited key it holds; revoking it
does.

### 2.6 `encrypt` and `decrypt`

Reserved. How private messages are encrypted isn't specified yet
([06](06-encryption.md)). When it is, the signer will hold the identity's
decapsulation key and these will use it, so clients never hold it.

## 3. Permissions

A client that knows what it will do says so when it connects, so the user
isn't asked about each post. `permissions` is an array of objects, each
naming a method as the client will call it:

| Permission | Allows, without asking |
| --- | --- |
| `{ "method": "sign", "kind": "<post>" }` | `sign` for records of that kind (one entry per kind) |
| `{ "method": "sign", "kind": "<auth>", "body": { "relay": "https://relay.example.com" } }` | `sign` for records of that kind whose scope fields have these values |
| `{ "method": "derive", "info": "settings" }` | `derive` with that `info` |
| `{ "method": "derive" }` | `derive` with any `info` |

- **Permissions are a request, not a grant.** The signer SHOULD show them to
  the user once they have chosen the identity, and MUST let the user turn any
  of them off before connecting. What the user leaves on is allowed for that
  client and that identity. What they turn off is asked about each time, as
  if it had never been requested.
- **What can't be granted is ignored**, not refused, so a client asking for
  more still connects. A signer ignores: `sign` without a valid `kind`
  ([04 §5.1](04-records.md#51-kind-ids)), which would mean every kind; kind
  `key`; `sign` for a kind it has no definition for, which it couldn't show
  the user;
  `issue`, `issueLimited` and `revoke`; `connect` and `disconnect`, which need
  no permission; unknown methods; entries that aren't objects; duplicates;
  and anything past the first 100 entries.
- **Narrowing.** `body` names values of the kind's scope fields (§2.3). A
  record is allowed by such an entry when each scope field it names has the
  value given. An entry for a scoped kind without `body` allows every value,
  which reaches far beyond the client, so a signer SHOULD start it off rather
  than on (§9). `body` naming a field that isn't one of the kind's scope
  fields, or a value of the wrong type, drops the entry.
- Members a signer doesn't know are ignored, never an error.
- `connect` answers the same whatever the user allowed. A client finds out
  what it wasn't allowed when that call asks.

A signer's rule for one value of a scope field comes before its rule for the
whole kind, so a client can be allowed one relay and refused every other.

## 4. Errors

Every transport reports the same errors, as an object with a `code` and,
optionally, a `message` for people:

| Code | Means | The client should |
| --- | --- | --- |
| `invalid` | A malformed request: a missing or mistyped param, a template the signer won't sign | Fix the call |
| `not-found` | The client doesn't hold that identity: never given, disconnected, or removed from the signer | Forget the identity |
| `not-allowed` | The user, or what they remembered, said no; or nobody answered | Keep the identity; only this call failed |
| `unsupported` | The signer doesn't do this method, or can't for this identity | Do without it |
| `unavailable` | The signer can't sign now: it is locked, has no usable key, or failed | Try again later |

A client treats a code it doesn't know as `unavailable`.

## 5. Browsers

A browser, or an extension, provides `window.ankh` to pages, and `self.ankh`
to workers, in [secure contexts](https://w3c.github.io/webappsec-secure-contexts/)
only:

```ts
interface Ankh {
  connect(options?: { permissions?: Permission[] }): Promise<AnkhSigner> // always asks
  signer(identity: string): AnkhSigner                                    // asks nothing
  disconnect(identity: string): Promise<void>                             // never asks
}

interface AnkhSigner {
  readonly identity: string
  sign(record: RecordTemplate, definition?: KindDefinition): Promise<AnkhRecord>
  derive(info: string): Promise<string>
  issue(params: { key: string; name?: string; until?: string }): Promise<AnkhRecord>
  issueLimited(params: { key: string; allow: Filter[]; name?: string; until?: string }): Promise<AnkhRecord>
  revoke(params: { key: string; allow?: Filter[]; revoked: 'retired' | 'compromised'; endorsed?: string[] }): Promise<AnkhRecord>
}
```

```ts
const signer = await window.ankh.connect({                    // "Add account"
  permissions: [
    { method: 'sign', kind: POST },                           // kind ids, from the
    { method: 'sign', kind: REACTION },                       // app's definitions
  ],
})
await publish(await signer.sign({ kind: POST, body: { content: 'Hello' } }, postDefinition))

save(signer.identity)                                        // keep it
const again = window.ankh.signer(savedIdentity)               // on later loads
await window.ankh.disconnect(signer.identity)                 // "Sign out"
```

- **Each method is the one in §2.** Methods that name an identity are a
  signer's, which fills it in. `sign` takes `definition` as a second
  argument. `connect()` resolves with a signer rather
  than an identity. Every other result is §2's, unchanged. A page can't pass
  `client`: its origin says who it is.
- **`signer(identity)` makes a signer for an identity the page saved**,
  without asking the signer anything, so it says nothing about whether the
  page still holds it: that shows on first use, as `NotFoundError`. It throws
  a `TypeError` if `identity` isn't an identity
  ([02 §1](02-identity.md#1-the-identity)).
- **A signer's identity never changes.** `signer.identity` is a plain
  property, there to read whether or not the client still holds it. Once the
  client no longer holds the identity, the signer's methods reject with
  `NotFoundError`.
- **The client name is the origin** of the document or worker that calls,
  so an iframe is its own client. A context with an opaque origin gets no
  `window.ankh`.
- **Errors are `DOMException`s**, except `invalid`, which is a `TypeError`:

  | Code | Rejects with |
  | --- | --- |
  | `invalid` | `TypeError` |
  | `not-found` | `DOMException` `NotFoundError` |
  | `not-allowed` | `DOMException` `NotAllowedError` |
  | `unsupported` | `DOMException` `NotSupportedError` |
  | `unavailable` | `DOMException` `InvalidStateError` |

- **Workers** (service, shared and dedicated) have the same API as
  `self.ankh`, as their origin, so a web app can sign with its windows
  closed. A signer MAY refuse `connect` from a worker with `not-allowed`,
  having no window of the site's to ask in front of.
- Providers SHOULD define `window.ankh` before the page's own scripts run,
  so a page can test for it once, with `'ankh' in window`.

## 6. Unix sockets

A signer on a computer listens on a Unix stream socket. Clients find it at
the path in the environment variable `ANKH_SIGNER_SOCKET`, or else at
`~/.local/share/ankh/signer.sock`.

Each side writes one JSON object per line, in UTF-8, at most 1 MiB with its
newline. The signer writes first, a greeting; the client then MAY send a
hello, once, before its first request:

```json
{"signer":"Example Signer","methods":["connect","disconnect","sign","derive"]}
{"secret":"m5Kq…"}
```

After that, requests and responses are §2's, one per line, answered in any
order.

- **Secrets.** The client name is a secret. When a client without one
  connects an identity, the signer adds `secret` to the response, beside
  `id` and `result`: 32 random bytes, base64url. The client keeps it where
  only its user can read it, and sends it in its hello on every later
  connection. The signer keeps only its digest, and the user it was given
  to. A client that sends no secret holds no identities; one that sends a
  secret the signer doesn't know, or that was given to another user, is
  treated as having sent none.
- **Who connects.** The signer MUST check each connection's peer
  credentials (`SO_PEERCRED`, `getpeereid`) and refuse users it doesn't
  serve. It SHOULD show the user, when it asks, the program it reads from
  them (its executable and command line), above the client's own `client`.
- A line that isn't a JSON object, or a request without a string `id` and
  `method`, is answered with `invalid`, with `id` `null` if it had none. A
  line over the limit closes the connection.

## 7. Android

A signer app handles the intent action `ankh.action.SIGNER`. A client
declares it under `<queries>` in its manifest, finds signers with
`PackageManager.queryIntentActivities`, lets the user choose one if there are
several, and keeps the package of the one it connected through.

- **Requests that may ask** are sent as an activity intent with that action
  and the signer's package, with the request (§2) as JSON in the string
  extra `request`, and started for a result. The signer finishes with
  `RESULT_OK` and the response as JSON in the string extra `response`.
  `RESULT_CANCELED`, or no `response`, is `not-allowed`.
- **Without showing anything**, the client calls the signer's content
  provider, whose authority is the package name followed by `.ankh`:

  ```kotlin
  contentResolver.call(Uri.parse("content://$pkg.ankh"), "request", null,
                       bundleOf("request" to json))
  ```

  It answers with a `Bundle` holding `response`. When answering would mean
  asking the user, it answers with no `response`, and the client sends the
  same request as an intent. `disconnect` never asks, so the provider always
  answers it.
- **The client name is the package name**, which the signer reads from the
  caller (`Activity.getCallingPackage`, `ContentProvider.getCallingPackage`),
  never from the request. A signer SHOULD keep the package's signing
  certificate with what it allowed, and treat the same package name signed
  by another certificate as another client.

## 8. Remote signers

A signer elsewhere, on a phone, a server or another computer, is reached
through Ankh relays. Each side makes an identity of its own for the
connection, and they send each other encrypted requests and responses as
records, which they subscribe to on the connection's relays
([05 §2.5](05-relays.md#25-subscriptions)). Because the relays carry the
messages, the signer needs no address of its own, and can sit behind NAT or
on a phone.

### 8.1 Pairing URIs

Pairing starts from one side showing the other a URI, as a link or a QR
code. A signer shows an **`ankh+signer:`** URI to a client:

```
ankh+signer:<the signer's connection identity>?relay=<relay>&secret=<secret>
```

and a client shows an **`ankh+connect:`** URI to a signer:

```
ankh+connect:<the client's connection identity>?relay=<relay>&secret=<secret>&name=…&url=…&image=…&permissions=…
```

| Parameter | Means |
| --- | --- |
| `relay` | A relay's base URL ([05 §1.1](05-relays.md#11-relay-urls)). One or more: the connection's relays. |
| `secret` | 32 random bytes, base64url. It pairs once, and is never used again. |
| `name`, `url`, `image` | `ankh+connect:` only, each optional: the `client` of §2.1. |
| `permissions` | `ankh+connect:` only, optional: §3's array, as JSON. |

- Values are percent-encoded as slots are in `ankh:` URIs
  ([01 §8](01-encoding.md#8-uris)). Parameters may come in any order.
- The URI carries the identity, not its encryption key, which would make it
  too long for a QR code. The other side fetches the key from the relays.
- A pairing URI lets whoever sees it first pair, so it is shown only to the
  user, and stops working once used.
- Apps MAY register the schemes, so that opening a link starts pairing.

### 8.2 Connection identities

Before it shows a pairing URI, or answers one, each side makes, for this
connection alone:

- a new identity ([02 §1](02-identity.md#1-the-identity));
- one signing key, issued by a key record ([03](03-keys.md));
- an encryption key, published in an `encryption-key` record
  ([06 §2](06-encryption.md#2-encryption-keys));

and publishes the key record and the `encryption-key` record to each of the
connection's relays. These stay the same for the life of the connection: a
side MUST NOT publish a new version of its `encryption-key` record during it.
Neither is ever the user's identity, and a signer serves every identity it
holds for the client through the one connection.

A side keeps its connection's root, so that when the connection ends it can
revoke its key as `retired` ([03 §4](03-keys.md#4-changing-and-revoking-keys)),
after which relays refuse its messages. It SHOULD do so.

Making an identity takes a fraction of a second, and its key record is about
12 KB, but this happens once per connection, not once per message.

### 8.3 Messages

Each request and response is a record of kind `signer-message`
([04 §10](04-records.md#10-kinds-this-specification-defines)), signed with
the sender's connection identity:

```json
{
  "author": "did:key:z4cyVf6g…tppm",
  "kind": "<signer-message>",
  "slot": "01kcf2h7r9x4c3m8v0t5w2b6qd",
  "expires": "2026-12-14T18:10:00.000Z",
  "body": {
    "to": "did:key:z4cyRCtS…nGP4",
    "ciphertext": "…"
  },
  …
}
```

```json
{
  "name": "signer-message",
  "storage": "addressable",
  "slot": { "type": "ulid" },
  "expires": "required",
  "maxLifetime": 86400,
  "fields": {
    "to": { "type": "identity", "index": ["exact"] },
    "ciphertext": { "type": "base64url" }
  },
  "required": ["to", "ciphertext"]
}
```

- `slot` is a new ULID for each message.
- `expires` SHOULD be ten minutes after `updated`, and MUST be no more than
  a day after it. A request that expires unanswered is lost; the client sends
  it again as a new message.
- `to` is the recipient's connection identity, and `ciphertext` the
  request or response (§2), encrypted (§8.4).
- Each side publishes the kind's `def` record to the connection's relays with
  its key record, if they don't have it ([05 §6](05-relays.md#6-kinds)).

Each side publishes each message to every relay of the connection, and
subscribes on each to the messages for it:

```json
{"where": {"kind": <signer-message>, "body.to": <its connection identity>, "author": <the other side's>}}
```

leaving out `author` while it doesn't yet know the other side. It handles
each message once, by its slot, since several relays deliver it, and ignores
messages from any identity but the other side's, and any that don't decrypt.
A relay that answers `key-missing` gets the sender's key record, and one that
asks for authentication ([05 §4](05-relays.md#4-authentication)) gets an
`auth` record signed by the connection identity.

### 8.4 Encryption

Each side's **first** message is sealed to the other side's encryption key
([06 §3](06-encryption.md#3-sealing)), in context `ankh/v1/signer`. Every
message after that is a box under a **session key** made from both:

```
ciphertext = seal(ek of the recipient, "ankh/v1/signer", UTF-8(slot), message)   ; first message
ciphertext = box(k of the sender, UTF-8(slot), message)                          ; every later one

k_client ‖ k_signer = HKDF-SHA256(ikm  = ss_client ‖ ss_signer,
                                  salt = "",
                                  info = "ankh/v1/signer/session",
                                  length = 64)
```

- `ss_client` and `ss_signer` are the shared secrets from the client's and
  the signer's first messages. Messages from the client are boxed with
  `k_client`, and from the signer with `k_signer`.
- `message` is the request or response's JSON, in UTF-8. The slot is the
  associated data, so a ciphertext can't be moved into another message.
- **A side sends only its first message until it has received the other
  side's.** After that it has both shared secrets. Relays don't promise
  order, so a box that arrives before the sealed message it depends on is
  held until it arrives.
- The session key needs both shared secrets, and so both sides'
  decapsulation keys: an attacker holding one of them reads the first
  message sealed to it, and nothing after.

### 8.5 Pairing

From an **`ankh+signer:`** URI:

1. The client makes its connection identity (§8.2), fetches the signer's
   `encryption-key` record from the URI's relays, and sends a `connect`
   request with the URI's `secret` in its params. It is the client's first
   message, so it's sealed.
2. The signer checks that the secret is the URI's and unused. If it isn't,
   it ignores the message and answers nothing. Otherwise it asks the user
   (§2.1), unless the user made the URI for one identity and set its
   permissions then, which counts as their answer, and answers the request:
   its first message, sealed to the client's encryption key.

From an **`ankh+connect:`** URI, which stands for a `connect` request with
`id` `connect` and the URI's `client` and `permissions`:

1. The signer shows the request and asks the user (§2.1). With their answer,
   it makes its connection identity and answers that request, with the URI's
   `secret` added to the result, `{ "identity": …, "secret": … }`: its first
   message, sealed to the client's encryption key.
2. The client checks the secret, and ignores the message if it isn't its
   URI's. Its first request after it is sealed to the signer's key, and
   completes the session.

After pairing, the client holds the identity the user chose, and connects
others with `connect` over the same connection, without a secret.

## 9. Asking the user (non-normative)

How a signer asks is up to it. What has worked in Din, whose Nostr signer
serves web pages, programs and Nostr Connect clients:

- **Show who is asking by the name the transport gives** (the origin, the
  package, the program), and the client's own words beneath it.
- **Ask in place only when the user is there.** A request made right after
  the user pressed something in the client is a dialog; any other (a page
  on load, a background tab, a worker, a remote client) is a notification
  first, which brings up the dialog when clicked and is a no when dismissed.
- **Offer answers that last.** Allow once, Always allow for that kind (or
  that relay, for a scoped kind), Don't allow. Remember them per client and
  per identity, and let the user take them back.
- **Start broad permissions off.** In the connect prompt, a permission for
  a scoped kind without `body` starts off, under a disclosure, while the rest
  start on.
- **Limit how often a client may ask**, and stop asking for a while after a
  no that wasn't remembered.
- **Show what is signed.** The kind's name, and the body, as the kind is
  shown in the signer's own client where it knows the kind, and the raw JSON
  where it doesn't.

## 10. Security considerations

- A signer keeps an identity's secrets from being taken, and its use from
  going unnoticed. It doesn't stop a client from misusing what the user
  allowed it.
- A browser's and Android's client names are checked by the platform. The
  Unix socket's and the remote transport's are secrets, which say that a
  client is the one the user connected, not what it is: its `client` is
  only its claim, and so is the namespace `derive` uses for it. A program
  that claims another's `url` gets that app's derived secrets once the user
  connects it, so signers SHOULD show such a name as unverified, and ask
  before `derive` unless the user allowed it.
- On the remote transport, relays see that two identities exchange messages,
  and when, and how large, but not what they say, or which of the user's
  identities they are about. Connection identities are new for each
  connection, so they link one connection's messages and no more.
- A pairing URI pairs whoever uses it first: it is as secret as a password
  until it's used.

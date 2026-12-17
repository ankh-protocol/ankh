# 10 Channels

A **channel** connects two programs through Ankh relays, so that they can
send each other encrypted requests, responses and notifications: an app and
a signer on the user's phone, an app and a wallet, a client and a service.
Each side makes an identity of its own for the channel, and the messages are
records, which each side subscribes to on the channel's relays
([05 §2.5](05-relays.md#25-subscriptions)). Because the relays carry the
messages, neither side needs an address of its own, and either can sit
behind NAT or on a phone.

A channel carries one **protocol**, which defines its methods, notifications
and errors. Remote signers are the first ([08 §8](08-signers.md#8-remote-signers)).
Nostr grew a separate kind, encryption and pairing for each such protocol
(NIP-46 for signers, NIP-47 for wallets, NIP-90 for services); Ankh has one
for all of them.

In a channel, the **client** is the side that opens it and asks, and the
**service** is the side that answers.

## 1. Connection identities

Before it shows a pairing URI (§5), or answers one, each side makes, for
this channel alone:

- a new identity ([02 §1](02-identity.md#1-the-identity));
- one signing key, issued by a key record ([03](03-keys.md));
- an encryption key, published in an `encryption-key` record
  ([06 §2](06-encryption.md#2-encryption-keys));

and publishes the key record and the `encryption-key` record to each of the
channel's relays. These stay the same for the life of the channel: a side
MUST NOT publish a new version of its `encryption-key` record during it.
Neither is ever the user's identity, and a connection identity is used for
one channel, and so one protocol, alone. Once paired, each side knows the
other only by its connection identity, as a program on the web knows a
server by its host name.

A side keeps its connection's root, so that when the channel ends it can
revoke its key as `retired` ([03 §4](03-keys.md#4-changing-and-revoking-keys)),
after which relays refuse its messages. It SHOULD do so.

Making an identity takes a fraction of a second, and its key record is about
12 KB, but this happens once per channel, not once per message.

## 2. The `channel-message` kind

Each message is a record of kind `channel-message`
([04 §10](04-records.md#10-kinds-this-specification-defines)), signed with
the sender's connection identity:

```json
{
  "author": "did:key:z4cyVf6g…tppm",
  "kind": "<channel-message>",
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
  "name": "channel-message",
  "storage": "regular",
  "expires": "required",
  "maxLifetime": 86400,
  "fields": {
    "to": { "type": "identity", "index": ["exact"] },
    "ciphertext": { "type": "base64url" }
  },
  "required": ["to", "ciphertext"]
}
```

- It is regular: a message is never edited.
- `expires` SHOULD be ten minutes after `updated`, and MUST be no more than
  a day after it. A request that expires unanswered is lost; the client sends
  it again in a new message.
- `to` is the recipient's connection identity, and `ciphertext` the message
  (§3), encrypted (§4).
- Each side publishes the kind's `def` record to the channel's relays with
  its key record, if they don't have it ([05 §6](05-relays.md#6-kinds)).

Each side publishes each message to every relay of the channel, and
subscribes on each to the messages for it:

```json
{"where": {"kind": <channel-message>, "body.to": <its connection identity>, "author": <the other side's>}}
```

leaving out `author` while it doesn't yet know the other side. It handles
each record once, by its id, since several relays deliver it, and ignores
messages from any identity but the other side's, and any that don't decrypt.
A relay that answers `key-missing` gets the sender's key record, and one that
asks for authentication ([05 §4](05-relays.md#4-authentication)) gets an
`auth` record signed by the connection identity.

## 3. Messages

A message is a JSON object, in UTF-8: a **request**, a **response** to one,
or a **notification**, which is never answered.

```json
{ "id": "7", "method": "sign", "params": { … } }
{ "id": "7", "result": { … } }
{ "id": "7", "error": { "code": "not-allowed", "message": "the user declined" } }
{ "method": "payment-received", "params": { … } }
```

- A request has a string `id`, a string `method` and an object `params`. A
  response repeats the request's `id`, and has either a `result`, any JSON
  value, or an `error`. A notification has a `method` and `params`, and no
  `id`.
- `id` is chosen by the side that sends the request, unique among its
  requests in flight. Responses can come in any order.
- The client sends requests; the service answers them. Either side may send
  notifications. A protocol may let the service send requests too.
- An error is an object with a string `code` and, optionally, a `message`
  for people. Every protocol has `invalid`, for a malformed request (a
  missing or mistyped param), and `unsupported`, for a method the side
  doesn't support or doesn't know; a protocol adds its own.
- A side ignores members of `params` it doesn't know, so the other can send
  what a later version reads. A member it knows with the wrong type is
  `invalid`. A notification it doesn't know, it ignores.
- A message that isn't a JSON object of one of these forms, or a request
  without a string `id` and `method`, is answered with `invalid`, with `id`
  `null` if it had none.
- Identities are DIDs ([02 §1](02-identity.md#1-the-identity)), and payloads
  base64url ([01 §3](01-encoding.md#3-binary-values)), as everywhere in Ankh.

A protocol defines its methods, their params and results, its notifications,
and its error codes, and which request opens the channel (§5).

## 4. Encryption

Each side's **first** message is sealed to the other side's encryption key
([06 §3](06-encryption.md#3-sealing)), in context `ankh/v1/channel`. Every
message after that is a box under a **session key** made from both:

```
ciphertext = seal(ek of the recipient, "ankh/v1/channel", UTF-8(to), message)   ; first message
ciphertext = box(k of the sender, UTF-8(to), message)                           ; every later one

k_client ‖ k_service = HKDF-SHA256(ikm  = ss_client ‖ ss_service,
                                   salt = "",
                                   info = "ankh/v1/channel/session",
                                   length = 64)
```

- `ss_client` and `ss_service` are the shared secrets from the client's and
  the service's first messages. Messages from the client are boxed with
  `k_client`, and from the service with `k_service`.
- `message` is the message's JSON (§3), in UTF-8, and `to` the recipient's
  connection identity, the record's `to`, which is the associated data. The
  sender's signature already binds the ciphertext to its record, and the
  box's random nonce makes each ciphertext new, so a message needs no slot
  or other number of its own.
- **A side sends only its first message until it has received the other
  side's.** After that it has both shared secrets. Relays don't promise
  order, so a box that arrives before the sealed message it depends on is
  held until it arrives.
- The session key needs both shared secrets, and so both sides'
  decapsulation keys: an attacker holding one of them reads the first
  message sealed to it, and nothing after.

## 5. Pairing

Pairing starts from one side showing the other a URI, as a link or a QR
code. The service shows the client a URI of its protocol's scheme,
**`ankh+<protocol>:`**:

```
ankh+<protocol>:<the service's connection identity>?relay=<relay>&secret=<secret>
```

and the client shows the service an **`ankh+connect:`** URI:

```
ankh+connect:<the client's connection identity>?protocol=<protocol>&relay=<relay>&secret=<secret>
```

| Parameter | Means |
| --- | --- |
| `relay` | A relay's base URL ([05 §1.1](05-relays.md#11-relay-urls)). One or more: the channel's relays. |
| `secret` | 32 random bytes, base64url. It pairs once, and is never used again. |
| `protocol` | `ankh+connect:` only: the protocol's name. |

A protocol MAY define more parameters for either URI.

- A protocol's name is made of `a`–`z`, `0`–`9` and `-`, as `signer` is.
  `connect` is not a protocol's name.
- Values are percent-encoded as slots are in `ankh:` URIs
  ([01 §8](01-encoding.md#8-uris)). Parameters may come in any order.
- The URI carries the identity, not its encryption key, which would make it
  too long for a QR code. The other side fetches the key from the relays.
- A pairing URI lets whoever sees it first pair, so it is shown only to the
  user, and stops working once used.
- Apps MAY register the schemes, so that opening a link starts pairing: an
  app that serves a protocol registers its `ankh+<protocol>:` scheme, and
  `ankh+connect:` reaches whichever app the user chooses for the protocol it
  names.

Each protocol names its **opening request**, whose result is a JSON object.

From an **`ankh+<protocol>:`** URI:

1. The client makes its connection identity (§1), fetches the service's
   `encryption-key` record from the URI's relays, and sends the opening
   request with the URI's `secret` in its params. It is the client's first
   message, so it's sealed.
2. The service checks that the secret is the URI's and unused. If it isn't,
   it ignores the message and answers nothing. Otherwise it answers the
   request: its first message, sealed to the client's encryption key.

From an **`ankh+connect:`** URI, which stands for an opening request with
`id` `connect` and the params the protocol reads from the URI:

1. The service makes its connection identity and answers that request, with
   the URI's `secret` added to the result as `secret`: its first message,
   sealed to the client's encryption key.
2. The client checks the secret, and ignores the message if it isn't its
   URI's. Its first request after it is sealed to the service's key, and
   completes the session.

A secret that doesn't match answers nothing, so nobody can tell an unused
URI from a wrong guess.

## 6. Security considerations

- Relays see that two identities exchange messages, and when, and how large,
  but not what they say, which protocol they speak, or which of the user's
  identities they are about. Connection identities are new for each
  channel, so they link one channel's messages and no more.
- A pairing URI pairs whoever uses it first: it is as secret as a password
  until it's used.
- A channel's connection identity says only that a side is the one paired,
  not what it is. What it says about itself is its claim; a protocol that
  shows it to the user shows it as such.

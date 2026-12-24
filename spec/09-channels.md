# 09 Channels

**TL;DR:** an encrypted request/response pipe between two programs (app ↔
signer, app ↔ wallet, client ↔ service), carried as records on relays, so
neither side needs a public address. One mechanism for every **protocol**;
remote signers are the first ([07 §8](07-signers.md#8-remote-signers)).

The **client** opens the channel and asks; the **service** answers.

## 1. Connection identities

Before showing or answering a pairing URI (§5), each side makes, for this
channel alone:

- a new identity ([02 §1](02-identity.md#1-the-identity));
- one signing key, in a key record ([03](03-keys.md));
- an `encryption-key` record ([06 §1](06-encryption.md#1-encryption-keys)),

and publishes both records to every channel relay.

- A side MUST NOT publish another `encryption-key` record during the channel.
- **Never the user's identity**, and never reused for another channel.
- When the channel ends, a side SHOULD revoke its key as `retired`
  ([03 §4](03-keys.md#4-changing-and-revoking-keys)); relays then refuse its
  messages.

## 2. The `channel-message` kind

```json
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<channel-message>",
  "expires": "2026-12-14T18:10:00.000Z",
  "body": {
    "to": "did:key:uoCQ1CJy…dKsw",
    "key": "bafkreid7…",
    "ciphertext": "…"
  },
  …
}
```

```json
{
  "name": "channel-message",
  "storage": "regular",
  "space": "forbidden",
  "expires": "required",
  "maxLifetime": 86400,
  "readers": ["body.to"],
  "body": {
    "type": "object",
    "fields": {
      "to": { "type": "identity", "index": ["exact"] },
      "key": { "type": "cid" },
      "ciphertext": { "type": "base64url" }
    },
    "required": ["to", "ciphertext"]
  }
}
```

- Signed by the sender's connection identity. `to` is the recipient's.
- `key`: the recipient's encryption key, in each side's first message only,
  which is sealed to it (§4).
- `expires` SHOULD be `published` + 10 minutes; MUST be ≤ 1 day. Expired
  requests are resent as new messages.
- Each side publishes to every channel relay
  ([05 §2.1](05-relays.md#21-publishing-records)), and subscribes on each,
  authenticated ([05 §4](05-relays.md#4-authentication)) as its connection
  identity, since relays serve a message only to `to`
  ([05 §2.8](05-relays.md#28-readers)):

```json
{"where": {"kind": <channel-message>, "body.to": <its connection identity>, "author": <the other side's>}}
```

- Omit `author` until the other side is known.
- One subscription per channel and relay, as a request authenticates one
  identity. If a relay ends it with `auth-required`, reopen it with a new
  `auth` record.
- Dedupe by record id. Ignore other authors and anything that won't decrypt.
- On `key-missing`, send the key record; on `auth-required`, an `auth` record
  signed by the connection identity; on `challenge-required`
  ([05 §4.1](05-relays.md#41-challenges)), meet one, showing the user a `url`
  challenge. Expect one when publishing §1's records: relays challenge a new
  identity's key record hardest
  ([05 §4.2](05-relays.md#42-identities-for-one-relay)), and every connection
  identity is new.

## 3. Messages

UTF-8 JSON, JSON-RPC-like:

```json
{ "id": "7", "method": "sign", "params": { … } }
{ "id": "7", "result": { … } }
{ "id": "7", "error": { "code": "not-allowed", "message": "the user declined" } }
{ "method": "payment-received", "params": { … } }
```

| Form | Members |
| --- | --- |
| request | string `id` (unique among the sender's in flight), string `method`, object `params` |
| response | the request's `id`, and `result` (any JSON) or `error` |
| notification | `method`, `params`, no `id`; never answered |
| error | string `code`, optional `message` |

- Client sends requests; either side sends notifications. A protocol may let
  the service request too. Responses come in any order.
- Every protocol has errors **`invalid`** (malformed, or a known param
  mistyped) and **`unsupported`** (unknown method).
- Ignore unknown `params` members and unknown notifications.
- Anything malformed gets `invalid`, with `id` `null` if it had none.

A protocol defines its methods, params, results, notifications, error codes,
and its opening request (§5).

## 4. Encryption

```
ciphertext = seal(ek of the recipient, "ankh/v1/channel", UTF-8(C({"key": key, "to": to})), message)   ; first message
ciphertext = box(k of the sender, UTF-8(C({"to": to})), message)                                       ; every later one

k_client ‖ k_service = HKDF-SHA256(ikm  = ss_client ‖ ss_service,
                                   salt = "",
                                   info = "ankh/v1/channel/session",
                                   length = 64)
```

- Each side's first message is sealed ([06 §2](06-encryption.md#2-sealing));
  later ones are boxed with the sender's half of the **session key**.
- `ss_client`, `ss_service`: the shared secrets of each side's first message.
- A message with `key` is sealed, to that key; one without is boxed.
- `message` is §3's JSON in UTF-8. Associated data is the body without
  `ciphertext`.
- **Send nothing after your first message until you receive the other's.**
  Hold boxes that arrive before the sealed message they need.
- One stolen decapsulation key reveals only the first message sealed to it.

## 5. Pairing

One side shows the other a URI (link or QR). The service shows:

```
ankh+<protocol>:<the service's connection identity>?relay=<relay>&secret=<secret>
```

The client shows:

```
ankh+connect:<the client's connection identity>?protocol=<protocol>&relay=<relay>&secret=<secret>
```

| Parameter | Means |
| --- | --- |
| `relay` | A relay base URL ([05 §1.1](05-relays.md#11-relay-urls)). One or more: the channel's relays. |
| `secret` | 32 random bytes, base64url. Single use. |
| `protocol` | `ankh+connect:` only: the protocol's name. |

- Protocols MAY add parameters. Any order; percent-encoded as slots are in
  `ankh:` URIs ([01 §8](01-encoding.md#8-uris)).
- Protocol names: `a`–`z`, `0`–`9`, `-` (e.g. `signer`). `connect` is reserved.
- The encryption key is fetched from the relays, not put in the URI.
- Apps MAY register `ankh+<protocol>:` and `ankh+connect:` as URI schemes.

Each protocol names an **opening request**; its result is a JSON object.

From **`ankh+<protocol>:`**:

1. Client makes its identity (§1), fetches the service's `encryption-key`,
   and sends the opening request (sealed) with `secret` in its params.
2. Service checks the secret is the URI's and unused, else answers nothing;
   it answers (sealed).

From **`ankh+connect:`** (an implied opening request with `id` `connect` and
params from the URI):

1. Service makes its identity and answers with the URI's `secret` added to
   the result as `secret` (sealed).
2. Client ignores it unless the secret matches. Its next request is sealed
   and completes the session.

A wrong secret gets no answer, so a guess looks like an unused URI.

## 6. Security considerations

- Relays see who talks to whom, when and how much; not content, protocol or
  the user's identity. Others see none of the messages, only that the
  connection identities exist, from their key records.
- Connection identities link one channel only, but a relay can link those that
  subscribe from one network address.
- **A pairing URI is a password until used:** whoever uses it first pairs.
  Show it only to the user.
- A connection identity proves only that it's the paired side. Anything it
  says about itself is a claim; show it as such.

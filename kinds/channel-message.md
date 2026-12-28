# Channel message

A **channel** is an encrypted request/response pipe between two
programs (app ↔ signer, app ↔ wallet, client ↔ service), carried as records on
relays, so neither side needs a public address. One mechanism for every
**protocol**; remote signers are the first ([below](#remote-signers)).

The **client** opens the channel and asks; the **service** answers.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<channel-message>",
  "published": "2026-12-14T18:00:00.000Z",
  "expires": "2026-12-14T18:10:00.000Z",
  "body": {
    "to": "did:key:uoCQ1CJy…dKsw",
    "key": "bafkreid7…",
    "ciphertext": "gMAC…"
  },
  …
}
```

- Signed by the sender's connection identity. `to` is the recipient's.
- `key`: the recipient's encryption key, in each side's first message only,
  which is sealed to it ([Encryption](#encryption)).
- `expires` SHOULD be `published` + 10 minutes; MUST be ≤ 1 day. Expired
  requests are resent as new messages.
- Each side publishes to every channel relay
  ([07 §2](../spec/07-relays.md#2-publishing-records)), and subscribes on each,
  authenticated ([09 §7](../spec/09-authentication.md#7-relays)) as its connection
  identity, since relays serve a message only to `to`
  ([08 §12](../spec/08-queries.md#12-readers)):

```json query
{"where": {"kind": <channel-message>, "body.to": <its connection identity>, "author": <the other side's>}}
```

- Omit `author` until the other side is known.
- One subscription per channel and relay, as a request authenticates one
  identity. If a relay ends it with `auth-required`, reopen it with a new
  `auth` record.
- Dedupe by record id. Ignore other authors and anything that won't decrypt.
- On `key-missing`, send the key record; on `auth-required`, an `auth` record
  signed by the connection identity; on `challenge-required`
  ([10 §2](../spec/10-policy.md#2-challenges)), meet one, showing the user a
  `url` challenge. Expect one when publishing
  [Connection identities](#connection-identities)'s records: relays challenge
  a new identity's key record hardest
  ([10 §3](../spec/10-policy.md#3-identities-for-one-relay)), and every
  connection identity is new.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `to` | `identity` | yes | The recipient's connection identity |
| `key` | `cid` | no | The name of the recipient's encryption key, in each side's first message only |
| `ciphertext` | `ciphertext` | yes | The message ([below](#encryption)) |

## Connection identities

Before showing or answering a pairing URI ([Pairing](#pairing)), each side makes, for this
channel alone:

- a new identity ([01 §1](../spec/01-keys.md#1-the-identity));
- one signing key, in a key record ([01](../spec/01-keys.md));
- an `encryption-key` record, signed by its root as the key record is
  ([06 §1](../spec/06-encryption.md#1-encryption-keys)),

and publishes both records to every channel relay.

- A side MUST NOT publish another `encryption-key` record during the channel.
- **Never the user's identity**, and never reused for another channel.
- When the channel ends, a side SHOULD retire its signing key
  ([01 §7](../spec/01-keys.md#7-changing-and-revoking-keys)); relays then refuse its
  messages.

## Messages

Requests and responses are as signers' are
([13 §2.1](../spec/13-signers.md#21-messages)): the client asks and the
service answers. A protocol may let the service ask too.

Channels also carry **notifications**, which have no `id` and are never
answered. Either side sends them, and ignores those it doesn't know:

```json notification
{ "method": "payment-received", "params": { … } }
```

A protocol defines its methods, params, results, notifications, error codes,
and its opening request ([below](#pairing)).

## Encryption

```notation
ciphertext = seal(ek of the recipient, "ankh/v1/channel", UTF-8(C({"author": author, "key": key, "to": to})), message)   ; first message
ciphertext = box(k of the sender, UTF-8(C({"author": author, "to": to})), message)                                       ; every later one

k_client ‖ k_service = HKDF-SHA256(ikm  = ss_client ‖ ss_service,
                                   salt = "",
                                   info = "ankh/v1/channel/session",
                                   length = 64)
```

- Each side's first message is sealed ([06 §2](../spec/06-encryption.md#2-sealing));
  later ones are boxed with the sender's half of the **session key**.
- `ss_client`, `ss_service`: the shared secrets of each side's first message.
- A message with `key` is sealed, to that key; one without is boxed.
- `message` is [13 §2.1](../spec/13-signers.md#21-messages)'s JSON in UTF-8.
  Associated data is the record's `author`, and the body without `ciphertext`. So
  nobody can send another's message as their own.
- **Send nothing after your first message until you receive the other's.**
  Hold boxes that arrive before the sealed message they need.
- **If your first message expires unanswered**, the other side may never have had
  it, so seal the next one too. A side's shared secret is that of its latest
  sealed message, by `published`.
- One stolen decapsulation key reveals only the first message sealed to it.

## Pairing

One side shows the other a URI (link or QR). The service shows:

```pairing-uri
ankh+<protocol>:<the service's connection identity>?relay=<relay>&secret=<secret>
```

The client shows:

```pairing-uri
ankh+connect:<the client's connection identity>?protocol=<protocol>&relay=<relay>&secret=<secret>
```

| Parameter | Means |
| --- | --- |
| `relay` | A relay base URL ([07 §1.1](../spec/07-relays.md#11-relay-urls)). One or more: the channel's relays. |
| `secret` | 32 random bytes, base64url. Single use. |
| `protocol` | `ankh+connect:` only: the protocol's name. |

- Parameters are in any order, and others are ignored. They're
  percent-encoded as slots are in
  `ankh:` URIs ([02 §5.1](../spec/02-records.md#51-a-records-uri)).
- Protocol names: `a`–`z`, `0`–`9`, `-` (e.g. `signer`). `connect` is reserved.
- **What the client asks for isn't in the URI**, so it always fits in a QR
  code. It's in a [Channel request](channel-request.md). Nor is the encryption
  key, which is fetched from the relays.
- Apps MAY register `ankh+<protocol>:` and `ankh+connect:` as URI schemes.

Each protocol names an **opening request**. The `secret` goes beside its
`params` or its `result`, never inside, so a method is the same over a channel as
elsewhere.

From **`ankh+<protocol>:`**:

1. Client makes its identity
   ([Connection identities](#connection-identities)), fetches the service's
   `encryption-key`, and sends the opening request (sealed) with the
   URI's `secret` beside its `params`.
2. Service checks the secret is the URI's and unused, else answers nothing;
   it answers (sealed).

From **`ankh+connect:`**:

1. Client makes its identity, and publishes the opening request to every
   channel relay, in a [Channel request](channel-request.md) encrypted with the
   URI's `secret`. Then it shows the URI.
2. Service fetches the request from any of them
   ([Finding it](channel-request.md#finding-it)), makes its identity, and
   answers with the URI's `secret` beside the `result` (sealed).
3. Client ignores it unless the secret matches. Its next request is sealed
   and completes the session.

A wrong secret gets no answer, so a guess looks like an unused URI.

## Remote signers

A signer ([13](../spec/13-signers.md)) on another device or a server is
reached over a channel with protocol `signer`, of which it is the service.
Only the client sends requests; no notifications. One channel serves every
identity the client holds. Connection identities are never the user's.

The pairing URIs, of a signer and of a client:

```pairing-uri
ankh+signer:<the signer's connection identity>?relay=<relay>&secret=<secret>
ankh+connect:<the client's connection identity>?protocol=signer&relay=<relay>&secret=<secret>
```

The opening request is `connect` ([13 §3.1](../spec/13-signers.md#31-connect)).

- **`ankh+signer:`**: the client sends `connect` with the URI's `secret` beside
  its `params`.
  The signer asks, unless the user made the URI for one identity with
  permissions set.
- **`ankh+connect:`**: the client's `connect`, with its `client`,
  `permissions` and `definitions`, is in the [Channel request](channel-request.md).
  The signer asks, then answers with the URI's `secret` beside the `result`:

```json signer-request signer-response
{
  "id": "1",
  "method": "connect",
  "params": { "client": { "name": "Example" } },
  "secret": "m5Kq…"
}

{
  "id": "1",
  "result": {
    "identity": "did:key:uoCQ1CJy…dKsw",
    "keyRecord": { "slot": "bafkreig3y…3ekm", … },
    "methods": []
  },
  "secret": "m5Kq…"
}
```

Later `connect`s on the channel need no secret. Messages are at most 32,768
bytes ([13 §2.1](../spec/13-signers.md#21-messages)).

## Security considerations

- Relays see who talks to whom, when and how much; not content, protocol or
  the user's identity. Others see none of the messages, only that the
  connection identities exist, from their key records.
- Connection identities link one channel only, but a relay can link those that
  subscribe from one network address.
- **A pairing URI is a password until used:** whoever uses it first pairs, and
  whoever has a client's can read what it asks for. Show it only to the user.
- A connection identity proves only that it's the paired side. Anything it
  says about itself is a claim; show it as such.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "channel-message",
  "expires": "required",
  "maxLifetime": 86400,
  "readers": ["body.to"],
  "body": {
    "type": "object",
    "fields": {
      "to": { "type": "identity", "index": ["exact"] },
      "key": { "type": "cid" },
      "ciphertext": { "type": "ciphertext" }
    },
    "required": ["to", "ciphertext"]
  }
}
```

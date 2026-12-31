# Connection message

A **connection** is an encrypted request/response pipe between two
programs (app ↔ signer, app ↔ wallet, client ↔ service), carried as records on
relays, so neither side needs a public address. One mechanism for every
**protocol**; remote signers are the first ([below](#remote-signers)).

The **client** shows a URI to open the connection, and asks; the **service** takes
the URI, and answers.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<connection-message>",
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
- `key`: the recipient's encryption key, in a message sealed to it: each side's first, and
  the next if that expires unanswered ([Encryption](#encryption)).
- `expires` SHOULD be `published` + 10 minutes; MUST be ≤ 1 day. Expired
  requests are resent as new messages.
- Each side publishes to every connection relay
  ([07 §2](../spec/07-relays.md#2-publishing-records)), and subscribes on each,
  authenticated ([09 §7](../spec/09-authentication.md#7-relays)) as its connection
  identity, since relays serve a message only to `to`
  ([08 §12](../spec/08-queries.md#12-readers)):

```json query
{"where": {"kind": <connection-message>, "body.to": <its connection identity>, "author": <the other side's>}}
```

- Omit `author` until the other side is known.
- One subscription per connection and relay, as a request authenticates one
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
| `key` | `cid` | no | The name of the recipient's encryption key, in a message sealed to it |
| `ciphertext` | `ciphertext` | yes | The message ([below](#encryption)) |

## Connection identities

Before the client shows a pairing URI ([Pairing](#pairing)), and before the service
answers one, it makes, for this connection alone:

- a new identity ([01 §1](../spec/01-keys.md#1-the-identity));
- one signing key, in a key record ([01 §4](../spec/01-keys.md#4-key-records));
- an `encryption-key` record, signed by its root as the key record is
  ([06 §1](../spec/06-encryption.md#1-encryption-keys)),

and publishes both records to every connection relay.

- A side MUST NOT publish another `encryption-key` record during the connection.
- **Never the user's identity**, and never reused for another connection.
- When the connection ends, a side SHOULD retire its signing key
  ([01 §7](../spec/01-keys.md#7-changing-and-revoking-keys)); relays then refuse its
  messages.

## Messages

Requests and responses are as signers' are
([12 §2.1](../spec/12-signers.md#21-messages)): the client asks and the
service answers. A protocol may let the service ask too.

Connections also carry **notifications**, which have no `id` and are never
answered. Either side sends them, and ignores those it doesn't know:

```json notification
{ "method": "payment-received", "params": { … } }
```

A protocol defines its methods, params, results, notifications, error codes,
and its opening request ([below](#pairing)).

## Encryption

```notation
ciphertext = seal(ek of the recipient, "ankh/v1/connection", UTF-8(C({"author": author, "key": key, "to": to})), message)   ; a sealed message
ciphertext = box(k of the sender, UTF-8(C({"author": author, "to": to})), message)                                       ; any other

k_client ‖ k_service = HKDF-SHA256(ikm  = ss_client ‖ ss_service,
                                   salt = "",
                                   info = "ankh/v1/connection/session",
                                   length = 64)
```

- Each side's first message is sealed ([06 §2](../spec/06-encryption.md#2-sealing)), and
  the next too if that goes unanswered; later ones are boxed with the sender's half of the **session key**.
- `ss_client`, `ss_service`: the shared secrets of each side's latest sealed message.
- A message with `key` is sealed, to that key; one without is boxed.
- `message` is [12 §2.1](../spec/12-signers.md#21-messages)'s JSON in UTF-8.
  Associated data is the record's `author`, and the body without `ciphertext`. So
  nobody can send another's message as their own.
- **Send nothing after your first message until you receive the other's.**
  Hold boxes that arrive before the sealed message they need.
- **If your first message expires unanswered**, the other side may never have had
  it, so seal the next one too. A side's shared secret is that of its latest
  sealed message, by `published`.
- One stolen decapsulation key reveals only the first message sealed to it.

## Pairing

The client shows a URI, as a link or a QR code, and the service takes it. It's
never the other way round:

```pairing-uri
ankh+<protocol>:<the client's connection identity>?relay=<relay>&secret=<secret>
```

| Part | Means |
| --- | --- |
| `<protocol>` | What the client needs a service of: `a`–`z`, `0`–`9`, `-` (e.g. `signer`) |
| `relay` | A relay base URL ([07 §1.1](../spec/07-relays.md#11-relay-urls)). One or more: the connection's relays. |
| `secret` | 32 random bytes, base64url. Single use. |

- Parameters are in any order, and others are ignored. They're
  percent-encoded as slots are in
  `ankh:` URIs ([02 §5.1](../spec/02-records.md#51-a-records-uri)).
- **What the client asks for isn't in the URI**, so it always fits in a QR
  code. It's in a [Connection request](connection-request.md). Nor is the encryption
  key, which is fetched from the relays.
- A service MAY register `ankh+<protocol>:` as a URI scheme, for the protocols
  it speaks: a link then opens a signer, or a wallet, by what it's for.
- A service without a camera or links, such as one on a server, SHOULD take the
  URI as text.

Each protocol names an **opening request**.

1. Client makes its identity
   ([Connection identities](#connection-identities)), and publishes the opening
   request to every connection relay, in a [Connection request](connection-request.md)
   encrypted with the URI's `secret`. Then it shows the URI.
2. Service fetches the request from any of them
   ([Finding it](connection-request.md#finding-it)), makes its identity, fetches the
   client's `encryption-key`, and answers (sealed) with the URI's `secret`
   beside the `result` or `error`, never inside, so a method is the same over a
   connection as elsewhere.
3. Client ignores it unless the secret matches. The first that does is from the
   other side, and the URI is used. The client's next request is sealed and
   completes the session.

## Remote signers

A signer ([12](../spec/12-signers.md)) on another device or a server is
reached over a connection with protocol `signer`, of which it is the service.
Only the client sends requests; no notifications. One connection serves every
identity the client holds. Connection identities are never the user's.

The client's pairing URI:

```pairing-uri
ankh+signer:<the client's connection identity>?relay=<relay>&secret=<secret>
```

The opening request is `connect` ([12 §3.1](../spec/12-signers.md#31-connect)),
with its `client`, `permissions` and `definitions`. The signer asks the user, then
answers with the URI's `secret` beside the `result`:

```json signer-request signer-response
{
  "id": "1",
  "method": "connect",
  "params": { "client": { "name": "Example" } }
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

Later `connect`s on the connection need no secret. Messages are at most 32,768
bytes ([12 §2.1](../spec/12-signers.md#21-messages)).

## Security considerations

- Relays see who talks to whom, when and how much; not content, protocol or
  the user's identity. Others see none of the messages, only that the
  connection identities exist, from their key records.
- Connection identities link one connection only, but a relay can link those that
  subscribe from one network address.
- **A pairing URI is a password until used:** whoever answers it first pairs, and
  whoever has it can read what the client asks for. Show it only to the user.
- **Anyone can send someone a URI of their own**, to be let into that person's
  signer or wallet. A service MUST ask its user before it answers one, and SHOULD
  say to go on only if they've just had that app show it.
- A connection identity proves only that it's the paired side. Anything it
  says about itself is a claim; show it as such.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "connection-message",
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

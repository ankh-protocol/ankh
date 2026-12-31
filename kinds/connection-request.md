# Connection request

What an app asks for when it shows a pairing URI: the opening request of a
connection ([Pairing](connection-message.md#pairing)), left on its relays, encrypted,
for whoever has the URI
([08 §12.1](../spec/08-queries.md#121-unlisted-records)). So the URI
stays small enough for a QR code, however much the app asks for.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<connection-request>",
  "published": "2026-12-14T18:00:00.000Z",
  "expires": "2026-12-14T18:10:00.000Z",
  "body": {
    "locator": "Zk1x…",
    "ciphertext": "gMAC…"
  },
  …
}
```

- Signed by the client's connection identity
  ([Connection identities](connection-message.md#connection-identities)).
- `expires`: when the URI stops working. SHOULD be `published` + 10 minutes.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `locator` | `string` | yes | Where to find it, made from the URI's `secret` ([below](#encryption)) |
| `ciphertext` | `ciphertext` | yes | The request, encrypted |

## Encryption

```notation
locator    = HKDF-SHA256(ikm = secret, salt = "", info = "ankh/v1/connection/request/locator", 32)
key        = HKDF-SHA256(ikm = secret, salt = "", info = "ankh/v1/connection/request/key", 32)

ciphertext = box(key, aad, UTF-8(C(request)) ‖ padding)

aad = UTF-8(C({"author": author, "locator": locator}))
```

- `secret`: the 32 bytes in the URI. `locator` is in base64url in the record.
- `box`: [06 §2](../spec/06-encryption.md#2-sealing). `C`: the canonical form
  ([05 §1](../spec/05-encoding.md#1-json-and-canonical-form)).
- `request`: the protocol's opening request, in the form of
  [14 §2.1](../spec/14-signers.md#21-messages), with its `id`.
- `padding`: as a sealed field's ([06 §2.1](../spec/06-encryption.md#21-sealed-fields)).
- `author`: the record's, so nobody can pass the request off as another's.

It has to fit in a record, which relays take up to 65,536 bytes of by default
([10 §1.1](../spec/10-policy.md#11-which-records-it-takes)): a request of up to 32,768 bytes,
padded, does. A client with a longer one asks for less, and for the rest later.

## Finding it

By what the URI has, on each of its relays:

```json query
{ "where": { "kind": "<connection-request>", "author": "<the client's connection identity>", "body.locator": "Zk1x…" } }
```

The service MUST check that it's valid ([02 §8](../spec/02-records.md#8-validation)),
by the identity in the URI, and not expired, then open it, strip trailing spaces,
and parse the rest, which MUST be a request in canonical form. If there is none
that passes, the URI is no longer good: the service answers nothing, and SHOULD
tell the user to make a new one.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "connection-request",
  "expires": "required",
  "maxLifetime": 86400,
  "unlisted": "body.locator",
  "body": {
    "type": "object",
    "fields": {
      "locator": { "type": "string", "pattern": "[A-Za-z0-9_\\-]{43}", "index": ["exact"] },
      "ciphertext": { "type": "ciphertext" }
    },
    "required": ["locator", "ciphertext"]
  }
}
```

# Channel request

What an app asks for when it shows a pairing URI: the first request of a
channel ([Pairing](channel-message.md#pairing)), left on its relays, encrypted,
for whoever has the URI. So the URI stays small enough for a QR code, however
much the app asks for.

| Kind | `channel-request` |
| --- | --- |
| Id | `bafkreifxxphbkxnnbtlbqlauwgpzgsdiz4t3ssrexpsklinisx2uyjmdn4` |
| Storage | regular |
| In a space | never |
| Expires | always, within 86,400 seconds |
| Read by | whoever knows its `locator` ([06 §12.1](../spec/06-queries.md#121-unlisted-records)) |
| Deleted by | its author |

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<channel-request>",
  "expires": "2026-12-14T18:10:00.000Z",
  "body": {
    "locator": "Zk1x…",
    "ciphertext": "…"
  },
  …
}
```

- Signed by the client's connection identity
  ([Connection identities](channel-message.md#connection-identities)).
- `expires`: when the URI stops working. SHOULD be `published` + 10 minutes.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `locator` | `string` | yes | Where to find it, made from the URI's `secret` ([below](#encryption)) |
| `ciphertext` | `base64url` | yes | The request, encrypted |

## Encryption

```notation
locator    = HKDF-SHA256(ikm = secret, salt = "", info = "ankh/v1/channel/request/locator", 32)
key        = HKDF-SHA256(ikm = secret, salt = "", info = "ankh/v1/channel/request/key", 32)

ciphertext = box(key, aad, UTF-8(C(request)) ‖ padding)

aad = UTF-8(C({"author": author, "locator": locator}))
```

- `secret`: the 32 bytes in the URI. `locator` is in base64url in the record.
- `box`: [11 §2](../spec/11-encryption.md#2-sealing). `C`: the canonical form
  ([13 §1](../spec/13-encoding.md#1-json-and-canonical-form)).
- `request`: the protocol's opening request, in the form of
  [12 §2.1](../spec/12-signers.md#21-messages), with its `id`.
- `padding`: as a sealed field's ([11 §2.1](../spec/11-encryption.md#21-sealed-fields)).
- `author`: the record's, so nobody can pass the request off as another's.

It has to fit in a record, which every relay takes up to 65,536 bytes of
([08 §1.2](../spec/08-policy.md#12-limits)): a request of up to 32,768 bytes,
padded, does. A client with a longer one asks for less, and for the rest later.

## Finding it

By what the URI has, on each of its relays:

```json query
{ "where": { "kind": "<channel-request>", "author": "<the client's connection identity>", "body.locator": "Zk1x…" } }
```

The service MUST check that it's valid ([01 §8](../spec/01-records.md#8-validation)),
by the identity in the URI, and not expired, then open it, strip trailing spaces,
and parse the rest, which MUST be a request in canonical form. If there is none
that passes, the URI is no longer good: the service answers nothing, and SHOULD
tell the user to make a new one.

## Definition

The exact definition, whose hash is the kind's id
([02 §2](../spec/02-definitions.md#2-kind-ids)):

```json definition
{
  "name": "channel-request",
  "storage": "regular",
  "space": "forbidden",
  "expires": "required",
  "maxLifetime": 86400,
  "unlisted": "body.locator",
  "body": {
    "type": "object",
    "fields": {
      "locator": { "type": "string", "pattern": "[A-Za-z0-9_\\-]{43}", "index": ["exact"] },
      "ciphertext": { "type": "base64url" }
    },
    "required": ["locator", "ciphertext"]
  }
}
```

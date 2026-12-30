# Encryption key

Says which key to encrypt to for an identity. Private messages are sealed to it, and
its owner encrypts to it what they keep for themselves, such as drafts and bookmarks.

This is one of [the protocol's own kinds](README.md#part-of-the-protocol). The rules are in
[06 §1](../spec/06-encryption.md#1-encryption-keys).

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<encryption-key>",
  "slot": "bafkreid7…",
  "published": "2026-12-01T09:00:00.000Z",
  "updated": "2026-12-01T09:00:00.000Z",
  "body": {
    "publicKey": "ujCQ…"
  },
  …
}
```

- **The slot is the key's name**, a hash of its author and the key. What's encrypted to
  the key says so by that name, so its owner knows what opens it.
- **The root signs it.** Whoever could publish one could read what's sent to the identity
  from then on, so a stolen signing key can't.
- **It can't be deleted, and never expires**, or an older one would be used again.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `publicKey` | `key` | yes | The key to encrypt to, an ML-KEM-768 key ([05 §5](../spec/05-encoding.md#5-keys)) |
| `revoked` | `string` | no | Don't encrypt to it any more. `retired`: nobody should; `compromised`: someone else may have what opens it. No later version takes that back |

## Writing

The signer that holds the root makes it, with the identity, and publishes it to the
identity's homes ([12 §6.2](../spec/12-signers.md#62-encryption-keys)). Apps never do.
It's changed only when what opens it may have leaked, or for a new algorithm.

## Queries

| Finds | Query |
| --- | --- |
| Someone's keys, the latest first | `{"kind": <encryption-key>, "author": <them>}` |
| The one that something is encrypted to | `{"kind": <encryption-key>, "slot": <its key>}` |

Before encrypting to someone, get their current key, as
[06 §1](../spec/06-encryption.md#1-encryption-keys) says. If that one is revoked, don't use
one before it.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "encryption-key",
  "slot": { "type": "cid", "from": ["author", "body.publicKey"] },
  "key": "root",
  "expires": "forbidden",
  "deleters": [],
  "body": {
    "type": "object",
    "fields": {
      "publicKey": { "type": "key", "role": ["encryption"] },
      "revoked": { "type": "string", "values": ["retired", "compromised"], "ratchet": true }
    },
    "required": ["publicKey"]
  }
}
```

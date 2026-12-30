# Signing key

Says that a key signs for an identity, what it may sign, and until when. A device or
an app has one of its own, and every record it signs names it. A record of this kind is
called a **key record**.

This is one of [the protocol's own kinds](README.md#core). The rules are in
[01 §4](../spec/01-keys.md#4-key-records) and the sections after it.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreiacm6…4dxa",
  "kind": "<signing-key>",
  "slot": "bafkreig3y…3ekm",
  "published": "2026-12-07T01:13:20.000Z",
  "updated": "2026-12-07T01:13:20.000Z",
  "body": {
    "publicKey": "usCQ…",
    "until": "2027-03-07T01:13:20.000Z"
  },
  …
}
```

- **The slot is the key's name**, a hash of its author, the key and its limits. Records
  that the key signs have it in their `key` ([02 §2.3](../spec/02-records.md#23-key)).
- **The root signs it**, so no signing key can make another
  ([03 §3.11](../spec/03-definitions.md#311-key)).
- **It can't be deleted, and never expires**: what the key signed is checked with it.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `publicKey` | `key` | yes | The signing key, public half ([05 §5](../spec/05-encoding.md#5-keys)) |
| `allow` | `array` of `filter` | no | What it may sign, by 1 to 8 filters: a record that matches any of them ([01 §4.1](../spec/01-keys.md#41-limited-keys)). Without it, anything that the root needn't sign |
| `until` | `timestamp` | no | When it stops signing ([01 §8](../spec/01-keys.md#8-what-relays-and-clients-do)) |
| `revoked` | `string` | no | `compromised`: it may have leaked, and relays take nothing more from it. No later version takes that back |
| `since` | `timestamp` | no | With `revoked`, when it leaked. Relays undo what they received from the key later, deletions too ([01 §8.1](../spec/01-keys.md#81-undoing-what-a-stolen-key-did)). A later version may change it |

It has no field for which device or app the key is on, as anyone can read it.

## Writing

Whoever holds the root makes it, such as a signer that an app asks for a key
([12 §3.6](../spec/12-signers.md#36-issue)). Publish it to every relay before anything
that the key signs.

| To | Publish |
| --- | --- |
| Add a device or an app | One for a new key, made there |
| Renew it, retire it or revoke it | A new version, as [01 §7](../spec/01-keys.md#7-changing-and-revoking-keys) says |
| Change what it may sign | One for another new key, and retire this one |

## Queries

| Finds | Query |
| --- | --- |
| The key that signed a record | `{"kind": <signing-key>, "slot": <the record's key>}` |
| All of someone's keys | `{"kind": <signing-key>, "author": <them>}` |

[07 §3](../spec/07-relays.md#3-keys) says how to get those of a whole page of records.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "signing-key",
  "slot": { "type": "cid", "from": ["author", "body.allow", "body.publicKey"] },
  "key": "root",
  "expires": "forbidden",
  "deleters": [],
  "body": {
    "type": "object",
    "fields": {
      "publicKey": { "type": "key", "role": ["signing"] },
      "allow": { "type": "array", "of": { "type": "filter", "max": 1024 }, "min": 1, "max": 8 },
      "until": { "type": "timestamp" },
      "revoked": { "type": "string", "values": ["compromised"], "ratchet": true },
      "since": { "type": "timestamp" }
    },
    "required": ["publicKey"]
  }
}
```

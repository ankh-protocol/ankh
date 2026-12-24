# 03 Key records

**TL;DR:** the root signs only key records. Each issues, changes or revokes
one signing key, which signs everything else
([02 §3](02-identity.md#3-how-a-record-proves-its-author)).

## 1. The key record

An addressable record of kind `key`, which relays act on
([04 §3.7](04-records.md#37-kinds-relays-act-on)). Its members:

| Member | Value |
| --- | --- |
| `key` | `D({"publicKey": <the author's root>})`, as every record names the key that signed it ([04 §1](04-records.md#1-format)). The root is in the author's `did:key`, so nothing is fetched. No other record may name a root. |
| `slot` | `D({"publicKey": publicKey})`, or for a limited key `D({"allow": allow, "publicKey": publicKey})`, as its definition's `from` says ([04 §3.2](04-records.md#32-definitions)). Records signed with the key put this in their `key`. |
| `expires` | Forbidden. |

Body:

| Field | Meaning |
| --- | --- |
| `publicKey` | Required. The issued signing key ([01 §5](01-encoding.md#5-keys); `role` `signing`). An unsupported type is still valid; its records stay unvalidated. |
| `allow` | 1–8 filters limiting the key (§1.1). Absent: anything but key records. |
| `name` | Label, e.g. the device. |
| `until` | Timestamp after which relays refuse new records from the key (§5). |
| `revoked` | `retired` or `compromised` (§4), a `ratchet`. |
| `endorsed` | Ids of the key's records the root vouches for (§5). |
| `content` | Description. |

```json
{
  "name": "key",
  "storage": "addressable",
  "slot": { "type": "cid", "from": ["allow", "publicKey"] },
  "confirm": true,
  "expires": "forbidden",
  "deleters": [],
  "space": "forbidden",
  "fields": {
    "publicKey": { "type": "key", "role": "signing" },
    "allow": { "type": "array", "of": { "type": "filter", "max": 1024 }, "min": 1, "max": 8 },
    "name": { "type": "string" },
    "until": { "type": "timestamp" },
    "revoked": { "type": "string", "values": ["retired", "compromised"], "ratchet": true },
    "endorsed": { "type": "array", "of": { "type": "id" }, "min": 1, "unique": true },
    "content": { "type": "string" }
  },
  "required": ["publicKey"]
}
```

```json
{
  "id": "bafkreie5eq…63bq",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreiacm6…4dxa",
  "kind": "<key>",
  "published": "2026-12-07T01:13:20.000Z",
  "updated": "2026-12-07T01:13:20.000Z",
  "slot": "bafkreig3y…3ekm",
  "body": {
    "publicKey": "usCQ…",
    "name": "Phone",
    "until": "2027-03-07T01:13:20.000Z"
  },
  "sig": "…7,856 bytes…"
}
```

**Every version at an address issues the same key with the same limits**,
since the slot is their CID.

### 1.1 Limited keys

`allow` lets an app sign with its own key without asking the user's signer
([07](07-signers.md)).

- Each filter ≤ 1,024 bytes canonical, in `where` syntax
  ([05 §2.2](05-relays.md#22-queries)), decided from the record and its
  definition alone: no `$text`, `$prefix`, subqueries, or `meta` but
  `meta.deletes`.
- A record signed with the key is **valid only if a filter matches it.**

Example: chess posts (optionally also tagged `go`), auth to one relay, one
settings record:

```json
[
  {
    "kind": "<post>",
    "body.topics": { "$all": ["chess"], "$not": { "$elemMatch": { "$nin": ["chess", "go"] } } }
  },
  { "kind": "<auth>", "body.relay": "https://relay.example.com" },
  { "kind": "<settings>", "slot": "chess" }
]
```

| Filter | Grants |
| --- | --- |
| No `kind` | Every kind. |
| Regular kind | New records only. |
| Addressable, with `slot` | That address, overwriting any key's versions. |
| Addressable, no `slot` | Every matching address of the kind, whoever wrote it. |
| A kind with `deletes` | Also deleting ([04 §6](04-records.md#6-deletion)), of whatever its author may, unless `meta.deletes` says less. |
| Space | Only with a condition on `space`; `{"$exists": true}` means all ([10 §1.1](10-spaces.md#11-owners)). |

**Deleting** isn't one kind's, so limit it with `meta.deletes`, not `kind`:

| Condition | Allows |
| --- | --- |
| `{"meta.deletes": {"$exists": false}}` | Deleting nothing |
| `{"meta.deletes": {"$not": {"$elemMatch": {"$nin": [<id, address or identity>, …]}}}}` | Deleting only these, or nothing |
| `{"meta.deletes": {"$ne": <the author>}}` | Deleting, but not everything at once ([04 §6.1](04-records.md#61-deleting-everything)) |

A filter that names no `kind`, or excludes some, SHOULD have one of them
unless the key is meant to delete.

Endorsement doesn't bypass `allow`. To change limits, issue a new key. The
root SHOULD issue each limited key once, to a fresh key pair: **a key issued
twice signs whatever either allows.**

## 2. Checking a key record

**Valid** = a valid record ([04 §2](04-records.md#2-validation)), following
§1, signed by the root in `key`, which MUST be the author's root.

## 3. A key's state

From all valid versions at the address:

| State | Rule |
| --- | --- |
| Revoked | If any version has `revoked`; `compromised` if any says so. Dated by the earliest such `updated`. |
| Endorsed | Union of all `endorsed`. Never withdrawn. |
| Until | The current version's. |

No valid key record → the key's records are **unresolved**.

## 4. Changing and revoking keys

Publish a new version, keeping `allow`. Renew by raising `until`.

**Revocation is permanent:**

- `revoked` is a `ratchet`: a version `updated` after a revoked one MUST
  have it, and `compromised` if any earlier one does. Stores refuse others
  ([04 §4.4](04-records.md#44-rules-for-storing-versions)).
- Key records can't be deleted.

| Reason | Meaning |
| --- | --- |
| `retired` | Unused; no sign of a leak. |
| `compromised` | May have leaked. Choose it if unsure: it can't go back to `retired`. |

## 5. What relays and clients do

Records from revoked or expired keys stay valid. **Relays** take them by
their time:

| Key | Relay takes | Else ([05 §1.6](05-relays.md#16-errors)) |
| --- | --- | --- |
| Past `until` | time ≤ `until` | `key-expired` |
| `retired` | time < revocation | `key-revoked` |
| `compromised` | endorsed only | `key-revoked` |

A thief holding a retired or expired key can backdate records; mark it
`compromised` to stop that.

**Clients** SHOULD warn over unendorsed records from a `compromised` key, and
MUST NOT sign with a revoked or expired key.

**Endorsing:** list ids in later versions' `endorsed` (~1,500 per version),
from the owner's own log, never from relays. Publish key records before the
records they endorse.

## 6. Closing an identity

1. To delete what the identity published as well, publish a deletion of all of
   it ([04 §6.1](04-records.md#61-deleting-everything)) first, while a key can
   still sign it.
2. Revoke its encryption keys ([06 §1](06-encryption.md#1-encryption-keys)),
   then every signing key.
3. Destroy the root secret.

Key records can't be deleted, so what their `name` and `content` say stays.

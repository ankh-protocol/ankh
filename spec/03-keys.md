# 03 Key records

**TL;DR:** the root signs only key records. Each issues, changes or revokes
one signing key, which signs everything else
([02 §3](02-identity.md#3-how-a-record-proves-its-author)).

## 1. The key record

**A key's name** is a CID that says whose it is and what it is:

```
name(author, key) = D({"author": <author>, "body": {"publicKey": <key>}})
```

or for a limited key (§1.1),
`D({"author": <author>, "body": {"allow": <its limits>, "publicKey": <key>}})`.
Records name keys by it: the one that signed them in `key`
([04 §1](04-records.md#1-format)), and the ones they're encrypted to
([06 §1](06-encryption.md#1-encryption-keys)).

A **key record** is an addressable record of kind `key`, which relays act on
([04 §3.7](04-records.md#37-kinds-relays-act-on)). It is at its key's name, by
its definition's `from` ([04 §3.2](04-records.md#32-definitions)). Its members:

| Member | Value |
| --- | --- |
| `key` | The name of the author's root, which signs it. The root is in the author's `did:key`, so nothing is fetched. No other record may name a root. |
| `slot` | The name of the key it issues. Records signed with the key put this in their `key`. |
| `expires` | Forbidden. |

Body:

| Field | Meaning |
| --- | --- |
| `publicKey` | Required. The issued signing key ([01 §5](01-encoding.md#5-keys); `role` `signing`). An unsupported type is still valid; its records stay unvalidated. |
| `allow` | 1–8 filters limiting the key (§1.1). Absent: anything but key records. |
| `name` | Label, e.g. the device. |
| `until` | Timestamp after which the key signs nothing (§5). |
| `revoked` | `compromised`: the key may have leaked (§4). A `ratchet`. |
| `content` | Description. |

```json
{
  "name": "key",
  "storage": "addressable",
  "slot": { "type": "cid", "from": ["author", "body.allow", "body.publicKey"] },
  "confirm": true,
  "expires": "forbidden",
  "deleters": [],
  "space": "forbidden",
  "body": {
    "type": "object",
    "fields": {
      "publicKey": { "type": "key", "role": ["signing"] },
      "allow": { "type": "array", "of": { "type": "filter", "max": 1024 }, "min": 1, "max": 8 },
      "name": { "type": "string" },
      "until": { "type": "timestamp" },
      "revoked": { "type": "string", "values": ["compromised"], "ratchet": true },
      "content": { "type": "string" }
    },
    "required": ["publicKey"]
  }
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
since the slot is their CID. It is of its author's too, so nobody else has a
key record there, even for the same key.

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
  { "kind": "<auth>", "body.url": "https://relay.example.com" },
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

**Signing in** is by `auth` records, to any service. A filter that takes in
that kind SHOULD have a condition on `body.url`
([12 §6](12-http-auth.md#6-signing-in-anywhere)).

To change limits, issue a new key. The root SHOULD issue each limited key once,
to a fresh key pair: **a key issued twice signs whatever either allows.**

## 2. Checking a key record

**Valid** = a valid record ([04 §2](04-records.md#2-validation)), following
§1, signed by the root in `key`, which MUST be the author's root.

## 3. A key's state

**The current version** ([04 §4.1](04-records.md#41-addresses)) **says it
all:** `revoked` and `until` are what it has. Older versions add nothing, so one
record checks everything the key signed.

- Of several relays' answers, the current version among them.
- No valid key record: the key's records are **unresolved**.

## 4. Changing and revoking keys

Publish a new version, keeping `allow` and whatever else still holds.

| To | Publish |
| --- | --- |
| Renew a key | a later `until` |
| **Retire** one no longer used, with no sign of a leak | `until` now |
| **Revoke** one that may have leaked, or if unsure | `revoked` `compromised` |

**Revocation is permanent:**

- `revoked` is a `ratchet`: a version with it is current rather than any
  without, whatever their dates
  ([04 §4.1](04-records.md#41-addresses)).
- Key records can't be deleted.

## 5. What relays and clients do

Records from revoked or retired keys stay valid, and nothing already held is
removed. What a key says decides which others are taken.

**Relays** take:

| Key | Relay takes | Else ([05 §1.6](05-relays.md#16-errors)) |
| --- | --- | --- |
| Past `until` | time ≤ `until` | `key-expired` |
| `compromised`, whatever its `until` | nothing more | `key-revoked` |

A thief holding a key past its `until` can backdate records; mark it
`compromised` to stop that.

**A compromised key is frozen:** a relay keeps the records it has from it,
serves them as before, and takes no others, whatever their dates.

**Clients** MUST NOT sign with a key that's revoked or past its `until`. They
SHOULD keep a copy of all their user publishes, which repairs need (§5.1).

Those that keep others' records freeze keys too:

- They keep what they have, and take a compromised key's other records only
  from a relay that has the revocation: it took them before it knew.
- When they see a new key of an author whose records they keep, they SHOULD
  get all of that author's key records ([05 §3](05-relays.md#3-keys)). A key
  can be revoked with no new one made, so they SHOULD also check now and then,
  or subscribe. They SHOULD ask one of the author's homes ([14](14-homes.md)),
  as another relay may not have it, or not say.
- What was sealed in another record, relays couldn't check. A client SHOULD
  show it as unverified if its key is compromised, unless it had it before
  ([06 §3](06-encryption.md#3-wraps)).

### 5.1 After a compromise (non-normative)

Undoing what a thief did is up to the author, with another key:

- **Sign again what should last.** An address doesn't name a key, so a new
  version with the same `published` keeps its place in feeds, and what links
  to it. New relays take it, and not the frozen one.
- **Replace** what the thief edited, and **delete** what they wrote, on every
  relay that has it. `{"author": …, "key": …}` finds a key's records. An
  `encryption-key` of theirs needs a newer one
  ([06 §1](06-encryption.md#1-encryption-keys)).
- **What they deleted** is gone from relays, and is refused with its old
  `published`. With a new one, it starts its address over
  ([04 §6](04-records.md#6-deletion)).
- **Regular records** can't be signed again: another key makes another record.
  Deletions are among them, so make again those that new relays should have.

## 6. Closing an identity

1. To delete what the identity published as well, publish a deletion of all of
   it ([04 §6.1](04-records.md#61-deleting-everything)) first, while a key can
   still sign it.
2. Revoke its encryption keys ([06 §1](06-encryption.md#1-encryption-keys)),
   then retire or revoke every signing key (§4).
   Retire the one that signed the deletion: relays yet to get it would refuse
   it from a compromised key (§5).
3. Destroy the root secret.

Key records can't be deleted, so what their `name` and `content` say stays.

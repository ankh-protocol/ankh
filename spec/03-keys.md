# 03 Key records

A **key record** is how an identity's root issues a signing key, changes it, or
revokes it. It is the only kind of record the root signs, and the only one
with a large signature. Every other record names the key that signed it, and
a verifier checks it against that key's key record ([02 §3](02-identity.md#3-how-a-record-proves-its-author)).

## 1. The key record

A key record is an addressable record ([04](04-records.md)) of the core kind
`key` ([04 §5.7](04-records.md#57-core-kinds)), with these differences from
other records:

| Member | In a key record |
| --- | --- |
| `key` | The author's root ([02 §1](02-identity.md#1-the-identity)), as a `did:key`: the root signs key records. For a `did:key` identity it is the same string as the `author`. No other record may name a root. |
| `slot` | The key CID ([01 §5](01-encoding.md#5-keys-and-key-cids)) of the signing key it issues; for a limited key, `D({"allow": allow, "key": key})`, the CID ([01 §2](01-encoding.md#2-hashing)) of its `allow` and its key (§1.1). Records signed with the key name this in their `key`. |
| `expires` | Not allowed: records signed with the key have to stay checkable. A key's lifetime is its `until` field. |

`sig` follows the rule for every record: it is made by the key `key` names,
which here is the root ([04 §2](04-records.md#2-validation)).

Its body:

| Field | Required | Meaning |
| --- | --- | --- |
| `key` | yes | The signing key it issues, as a `did:key` ([01 §5](01-encoding.md#5-keys-and-key-cids)) of a signing algorithm ([01 §4](01-encoding.md#4-algorithms)), or of a type the verifier doesn't support, which a later version may add: the key record is valid all the same, and records signed with the key can't be validated until the verifier supports it ([04 §2](04-records.md#2-validation)). Its key CID MUST equal `slot`, unless the record has `allow`. |
| `allow` | no | Limits the key to the records these filters match (§1.1): 1 to 8 of them. Absent, the key signs anything but key records. |
| `name` | no | A label for people, such as the device the key is on. |
| `until` | no | A timestamp ([01 §7](01-encoding.md#7-timestamps)). After it, relays stop accepting new records signed with the key (§5). |
| `revoked` | no | The key is revoked (§4): `retired` or `compromised`. |
| `endorsed` | no | The ids of records signed with the key that the root vouches for (§5): an array of CIDs, each once. |
| `content` | no | A description of the key. |

Its definition ([04 §5.2](04-records.md#52-definitions)) says the same, except
that the key is a signing key and what the slot is, which relays check as
rules of the core kind:

```json
{
  "name": "key",
  "storage": "addressable",
  "slot": { "type": "cid" },
  "expires": "forbidden",
  "deletable": false,
  "fields": {
    "key": { "type": "key" },
    "allow": { "type": "array", "of": { "type": "filter", "max": 1024 }, "min": 1, "max": 8 },
    "name": { "type": "string" },
    "until": { "type": "timestamp" },
    "revoked": { "type": "string", "values": ["retired", "compromised"] },
    "endorsed": { "type": "array", "of": { "type": "id" }, "min": 1, "unique": true },
    "content": { "type": "string" }
  },
  "required": ["key"]
}
```

An example:

```json
{
  "id": "bafkreie5eq…63bq",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "did:key:uoCQVf6g…tppw",
  "kind": "<key>",
  "published": "2026-12-07T01:13:20.000Z",
  "updated": "2026-12-07T01:13:20.000Z",
  "slot": "bafkreig3y…3ekm",
  "body": {
    "key": "did:key:usCQ…",
    "name": "Phone",
    "until": "2027-03-07T01:13:20.000Z"
  },
  "sig": "…7,856 bytes…"
}
```

Because the slot is the key CID of the key, or the CID of its `allow`
and key, every version of a key record issues the same key with the same
limits. An identity can issue one key at two addresses only by limiting it
differently, which §1.1 says not to do.

### 1.1 Limited keys

An app can hold a signing key of its own, limited to what the app does, and
sign without asking the user's signer ([08](08-signers.md)) each time. The
root signs the limits once, in the key record's `allow`, and every relay and
client checks them against that key record, which it fetches anyway to check
the signature.

`allow` is an array of 1 to 8 filters ([04 §5.3](04-records.md#53-types)),
each at most 1,024 bytes in canonical form. A record signed with the key is
valid only if one of them matches it ([04 §2](04-records.md#2-validation)).
A filter is written as a query's `where` is
([05 §2.2](05-relays.md#22-queries)), on the record's members and body paths,
and is decided from the record alone: indexed or not, a body path is read
from the body, and there is no `$text`, `$prefix`, subquery or `meta` path. For example,
a chess app that may publish new posts tagged `chess`, and `go` if it likes,
authenticate to one relay, and keep one settings record:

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

`$all` asks for every tag it lists, and `$not` with `$elemMatch` and `$nin`
refuses any tag it doesn't, so `["go", "chess"]` matches and
`["chess", "news"]` doesn't. Neither looks at what the text says.

Filters match what a record says, so:

- **Kinds.** A filter without `kind` matches records of every kind. Name the
  kinds.
- **Regular records** have no address, so a key that may create them can't
  touch anything else the user published.
- **Addressable records.** A filter on `slot` gives the key that address,
  including what other keys wrote there: any version it signs with a later
  `updated` replaces theirs. A filter on a kind without `slot`, as for
  posts, gives it every address of that kind, so the chess app above can
  replace any of the user's posts tagged `chess`, whoever wrote them. A
  filter on `prev` doesn't help, since `prev` is optional
  ([04 §6.1](04-records.md#61-addresses)).
- **Deletions.** A key may sign a deletion only if a filter matches it, by
  the ids and addresses it names, as
  `{"kind": "<deletion>", "body.ids": {"$exists": false}, "body.addresses": {"$not": {"$elemMatch": {"$nin": [...]}}}}`
  does for a list of addresses. A filter can't say "what this key signed", since
  a deletion can name records its verifier doesn't have.
- **Spaces.** A filter matches a record in a space only if it names the
  space, with a condition on `space` ([05 §2.2](05-relays.md#22-queries)),
  so a key whose filters don't mention `space` signs nothing in any space.
  `"space": <address>` keeps a filter to one, which is how an app is given a
  personal space of its own ([11 §1.1](11-spaces.md#11-owners)), and
  `"space": {"$exists": true}` lets it into every space.
- **Endorsements** don't widen it. A record the root endorsed
  (§5) is still valid only if `allow` matches it.

`allow` is part of the slot, so it can't change: a version with another
`allow`, or none, is at another address, and a version at this one that
differs is invalid. To give an app more or less, the root issues it a new
key and revokes the old one. The root SHOULD issue each limited key once,
to a key pair made for it: whoever holds a key may sign under any key record
that issues it, so a key issued twice, or issued earlier without limits,
signs whatever either allows.

## 2. Checking a key record

A key record is **valid** when it is a valid record
([04 §2](04-records.md#2-validation)) and follows §1. Its signature is checked
with the root key its `key` names, which MUST be the author's root
([02 §1](02-identity.md#1-the-identity)). For a `did:key` identity both are
in the `author`, and nothing else is needed.

## 3. A key's state

The versions of a key record (04 §6) say what has happened to its key. From the
valid versions a verifier has at the address:

- **The key** is the one in their `key` fields (always the same, by §1).
- **Allow:** the filters in their `allow`, if any (always the same, by §1.1).
- **Revoked:** the key is revoked if any version has a `revoked` field:
  `compromised` if any of them says so, otherwise `retired`. It was revoked
  at the earliest `updated` among those versions.
- **Endorsed:** the ids in any version's `endorsed`. Like a revocation, an
  endorsement can't be withdrawn.
- **Until:** the current version's `until` (04 §6.1); none if it has none.

A verifier that has no valid key record for a key can't check records signed
with it. They are **unresolved** ([04 §2](04-records.md#2-validation)).

## 4. Changing and revoking keys

To change a key's name or `until`, or to revoke it, the root publishes a new
version of its key record, with the current version as `prev`. A new version
keeps the key's `allow`: its limits never change (§1.1).

Revocation is permanent:

- A version whose `updated` is later than a revoked version's MUST have a
  `revoked` field, and if any such version says `compromised`, so MUST it.
  Stores refuse anything else, against the versions they have
  ([04 §6.4](04-records.md#64-rules-for-storing-versions)), so the current
  version shows the revocation. One without it that a store took before it
  had the revocation changes nothing either: a key's state takes revocations
  from every version (§3).
- Key records can't be deleted ([04 §8](04-records.md#8-deletion)).

The two reasons:

- **`retired`:** the key is no longer used, because the device was replaced or
  the user moved to a new algorithm. Nothing suggests anyone else has it.
- **`compromised`:** the key may have leaked. Whoever has it can sign records
  with any timestamps, so nothing tells the owner's records from theirs.

A user who isn't sure SHOULD choose `compromised`; a `retired` key can still
be marked `compromised` later, but not the other way around.

To renew a key, the root publishes a version with a later `until`.

## 5. What relays and clients do

Records signed with a revoked or expired key are still valid: they were signed
by a key the identity issued. What changes is how they're treated.

**Relays** take the records a key signed while it was in use, whenever they
arrive. A record can come years later, from another relay or from a user
moving to a new one, so what matters is when it was made:

- **Past its `until`:** a relay takes a record whose time
  ([04 §1](04-records.md#1-format)) is no later than `until`, and refuses the
  rest with `key-expired` ([05 §1.6](05-relays.md#16-errors)).
- **Retired:** a relay takes a record whose time is earlier than when the
  key was revoked (§3), and refuses the rest with `key-revoked`.
- **Compromised:** whoever has the key can sign records with any timestamps,
  so a relay takes only the records the root endorsed, and refuses the rest
  with `key-revoked`.

A key both retired and past its `until` follows both rules. Records a relay
already stored stay.

**Clients** SHOULD show a warning over every record signed with a key revoked
as `compromised`, unless the root endorsed it. They show records signed with
a `retired` key as usual. Clients MUST NOT sign with a revoked key, or with a
key whose `until` has passed.

**Endorsing.** The root vouches for records a key signed by listing their ids
in `endorsed`, in later versions of its key record, each adding to the list.
It matters once the key is compromised: what the root endorsed is still taken
and shown as usual. The root can endorse when it retires a key, before
anyone knows whether it leaked, or after it marks it compromised, from a
record the owner kept of what they published, or with the user reviewing
each record; not from what relays hold, which may include the thief's. A
version holds about 1,500 ids, and more versions hold more. A relay needs the
version that endorses a record before the record, so clients publish key
records first ([05 §3](05-relays.md#3-keys)).

Taking records by their timestamps means that whoever takes a retired or
expired key later, unnoticed, can publish records dated while it was in use.
When the owner finds out, they mark it compromised: from then on relays take
only what the root endorsed, and clients warn over everything else it signed.

A revocation only reaches verifiers that fetch it. Clients SHOULD refresh the
key records of the identities they show from time to time, and a key's `until`
bounds the dates a stolen key can sign for on relays that never see the
revocation.

## 6. Closing an identity

To close an identity, the user revokes every key it has issued and destroys
the root key's secret.

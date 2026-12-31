# 01 Identities and keys

All that anyone publishes on Ankh is **records**, signed JSON objects
([02](02-records.md)), and each is by an **identity**: a DID naming an SLH-DSA
**root key**, which never changes and signs only what says which keys are the
identity's, or erases all it published. A **key record** issues, changes or revokes one signing key, and
signing keys sign everything else.

```diagram keys
root key ── issues ──▶ phone’s signing key ── signs ──▶ records
└── issues ──▶ laptop’s signing key ── signs ──▶ records
```

## 1. The identity

In this draft an identity is a
[`did:key`](https://w3c-ccg.github.io/did-key-spec/): `did:key:`, then its
root, an SLH-DSA-SHA2-128s key ([05 §5](05-encoding.md#5-keys)):

```identity
did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw
```

**Well-formed:** a [DID](https://www.w3.org/TR/did-core/#did-syntax),
≤ 256 chars, `did:<method>:<id>`:

- `method`: `[a-z0-9]+`.
- `id`: `:`-separated segments of letters, digits, `.-_` and `%XX`; last
  non-empty.
- A `did:key`'s `id` must be a well-formed key
  ([05 §5](05-encoding.md#5-keys)), of any type.

**Supported:** a `did:key` of SLH-DSA-SHA2-128s, and `did:null:null`
(§1.1). Records by unsupported authors can't be validated
([02 §8](02-records.md#8-validation)); elsewhere identities need only be
well-formed ([rationale](../docs/rationale.md#identities-are-dids)). MUST
reject malformed ones. DID documents are unused.

An identity exists once its first key record does. **The root can't be
replaced**: lost means no new keys; stolen means the thief controls it.

### 1.1 Nobody

`did:null:null`
([did:null](https://digitalbazaar.github.io/did-method-null-spec/)) is
nobody. It authors the records of kinds with `key` `null`, unsigned, and
nothing else ([02 §6](02-records.md#6-records-by-nobody)).

- It has no root and no keys. Its records of any other kind are invalid,
  so it never issues keys or deletes.
- Elsewhere it names no one: following, mentioning or sending to it means
  nothing.
- Nothing about one of its records is anyone's: relays MUST NOT limit,
  grant or count it as one author ([07 §2](07-relays.md#2-publishing-records)).

## 2. Keys

| Key | Algorithm | Public? | Does |
| --- | --- | --- | --- |
| **Root key** | SLH-DSA-SHA2-128s | yes: it's what follows `did:key:` in the identity | signs records of kinds with `key` `root` ([03 §3.11](03-definitions.md#311-key)), and nothing else: of the protocol's own, key records, encryption keys and erasures ([04 §5.1](04-versions.md#51-deleting-everything)) |
| **Signing keys** | Falcon-512 ([05 §4](05-encoding.md#4-algorithms)) | yes, in key records | sign everything else; an identity can have any number, such as one per device |
| **Encryption key** | ML-KEM-1024 ([05 §4](05-encoding.md#4-algorithms)) | yes, in an `encryption-key` record, signed by the root ([06 §1](06-encryption.md#1-encryption-keys)) | receives private messages, and encrypts what its owner keeps for themselves |

Only the root issues and revokes keys, of either sort, and deletes everything at
once. Unrevoked signing keys
sign for the whole identity unless limited (§4.1).

## 3. How a record proves its author

| Record | `key` |
| --- | --- |
| of a kind with `key` `root`, such as a key record | The name of its author's root (§4) |
| other | The name of its signing key, the slot of the key record issuing it (§4) |
| by `did:null:null` | `null`: nothing proves who made it (§1.1) |

Of the first, check the signature with the root, which is in `author`. Of the
second, fetch the key record at (`author`, `key`, that slot)
([07 §3](07-relays.md#3-keys)), check it, check the signature and limits.
Cache it.

## 4. Key records

**A key's name** is a CID that says whose it is and what it is:

```notation
name(author, key) = D({"author": <author>, "body": {"publicKey": <key>}})
```

or for a limited key (§4.1),
`D({"author": <author>, "body": {"allow": <its limits>, "publicKey": <key>}})`.
Records name keys by it: the one that signed them in `key`
([02 §2.3](02-records.md#23-key)), and the ones they're encrypted to
([06 §1](06-encryption.md#1-encryption-keys)).

A **key record** is an addressable record of kind `signing-key`, which relays act on
([03 §9](03-definitions.md#9-the-protocols-own-kinds)). It is at its key's name, by
its definition's `from` ([03 §3.2](03-definitions.md#32-slot)). Its members:

| Member | Value |
| --- | --- |
| `key` | The name of the author's root, which signs it. The root is in the author's `did:key`, so nothing is fetched. |
| `slot` | The name of the key it issues. Records signed with the key put this in their `key`. |
| `expires` | Forbidden. |

Body:

| Field | Meaning |
| --- | --- |
| `publicKey` | Required. The issued signing key ([05 §5](05-encoding.md#5-keys); `role` `signing`). An unsupported type is still valid; its records stay unvalidated. |
| `allow` | A filter limiting the key (§4.1). Absent: anything but records of kinds with `key` `root` ([03 §3.11](03-definitions.md#311-key)), which no signing key signs. |
| `until` | Timestamp after which the key signs nothing (§8). |
| `revoked` | `compromised`: the key may have leaked (§7). A `ratchet`. |
| `since` | Timestamp of when it leaked, with `revoked`: relays undo what they received from it later (§8.1). Without `revoked` it does nothing. |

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
      "allow": { "type": "filter", "max": 8192 },
      "until": { "type": "timestamp" },
      "revoked": { "type": "string", "values": ["compromised"], "ratchet": true },
      "since": { "type": "timestamp" }
    },
    "required": ["publicKey"]
  }
}
```

```json record
{
  "id": "bafkreie5eq…63bq",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreiacm6…4dxa",
  "kind": "<signing-key>",
  "published": "2026-12-07T01:13:20.000Z",
  "updated": "2026-12-07T01:13:20.000Z",
  "slot": "bafkreig3y…3ekm",
  "body": {
    "publicKey": "usCQ…",
    "until": "2027-03-07T01:13:20.000Z"
  },
  "sig": "…7,856 bytes…"
}
```

**Every version at an address issues the same key with the same limits**,
since the slot is their CID. It is of its author's too, so nobody else has a
key record there, even for the same key.

**Nothing in it says which device or app the key is for.** Anyone can read a key
record, and it can't be deleted, so that is for the owner's signer to remember.

### 4.1 Limited keys

`allow` limits what a key can sign. Anything can hold such a key: a device, a
signer ([12](12-signers.md)), an app, a bot or a server.

- It's one `filter` ([03 §5.17](03-definitions.md#517-filter)), ≤ 8,192 bytes
  canonical, decided from the record and its definition alone.
- A record signed with the key is **valid only if the filter matches it.**
- With something in it that a relay or client doesn't know, the key record is still valid.
  Records for which that decides whether the filter matches are unsupported
  ([02 §8](02-records.md#8-validation)).
- For several things, each with conditions of its own, it has an `$or`.

Example: chess posts (optionally also tagged `go`), auth to one relay, one
settings record:

```json signing-key.body.allow
{
  "$or": [
    {
      "kind": "<post>",
      "body.topics": { "$all": ["chess"], "$only": ["chess", "go"] }
    },
    { "kind": "<auth>", "body.url": "https://relay.example.com/" },
    { "kind": "<settings>", "slot": "chess" }
  ]
}
```

| Filter, or one in its `$or` | Grants |
| --- | --- |
| No `kind` | Every kind. |
| Regular kind | New records only. |
| Addressable, with `slot` | That address, overwriting any key's versions. |
| Addressable, no `slot` | Every matching address of the kind, whoever wrote it. |
| A kind with `deletes` | Also deleting ([04 §5](04-versions.md#5-deletion)), of whatever its author may, unless `meta.deletes` says less. |

**Deleting** isn't one kind's, so limit it with `meta.deletes`, not `kind`:

| Condition | Allows |
| --- | --- |
| `{"meta.deletes": {"$exists": false}}` | Deleting nothing |
| `{"meta.deletes": {"$only": [<id or address>, …]}}` | Only records that delete, and nothing but these |
| `{"$or": [{"meta.deletes": {"$exists": false}}, {"meta.deletes": {"$only": […]}}]}` | Deleting only these, or nothing |

No signing key can delete everything
([04 §5.1](04-versions.md#51-deleting-everything)). A filter that names no
`kind`, or excludes some, SHOULD have one of these conditions unless the key is
meant to delete.

**Signing in** is by `auth` records, to any service. A filter that takes in
that kind SHOULD have a condition on `body.url`
([09 §6](09-authentication.md#6-signing-in-anywhere)). One on `body.kinds`
limits it to some of the service's operations
([09 §8](09-authentication.md#8-operations)), such as queries:

```json signing-key.body.allow
{
  "kind": "<auth>",
  "body.url": "https://relay.example.com/",
  "body.kinds": { "$only": ["<relay-query>"] }
}
```

It takes `$only`. The value by itself, as in `"body.kinds": "<relay-query>"`,
would let through a record that lists others too.

To change limits, issue a new key. The root SHOULD issue each limited key once,
to a fresh key pair: **a key issued twice signs whatever either allows.**

## 5. Checking a key record

**Valid** = a valid record ([02 §8](02-records.md#8-validation)), following
§4, signed by the root in `key`, which MUST be the author's root.

## 6. A key's state

**The current version** ([04 §1](04-versions.md#1-addresses-and-versions)) **says it
all:** `revoked`, `since` and `until` are what it has. Older versions add nothing, so one
record checks everything the key signed.

- Of several relays' answers, the current version among them.
- No valid key record: the key's records are **unresolved**.

## 7. Changing and revoking keys

Publish a new version, keeping `allow` and whatever else still holds.

| To | Publish |
| --- | --- |
| Renew a key | a later `until` |
| **Retire** one no longer used, with no sign of a leak | `until` now |
| **Revoke** one that may have leaked, or if unsure | `revoked` `compromised` |
| Also **undo** what it did after it leaked | `revoked` `compromised`, and `since` (§8.1) |

**A signing key SHOULD have an `until`,** such as 90 days away, renewed before
then. Whoever hasn't heard that a key was revoked still goes by it, such as a
service the user signed in to ([09 §3.2](09-authentication.md#32-revoked-keys)),
and `until` is what ends that. Without one, nothing does.

**Revocation is permanent:**

- `revoked` is a `ratchet`: a version with it is current rather than any
  without, whatever their dates
  ([04 §1](04-versions.md#1-addresses-and-versions)).
- Key records can't be deleted.

**But the record can still be changed.** Of two versions with `revoked`, the later is
current. So the root can revoke a key at once, and say or correct `since` afterwards.

## 8. What relays and clients do

Records from revoked or retired keys stay valid. What a key says decides which
others are taken, and with `since`, which of those already held still count (§8.1).

**Relays** take:

| Key | Relay takes | Else ([07 §1.6](07-relays.md#16-errors)) |
| --- | --- | --- |
| Past `until` | time ≤ `until` | `key-expired` |
| `compromised`, whatever its `until` | nothing more | `key-revoked` |

A thief holding a key past its `until` can backdate records; mark it
`compromised` to stop that.

**A compromised key is frozen:** a relay keeps the records it has from it,
serves them as before, but for what `since` undoes, and takes no others, whatever
their dates.

**Clients** MUST NOT sign with a key that's revoked or past its `until`. They
SHOULD keep a copy of all their user publishes, which repairs need (§8.2).

Those that keep others' records freeze keys too:

- They keep what they have, and take a compromised key's other records only
  from a relay that has the revocation: it took them before it knew.
- When they see a new key of an author whose records they keep, they SHOULD
  get all of that author's key records ([07 §3](07-relays.md#3-keys)). A key
  can be revoked with no new one made, so they SHOULD also check now and then,
  or subscribe. They SHOULD ask one of the author's homes ([11](11-homes.md)),
  as another relay may not have it, or not say.
- What was sealed in another record, relays couldn't check. A client SHOULD
  show it as unverified if its key is compromised, unless it had it before
  ([Wrap](../kinds/wrap.md)).

### 8.1 Undoing what a stolen key did

A relay treats a `compromised` key with `since` as if it had heard at that time that
the key was compromised, and undoes what it has taken from it since then:

```json signing-key.body
{
  "publicKey": "usCQ…",
  "until": "2027-03-07T01:13:20.000Z",
  "revoked": "compromised",
  "since": "2026-12-14T18:00:00.000Z"
}
```

**Undone** is every record signed with the key whose `meta.received`
([02 §4.3](02-records.md#43-metareceived)) is later than `since`. It's as if the relay
had never taken it:

| Undone | So |
| --- | --- |
| A deletion | What it deleted is back, unless another deletion deletes it too ([04 §5](04-versions.md#5-deletion)) |
| A version | Of those that are left at its address, one is current as ever, whatever the `ratchet` of the one undone said ([04 §1](04-versions.md#1-addresses-and-versions)) |
| Any other | It's gone |

- **It goes by when the relay received a record**, and by none of the dates in it, as
  whoever has the key can write any.
- **Relays MUST do it**, and MUST refuse what else the key signs at once. They MAY
  undo the rest a bit at a time, and SHOULD do so soon.
- **They MUST keep what they undo for 30 days**, as what's deleted, and give it to
  nobody ([04 §5.2](04-versions.md#52-what-can-come-back)). If another version of the key record
  changes `since`, or leaves it out, they go by that one: some of it may be back,
  and more undone.
- **What comes back** has the id, dates and `meta.received` it had, and a new
  `meta.seq` ([02 §4.2](02-records.md#42-metaseq)), as does a version that is
  current again. So whoever follows the relay gets it.
- Relays MUST take the first `since` of a key whenever it comes. They MAY refuse
  another soon after it, as `rate-limited`, since each may be much work.
- What others wrote isn't undone, nor what the author signed with other keys or the
  root.

**Relays differ**, as each goes by when it got a record. One that first copied the
author's records after `since` undoes older ones too, if the key signed them. It can't
tell them from what a thief backdated.

**Clients** that keep others' records SHOULD ask one of the author's homes for what it
has from the key, `{"author": …, "key": …}`, and leave out the rest. That goes for
deletions too: one that the key signed, and the home doesn't have, deletes nothing.

### 8.2 After a compromise (non-normative)

**With `since`, most of it is one record.** The author's app finds what the key
signed, `{"author": …, "key": …}`, sorts it by `meta.seq`, and shows it with its
`meta.received`, so that they can say from when on it wasn't them. If they don't know,
revoke the key now, and say when later. The app should say what else would come back:
what they deleted themselves after that time.

What they did with the key after `since` is undone too, so they do it again with
another. The rest is as without `since`. It's up to the author, with another key:

- **Sign again what should last.** An address doesn't name a key, so a new
  version with the same `published` keeps its place in feeds, and what links
  to it. New relays take it, and not the frozen one.
- **Replace** what the thief edited, and **delete** what they wrote, on every
  relay that has it. `{"author": …, "key": …}` finds a key's records.
- **What they deleted**, if `since` doesn't bring it back, is gone from relays, and is
  refused with its old `published`. With a new one, it starts its address over
  ([04 §5](04-versions.md#5-deletion)).
- **Files they deleted** can be kept again without being uploaded, for 30 days
  ([14 §6](14-files.md#6-deleting)). Ask for all that the author's records name.
- **The encryption key** is safe from a stolen signing key, which can't sign one.
  If the device also held the decapsulation key, change it
  ([06 §1](06-encryption.md#1-encryption-keys)).
- **What was scheduled** ([07 §7](07-relays.md#7-scheduled-records)) with the
  stolen key fails, whoever scheduled it. Cancel what the thief did, and
  schedule the rest again.
- **Regular records** can't be signed again: another key makes another record.
  Deletions are among them, so make again those that new relays should have.

## 9. Closing an identity

1. To delete what the identity published as well, publish an erasure
   ([04 §5.1](04-versions.md#51-deleting-everything)).
2. Revoke its encryption keys ([06 §1](06-encryption.md#1-encryption-keys)),
   then retire or revoke every signing key (§7).
3. Destroy the root secret.

## 10. The seed

Everything that an identity can't do without is made from its **seed**, 24 random
bytes. Software that makes an identity from a seed, or takes one, MUST do it so:

```notation
root key     = SLH-DSA.keygen( HKDF-SHA256(seed, info = "ankh/v1/root") )
encryption n = ML-KEM.keygen(  HKDF-SHA256(seed, info = "ankh/v1/encryption/" ‖ n) )
derivation   =                 HKDF-SHA256(seed, info = "ankh/v1/derive")
```

- `n` counts from 0, and is written in decimal: `ankh/v1/encryption/0`.
- Each HKDF has an empty salt, and gives as many bytes as what follows takes: 48
  for SLH-DSA, 64 for ML-KEM (`d ‖ z`), and 32 for the derivation key.
- **Signing keys aren't derived**
  ([rationale](../docs/rationale.md#signing-keys-are-random)). Each device or app
  makes its own at random, and the root issues it (§4). If one is lost, what it
  signed stays valid, and the root issues another.

So whoever has the seed has the same identity in any app, and can open what was
encrypted to it. Every signer gets the same derivation key, for apps' secrets
([12 §3.5](12-signers.md#35-derive)) and the default Nostr key
([12 §6.3](12-signers.md#63-the-nostr-key)), and every encryption key's decapsulation
key, old ones too ([06 §1](06-encryption.md#1-encryption-keys)).

Keep the seed offline. An identity needn't have one: a root made another way is as
valid, and nobody else can tell.

### 10.1 As text

What people keep, and move between apps, is the seed with a check of 3 bytes:

```notation
check = first 3 bytes of SHA-256( "ankh/v1/seed" ‖ seed )
text  = "ankh-secret:" ‖ base64url( seed ‖ check )
```

That's 36 characters after the colon, with no padding. For example:

```
ankh-secret:SLEjtR5x4Y0nfsjKoG5_5v1bYyAWQw5NtzwC
```

- Software MUST refuse a text whose check doesn't agree, or that's of another length.
- When someone types or pastes one, it SHOULD take it with white space in it, and
  without `ankh-secret:`.
- It MUST NOT be in a record, or sent to a server.

### 10.2 As a picture

Each of the 36 characters is also a hieroglyph, on a golden ankh with 24 more that
repair it if it's damaged. [The secret ankh](../docs/secret-ankh.md) says how to draw
one and read one. Software that takes the text SHOULD take the picture too.

## 11. A signing key as text

An app is best given no key at all, but a [signer](12-signers.md) to ask. Where that
won't do, someone can give it a signing key of its own, as text to paste:

```
ankh-key:bafkreig3y…3ekm?secret=uriZ…&secret=urS…&relay=https://relay.example.com/
```

| Part | |
| --- | --- |
| After `ankh-key:` | Required. The signing key's name (§4), at which its key record is |
| `secret` | A private key ([05 §5.1](05-encoding.md#51-private-keys)). One MUST be the signing key's. Each other one is of an encryption key ([06 §1](06-encryption.md#1-encryption-keys)), and opens what's encrypted to its owner |
| `relay` | Relays that have the key record, as in a link ([02 §5.3](02-records.md#53-links)) |

Parameters are written and read as a link's, and may be in any order. Those that
software doesn't know are ignored, as is a `secret` that is well-formed
([05 §5](05-encoding.md#5-keys)) and of a type that it doesn't know. It MUST refuse one
with any other `secret` that isn't a private key, and one with no signing key or
several.

**It is always a secret.** With no `secret`, it's only a key's name, and MUST be
refused.

- It MUST NOT be in a record or in a web address, and nobody may be sent it but whoever is to
  sign with the key, such as a server of the user's own.
- **An `ankh-secret:` isn't one.** Where an `ankh-key:` is asked for, software MUST
  refuse the other, say that it's the whole identity, and keep nothing of it.

### 11.1 Making one

- **Each app gets a new key**, never one that a device or another app has, so that
  revoking it stops that app alone.
- It SHOULD have an `until` (§7), and an `allow` if it's known what the app has to
  sign (§4.1).
- Its key record MUST be published first, to the relays in `relay` if there are any.
- What makes it SHOULD remember which app it's for, so that the user can revoke it.
- **Without encryption keys, unless the user asks for them.** They're the same on all
  the user's devices, so whoever has one reads what was encrypted to it, private
  messages too, even once the signing key is revoked. Software MUST say so first. With
  them, it SHOULD give those that were replaced too, or the app can't open what's older.

### 11.2 Taking one

1. **Get the key record** at its name ([07 §3](07-relays.md#3-keys)), from a `relay` or
   any other, and check it (§5). It says whose the key is.
2. **Compute the signing key's public key.** It MUST be the record's `publicKey`.
3. If the key is revoked or past its `until`, refuse it.
4. **Of each encryption key, compute the public key and its name** (§4), and get the
   `encryption-key` record there. If there's none, the key isn't its owner's: leave it out.

The text doesn't name the encryption keys, as their names follow from their owner and
themselves. A signing key's depends on its limits too, which only its record has.

The app can then sign, within the key's limits, and open what its encryption keys
open. It can't make or revoke keys, which takes the root, nor has it the derivation key
(§10). Software that takes one SHOULD offer to ask a signer first, and SHOULD say when
the key ends.

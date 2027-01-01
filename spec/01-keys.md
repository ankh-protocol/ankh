# 01 Identities and keys

All that anyone publishes is **records**, signed JSON objects ([02](02-records.md)), each by an
**identity**: a DID naming an SLH-DSA **root key**, which never changes. The root issues,
changes and revokes **signing keys** by **key records**, and those sign everything else.

```diagram keys
root key ── issues ──▶ phone’s signing key ── signs ──▶ records
└── issues ──▶ laptop’s signing key ── signs ──▶ records
```

## 1. The identity

An identity is a [`did:key`](https://w3c-ccg.github.io/did-key-spec/): `did:key:`, then its
root, an SLH-DSA-SHA2-128s key ([05 §5](05-encoding.md#5-keys)):

```identity
did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw
```

**Well-formed:** a [DID](https://www.w3.org/TR/did-core/#did-syntax) of at most 256 characters,
`did:<method>:<id>`. Any other MUST be rejected.

- `method`: `[a-z0-9]+`.
- `id`: `:`-separated segments of letters, digits, `.-_` and `%XX`; last non-empty.
- A `did:key`'s `id` must be a well-formed key ([05 §5](05-encoding.md#5-keys)), of any type.

**Supported:** a `did:key` of SLH-DSA-SHA2-128s, and `did:null:null` (§1.1). Records by others
can't be validated ([02 §8](02-records.md#8-validation)). Elsewhere an identity need only be
well-formed. DID documents are unused.

**The root can't be replaced.** If it's lost, there are no new keys. If it's stolen, so is the
identity.

### 1.1 Nobody

`did:null:null` ([did:null](https://digitalbazaar.github.io/did-method-null-spec/)) is nobody.
It has no keys, and authors only the records of kinds with `key` `null`, unsigned
([02 §6](02-records.md#6-records-by-nobody)). Any other record by it is invalid. Relays MUST NOT
limit, grant or count its records as one author's ([07 §2](07-relays.md#2-publishing-records)).

## 2. Keys

| Key | Algorithm ([05 §4](05-encoding.md#4-algorithms)) | Does |
| --- | --- | --- |
| **Root key** | SLH-DSA-SHA2-128s | Signs records of kinds with `key` `root` ([03 §3.11](03-definitions.md#311-key)), and nothing else: of the protocol's own, key records, encryption keys and erasures |
| **Signing keys** | Falcon-512 | Sign everything else. An identity can have any number, such as one per device. Each signs for the whole identity, unless limited (§4.1) |
| **Encryption key** | ML-KEM-1024 | Receives private messages, and encrypts what its owner keeps for themselves ([06 §1](06-encryption.md#1-encryption-keys)) |

## 3. How a record proves its author

| Record | `key` |
| --- | --- |
| of a kind with `key` `root`, such as a key record | The name of its author's root (§4) |
| other | The name of its signing key, the slot of the key record issuing it (§4) |
| by `did:null:null` | `null`: nothing proves who made it (§1.1) |

A root is in `author`. For a signing key, fetch the key record at (`author`, `signing-key`,
`key`) ([07 §3](07-relays.md#3-keys)), and check it, its limits, and the signature.

## 4. Key records

**A key's name** is a CID of whose it is and what it is:

```notation
name(author, key) = D({"author": <author>, "body": {"publicKey": <key>}})
```

or for a limited key (§4.1),
`D({"author": <author>, "body": {"allow": <its limits>, "publicKey": <key>}})`. Records name
keys by it.

A **key record** is an addressable record of kind `signing-key`, signed by the root, whose slot
is the name of the key it issues. So every version at an address issues the same key with the
same limits.

| Field | Meaning |
| --- | --- |
| `publicKey` | Required. The signing key ([05 §5](05-encoding.md#5-keys)). One of an unsupported type is valid, but what it signs can't be validated. |
| `allow` | A filter limiting the key (§4.1). Absent: it signs anything but records of kinds with `key` `root`. |
| `until` | Timestamp after which the key signs nothing (§8). |
| `revoked` | `compromised`: the key may have leaked (§7). |
| `since` | With `revoked`, when it leaked: relays undo what they received from it later (§8.1). |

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

Key records are public, and don't say which device or app a key is for.

### 4.1 Limited keys

`allow` is one `filter` ([03 §5.17](03-definitions.md#517-filter)), of at most 8,192 bytes. **A
record signed with the key is valid only if the filter matches it.** If something that software
doesn't know decides that, the record is unsupported ([02 §8](02-records.md#8-validation)), but
the key record is valid.

This one allows chess posts, which may also be tagged `go`, signing in to one relay, and one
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

- With a regular kind, it allows new records. With an addressable one, it also allows replacing
  any version at the addresses it matches, whichever key signed it.
- **Deleting** isn't one kind's ([04 §5](04-versions.md#5-deletion)), so limit it by
  `meta.deletes`:

  | Condition | Allows |
  | --- | --- |
  | `{"meta.deletes": {"$exists": false}}` | Deleting nothing |
  | `{"meta.deletes": {"$only": [<id or address>, …]}}` | Only records that delete, and nothing but these |

  A filter that names no `kind`, or excludes some, SHOULD have one of these, or both in an
  `$or`, unless the key is meant to delete.
- **Signing in** is by `auth` records, to any service. A filter that takes in that kind SHOULD
  have a condition on `body.url`. One on `body.kinds` limits it to some operations
  ([09 §8](09-authentication.md#8-operations)), and takes `$only`, as a value by itself matches
  records that list others too:

  ```json signing-key.body.allow
  {
    "kind": "<auth>",
    "body.url": "https://relay.example.com/",
    "body.kinds": { "$only": ["<relay-query>"] }
  }
  ```

To change limits, issue a new key. **A key pair issued twice signs whatever either allows**, so
each limited key SHOULD be a fresh one.

## 5. Checking a key record

It is valid if it's a valid record ([02 §8](02-records.md#8-validation)). That takes no other
key record, as its `key` is its author's root.

## 6. A key's state

It's what the current version says ([04 §1](04-versions.md#1-addresses-and-versions)), of those
that several relays sent. Without a valid key record, the key's records are **unresolved**.

## 7. Changing and revoking keys

Publish a new version, keeping `allow` and whatever else still holds:

| To | Publish |
| --- | --- |
| Renew a key | A later `until` |
| **Retire** one no longer used | `until` now |
| **Revoke** one that may have leaked | `revoked` `compromised` |
| Also **undo** what it did after it leaked | `revoked` `compromised`, and `since` (§8.1) |

**A signing key SHOULD have an `until`,** such as 90 days away, and be renewed before then. It's
all that stops a stolen key wherever the revocation isn't known.

**Revocation is permanent**, as `revoked` is a `ratchet`: a version with it is current rather
than any without. The rest can still change, so the root can revoke a key at once, and say or
correct `since` afterwards.

## 8. What relays and clients do

Records signed by revoked or retired keys stay valid. **Relays** take:

| Key | Relay takes | Else ([07 §1.6](07-relays.md#16-errors)) |
| --- | --- | --- |
| Past `until` | records whose time ([02 §2.7](02-records.md#27-updated)) is at most `until` | `key-expired` |
| `compromised` | nothing more, whatever its date | `key-revoked` |

A thief can backdate records, so a key that leaked MUST be marked `compromised`, not only
retired. A relay goes on serving what it already has from it, but for what `since` undoes.

**Clients** MUST NOT sign with a key that's revoked or past its `until`. They SHOULD keep a copy
of all their user publishes. Those that keep others' records:

- take a compromised key's records only from a relay that has the revocation, and so took them
  before it;
- SHOULD ask one of the author's homes ([13](13-homes.md)) for all their key records when they
  see a new key, and now and then, or subscribe;
- SHOULD show what was sealed in another record ([Wrap](../kinds/wrap.md)) as unverified if its
  key is compromised, unless they had it before.

### 8.1 Undoing what a stolen key did

A relay undoes every record signed with a `compromised` key whose `meta.received`
([02 §4.3](02-records.md#43-metareceived)) is later than `since`, as if it had never taken it:

```json signing-key.body
{
  "publicKey": "usCQ…",
  "until": "2027-03-07T01:13:20.000Z",
  "revoked": "compromised",
  "since": "2026-12-14T18:00:00.000Z"
}
```

| Undone | So |
| --- | --- |
| A deletion | What it deleted is back, unless another deletion deletes it too |
| A version | Of those left at its address, one is current as ever ([04 §1](04-versions.md#1-addresses-and-versions)) |
| Any other | It's gone |

- It goes by none of the dates in a record, as a thief can write any.
- Relays MUST do it, and MUST refuse what else the key signs at once. They MAY undo the rest bit
  by bit, and SHOULD do so soon.
- They MUST keep what they undo for 30 days, as what's deleted
  ([04 §5.2](04-versions.md#52-what-can-come-back)). If a new version of the key record changes
  `since` or leaves it out, they go by that one.
- **What comes back**, or is current again, has the `meta.received` it had and a new `meta.seq`,
  so whoever follows the relay gets it.
- Relays MUST take the first `since` of a key. They MAY refuse another soon after it, as
  `rate-limited`.

**Clients** that keep others' records SHOULD ask one of the author's homes for what it has from
the key, `{"author": …, "key": …}`, and drop the rest. A deletion that the home doesn't have
deletes nothing. [Signing key](../kinds/signing-key.md#after-a-compromise) says how to repair an
account.

## 9. Closing an identity

1. To delete what it published as well, publish an erasure
   ([04 §5.1](04-versions.md#51-deleting-everything)).
2. Revoke its encryption keys, then retire or revoke every signing key.
3. Destroy the root secret.

## 10. The seed

The root, the encryption keys and the derivation key are made from the identity's **seed**, 24
random bytes. Software that makes an identity from a seed, or takes one, MUST do it so:

```notation
root key     = SLH-DSA.keygen( HKDF-SHA256(seed, info = "ankh/v1/root") )
encryption n = ML-KEM.keygen(  HKDF-SHA256(seed, info = "ankh/v1/encryption/" ‖ n) )
derivation   =                 HKDF-SHA256(seed, info = "ankh/v1/derive")
```

- `n` counts from 0, in decimal: `ankh/v1/encryption/0`.
- Each HKDF has an empty salt, and gives 48 bytes for SLH-DSA, 64 for ML-KEM (`d ‖ z`), and 32
  for the derivation key.
- **Signing keys aren't derived** ([rationale](../docs/rationale.md#signing-keys-are-random)).
  Each device or app makes its own at random, and the root issues it.

The derivation key gives apps' secrets ([14 §3.5](14-signers.md#35-derive)) and the default
Nostr key ([14 §6.3](14-signers.md#63-the-nostr-key)). A root made another way, without a seed,
is as valid.

### 10.1 As text

What people keep, and move between apps, is the seed with a check of 3 bytes:

```notation
check = first 3 bytes of SHA-256( "ankh/v1/seed" ‖ seed )
text  = "ankh-secret:" ‖ base64url( seed ‖ check )
```

That's 36 characters after the colon, with no padding:

```
ankh-secret:SLEjtR5x4Y0nfsjKoG5_5v1bYyAWQw5NtzwC
```

- Software MUST refuse a text of another length, or whose check doesn't agree. It SHOULD take
  one typed with white space in it, or without `ankh-secret:`.
- It MUST NOT be in a record, or sent to a server.

## 11. A signing key as text

An app is best given no key, but a [signer](14-signers.md) to ask. Where that won't do, it can
be given a signing key of its own, as text to paste:

```
ankh-key:bafkreig3y…3ekm?secret=uriZ…&secret=urS…&relay=https://relay.example.com/
```

| Part | |
| --- | --- |
| After `ankh-key:` | Required. The signing key's name (§4), at which its key record is |
| `secret` | A private key ([05 §5.1](05-encoding.md#51-private-keys)). One MUST be the signing key's. Each other one is of an encryption key ([06 §1](06-encryption.md#1-encryption-keys)) |
| `relay` | Relays that have the key record, as in a link ([02 §5.3](02-records.md#53-links)) |

Parameters are written and read as a link's, in any order. Unknown ones are ignored, as is a
well-formed `secret` of an unknown type. Software MUST refuse a text with any other `secret`
that isn't a private key, with no signing key, or with several.

- **It is a secret.** It MUST NOT be in a record or a web address, or go to anyone but whoever
  is to sign with the key.
- Where an `ankh-key:` is asked for and an `ankh-secret:` isn't, software MUST refuse the
  latter, say that it's the whole identity, and keep nothing of it.

### 11.1 Making one

- Each app gets a new key, never one that a device or another app has.
- It SHOULD have an `until`, and an `allow` if it's known what the app has to sign.
- Its key record MUST be published first, to the relays in `relay` if there are any.
- What makes it SHOULD remember which app it's for.
- **It has no encryption keys unless the user asks for them.** They're the same on all the
  user's devices, so whoever has one reads everything encrypted to it, even once the signing key
  is revoked. Software MUST say so first. With them, it SHOULD give the replaced ones too, for
  what's older.

### 11.2 Taking one

1. Get the key record at its name ([07 §3](07-relays.md#3-keys)), and check it. It says whose
   the key is.
2. The signing key's public key MUST be the record's `publicKey`.
3. If the key is revoked or past its `until`, refuse it.
4. Of each encryption key, compute the public key and its name (§4), and get the
   `encryption-key` record there. If there's none, leave the key out: it isn't its owner's.

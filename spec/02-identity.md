# 02 Identities and keys

An Ankh **identity** is a DID that names an SLH-DSA public key, the **root
key**. In this draft every identity is a `did:key`, which names the key it
holds, so the identity is its own root. It is the `author` of everything the
user publishes, and it never changes.

The root signs only one kind of record: **key records**, which issue the keys
that sign everything else ([03](03-keys.md)). Everyday signatures are
Falcon-sized, about 700 bytes, so ordinary records stay small. The root's
large signatures appear only on key records, which a client fetches once per
key and caches. There is no identity document.

## 1. The identity

The identity is a DID, and its **root** is the key the DID names. This draft
defines one DID method for identities, `did:key`: the identity is an
SLH-DSA-SHA2-128s public key
([01 §4](01-encoding.md#4-algorithms)), 32 bytes, written as its `did:key`
([01 §5](01-encoding.md#5-keys-and-key-cids)):

```
did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw
```

Its root is that same key, so the identity and its root are the same string.
That string is the identity everywhere: in `author`, in bodies, in queries, in names and shown to
people.

Identities are DIDs, and key records name the root apart from the `author`
([03 §1](03-keys.md#1-the-key-record)), so that later versions of Ankh can
add other types of root key, or DID methods whose root is found by resolving
the DID, such as `did:web`, without any identity or record changing form
([rationale](../docs/rationale.md#identities-are-dids)).
A `did:key` identity needs nothing resolved.

**Identities this version doesn't support.** So that records written by
later versions still make sense to this one, an identity is **well-formed**
when it is a DID as [DID Core](https://www.w3.org/TR/did-core/#did-syntax)
writes one, of at most 256 characters:

```
did:<method>:<method-specific id>
```

- `method` is one or more lowercase letters and digits.
- The method-specific id is one or more of letters, digits, `.`, `-`, `_`
  and percent-escapes (`%` and two hex digits), in segments separated by
  `:`, the last of them not empty. There is no `/`, `?` or `#`.
- A `did:key` is a key in the one form of
  [01 §5](01-encoding.md#5-keys-and-key-cids), of a type allowed for root keys
  or of one this version doesn't support
  ([01 §4](01-encoding.md#4-algorithms)): a `did:key` holding a signing key
  or an encryption key is no identity.

A well-formed identity is **supported** when it is a `did:key` holding an
SLH-DSA-SHA2-128s key. An implementation can't check a record whose author
is an identity it doesn't support: it can't find its root, or check what the
root signs. Such a record isn't invalid, but neither can it be validated
([04 §2](04-records.md#2-validation)). Anywhere else, in a body, a slot, an
address or a query, an identity need only be well-formed: it is a value,
compared as a string, that a client can show and ask relays about but not
check records by. A query's `accept` names the methods and types of root a
client can check ([05 §2.2](05-relays.md#22-queries)). Implementations MUST
reject an identity that isn't well-formed.

Nothing is published to create an identity. It exists as soon as its first
key record does.

The root key can never be replaced. Whoever holds its secret controls the
identity: if the secret is lost, the identity can never issue another key; if
it's stolen, the thief can issue keys and revoke the owner's. The root is
needed only to issue and revoke keys, so it can be kept offline (§5).

## 2. Keys

| Key | Algorithm | Public? | Does |
| --- | --- | --- | --- |
| **Root key** | SLH-DSA-SHA2-128s | yes: the identity names it, and a `did:key` identity is it | signs key records, and nothing else |
| **Signing keys** | Falcon-512 ([01 §4](01-encoding.md#4-algorithms)) | yes, in key records | sign everything else; an identity can have any number, such as one per device |
| **Encryption key** | ML-KEM-768 | yes, in an `encryption-key` record ([06](06-encryption.md#2-encryption-keys)) | receives private messages |

All three are written as `did:key` DIDs ([01 §5](01-encoding.md#5-keys-and-key-cids)).

Any signing key the identity has issued and not revoked signs for the whole
identity, unless the root limited it to some records, as for a key an app
holds ([03 §1.1](03-keys.md#11-limited-keys)). Only the root can issue or
revoke signing keys; a signing key can't issue another.

## 3. How a record proves its author

Every record names in `key` the key that signed it
([04 §1](04-records.md#1-format)). A **key record** is signed by the root, so
its `key` is the author's root, as a `did:key`
([03 §1](03-keys.md#1-the-key-record)). For a `did:key` identity, that is the
same string as the `author`.

Every other record carries in `key` the key CID of the signing key that
signed it, or for a limited key, the CID of its limits and key
([03 §1.1](03-keys.md#11-limited-keys)):

```json
{
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "sig": "…666 bytes…",
  …
}
```

The signing key itself is in the key record at the address (`author`, `key`,
the key CID): its slot is the key CID of the key it issues, or the CID
of a limited key ([03 §1](03-keys.md#1-the-key-record)). A verifier
fetches that key record once ([05 §3](05-relays.md#3-keys)), checks it, and
checks the record's signature with the key it issues, and that the record is
within the key's limits if it has any. It caches the key record, so later records signed with
the same key need nothing more.

## 4. What Ankh does not do

- **No recovery.** Whoever holds the root key controls the identity, as on
  Nostr.
- **No moving identities.** If the root key is lost, or its type of key is
  ever broken, its owner makes a new identity
  ([rationale](../docs/rationale.md#identities-never-move)). A Nostr key can
  point to an Ankh identity (§6), but nothing points from one Ankh identity
  to another.
- **No thresholds and no witnesses.** One root issues every key.
- **No chains of keys.** Only the root issues keys.

## 5. Managing keys (non-normative)

A client can derive the root from a seed, for example a 24-word BIP-39
mnemonic, so the seed is the only thing to back up:

```
root key     = SLH-DSA.keygen( HKDF-SHA256(seed, info = "ankh/v1/root") )
signing n    = Falcon.keygen(  HKDF-SHA256(seed, info = "ankh/v1/key/"        ‖ n) )
encryption n = ML-KEM.keygen(  HKDF-SHA256(seed, info = "ankh/v1/encryption/" ‖ n) )
derivation   =                 HKDF-SHA256(seed, info = "ankh/v1/derive")
```

The derivation key is what signers derive apps' secrets from
([08 §2.4](08-signers.md#24-derive)). Every signer for the identity is given
the same one, so an app gets the same secrets from each, without the signer
holding the seed.

The seed only has to be at hand to issue or revoke a key. Clients SHOULD keep
it away from everyday devices where they can: for example, a new device makes
its own signing key and shows it, and the device that holds the seed issues it
with a key record. Each device then has its own key, and losing one means
revoking that key, not the identity.

## 6. Coming from Nostr

A Nostr key can say which Ankh identity its owner moved to, so that people
who follow it on Nostr can follow the identity on Ankh. It does so on Nostr,
with an event of kind `2026`, a regular event, signed by the Nostr key:

```json
{
  "kind": 2026,
  "pubkey": "6e468422…",
  "created_at": 1797811200,
  "tags": [
    ["ankh", "did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw"],
    ["r", "https://relay.example.com"]
  ],
  "content": "",
  "id": "…",
  "sig": "…"
}
```

- The `ankh` tag holds one identity, in the one form of
  [01 §5](01-encoding.md#5-keys-and-key-cids). An event without exactly one,
  or whose identity isn't in that form, is ignored.
- `r` tags MAY name relays where the identity publishes, as hints.
- `content` SHOULD be empty. Clients MAY show it as a message from the old
  account.

To find the identity a Nostr key moved to, a client asks Nostr relays for
`{"kinds": [2026], "authors": [<pubkey>]}`, and checks each event's signature
as Nostr does:

- If every valid event names the same identity, the client takes it as the
  Nostr key's identity on Ankh. It MAY turn follows of the Nostr key into
  follows of the identity, and show the Nostr key beside the identity's
  profile ([04 §10.1](04-records.md#101-profiles)).
- If they name more than one identity, the Nostr key is **in conflict**: its
  key may have been taken by someone else, who points its followers
  elsewhere. Clients MUST NOT carry follows over to any of them, and SHOULD
  show the conflict and every identity named, so that people can choose.

Attestations can't be withdrawn: a deletion (NIP-09) of one is ignored, and
the event still counts towards a conflict, since whoever takes a key could
otherwise delete its owner's attestation. Owners SHOULD publish one as soon
as they have an identity they mean to keep, while the Nostr key is theirs
alone ([rationale](../docs/rationale.md#coming-from-nostr-by-attestation)).

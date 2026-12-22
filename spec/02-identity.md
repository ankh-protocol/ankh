# 02 Identities and keys

**TL;DR:** an identity is a DID naming an SLH-DSA **root key**, which only
signs key records. It never changes.

## 1. The identity

In this draft an identity is a `did:key` of an SLH-DSA-SHA2-128s key
([01 §5](01-encoding.md#5-keys-and-key-cids)), and is its own root:

```
did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw
```

**Well-formed:** a [DID](https://www.w3.org/TR/did-core/#did-syntax),
≤ 256 chars, `did:<method>:<id>`:

- `method`: `[a-z0-9]+`.
- `id`: `:`-separated segments of letters, digits, `.-_` and `%XX`; last
  non-empty.
- A `did:key` must be a root or unsupported type
  ([01 §5](01-encoding.md#5-keys-and-key-cids)), not a signing or
  encryption key.

**Supported:** a `did:key` of SLH-DSA-SHA2-128s. Records by unsupported
authors can't be validated ([04 §2](04-records.md#2-validation)); elsewhere
identities need only be well-formed
([rationale](../docs/rationale.md#identities-are-dids)). MUST reject
malformed ones.

An identity exists once its first key record does. **The root can't be
replaced**: lost means no new keys; stolen means the thief controls it.

## 2. Keys

| Key | Algorithm | Public? | Does |
| --- | --- | --- | --- |
| **Root key** | SLH-DSA-SHA2-128s | yes: the identity names it, and a `did:key` identity is it | signs key records, and nothing else |
| **Signing keys** | Falcon-512 ([01 §4](01-encoding.md#4-algorithms)) | yes, in key records | sign everything else; an identity can have any number, such as one per device |
| **Encryption key** | ML-KEM-768 | yes, in an `encryption-key` record ([06](06-encryption.md#2-encryption-keys)) | receives private messages |

Only the root issues and revokes keys. Unrevoked keys sign for the whole
identity unless limited ([03 §1.1](03-keys.md#11-limited-keys)).

## 3. How a record proves its author

| Record | `key` |
| --- | --- |
| key record | the root, as a `did:key` ([03 §1](03-keys.md#1-the-key-record)) |
| other | the signing key's key CID, or a limited key's CID ([03 §1.1](03-keys.md#11-limited-keys)) |

Verify: fetch the key record at (`author`, `key`, the key CID)
([05 §3](05-relays.md#3-keys)), check it, check the signature and limits.
Cache it.

## 4. What Ankh does not do

No recovery, no thresholds, witnesses or key chains, and **no moving
identities** ([rationale](../docs/rationale.md#identities-never-move)): only
a Nostr key can point to one (§6).

## 5. Managing keys (non-normative)

Derive everything from one seed (e.g. BIP-39):

```
root key     = SLH-DSA.keygen( HKDF-SHA256(seed, info = "ankh/v1/root") )
signing n    = Falcon.keygen(  HKDF-SHA256(seed, info = "ankh/v1/key/"        ‖ n) )
encryption n = ML-KEM.keygen(  HKDF-SHA256(seed, info = "ankh/v1/encryption/" ‖ n) )
derivation   =                 HKDF-SHA256(seed, info = "ankh/v1/derive")
```

Every signer gets the same derivation key
([08 §2.4](08-signers.md#24-derive)). Keep the seed offline; each device
gets its own signing key.

## 6. Coming from Nostr

A Nostr key names its Ankh identity in a regular kind `2026` event:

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

- Exactly one `ankh` tag, a valid `did:key`; else ignore.
- `r`: optional relay hints. `content` SHOULD be empty.

Fetch `{"kinds": [2026], "authors": [<pubkey>]}` and verify:

| Valid events name | Client |
| --- | --- |
| one identity | MAY move follows to it, show the Nostr key on its profile ([04 §10.1](04-records.md#101-profiles)) |
| several | **conflict**: MUST NOT move follows; SHOULD show them all |

**Can't be withdrawn:** ignore NIP-09 deletions
([rationale](../docs/rationale.md#coming-from-nostr-by-attestation)).

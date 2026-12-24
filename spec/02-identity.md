# 02 Identities and keys

**TL;DR:** an identity is a DID naming an SLH-DSA **root key**, which only
signs key records. It never changes.

## 1. The identity

In this draft an identity is a
[`did:key`](https://w3c-ccg.github.io/did-key-spec/): `did:key:`, then its
root, an SLH-DSA-SHA2-128s key ([01 §5](01-encoding.md#5-keys)):

```
did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw
```

**Well-formed:** a [DID](https://www.w3.org/TR/did-core/#did-syntax),
≤ 256 chars, `did:<method>:<id>`:

- `method`: `[a-z0-9]+`.
- `id`: `:`-separated segments of letters, digits, `.-_` and `%XX`; last
  non-empty.
- A `did:key`'s `id` must be a well-formed key
  ([01 §5](01-encoding.md#5-keys)), of any type.

**Supported:** a `did:key` of SLH-DSA-SHA2-128s, and `did:null:null`
(§1.1). Records by unsupported authors can't be validated
([04 §2](04-records.md#2-validation)); elsewhere identities need only be
well-formed ([rationale](../docs/rationale.md#identities-are-dids)). MUST
reject malformed ones. DID documents are unused.

An identity exists once its first key record does. **The root can't be
replaced**: lost means no new keys; stolen means the thief controls it.

### 1.1 Nobody

`did:null:null`
([did:null](https://digitalbazaar.github.io/did-method-null-spec/)) is
nobody. It authors the records of kinds with `author` `null`, unsigned, and
nothing else ([04 §1.4](04-records.md#14-records-by-nobody)).

- It has no root and no keys. Its records of any other kind are invalid,
  so it never issues keys, owns a space, deletes or moderates.
- Elsewhere it names no one: following, mentioning or sending to it means
  nothing.
- Nothing about one of its records is anyone's: relays MUST NOT limit,
  grant or count it as one author ([05 §2.1](05-relays.md#21-publishing-records)).

## 2. Keys

| Key | Algorithm | Public? | Does |
| --- | --- | --- | --- |
| **Root key** | SLH-DSA-SHA2-128s | yes: it's what follows `did:key:` in the identity | signs key records, and nothing else |
| **Signing keys** | Falcon-512 ([01 §4](01-encoding.md#4-algorithms)) | yes, in key records | sign everything else; an identity can have any number, such as one per device |
| **Encryption key** | X-Wing ([01 §4](01-encoding.md#4-algorithms)) | yes, in an `encryption-key` record ([06](06-encryption.md#1-encryption-keys)) | receives private messages, and encrypts what its owner keeps for themselves |

Only the root issues and revokes keys. Unrevoked keys sign for the whole
identity unless limited ([03 §1.1](03-keys.md#11-limited-keys)).

## 3. How a record proves its author

| Record | `key` |
| --- | --- |
| key record | The name of its author's root ([03 §1](03-keys.md#1-the-key-record)) |
| other | The name of its signing key, the slot of the key record issuing it ([03 §1](03-keys.md#1-the-key-record)) |
| by `did:null:null` | `null`: nothing proves who made it (§1.1) |

Verify: fetch the key record at (`author`, `key`, that slot)
([05 §3](05-relays.md#3-keys)), check it, check the signature and limits.
Cache it.

## 4. Managing keys (non-normative)

Derive everything from one seed (e.g. BIP-39):

```
root key     = SLH-DSA.keygen( HKDF-SHA256(seed, info = "ankh/v1/root") )
signing n    = Falcon.keygen(  HKDF-SHA256(seed, info = "ankh/v1/key/"        ‖ n) )
encryption n = X-Wing.keygen(  HKDF-SHA256(seed, info = "ankh/v1/encryption/" ‖ n) )
derivation   =                 HKDF-SHA256(seed, info = "ankh/v1/derive")
```

Every signer gets the same derivation key, for apps' secrets
([07 §2.4](07-signers.md#24-derive)) and the default Nostr key
([07 §2.7](07-signers.md#27-nostr)), and every encryption key's decapsulation
key, old ones too ([06 §1](06-encryption.md#1-encryption-keys)). Keep the seed
offline; each device gets its own signing key.

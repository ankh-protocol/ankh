# 02 Identity and keys

An Ankh **identity** is a SHA-256 hash. It commits to the user's first signing
key and to a hidden rotation key, so it never changes, even when keys do.
Events carry what's needed to check them against it, so there is no identity
document to fetch, no directory and no third party.

Everything that protects an identity rests on SHA-256: the identity is a hash,
the rotation key is published only as a hash until it's used, and every
signature is SLH-DSA, which is built from nothing but hashes.

## 1. Keys

A user has three keys at any time, shared by all of their devices:

| Key | Algorithm | Public? | Does |
| --- | --- | --- | --- |
| **Signing key** | `slh128s` or `slh128f` | yes, in every event | signs everything the user publishes |
| **Rotation key** | `slh256s` | **no**: only its key digest is published, until it's used | signs the one event that replaces the keys ([03](03-rotation.md)) |
| **Encryption key** | `mlkem768` | yes, in an `encryption-key` event ([06](06-encryption.md#2-encryption-keys)) | receives private messages |

Each rotation key is used once. Using it reveals it, and the same event
commits to the next one ([03](03-rotation.md)).

## 2. The identity

When a user creates an identity, they generate a signing key `S0` and a
rotation key `R1`, and compute:

```
identity = H( "ankh/v1/identity" ‖ kd(S0) ‖ kd(R1) )
```

where `"ankh/v1/identity"` is those 16 ASCII bytes and `kd(S0)` and `kd(R1)`
are the 32 raw bytes of each key digest ([01 §5](01-encoding.md#5-typed-keys-and-key-digests)).
`kd(R1)` is called the identity's **commitment**.

Nothing is published to create an identity. It exists as soon as its first
event does.

For people, an identity is written in bech32m as `ankh1…`
([01 §8](01-encoding.md#8-display-formats)).

## 3. How an event proves its author

Every event carries its signing key in `key` ([04 §1](04-events.md#1-format)),
and one of:

- **`next`**: the commitment, when `key` is the identity's first signing key.
  A verifier checks `H("ankh/v1/identity" ‖ kd(key) ‖ next) == author`, then
  the signature. Nothing else is needed: the event proves itself.

  ```json
  {
    "author": "75b1…c5e1",
    "key": "slh128s:Wp37unAk…",
    "next": "1c3e…5071",
    …
  }
  ```

- **`rotation`**: the id of the rotation event that installed `key`, when the
  identity has rotated. The verifier fetches the identity's rotations once,
  checks them ([03 §3](03-rotation.md#3-checking-a-chain)), and caches them.

  ```json
  {
    "author": "75b1…c5e1",
    "key": "slh128s:9yQ0d4Lm…",
    "rotation": "8c2e…a417",
    …
  }
  ```

Most identities never rotate, so for most events there is nothing to look up.

## 4. What Ankh does not do

- **No recovery.** Whoever holds the rotation key controls the identity. If
  it's lost, the identity can never rotate; if it's stolen, the thief can take
  the identity. Nostr accepts the same for its keys.
- **No separate keys per device.** All of a user's devices share the signing
  key. Losing a device means rotating.
- **No thresholds or multiple rotation keys,** and no witnesses.

The [rationale](../docs/rationale.md#one-signing-key-one-rotation-key) explains
why.

## 5. Managing keys (non-normative)

A client can derive all of a user's keys from one seed, for example a 24-word
BIP-39 mnemonic, so the seed is the only thing to back up:

```
signing key n   = SLH-DSA.keygen( HKDF-SHA256(seed, info = "ankh/v1/signing/"    ‖ n) )
rotation key n  = SLH-DSA.keygen( HKDF-SHA256(seed, info = "ankh/v1/rotation/"   ‖ n) )
encryption n    = ML-KEM.keygen(  HKDF-SHA256(seed, info = "ankh/v1/encryption/" ‖ n) )
```

The signing key for generation *n* pairs with rotation key *n + 1*. A client
that restores the seed re-derives the keys and finds the current generation
by fetching the identity's rotations.

Clients SHOULD keep the rotation key's secret away from everyday devices
where they can, for example only in the written-down seed, since it's needed
only to rotate.

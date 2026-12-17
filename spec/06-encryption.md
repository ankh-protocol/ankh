# 06 Encryption

Messages already sent with Nostr's NIP-04 and NIP-44 used elliptic-curve key
agreement. Anyone who recorded them can decrypt them once the curves fall, and
nothing can fix that now. Ankh encrypts with ML-KEM only.

> **Status:** sealing (§3) is how remote signers encrypt
> ([08 §8](08-signers.md#8-remote-signers)). How private messages are
> encrypted and delivered is not yet specified
> ([to do](../docs/todo.md#direct-messages-and-giftwraps)). Groups (§4) are less settled than the
> rest of the draft.

## 1. Principles

- Encryption keys are separate from signing keys, and published in an
  ordinary record, so they can change often without a key record.
- There is no hash-based way to encrypt, so encryption is the one place Ankh
  relies on something other than SHA-256. It uses ML-KEM-768, NIST's
  standard. Which algorithm to use long-term is an
  [open question](../docs/rationale.md#open-questions).
- No elliptic curves, not even in a hybrid. A hybrid with X25519 would add
  complexity and no protection against the adversary Ankh is built for.

## 2. Encryption keys

An addressable record of kind `encryption-key`
([04 §10](04-records.md#10-kinds-this-specification-defines)), with slot
`""`, publishes an identity's encryption key:

```json
{
  "kind": "<encryption-key>",
  "slot": "",
  "prev": ["…"],
  "body": {
    "kem": "did:key:z9LY…"
  },
  …
}
```

```json
{
  "name": "encryption-key",
  "storage": "addressable",
  "slot": { "type": "string", "max": 0 },
  "fields": {
    "kem": { "type": "key" }
  },
  "required": ["kem"]
}
```

- The body has exactly one field, `kem`, with an ML-KEM-768 key as a `did:key`
  ([01 §5](01-encoding.md#5-keys-and-key-digests)). Clients refuse to
  encrypt to a key of another algorithm.
- To change the key, the identity publishes a new version at the same
  address. Clients SHOULD change it at least monthly, and keep old
  decapsulation keys only as long as they need to read old messages.
- All of the identity's devices share the decapsulation key.

To send to an identity, a sender fetches its `encryption-key` record.

## 3. Sealing

**Sealing** encrypts a payload to an ML-KEM-768 key, so that only whoever
holds its decapsulation key can read it. A **box** encrypts a payload under a
symmetric key both sides already share. Both use
[HKDF](https://www.rfc-editor.org/rfc/rfc5869) with SHA-256, and
XChaCha20-Poly1305
([draft-irtf-cfrg-xchacha](https://datatracker.ietf.org/doc/html/draft-irtf-cfrg-xchacha-03)),
whose 24-byte nonces can be chosen at random without counting messages.

```
box(k, aad, m)           = n ‖ XChaCha20-Poly1305.Seal(k, n, m, aad)
                           where n = 24 random bytes

seal(ek, context, aad, m) = c ‖ box(HKDF-SHA256(ikm = ss, salt = "", info = UTF-8(context), 32), aad, m)
                           where (ss, c) = ML-KEM-768.Encaps(ek)
```

- `k` is a 32-byte key. `aad` is associated data: bytes that the box
  authenticates but doesn't carry, which the reader must supply to open it.
  `XChaCha20-Poly1305.Seal` returns the ciphertext followed by its 16-byte
  tag.
- `ek` is an encryption key ([§2](#2-encryption-keys)), `c` its 1,088-byte
  ML-KEM ciphertext, and `ss` the 32-byte shared secret. The sealer keeps
  `ss` too, for protocols that make keys from it, such as remote signers'
  sessions ([08 §8.4](08-signers.md#84-encryption)).
- `context` separates the uses of sealing, as context strings separate
  signatures ([01 §6](01-encoding.md#6-signatures)): a payload sealed in one
  context never opens in another.
- The result is written as base64url
  ([01 §3](01-encoding.md#3-binary-values)).

To open a box, the reader splits off the nonce, and decrypts and checks the
tag with the key and the same `aad`. To open a sealed payload, it splits off
the first 1,088 bytes, decapsulates them with its decapsulation key, derives
the key the same way, and opens the box that follows. ML-KEM decapsulation
never fails by itself (it rejects implicitly), so a payload sealed to another
key, or altered, fails at the tag. A reader MUST reject a payload whose tag
doesn't check, or that is too short to hold its parts, and MUST NOT use any
of its plaintext.

| Context (ASCII) | Used for |
| --- | --- |
| `ankh/v1/signer` | each side's first message on a remote signer's connection ([08 §8.4](08-signers.md#84-encryption)) |

## 4. Groups

Group messaging uses MLS ([RFC 9420](https://www.rfc-editor.org/rfc/rfc9420)),
as [Marmot](https://github.com/marmot-protocol/marmot) already does on Nostr,
with an MLS cipher suite that uses ML-KEM-768 for HPKE and the signing
algorithm of [01 §4](01-encoding.md#4-algorithms) for signatures. A member's credential carries their identity and one of its
signing keys, which other members check against its key record as they check
any record's key. The cipher suite and the record kinds that carry MLS messages
are not yet specified.

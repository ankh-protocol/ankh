# 06 Encryption

**TL;DR:** ML-KEM-768 only, no elliptic curves. An identity publishes one
encryption key; `seal` encrypts to it, `box` encrypts under a shared key.

> **Status:** sealing (§3) is used by channels
> ([10 §4](10-channels.md#4-encryption)) and remote signers. Private messages:
> [to do](../docs/todo.md#direct-messages-and-giftwraps). Groups (§4) are
> unsettled.

## 1. Principles

- Encryption keys are separate from signing keys, in an ordinary record.
- ML-KEM-768, with no hybrid. Long-term choice:
  [open question](../docs/rationale.md#open-questions).

## 2. Encryption keys

Addressable kind `encryption-key`
([04 §10](04-records.md#10-kinds-this-specification-defines)), slot `""`:

```json
{
  "kind": "<encryption-key>",
  "slot": "",
  "body": {
    "kem": "did:key:ujCQ…"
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

- `kem`: an ML-KEM-768 `did:key` ([01 §5](01-encoding.md#5-keys-and-key-cids)).
  Clients refuse to encrypt to any other algorithm.
- Rotate by publishing a new version. SHOULD rotate at least monthly.
- All the identity's devices share the decapsulation key.

## 3. Sealing

Uses [HKDF](https://www.rfc-editor.org/rfc/rfc5869)-SHA256 and
XChaCha20-Poly1305
([draft-irtf-cfrg-xchacha](https://datatracker.ietf.org/doc/html/draft-irtf-cfrg-xchacha-03)).

```
box(k, aad, m)           = n ‖ XChaCha20-Poly1305.Seal(k, n, m, aad)
                           where n = 24 random bytes

seal(ek, context, aad, m) = c ‖ box(HKDF-SHA256(ikm = ss, salt = "", info = UTF-8(context), 32), aad, m)
                           where (ss, c) = ML-KEM-768.Encaps(ek)
```

- `k`: 32 bytes. `aad`: authenticated, not carried. `Seal` returns
  ciphertext ‖ 16-byte tag.
- `ek`: an encryption key (§2). `c`: 1,088 bytes. `ss`: 32 bytes; the sealer
  keeps it for protocols that derive keys from it
  ([10 §4](10-channels.md#4-encryption)).
- `context` separates uses ([01 §6](01-encoding.md#6-signatures)).
- Encoded as base64url ([01 §3](01-encoding.md#3-binary-values)).

**Opening:** split off `c` (1,088 bytes), decapsulate, derive `k` the same
way, open the box. Decapsulation never fails by itself, so a wrong key fails
at the tag. A reader MUST reject a payload that is too short or whose tag
fails, and MUST NOT use any of its plaintext.

| Context (ASCII) | Used for |
| --- | --- |
| `ankh/v1/channel` | each side's first message on a channel ([10 §4](10-channels.md#4-encryption)) |

## 4. Groups

MLS ([RFC 9420](https://www.rfc-editor.org/rfc/rfc9420)), as
[Marmot](https://github.com/marmot-protocol/marmot) does on Nostr, with a
cipher suite using ML-KEM-768 for HPKE and [01 §4](01-encoding.md#4-algorithms)
signatures. A credential carries the identity and one signing key, checked
against its key record. Cipher suite and record kinds: not yet specified.

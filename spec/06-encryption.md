# 06 Encryption

Messages already sent with Nostr's NIP-04 and NIP-44 used elliptic-curve key
agreement. Anyone who recorded them can decrypt them once the curves fall, and
nothing can fix that now. Ankh encrypts with ML-KEM only.

> **Status:** the sealing primitive (§3) is meant to be stable. Envelopes (§4)
> and groups (§5) are less settled than the rest of the draft.

## 1. Principles

- Encryption keys are separate from signing keys, and published in an
  ordinary event, so they can change often without a key event.
- There is no hash-based way to encrypt, so encryption is the one place Ankh
  relies on something other than SHA-256. It uses ML-KEM-768, NIST's
  standard. Which algorithm to use long-term is an
  [open question](../docs/rationale.md#open-questions).
- No elliptic curves, not even in a hybrid. A hybrid with X25519 would add
  complexity and no protection against the adversary Ankh is built for.

## 2. Encryption keys

Kind `encryption-key`, with slot `""`, publishes an identity's encryption key:

```json
{
  "kind": "encryption-key",
  "slot": "",
  "prev": "…",
  "body": {
    "kem": "did:key:z9LY…"
  },
  …
}
```

- The body has exactly one field, `kem`, with an ML-KEM-768 key as a `did:key`
  ([01 §5](01-encoding.md#5-keys-and-key-digests)).
- To change the key, the identity publishes a new version at the same
  address. Clients SHOULD change it at least monthly, and keep old
  decapsulation keys only as long as they need to read old messages.
- All of the identity's devices share the decapsulation key.

To send to an identity, a sender fetches its `encryption-key` event.

## 3. Sealing

**Sealing** encrypts a payload once, and wraps its key for any number of
encryption keys.

To seal `plaintext` to encryption keys `ek_1 … ek_n`:

1. Choose a fresh random 32-byte content key `K`. `K` MUST NOT be reused.
2. Pad: `padded = len || plaintext || zeros`, where `len` is the plaintext
   length as a 4-byte big-endian integer, and the zeros bring the total to the
   smallest power of two that is at least 256 bytes.
3. `payload = ChaCha20-Poly1305(key = K, nonce = 12 zero bytes, plaintext = padded, aad = "ankh/v1/payload")`
   ([RFC 8439](https://www.rfc-editor.org/rfc/rfc8439)).
4. For each `ek_i`:
   1. `(ss, ct) = ML-KEM-768.Encaps(ek_i)`.
   2. `kek = HKDF-SHA256(ikm = ss, salt = empty, info = "ankh/v1/seal" || kd(ek_i) || H(ct), length = 32)`
      ([RFC 5869](https://www.rfc-editor.org/rfc/rfc5869)), with `kd(ek_i)`
      as the bytes of its multihash (34 bytes) and `H(ct)` as 32 raw bytes.
   3. `wrapped = ChaCha20-Poly1305(key = kek, nonce = 12 zero bytes, plaintext = K, aad = empty)`.
   4. Add the **recipient entry** `{ "kem": kd(ek_i), "ct": ct, "key": wrapped }`,
      with `ct` and `wrapped` in base64url.

Zero nonces are safe because every `K` and every `kek` is used for one
encryption only.

To open, a recipient finds the entry whose `kem` is the digest of one of its
encryption keys, decapsulates `ct`, derives `kek`, unwraps `K`, decrypts the
payload, and strips the padding. Any failure, including a padded length other
than the one step 2 gives for `len`, or non-zero padding, MUST be treated as a
failure to open.

## 4. Private envelopes

An **envelope** carries a sealed, signed event to one identity, without
telling relays who sent it.

| Member | Type | Description |
| --- | --- | --- |
| `v` | integer | `1` |
| `type` | string | `envelope` |
| `to` | identity | The recipient identity ([02 §1](02-identity.md#1-the-identity)). |
| `sent` | timestamp | When it was sent ([01 §7](01-encoding.md#7-timestamps)). SHOULD be a random time up to two days in the past, to hide the real time. |
| `recipients` | array | Recipient entries (§3): normally one, for the identity's current encryption key. |
| `payload` | base64url | The sealed payload. |
| `id` | digest | `D(envelope; id)`. |

Envelopes are not signed. The plaintext is the UTF-8 JSON of a complete, signed
Ankh event: the **letter**. For direct messages the letter is a `chat`
message with a new slot each time, as in NIP-17, with every participant's
identity in its body's `participants` array and the text in `content`. An edited message is a new version of the letter, sent in a new
envelope. The recipient
checks that the letter is valid ([04 §2](04-events.md#2-validation)) and that
the envelope's `to` is in its `participants` or is its `author`. Letters are never
published unwrapped.

To send a letter, the sender seals one envelope per participant identity,
including itself, so its other devices see what it sent.

The letter is signed, so a recipient can prove to others who wrote it. NIP-17
avoided that with unsigned inner events; see the
[open questions](../docs/rationale.md#open-questions).

## 5. Groups

Group messaging uses MLS ([RFC 9420](https://www.rfc-editor.org/rfc/rfc9420)),
as [Marmot](https://github.com/marmot-protocol/marmot) already does on Nostr,
with an MLS cipher suite that uses ML-KEM-768 for HPKE and the signing
algorithm of [01 §4](01-encoding.md#4-algorithms) for signatures. A member's credential carries their identity and one of its
signing keys, which other members check against its key event as they check
any event's key. The cipher suite and the event kinds that carry MLS messages
are not yet specified.

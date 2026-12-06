# 06 Encryption

Messages already sent with Nostr's NIP-04 and NIP-44 used elliptic-curve key
agreement. Anyone who recorded them can decrypt them once the curves fall, and
nothing can fix that now. Ankh encrypts with ML-KEM only.

> **Status:** the sealing primitive (§3) is meant to be stable. Envelopes (§4)
> and groups (§5) are less settled than the rest of the draft.

## 1. Principles

- Encrypt to **devices**, not identities. Each device has its own ML-KEM key,
  so a lost device can be cut off and the others keep working.
- Encryption keys are published in events signed by the device itself, so
  they can be rotated often without touching the KEL.
- No elliptic curves, not even in a hybrid. A hybrid with X25519 would add
  complexity and no protection against the adversary Ankh is built for.

## 2. Device encryption keys

Kind `device-keys` publishes a device's encryption key. Its slot is the
device id:

```json
{
  "kind": "device-keys",
  "slot": "8a1f…0c",
  "device": "8a1f…0c",
  "prev": "…",
  "tags": [
    ["kem", "mlkem768:…"]
  ],
  "content": "",
  …
}
```

- The slot MUST equal the event's `device`: a device publishes only its own
  key. Clients MUST ignore a `device-keys` event where they differ.
- There is exactly one `kem` tag, with an `mlkem768` typed key.
- To rotate, the device publishes a new version at the same address. Clients
  SHOULD rotate at least monthly, and keep old decapsulation keys only as long
  as they need to read old messages.
- When a device is removed from the KEL, clients stop encrypting to it.

To find where to send, a sender lists the recipient's active devices in their
KEL state, and fetches the `device-keys` event at each one's slot.

## 3. Sealing

**Sealing** encrypts a payload once, and wraps its key for any number of
device encryption keys.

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
      and `H(ct)` as 32 raw bytes each.
   3. `wrapped = ChaCha20-Poly1305(key = kek, nonce = 12 zero bytes, plaintext = K, aad = empty)`.
   4. Add the **recipient entry** `{ "kem": kd(ek_i), "ct": ct, "key": wrapped }`,
      with `ct` and `wrapped` in base64url.

Zero nonces are safe because every `K` and every `kek` is used for one
encryption only.

To open, a device finds the entry whose `kem` is the digest of one of its own
encryption keys, decapsulates `ct`, derives `kek`, unwraps `K`, decrypts the
payload, and strips the padding. Any failure, including a padded length other
than the one step 2 gives for `len`, or non-zero padding, MUST be treated as a
failure to open.

## 4. Private envelopes

An **envelope** carries a sealed, signed event to one identity's devices,
without telling relays who sent it.

| Member | Type | Description |
| --- | --- | --- |
| `v` | integer | `1` |
| `type` | string | `envelope` |
| `to` | digest | The recipient identity. |
| `created_at` | integer | SHOULD be a random time up to two days in the past, to hide when it was sent. |
| `recipients` | array | Recipient entries (§3), one per device. |
| `payload` | base64url | The sealed payload. |
| `id` | digest | `D(envelope; id)`. |

Envelopes are not signed. The plaintext is the UTF-8 JSON of a complete, signed
Ankh event: the **letter**. For direct messages the letter is a `chat`
message with a new slot each time, as in NIP-17, with `p` tags for every
participant. An edited message is a new version of the letter, sent in a new
envelope. The recipient
checks that the letter is valid ([04 §2](04-events.md#2-validation)) and that
the envelope's `to` is one of its `p` tags or its `author`. Letters are never
published unwrapped.

To send a letter, the sender seals one envelope per participant identity,
including itself (so its other devices see what it sent), each to every active
device of that identity that has published an encryption key.

The letter is signed, so a recipient can prove to others who wrote it. NIP-17
avoided that with unsigned inner events; see the
[open questions](../docs/rationale.md#open-questions).

## 5. Groups

Group messaging uses MLS ([RFC 9420](https://www.rfc-editor.org/rfc/rfc9420)),
as [Marmot](https://github.com/marmot-protocol/marmot) already does on Nostr,
with an MLS cipher suite that uses ML-KEM-768 for HPKE and ML-DSA for
signatures. An MLS leaf is a device: its credential carries the identity, the
device id and the device key, and members check it against the identity's KEL.
The cipher suite and the event kinds that carry MLS messages are not yet
specified.

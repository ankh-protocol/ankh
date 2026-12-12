# 01 Encoding and cryptography

This document defines the building blocks every other document uses: how
objects are serialized and hashed, how binary values are written, which
algorithms exist, and how signatures are made.

## 1. Binary encoding and JSON

Events have a [binary layout](04-events.md#1-format). Their bodies,
envelopes and WebSocket messages use the core deterministic encoding of
CBOR ([RFC 8949 §4.2.1](https://www.rfc-editor.org/rfc/rfc8949#section-4.2.1)),
written `CBOR(x)`:

- Use definite lengths and the shortest encoding of every integer and length.
- Sort each map by the encoded bytes of its keys in unsigned lexicographic
  order. Keys MUST be text strings.
- Use only maps, arrays, text strings, integers, booleans and, where
  specified, byte strings. No tags, floats, `null` or other simple values.
- Reject any other encoding, duplicate keys, invalid UTF-8 and trailing bytes.

Integers range from `0` to `2^53 - 1` unless otherwise specified (notably
timestamps and sort directions). Strings are Unicode scalar values, without
normalization. Implementations MUST reject unknown members unless the
relevant specification allows them.

Events and envelopes also have a lossless JSON representation for display
and interchange outside the relay protocol. Its canonical serialization is
UTF-8 JCS ([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785)), with member
names in UTF-16 code-unit order and no insignificant whitespace. Examples
add whitespace, rearrange fields and abbreviate long values with `…`.
Reject duplicate names, lone surrogates, fractions and exponents.

To reconstruct the binary form, decode identifiers and binary fields by
their specified types (§3), convert typed keys (§5) and parse protocol
timestamps (§7). Leave other text untouched. JSON never enters a hash or
signature. HTTPS discovery uses JSON ([05 §6](05-relays.md#6-relay-information),
[07 §1](07-names.md#1-lookup)).

## 2. Hashing

`H(x)` is SHA-256 ([FIPS 180-4](https://csrc.nist.gov/pubs/fips/180-4/upd1/final)).
SHA-256 keeps about 128 bits of preimage resistance against a quantum adversary
running Grover's algorithm, which is the margin Ankh relies on.

A **digest** is the 32-byte result of `H`. Event ids hash the binary event
before its trailer ([04 §1](04-events.md#1-format)). Envelope ids hash the
CBOR map without `id` ([06 §4](06-encryption.md#4-private-envelopes)).
Key digests hash the typed key (§5).

## 3. Binary values

Fixed binary fields carry raw bytes. In CBOR use byte strings for binary
fields. In JSON and wherever an identifier occurs as text, use lowercase
Bech32m ([BIP 350](https://github.com/bitcoin/bips/blob/master/bip-0350.mediawiki)):

| Identifier | Human-readable part | Data |
| --- | --- | --- |
| Identity | `ankh` | root public key |
| Event or envelope id | `aevt` | digest |
| Key digest | `akey` | digest |

Encode exactly 32 bytes as 5-bit groups, most significant bit first,
zero-padding the last group on the right. Add no version or other data.
Reject the wrong prefix, case, checksum, length or padding. Each spelling
is 63 characters. Bech32m text order differs from byte order. When ids
break ties, compare the raw bytes in ascending unsigned lexicographic order.

In JSON, public key payloads, signatures and ciphertexts use base64url without
padding ([RFC 4648 §5](https://www.rfc-editor.org/rfc/rfc4648#section-5)).
Decoders MUST reject padding characters, characters outside the base64url
alphabet, and non-canonical encodings (where the unused low bits of the last
character are not zero).

## 4. Algorithms

Issued keys carry algorithm tags. The root key is always `slh128s`.
A new signing algorithm can require a new event version to identify the
signature length, but the root can issue keys of the new type without
changing the identity ([03](03-keys.md)).

The **root key**, which is the identity, is SLH-DSA, whose security rests on
nothing but its hash function, SHA-256, because it can never be replaced
([rationale](../docs/rationale.md#the-root-rests-on-sha-256)). **Signing keys**
can be revoked and reissued at any time, and sign every event, so they use
Falcon-512, whose signatures are small. There is no hash-based way to
encrypt, so encryption uses ML-KEM.

| Tag | Algorithm | Public key | Signature or ciphertext | Allowed for |
| --- | --- | --- | --- | --- |
| `slh128s` | SLH-DSA-SHA2-128s ([FIPS 205](https://csrc.nist.gov/pubs/fips/205/final)) | 32 B | 7,856 B signature | root keys |
| `falcon512` | Falcon-512 ([specification v1.2](https://falcon-sign.info/falcon.pdf)), padded signatures | 897 B | 666 B signature | signing keys |
| `mlkem768` | ML-KEM-768 ([FIPS 203](https://csrc.nist.gov/pubs/fips/203/final)) | 1,184 B | 1,088 B ciphertext | encryption keys |

`falcon512` is Falcon as submitted to the third round of NIST's competition,
with signatures padded to a fixed length, not FN-DSA (FIPS 206), which isn't
final and may not be compatible. FN-DSA will get its own tag.

Implementations MUST support every tag in the table, and MUST reject a key
used in a role the table doesn't allow it.

## 5. Typed keys and key digests

A **typed key** is the CBOR array `[tag, public key]`, with a text tag
and a byte string of the length in §4. In JSON it is a single string
`<tag>:<base64url public key>`, for example `falcon512:OQXc…`.

The **key digest** of a typed key `k` is:

```
kd(k) = H(CBOR([k.tag, k.public_key_bytes]))
```

written as `akey1…` in text. Because it covers the tag, the same
bytes under a different algorithm have a different digest. An event names the
signing key that signed it by its key digest ([04 §1](04-events.md#1-format)),
and a key event's slot is the key digest of the key it issues
([03 §1](03-keys.md#1-the-key-event)).

## 6. Signatures

Every signature is over the 32 raw bytes of a digest, with a **context
string** for domain separation:

- **SLH-DSA** signs the digest with the pure (not pre-hash) form and the
  context string, as FIPS 205 allows.
- **Falcon** has no context parameter, so it signs the message
  `UTF-8(context) ‖ 0x00 ‖ digest`.

| Context (ASCII) | Signed object | Signed by |
| --- | --- | --- |
| `ankh/v1/event` | the id of an event other than a key event | a signing key |
| `ankh/v1/key` | the id of a `key` event ([03](03-keys.md)) | the root key |

A signature made in one context never verifies in another.

SLH-DSA signers SHOULD use hedged signing (the default randomized mode of
FIPS 205); verifiers accept both hedged and deterministic signatures. Falcon
signing is randomized by design: signers MUST use a fresh random nonce and
sampler seed for every signature.

## 7. Timestamps

A **timestamp** is a signed integer count of milliseconds since
1970-01-01T00:00:00.000Z, from `-62167219200000` to `253402300799999`
inclusive. Event headers use big-endian signed 64-bit integers. CBOR uses
integers, including for `key` events' `body.until`, envelope `sent` and
time filters. Compare times numerically.

In JSON a timestamp is a string in one fixed profile of ISO 8601 (and of
[RFC 3339](https://www.rfc-editor.org/rfc/rfc3339)): UTC, with milliseconds.

```
2026-12-11T21:13:20.123Z
```

- Exactly `YYYY-MM-DDTHH:MM:SS.sssZ`: a four-digit year, two-digit month,
  day, hour, minute and second, three digits of milliseconds, an uppercase
  `T`, and an uppercase `Z`.
- No time zone offset, no other precision, no leap second (`:60`), and only
  dates that exist.

This is the form JavaScript's `Date.prototype.toISOString()` produces for the
years 0000 to 9999. Implementations MUST reject any other form.

Timestamps are claims made by the signer. Ankh never relies on them for
security.

Durations in this specification are given in human units (hours, minutes).
Kinds may define date fields of their own in the body, such as local times
and dates for calendar events; those aren't bound by this profile.

## 8. Display formats

Display an identity with the same Bech32m spelling as in JSON (§3):

```
ankh1hdvpzwc8quk8utyfdqj8sttq60kwc84eru5t8xmq7u68zjd7l7ks3075jr
```

The URI form is `ankh:<bech32m identity>`, for example in links and QR codes.

## 9. Size limits

| Object | Maximum |
| --- | --- |
| Event | 131,072 bytes of the complete binary event including id and signature (relays MAY set a lower limit) |
| Event body | 8 levels of nesting, counting the body itself ([04 §1.1](04-events.md#11-the-body)) |

Implementations MUST reject objects over these limits.

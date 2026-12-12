# 01 Encoding and cryptography

This document defines the building blocks every other document uses: how
objects are serialized and hashed, how binary values are written, which
algorithms exist, and how signatures are made.

## 1. JSON and canonical form

Every Ankh object is a JSON object ([RFC 8259](https://www.rfc-editor.org/rfc/rfc8259))
encoded as UTF-8.

The **canonical form** of an object, written `C(x)`, is its serialization under
the JSON Canonicalization Scheme ([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785)):
members sorted by key in UTF-16 code-unit order, no insignificant whitespace,
and numbers and strings in ECMAScript form.

Rules for every Ankh object:

- Numbers MUST be integers in the range `0` to `2^53 - 1`. No fractions,
  exponents or negative numbers.
- Times are strings in the timestamp profile (§7), not numbers.
- Objects MUST NOT contain duplicate member names.
- Strings MUST be valid Unicode (no lone surrogates).
- Implementations MUST reject an object with a member the relevant
  specification does not define, unless that specification says unknown
  members are allowed.

The hash of an object always covers its canonical form, so two
serializations of the same object have the same digest. Implementations MAY
send non-canonical JSON on the wire.

## 2. Hashing

`H(x)` is SHA-256 ([FIPS 180-4](https://csrc.nist.gov/pubs/fips/180-4/upd1/final)).
SHA-256 keeps about 128 bits of preimage resistance against a quantum adversary
running Grover's algorithm, which is the margin Ankh relies on.

A **digest** is `H` of some bytes, written in JSON as 64 lowercase hexadecimal
characters. Event ids and key digests are digests. Identities are written
the same way, though they are public keys, not hashes
([02 §1](02-identity.md#1-the-identity)). Uppercase hex MUST be rejected.

The **digest of an object** `x`, leaving out some members `m...`, is:

```
D(x; m...) = H(UTF-8(C(x without members m...)))
```

## 3. Binary values

Ankh writes binary values in two ways, by what they're for:

- **Identifiers** (identities, event ids, key digests), which people and
  software compare, sort, index and copy, are lowercase hex (§2). Hex sorts in
  byte order, has one case, and is selected whole by a double click.
- **Payloads** (public keys, signatures, ciphertexts), which only software
  reads, are base64url, which is a third smaller than hex.

Public keys, signatures and ciphertexts are written as base64url without
padding ([RFC 4648 §5](https://www.rfc-editor.org/rfc/rfc4648#section-5)).
Decoders MUST reject padding characters, characters outside the base64url
alphabet, and non-canonical encodings (where the unused low bits of the last
character are not zero). Every value has exactly one valid encoding, so
objects cannot be altered without changing their digest.

## 4. Algorithms

Every key is tagged with its algorithm. A new algorithm can be added to this
table without changing any identity: the root issues keys of the new type
([03](03-keys.md)).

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

A **typed key** is a string `<tag>:<base64url public key>`, for example
`slh128s:Wp37unAk…`. The decoded key MUST have the length the table gives for
its tag.

The **key digest** of a typed key `k` is:

```
kd(k) = H(UTF-8(k))
```

written as a digest (64 hex characters). Because it covers the tag, the same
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

A **timestamp** is a string in one fixed profile of ISO 8601 (and of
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

Because every timestamp has the same shape, **comparing two as strings
compares them as times**, so relays sort and compare them without parsing
them ([05 §2.2](05-relays.md#22-queries)).

Timestamps are claims made by the signer. Ankh never relies on them for
security.

Durations in this specification are given in human units (hours, minutes).
Kinds may define date fields of their own in the body, such as local times
and dates for calendar events; those aren't bound by this profile.

## 8. Display formats

On the wire, identities are 64 hex characters. When shown to people or put in
links, an identity is written in bech32m ([BIP 350](https://github.com/bitcoin/bips/blob/master/bip-0350.mediawiki))
with human-readable part `ankh` and the 32 bytes of the root key as data:

```
ankh1hdvpzwc8quk8utyfdqj8sttq60kwc84eru5t8xmq7u68zjd7l7ks3075jr
```

The URI form is `ankh:<bech32m identity>`, for example in links and QR codes.

Implementations MUST reject a bech32m string with the wrong checksum, the
wrong human-readable part or a data length other than 32 bytes.

## 9. Size limits

| Object | Maximum |
| --- | --- |
| Event | 131,072 bytes of canonical form (relays MAY set a lower limit) |
| Event body | 8 levels of nesting, counting the body itself ([04 §1.1](04-events.md#11-the-body)) |

Implementations MUST reject objects over these limits.

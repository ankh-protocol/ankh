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
characters. Identities, event ids and key digests are all
digests. Uppercase hex MUST be rejected.

The **digest of an object** `x`, leaving out some members `m...`, is:

```
D(x; m...) = H(UTF-8(C(x without members m...)))
```

## 3. Binary values

Public keys, signatures and ciphertexts are written as base64url without
padding ([RFC 4648 §5](https://www.rfc-editor.org/rfc/rfc4648#section-5)).
Decoders MUST reject padding characters, characters outside the base64url
alphabet, and non-canonical encodings (where the unused low bits of the last
character are not zero). Every value has exactly one valid encoding, so
objects cannot be altered without changing their digest.

## 4. Algorithms

Every key is tagged with its algorithm. A new algorithm can be added to this
table without changing any identity.

Ankh signs only with **SLH-DSA**, whose security rests on nothing but its hash
function, SHA-256 ([rationale](../docs/rationale.md#sha-256-as-the-keystone)).
There is no hash-based way to encrypt, so encryption uses ML-KEM.

| Tag | Algorithm | Public key | Signature or ciphertext | Allowed for |
| --- | --- | --- | --- | --- |
| `slh128s` | SLH-DSA-SHA2-128s ([FIPS 205](https://csrc.nist.gov/pubs/fips/205/final)) | 32 B | 7,856 B signature | signing keys (recommended) |
| `slh128f` | SLH-DSA-SHA2-128f (FIPS 205) | 32 B | 17,088 B signature | signing keys (fast signing) |
| `slh256s` | SLH-DSA-SHA2-256s (FIPS 205) | 64 B | 29,792 B signature | rotation keys |
| `mlkem768` | ML-KEM-768 ([FIPS 203](https://csrc.nist.gov/pubs/fips/203/final)) | 1,184 B | 1,088 B ciphertext | encryption keys |

`slh128s` signs slowly (hundreds of milliseconds natively, over a second in
JavaScript) and makes small signatures; `slh128f` signs about twenty times
faster and makes signatures twice as large. A user chooses one when making a
signing key. Rotation keys are used rarely, so they use the strongest
parameter set, whose internal hashes keep all 256 bits.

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
bytes under a different algorithm have a different digest. Key digests make
identities and commitments to rotation keys ([02](02-identity.md)).

## 6. Signatures

All signatures use the pure (not pre-hash) form of SLH-DSA over the 32 raw
bytes of a digest, with a **context string** for domain separation, as FIPS
205 allows.

| Context (ASCII) | Signed object | Signed by |
| --- | --- | --- |
| `ankh/v1/event` | the id of an event | a signing key |
| `ankh/v1/rotation` | the id of a `rotation` event ([03](03-rotation.md)) | a rotation key |

A signature made in one context never verifies in another.

Signers SHOULD use hedged signing (the default randomized mode of FIPS 205).
Verifiers accept both hedged and deterministic signatures.

## 7. Timestamps

Timestamps are integer **milliseconds** since the Unix epoch (UTC), as
returned by JavaScript's `Date.now()`. They fit comfortably within the integer
range of §1 (until the year 287,396). Timestamps are claims made by the signer.
Ankh never relies on them for security.

Nostr's timestamps are in seconds. A value below `10^12` (before September
2001) is almost certainly seconds mistaken for milliseconds, and software
SHOULD warn about one rather than show a date in January 1970.

Durations in this specification are given in human units (hours, minutes);
implementations convert them to milliseconds.

## 8. Display formats

On the wire, identities are digests in hex. When shown to people or put in
links, an identity is written in bech32m ([BIP 350](https://github.com/bitcoin/bips/blob/master/bip-0350.mediawiki))
with human-readable part `ankh` and the 32 digest bytes as data:

```
ankh1hdvpzwc8quk8utyfdqj8sttq60kwc84eru5t8xmq7u68zjd7l7ks3075jr
```

The URI form is `ankh:<bech32m identity>`, for example in links and QR codes.

Implementations MUST reject a bech32m string with the wrong checksum, the
wrong human-readable part or a data length other than 32 bytes.

## 9. Size limits

| Object | Maximum (bytes of canonical form) |
| --- | --- |
| Event | 131,072 (relays MAY set a lower limit) |

Implementations MUST reject objects over these limits.

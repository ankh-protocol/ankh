# 01 Encoding and cryptography

This document defines the building blocks every other document uses: how
objects are serialized and hashed, how binary values and keys are written,
which algorithms exist, how signatures are made, and the `ankh:` URIs that
name addresses.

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
serializations of the same object have the same CID (§2). Implementations MAY
send non-canonical JSON on the wire.

## 2. Hashing

`H(x)` is SHA-256 ([FIPS 180-4](https://csrc.nist.gov/pubs/fips/180-4/upd1/final)).
SHA-256 keeps about 128 bits of preimage resistance against a quantum adversary
running Grover's algorithm, which is the margin Ankh relies on.

A **CID** is `H` of some bytes written as a
[CIDv1](https://github.com/multiformats/cid), which says what was hashed and
with which function, in the one form Ankh allows, lowercase base32 with the
[multibase](https://github.com/multiformats/multibase) prefix `b`, as IPFS
writes CIDv1s:

```
b<base32(0x01 ‖ varint(codec) ‖ varint(hash function) ‖ varint(length) ‖ hash)>
```

- `0x01` is the CID version.
- `codec` is the [multicodec](https://github.com/multiformats/multicodec)
  code of what was hashed: `raw` (`0x55`), the bytes as they are, whether
  they are the canonical form of an object or other bytes. It is the CID
  IPFS's own tools give the same bytes
  ([rationale](../docs/rationale.md#raw-not-json)).
- The hash function's multicodec code and the hash's length in bytes,
  followed by the hash, are its
  [multihash](https://github.com/multiformats/multihash).
- Each code and length is an unsigned varint
  ([multiformats unsigned-varint](https://github.com/multiformats/unsigned-varint)).
- base32 is [RFC 4648 §6](https://www.rfc-editor.org/rfc/rfc4648#section-6)'s
  alphabet in lowercase, `a`–`z` and `2`–`7`, without padding.

| Function | Multicodec | Length |
| --- | --- | --- |
| SHA-256 | `sha2-256`, `0x12` | 32 bytes (`0x20`) |

SHA-256 is the only function this version defines, so every CID it supports
has the same length and starts the same way:

| CID of | Bytes before the hash | Characters | Starts |
| --- | --- | --- | --- |
| an object (record ids, kinds, limited keys), or other bytes (key CIDs) | `01 55 12 20` | 59 | `bafkrei` |

```
bafkreifhkooxi4s2lygoss4csjuh7tk2kvnizsc2nx2zxgpvysjebwdad4
bafkreig3y3jvx3gnyt4z3lq7omgs4yndvhguq4nadrga3ch3sn6l5j3ekm
```

The first is the kind `key`, the CID of its definition; the second, the
key CID of a signing key (§5).

A CID's **type** is its codec and hash function, named by their multicodec
names with `/` between them: every CID this version supports is
`raw/sha2-256`. A hash shorter than its function gives adds `/` and its
length in bytes, as `raw/sha2-256/20` for SHA-256 cut to 20 bytes. A hash
longer than its function gives, which the function never makes, leaves a
CID with no type: it is well-formed, and no `accept` names it. A query's
`accept` names the types a client can check, and `meta.cid` gives a
record's ([05 §2.2](05-relays.md#22-queries)).

Base32 is permanent. The multibase is part of how a CID is written, not of
what it names, and Ankh never changes it, so that every CID has exactly one
string and CIDs compare as strings
([rationale](../docs/rationale.md#base32-is-permanent)).

**Well-formed CIDs.** A later version may add codecs and hash functions, so
an implementation tells a CID it can't check from one that is malformed. A
CID is **well-formed** when it is `b` and the base32 of
`0x01 ‖ varint(codec) ‖ varint(hash function) ‖ varint(length) ‖ hash`, each
varint the shortest that writes its number and at most 9 bytes (a number
up to 2^63 − 1, whether or not JSON could hold it), `length`
from 1 to 64, and the hash exactly `length` bytes, written as the one
base32 string of those bytes. A well-formed CID is **supported** when its
type is the one this version defines, above.

- Where a record's own CIDs are, its `id`, `kind` and `key`, `prev`, and the
  kind in its `space` ([04 §1](04-records.md#1-format)), a CID must be
  supported: a verifier can't check a record otherwise
  ([04 §2](04-records.md#2-validation)).
- Everywhere else, as in a body's references, a CID need only be
  well-formed: it is a value, compared as a string, that names something a
  client may not be able to fetch or check
  ([04 §5.3](04-records.md#53-types)).

Implementations MUST reject a CID that isn't well-formed: another multibase,
such as base58btc's `zb2rh…` or base32 in uppercase, a CIDv0 (`Qm…`) or other
bare multihash, or base32 that doesn't decode to exactly such bytes, has
padding or has unused low bits set in its last character. A CID of the
`json` codec (`0x0200`) is well-formed, and unsupported, though it may name
the same bytes as one this version supports.

Because every CID names its function, a later version can add another and
stop accepting SHA-256 for new records, without changing the form of ids or
references
([rationale](../docs/rationale.md#cids-name-their-hash-function)). IPFS and
other CID tools understand these CIDs as they are: they are the CIDs `ipfs
add --cid-version=1` gives a file of the same bytes, in the same string
([rationale](../docs/rationale.md#base32-for-cids-base64url-for-payloads)).
So a kind's definition pinned on IPFS can be fetched from any IPFS gateway at
`/ipfs/<kind>`, and checked as one fetched from a relay
([05 §6](05-relays.md#6-kinds)).

The **CID of an object** `x`, leaving out some members `m...`, is:

```
D(x; m...) = the CID of UTF-8(C(x without members m...))
```

## 3. Binary values

Ankh writes binary values in two encodings, by what they're for:

- **CIDs** (record ids, kinds, key CIDs, §2), which people and software
  compare, index and copy, are lowercase base32 with the multibase prefix
  `b`, as IPFS writes them. Base32 has one case and only letters and digits,
  so a CID is the same string wherever it goes, in a hostname or a file name
  as in a record, and is selected whole by a double click. Wherever ids are
  ordered, they are sorted lexically as strings.
- **Payloads** (signatures, ciphertexts), which only software reads, are
  base64url, with no prefix.

Keys, identities among them, are `did:key` DIDs (§5), written as that
method writes them: base64url, with the multibase prefix `u`, for every type
of key this version has.

Signatures and ciphertexts are written as base64url without padding
([RFC 4648 §5](https://www.rfc-editor.org/rfc/rfc4648#section-5)).
Decoders MUST reject padding characters, characters outside the base64url
alphabet, and non-canonical encodings (where the unused low bits of the last
character are not zero). Every value has exactly one valid encoding, so
objects cannot be altered without changing their CID.

## 4. Algorithms

Every key carries its algorithm, as a multicodec code (§5). A new algorithm
can be added to this table without changing any identity: the root issues
keys of the new type ([03](03-keys.md)).

The **root key**, which the identity names, is SLH-DSA, whose security rests on
nothing but its hash function, SHA-256, because it can never be replaced
([rationale](../docs/rationale.md#the-root-rests-on-sha-256)). **Signing keys**
can be revoked and reissued at any time, and sign every record, so they use
Falcon, whose signatures are small. There is no hash-based way to encrypt, so
encryption uses ML-KEM.

| Algorithm | Multicodec | Public key | Signature or ciphertext | Allowed for |
| --- | --- | --- | --- | --- |
| SLH-DSA-SHA2-128s ([FIPS 205](https://csrc.nist.gov/pubs/fips/205/final)) | `slhdsa-sha2-128s-pub`, `0x1220` | 32 B | 7,856 B signature | root keys |
| Falcon-512, round 3 ([specification v1.2](https://falcon-sign.info/falcon.pdf)), padded signatures: **a placeholder** | `falcon-512-pub`, `0x1230` (requested) | 897 B | 666 B signature | signing keys |
| ML-KEM-768 ([FIPS 203](https://csrc.nist.gov/pubs/fips/203/final)) | `mlkem-768-pub`, `0x120c` | 1,184 B | 1,088 B ciphertext | encryption keys |

**Signing keys will be FN-DSA-512**, the standard NIST is making from Falcon
(FIPS 206). FIPS 206 hasn't been published, not even as a draft, so FN-DSA
can't be specified yet, and isn't expected to be compatible with Falcon as
submitted. Until it is published, this draft uses round 3 Falcon in its place,
so that implementations and test vectors can exist. The placeholder is for
drafts only: when FN-DSA is specified, it replaces the placeholder in this
table and the placeholder is removed, not kept alongside it. The code
`0x1230` is requested in
[multicodec#419](https://github.com/multiformats/multicodec/pull/419).

Implementations MUST support every algorithm in the table, and MUST reject a
key of a type in the table used in a role the table doesn't allow it. A key
of a type the table doesn't list is **unsupported**: a later version may add
it, so it is well-formed if written as §5 says, but nothing it signs can be
checked. A record signed with one, or whose author holds one, can't be
validated ([04 §2](04-records.md#2-validation)); anywhere else, as a value in
a body, it is a key like any other
([04 §5.3](04-records.md#53-types)). A query's `accept` names the types a
client can check, and `meta.alg` and `meta.root` give a record's
([05 §2.2](05-relays.md#22-queries)).

## 5. Keys and key CIDs

Every public key, identities included, is written as a
[`did:key`](https://w3c-ccg.github.io/did-key-spec/) DID:

```
did:key:u<base64url(varint(code) ‖ public key)>
```

- `code` is the key's [multicodec](https://github.com/multiformats/multicodec)
  code from the table in §4, as an unsigned varint
  ([multiformats unsigned-varint](https://github.com/multiformats/unsigned-varint)):
  `a0 24` for SLH-DSA-SHA2-128s, `b0 24` for the Falcon placeholder, `8c 24`
  for ML-KEM-768.
- `u` is the multibase prefix for base64url without padding (§3).
  `did:key` allows two multibases, `u` and `z`, base58btc, and gives each
  type of key one of them, so that each key has one DID: `u` for SLH-DSA,
  as for the other post-quantum keys it lists. It doesn't list Falcon or
  ML-KEM, which are `u` here too
  ([rationale](../docs/rationale.md#keys-as-didkey-writes-them)).
- The public key MUST have the length the table gives for its code.

For example, an identity:

```
did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw
```

Every `did:key` identity is 55 characters and starts with `did:key:uoC`. A
signing key is 1,208 characters and an encryption key 1,591, so records name
those by their CIDs instead.

Implementations MUST reject a key that isn't in this one form: another DID
method or multibase, a code not written as the shortest varint or longer than
9 bytes, a key of a type in the table with another length or in base58btc,
or base64url that doesn't re-encode to the same string (§3). A code the
table doesn't list is a key of a type this version doesn't support (§4),
well-formed if its public key is 1 to 4,096 bytes and it is written in
either of `did:key`'s multibases: `u`, or `z` and base58btc, the Bitcoin
alphabet, in at most 256 bytes, code and key, which `did:key` uses only for
classical keys, as `did:key:z6Mk…` for Ed25519. Every key of a type this
version supports has exactly one string, so keys compare as strings.

The **key CID** of a key `k`, written as its DID, is:

```
kc(k) = H(UTF-8(k)), as a CID (§2)
```

Because it covers the code, the same bytes under a different algorithm have
a different CID. A record names the signing key that signed it by its key CID
([04 §1](04-records.md#1-format)), and a key record's slot is the key CID of
the key it issues ([03 §1](03-keys.md#1-the-key-record)), unless the key
record limits the key, when both are the CID of its limits and the key
([03 §1.1](03-keys.md#11-limited-keys)).

A `did:key` resolves to a DID document made from the key alone, with that key
as its only verification method. Ankh doesn't use these documents: which keys
sign for an identity is said by its key records ([03](03-keys.md)), which the
document can't express ([rationale](../docs/rationale.md#identities-are-dids)).

## 6. Signatures

Every signature is over the bytes of a CID (36 bytes for a SHA-256 CID), so it covers what was hashed and which hash function was used, with a **context string** for domain separation:

- **SLH-DSA** signs those bytes with the pure (not pre-hash) form and the
  context string, as FIPS 205 allows.
- **Falcon** (the placeholder, §4) has no context parameter, so it signs the
  message `UTF-8(context) ‖ 0x00 ‖ CID bytes`. How FN-DSA signs will be set when
  FIPS 206 is published; if it takes a context string, as ML-DSA and SLH-DSA
  do, it will be used as SLH-DSA's is.

| Context (ASCII) | Signed object | Signed by |
| --- | --- | --- |
| `ankh/v1/record` | the id of a record | the key its `key` member names ([04 §2](04-records.md#2-validation)): a signing key, or the root in a key record |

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

## 8. URIs

An identity is its DID (§5) everywhere: on the wire, in links and shown to
people. There is no other form.

An **address** ([04 §6.1](04-records.md#61-addresses)), and an identity where
a link is wanted, are written as `ankh:` URIs:

```
ankh:<identity>
ankh:<identity>/<kind>/<slot>
ankh:<owner>/<space>/<space slot>/<identity>/<kind>/<slot>
```

```
ankh:did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw/bafkreiapujdtzhpao7fmoqlc2ouhjhbls6bj2qogho3xx7lybwcm64yqqa/
ankh:did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw/bafkreifhkooxi4s2lygoss4csjuh7tk2kvnizsc2nx2zxgpvysjebwdad4/bafkreig3y3jvx3gnyt4z3lq7omgs4yndvhguq4nadrga3ch3sn6l5j3ekm
```

The first is the identity's profile, whose slot is empty; the second, one of
its key records ([04 §10](04-records.md#10-kinds-this-specification-defines)).

The third form is an address in a space ([11 §2](11-spaces.md#2-records-in-a-space)):
the space's own address, an address of the core kind `space`, then the
record's identity, kind and slot. A space record, which is in itself, is
written in the second form. So one segment is an identity, three are an
address, and six are an address in a space, whose first three are always of
kind `space`.

- The identity and the kind, a CID ([04 §5.1](04-records.md#51-kind-ids)),
  are written as they are: neither contains `/`. A DID never does, whatever
  its method ([02 §1](02-identity.md#1-the-identity)): `did:web` writes a
  port as `%3A` and a path with `:`, so
  `ankh:did:web:alice.example%3A8443:users:alice/<post>/nhtbebcwhozq4` splits
  into the same three parts. An address is well-formed when its identities
  are ([02 §1](02-identity.md#1-the-identity)) and its kinds are well-formed
  CIDs (§2), and implementations read it, compare it
  and query by it whether or not they support them. In the six-segment form,
  the space's kind is `space`, or a kind the implementation doesn't support,
  which a later version's `space` may be.
- Each slot is **percent-encoded**: each UTF-8 byte of it is written as
  itself if it is one of `A`–`Z`, `a`–`z`, `0`–`9`, `-`, `.`, `_`, `~` and
  `:`, and otherwise as `%` and two uppercase hex digits. An empty slot leaves
  the URI ending in `/`.
- There is no query or fragment. `?` and `#` in a slot are encoded.

Every address has exactly one URI, so addresses compare as strings, which
joins rely on ([05 §2.3](05-relays.md#23-joins)). Implementations MUST reject
an address in any other form: lowercase hex digits in an escape, a character
escaped that needn't be, one unescaped that must be, escapes that aren't
UTF-8, or a missing part.

A record is referred to by its parts, not by a URI
([04 §6.3](04-records.md#63-references-to-records)). A URI for a regular
record, for links, is still to be decided.

There is no `//` and no authority: the identity is the first segment of the
path, where [RFC 3986](https://www.rfc-editor.org/rfc/rfc3986) allows its
colons. So these are valid URIs, which generic parsers, and the
[WHATWG URL Standard](https://url.spec.whatwg.org/)'s, accept as they are;
implementations still check them by the rules above.

## 9. Limits

| Object | Maximum |
| --- | --- |
| Record body | 8 levels of nesting, counting the body itself ([04 §1.1](04-records.md#11-the-body)) |
| Indexed values in a record | 256 values indexed `exact` or `prefix` ([04 §5.4](04-records.md#54-indexes)) |
| Kind definition | 32 indexed paths ([04 §5.4](04-records.md#54-indexes)) |

Implementations MUST reject objects over these limits.

Ankh sets no limit on a record's size. Each relay sets its own, and says
what it is in its relay information
([05 §5](05-relays.md#5-relay-information)). Clients set theirs in queries,
asking only for records up to a size with `meta.bytes`
([05 §2.2](05-relays.md#22-queries)).

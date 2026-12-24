# 01 Encoding and cryptography

**TL;DR:** serialization, hashing, signatures, CIDs, keys, timestamps and
`ankh:` URIs.

## 1. JSON and canonical form

UTF-8 JSON ([RFC 8259](https://www.rfc-editor.org/rfc/rfc8259)). Canonical
form `C(x)` is JCS ([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785));
hashes cover `C(x)`, the wire needn't be canonical. MUST reject:

- numbers other than integers `0`…`2^53 - 1`;
- duplicate members, lone surrogates;
- unknown members, unless the spec allows them.

Times are timestamp strings (§7).

## 2. Hashing

`H` is SHA-256 ([FIPS 180-4](https://csrc.nist.gov/pubs/fips/180-4/upd1/final)).
A **CID** is a [CIDv1](https://github.com/multiformats/cid), multibase `b`,
lowercase unpadded base32
([RFC 4648 §6](https://www.rfc-editor.org/rfc/rfc4648#section-6)):

```
b<base32(0x01 ‖ varint(codec) ‖ varint(hash function) ‖ varint(length) ‖ hash)>
```

| Field | Value |
| --- | --- |
| codec | `raw` `0x55`, for objects (`C(x)`) and other bytes ([rationale](../docs/rationale.md#raw-not-json)) |
| hash function | `sha2-256` `0x12`, length `0x20` |
| varints | [unsigned-varint](https://github.com/multiformats/unsigned-varint), minimal, ≤ 9 bytes |
| result | prefix `01 55 12 20`, 59 chars, starts `bafkrei`; same as `ipfs add --cid-version=1` |

```
bafkreigbjg7rq4kun5ssmz3tzmq67fhf7od3yq5slfxyienjq7hcqapty4
```

**Type:** `codec/hash`, e.g. `raw/sha2-256`; a truncated hash adds
`/length` (`raw/sha2-256/20`); an over-long one has no type.

**Well-formed:** the encoding above with any codes, `length` 1–64, hash
exactly `length` bytes, canonical base32 (no padding, no stray low bits).
**Supported:** well-formed and `raw/sha2-256`.

- A record's `id`, `kind`, `key`, `prev` and `space` kind
  ([04 §1](04-records.md#1-format)) MUST be supported.
- Elsewhere a CID need only be well-formed; compare as strings.
- MUST reject the rest: base58btc, uppercase, CIDv0 `Qm…`, bare multihashes.
  `json` (`0x0200`) CIDs are well-formed, unsupported.
- **Base32 is permanent**: one string per CID
  ([rationale](../docs/rationale.md#base32-is-permanent)).

```
D(x; m...) = the CID of UTF-8(C(x without members m...))
```

## 3. Binary values

| What | Encoding |
| --- | --- |
| CIDs | base32, prefix `b` (§2); sort as strings |
| keys | base64url, prefix `u` (§5) |
| identities | DIDs ([02 §1](02-identity.md#1-the-identity)) |
| signatures, ciphertexts | base64url ([RFC 4648 §5](https://www.rfc-editor.org/rfc/rfc4648#section-5)), no prefix |

base64url: MUST reject padding, foreign characters, nonzero unused low bits.

## 4. Algorithms

| Algorithm | Multicodec | Key | Signature or ciphertext | Allowed for |
| --- | --- | --- | --- | --- |
| SLH-DSA-SHA2-128s ([FIPS 205](https://csrc.nist.gov/pubs/fips/205/final)) | `slhdsa-sha2-128s-pub`, `0x1220` | 32 B | 7,856 B signature | root keys |
| Falcon-512, round 3 ([specification v1.2](https://falcon-sign.info/falcon.pdf)), padded signatures | `falcon-512-pub`, `0x1230` | 897 B | 666 B signature | signing keys |
| X-Wing ([draft-connolly-cfrg-xwing-kem](https://datatracker.ietf.org/doc/html/draft-connolly-cfrg-xwing-kem-11)): ML-KEM-768 ([FIPS 203](https://csrc.nist.gov/pubs/fips/203/final)) with X25519 ([RFC 7748](https://www.rfc-editor.org/rfc/rfc7748)) | `mlkem-768-x25519-pub`, `0x120e` | 1,216 B | 1,120 B ciphertext | encryption keys |
| ChaCha20-Poly1305 ([RFC 8439](https://www.rfc-editor.org/rfc/rfc8439)), in chunks as [06 §6](06-encryption.md#6-encrypted-files) says | `chacha20-poly1305`, `0xa000` | 32 B, secret | 16 B more a chunk | files' secrets |

- MUST support all of them; MUST reject one in a role it isn't allowed.
- **Round 3 Falcon**, not FN-DSA, which may come later as its own type
  ([rationale](../docs/rationale.md#falcon-512-for-signing-keys)).
- Unlisted types are **unsupported**: well-formed per §5, but what they sign
  can't be validated ([04 §2](04-records.md#2-validation)), and files
  encrypted under them can't be opened.

## 5. Keys

A key is a string, its type inside it, as in a
[Multikey](https://www.w3.org/TR/cid-1.0/#Multikey)'s `publicKeyMultibase`:

```
u<base64url(varint(code) ‖ key)>
```

| Key | Varint | Length | Starts |
| --- | --- | --- | --- |
| SLH-DSA-SHA2-128s | `a0 24` | 47 | `uoC` |
| Falcon-512 | `b0 24` | 1,200 | `usC` |
| X-Wing | `8e 24` | 1,625 | `uji` |
| ChaCha20-Poly1305 | `80 c0 02` | 48 | `ugMAC` |

```
uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw
```

- MUST reject: other multibases, non-minimal or > 9-byte varints,
  wrong key length, base64url that doesn't round-trip
  ([rationale](../docs/rationale.md#keys-are-multibase-strings)).
- Unsupported types: well-formed if 1–4,096 key bytes in `u`, or ≤ 256 bytes
  in `z` (base58btc, e.g. `z6Mk…`).
- A key isn't an identity, and MUST NOT have the `did:key:` that
  identities have ([02 §1](02-identity.md#1-the-identity)).
- **Names:** `publicKey` holds a public key. `secret` holds a file's key, the
  only secret one a record holds
  ([06 §6](06-encryption.md#6-encrypted-files)). `key` holds a CID that names one,
  `D({"publicKey": …})` ([03 §1](03-keys.md#1-the-key-record),
  [06 §2](06-encryption.md#2-sealing)).

## 6. Signatures

Signatures are over CID bytes (36 for SHA-256) with a context string.

| Algorithm | Signs |
| --- | --- |
| SLH-DSA | pure mode, context parameter; SHOULD be hedged, verifiers accept deterministic too |
| Falcon-512 | `UTF-8(context) ‖ 0x00 ‖ CID bytes`; MUST use a fresh nonce and sampler seed |

Later algorithms with a context parameter use it as SLH-DSA does.

| Context (ASCII) | Signed object | Signed by |
| --- | --- | --- |
| `ankh/v1/record` | the id of a record | the key its `key` member names, as `D({"publicKey": …})` ([04 §2](04-records.md#2-validation)): a signing key, or the root in a key record |

## 7. Timestamps

Exactly `YYYY-MM-DDTHH:MM:SS.sssZ` (`toISOString()`, years 0000–9999):

```
2026-12-11T21:13:20.123Z
```

- MUST reject anything else: offsets, other precision, `:60`, impossible
  dates, lowercase `t`/`z`.
- **String order is time order.**
- Signer's claim only; never trusted for security.
- Kinds may define other date fields in bodies.

## 8. URIs

Identities are their DIDs. **Addresses**
([04 §4.1](04-records.md#41-addresses)) and regular records are `ankh:`
URIs:

```
ankh:<identity>
ankh:<identity>/<kind>/<slot>
ankh:<owner>/<space>/<space slot>/<identity>/<kind>/<slot>
ankh:<identity>/<id>
ankh:<owner>/<space>/<space slot>/<identity>/<id>
```

```
ankh:did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw/bafkreigbjg7rq4kun5ssmz3tzmq67fhf7od3yq5slfxyienjq7hcqapty4/bafkreifk5whirix7kz53gfg7cxok3txkzwrgxayksvw2r7q6cnkeqmdllu
```

- Six segments: a space's address (kind `space` or unsupported), then the
  record's ([10 §2](10-spaces.md#2-records-in-a-space)). Space records use
  three.
- Two segments, or five in a space: a **regular record**, by its author and
  id. A record's URI is its address if it has one, else this.
- Identities and kinds verbatim; DIDs never contain `/`
  ([02 §1](02-identity.md#1-the-identity)).
- Well-formed if its identities and kind CIDs are; handle even if
  unsupported.
- **Slots percent-encoded** per UTF-8 byte: `A-Za-z0-9-._~:` verbatim, else
  `%XX` uppercase. Empty slot: URI ends in `/`.
- No authority, query or fragment.
- One URI per address or record; MUST reject any other form.
- Records refer to records by these URIs
  ([04 §4.3](04-records.md#43-references-to-records)).

## 9. Limits

| Object | Maximum |
| --- | --- |
| Record body | 8 levels of nesting, counting the body itself ([04 §1.1](04-records.md#11-the-body)) |
| Indexed values in a record | 256 values indexed `exact` or `prefix` ([04 §3.4](04-records.md#34-indexes)) |
| Kind definition | 32 indexed paths ([04 §3.4](04-records.md#34-indexes)) |

MUST reject objects over these. Record size: per relay
([05 §5](05-relays.md#5-relay-information)).

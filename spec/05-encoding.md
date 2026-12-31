# 05 Encoding and cryptography

The bytes under everything else: JSON's one form, hashes and
CIDs, algorithms, keys, signatures and timestamps.

```diagram encoding
object ── canonical form ──▶ bytes ── SHA-256 ──▶ hash ── base32 ──▶ CID
```

## 1. JSON and canonical form

UTF-8 JSON ([RFC 8259](https://www.rfc-editor.org/rfc/rfc8259)). Canonical
form `C(x)` is JCS ([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785));
hashes cover `C(x)`, the wire needn't be canonical. MUST reject:

- numbers other than integers `0`…`2^53 - 1`, except `-1` as a direction in a
  query's `sort` ([08 §1](08-queries.md#1-a-query));
- duplicate members, lone surrogates;
- unknown members, unless the spec allows them. Those of a record are unsupported
  instead ([02 §2.13](02-records.md#213-members-added-later)).

Times are timestamp strings (§7).

## 2. Hashing

`H` is SHA-256 ([FIPS 180-4](https://csrc.nist.gov/pubs/fips/180-4/upd1/final)).
A **CID** is a [CIDv1](https://github.com/multiformats/cid), multibase `b`,
lowercase unpadded base32
([RFC 4648 §6](https://www.rfc-editor.org/rfc/rfc4648#section-6)):

```notation
b<base32(0x01 ‖ varint(codec) ‖ varint(hash function) ‖ varint(length) ‖ hash)>
```

| Field | Value |
| --- | --- |
| codec | `raw` `0x55`, for objects (`C(x)`) and other bytes ([rationale](../docs/rationale.md#raw-not-json)) |
| hash function | `sha2-256` `0x12`, length `0x20` |
| varints | [unsigned-varint](https://github.com/multiformats/unsigned-varint), minimal, ≤ 9 bytes |
| result | prefix `01 55 12 20`, 59 chars, starts `bafkrei`; same as `ipfs add --cid-version=1` |

```cid
bafkreic6n44bdyrchxr5jbcxpucik3wb4tff2g7pm3ptwg4amaxerntney
```

**Type:** `codec/hash`, e.g. `raw/sha2-256`; a truncated hash adds
`/length` (`raw/sha2-256/20`); an over-long one has no type.

**Well-formed:** the encoding above with any codes, `length` 1–64, hash
exactly `length` bytes, canonical base32 (no padding, no stray low bits).
**Supported:** well-formed and `raw/sha2-256`.

- A record's `id`, `kind` and `key`
  ([02 §2](02-records.md#2-the-envelope)) MUST be supported.
- Elsewhere a CID need only be well-formed; compare as strings.
- MUST reject the rest: base58btc, uppercase, CIDv0 `Qm…`, bare multihashes.
  `json` (`0x0200`) CIDs are well-formed, unsupported.
- **Base32 is permanent**: one string per CID
  ([rationale](../docs/rationale.md#base32-is-permanent)).

```notation
D(x; m...) = the CID of UTF-8(C(x without members m...))
```

## 3. Binary values

| What | Encoding |
| --- | --- |
| CIDs | base32, prefix `b` (§2); sort as strings |
| keys | base64url, prefix `u` (§5) |
| identities | DIDs ([01 §1](01-keys.md#1-the-identity)) |
| signatures | base64url ([RFC 4648 §5](https://www.rfc-editor.org/rfc/rfc4648#section-5)), no prefix |
| ciphertexts | base64url, no prefix, their type in their bytes ([06 §2](06-encryption.md#2-sealing)) |

base64url: MUST reject padding, foreign characters, nonzero unused low bits.

## 4. Algorithms

| Algorithm | Multicodec | Key | Signature or ciphertext | Allowed for |
| --- | --- | --- | --- | --- |
| SLH-DSA-SHA2-128s ([FIPS 205](https://csrc.nist.gov/pubs/fips/205/final)) | `slhdsa-sha2-128s-pub`, `0x1220` | 32 B | 7,856 B signature | root keys |
| Falcon-512, round 3 ([specification v1.2](https://falcon-sign.info/falcon.pdf)), padded signatures | `falcon-512-pub`, `0x1230` | 897 B | 666 B signature | signing keys |
| ML-KEM-1024 ([FIPS 203](https://csrc.nist.gov/pubs/fips/203/final)) | `mlkem-1024-pub`, `0x120d` | 1,568 B | 1,568 B ciphertext | encryption keys |
| ChaCha20-Poly1305 ([RFC 8439](https://www.rfc-editor.org/rfc/rfc8439)) | `chacha20-poly1305`, `0xa000` | 32 B, secret | 16 B more, for each chunk of a file | ciphertexts ([06 §2](06-encryption.md#2-sealing)), files' secrets ([06 §3](06-encryption.md#3-encrypted-files)) |

- MUST support all of them; MUST reject one in a role it isn't allowed.
- **Round 3 Falcon**, not FN-DSA, which may come later as its own type
  ([rationale](../docs/rationale.md#falcon-512-for-signing-keys)).
- Unlisted types are **unsupported**: well-formed per §5, but what they sign
  can't be validated ([02 §8](02-records.md#8-validation)), and
  ciphertexts and files encrypted with them can't be opened.

## 5. Keys

A key is a string, its type inside it, as in a
[Multikey](https://www.w3.org/TR/cid-1.0/#Multikey)'s `publicKeyMultibase`:

```notation
u<base64url(varint(code) ‖ key)>
```

| Key | Varint | Length | Starts |
| --- | --- | --- | --- |
| SLH-DSA-SHA2-128s | `a0 24` | 47 | `uoC` |
| Falcon-512 | `b0 24` | 1,200 | `usC` |
| ML-KEM-1024 | `8d 24` | 2,095 | `ujS` |
| ChaCha20-Poly1305 | `80 c0 02` | 48 | `ugMAC` |

```key
uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw
```

- MUST reject: other multibases, non-minimal or > 9-byte varints,
  wrong key length, base64url that doesn't round-trip
  ([rationale](../docs/rationale.md#keys-are-multibase-strings)).
- Unsupported types: well-formed if 1–4,096 key bytes in `u`, or ≤ 256 bytes
  in `z` (base58btc, e.g. `z6Mk…`).
- A key isn't an identity, and MUST NOT have the `did:key:` that
  identities have ([01 §1](01-keys.md#1-the-identity)).
- **Names:** `publicKey` holds a public key. `secret` holds a file's key, the
  only secret one of these a record holds
  ([06 §3](06-encryption.md#3-encrypted-files)). `key` holds a CID that names
  one ([01 §4](01-keys.md#4-key-records),
  [06 §1](06-encryption.md#1-encryption-keys)).

### 5.1 Private keys

Software that moves a private key, as in an `ankh-key:`
([01 §11](01-keys.md#11-a-signing-key-as-text)), has it in the same form, with a type
of its own:

| Key | Multicodec | Varint | Holds | Length | Starts |
| --- | --- | --- | --- | --- | --- |
| Falcon-512 | `falcon-512-priv`, `0x132e` ([to do](../docs/todo.md#private-keys-of-falcon)) | `ae 26` | the key as Falcon's specification encodes it: 1,281 bytes, the first `0x59` | 1,712 | `uriZ` |
| ML-KEM-1024 | `mlkem-1024-priv-seed`, `0x132d` | `ad 26` | the 64 bytes that it's made from, `d ‖ z` | 89 | `urS` |

- The public key can be computed from either.
- A Falcon-512 key's seed won't do, as implementations make different keys from the same
  one ([rationale](../docs/rationale.md#signing-keys-are-random)).
- **They are in no record.** Where a key goes, one of these MUST be rejected as
  malformed, never taken for an unsupported type.
- What software says of one that it refuses MUST NOT have any of it.
- A root has no such form: what's kept is the seed ([01 §10](01-keys.md#10-the-seed)).

## 6. Signatures

Signatures are over CID bytes (36 for SHA-256) with a context string.

| Algorithm | Signs |
| --- | --- |
| SLH-DSA | pure mode, context parameter; SHOULD be hedged, verifiers accept deterministic too |
| Falcon-512 | `UTF-8(context) ‖ 0x00 ‖ CID bytes`; MUST use a fresh nonce and sampler seed |

Later algorithms with a context parameter use it as SLH-DSA does.

| Context (ASCII) | Signed object | Signed by |
| --- | --- | --- |
| `ankh/v1/record` | the id of a record | the key its `key` member names ([02 §8](02-records.md#8-validation)): a signing key, or the root, if the kind has `key` `root` ([03 §3.11](03-definitions.md#311-key)) |

## 7. Timestamps

Exactly `YYYY-MM-DDTHH:MM:SS.sssZ` (`toISOString()`, years 0000–9999):

```timestamp
2026-12-11T21:13:20.123Z
```

- MUST reject anything else: offsets, other precision, `:60`, impossible
  dates, lowercase `t`/`z`.
- **String order is time order.**
- Signer's claim only; never trusted for security.
- Kinds may define other date fields in bodies.

## 8. Limits

| Object | Maximum |
| --- | --- |
| Record body | 8 levels of nesting, counting the body itself ([02 §3](02-records.md#3-the-body)) |
| Indexed values in a record | 256 distinct values indexed `exact` or `autocomplete`, added up over its paths ([03 §7.6](03-definitions.md#76-limits)) |
| Kind definition | 32 indexed paths ([03 §7.6](03-definitions.md#76-limits)) |

MUST reject objects over these. Record size: per relay
([10 §1.1](10-policy.md#11-which-records-it-takes)).

# 06 Encryption

An identity publishes an **encryption key**, and others seal to it what only that identity can
open. A record can hold a **sealed field**, for one reader, or an **encrypted field**, for its
own author. An **encrypted file** opens with a secret in a record.

```diagram encryption
sender ── sealed record ──▶ relay ── sealed record ──▶ reader ── opens it ──▶ record
```

## 1. Encryption keys

`encryption-key` is one of the protocol's own kinds
([03 §9](03-definitions.md#9-the-protocols-own-kinds)), addressable, with one record per key,
signed by the root. Its slot is the key's name ([01 §4](01-keys.md#4-key-records)).

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<encryption-key>",
  "slot": "bafkreid7…",
  "published": "2026-12-01T09:00:00.000Z",
  "updated": "2026-12-01T09:00:00.000Z",
  "body": {
    "publicKey": "ujSQ…"
  },
  …
}
```

```json definition
{
  "name": "encryption-key",
  "slot": { "type": "cid", "from": ["author", "body.publicKey"] },
  "key": "root",
  "expires": "forbidden",
  "deleters": [],
  "body": {
    "type": "object",
    "fields": {
      "publicKey": { "type": "key", "role": ["encryption"] },
      "revoked": { "type": "string", "values": ["retired", "compromised"], "ratchet": true }
    },
    "required": ["publicKey"]
  }
}
```

- `publicKey`: an ML-KEM-1024 key ([05 §5](05-encoding.md#5-keys)). Clients refuse to encrypt to
  any other algorithm.
- `revoked`: don't encrypt to it. `compromised`: someone else may have its decapsulation key,
  and read what was sealed to it.
- The signer that holds the root makes it ([14 §6.2](14-signers.md#62-encryption-keys)). All the
  identity's devices share the decapsulation keys.

**Which to use:** an identity may have keys of several types at once. Of each type, its
**current** key is the one with the latest `published`, the default order:

```json query
{"where": {"author": <identity>, "kind": <encryption-key>}, "limit": 1, "accept": {"encryption": ["mlkem-1024-pub"]}}
```

- `accept` ([08 §7](08-queries.md#7-accept)) leaves out keys of types the sender doesn't
  support. This is its default.
- A sender that supports several types asks for each by itself.
- Of several relays' answers, the latest. Senders SHOULD ask a home of theirs
  ([13](13-homes.md)).
- If it's `revoked`, there is none of that type: MUST NOT encrypt to an older one.
- Senders MUST have fetched it within the last day, and MUST NOT seal to one they know isn't
  current.

**Changing it**, only when its decapsulation key may have leaked: publish a record for a new key
of the type, and revoke the old one as `compromised`.

**Moving to another algorithm:** publish a key of the new type, and leave the old one as it is.
Revoke it, as `retired`, when nobody should use its algorithm any more.

**Owners** MUST keep every old decapsulation key, as nothing else opens what was sealed to it,
but for those of identities made for one use ([Connection
identities](../kinds/connection-message.md#connection-identities)). What they encrypted for
themselves (§2.2) SHOULD be encrypted again, to the new key.

## 2. Sealing

Uses [HKDF](https://www.rfc-editor.org/rfc/rfc5869)-SHA256 and ChaCha20-Poly1305 ([RFC
8439](https://www.rfc-editor.org/rfc/rfc8439)).

```notation
type                      = varint(0xa000) = 80 c0 02

box(k, aad, m)            = type ‖ salt ‖ encrypt(ikm = k, salt, "ankh/v1/box", aad, m)
                            where salt = 24 random bytes

seal(ek, context, aad, m) = type ‖ c ‖ encrypt(ikm = ss, salt = "", context, aad, m)
                            where (ss, c) = ML-KEM-1024.Encaps(ek)

encrypt(ikm, salt, context, aad, m) = ChaCha20-Poly1305.Seal(key, nonce = 12 zero bytes, m, aad)
    where key = HKDF-SHA256(ikm, salt, info = UTF-8(context) ‖ 0x00 ‖ type, 32)
```

- `type`: the code of the cipher ([05 §4](05-encoding.md#4-algorithms)), so a ciphertext, which
  is written in base64url, starts with `gMAC`. It stands for all of the above but ML-KEM, which
  `ek`'s own type says. Another way of any of it is another type.
- `k`: 32 bytes. `aad`: authenticated, not carried. `Seal` returns ciphertext ‖ 16-byte tag.
- **The nonce never changes, so each key MUST encrypt one message only.** Every box MUST have a
  new `salt`, and everything sealed a new `Encaps`, even the same message again.
- `ek`: an encryption key (§1), which MUST pass the encapsulation key check of [FIPS
  203](https://csrc.nist.gov/pubs/fips/203/final), section 7.2. `c`: 1,568 bytes.
- `ss`: 32 bytes; the sealer keeps it for protocols that derive keys from it
  ([Encryption](../kinds/connection-message.md#encryption)).

**Well-formed:** a minimal varint of at most 9 bytes, then at least one byte. Of the type above,
at least 41 after it: a salt, a tag, and one byte. MUST NOT be of a type that
[05 §4](05-encoding.md#4-algorithms) lists for something else. Any type it doesn't list is
**unsupported**: the record it's in can be valid, but the ciphertext can't be opened.

**In a record**, the name of the key it's sealed to MUST be beside it. The type of the field
says where (§2.1, §2.2).

**Opening:**

1. Look up `key` among your decapsulation keys, old ones too. If you don't have it, or don't
   support `type`, say so, rather than that it's corrupt.
2. Split off `c`, decapsulate, derive the key the same way, and open the rest.

Decapsulation never fails by itself, so a wrong key fails at the tag. A reader MUST reject a
payload that is too short or whose tag fails, and MUST NOT use any of its plaintext.

| Context (ASCII) | Used for |
| --- | --- |
| `ankh/v1/sealed` | a `sealed` field (§2.1) |
| `ankh/v1/encrypted` | an `encrypted` field (§2.2) |

A kind that seals or derives keys in a way of its own MUST have a context of its own, as
connections and rooms do.

### 2.1 Sealed fields

A `sealed` field ([03 §5.20](03-definitions.md#520-sealed)) holds a signed record, sealed to one
identity:

```notation
seal(ek of to, "ankh/v1/sealed", aad, UTF-8(C(inner)) ‖ padding)

aad = UTF-8(C({"field": field, "key": key, "kind": kind, "to": to}))
```

- `inner`: a record signed by its author, of a kind with `readers` and `publish` `refuse`
  ([03 §3.9](03-definitions.md#39-publish)), so relays refuse it if a reader publishes it bare.
- `field`: the field's name. `kind`: that of the record the field is in, not of `inner`.
- `to`, `key`: what the fields that the type's `to` and `key` name hold.
- `padding`: spaces (`0x20`). SHOULD make the plaintext a power of two bytes, at least 1,024.

Sealing takes only a public key, so clients do it themselves, once a signer has signed `inner`.

**Opening**, by the signer of the identity in `to` ([14 §3.4](14-signers.md#34-decrypt)):

1. Open it with the decapsulation key that `key` names (§2), strip trailing spaces, and parse
   the rest, which MUST be the canonical form of a record.
2. Check that record: that it's well formed, its `id` correct, and it follows its kind; that its
   kind has `readers` and `publish` `refuse`; that its author isn't `did:null:null`; that `to`
   is one of its readers ([08 §12](08-queries.md#12-readers)); and if the type has `kind`, that
   its kind is the one that field holds.

If any step fails, it's `invalid`. Whoever uses `inner` then validates it
([02 §8](02-records.md#8-validation)).

### 2.2 Encrypted fields

An `encrypted` field ([03 §5.19](03-definitions.md#519-encrypted)) holds a value its record's
author keeps for themselves, sealed to a current encryption key of their own (§1):

```notation
seal(ek of author, "ankh/v1/encrypted", aad, UTF-8(C(value)) ‖ padding)

aad = UTF-8(C({"author": author, "field": field, "key": key, "kind": kind}))
```

- `author`, `kind`: the record's. `field`: the field's name. `key`: what the field that the
  type's `key` names holds. Several fields may share one, and then are all sealed to that key.
- `value`: of the type's `of`. `padding`: as a sealed field's (§2.1).

**Encrypting** takes only a public key, so clients do it themselves:

1. Get a current encryption key of the author's (§1). If there is none, stop.
2. Check the value ([03 §5.19](03-definitions.md#519-encrypted)), and seal it.
3. Put the ciphertext in the field, and the key's name where the type's `key` says.
4. Have a signer `sign` the record ([14 §3.3](14-signers.md#33-sign)).

**Opening**, by the author's signer ([14 §3.4](14-signers.md#34-decrypt)): with the
decapsulation key that `key` names (§2). Then strip trailing spaces, and parse the rest, which
MUST be canonical JSON.

**Editing.** Encrypt a changed value as above, and leave the ciphertext of any other field as it
is. But **if it's sealed to another key than the one the record names, open and encrypt again
every field that shares the name**.

It opens only in a field of that name, in a record of that kind, by that author. It isn't bound
to the rest of the record. Anyone can seal to a public key, so only the record's signature
proves who made it.

## 3. Encrypted files

A record names a file by URL ([Media and emoji](../kinds/media.md)), and whoever has the URL can
fetch it. An **encrypted file** opens with its **secret**, a key made for it alone, which the
record holds beside its URL:

```json message.body.media
{ "variant": "image", "url": "https://files.example.com/files/bafkrei…",
  "type": "image/webp", "cid": "bafkrei…", "size": 183412, "secret": "ugMAC…",
  "width": 1600, "height": 1200, "thumbhash": "1QcSHQRnh493V4dIh4eXh1h4kJUI" }
```

- `secret`: a ChaCha20-Poly1305 key, with its type ([05 §5](05-encoding.md#5-keys)). MUST be 32
  new random bytes for each file. The type stands for all of this section, so another way to
  encrypt files is another type.
- `cid`: of the encrypted bytes, those at `url`.
- `size`: of the file before it's encrypted, and exact. The rest describes that file too.

**Encrypting:**

1. Add zero bytes to the file up to `pad(size)` bytes, so its length doesn't tell which file it
   is:

   ```
   pad(size) = n rounded up to a multiple of 2^(e − s)
               where n = max(size, 1024)
                     e = floor(log2(n))
                     s = floor(log2(e)) + 1
   ```

2. Split that into chunks of 65,536 bytes, the last maybe shorter.
3. Encrypt each, in order, and join the results:

   ```notation
   ChaCha20-Poly1305.Seal(key, nonce, chunk, aad = "")
   nonce = the chunk's number, from 0, in 11 bytes, big-endian
           ‖ 0x01 for the last chunk, 0x00 for the others
   ```

Each chunk grows by a 16-byte tag, so the encrypted file has
`pad(size) + 16 × ceil(pad(size) / 65536)` bytes:

| `size` | `pad(size)` | Chunks | Encrypted |
| --- | --- | --- | --- |
| 0 | 1,024 | 1 | 1,040 |
| 183,412 | 184,320 | 3 | 184,368 |
| 524,288 | 524,288 | 8 | 524,416 |
| 31,457,281 | 31,981,568 | 488 | 31,989,376 |

**Opening:**

- Where [Media and emoji](../kinds/media.md) stops a reader at `size` bytes, this length takes
  its place. A file of any other length is wrong.
- MUST NOT use any of a chunk that doesn't open. Drop what's past `size`.
- **Part of a file:** chunk `i` starts at byte `65,552 × i`, so a player can fetch and open only
  the chunks it needs.
- A `secret` of a type the reader doesn't support doesn't make the record invalid.

**Clients:**

- MUST encrypt a file again, under a new secret, to send it on in another record, or its server
  sees that both name the same one.
- SHOULD upload it as `application/octet-stream`, and not tell the server its name, type or
  secret.
- MUST go by the record's `type`, not the server's, and MUST NOT open a decrypted file as a page
  of their own origin, where a web client's `blob:` URLs are: it could act as the client.

**Whoever can read the record can open the file.** Kinds whose records are public SHOULD NOT
have a `secret` ([Media and emoji](../kinds/media.md#in-a-definition)).

**What it doesn't hide** from the server: about how big the file is, when it's uploaded and
fetched, and from which network addresses.

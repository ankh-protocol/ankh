# 06 Encryption

What relays and file servers can't read. An identity publishes an
**encryption key**, and others seal to it what only that identity can open. A
record can hold a **sealed field**, for one reader, or an **encrypted field**,
for its own author. An **encrypted file** opens with a secret in a record.

```diagram encryption
sender ── sealed record ──▶ relay ── sealed record ──▶ reader ── opens it ──▶ record
```

## 1. Encryption keys

One of the protocol's own kinds
([03 §9](03-definitions.md#9-the-protocols-own-kinds)), `encryption-key`,
addressable, with one record per key, signed by the root
([03 §3.11](03-definitions.md#311-key)). Its slot is the key's name
([01 §4](01-keys.md#4-key-records)), by which records say what they're sealed
to (§2), as a key record's is for signing keys.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<encryption-key>",
  "slot": "bafkreid7…",
  "published": "2026-12-01T09:00:00.000Z",
  "updated": "2026-12-01T09:00:00.000Z",
  "body": {
    "publicKey": "ujCQ…"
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

- `publicKey`: an ML-KEM-768 key ([05 §5](05-encoding.md#5-keys)).
  Clients refuse to encrypt to any other algorithm.
- **Only the root signs one.** Whoever could publish one could read whatever is
  encrypted to the identity from then on, so a stolen signing key can neither
  replace it nor revoke it. The signer that holds the root makes it
  ([13 §6.2](13-signers.md#62-encryption-keys)), never a client.
- `revoked`: don't encrypt to it. `compromised`: someone else may have its
  decapsulation key, and read what was sealed to it.
- All the identity's devices share the decapsulation keys
  ([to do](../docs/todo.md#messages)).

**Which to use:** an identity may have keys of several types
([05 §4](05-encoding.md#4-algorithms)) at once, so that who knows only an older
one can still encrypt to it. Of each type, its **current** key is the one with
the latest `published`, the default order:

```json query
{"where": {"author": <identity>, "kind": <encryption-key>}, "limit": 1, "accept": {"encryption": ["mlkem-768-pub"]}}
```

- `accept` ([08 §7](08-queries.md#7-accept)) leaves out keys of types the sender
  doesn't support, so a newer one never hides the one it can use. This is its
  default.
- A sender that supports several types asks for each by itself, and uses the
  current key of the type it trusts most, whichever was published last.
- Not the latest `updated`: revoking an old key doesn't make it current.
- Of several relays' answers, the latest. Senders SHOULD ask a home of theirs
  ([11](11-homes.md)), as another relay may not have it.
- If it's `revoked`, there is none of that type: MUST NOT encrypt to an older
  one. That's also why these records can't be deleted or expire.

**Changing it.** Only when its decapsulation key may have leaked: publish a
record for a new key of the type, and revoke the old one as `compromised`.

**Moving to another algorithm.** Publish a key of the new type, and leave the old
one as it is: senders that support the new type use it, and the rest go on as
before. Revoke the old one, as `retired`, when nobody should use its algorithm
any more, such as when it's broken.

- **Senders** seal to a current key, fetched within the last day, never to
  one they know isn't current.
- **Owners** MUST keep every old decapsulation key: it still opens what was
  sealed to it, and nothing else does. Records name their key (§2), so there's
  no guessing which one opens what. Only the keys of identities made for one
  use, as a channel's are
  ([Connection identities](../kinds/channel-message.md#connection-identities)),
  needn't outlive it.
- What the owner encrypted for themselves (§2.2) SHOULD be encrypted again, to
  the new key. A query finds what still names the old one, if the field is
  indexed.
- **A leak can't be undone.** Whoever has a leaked key opens everything sealed
  to it that they have or can get, however old.

## 2. Sealing

Uses [HKDF](https://www.rfc-editor.org/rfc/rfc5869)-SHA256 and
ChaCha20-Poly1305 ([RFC 8439](https://www.rfc-editor.org/rfc/rfc8439)).

```notation
type                      = varint(0xa000) = 80 c0 02

box(k, aad, m)            = type ‖ salt ‖ encrypt(ikm = k, salt, "ankh/v1/box", aad, m)
                            where salt = 24 random bytes

seal(ek, context, aad, m) = type ‖ c ‖ encrypt(ikm = ss, salt = "", context, aad, m)
                            where (ss, c) = ML-KEM-768.Encaps(ek)

encrypt(ikm, salt, context, aad, m) = ChaCha20-Poly1305.Seal(key, nonce = 12 zero bytes, m, aad)
    where key = HKDF-SHA256(ikm, salt, info = UTF-8(context) ‖ 0x00 ‖ type, 32)
```

- **Every ciphertext starts with its `type`**, the code of its cipher
  ([05 §4](05-encoding.md#4-algorithms)), so in base64url with `gMAC`. The type
  stands for all of the above but ML-KEM, which `ek`'s own type says: the
  cipher, its nonce, and how its key is made. Another way of any of it is
  another type.
- `type` is in what makes the key too, so a ciphertext said to be of another
  type doesn't open, and no key is used with two ciphers.
- `k`: 32 bytes. `aad`: authenticated, not carried. `Seal` returns
  ciphertext ‖ 16-byte tag.
- **The nonce never changes, so each key MUST encrypt one message only.**
  Every box MUST have a new `salt`, and everything sealed a new `Encaps`, even
  the same message again.
- `ek`: an encryption key (§1), which MUST pass the encapsulation key check
  of [FIPS 203](https://csrc.nist.gov/pubs/fips/203/final), section 7.2. `c`: 1,088 bytes.
- `ss`: 32 bytes; the sealer keeps it for protocols that derive keys from it
  ([Encryption](../kinds/channel-message.md#encryption)).
- `context` separates uses ([05 §6](05-encoding.md#6-signatures)).
- Encoded as base64url ([05 §3](05-encoding.md#3-binary-values)).

**Well-formed:** a minimal varint of at most 9 bytes, then at least one byte. Of
the type above, at least 41 after it: a salt, a tag, and one byte. MUST NOT be of
a type that [05 §4](05-encoding.md#4-algorithms) lists for something else. Any
type it doesn't list is **unsupported**: such a ciphertext can't be opened, but
the record it's in can be valid, and be kept. Whoever would open it says that they
can't yet, rather than that it's corrupt.

**In a record:**

- What's sealed MUST have the key it's sealed to named beside it (§1). The type
  of a `sealed` or `encrypted` field says where (§2.1, §2.2).
- `aad` covers that name and whose key it is, so nobody can change either
  without opening failing.

**Opening:** keep each decapsulation key by its public key's name (§1). Then:

1. Look up `key` among yours, old ones too (§1). If you don't have it, you
   can't open this: say so, rather than that it's corrupt.
2. Read `type`. If you don't support it, stop, as above.
3. Split off `c` (1,088 bytes), decapsulate, derive the key the same way, and
   open the rest.

Decapsulation never fails by itself, so a wrong key fails at the tag. A
reader MUST reject a payload that is too short or whose tag fails, and MUST
NOT use any of its plaintext.

| Context (ASCII) | Used for |
| --- | --- |
| `ankh/v1/sealed` | a `sealed` field (§2.1) |
| `ankh/v1/encrypted` | an `encrypted` field (§2.2) |

A kind that seals in a way of its own has a context of its own, as channels
do ([Encryption](../kinds/channel-message.md#encryption)), and so does one that
derives keys from a secret, as rooms do ([The secret](../kinds/room.md#the-secret)).

### 2.1 Sealed fields

A `sealed` field ([03 §5.20](03-definitions.md#520-sealed)) holds a signed record,
sealed to one identity:

```notation
seal(ek of to, "ankh/v1/sealed", aad, UTF-8(C(inner)) ‖ padding)

aad = UTF-8(C({"field": field, "key": key, "kind": kind, "to": to}))
```

- `inner`: a record signed by its author, of a kind with `readers` and
  `publish` `refuse` ([03 §3.9](03-definitions.md#39-publish)), such as a
  [Room](../kinds/room.md). So relays refuse it if a reader
  publishes it bare.
- `field`: the field's name. `kind`: that of the record the field is in, not
  of `inner`.
- `to`, `key`: what the fields that the type's `to` and `key` name hold: whom
  it's to, and their encryption key it's sealed to.
- `C`: the canonical form ([05 §1](05-encoding.md#1-json-and-canonical-form)).
- `padding`: spaces (`0x20`). SHOULD make the plaintext a power of two bytes,
  at least 1,024, so its length tells little.

Sealing takes only a public key, so clients do it themselves, once a signer
has signed `inner`.

**Opening**, by the signer of the identity in `to`
([13 §3.4](13-signers.md#34-decrypt)):

1. Open it with the decapsulation key that `key` names (§2), strip trailing
   spaces, and parse the rest, which MUST be the canonical form of a record.
2. Check that record: that it's well formed, its `id` correct, and it follows
   its kind; that its kind has `readers` and `publish` `refuse`; that its
   author isn't `did:null:null`; that `to` is one of its readers
   ([08 §12](08-queries.md#12-readers)); and if the type has `kind`, that its
   kind is the one that field holds.

If any step fails, it's `invalid`. Whoever uses `inner` then validates it
([02 §8](02-records.md#8-validation)), fetching its author's key record as for
any record.

### 2.2 Encrypted fields

An `encrypted` field ([03 §5.19](03-definitions.md#519-encrypted)) holds a value its
record's author keeps for themselves, sealed to a current encryption key
of their own (§1):

```notation
seal(ek of author, "ankh/v1/encrypted", aad, UTF-8(C(value)) ‖ padding)

aad = UTF-8(C({"author": author, "field": field, "key": key, "kind": kind}))
```

- `author`, `kind`: the record's. `field`: the field's name. `key`: what the
  field that the type's `key` names holds. Several may share one, and then are
  all sealed to that key.
- `value`: of the type's `of`. `padding`: as a sealed field's (§2.1).

**Encrypting.** It takes only a public key, so clients do it themselves:

1. Get a current encryption key of the author's (§1). If there is none, stop.
2. Check the value ([03 §5.19](03-definitions.md#519-encrypted)), and seal it.
3. Put the ciphertext in the field, and the key's name where the type's `key`
   says.
4. Have a signer `sign` the record ([13 §3.3](13-signers.md#33-sign)).

**Opening.** The author's signer does it
([13 §3.4](13-signers.md#34-decrypt)): with the decapsulation key that `key`
names (§2), then strip trailing spaces, and parse the rest, which MUST be
canonical JSON ([05 §1](05-encoding.md#1-json-and-canonical-form)).

**Editing.** Encrypt a changed value as above, and leave the ciphertext of any
other field as it is, without opening it. But **if it's sealed to another key
than the one the record names, as when that is no longer current, open and
encrypt again every field that shares the name**, since it can name only one key.

- **It opens only in a field of that name, in a record of that kind, by that
  author.** Moved anywhere else, or said to be from elsewhere, it doesn't
  open, so there is nothing to compare.
- It isn't bound to the rest of the record, which the signature covers. So
  other fields can be edited without opening it, and the author can move it
  among their own records of the kind.
- Anyone can seal to a public key, so opening doesn't prove who made it. The
  record's signature does.

## 3. Encrypted files

A record names a file by URL ([Media and emoji](../kinds/media.md)), and whoever
has the URL can fetch it. An **encrypted file** is one they can't read. It
opens with its **secret**, a key made for it alone, which the record holds
beside its URL:

```json message.body.media
{ "variant": "image", "url": "https://files.example.com/files/bafkrei…",
  "type": "image/webp", "cid": "bafkrei…", "size": 183412, "secret": "ugMAC…",
  "width": 1600, "height": 1200, "thumbhash": "1QcSHQRnh493V4dIh4eXh1h4kJUI" }
```

- `secret`: a ChaCha20-Poly1305 key, with its type
  ([05 §5](05-encoding.md#5-keys)). The file's bytes don't repeat the type, so
  its server isn't told that it's one of Ankh's. MUST be 32 new random bytes for each
  file. The type stands for all of this section, so another way to encrypt
  files is another type.
- `cid`: of the encrypted bytes, those at `url`. So servers keep, find and
  check the file as any other.
- `size`: of the file before it's encrypted, and exact. The rest describes
  that file too.

**Encrypting:**

1. Add zero bytes to the file up to `pad(size)` bytes, so its length doesn't
   tell which file it is:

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

- Where [Media and emoji](../kinds/media.md) stops a reader at `size` bytes,
  this length takes its place. A file of any other length is wrong.
- MUST NOT use any of a chunk that doesn't open. Drop what's past `size`.
- **Part of a file:** chunk `i` starts at byte `65,552 × i`, so a player can
  fetch and open only the chunks it needs, once they have arrived whole.
- A `secret` of a type the reader doesn't support doesn't make the record
  invalid. The file can't be opened: say so, and still show what the record
  says of it.

**Clients:**

- MUST encrypt a file again, under a new secret, to send it on in another
  record. Else its server sees that both name the same one, and a secret
  outlives the record it was for.
- SHOULD upload it as `application/octet-stream`, and not tell the server its
  name, type or secret.
- MUST NOT give its URL an extension ([15 §2.1](15-files.md#21-extensions)) that
  says what's in it. `.bin` says nothing.
- MUST go by the record's `type`, not the server's, and MUST NOT open a
  decrypted file as a page of their own origin, where a web client's
  `blob:` URLs are: it could act as the client.

**Whoever can read the record can open the file:**

| The record | Who that is |
| --- | --- |
| In a wrap ([Wrap](../kinds/wrap.md)), or an `encrypted` field (§2.2) | its readers, or its author |
| In a room ([Room](../kinds/room.md)) | its members, and whoever they give its secret |
| In a space ([12](12-spaces.md)) | its members, those who were when they read it, and its relays |
| Public | everyone |

- Clients SHOULD encrypt files in spaces, where only the record is kept from
  others.
- In a public record, it keeps the file only from a server that hasn't seen the
  record. Clients MUST NOT show the file as private for having a `secret`.

**What it doesn't hide:** from the server, about how big the file is, when,
and from which network addresses it's uploaded and fetched. All readers of a
message fetch the same file, so the server may learn that they are in one
conversation, which their relays don't.

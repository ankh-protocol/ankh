# 06 Encryption

**TL;DR:** X-Wing, which is ML-KEM-768 with X25519: opening what it seals
takes breaking both. An identity publishes an encryption key, which it changes
only if it leaks, and never throws away. `seal` encrypts to it, `box` encrypts
under a shared key. Whatever is sealed in a record names its key. A **sealed
field** holds a signed record for someone, an **encrypted field** a value for
the record's own author. A **wrap** is a record by nobody with a sealed field,
so relays don't learn who sent what's in it. An **encrypted file** is on any
server, and opens with a secret that the record naming it holds.

> **Status:** sealing (§2) is used by channels
> ([09 §4](09-channels.md#4-encryption)), remote signers and wraps (§3), which
> carry private messages (§4). Groups:
> [to do](../docs/todo.md#messages).

## 1. Encryption keys

Addressable kind `encryption-key`
([04 §7](04-records.md#7-kinds-this-specification-defines)), one record per
key. Its slot is the key's name ([03 §1](03-keys.md#1-the-key-record)), by which
records say what they're sealed to (§2), as a key record's is for signing
keys.

```json
{
  "kind": "<encryption-key>",
  "published": "2026-12-01T09:00:00.000Z",
  "slot": "bafkreid7…",
  "body": {
    "publicKey": "ujiQ…",
    "name": "My key"
  },
  …
}
```

```json
{
  "name": "encryption-key",
  "storage": "addressable",
  "slot": { "type": "cid", "from": ["author", "body.publicKey"] },
  "confirm": true,
  "expires": "forbidden",
  "deleters": [],
  "body": {
    "type": "object",
    "fields": {
      "publicKey": { "type": "key", "role": ["encryption"] },
      "name": { "type": "string" },
      "revoked": { "type": "string", "values": ["retired", "compromised"], "ratchet": true }
    },
    "required": ["publicKey"]
  }
}
```

- `publicKey`: an X-Wing key ([01 §5](01-encoding.md#5-keys)).
  Clients refuse to encrypt to any other algorithm.
- `name`: a label.
- `confirm`: signers ask every time ([07 §2.3](07-signers.md#23-sign)). A client
  that could publish one could read whatever is encrypted to the identity from
  then on.
- `revoked`: don't encrypt to it. `compromised`: someone else may have its
  decapsulation key, and read what was sealed to it.
- All the identity's devices share the decapsulation keys
  ([to do](../docs/todo.md#messages)).

**Which to use:** an identity's **current** key is the one with the latest
`published`, the default order:

```json
{"where": {"author": <identity>, "kind": <encryption-key>}, "limit": 1}
```

- Not the latest `updated`: naming or revoking an old key doesn't make it
  current.
- Of several relays' answers, the latest. Senders SHOULD ask a home of theirs
  ([14](14-homes.md)), as another relay may not have it.
- If it's `revoked`, or of an unsupported algorithm, there is none: MUST NOT
  encrypt to an older one. That's also why these records can't be deleted or
  expire.

**Changing it.** Only when a decapsulation key may have leaked, or to move to
another algorithm. Publish a record for a new key, and revoke the old one, as
`compromised` if it may have leaked.

- **Senders** seal to the current key, fetched within the last day, never to
  one they know isn't current.
- **Owners** MUST keep every old decapsulation key: it still opens what was
  sealed to it, and nothing else does. Records name their key (§2), so there's
  no guessing which one opens what. Only the keys of a channel's identities
  ([09 §1](09-channels.md#1-connection-identities)) needn't outlive it.
- What the owner encrypted for themselves (§2.2) SHOULD be encrypted again, to
  the new key. A query finds what still names the old one, if the field is
  indexed.
- **A leak can't be undone.** Whoever has a leaked key opens everything sealed
  to it that they have or can get, however old.

## 2. Sealing

Uses [HKDF](https://www.rfc-editor.org/rfc/rfc5869)-SHA256 and
XChaCha20-Poly1305
([draft-irtf-cfrg-xchacha](https://datatracker.ietf.org/doc/html/draft-irtf-cfrg-xchacha-03)).

```
box(k, aad, m)           = n ‖ XChaCha20-Poly1305.Seal(k, n, m, aad)
                           where n = 24 random bytes

seal(ek, context, aad, m) = c ‖ box(HKDF-SHA256(ikm = ss, salt = "", info = UTF-8(context), 32), aad, m)
                           where (ss, c) = X-Wing.Encapsulate(ek)
```

- `k`: 32 bytes. `aad`: authenticated, not carried. `Seal` returns
  ciphertext ‖ 16-byte tag.
- `ek`: an encryption key (§1). `c`: 1,120 bytes.
- `ss`: 32 bytes; the sealer keeps it for protocols that derive keys from it
  ([09 §4](09-channels.md#4-encryption)).
- `context` separates uses ([01 §6](01-encoding.md#6-signatures)).
- Encoded as base64url ([01 §3](01-encoding.md#3-binary-values)).

**In a record:**

- What's sealed MUST have the key it's sealed to named beside it (§1). The type
  of a `sealed` or `encrypted` field says where (§2.1, §2.2).
- `aad` covers that name and whose key it is, so nobody can change either
  without opening failing.

**Opening:** keep each decapsulation key by its public key's name (§1). Then:

1. Look up `key` among yours, old ones too (§1). If you don't have it, you
   can't open this: say so, rather than that it's corrupt.
2. Split off `c` (1,120 bytes), decapsulate, derive `k` the same way, and
   open the box.

Decapsulation never fails by itself, so a wrong key fails at the tag. A
reader MUST reject a payload that is too short or whose tag fails, and MUST
NOT use any of its plaintext.

| Context (ASCII) | Used for |
| --- | --- |
| `ankh/v1/channel` | each side's first message on a channel ([09 §4](09-channels.md#4-encryption)) |
| `ankh/v1/sealed` | a `sealed` field (§2.1) |
| `ankh/v1/encrypted` | an `encrypted` field (§2.2) |

### 2.1 Sealed fields

A `sealed` field ([04 §3.3](04-records.md#33-types)) holds a signed record,
sealed to one identity:

```
seal(ek of to, "ankh/v1/sealed", aad, UTF-8(C(inner)) ‖ padding)

aad = UTF-8(C({"field": field, "key": key, "kind": kind, "to": to}))
```

- `inner`: a record signed by its author, of a kind with `readers` and
  `publish` `refuse` ([04 §3.2](04-records.md#32-definitions)), such as a
  message (§4). So relays refuse it if a reader publishes it bare.
- `field`: the field's name. `kind`: that of the record the field is in, not
  of `inner`.
- `to`, `key`: what the fields that the type's `to` and `key` name hold: whom
  it's to, and their encryption key it's sealed to.
- `C`: the canonical form ([01 §1](01-encoding.md#1-json-and-canonical-form)).
- `padding`: spaces (`0x20`). SHOULD make the plaintext a power of two bytes,
  at least 1,024, so its length tells little.

Sealing takes only a public key, so clients do it themselves, once a signer
has signed `inner`.

**Opening**, by the signer of the identity in `to`
([07 §2.6](07-signers.md#26-decrypt)):

1. Open it with the decapsulation key that `key` names (§2), strip trailing
   spaces, and parse the rest, which MUST be the canonical form of a record.
2. Check that record: that it's well formed, its `id` correct, and it follows
   its kind; that its kind has `readers` and `publish` `refuse`; that its
   author isn't `did:null:null`; that `to` is one of its readers
   ([05 §2.8](05-relays.md#28-readers)); and if the type has `kind`, that its
   kind is the one that field holds.

If any step fails, it's `invalid`. Whoever uses `inner` then validates it
([04 §2](04-records.md#2-validation)), fetching its author's key record as for
any record.

### 2.2 Encrypted fields

An `encrypted` field ([04 §3.3](04-records.md#33-types)) holds a value its
record's author keeps for themselves, sealed to their own current encryption
key (§1):

```
seal(ek of author, "ankh/v1/encrypted", aad, UTF-8(C(value)) ‖ padding)

aad = UTF-8(C({"author": author, "field": field, "key": key, "kind": kind}))
```

- `author`, `kind`: the record's. `field`: the field's name. `key`: what the
  field that the type's `key` names holds. Several may share one, and then are
  all sealed to that key.
- `value`: of the type's `of`. `padding`: as a sealed field's (§2.1).

Clients seal it before a signer signs the record, as it takes only a public
key. The author's signer opens it ([07 §2.6](07-signers.md#26-decrypt)): with
the decapsulation key that `key` names (§2), then strip trailing spaces, and
parse the rest, which MUST be canonical JSON
([01 §1](01-encoding.md#1-json-and-canonical-form)).

- **It opens only in a field of that name, in a record of that kind, by that
  author.** Moved anywhere else, or said to be from elsewhere, it doesn't
  open, so there is nothing to compare.
- It isn't bound to the rest of the record, which the signature covers. So
  other fields can be edited without opening it, and the author can move it
  among their own records of the kind.
- Anyone can seal to a public key, so opening doesn't prove who made it. The
  record's signature does.

## 3. Wraps

A **wrap** carries one record, sealed to one reader (§2.1). It is by nobody
([04 §1.4](04-records.md#14-records-by-nobody)), so relays see whom it's for
and the kind of record in it, not who sent it or what it says:

```json
{
  "id": "bafkreih4…",
  "author": "did:null:null",
  "key": null,
  "kind": "<wrap>",
  "published": "2026-12-20T09:41:07.000Z",
  "body": {
    "to": "did:key:uoCQ1CJy…dKsw",
    "kind": "<message>",
    "key": "bafkreid7…",
    "ciphertext": "…"
  },
  "sig": null
}
```

```json
{
  "name": "wrap",
  "storage": "regular",
  "author": "null",
  "space": "forbidden",
  "deleters": ["body.to"],
  "readers": ["body.to"],
  "body": {
    "type": "object",
    "fields": {
      "to": { "type": "identity", "index": ["exact"] },
      "kind": { "type": "cid", "index": ["exact"] },
      "key": { "type": "cid", "index": ["exact"] },
      "ciphertext": { "type": "sealed", "to": "body.to", "key": "body.key", "kind": "body.kind" }
    },
    "required": ["to", "kind", "key", "ciphertext"]
  }
}
```

- `kind`: that of the record inside, so a reader can fetch only wraps it
  understands: `{"kind": <wrap>, "body.kind": <message>}`. Relays see it too,
  so a kind meant for wraps SHOULD be broad, and say what's particular in its
  body.
- `published` SHOULD be when it's made, less a random 0 to 48 hours, so it
  doesn't date the record inside. Readers fetching what's new look back 48
  hours further.
- No `expires`, unless the record inside has one; then the same.
- Relays serve it only to `to` ([05 §2.8](05-relays.md#28-readers)), and
  take it from any authenticated request
  ([05 §2.1](05-relays.md#21-publishing-records)). Send it authenticated as
  an identity made for the relay ([05 §4.2](05-relays.md#42-identities-for-one-relay)),
  not your own.

It is one kind with a sealed field, for general use. Another could, say, not
name the kind inside, or always expire. Signers open it just the same.

**Sending.** Have a signer sign the record, then make one wrap for each of its
readers, its author among them if `readers` lists `author`, so their other
devices get it, each sealed alone to that identity's current encryption key
(§1). Publish each to its reader's homes
([14 §3](14-homes.md#3-publishing)).

**Reading.** Have the signer decrypt it
([07 §2.6](07-signers.md#26-decrypt)), and validate the record inside. If
either fails, ignore the wrap, but you may say that the key is missing. Two
wraps of the same record are one.

Relays can't see who signed the record inside, so they take wraps of one from a
compromised key. The reader is the one to freeze it: one they didn't have
before SHOULD be shown as unverified
([03 §5](03-keys.md#5-what-relays-and-clients-do)). It may be an old message, on
a new device, or a thief's.

**Deleting.** Only `to` may delete a wrap ([04 §6](04-records.md#6-deletion)),
which takes it off relays once read, or all of theirs at once
([04 §6.1](04-records.md#61-deleting-everything)). As `published` is up to 48
hours early, deleting all of theirs also stops some wraps sent in the 48 hours
after. A deletion of one is signed and public: it shows that `to` deleted that
id, not that it was a wrap. The sender can't take one back.

**What a wrap doesn't hide:**

- Who receives, when, what kind of record, and about how much; which of their
  keys it's sealed to; and from which identity and network address the wrap
  was sent.
- The record inside is signed: a reader can show anyone that its author wrote it.
- A decapsulation key, once leaked, opens every wrap sealed to it (§1).

Each wrap is sealed alone, so readers learn of each other only from the
record inside.
A short message, wrapped, is about 4.7 KB
([Sizes](../docs/rationale.md#sizes)).

## 4. Messages

A **message** is private, to 1–64 people, and carried only in wraps (§3).
Its conversation is its author and `to`, as a set; `parent` is the URI of the
message it answers, `ankh:<author>/<id>`
([04 §4.3](04-records.md#43-references-to-records)).

```json
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<message>",
  "published": "2026-12-20T11:02:44.519Z",
  "body": {
    "to": ["did:key:uoCQ1CJy…dKsw"],
    "content": "Lunch?"
  },
  …
}
```

```json
{
  "name": "message",
  "storage": "regular",
  "publish": "refuse",
  "space": "forbidden",
  "readers": ["author", "body.to"],
  "types": {
    "image": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 524288 },
        "secret": { "type": "key", "role": ["file"] },
        "width": { "type": "integer", "min": 1 },
        "height": { "type": "integer", "min": 1 },
        "thumbhash": { "type": "base64url", "min": 23, "max": 48 },
        "alt": { "type": "string", "max": 4000 },
        "full": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "secret": { "type": "key", "role": ["file"] },
            "width": { "type": "integer", "min": 1 },
            "height": { "type": "integer", "min": 1 }
          },
          "required": ["url", "type", "cid", "size", "secret", "width", "height"]
        }
      },
      "required": ["url", "type", "cid", "size", "secret", "width", "height", "thumbhash"]
    },
    "media": {
      "type": "union",
      "tag": "variant",
      "variants": {
        "image": { "type": "ref", "to": "image" },
        "video": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "video/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "secret": { "type": "key", "role": ["file"] },
            "width": { "type": "integer", "min": 1 },
            "height": { "type": "integer", "min": 1 },
            "durationMs": { "type": "integer", "min": 1 },
            "poster": { "type": "ref", "to": "image" },
            "alt": { "type": "string", "max": 4000 },
            "renditions": {
              "type": "array",
              "of": {
                "type": "object",
                "fields": {
                  "url": { "type": "url", "max": 2048 },
                  "type": { "type": "string", "max": 64, "pattern": "video/[a-z0-9.+\\-]+" },
                  "cid": { "type": "cid" },
                  "size": { "type": "integer", "min": 1 },
                  "secret": { "type": "key", "role": ["file"] },
                  "width": { "type": "integer", "min": 1 },
                  "height": { "type": "integer", "min": 1 }
                },
                "required": ["url", "type", "cid", "size", "secret", "width", "height"]
              },
              "min": 1,
              "max": 8
            },
            "captions": {
              "type": "array",
              "of": {
                "type": "object",
                "fields": {
                  "language": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*" },
                  "url": { "type": "url", "max": 2048 },
                  "type": { "type": "string", "max": 64, "pattern": "text/[a-z0-9.+\\-]+" },
                  "cid": { "type": "cid" },
                  "size": { "type": "integer", "min": 1, "max": 524288 },
                  "secret": { "type": "key", "role": ["file"] }
                },
                "required": ["language", "url", "type", "cid", "size", "secret"]
              },
              "min": 1,
              "max": 32
            },
            "loop": { "type": "boolean" }
          },
          "required": ["url", "type", "cid", "size", "secret", "width", "height", "durationMs", "poster"]
        },
        "audio": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "audio/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "secret": { "type": "key", "role": ["file"] },
            "durationMs": { "type": "integer", "min": 1 },
            "alt": { "type": "string", "max": 4000 },
            "captions": {
              "type": "array",
              "of": {
                "type": "object",
                "fields": {
                  "language": { "type": "string", "max": 35, "pattern": "[a-zA-Z]{2,8}(-[a-zA-Z0-9]+)*" },
                  "url": { "type": "url", "max": 2048 },
                  "type": { "type": "string", "max": 64, "pattern": "text/[a-z0-9.+\\-]+" },
                  "cid": { "type": "cid" },
                  "size": { "type": "integer", "min": 1, "max": 524288 },
                  "secret": { "type": "key", "role": ["file"] }
                },
                "required": ["language", "url", "type", "cid", "size", "secret"]
              },
              "min": 1,
              "max": 32
            }
          },
          "required": ["url", "type", "cid", "size", "secret", "durationMs"]
        },
        "file": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 255, "pattern": "[a-z0-9!#$&^_.+\\-]+/[a-z0-9!#$&^_.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 0 },
            "secret": { "type": "key", "role": ["file"] },
            "name": { "type": "string", "min": 1, "max": 255 },
            "alt": { "type": "string", "max": 4000 }
          },
          "required": ["url", "type", "cid", "size", "secret", "name"]
        }
      }
    },
    "emoji": {
      "type": "object",
      "fields": {
        "url": { "type": "url", "max": 2048 },
        "type": { "type": "string", "max": 64, "pattern": "image/[a-z0-9.+\\-]+" },
        "cid": { "type": "cid" },
        "size": { "type": "integer", "min": 1, "max": 131072 },
        "secret": { "type": "key", "role": ["file"] },
        "width": { "type": "integer", "min": 1 },
        "height": { "type": "integer", "min": 1 },
        "name": { "type": "string", "min": 1, "max": 64, "pattern": "[\\p{L}\\p{M}\\p{N}_\\-]+" }
      },
      "required": ["url", "type", "cid", "size", "secret", "width", "height", "name"]
    },
    "facet": {
      "type": "object",
      "fields": {
        "start": { "type": "integer", "max": 100000 },
        "end": { "type": "integer", "min": 1, "max": 100000 },
        "styles": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "min": 1, "max": 8, "unique": true },
        "feature": {
          "type": "union",
          "tag": "variant",
          "variants": {
            "link": { "type": "object", "fields": { "uri": { "type": "url", "max": 2048 } }, "required": ["uri"] },
            "emoji": { "type": "object", "fields": { "cid": { "type": "cid" } }, "required": ["cid"] }
          },
          "closed": false
        }
      },
      "required": ["start", "end"],
      "requiredAny": [["styles", "feature"]]
    }
  },
  "body": {
    "type": "object",
    "fields": {
      "to": { "type": "array", "of": { "type": "identity" }, "min": 1, "max": 64, "unique": true, "index": ["exact"] },
      "content": { "type": "string", "max": 100000 },
      "parent": { "type": "url", "max": 2048 },
      "media": { "type": "array", "of": { "type": "ref", "to": "media" }, "max": 20 },
      "refs": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "uri": { "type": "url", "max": 2048 },
            "id": { "type": "id" },
            "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 4, "unique": true },
            "protocol": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" },
            "title": { "type": "string", "min": 1, "max": 256 },
            "summary": { "type": "string", "max": 1000 },
            "image": { "type": "ref", "to": "image" }
          },
          "required": ["uri"]
        },
        "max": 64
      },
      "emojis": { "type": "array", "of": { "type": "ref", "to": "emoji" }, "max": 32 },
      "facets": { "type": "array", "of": { "type": "ref", "to": "facet" }, "max": 256 }
    },
    "required": ["to", "content"]
  }
}
```

- Media and custom emoji are as in posts ([08 §3](08-conventions.md#3-media)),
  but every file is encrypted (§5): one without a `secret` makes the message
  invalid. So a custom emoji's server doesn't see which one was sent.
- `facets` mark links, custom emoji and styles in `content`
  ([08 §8](08-conventions.md#8-facets)).
- `refs` has links' previews, each `image` encrypted too, so a reader's client
  needn't tell a page's server of it
  ([08 §4.1](08-conventions.md#41-previews)).
- No edits or deletions yet
  ([to do](../docs/todo.md#messages)).

## 5. Encrypted files

A record names a file by URL ([08 §3](08-conventions.md#3-media)), and whoever
has the URL can fetch it. An **encrypted file** is one they can't read. It
opens with its **secret**, a key made for it alone, which the record holds
beside its URL:

```json
{ "variant": "image", "url": "https://blossom.example/7be1…",
  "type": "image/webp", "cid": "bafkrei…", "size": 183412, "secret": "ugMAC…",
  "width": 1600, "height": 1200, "thumbhash": "1QcSHQRnh493V4dIh4eXh1h4kJUI" }
```

- `secret`: a ChaCha20-Poly1305 key, with its type
  ([01 §5](01-encoding.md#5-keys)). MUST be 32 new random bytes for each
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

   ```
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

- Where [08 §3](08-conventions.md#3-media) stops a reader at `size` bytes,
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
- MUST go by the record's `type`, not the server's, and MUST NOT open a
  decrypted file as a page of their own origin, where a web client's
  `blob:` URLs are: it could act as the client.

**Whoever can read the record can open the file:**

| The record | Who that is |
| --- | --- |
| In a wrap (§3), or an `encrypted` field (§2.2) | its readers, or its author |
| In a space ([10](10-spaces.md)) | its members, those who were when they read it, and its relays |
| Public | everyone |

- Clients SHOULD encrypt files in spaces, where only the record is kept from
  others.
- In a public record, it keeps the file only from a server that hasn't seen the
  record. Clients MUST NOT show the file as private for having a `secret`.

**What it doesn't hide:** from the server, about how big the file is, when,
and from which network addresses it's uploaded and fetched. All readers of a
message fetch the same file, so the server may learn that they are in one
conversation, which their wraps don't show.

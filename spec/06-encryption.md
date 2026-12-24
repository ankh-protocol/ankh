# 06 Encryption

**TL;DR:** X-Wing, which is ML-KEM-768 with X25519: opening what it seals
takes breaking both. An identity publishes encryption keys, and others use
the latest; `seal` encrypts to it, `box` encrypts under a shared key. A
record with something sealed says which key in `key`. A **sealed field**
holds a signed record that one identity can open. A **wrap** is a record by
nobody with such a field, so relays don't learn who sent what's in it. A **private box** is a field only its record's author can open.

> **Status:** sealing (§2) is used by channels
> ([09 §4](09-channels.md#4-encryption)), remote signers and wraps (§3), which
> carry private messages (§4). Groups:
> [to do](../docs/todo.md#direct-messages-and-giftwraps).

## 1. Encryption keys

Addressable kind `encryption-key`
([04 §7](04-records.md#7-kinds-this-specification-defines)), one record per
key, its slot `D({"publicKey": <the key>})`: the CID by which records name what
they're sealed to (§2), as a key record's slot is for signing keys
([03 §1](03-keys.md#1-the-key-record)).

```json
{
  "kind": "<encryption-key>",
  "published": "2026-12-01T09:00:00.000Z",
  "slot": "bafkreid7…",
  "body": {
    "publicKey": "ujiQ…",
    "name": "December"
  },
  …
}
```

```json
{
  "name": "encryption-key",
  "storage": "addressable",
  "slot": { "type": "cid", "from": ["publicKey"] },
  "expires": "forbidden",
  "deleters": [],
  "fields": {
    "publicKey": { "type": "key", "role": "encryption" },
    "name": { "type": "string" },
    "revoked": { "type": "string", "values": ["retired", "compromised"], "ratchet": true }
  },
  "required": ["publicKey"]
}
```

- `publicKey`: an X-Wing key ([01 §5](01-encoding.md#5-keys)).
  Clients refuse to encrypt to any other algorithm.
- `name`: a label.
- `revoked`: don't encrypt to it. `compromised`: someone else may have its
  decapsulation key, and read what was sealed to it.
- All the identity's devices share the decapsulation keys
  ([to do](../docs/todo.md#encryption-keys)).

**Which to use:** an identity's **current** key is the one with the latest
`published`, the default order:

```json
{"where": {"author": <identity>, "kind": <encryption-key>}, "limit": 1}
```

- Not the latest `updated`: naming or revoking an old key doesn't make it
  current.
- Of several relays' answers, the latest.
- If it's `revoked`, or of an unsupported algorithm, there is none: MUST NOT
  encrypt to an older one. That's also why these records can't be deleted or
  expire.

**Changing it.** Publish a record for a new key. SHOULD, at least monthly,
and at once if a decapsulation key may be stolen, then also revoking the old
one as `compromised`.

- **Senders** seal to the current key, fetched within the last day, never to
  one they know isn't current.
- **Owners** keep each old decapsulation key while anything sealed to it is
  still to be opened, and SHOULD for a week after the change, for senders
  who hadn't seen it. Records name the key (§2), so there's no guessing
  which one opens what, and a query finds what an old one still opens:
  `{"kind": <wrap>, "body.key": <the old key's CID>}`.
- **Deleting an old decapsulation key** is what protects what was sealed to it: without
  it, copies kept by relays or anyone else can't be opened, by the owner
  either. So keep what you want to reread, not the key. A key derived from a
  seed ([02 §4](02-identity.md#4-managing-keys-non-normative)) is deleted
  only where the seed isn't.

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

- What's sealed MUST have the key it's sealed to named beside it, as
  `D({"publicKey": <the ek>})`, the form in which records name the key that
  signed them ([04 §1](04-records.md#1-format)). A `sealed` field's type says
  in which field (§2.1).
- `aad` covers that name and whom it's to, so nobody can change either
  without opening failing.

**Opening:** keep each decapsulation key by the CID of its public key. Then:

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
  "fields": {
    "to": { "type": "identity", "index": ["exact"] },
    "kind": { "type": "cid", "index": ["exact"] },
    "key": { "type": "cid", "index": ["exact"] },
    "ciphertext": { "type": "sealed", "to": "body.to", "key": "body.key", "kind": "body.kind" }
  },
  "required": ["to", "kind", "key", "ciphertext"]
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
(§1). Publish each to relays its reader reads from
([to do](../docs/todo.md#finding-where-people-publish)).

**Reading.** Have the signer decrypt it
([07 §2.6](07-signers.md#26-decrypt)), and validate the record inside. If
either fails, ignore the wrap, but you may say that the key is missing. Two
wraps of the same record are one.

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
- The record inside is signed: a reader can show anyone that its author wrote it
  ([to do](../docs/todo.md#direct-messages-and-giftwraps)).
- A decapsulation key, once stolen, opens every wrap sealed to it. Change it
  and delete old ones (§1).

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
            "width": { "type": "integer", "min": 1 },
            "height": { "type": "integer", "min": 1 }
          },
          "required": ["url", "type", "cid", "size", "width", "height"]
        }
      },
      "required": ["url", "type", "cid", "size", "width", "height", "thumbhash"]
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
                  "width": { "type": "integer", "min": 1 },
                  "height": { "type": "integer", "min": 1 }
                },
                "required": ["url", "type", "cid", "size", "width", "height"]
              },
              "min": 1,
              "max": 8
            }
          },
          "required": ["url", "type", "cid", "size", "width", "height", "durationMs", "poster"]
        },
        "audio": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 64, "pattern": "audio/[a-z0-9.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 1 },
            "durationMs": { "type": "integer", "min": 1 },
            "alt": { "type": "string", "max": 4000 }
          },
          "required": ["url", "type", "cid", "size", "durationMs"]
        },
        "file": {
          "type": "object",
          "fields": {
            "url": { "type": "url", "max": 2048 },
            "type": { "type": "string", "max": 255, "pattern": "[a-z0-9!#$&^_.+\\-]+/[a-z0-9!#$&^_.+\\-]+" },
            "cid": { "type": "cid" },
            "size": { "type": "integer", "min": 0 },
            "name": { "type": "string", "min": 1, "max": 255 },
            "alt": { "type": "string", "max": 4000 }
          },
          "required": ["url", "type", "cid", "size", "name"]
        }
      }
    }
  },
  "fields": {
    "to": { "type": "array", "of": { "type": "identity" }, "min": 1, "max": 64, "unique": true, "index": ["exact"] },
    "content": { "type": "string", "max": 100000 },
    "parent": { "type": "url", "max": 2048 },
    "media": { "type": "array", "of": { "type": "ref", "to": "media" }, "max": 20 }
  },
  "required": ["to", "content"]
}
```

- Media are as in posts ([08 §3](08-conventions.md#3-media)), so whoever
  has a file's URL can fetch it. Encrypted files:
  [to do](../docs/todo.md#direct-messages-and-giftwraps).
- No edits or deletions yet
  ([to do](../docs/todo.md#direct-messages-and-giftwraps)).

## 5. Private boxes

A **private box** is what an `encrypted` field holds
([04 §3.3](04-records.md#33-types)): a value its record's author keeps for
themselves. The author's signers make them as they sign
([07 §2.3](07-signers.md#23-sign)), and open them
([07 §2.6](07-signers.md#26-decrypt)):

```
box(k, aad, UTF-8(C(value)) ‖ padding)

k   = HKDF-SHA256(ikm = the author's derivation key, salt = "", info = "ankh/v1/private", 32)
aad = UTF-8(C({"author": author, "field": field, "kind": kind}))
```

- Derivation key: [02 §4](02-identity.md#4-managing-keys-non-normative). All
  the author's signers have it, so each opens what another made.
- `author`, `kind`: the record's. `field`: the name of the field.
- `padding`: as a sealed field's (§2.1).
- Encoded as base64url ([01 §3](01-encoding.md#3-binary-values)). It names no
  `key`: there is one.

**Opening:** open the box (§2) with `aad` made from the record it's in, strip
trailing spaces, and parse the rest, which MUST be canonical JSON
([01 §1](01-encoding.md#1-json-and-canonical-form)).

- **A box opens only in a field of that name, in a record of that kind, by
  that author.** Moved anywhere else, or said to be from elsewhere, it doesn't
  open, so there is nothing to compare.
- It isn't bound to the rest of the record, which the signature covers. So
  other fields can be edited without opening it, and the author can move it
  among their own records of the kind.
- The key never changes. Whoever has it opens every private box the identity
  ever made.

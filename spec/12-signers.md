# 12 Signers

A **signer** is a program that keeps your key, so that apps don't have to. When
an app wants to post as you, it asks your signer, and you approve, much as a
bank has you approve a payment on your phone.

```diagram signer
app ── unsigned record ──▶ signer ── signed record ──▶ app ── publishes ──▶ relay
```

The requests are the same wherever the signer is, and only what carries them
differs (§5).

## 1. How it works

**Once, the app connects.** It asks for an identity, and the user picks one:

```json signer-request signer-response
{
  "id": "1",
  "method": "connect",
  "params": {
    "permissions": [{ "method": "sign", "kind": "<post>" }],
    "definitions": [<post's>]
  }
}

{
  "id": "1",
  "result": {
    "identity": "did:key:uoCQ1CJy…dKsw",
    "keyRecord": { "slot": "bafkreig3y…3ekm", … },
    "methods": []
  }
}
```

**For each post, it asks for a signature.** The signer asks the user, or has been
told not to:

```json signer-request
{
  "id": "2",
  "method": "sign",
  "params": {
    "identity": "did:key:uoCQ1CJy…dKsw",
    "record": {
      "kind": "<post>",
      "slot": "p6yqcueapkm3x",
      "published": "2026-12-14T18:09:58.412Z",
      "updated": "2026-12-14T18:09:58.412Z",
      "body": { "content": "Hello" }
    },
    "definitions": [<post's>]
  }
}
```

The result is the same record, signed (§3.3).

**Then the app publishes it** ([07 §2](07-relays.md#2-publishing-records)). The
signer never does.

- An app is a **client** of the signer. It **holds** an identity from `connect`
  until `disconnect`, or until the user revokes it, and may hold several.
- **Every other request names an identity.** There's no current one. The client
  keeps those it holds, as the signer never lists them.
- **`permissions`** are what the client would like to do without asking each
  time (§4). The user decides.
- **`definitions`** tell the signer what the kinds in a request are (§2.3).

## 2. Requests and responses

### 2.1 Messages

```json signer-request signer-response
{
  "id": "3",
  "method": "disconnect",
  "params": { "identity": "did:key:uoCQ1CJy…dKsw" }
}

{ "id": "3", "result": true }

{
  "id": "3",
  "error": { "code": "not-found", "message": "not connected" }
}
```

UTF-8 JSON:

| Form | Members |
| --- | --- |
| request | string `id` (unique among the sender's in flight), string `method`, object `params` |
| response | the request's `id`, and `result` (any JSON) or `error` (§2.2) |

- Responses come in any order.
- Unknown `params` members are ignored.
- Bytes are base64url ([05 §3](05-encoding.md#3-binary-values)), except Nostr's,
  which are hex.
- **What a transport needs of its own goes beside `result` or `error`**, never
  inside: a `secret` (§5.3, §5.5). In a browser there's no `id` (§5.2).
- **Size.** A signer MUST take requests of up to 262,144 bytes, and a client
  such responses; over a connection, 32,768 (§5.5). A longer one MAY be refused, as
  `invalid`. A signer whose response would be longer than the client must take
  MAY answer `unsupported`.

### 2.2 Errors

`{ "code", "message"? }`, with the same codes for every method and transport:

| Code | Means | The client should |
| --- | --- | --- |
| `invalid` | Malformed request | Fix the call |
| `key-changed` | Wrong key; `key` gives the right one | Remake the record |
| `not-found` | Identity not held | Forget it |
| `not-allowed` | Declined or unanswered | Keep the identity |
| `unsupported` | Can't do this | Do without |
| `unavailable` | Locked or failed | Retry later |

- `invalid` is for anything malformed, or a known param of the wrong type, with
  `id` `null` if it had none.
- `unsupported` is for an unknown method, an optional one (§3) the signer
  doesn't have, or a form of record it doesn't know (§3.3).
- `not-found` is for any method but `connect`, without asking the user.
- Unknown codes mean `unavailable`.

### 2.3 Definitions

To check a record, open one, or say what it asks the user, a signer needs the
definitions of kinds ([03](03-definitions.md)). **Every request carries those it
needs**, in `definitions`, an array, in any order:

| Method | `definitions` MUST hold those of |
| --- | --- |
| `connect` | every kind that is the `kind` of one of `permissions`, by its CID (§4) |
| `sign` | the kinds that publishing the record takes ([07 §2](07-relays.md#2-publishing-records)): its own, and that of every address it deletes |
| `decrypt` | the record's kind; and what each record the client is ready to find sealed in it takes, as for `sign` |
| `issue` | every kind that `allow`'s filters name in `kind` |

- If one is missing, the signer MUST refuse the request as `invalid`, without
  asking, even if it has that definition. So a request that lacks one fails with
  every signer, not only with those that don't know the kind. What is sealed
  in a record is the exception (§3.4).
- **A signer never fetches a definition**, and uses only those in the request.
- The kinds of operations ([09 §8](09-authentication.md#8-operations)) need
  none, whether in a record, a permission or a filter. A signer knows an
  operation, or says that it doesn't (§6.1).
- Also `invalid`: one given twice, an invalid one
  ([03 §8.2](03-definitions.md#82-a-definition)), or, except in `decrypt`, one
  the request doesn't need.
- A signer finds which kind each is of by hashing its canonical form
  ([03 §2](03-definitions.md#2-kind-ids)).
- Together they are at most 65,536 bytes in canonical form, or `invalid`.
- `connect` and `issue` may leave `definitions` out if it would be empty.

A client publishes a signed record with the same `definitions` it was signed
with.

## 3. Methods

| Method | Gives | Asks the user |
| --- | --- | --- |
| `connect` (§3.1) | An identity to use | always |
| `disconnect` (§3.2) | Nothing: lets go of one | never |
| `sign` (§3.3) | A record, signed | unless allowed (§4) |
| `decrypt` (§3.4) | What's in a record's encrypted and sealed fields | unless allowed |
| `derive` (§3.5) | A secret of the app's own | unless allowed |
| `issue` (§3.6) | A key of the app's own | always; optional |
| `revoke` (§3.7) | An end to one | always; optional |
| `nostr-key` (§3.8) | The identity's Nostr key | unless allowed; optional |
| `nostr-sign` (§3.9) | A Nostr event, signed | unless allowed; optional |
| `nostr-nip44-encrypt` (§3.10) | Text, encrypted by NIP-44 | unless allowed; optional |
| `nostr-nip44-decrypt` (§3.11) | Text, decrypted by NIP-44 | unless allowed; optional |
| `nostr-nip04-encrypt` (§3.12) | Text, encrypted by NIP-04 | unless allowed; optional |
| `nostr-nip04-decrypt` (§3.13) | Text, decrypted by NIP-04 | unless allowed; optional |

A signer has every method that isn't optional. `connect` says which of the
others it has, each by name: one may have NIP-44's and not NIP-04's.

### 3.1 `connect`

Asks for an identity to use. The user picks it.

```json signer-request signer-response
{
  "id": "1",
  "method": "connect",
  "params": {
    "permissions": [{ "method": "sign", "kind": "<post>" }],
    "definitions": [<post's>],
    "client": {
      "name": "Example",
      "url": "https://app.example.com"
    }
  }
}

{
  "id": "1",
  "result": {
    "identity": "did:key:uoCQ1CJy…dKsw",
    "keyRecord": {
      "id": "bafkreie5eq…63bq",
      "author": "did:key:uoCQ1CJy…dKsw",
      "kind": "<signing-key>",
      "slot": "bafkreig3y…3ekm",
      "body": { "publicKey": "usCQ…" },
      …
    },
    "methods": ["nostr-key", "nostr-sign", "nostr-nip44-encrypt", "nostr-nip44-decrypt"]
  }
}
```

| Param | |
| --- | --- |
| `permissions` | What it would like to do without asking (§4). Optional |
| `definitions` | Those of the kinds in `permissions` (§2.3) |
| `client` | `name`, `url` and `image`, all optional: what the client says it is. Optional |

| Result | |
| --- | --- |
| `identity` | The one the user picked, which may be one the client holds already |
| `keyRecord` | The current [key record](01-keys.md#4-key-records) of the signing key the signer will use. Its `slot` is the key's name |
| `methods` | The optional methods it has for that identity |

- **Offer only what's in `methods`**, rather than try. `issue` and `revoke`
  take the root, say, which not every signer holds. With `nostr-key` there,
  whether the identity has a Nostr key still takes asking (§3.8). `methods` is as
  of now: one that's gone later answers `unsupported`, and connecting again gives
  the new list.
- **The client keeps `keyRecord`**, and publishes it to a relay or service that
  lacks it ([07 §3.1](07-relays.md#31-what-relays-do-with-key-records),
  [09 §3.1](09-authentication.md#31-key-records)), so it needs no relay to find
  it on. If the signer changes keys (`key-changed`) or the key is renewed, the
  client gets the new record by its slot from the identity's homes
  ([11](11-homes.md)), or connects again.
- The result doesn't say which permissions the user allowed.
- Declined: `not-allowed`.

**The signer** MUST ask. It shows `client` as a claim, under the client name
(§5.1), which it goes by. A browser signer MAY ignore `client`.

Unless it has no network, the signer MUST publish the key record, and each new
version it makes, to the identity's homes, and SHOULD look there now and then for
revocations made elsewhere.

### 3.2 `disconnect`

Lets go of an identity. The signer forgets the client's permissions for it.

```json signer-request signer-response
{
  "id": "2",
  "method": "disconnect",
  "params": { "identity": "did:key:uoCQ1CJy…dKsw" }
}

{ "id": "2", "result": true }
```

| Param | |
| --- | --- |
| `identity` | The one to let go of |

The result is `true`. Limited keys the client was issued stay valid until
revoked (§3.7).

### 3.3 `sign`

Signs a record. The client writes it, and publishes it once it's signed.

```json signer-request signer-response
{
  "id": "3",
  "method": "sign",
  "params": {
    "identity": "did:key:uoCQ1CJy…dKsw",
    "record": {
      "kind": "<post>",
      "slot": "p6yqcueapkm3x",
      "published": "2026-12-14T18:09:58.412Z",
      "updated": "2026-12-14T18:09:58.412Z",
      "body": { "content": "Hello" }
    },
    "definitions": [<post's>]
  }
}

{
  "id": "3",
  "result": {
    "id": "bafkreibbb2…e4",
    "author": "did:key:uoCQ1CJy…dKsw",
    "key": "bafkreig3y…3ekm",
    "kind": "<post>",
    "slot": "p6yqcueapkm3x",
    "published": "2026-12-14T18:09:58.412Z",
    "updated": "2026-12-14T18:09:58.412Z",
    "body": { "content": "Hello" },
    "sig": "…666 bytes…"
  }
}
```

| Param | |
| --- | --- |
| `identity` | Who signs it |
| `record` | The record as a **template**, below |
| `definitions` | Those that publishing the record takes (§2.3) |

| Member | In the template |
| --- | --- |
| `kind`, `published`, `body` | Required |
| `updated`, `slot` | Required if addressable, else forbidden |
| `expires`, `client`, `source` | As in the record |
| `author` | Optional: `identity` if absent. Another, to sign for it by a grant ([01 §11](01-keys.md#11-grants)) |
| `key` | Optional: filled if absent, checked if present |
| `id`, `work`, `sig`, `meta` | Forbidden |

The result is the signed record.

- The client sets time and slot
  ([Storage and slots](../kinds/design.md#storage-and-slots)).
- The client does proof of work ([02 §7](02-records.md#7-proof-of-work)) once the
  record is signed, as the signature doesn't cover its `work`.
- To know the `id` beforehand, it sets `author` and `key` too. If the signer would
  use another key, it answers `key-changed`, with the right one in `key`.

**The signer**:

1. Refuses with `invalid` a forbidden member, or an `auth` record with
   `author` ≠ `identity`, and with `unsupported` a member it doesn't know
   ([02 §2.13](02-records.md#213-members-added-later)).
2. Picks a signing key for the identity: issued, unrevoked, not past its
   `until`, and if limited, allowing this record
   ([01 §4.1](01-keys.md#41-limited-keys)). None: `unavailable`. If the
   template names another key: `key-changed`.
3. Fills in `author` and `key`, computes `id` and `sig`, and MUST check the
   result is valid ([02 §8](02-records.md#8-validation)), else `invalid`. It
   doesn't need the grant of another `author`: relays check that.

- **Never with the root.** If the kind has `key` `root`
  ([03 §3.11](03-definitions.md#311-key)), the signer MUST refuse with
  `invalid`, without asking. Key records are for `issue` (§3.6). Others the
  signer makes itself, if it knows what they're for.
- It doesn't check the time.
- It says what matters most in the record when it asks, and what the record
  deletes (§6.1).

### 3.4 `decrypt`

Opens what a record holds for the identity:

- **`encrypted` fields**, if the identity is its author: what people keep for
  themselves, such as notes or settings
  ([06 §2.2](06-encryption.md#22-encrypted-fields)).
- **`sealed` fields**, if they're to the identity: records others sent it,
  such as the room in a wrap ([06 §2.1](06-encryption.md#21-sealed-fields)).

The user's own notes:

```json signer-request signer-response
{
  "id": "4",
  "method": "decrypt",
  "params": {
    "identity": "did:key:uoCQ1CJy…dKsw",
    "record": {
      "author": "did:key:uoCQ1CJy…dKsw",
      "kind": "<example-notes>",
      "body": { "key": "bafkreid7…", "notes": "gMAC…" },
      …
    },
    "definitions": [<example-notes's>]
  }
}

{
  "id": "4",
  "result": {
    "fields": {
      "notes": { "text": "Buy milk" }
    }
  }
}
```

A wrap from someone else:

```json signer-request signer-response
{
  "id": "5",
  "method": "decrypt",
  "params": {
    "identity": "did:key:uoCQ1CJy…dKsw",
    "record": {
      "author": "did:null:null",
      "kind": "<wrap>",
      "body": {
        "to": "did:key:uoCQ1CJy…dKsw",
        "ciphertext": "gMAC…",
        …
      },
      …
    },
    "definitions": [<wrap's>, <room's>]
  }
}

{
  "id": "5",
  "result": {
    "fields": {
      "ciphertext": {
        "author": "did:key:uoCQVf6g…tppw",
        "kind": "<room>",
        "body": { "secret": "n3Vb…", … },
        "sig": "…",
        …
      }
    }
  }
}
```

| Param | |
| --- | --- |
| `identity` | Whose record it is, or who it was sealed to |
| `record` | A record, or any object with its `author`, `kind` and `body` |
| `definitions` | Those of the record's kind, and of the kinds the client looks for in it (§2.3) |

| Result | |
| --- | --- |
| `fields` | What was in each field that the signer opened, by the field's name: the value of an `encrypted` one, the whole record of a `sealed` one |

- **`fields` has every field that is for the identity**, and no others: not
  those sealed to someone else, nor the record's public ones. If one can't be
  opened, the whole request fails.
- **A client gets only records of kinds it says it takes**, and the user isn't
  asked about others. Where the record names the kind inside, as a wrap does,
  the client sends that one's definition. Elsewhere, it sends those of all the
  kinds it looks for.
- The signer doesn't check signatures. A client SHOULD validate a record, and
  MUST validate one that was sealed in it, before using what's there
  ([02 §8](02-records.md#8-validation)).
- **There's no method to encrypt or seal.** It takes no secret, so clients do it
  ([06 §2](06-encryption.md#2-sealing)), also to edit what they decrypted
  ([06 §2.2](06-encryption.md#22-encrypted-fields)).

**The signer** finds what to open by the types of the fields, never by the
kind's id ([03 §5.19](03-definitions.md#519-encrypted),
[03 §5.20](03-definitions.md#520-sealed)). It:

1. Opens each field that is for the identity, and checks what's in it. If one
   fails, or there is none: `invalid`, without asking. Without the key, or
   if its type is unsupported ([06 §2](06-encryption.md#2-sealing)): `unsupported`.
2. Finds the kinds the client needs: the record's own, for an `encrypted`
   field; for a `sealed` one, **the kind of the record inside**, not the one
   it's in.
3. If `definitions` lacks one that a record inside takes: `unsupported`,
   without asking, and MUST NOT say what kind that is.
4. Unless the client may decrypt them all (§4), asks the user, naming each by
   its definition's `name`.

A client can't lie about what it's opening: a field opens only in the kind and
place it was made for, and what's sealed says its own kind.

### 3.5 `derive`

Gives a secret for the app's own use, such as a key to encrypt its files with.
It's the same each time, and in every signer of the identity, so there's nothing
to back up.

```json signer-request signer-response
{
  "id": "6",
  "method": "derive",
  "params": {
    "identity": "did:key:uoCQ1CJy…dKsw",
    "info": "settings"
  }
}

{
  "id": "6",
  "result": "_ScnAK7_tTr2hXF5WPUj9VKfQMRFZHsi1MgCknYfJko"
}
```

| Param | |
| --- | --- |
| `identity` | Whose it is |
| `info` | Which of the app's secrets: 1 to 256 characters, no NUL; else `invalid` |

The result is 32 bytes, in base64url:

```notation
secret = HKDF-SHA256(ikm  = the identity's derivation key,
                     salt = "",
                     info = "ankh/v1/derive" ‖ 0x00 ‖ UTF-8(namespace) ‖ 0x00 ‖ UTF-8(info),
                     length = 32)
```

`namespace` is the app. It comes from the transport, never from `params`:

| Transport | `namespace` |
| --- | --- |
| Browser | the origin |
| Android | `android:` + package name |
| Unix socket, remote | origin of `connect`'s `client.url`; none: `invalid` (a claim, §7) |

**So an app on the web and the same app on Android get different secrets.** It's
the one way in which a method's result depends on the transport.

**The signer** uses the identity's derivation key
([01 §10](01-keys.md#10-the-seed)). None: `unsupported`.

- A client reaches only what is under `ankh/v1/derive`. Every other label
  starting `ankh/v1/` is this specification's, such as `ankh/v1/nostr` (§6.3).
- What a signer or system derives for itself from the derivation key MUST have
  the `info` `"ankh/v1/signer" ‖ 0x00 ‖ UTF-8(name)`, with a `name` of its
  choice.

### 3.6 `issue`

Gives the app a signing key of its own, or renews it. With one it signs without
the signer, such as on a server. Optional: it takes the root.

```json signer-request signer-response
{
  "id": "7",
  "method": "issue",
  "params": {
    "identity": "did:key:uoCQ1CJy…dKsw",
    "publicKey": "usCQ…",
    "allow": [{ "kind": "<post>" }],
    "definitions": [<post's>],
    "until": "2027-03-07T01:13:20.000Z"
  }
}

{
  "id": "7",
  "result": {
    "id": "bafkreie5eq…63bq",
    "author": "did:key:uoCQ1CJy…dKsw",
    "key": "bafkreiacm6…4dxa",
    "kind": "<signing-key>",
    "slot": "bafkreig3y…3ekm",
    "body": {
      "publicKey": "usCQ…",
      "allow": [{ "kind": "<post>" }],
      "until": "2027-03-07T01:13:20.000Z"
    },
    …
  }
}
```

| Param | |
| --- | --- |
| `identity` | Whom the key signs for |
| `publicKey` | The key ([05 §5](05-encoding.md#5-keys)), which the client made |
| `allow` | What it may sign ([01 §4.1](01-keys.md#41-limited-keys)). Optional: without it, anything |
| `definitions` | Those of the kinds that `allow` names (§2.3) |
| `until` | When it stops signing. Optional |

The result is the key's record ([01 §4](01-keys.md#4-key-records)), signed by
the root, for the client to publish.

- If the key was issued before, it's a new version
  ([01 §7](01-keys.md#7-changing-and-revoking-keys)), which renews it, or with
  `until` now retires it.
- The client checks the `allow` it gets.

**The signer** MUST ask every time, and shows `allow` in words. No permission
covers this. One that has `issue` MUST support `allow`. It SHOULD remember which
client each key is for, by the client name (§5.1), so that the user knows which
to revoke: the key's record doesn't say.

### 3.7 `revoke`

Revokes a signing key that may have leaked. Optional: it takes the root.

```json signer-request signer-response
{
  "id": "8",
  "method": "revoke",
  "params": {
    "identity": "did:key:uoCQ1CJy…dKsw",
    "publicKey": "usCQ…",
    "allow": [{ "kind": "<post>" }],
    "since": "2026-12-14T18:00:00.000Z"
  }
}

{
  "id": "8",
  "result": {
    "id": "bafkreif6r…y2ka",
    "author": "did:key:uoCQ1CJy…dKsw",
    "key": "bafkreiacm6…4dxa",
    "kind": "<signing-key>",
    "slot": "bafkreig3y…3ekm",
    "body": {
      "publicKey": "usCQ…",
      "allow": [{ "kind": "<post>" }],
      "revoked": "compromised",
      "since": "2026-12-14T18:00:00.000Z"
    },
    …
  }
}
```

| Param | |
| --- | --- |
| `identity` | Whose key it is |
| `publicKey` | The key |
| `allow` | Its limits, if it has any, as they were issued |
| `since` | When it leaked. Optional: what relays received from it later is undone ([01 §8.1](01-keys.md#81-undoing-what-a-stolen-key-did)) |

The result is a new version of its key record, with `revoked` `compromised`, and
`since` if it was given ([01 §7](01-keys.md#7-changing-and-revoking-keys)), for the
client to publish. For a key that's revoked already, it changes `since`.

**The signer** MUST ask every time; no permission covers this. It SHOULD say
that what the key signed stays, but new relays won't take it
([01 §8](01-keys.md#8-what-relays-and-clients-do)); and with `since`, that all the key did
from then on is undone, what the user did with it too.

### 3.8 `nostr-key`

Gives the public key of the identity's **Nostr key** (§6.3), for apps that use
[Nostr](https://github.com/nostr-protocol/nips) too, or what takes a Nostr
signature, such as
[Blossom](https://github.com/hzrd149/blossom/blob/master/buds/11.md) servers.
Optional.

```json signer-request signer-response
{
  "id": "9",
  "method": "nostr-key",
  "params": { "identity": "did:key:uoCQ1CJy…dKsw" }
}

{ "id": "9", "result": "17162c92…" }
```

| Param | |
| --- | --- |
| `identity` | Whose Nostr key |

The result is 32 bytes, in lowercase hex.

For this and the other `nostr-` methods:

- An identity with no Nostr key: `unsupported`. One whose key is with another
  signer that doesn't answer: `unavailable`.
- The key can change, so a client SHOULD go by the `pubkey` of the events it
  gets.
- The Nostr key proves nothing on Ankh: no record is signed with it, and that a
  signer has both doesn't show others that they're one person's. A client MUST
  NOT publish that they are unless the user asks it to.

### 3.9 `nostr-sign`

Signs a Nostr event
([NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)). Optional.

```json signer-request signer-response
{
  "id": "10",
  "method": "nostr-sign",
  "params": {
    "identity": "did:key:uoCQ1CJy…dKsw",
    "event": {
      "kind": 1,
      "created_at": 1797984000,
      "tags": [],
      "content": "Hello"
    }
  }
}

{
  "id": "10",
  "result": {
    "id": "5c83…",
    "pubkey": "17162c92…",
    "kind": 1,
    "created_at": 1797984000,
    "tags": [],
    "content": "Hello",
    "sig": "908a…"
  }
}
```

| Param | |
| --- | --- |
| `identity` | Whose Nostr key signs it |
| `event` | `kind`, `created_at`, `tags` and `content`, and optionally `pubkey`. Other members are ignored, `id` and `sig` among them |

The result is the signed event. If `pubkey` isn't the Nostr key: `key-changed`,
whose `key` is the right one.

**The signer** MUST check the event it returns: its `id`, its `sig`, that it's by
the Nostr key, and that the rest is as asked. If another signer made one that
fails, `unavailable`.

### 3.10 `nostr-nip44-encrypt`

Encrypts text to someone on Nostr
([NIP-44](https://github.com/nostr-protocol/nips/blob/master/44.md)). Optional.

```json signer-request signer-response
{
  "id": "11",
  "method": "nostr-nip44-encrypt",
  "params": {
    "identity": "did:key:uoCQ1CJy…dKsw",
    "publicKey": "79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798",
    "plaintext": "Hello"
  }
}

{ "id": "11", "result": "AgKX…" }
```

| Param | |
| --- | --- |
| `identity` | Whose Nostr key encrypts it |
| `publicKey` | The other side's Nostr public key, in lowercase hex |
| `plaintext` | The text |

The result is a NIP-44 payload.

### 3.11 `nostr-nip44-decrypt`

Decrypts text that was encrypted between the identity's Nostr key and another
([NIP-44](https://github.com/nostr-protocol/nips/blob/master/44.md)). Optional.

```json signer-request signer-response
{
  "id": "12",
  "method": "nostr-nip44-decrypt",
  "params": {
    "identity": "did:key:uoCQ1CJy…dKsw",
    "publicKey": "79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798",
    "ciphertext": "AgKX…"
  }
}

{ "id": "12", "result": "Hello" }
```

| Param | |
| --- | --- |
| `identity` | Whose Nostr key decrypts it |
| `publicKey` | The other side's Nostr public key, in lowercase hex |
| `ciphertext` | A NIP-44 payload |

The result is the text. A ciphertext that doesn't open: `invalid`.

### 3.12 `nostr-nip04-encrypt`

Encrypts text to someone on Nostr the old way
([NIP-04](https://github.com/nostr-protocol/nips/blob/master/04.md)), for apps
and people that don't have NIP-44 yet. Optional.

```json signer-request signer-response
{
  "id": "13",
  "method": "nostr-nip04-encrypt",
  "params": {
    "identity": "did:key:uoCQ1CJy…dKsw",
    "publicKey": "79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798",
    "plaintext": "Hello"
  }
}

{ "id": "13", "result": "mZ3W…?iv=Yk9s…" }
```

| Param | |
| --- | --- |
| `identity` | Whose Nostr key encrypts it |
| `publicKey` | The other side's Nostr public key, in lowercase hex |
| `plaintext` | The text |

The result is a NIP-04 payload: the ciphertext in base64, `?iv=`, and the
initialization vector in base64. A client SHOULD use NIP-44 (§3.10) wherever the
other side can read it, as NIP-04 doesn't show whether a text was changed.

### 3.13 `nostr-nip04-decrypt`

Decrypts text that was encrypted by NIP-04 between the identity's Nostr key and
another, such as old messages and lists
([NIP-04](https://github.com/nostr-protocol/nips/blob/master/04.md)). Optional.

```json signer-request signer-response
{
  "id": "14",
  "method": "nostr-nip04-decrypt",
  "params": {
    "identity": "did:key:uoCQ1CJy…dKsw",
    "publicKey": "79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798",
    "ciphertext": "mZ3W…?iv=Yk9s…"
  }
}

{ "id": "14", "result": "Hello" }
```

| Param | |
| --- | --- |
| `identity` | Whose Nostr key decrypts it |
| `publicKey` | The other side's Nostr public key, in lowercase hex |
| `ciphertext` | A NIP-04 payload |

The result is the text. A ciphertext that doesn't open, or not to UTF-8:
`invalid`.

**The signer** MUST NOT say whether a ciphertext opens until the client is
allowed to decrypt it. NIP-04 has no authentication, so whoever is told that of
many altered ones can work out the text.

## 4. Permissions

What a client may do without the user being asked. It asks for them in
`connect`:

```json permission
{ "method": "sign", "kind": "<auth>", "body": { "url": "https://relay.example.com" } }
```

| Permission | Allows, without asking |
| --- | --- |
| `{ "method": "sign", "kind": "<post>" }` | `sign`, that kind |
| `{ "method": "sign", "kind": "<auth>", "body": { "url": "https://relay.example.com" } }` | `sign`, that kind, these scope values |
| `{ "method": "sign", "kind": "<auth>", "body": { "url": "https://files.example.com", "kinds": ["<file-upload>"] } }` | the same, for uploads alone |
| `{ "method": "sign", "kind": "<settings>", "slot": "chess" }` | `sign`, that kind, only at this slot, if in its scope |
| `{ "method": "sign", "kind": "<post>", "author": "did:key:…" }` | `sign`, that kind, for that identity ([01 §11](01-keys.md#11-grants)) |
| `{ "method": "decrypt", "kind": "<example-notes>" }` | `decrypt`, that kind, sealed or not |
| `{ "method": "derive", "info": "settings" }` | `derive`, that `info` |
| `{ "method": "derive" }` | `derive`, any `info` |
| `{ "method": "nostr-sign", "kind": 24242 }` | `nostr-sign`, events of that kind number |
| `{ "method": "nostr-nip44-encrypt" }` | `nostr-nip44-encrypt`, to anyone |
| `{ "method": "nostr-nip44-decrypt" }` | `nostr-nip44-decrypt`, anything |
| `{ "method": "nostr-nip04-encrypt" }` | `nostr-nip04-encrypt`, to anyone |
| `{ "method": "nostr-nip04-decrypt" }` | `nostr-nip04-decrypt`, anything |
| `{ "method": "nostr-key" }` | `nostr-key` |

- **A request, not a grant.** The user MUST be able to turn any off before
  connecting; those are asked each time.
- **Ignored, not refused:** no valid `kind`; `sign` for a kind
  with `key` `root` (§3.3); `issue`, `revoke`, `connect`,
  `disconnect`; unknown methods; non-objects; duplicates; entries past 100; unknown members.
- **`slot`** and **`body`** hold values for paths in the kind's `scope`, of the
  right types, or the entry is dropped. A path they leave out may have any
  value, or none. An array must be the same whole, in order: an entry for
  uploads doesn't allow a record that adds deleting, or has no `kinds`.
- **`author`**: absent means only the identity's own records. If it's another
  identity, only records signed for that one. Anything else drops the entry.
- **`sign` for `auth`** needs a `body` with `url`, or the entry is dropped: it
  would let the client sign in anywhere as the user
  ([09 §6](09-authentication.md#6-signing-in-anywhere)). A signer MUST NOT offer
  that either.
- Of the rules that match a record, the one with the most scope values
  overrides the others, and of two with as many, the one that refuses.
- **`decrypt`** needs a `kind` with an `encrypted` field, or one that `sealed`
  fields hold ([06 §2.1](06-encryption.md#21-sealed-fields)), or the entry is
  dropped. So `room`, not `wrap`: a client that reads conversations doesn't get
  everything wrapped. **No permission covers every kind**, and a signer MUST NOT offer
  one. Permission to `sign` a kind doesn't let a client decrypt it. A client
  keeps what it was given: one that has decrypted a
  [`room`](../kinds/room.md), for example, reads that conversation without
  asking again.
- **`nostr-sign`** needs a `kind`, an integer from 0 to 65535 other than 62
  (§6.1), or the entry is dropped. No permission covers every kind, and a signer
  MUST NOT offer one. For kind 5, it MUST say that it lets the client delete.
- **`nostr-nip44-decrypt`** and **`nostr-nip04-decrypt`** can't be narrowed: a
  payload doesn't say what it's for. The signer MUST say that each opens all the
  user's private messages and lists on Nostr that are encrypted that way. Neither
  allows the other.
- Any `nostr-` permission also allows `nostr-key`.
- When a permission's kind has a field with `deletes`
  ([03 §6.2](03-definitions.md#62-deletes)), the signer MUST say that it lets the
  client delete.

## 5. Transports

A **transport** carries requests to a signer and responses back. It adds no
methods, and changes none.

### 5.1 What each gives

| Transport | A request is | The client name is |
| --- | --- | --- |
| Browser (§5.2) | a call of `window.ankh.signer` | the origin |
| Unix socket (§5.3) | a line | the secret from its first connection |
| Android (§5.4) | an intent, or a call of a content provider | the package name |
| Remote (§5.5) | a record on a relay, encrypted | the connection |

- **The client name** is what the signer knows a client by, and keeps its
  identities and permissions under. It's the transport's, never the client's
  claims.
- A transport matches each response to its request, and lets the signer take as
  long as the user does to answer.

### 5.2 Browsers

`window.ankh` in pages, `self.ankh` in workers, in
[secure contexts](https://w3c.github.io/webappsec-secure-contexts/) only, is a
**provider**. Its `signer` is the signer:

```ts
interface AnkhProvider {
  readonly signer?: (request: {
    method: string
    params: object
  }) => Promise<unknown>
}
```

An app that connects, signs a post and publishes it:

```ts
const { signer } = window.ankh

// Once: the user picks an identity.
const { identity } = await signer({
  method: 'connect',
  params: {
    permissions: [{ method: 'sign', kind: POST }],
    definitions: [postDefinition],
  },
})

// For each post: the signer asks the user, or has been told not to.
const now = new Date().toISOString()
const record = await signer({
  method: 'sign',
  params: {
    identity,
    record: {
      kind: POST,
      slot: randomSlot(),
      published: now,
      updated: now,
      body: { content: 'Hello' },
    },
    definitions: [postDefinition],
  },
})

// The signer never publishes. The app does.
await fetch('https://relay.example.com/records', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ record, definitions: [postDefinition] }),
})
```

- It takes a request without its `id`, as the promise says which response is
  whose. It takes and gives JSON values only.
- **It resolves to `result`**, or rejects with an `Error` that has the members of
  `error` (§2.2): `code`, `message`, and `key` if there's one. Clients go by
  `code`, never by the error's class.
- `signer` is absent if there's no signer. It MUST work when called apart from
  `window.ankh`, so that it can be passed on.
- A provider may have other members, for things other than signing. Those not
  defined here aren't Ankh's.
- Each origin, iframes included, is a client. Opaque origins get no
  `window.ankh`.
- A signer MAY refuse `connect` from a worker with `not-allowed`.
- Providers SHOULD define `window.ankh` before page scripts run.

### 5.3 Unix sockets

A stream socket at `$ANKH_SIGNER_SOCKET`, else
`~/.local/share/ankh/signer.sock`. One UTF-8 JSON object per line, at most
262,144 bytes and the newline.

The signer greets first; the client MAY send one hello before its first request:

```json signer-hello
{"signer":"Example Signer"}
{"secret":"m5Kq…"}
```

Then each line is a request or a response (§2.1):

```json signer-request signer-response
{"id":"3","method":"sign","params":{"identity":"did:key:uoCQ1CJy…dKsw","record":{…},"definitions":[…]}}
{"id":"3","result":{"id":"bafkreibbb2…e4","author":"did:key:uoCQ1CJy…dKsw",…}}
```

- **Secrets.** When a client without one connects an identity, the response
  adds `secret` (32 random bytes, base64url) beside `result`. The client
  sends it in every later hello. The signer keeps its digest and OS user. A
  missing, unknown or other user's secret holds no identities.
- The signer MUST check peer credentials (`SO_PEERCRED`, `getpeereid`) and
  refuse users it doesn't serve, and SHOULD show the calling program when it asks.
- A bad line or a request without string `id` and `method` is `invalid`
  (`id` `null` if missing). An over-long line closes the connection.

### 5.4 Android

Intent action `ankh.action.SIGNER`; clients declare it under `<queries>` and
find signers with `PackageManager.queryIntentActivities`. `json` here is a
request (§2.1).

- **Silent:** the content provider `<package>.ankh`, which clients try first:

  ```kotlin
  contentResolver.call(Uri.parse("content://$pkg.ankh"), "request", null,
                       bundleOf("request" to json))
  ```

  It returns a `Bundle` with the response in `response`, or without one if it
  must ask. The client then sends the same as an intent.
- **May ask:** start an activity for result:

  ```kotlin
  launcher.launch(Intent("ankh.action.SIGNER").setPackage(pkg).putExtra("request", json))
  ```

  `RESULT_OK` returns the response in string extra `response`; `RESULT_CANCELED`
  or no `response` is `not-allowed`.
- The client name is the caller's package (`getCallingPackage`). A signer
  SHOULD tie permissions to its signing certificate.

### 5.5 Remote signers

A signer on another device, or on a server, is reached over a **connection**:
records on relays that only the two sides can read. Each request and response is
one record, whose `ciphertext` holds the message (§2.1).

The client shows a link or a QR code, which the signer takes, and the link's
`secret` goes beside the `result` of `connect`. [Remote signers](../kinds/connection-message.md#remote-signers)
has how.

Messages are at most 32,768 bytes, so that each fits in the 65,536 that relays
take of a record by default ([10 §1.1](10-policy.md#11-which-records-it-takes)).

## 6. What signers do

### 6.1 Asking the user

A definition's `scope` has the paths to what matters most in its records, body
fields or the slot ([03 §3.10](03-definitions.md#310-scope)): `auth`'s are
`body.url` and `body.kinds`
([09 §1](09-authentication.md#1-the-auth-record)). The signer asks in terms of
the values there, and permissions can be narrowed to them (§4).

**Signing in.** For an `auth` record:

- It says which operations it's for
  ([09 §8](09-authentication.md#8-operations)): "Allow Photos to upload files
  to files.example.com?" It MUST say so when there's one it doesn't know, and,
  without `kinds`, that it's for everything there.
- With `request` ([09 §4](09-authentication.md#4-one-request)), it SHOULD show
  that too.

**For another identity.** When a record's `author` isn't the identity that signs
([01 §11](01-keys.md#11-grants)), the signer MUST name both: "Ivy, let Builder publish a
release of Heidi's app Lantern?"

**Deletions.** When a record deletes others
([04 §5](04-versions.md#5-deletion)), whatever its kind's name, the signer
MUST say so when it asks, and how many.

**Erasures** ([04 §5.1](04-versions.md#51-deleting-everything)) have no method, as
the root signs them: no client can ask for one. A signer that holds the root MAY
make one when the user asks the signer itself. It MUST first say that everything
goes, everywhere, and can't be brought back.

**Nostr.** The signer MUST say that it's for Nostr, and SHOULD show which key. A
kind 5 event deletes others, and the signer MUST say so. A kind 62 event asks
relays to delete everything by the key
([NIP-62](https://github.com/nostr-protocol/nips/blob/master/62.md)): the
signer MUST ask every time, and say so.

**Suggestions** (non-normative):

- Dialog right after a user action; otherwise a notification.
- Offer Allow once / Always / Don't allow, revocable.
- Start a scoped kind without `body` off, and a kind with `deletes`.
- For `auth` without `kinds`, say that it allows everything there, when
  connecting too.
- Show the kind's name, body, and any far-off time. Open the record's
  `encrypted` fields, and show what's in them too.

### 6.2 Encryption keys

Encryption keys ([06 §1](06-encryption.md#1-encryption-keys)) have no
method, as only signers hold what opens them. A signer that holds the root makes
the identity's first one, changes it when the user says that it may have
leaked, and publishes the records to the identity's homes ([11](11-homes.md)).
It MUST NOT publish one whose decapsulation key it doesn't hold.

### 6.3 The Nostr key

A signer may give each identity one Nostr key. By default its secret key is

```notation
HKDF-SHA256(ikm = the identity's derivation key, salt = "", info = "ankh/v1/nostr", length = 32)
```

- A signer that offers a default SHOULD use this one, so that every signer of
  the identity has the same.
- A signer MAY let the user set another, such as one they have on Nostr, or
  have another Nostr signer do the work, or turn it off. The client isn't
  told which. Other signers don't learn of it, so the signer SHOULD tell the
  user to set the same there.
- **No method gives the secret key.**
- When an identity's Nostr key changes, the signer MUST forget every client's
  permissions for the `nostr-` methods with that identity: they were given for
  the old key.

## 7. Security considerations

- Unix socket and remote client names prove continuity, not identity. Their
  `client.url`, and so their `derive` namespace, is a claim: a program
  claiming another app's `url` gets its secrets once connected. Signers
  SHOULD show it as unverified and ask before `derive` unless allowed.
- **Encryption is as private as the kind the app chose.** One that keeps a seed
  in a `notes` kind lets whoever may decrypt `notes` have it. That app had the
  seed anyway.
- **A kind's name is whatever its maker chose**, so another kind may be called
  `post` too. Allowing one allows only that one, by its id. A signer SHOULD tell
  apart two of one name that a client was allowed.
- Permission to `sign` a kind lets a client replace what it can't read, such
  as another app's notes. Signers SHOULD say so for kinds with `encrypted`
  fields.
- A client issued a key of its own signs without a signer, so what it can
  publish is up to the key's `allow` ([01 §4.1](01-keys.md#41-limited-keys)).
- **The Nostr key is as weak as Nostr.** Whoever breaks its curve can sign as it
  and open what was encrypted to it. They learn nothing of the identity's keys:
  the default is a hash of the derivation key, which can't be turned back.
- `nostr-key` links the identity to a Nostr account for the client that asks,
  and so does any event it signs. That's why it asks.
- Remote: [Security considerations](../kinds/connection-message.md#security-considerations).

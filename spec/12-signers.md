# 12 Signers

A **signer** holds an identity's secrets and signs for apps (its
**clients**). Methods, permissions and errors are the same however it's
reached: in a browser (§5), by a Unix socket (§6), on Android (§7), or from
another device (§8).

## 1. Model

- A client **holds** an identity from `connect` until `disconnect` or the
  user revokes it. It may hold several. Every call names one; one not held
  is `not-found`, without asking.
- The signer never lists identities; the client keeps its own.
- The signer knows a client by the **client name** the transport gives,
  never by the client's claims:

  | Transport | Client name |
  | --- | --- |
  | Browser (§5) | the origin |
  | Unix socket (§6) | the secret from its first connection |
  | Android (§7) | the package name |
  | Remote (§8) | the channel |

- The signer signs; it never publishes.

## 2. Methods

Requests and responses are messages (§2.1):

```json signer-request signer-response
{ "id": "7", "method": "sign", "params": { "identity": "did:key:uoCQ1CJy…dKsw", "record": { … }, "definitions": [ … ] } }
{ "id": "7", "result": { "id": "bafkreibbb2…e4", "author": "did:key:uoCQ1CJy…dKsw", … } }
{ "id": "7", "error": { "code": "not-allowed", "message": "the user declined" } }
```

| Method | Params | Result | Asks the user |
| --- | --- | --- | --- |
| `connect` | `permissions?`, `definitions?`, `client?`, `secret?` | `{ "identity": …, "key": …, "methods": […] }` | always |
| `disconnect` | `identity` | `true` | never |
| `sign` | `identity`, `record`, `definitions` | the signed record | unless allowed (§3) |
| `derive` | `identity`, `info` | a 32-byte secret, base64url | unless allowed (§3) |
| `decrypt` | `identity`, `record`, `definitions` | the record, decrypted | unless allowed (§3) |
| `issue` | `identity`, `publicKey`, `allow?`, `definitions?`, `name?`, `until?` | a key record | always; optional |
| `revoke` | `identity`, `publicKey`, `allow?` | a key record | always; optional |
| `key-records` | `identity` | an array of key records | never |
| `nostr-key` | `identity` | a Nostr public key, hex | unless allowed (§3); optional |
| `nostr-sign` | `identity`, `event` | the signed event | unless allowed (§3); optional |
| `nostr-encrypt` | `identity`, `publicKey`, `plaintext` | a NIP-44 payload | unless allowed (§3); optional |
| `nostr-decrypt` | `identity`, `publicKey`, `ciphertext` | the plaintext | unless allowed (§3); optional |

Bytes are base64url ([13 §3](13-encoding.md#3-binary-values)). Optional
methods the signer doesn't have are `unsupported`.

### 2.1 Messages

UTF-8 JSON, JSON-RPC-like:

| Form | Members |
| --- | --- |
| request | string `id` (unique among the sender's in flight), string `method`, object `params` |
| response | the request's `id`, and `result` (any JSON) or `error` |
| error | string `code`, optional `message` |

- Responses come in any order.
- Unknown `params` members are ignored.
- **`invalid`** is the error for anything malformed, or a known param of the
  wrong type, with `id` `null` if it had none; **`unsupported`** for an unknown
  method.

### 2.2 Definitions

To check a record, open one, or say what it asks the user, a signer needs the
definitions of kinds ([02](02-definitions.md)). **Every request carries those it
needs**, in `definitions`, an array, in any order:

| Method | `definitions` MUST hold those of |
| --- | --- |
| `connect` | every kind that is the `kind` of one of `permissions`, by its CID (§3) |
| `sign` | the kinds that publishing the record takes ([05 §2](05-relays.md#2-publishing-records)): its own, and that of every address it deletes |
| `decrypt` | the record's kind; and what each record the client is ready to find sealed in it takes, as for `sign` |
| `issue` | every kind that `allow`'s filters name in `kind` |

- If one is missing, the signer MUST refuse the request as `invalid`, without
  asking, even if it has that definition. So a request that lacks one fails with
  every signer, not only with those that don't know the kind. What is sealed
  in a record is the exception (§2.8).
- **A signer never fetches a definition**, and uses only those in the request.
- The kinds of operations ([07 §8](07-authentication.md#8-operations)) need
  none, whether in a record, a permission or a filter. A signer knows an
  operation, or says that it doesn't (§2.5).
- Also `invalid`: one given twice, an invalid one
  ([02 §8.2](02-definitions.md#82-a-definition)), or, except in `decrypt`, one
  the request doesn't need.
- A signer finds which kind each is of by hashing its canonical form
  ([02 §2](02-definitions.md#2-kind-ids)).
- Together they are at most 65,536 bytes in canonical form, or `invalid`.
- `connect` and `issue` may leave `definitions` out if it would be empty.

A client publishes a signed record with the same `definitions` it was signed
with.

### 2.3 `connect`

The user picks an identity (one already held is fine). `key` is the slot of
the key record of the signing key the signer will use. Declined:
`not-allowed`.

`methods` has the names of the optional methods (§2) the signer has for that
identity: `issue` and `revoke` take its root, say, which not every signer
holds. A client offers only what it finds there, rather than try. With
`nostr-key` there, whether the identity has a Nostr key still takes asking
(§2.9).

| Param | Means |
| --- | --- |
| `permissions` | Wanted permissions (§3) |
| `definitions` | Those of the kinds in `permissions` (§2.2) |
| `client` | `{ "name", "url", "image" }`, all optional; the client's claim |
| `secret` | Remote pairing only (§8) |

The signer MUST ask, except for a remote pairing URI the user made (§8).
It shows `client` as a claim, under the client name; a browser signer MAY
ignore it. The answer doesn't say which permissions the user allowed.

### 2.4 `disconnect`

The client stops holding `identity`; its permissions are forgotten. Limited
keys it was issued stay valid until revoked.

### 2.5 `sign`

`record` is a **template**:

| Member | In the template |
| --- | --- |
| `kind`, `published`, `body` | Required |
| `updated`, `slot` | Required if addressable, else forbidden |
| `space`, `prev`, `expires`, `nonce` | As in the record |
| `author`, `key` | Optional: filled if absent, checked if present |
| `id`, `sig` | Forbidden |

The client sets time and slot ([Storage and slots](../kinds/design.md#storage-and-slots)).
For proof of work ([01 §7](01-records.md#7-proof-of-work)) it sets
`author` and `key` too, fixing the id.

The signer:

1. Refuses with `invalid` a forbidden member, or `author` ≠ `identity`.
2. Picks a signing key for the identity: issued, unrevoked, before `until`,
   and if limited, allowing this record
   ([03 §4.1](03-keys.md#41-limited-keys)). None: `unavailable`. If the
   template names another key: `key-changed`.
3. Fills in `author` and `key`, computes `id` and `sig`, and MUST check the
   result is valid ([01 §8](01-records.md#8-validation)), else `invalid`.

**Never with the root.** If the kind has `key` `root`
([02 §3.14](02-definitions.md#314-key)), the signer MUST refuse with `invalid`,
without asking. Key records are for `issue` (§2.7). Others the signer makes itself,
if it knows what they're for.

It doesn't check the time. It SHOULD make sure its
key record is on the identity's homes ([09](09-homes.md)).

**Scope:** a definition's `scope` has the paths to what matters most in its
records, body fields or the slot ([02 §3.13](02-definitions.md#313-scope)):
`auth`'s are `body.url` and `body.kinds`
([07 §1](07-authentication.md#1-the-auth-record)). The signer
asks in terms of the values there, and permissions can be narrowed to them
(§3). For an `auth` record:

- It says which operations it's for
  ([07 §8](07-authentication.md#8-operations)): "Allow Photos to upload files
  to cdn.example.com?" It MUST say so when there's one it doesn't know, and,
  without `kinds`, that it's for everything there.
- With `request` ([07 §4](07-authentication.md#4-one-request)), it SHOULD show
  that too.

**Deletions.** When a record deletes others
([04 §5](04-versions.md#5-deletion)), whatever its kind's name, the signer
MUST say so when it asks, and how many. If it deletes all of an identity's
([04 §5.1](04-versions.md#51-deleting-everything)), the signer MUST ask every
time, whatever was allowed (§3), and say that everything goes, everywhere or
in which space, and can't be brought back.

### 2.6 `derive`

A secret stable per identity, client and `info`, across signers.

```notation
secret = HKDF-SHA256(ikm  = the identity's derivation key,
                     salt = "",
                     info = "ankh/v1/derive" ‖ 0x00 ‖ UTF-8(namespace) ‖ 0x00 ‖ UTF-8(info),
                     length = 32)
```

- Derivation key: [03 §10](03-keys.md#10-managing-keys-non-normative).
  None: `unsupported`.
- `info`: 1 to 256 characters, no NUL; else `invalid`.
- `namespace` comes from the transport, never from `params`.
- A client reaches only what is under `ankh/v1/derive`. Every other label
  starting `ankh/v1/` is this specification's, such as `ankh/v1/nostr` (§2.9).
  What a signer or system derives for itself from the derivation key MUST have
  the `info` `"ankh/v1/signer" ‖ 0x00 ‖ UTF-8(name)`, with a `name` of its
  choice.

| Transport | `namespace` |
| --- | --- |
| Browser | the origin |
| Android | `android:` + package name |
| Unix socket, remote | origin of `client.url`; none: `invalid` (a claim, §10) |

### 2.7 `issue` and `revoke`

Optional, for signers holding the root. They return key records
([03](03-keys.md)) signed by the root, for the client to publish.

- **`issue`**: issues `publicKey` ([13 §5](13-encoding.md#5-keys)) with `name` and `until`
  ([03 §4](03-keys.md#4-key-records)), or a new version if issued, which renews
  the key, or with `until` now retires it. With
  `allow`, the key is limited ([03 §4.1](03-keys.md#41-limited-keys)), shown
  to the user in words, for which it takes `definitions` (§2.2). A signer that
  supports `issue` MUST support `allow`;
  the client checks the returned `allow`.
- **`revoke`**: revokes `publicKey` as `compromised`
  ([03 §7](03-keys.md#7-changing-and-revoking-keys)). The signer SHOULD say
  that what the key signed stays, but new relays won't take it
  ([03 §8](03-keys.md#8-what-relays-and-clients-do)).

The signer MUST ask every time; no permission covers these. New versions
follow [03 §7](03-keys.md#7-changing-and-revoking-keys).

**Encryption keys** ([11 §1](11-encryption.md#1-encryption-keys)) have no
method, as only signers hold what opens them. A signer that holds the root makes
the identity's first one, changes it when the user says that it may have
leaked, and publishes the records to the identity's homes ([09](09-homes.md)).
It MUST NOT publish one whose decapsulation key it doesn't hold.

### 2.8 `decrypt`

Opens what a record holds for the identity:

- **`encrypted` fields**, if the identity is its author: what people keep for
  themselves, such as notes or settings
  ([11 §2.2](11-encryption.md#22-encrypted-fields)).
- **`sealed` fields**, if they're to the identity: records others sent it,
  such as the room in a wrap ([11 §2.1](11-encryption.md#21-sealed-fields)).

It returns the record with only those fields changed:

```json signer-request signer-response
{ "id": "8", "method": "decrypt", "params": { "identity": "did:key:uoCQ1CJy…dKsw", "record": { "author": "did:key:uoCQ1CJy…dKsw", "kind": "<example-notes>", "body": { "key": "bafkreid7…", "notes": "kJ8x…" }, … }, "definitions": [<example-notes's>] } }
{ "id": "8", "result": { "author": "did:key:uoCQ1CJy…dKsw", "kind": "<example-notes>", "body": { "key": "bafkreid7…", "notes": { "$encrypted": { "text": "Buy milk" } } }, … } }
```

```json signer-request signer-response
{ "id": "9", "method": "decrypt", "params": { "identity": "did:key:uoCQ1CJy…dKsw", "record": { "author": "did:null:null", "kind": "<wrap>", "body": { "to": "did:key:uoCQ1CJy…dKsw", "ciphertext": "gQsL…", … }, … }, "definitions": [<wrap's>, <room's>] } }
{ "id": "9", "result": { "author": "did:null:null", "kind": "<wrap>", "body": { "to": "did:key:uoCQ1CJy…dKsw", "ciphertext": { "$encrypted": { "author": "did:key:uoCQVf6g…tppw", "kind": "<room>", "body": { "secret": "n3Vb…", … }, "sig": "…", … } }, … }, … } }
```

`record` is a record, or any object with its `author`, `kind` and `body`. The
signer finds what to open by the types of the fields, never by the kind's id
([02 §5.18](02-definitions.md#518-encrypted),
[02 §5.19](02-definitions.md#519-sealed)). It:

1. Opens each field that is for the identity, and checks what's in it. If one
   fails, or there is none: `invalid`, without asking. Without the key:
   `unsupported`.
2. Finds the kinds the client needs: the record's own, for an `encrypted`
   field; for a `sealed` one, **the kind of the record inside**, not the one
   it's in.
3. If `definitions` lacks one that a record inside takes: `unsupported`,
   without asking, and MUST NOT say what kind that is.
4. Unless the client may decrypt them all (§3), asks the user, naming each by
   its definition's `name`.

So a client gets only records of kinds it says it takes, and the user isn't
asked about others. Where the record names the kind inside, as a wrap does, the
client sends that one's definition. Elsewhere, it sends those of all the kinds
it looks for.

A client can't lie about what it's opening: a field opens only in the kind and
place it was made for, and what's sealed says its own kind.

- It doesn't check signatures. A client SHOULD validate a record, and MUST
  validate one that was sealed in it, before using what's there
  ([01 §8](01-records.md#8-validation)).
- A decrypted record isn't valid. To edit one with `encrypted` fields, change
  it, encrypt them again, drop `id`, `key` and `sig`, and `sign` it. A field
  left as it was needn't be opened. A record that was sealed is valid as it is.
- There's no method to encrypt or seal: it takes no secret, so clients do it
  ([11 §2](11-encryption.md#2-sealing)).

### 2.9 Nostr

Optional: a signer may give each identity one **Nostr key**, to sign
[Nostr](https://github.com/nostr-protocol/nips) events with. Apps can then use
what takes a Nostr signature, such as
[Blossom](https://github.com/hzrd149/blossom/blob/master/buds/11.md) servers,
or post to Nostr as well.

By default its secret key is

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
  permissions for these methods with that identity: they were given for the
  old key.

| Method | Does |
| --- | --- |
| `nostr-key` | Gives the public key: 32 bytes, lowercase hex |
| `nostr-sign` | Signs an event ([NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)) |
| `nostr-encrypt` | Encrypts to `publicKey` ([NIP-44](https://github.com/nostr-protocol/nips/blob/master/44.md)) |
| `nostr-decrypt` | Decrypts what was encrypted between the Nostr key and `publicKey` ([NIP-44](https://github.com/nostr-protocol/nips/blob/master/44.md)) |

```json signer-request signer-response
{ "id": "10", "method": "nostr-sign", "params": { "identity": "did:key:uoCQ1CJy…dKsw", "event": { "kind": 1, "created_at": 1797984000, "tags": [], "content": "Hello" } } }
{ "id": "10", "result": { "id": "5c83…", "pubkey": "17162c92…", "kind": 1, "created_at": 1797984000, "tags": [], "content": "Hello", "sig": "908a…" } }
```

- `event` has `kind`, `created_at`, `tags` and `content`. `pubkey` is optional:
  if it isn't the Nostr key, `key-changed`, whose `key` is the right one. The
  signer ignores other members, `id` and `sig` among them.
- The signer MUST check the event it returns: its `id`, its `sig`, that it's by
  the Nostr key, and that the rest is as asked. If another signer made one that
  fails, `unavailable`.
- `publicKey` is a Nostr public key, in lowercase hex.
- An identity with no Nostr key: `unsupported`. One whose key is with another
  signer that doesn't answer: `unavailable`. A ciphertext that doesn't open:
  `invalid`.
- The key can change, so a client SHOULD go by the `pubkey` of the event it
  gets, or send the one it expects.
- **Asking.** The signer MUST say that it's for Nostr, and SHOULD show which
  key. A kind 5 event deletes others, and the signer MUST say so. A kind 62
  event asks relays to delete everything by the key
  ([NIP-62](https://github.com/nostr-protocol/nips/blob/master/62.md)): the
  signer MUST ask every time, and say so.

The Nostr key proves nothing on Ankh: no record is signed with it, and that a
signer has both doesn't show others that they're one person's. A client MUST
NOT publish that they are unless the user asks it to.

### 2.10 `key-records`

Gives the current versions, as far as the signer knows, of the key records
([03 §4](03-keys.md#4-key-records)) of:

- each key it may sign with for the client;
- each of the identity's keys that is revoked.

So a client can sign in to a service
([07 §3.1](07-authentication.md#31-key-records)) without asking any relay. A
signer SHOULD look on the identity's homes ([09](09-homes.md)) now and then for
revocations made elsewhere.

## 3. Permissions

| Permission | Allows, without asking |
| --- | --- |
| `{ "method": "sign", "kind": "<post>" }` | `sign`, that kind |
| `{ "method": "sign", "kind": "<auth>", "body": { "url": "https://relay.example.com" } }` | `sign`, that kind, these scope values |
| `{ "method": "sign", "kind": "<auth>", "body": { "url": "https://cdn.example.com", "kinds": ["<blossom-upload>"] } }` | the same, for uploads alone |
| `{ "method": "sign", "kind": "<settings>", "slot": "chess" }` | `sign`, that kind, only at this slot, if in its scope |
| `{ "method": "sign", "kind": "<post>", "space": "ankh:…" }` | `sign`, that kind, that space ([10](10-spaces.md)) |
| `{ "method": "decrypt", "kind": "<example-notes>" }` | `decrypt`, that kind, in any space or none, sealed or not |
| `{ "method": "derive", "info": "settings" }` | `derive`, that `info` |
| `{ "method": "derive" }` | `derive`, any `info` |
| `{ "method": "nostr-sign", "kind": 24242 }` | `nostr-sign`, events of that kind number |
| `{ "method": "nostr-encrypt" }` | `nostr-encrypt`, to anyone |
| `{ "method": "nostr-decrypt" }` | `nostr-decrypt`, anything |
| `{ "method": "nostr-key" }` | `nostr-key` |

- **A request, not a grant.** The user MUST be able to turn any off before
  connecting; those are asked each time.
- **Ignored, not refused:** no valid `kind`; `sign` for a kind
  with `key` `root` (§2.5); `issue`, `revoke`, `connect`,
  `disconnect`; unknown methods; non-objects; duplicates; entries past 100; unknown members.
- **`slot`** and **`body`** hold values for paths in the kind's `scope`, of the
  right types, or the entry is dropped. A path they leave out may have any
  value, or none. An array must be the same whole, in order: an entry for
  uploads doesn't allow a record that adds deleting, or has no `kinds`.
- **`space`**: absent means outside spaces only; a space address
  ([10 §1](10-spaces.md#1-the-space-record)), that space; `true`, any space;
  anything else drops the entry.
- **`sign` for `auth`** needs a `body` with `url`, or the entry is dropped: it
  would let the client sign in anywhere as the user
  ([07 §6](07-authentication.md#6-signing-in-anywhere)). A signer MUST NOT offer
  that either.
- Of the rules that match a record, the one with the most scope values
  overrides the others, and of two with as many, the one that refuses.
- **`decrypt`** needs a `kind` with an `encrypted` field, or one that `sealed`
  fields hold ([11 §2.1](11-encryption.md#21-sealed-fields)), or the entry is
  dropped. So `room`, not `wrap`: a client that reads conversations doesn't get
  everything wrapped. **No permission covers every kind**, and a signer MUST NOT offer
  one. Permission to `sign` a kind doesn't let a client decrypt it. A client
  keeps what it was given: one that has decrypted a
  [`room`](../kinds/room.md), for example, reads that conversation without
  asking again.
- **`nostr-sign`** needs a `kind`, an integer from 0 to 65535 other than 62
  (§2.9), or the entry is dropped. No permission covers every kind, and a signer
  MUST NOT offer one. For kind 5, it MUST say that it lets the client delete.
- **`nostr-decrypt`** can't be narrowed: a NIP-44 payload doesn't say what it's
  for. The signer MUST say that it opens all the user's private messages and
  lists on Nostr.
- Any `nostr-` permission also allows `nostr-key`.
- When a permission's kind has a field with `deletes`
  ([02 §6.3](02-definitions.md#63-deletes)), the signer MUST say that it lets the
  client delete. It never covers deleting all of an identity's records (§2.5).

## 4. Errors

`{ "code", "message"? }`:

| Code | Means | The client should |
| --- | --- | --- |
| `invalid` | Malformed request | Fix the call |
| `key-changed` | Wrong key; `key` gives the right one | Remake the record |
| `not-found` | Identity not held | Forget it |
| `not-allowed` | Declined or unanswered | Keep the identity |
| `unsupported` | Can't do this | Do without |
| `unavailable` | Locked or failed | Retry later |

Unknown codes mean `unavailable`.

## 5. Browsers

`window.ankh` in pages, `self.ankh` in workers, in
[secure contexts](https://w3c.github.io/webappsec-secure-contexts/) only:

```ts
interface Ankh {
  connect(options?: { permissions?: Permission[]; definitions?: KindDefinition[] }): Promise<AnkhSigner>
  signer(identity: string): AnkhSigner
  disconnect(identity: string): Promise<void>
}

interface AnkhSigner {
  readonly identity: string
  readonly nostr?: NostrSigner
  sign(record: RecordTemplate, definitions: KindDefinition[]): Promise<AnkhRecord>
  decrypt(record: AnkhRecord, definitions: KindDefinition[]): Promise<PlainRecord>
  derive(info: string): Promise<string>
  keyRecords(): Promise<AnkhRecord[]>
  issue?(params: { publicKey: string; allow?: Filter[]; definitions?: KindDefinition[]; name?: string; until?: string }): Promise<AnkhRecord>
  revoke?(params: { publicKey: string; allow?: Filter[] }): Promise<AnkhRecord>
}

interface NostrSigner {
  getPublicKey(): Promise<string>
  signEvent(event: NostrEventTemplate): Promise<NostrEvent>
  nip44: {
    encrypt(publicKey: string, plaintext: string): Promise<string>
    decrypt(publicKey: string, ciphertext: string): Promise<string>
  }
}
```

- `nostr` is §2.9's methods for that identity, in the form of
  [NIP-07](https://github.com/nostr-protocol/nips/blob/master/07.md)'s
  `window.nostr`, so what takes one takes the other. It's absent if the signer
  has none of them. It's there for an identity with no Nostr key too, as
  whether it has one takes asking; its methods then reject as `unsupported`.
- `issue` and `revoke` are absent if `connect` wouldn't list them in `methods`
  (§2.3). Of what `signer` returns, which has to answer at once, they may be
  there and reject as `unsupported`.
- `PlainRecord` has `{ $encrypted: … }` in the fields that were opened.
- `signer(identity)` asks nothing, for an identity the page saved. It throws
  `TypeError` on a non-identity; a lost one fails on use with
  `NotFoundError`.
- Each origin, iframes included, is a client. Opaque origins get no
  `window.ankh`.
- A signer MAY refuse `connect` from a worker with `not-allowed`.
- Providers SHOULD define `window.ankh` before page scripts run.

| Code | Rejects with |
| --- | --- |
| `invalid` | `TypeError` |
| `not-found` | `DOMException` `NotFoundError` |
| `not-allowed` | `DOMException` `NotAllowedError` |
| `unsupported` | `DOMException` `NotSupportedError` |
| `unavailable` | `DOMException` `InvalidStateError` |

## 6. Unix sockets

A stream socket at `$ANKH_SIGNER_SOCKET`, else
`~/.local/share/ankh/signer.sock`. One UTF-8 JSON object per line, at most
1 MiB with the newline. The signer greets first; the client MAY send one
hello before its first request; then §2's messages:

```json signer-hello
{"signer":"Example Signer"}
{"secret":"m5Kq…"}
```

- **Secrets.** When a client without one connects an identity, the response
  adds `secret` (32 random bytes, base64url) beside `result`. The client
  sends it in every later hello. The signer keeps its digest and OS user. A
  missing, unknown or other user's secret holds no identities.
- The signer MUST check peer credentials (`SO_PEERCRED`, `getpeereid`) and
  refuse users it doesn't serve, and SHOULD show the calling program when it asks.
- A bad line or a request without string `id` and `method` is `invalid`
  (`id` `null` if missing). An over-long line closes the connection.

## 7. Android

Intent action `ankh.action.SIGNER`; clients declare it under `<queries>` and
find signers with `PackageManager.queryIntentActivities`.

- **May ask:** start an activity for result, JSON in string extra `request`.
  `RESULT_OK` returns JSON in string extra `response`; `RESULT_CANCELED` or
  no `response` is `not-allowed`.
- **Silent:** the content provider `<package>.ankh`:

  ```kotlin
  contentResolver.call(Uri.parse("content://$pkg.ankh"), "request", null,
                       bundleOf("request" to json))
  ```

  It returns a `Bundle` with `response`, or without one if it must ask; the
  client then resends as an intent.
- The client name is the caller's package (`getCallingPackage`). A signer
  SHOULD tie permissions to its signing certificate.

## 8. Remote signers

A signer on another device, or on a server, is reached over a channel: records
on relays that only the two sides can read
([Remote signers](../kinds/channel-message.md#remote-signers)).

## 9. Asking the user (non-normative)

- Dialog right after a user action; otherwise a notification.
- Offer Allow once / Always / Don't allow, revocable.
- Start a scoped kind without `body` off, and a kind with `deletes`.
- For `auth` without `kinds`, say that it allows everything there, when
  connecting too.
- Show the kind's name, body, and any far-off time.

## 10. Security considerations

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
  publish is up to the key's `allow` ([03 §4.1](03-keys.md#41-limited-keys)).
- **The Nostr key is as weak as Nostr.** Whoever breaks its curve can sign as it
  and open what was encrypted to it. They learn nothing of the identity's keys:
  the default is a hash of the derivation key, which can't be turned back.
- `nostr-key` links the identity to a Nostr account for the client that asks,
  and so does any event it signs. That's why it asks.
- Remote: [Security considerations](../kinds/channel-message.md#security-considerations).

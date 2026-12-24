# 07 Signers

**TL;DR:** A **signer** holds an identity's secrets and signs for apps (its
**clients**). One set of methods, permissions and errors, over four
transports: browser (§5), Unix socket (§6), Android (§7), remote (§8).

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

Requests and responses are channel messages
([09 §3](09-channels.md#3-messages)):

```json
{ "id": "7", "method": "sign", "params": { "identity": "did:key:uoCQ1CJy…dKsw", "record": { … } } }
{ "id": "7", "result": { "id": "bafkreibbb2…e4", "author": "did:key:uoCQ1CJy…dKsw", … } }
{ "id": "7", "error": { "code": "not-allowed", "message": "the user declined" } }
```

- `id` is unique among requests in flight; responses come in any order.
- Unknown `params` members are ignored; a known one of the wrong type is
  `invalid`.
- Bytes are base64url ([01 §3](01-encoding.md#3-binary-values)).

| Method | Params | Result | Asks the user |
| --- | --- | --- | --- |
| `connect` | `permissions?`, `definitions?`, `client?`, `secret?` | `{ "identity": …, "key": …, "methods": […] }` | always |
| `disconnect` | `identity` | `true` | never |
| `sign` | `identity`, `record`, `definition?` | the signed record | unless allowed (§3) |
| `derive` | `identity`, `info` | a 32-byte secret, base64url | unless allowed (§3) |
| `decrypt` | `identity`, `record`, `definitions?` | the record, decrypted | unless allowed (§3) |
| `issue` | `identity`, `publicKey`, `allow?`, `name?`, `until?` | a key record | always; optional |
| `revoke` | `identity`, `publicKey`, `allow?` | a key record | always; optional |
| `nostr-key` | `identity` | a Nostr public key, hex | unless allowed (§3); optional |
| `nostr-sign` | `identity`, `event` | the signed event | unless allowed (§3); optional |
| `nostr-encrypt` | `identity`, `publicKey`, `plaintext` | a NIP-44 payload | unless allowed (§3); optional |
| `nostr-decrypt` | `identity`, `publicKey`, `ciphertext` | the plaintext | unless allowed (§3); optional |

Unknown methods, and optional ones the signer doesn't have, are `unsupported`.

### 2.1 `connect`

The user picks an identity (one already held is fine). `key` is the slot of
the key record of the signing key the signer will use. Declined:
`not-allowed`.

`methods` has the names of the optional methods (§2) the signer has for that
identity: `issue` and `revoke` take its root, say, which not every signer
holds. A client offers only what it finds there, rather than try. With
`nostr-key` there, whether the identity has a Nostr key still takes asking
(§2.7).

| Param | Means |
| --- | --- |
| `permissions` | Wanted permissions (§3) |
| `definitions` | Definitions of the kinds in `permissions` the signer may not know, such as the client's own. An invalid one is ignored |
| `client` | `{ "name", "url", "image" }`, all optional; the client's claim |
| `secret` | Remote pairing only (§8.2) |

The signer MUST ask, except for a remote pairing URI the user made (§8.2).
It shows `client` as a claim, under the client name; a browser signer MAY
ignore it. The answer doesn't say which permissions the user allowed.

### 2.2 `disconnect`

The client stops holding `identity`; its permissions are forgotten. Limited
keys it was issued stay valid until revoked.

### 2.3 `sign`

`record` is a **template**:

| Member | In the template |
| --- | --- |
| `kind`, `published`, `body` | Required |
| `updated`, `slot` | Required if addressable, else forbidden |
| `space`, `prev`, `expires`, `nonce` | As in the record |
| `author`, `key` | Optional: filled if absent, checked if present |
| `id`, `sig` | Forbidden |

The client sets time and slot ([08 §4](08-conventions.md#4-storage-references-and-slots)).
For proof of work ([04 §1.3](04-records.md#13-proof-of-work)) it sets
`author` and `key` too, fixing the id.

The signer needs the kind's definition ([04 §3](04-records.md#3-kinds)): one
it ships with (SHOULD be every kind
[04 §7](04-records.md#7-kinds-this-specification-defines) lists), one it has
fetched ([05 §6.1](05-relays.md#61-serving-definitions)), or `definition`, which
must hash to `kind` ([04 §3.1](04-records.md#31-kind-ids)) or is `invalid`.
None: `unsupported`.

The signer:

1. Refuses with `invalid` a forbidden member, or `author` ≠ `identity`.
2. Picks a signing key for the identity: issued, unrevoked, before `until`,
   and if limited, allowing this record
   ([03 §1.1](03-keys.md#11-limited-keys)). None: `unavailable`. If the
   template names another key: `key-changed`.
3. Fills in `author` and `key`, computes `id` and `sig`, and MUST check the
   result is valid ([04 §2](04-records.md#2-validation)), else `invalid`. So
   `sign` never makes a `key` record, which only the root signs: that's
   `issue` (§2.5).

It doesn't check the time. It SHOULD make sure its
key record is on the identity's relays ([05 §3](05-relays.md#3-keys)).

**Scope:** a definition's `scope` has the paths to what matters most in its
records, body fields or the slot ([04 §3.2](04-records.md#32-definitions)):
`auth`'s is `body.url` ([12 §1](12-http-auth.md#1-the-auth-record)). The signer
asks in terms of the values there, and permissions can be narrowed to them
(§3). For an `auth` record with `request`
([12 §4](12-http-auth.md#4-one-request)), it SHOULD show that too.

**Confirming.** If the kind's definition has `confirm`
([04 §3.2](04-records.md#32-definitions)), the signer MUST ask every time,
whatever was allowed (§3), and show what it signs. For an
`encryption-key`, say, it SHOULD tell the user that whoever made the key can
read what is encrypted to them from then on.

**Deletions.** When a record deletes others
([04 §6](04-records.md#6-deletion)), whatever its kind's name, the signer
MUST say so when it asks, and how many. If it deletes all of an identity's
([04 §6.1](04-records.md#61-deleting-everything)), the signer MUST ask every
time, whatever was allowed (§3), and say that everything goes, everywhere or
in which space, and can't be brought back.

### 2.4 `derive`

A secret stable per identity, client and `info`, across signers.

```
secret = HKDF-SHA256(ikm  = the identity's derivation key,
                     salt = "",
                     info = "ankh/v1/derive" ‖ 0x00 ‖ UTF-8(namespace) ‖ 0x00 ‖ UTF-8(info),
                     length = 32)
```

- Derivation key: [02 §4](02-identity.md#4-managing-keys-non-normative).
  None: `unsupported`.
- `info`: 1 to 256 characters, no NUL; else `invalid`.
- `namespace` comes from the transport, never from `params`.
- A client reaches only what is under `ankh/v1/derive`. Every other label
  starting `ankh/v1/` is this specification's, such as `ankh/v1/nostr` (§2.7).
  What a signer or system derives for itself from the derivation key MUST have
  the `info` `"ankh/v1/signer" ‖ 0x00 ‖ UTF-8(name)`, with a `name` of its
  choice.

| Transport | `namespace` |
| --- | --- |
| Browser | the origin |
| Android | `android:` + package name |
| Unix socket, remote | origin of `client.url`; none: `invalid` (a claim, §10) |

### 2.5 `issue` and `revoke`

Optional, for signers holding the root. They return key records
([03](03-keys.md)) signed by the root, for the client to publish.

- **`issue`**: issues `publicKey` ([01 §5](01-encoding.md#5-keys)) with `name` and `until`
  ([03 §1](03-keys.md#1-the-key-record)), or a new version if issued, which renews
  the key, or with `until` now retires it. With
  `allow`, the key is limited ([03 §1.1](03-keys.md#11-limited-keys)), shown
  to the user in words. A signer that supports `issue` MUST support `allow`;
  the client checks the returned `allow`.
- **`revoke`**: revokes `publicKey` as `compromised`
  ([03 §4](03-keys.md#4-changing-and-revoking-keys)). The signer SHOULD say
  that what the key signed stays, but new relays won't take it
  ([03 §5](03-keys.md#5-what-relays-and-clients-do)).

The signer MUST ask every time; no permission covers these. New versions
follow [03 §4](03-keys.md#4-changing-and-revoking-keys).

### 2.6 `decrypt`

Opens what a record holds for the identity:

- **`encrypted` fields**, if the identity is its author: what people keep for
  themselves, such as notes or settings
  ([06 §2.2](06-encryption.md#22-encrypted-fields)).
- **`sealed` fields**, if they're to the identity: records others sent it,
  such as the message in a wrap ([06 §2.1](06-encryption.md#21-sealed-fields)).

It returns the record with only those fields changed:

```json
{ "id": "8", "method": "decrypt", "params": { "identity": "did:key:uoCQ1CJy…dKsw", "record": { "author": "did:key:uoCQ1CJy…dKsw", "kind": "<example-notes>", "body": { "key": "bafkreid7…", "notes": "kJ8x…" }, … } } }
{ "id": "8", "result": { "author": "did:key:uoCQ1CJy…dKsw", "kind": "<example-notes>", "body": { "key": "bafkreid7…", "notes": { "$encrypted": { "text": "Buy milk" } } }, … } }
```

```json
{ "id": "9", "method": "decrypt", "params": { "identity": "did:key:uoCQ1CJy…dKsw", "record": { "author": "did:null:null", "kind": "<wrap>", "body": { "to": "did:key:uoCQ1CJy…dKsw", "ciphertext": "gQsL…", … }, … } } }
{ "id": "9", "result": { "author": "did:null:null", "kind": "<wrap>", "body": { "to": "did:key:uoCQ1CJy…dKsw", "ciphertext": { "$encrypted": { "author": "did:key:uoCQVf6g…tppw", "kind": "<message>", "body": { "content": "Lunch?", … }, "sig": "…", … } }, … }, … } }
```

`record` is a record, or any object with its `author`, `kind` and `body`. The
signer needs the definition of its kind, and of the kind of each record sealed
in it: ones it has, as for `sign` (§2.3), or in `definitions`. It finds what to
open by the types of the fields, never by the kind's id
([04 §3.3](04-records.md#33-types)). It:

1. Opens each field that is for the identity, and checks what's in it. If one
   fails, or there is none: `invalid`, without asking. Without the key, or a
   definition: `unsupported`.
2. Finds the kinds the client needs: the record's own, for an `encrypted`
   field; for a `sealed` one, **the kind of the record inside**, not the one
   it's in.
3. Unless the client may decrypt them all (§3), asks the user, naming each by
   its definition's `name`.

A client can't lie about what it's opening: a field opens only in the kind and
place it was made for, and what's sealed says its own kind.

- It doesn't check signatures. A client SHOULD validate a record, and MUST
  validate one that was sealed in it, before using what's there
  ([04 §2](04-records.md#2-validation)).
- A decrypted record isn't valid. To edit one with `encrypted` fields, change
  it, encrypt them again, drop `id`, `key` and `sig`, and `sign` it. A field
  left as it was needn't be opened. A record that was sealed is valid as it is.
- There's no method to encrypt or seal: it takes no secret, so clients do it
  ([06 §2](06-encryption.md#2-sealing)).

### 2.7 Nostr

Optional: a signer may give each identity one **Nostr key**, to sign
[Nostr](https://github.com/nostr-protocol/nips) events with. Apps can then use
what takes a Nostr signature, such as
[Blossom](https://github.com/hzrd149/blossom/blob/master/buds/11.md) servers,
or post to Nostr as well.

By default its secret key is

```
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

```json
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

## 3. Permissions

| Permission | Allows, without asking |
| --- | --- |
| `{ "method": "sign", "kind": "<post>" }` | `sign`, that kind |
| `{ "method": "sign", "kind": "<auth>", "body": { "url": "https://relay.example.com" } }` | `sign`, that kind, these scope values |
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
- **Ignored, not refused:** no valid `kind`; unknown kinds; `sign` for a kind
  with `confirm` (§2.3); `issue`, `revoke`, `connect`, `disconnect`; unknown
  methods; non-objects; duplicates; entries past 100; unknown members.
- **`slot`** and **`body`** hold values for paths in the kind's `scope`, of the
  right types, or the entry is dropped. Without them, every value is allowed.
- **`space`**: absent means outside spaces only; a space address
  ([10 §1](10-spaces.md#1-the-space-record)), that space; `true`, any space;
  anything else drops the entry.
- **`sign` for `auth`** needs a `body` with `url`, or the entry is dropped: it
  would let the client sign in anywhere as the user
  ([12 §6](12-http-auth.md#6-signing-in-anywhere)). A signer MUST NOT offer
  that either.
- A rule for one scope value overrides the rule for the kind.
- **`decrypt`** needs a `kind` with an `encrypted` field, or one that `sealed`
  fields hold ([06 §2.1](06-encryption.md#21-sealed-fields)), or the entry is
  dropped. So `message`, not `wrap`: a client that reads messages doesn't get
  everything wrapped. **No permission covers every kind**, and a signer MUST NOT offer
  one. Permission to `sign` a kind doesn't let a client decrypt it.
- **`nostr-sign`** needs a `kind`, an integer from 0 to 65535 other than 62
  (§2.7), or the entry is dropped. No permission covers every kind, and a signer
  MUST NOT offer one. For kind 5, it MUST say that it lets the client delete.
- **`nostr-decrypt`** can't be narrowed: a NIP-44 payload doesn't say what it's
  for. The signer MUST say that it opens all the user's private messages and
  lists on Nostr.
- Any `nostr-` permission also allows `nostr-key`.
- When a permission's kind has a field with `deletes`
  ([04 §3.3](04-records.md#33-types)), the signer MUST say that it lets the
  client delete. It never covers deleting all of an identity's records (§2.3).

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
  sign(record: RecordTemplate, definition?: KindDefinition): Promise<AnkhRecord>
  decrypt(record: AnkhRecord, definitions?: KindDefinition[]): Promise<PlainRecord>
  derive(info: string): Promise<string>
  issue?(params: { publicKey: string; allow?: Filter[]; name?: string; until?: string }): Promise<AnkhRecord>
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

- `nostr` is §2.7's methods for that identity, in the form of
  [NIP-07](https://github.com/nostr-protocol/nips/blob/master/07.md)'s
  `window.nostr`, so what takes one takes the other. It's absent if the signer
  has none of them. It's there for an identity with no Nostr key too, as
  whether it has one takes asking; its methods then reject as `unsupported`.
- `issue` and `revoke` are absent if `connect` wouldn't list them in `methods`
  (§2.1). Of what `signer` returns, which has to answer at once, they may be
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

```json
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

Over a channel ([09](09-channels.md)) with protocol `signer`; the signer is
the service. Only the client sends requests; no notifications. One channel
serves every identity the client holds. Connection identities are never the
user's.

### 8.1 Pairing URIs

See [09 §5](09-channels.md#5-pairing). The signer shows `ankh+signer:`; the
client shows `ankh+connect:`:

```
ankh+signer:<the signer's connection identity>?relay=<relay>&secret=<secret>
ankh+connect:<the client's connection identity>?protocol=signer&relay=<relay>&secret=<secret>&name=…&url=…&image=…&permissions=…
```

`name`, `url` and `image` are §2.1's `client`; `permissions` is §3's array
as JSON. It has no `definitions`, so the signer asks later about kinds it
doesn't know.

### 8.2 Pairing

- **`ankh+signer:`**: the client sends `connect` with the URI's `secret`.
  The signer asks, unless the user made the URI for one identity with
  permissions set.
- **`ankh+connect:`**: a `connect` from the URI's `client` and
  `permissions`. The signer asks, then answers
  `{ "identity": …, "key": …, "methods": […], "secret": … }`.

Later `connect`s on the channel need no secret.

## 9. Asking the user (non-normative)

- Dialog right after a user action; otherwise a notification.
- Offer Allow once / Always / Don't allow, revocable.
- Start a scoped kind without `body` off, and a kind with `deletes`.
- Show the kind's name, body, and any far-off time.

## 10. Security considerations

- Unix socket and remote client names prove continuity, not identity. Their
  `client.url`, and so their `derive` namespace, is a claim: a program
  claiming another app's `url` gets its secrets once connected. Signers
  SHOULD show it as unverified and ask before `derive` unless allowed.
- **Encryption is as private as the kind the app chose.** One that keeps a seed
  in a `notes` kind lets whoever may decrypt `notes` have it. That app had the
  seed anyway.
- Permission to `sign` a kind lets a client replace what it can't read, such
  as another app's notes. Signers SHOULD say so for kinds with `encrypted`
  fields.
- `confirm` binds signers. A client issued a key of its own signs without
  one, so what it can publish is up to the key's `allow`
  ([03 §1.1](03-keys.md#11-limited-keys)). Signers SHOULD say so in `issue` when
  that takes in kinds with `confirm`.
- **The Nostr key is as weak as Nostr.** Whoever breaks its curve can sign as it
  and open what was encrypted to it. They learn nothing of the identity's keys:
  the default is a hash of the derivation key, which can't be turned back.
- `nostr-key` links the identity to a Nostr account for the client that asks,
  and so does any event it signs. That's why it asks.
- Remote: [09 §6](09-channels.md#6-security-considerations).

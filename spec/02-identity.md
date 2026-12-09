# 02 Identities and keys

An Ankh **identity** is an SLH-DSA public key, the **root key**. It is the
`author` of everything the user publishes, and it never changes.

The root signs only one kind of event: **key events**, which issue the keys
that sign everything else ([03](03-keys.md)). Everyday signatures are
Falcon-512, about 700 bytes, so ordinary events stay small. The root's large
signatures appear only on key events, which a client fetches once per key and
caches. There is no identity document.

## 1. The identity

The identity is an `slh128s` public key ([01 §4](01-encoding.md#4-algorithms)),
32 bytes, written in events as 64 lowercase hexadecimal characters, the same
form as a digest. For people, it is written in bech32m as `ankh1…`
([01 §8](01-encoding.md#8-display-formats)).

Nothing is published to create an identity. It exists as soon as its first
key event does.

The root key can never be replaced. Whoever holds its secret controls the
identity: if the secret is lost, the identity can never issue another key; if
it's stolen, the thief can issue keys and revoke the owner's. The root is
needed only to issue and revoke keys, so it can be kept offline (§5).

## 2. Keys

| Key | Algorithm | Public? | Does |
| --- | --- | --- | --- |
| **Root key** | `slh128s` | yes: it is the identity | signs key events, and nothing else |
| **Signing keys** | `falcon512` | yes, in key events | sign everything else; an identity can have any number, such as one per device |
| **Encryption key** | `mlkem768` | yes, in an `encryption-key` event ([06](06-encryption.md#2-encryption-keys)) | receives private messages |

Any signing key the identity has issued and not revoked signs for the whole
identity. Only the root can issue or revoke signing keys; a signing key can't
issue another.

## 3. How an event proves its author

A **key event** is signed by the root, so the `author` it names is the key
that checks its signature ([03 §2](03-keys.md#2-checking-a-key-event)).

Every other event carries in `key` the key digest of the signing key that
signed it ([04 §1](04-events.md#1-format)):

```json
{
  "author": "75b1…c5e1",
  "key": "704f…c72a",
  "sig": "…666 bytes…",
  …
}
```

The signing key itself is in the key event at the address (`author`, `key`,
the key digest): its slot is the key digest of the key it issues
([03 §1](03-keys.md#1-the-key-event)). A verifier fetches that key event once
([05 §3](05-relays.md#3-keys)), checks it, and checks the event's signature
with the key it issues. It caches the key event, so later events signed with
the same key need nothing more.

## 4. What Ankh does not do

- **No recovery.** Whoever holds the root key controls the identity, as on
  Nostr.
- **No thresholds and no witnesses.** One root issues every key.
- **No chains of keys.** Only the root issues keys.

## 5. Managing keys (non-normative)

A client can derive the root from a seed, for example a 24-word BIP-39
mnemonic, so the seed is the only thing to back up:

```
root key     = SLH-DSA.keygen( HKDF-SHA256(seed, info = "ankh/v1/root") )
signing n    = Falcon.keygen(  HKDF-SHA256(seed, info = "ankh/v1/key/"        ‖ n) )
encryption n = ML-KEM.keygen(  HKDF-SHA256(seed, info = "ankh/v1/encryption/" ‖ n) )
```

The seed only has to be at hand to issue or revoke a key. Clients SHOULD keep
it away from everyday devices where they can: for example, a new device makes
its own signing key and shows it, and the device that holds the seed issues it
with a key event. Each device then has its own key, and losing one means
revoking that key, not the identity.

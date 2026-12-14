# 06 Encryption

Messages already sent with Nostr's NIP-04 and NIP-44 used elliptic-curve key
agreement. Anyone who recorded them can decrypt them once the curves fall, and
nothing can fix that now. Ankh encrypts with ML-KEM only.

> **Status:** how messages are encrypted and delivered is not yet specified
> ([to do](../docs/todo.md#direct-messages-and-giftwraps)). Groups (§3) are less settled than the
> rest of the draft.

## 1. Principles

- Encryption keys are separate from signing keys, and published in an
  ordinary event, so they can change often without a key event.
- There is no hash-based way to encrypt, so encryption is the one place Ankh
  relies on something other than SHA-256. It uses ML-KEM-768, NIST's
  standard. Which algorithm to use long-term is an
  [open question](../docs/rationale.md#open-questions).
- No elliptic curves, not even in a hybrid. A hybrid with X25519 would add
  complexity and no protection against the adversary Ankh is built for.

## 2. Encryption keys

Kind `encryption-key`, with slot `""`, publishes an identity's encryption key:

```json
{
  "kind": "encryption-key",
  "slot": "",
  "prev": ["…"],
  "body": {
    "kem": "did:key:z9LY…"
  },
  …
}
```

- The body has exactly one field, `kem`, with an ML-KEM-768 key as a `did:key`
  ([01 §5](01-encoding.md#5-keys-and-key-digests)).
- To change the key, the identity publishes a new version at the same
  address. Clients SHOULD change it at least monthly, and keep old
  decapsulation keys only as long as they need to read old messages.
- All of the identity's devices share the decapsulation key.

To send to an identity, a sender fetches its `encryption-key` event.

## 3. Groups

Group messaging uses MLS ([RFC 9420](https://www.rfc-editor.org/rfc/rfc9420)),
as [Marmot](https://github.com/marmot-protocol/marmot) already does on Nostr,
with an MLS cipher suite that uses ML-KEM-768 for HPKE and the signing
algorithm of [01 §4](01-encoding.md#4-algorithms) for signatures. A member's credential carries their identity and one of its
signing keys, which other members check against its key event as they check
any event's key. The cipher suite and the event kinds that carry MLS messages
are not yet specified.

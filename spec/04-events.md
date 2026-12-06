# 04 Events

Events are what users publish: posts, profiles, reactions, follow lists and
everything else. They have Nostr's shape, with three differences: the author
is an identity rather than a key, the event names the device that signed it,
and it refers to the key state that authorized that device.

## 1. Format

| Member | Type | Description |
| --- | --- | --- |
| `id` | digest | `D(event; id, sig)`. |
| `author` | digest | The author's identity. |
| `device` | digest | The device id of the signing key. |
| `kel` | `[integer, digest]` | `[seq, digest]` of the author's key state the signer relied on. |
| `created_at` | integer | Timestamp. |
| `kind` | integer | `0` to `65535`. |
| `tags` | array of arrays of strings | As in Nostr; each tag has at least one element. |
| `content` | string | |
| `sig` | base64url | The device's signature over `id`, context `ankh/v1/event`. |

An event MUST NOT contain any other member.

```json
{
  "id": "5c83…e1",
  "author": "e3b0…55",
  "device": "8a1f…0c",
  "kel": [3, "d41d…7e"],
  "created_at": 1765070000123,
  "kind": 1,
  "tags": [["p", "77aa…19"]],
  "content": "Hello, quantum world.",
  "sig": "…"
}
```

The `kel` reference lets a verifier fetch exactly the key state it needs, and
tells it when a relay's copy of the KEL is behind. Clients SHOULD refer to the
newest accepted state they know.

## 2. Validation

An event is **valid** when:

1. It is well formed ([01](01-encoding.md) and §1), within the size limit, and
   `id` is correct.
2. The author's KEL, chosen by [03 §5](03-witnesses.md#5-fork-choice),
   contains an accepted event at `kel[0]` whose `digest` is `kel[1]`, and the
   identity isn't disputed or abandoned at or before `kel[0]`.
3. `device` is an active device in the state at `kel[0]`.
4. `sig` verifies with that device's key.
5. The device's removal, if any, allows it (§4).

If the verifier can't get the KEL up to `kel[0]`, the event is **unresolved**.
It is neither valid nor invalid until the KEL turns up. Relays and clients
SHOULD fetch it ([05 §3](05-relays.md#3-key-event-logs)).

## 3. Identity, not keys

`author` never changes, whatever happens to the keys. Everything that points
at a user uses it: `p` tags, filters, follow lists, mentions, zaps, names. A
user's devices are interchangeable: a profile set on the phone can be replaced
from the laptop, and a deletion from any device applies to events from all of
them.

## 4. Revoked devices

A device removed by a `dev` event at `seq` *m* ([02 §2.3](02-identity.md#23-dev-device-changes))
can't sign events that refer to a state at *m* or later, because it isn't
active there. Its events that refer to earlier states are judged by the
removal's reason:

- **`retired`**: they stay valid. Use this for a device that was wiped or
  replaced and whose key was destroyed.
- **`compromised`**: they are valid only if their `id` is in a checkpoint blob
  anchored anywhere in the accepted KEL ([02 §2.4](02-identity.md#24-ixn-interaction)).
  Anyone holding a stolen key can sign events that claim old dates and old key
  states, so only checkpoints can tell the owner's events from the thief's.

To check a checkpoint, a verifier fetches the blob by its hash from Blossom
servers (the author's list, kind `10063`, or any other), checks it hashes to
the anchored digest and has `count` ids, and looks the event's id up in it.

Clients SHOULD checkpoint before revoking a device as compromised when they
can, so the owner's history survives.

## 5. Kinds and tags

Ankh adopts the [Nostr kind registry](https://github.com/nostr-protocol/nips#event-kinds)
and the meaning of tags and kinds that NIPs give them, with these changes:

- Wherever a NIP puts a public key (the `p` tag, the middle part of an `a` tag,
  `authors` in a filter, keys in lists), Ankh puts an identity.
- **Replaceable** (`10000`–`19999`, `0`, `3`) and **addressable**
  (`30000`–`39999`) events are keyed by `author`, not device: the newest
  `created_at` across all of the identity's devices wins, ties going to the
  lowest `id`.
- **Deletion** (kind `5`, NIP-09) applies to events with the same `author`,
  from any device.
- **Ephemeral** events (`20000`–`29999`) work as in Nostr.
- These NIPs don't apply, because Ankh replaces them: NIP-04 and NIP-44
  encryption, NIP-17 and NIP-59 sealing and gift wrapping ([06](06-encryption.md)
  replaces them), NIP-26 delegation (devices replace it), NIP-46 remote
  signing (it may come back for controller keys), and NIP-05 (replaced by
  [07](07-names.md)).
- NIP-03 OpenTimestamps attestations (kind `1040`) work on Ankh events
  unchanged.

### 5.1 Kinds Ankh defines

| Kind | Name | Defined in |
| --- | --- | --- |
| `30776` | Device encryption keys | [06 §2](06-encryption.md#2-device-encryption-keys) |
| `1776` | Nostr migration claim (published on Nostr) | [08 §2](08-nostr-migration.md#2-the-claim) |

These numbers are provisional until registered.

# 02 Identity and key event logs

An Ankh **identity** is the digest of its first key event. Everything about
which keys speak for the identity is recorded in its **key event log** (KEL):
a short, append-only, hash-linked chain of signed key events. Anyone holding
the KEL can check it back to the identity with no help from anyone, so any
relay can store and serve it.

## 1. Roles

| Role | Algorithm | Kept | Does |
| --- | --- | --- | --- |
| **Controller keys** | `slh128s` | on the user's devices and backups, used rarely | sign key events: add and remove devices, checkpoints, rotations |
| **Next keys** | `slh128s` | secret; only their digests are published | become the controller keys at the next rotation |
| **Device keys** | `mldsa44` or `mldsa65` | one per device, never leaves it | sign events (posts, reactions, follows...) |
| **Witnesses** | `mldsa44` or `mldsa65` | run by relays the user picks | receipt key events, refusing forks ([03](03-witnesses.md)) |

A typical identity has three controller keys with a threshold of two: one on
the phone, one on the laptop, one in a written-down backup. Any two can manage
the identity. Losing one costs nothing.

## 2. Key events

All key events have these members:

| Member | Type | Description |
| --- | --- | --- |
| `v` | integer | Protocol version. MUST be `1`. |
| `type` | string | `icp`, `rot`, `dev` or `ixn`. |
| `identity` | digest | The identity this event belongs to. Absent in `icp`. |
| `seq` | integer | Position in the KEL, starting at `0` for `icp`. |
| `prev` | digest | The `digest` of the key event at `seq - 1`. Absent in `icp`. |
| `created_at` | integer | Timestamp. MUST NOT be lower than that of the previous event. |
| `digest` | digest | `D(event; digest, sigs)`. |
| `sigs` | array | Controller signatures (§2.5). |

Each type adds members of its own, listed below. A key event MUST NOT contain
any other member.

### 2.1 `icp`: inception

The first event, at `seq` 0. The identity is its digest:

```
identity = D(icp; digest, sigs)
```

| Member | Type | Description |
| --- | --- | --- |
| `keys` | array of typed keys | Controller keys, 1 to 8, distinct, all `slh128s`. |
| `threshold` | integer | How many controller keys must sign, `1` to `len(keys)`. |
| `next` | array of digests | Key digests of the next controller keys, 1 to 8, distinct. |
| `next_threshold` | integer | How many next keys must sign the next rotation, `1` to `len(next)`. |
| `witnesses` | array of witness objects | 0 to 16, distinct keys. |
| `witness_threshold` | integer | Receipts needed, `0` to `len(witnesses)`. |
| `devices` | array of device objects | Devices authorized from the start, 0 to 64. |

The `icp` is signed by its own `keys` (§2.5).

Example (keys and signatures shortened):

```json
{
  "v": 1,
  "type": "icp",
  "seq": 0,
  "created_at": 1765065600000,
  "keys": ["slh128s:3q2-7w…", "slh128s:yv66vg…", "slh128s:AAECAw…"],
  "threshold": 2,
  "next": [
    "4f3c…a1", "9b20…7e", "c0de…05"
  ],
  "next_threshold": 2,
  "witnesses": [
    { "key": "mldsa44:…", "url": "wss://relay.example.com" },
    { "key": "mldsa44:…", "url": "wss://relay.example.org" },
    { "key": "mldsa44:…", "url": "wss://witness.example.net" }
  ],
  "witness_threshold": 2,
  "devices": [
    { "key": "mldsa44:…", "label": "Phone" }
  ],
  "digest": "e3b0…55",
  "sigs": [
    { "i": 0, "sig": "…" },
    { "i": 1, "sig": "…" }
  ]
}
```

### 2.2 `rot`: rotation

Replaces the controller keys with the next keys committed in the previous
state, commits to new next keys, and replaces the witness list.

| Member | Type | Description |
| --- | --- | --- |
| `keys` | array of typed keys | The new controller keys, 1 to 8, distinct, all `slh128s`. |
| `threshold` | integer | As in `icp`. |
| `next` | array of digests | 0 to 8 distinct key digests. Empty abandons the identity (§2.6). |
| `next_threshold` | integer | `1` to `len(next)`, or `0` if `next` is empty. |
| `witnesses` | array of witness objects | The new witness list (it may be unchanged). |
| `witness_threshold` | integer | As in `icp`. |

A `rot` is signed by its own `keys`. It is authorized when **both**:

1. **It reveals committed keys.** The keys that signed, counting only those
   whose key digest appears in the previous state's `next`, number at least the
   previous state's `next_threshold`.
2. **It meets its own threshold.** The keys that signed number at least the
   new `threshold`.

`keys` MAY include keys that were not committed (to add a controller), but
they don't count toward rule 1. Unrevealed entries of the previous `next` MAY
be carried over into the new `next`.

Because only digests of next keys are ever published, breaking the current
controller keys, or even breaking SLH-DSA itself, does not let an attacker
rotate. Rotating needs preimages of the committed digests.

### 2.3 `dev`: device changes

| Member | Type | Description |
| --- | --- | --- |
| `add` | array of device objects | Devices to authorize, 0 to 64. |
| `remove` | array of removal objects | Devices to revoke, 0 to 64. |

At least one of `add` and `remove` MUST be non-empty. Signed by the current
controller keys.

A **removal object** is:

| Member | Type | Description |
| --- | --- | --- |
| `device` | digest | The device id to remove. MUST be active. |
| `reason` | string | `retired` or `compromised`. |

What each reason means for the device's events is defined in
[04 §4](04-events.md#4-revoked-devices). A device id that has been removed can
never be added again. A later `dev` MAY change a `retired` device to
`compromised` by removing it again; the reverse is not allowed.

### 2.4 `ixn`: interaction

Anchors data in the KEL with the authority of the controller keys.

| Member | Type | Description |
| --- | --- | --- |
| `anchors` | array of anchor objects | 1 to 64. |

Signed by the current controller keys. An anchor object has a `type` member.
This version defines two types. Implementations MUST keep anchors of unknown
types (they are covered by the digest) and otherwise ignore them.

**`checkpoint`**: vouches for a set of the identity's events.

| Member | Type | Description |
| --- | --- | --- |
| `type` | string | `checkpoint` |
| `blob` | digest | `H` of the **checkpoint blob**: the ids of the vouched events as raw 32-byte values, sorted in ascending byte order, with no duplicates, concatenated. |
| `count` | integer | Number of ids in the blob, at least 1. |

The blob is published on Blossom servers, where it is fetched by its hash.
Checkpoints keep a device's events valid after the device is revoked as
compromised ([04 §4](04-events.md#4-revoked-devices)). Clients SHOULD
checkpoint periodically, for example once a month or every thousand events.

**`nostr`**: links a Nostr key that migrated to this identity. Defined in
[08](08-nostr-migration.md).

### 2.5 Signatures on key events

`sigs` is an array of `{ "i": <integer>, "sig": <base64url> }`, sorted by `i`
ascending, with no repeated `i`. Each `i` indexes a **signing key list**:

| Type | Signing key list |
| --- | --- |
| `icp`, `rot` | the event's own `keys` |
| `dev`, `ixn` | the current state's `keys` (from the previous event) |

Each `sig` is a signature by that key over the event's `digest`, in context
`ankh/v1/key-event` ([01 §6](01-encoding.md#6-signatures)). Every signature
MUST verify; an event carrying a bad signature is invalid even if the good
ones meet the threshold.

For `icp`, `dev` and `ixn`, the number of signatures MUST be at least the
current `threshold` (for `icp`, its own). `rot` follows §2.2.

### 2.6 Abandonment

A `rot` with an empty `next` abandons the identity: no key event after it is
valid. Events that refer to the abandoning state are invalid; events that
refer to earlier states keep their usual validity. Clients SHOULD show an
abandoned identity as closed. Abandoning is permanent and is meant for
retiring an identity on purpose.

## 3. Device and witness objects

A **device object**:

| Member | Type | Description |
| --- | --- | --- |
| `key` | typed key | `mldsa44` or `mldsa65`. |
| `label` | string | Optional. Shown to the user, at most 64 characters. |

The **device id** is `kd(key)`.

A **witness object**:

| Member | Type | Description |
| --- | --- | --- |
| `key` | typed key | `mldsa44` or `mldsa65`. |
| `url` | string | A `wss://` URL where the witness can be reached. A hint only. |

The **witness id** is `kd(key)`. A witness is identified by its key, not its
URL, and has no KEL of its own. To change a witness's key, the controller
rotates with a new witness list.

## 4. State

Applying a KEL's events in order gives its **state** at each `seq`:

| Field | Set by |
| --- | --- |
| `identity`, `seq`, `digest` | every event |
| `keys`, `threshold`, `next`, `next_threshold` | `icp`, `rot` |
| `witnesses`, `witness_threshold` | `icp`, `rot` |
| active devices (id → device object) | `icp` adds; `dev` adds and removes |
| removed devices (id → reason, `seq` of removal) | `dev` |
| checkpoints (blob, count, `seq`) | `ixn` |
| nostr links | `ixn` |
| abandoned | `rot` with empty `next` |

Events refer to a state by `[seq, digest]` ([04](04-events.md)), so
implementations keep every state, not only the last.

## 5. Validating a KEL

Given a list of key events, a verifier checks:

1. Each event is well formed (this document and [01](01-encoding.md)),
   including member types, counts, distinctness and size.
2. Event 0 is an `icp` and its digest is the identity being resolved.
3. Each later event has `identity` equal to it, `seq` one more than the
   previous event, `prev` equal to the previous `digest`, and `created_at` no
   lower than the previous one.
4. Each `digest` is correct.
5. The state before the event isn't abandoned.
6. Signatures are valid and authorized (§2.2, §2.5).
7. For `dev`: every added device id is new (never active, never removed) and
   every removed id is active, or is `retired` and being marked `compromised`.

Checking that the KEL is *witnessed*, and choosing between forks, is in
[03](03-witnesses.md).

## 6. Managing keys (non-normative)

A client can derive each controller slot's chain of keys from one seed:
the key for slot `s` at generation `g` comes from `HKDF-SHA256(seed, info =
"ankh/v1/controller" || s || g)`. Then a backup is a single seed (for example
24 words), and the next key for a rotation can be recreated from it.

Typical operations:

| The user... | Key event |
| --- | --- |
| signs in on a new phone | `dev` adding it, approved on another device that holds a controller key |
| loses a phone | `dev` removing it as `compromised`, after an `ixn` checkpoint if one is due |
| thinks a controller key leaked | `rot` |
| changes relays that witness them | `rot` with a new witness list |
| moves to a new signature algorithm | `dev` adding new device keys, `rot` once controller algorithms change |

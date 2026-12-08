# 03 Rotation

Rotating replaces a user's signing key, and their rotation key, without
changing their identity. Users rotate when a signing key may have leaked, when
a signature algorithm weakens, or to vouch for their history (§5).

Only the holder of the current rotation key can rotate. It has never been
published, only its hash, so breaking or stealing the signing key doesn't help
anyone rotate.

## 1. The rotation event

A rotation is an event ([04](04-events.md)) of kind `rotation`, with these
differences from other events:

| Member | In a rotation |
| --- | --- |
| `slot` | `""`. All of an identity's rotations are versions of one address. |
| `key` | The **rotation key** being used, an `slh256s` typed key. Its digest is the commitment made by the previous step. |
| `next` | The commitment to the next rotation key: `kd` of a new `slh256s` key. Required. |
| `rotation` | Not allowed. |
| `prev` | The id of the previous rotation. Absent on the identity's first rotation. |
| `expires` | Not allowed. |
| `sig` | Made with the rotation key, in context `ankh/v1/rotation` ([01 §6](01-encoding.md#6-signatures)). |

Its tags:

| Tag | Required | Meaning |
| --- | --- | --- |
| `["signing", <typed key>]` | exactly one | The new signing key (`slh128s` or `slh128f`). It may be the same as the current one. |
| `["from", <digest>]` | exactly one on the first rotation; none on later ones | `kd` of the identity's first signing key, so the rotation can be checked against the identity. |
| `["compromised"]` | optional, at most one | The signing key being replaced may have leaked (§4). |
| `["checkpoint", <digest>, <count>]` | optional, any number | Events the user vouches for (§5). |

`content` MAY say why the user rotated. Example, a first rotation:

```json
{
  "id": "8c2e…a417",
  "author": "75b1…c5e1",
  "key": "slh256s:Q3x8…",
  "next": "9a0f…33c1",
  "created_at": 1767000000000,
  "kind": "rotation",
  "slot": "",
  "tags": [
    ["signing", "slh128s:9yQ0d4Lm…"],
    ["from", "41b9…7d02"],
    ["compromised"],
    ["checkpoint", "5d1c…a9e0", "812"]
  ],
  "content": "Lost my phone.",
  "sig": "…"
}
```

## 2. Generations

Each rotation starts a new **generation**:

| Generation | Signing key | Commitment to the next rotation key |
| --- | --- | --- |
| 0 | the first signing key | the identity's commitment |
| 1 | the first rotation's `signing` tag | the first rotation's `next` |
| *n* | rotation *n*'s `signing` tag | rotation *n*'s `next` |

Events signed in generation 0 carry `next`; later ones carry the id of the
rotation that started their generation in `rotation` ([02 §3](02-identity.md#3-how-an-event-proves-its-author)).

## 3. Checking a chain

A rotation is **valid** when it is a well-formed event and:

1. **It reveals the committed key.**
   - On the first rotation (no `prev`):
     `H("ankh/v1/identity" ‖ from ‖ kd(key)) == author`.
   - On later rotations: `prev` is a valid rotation with the same `author`,
     and `kd(key)` equals that rotation's `next`.
2. `sig` verifies with `key` in context `ankh/v1/rotation`.
3. If it has `["compromised"]`, its `signing` key differs from the one it
   replaces.

A verifier gets an identity's rotations from any relay with
`{"authors": [<identity>], "kinds": ["rotation"], "versions": "all"}`
([05 §3](05-relays.md#3-rotations)), checks them from the first onwards, and
caches the result. Each rotation is checked once.

## 4. Forks

An identity is **forked** when two valid rotations have the same predecessor:
two first rotations, or two rotations with the same `prev`. Only someone
holding the rotation key can make one, so a fork means the owner made it, or
their rotation key was stolen.

A forked identity is **disputed** from that generation on. Verifiers MUST NOT
accept events signed with a key installed by either branch, or by any later
rotation. Events from earlier generations keep their usual validity. Clients
MUST show the identity as disputed.

Rotations are versions of a single address, so a relay accepts only one chain
([04 §6.4](04-events.md#64-rules-for-storing-versions)). Forks show up when
different relays accepted different branches.

A verifier MAY settle a fork with [OpenTimestamps](https://opentimestamps.org/)
proofs on the two competing rotations' ids: if one is attested in an earlier
Bitcoin block than any proof of the other, the verifier MAY prefer it, and
SHOULD say so. OpenTimestamps rests on SHA-256 and Bitcoin's proof of work,
nothing else.

## 5. Replaced and compromised keys

When a rotation replaces a signing key:

- **Without `["compromised"]`,** events signed with the old key stay valid.
  The key is simply retired.
- **With `["compromised"]`,** events signed with the replaced key are valid
  only if their `id` is in a **checkpoint**: a `["checkpoint", <digest>,
  <count>]` tag on any rotation of the identity.

Someone holding a leaked signing key can sign events that claim any date, so
only a checkpoint can tell the owner's events from a thief's. The checkpoint's
digest is `H` of the **checkpoint blob**: the vouched event ids as raw 32-byte
values, sorted in ascending byte order, with no duplicates, concatenated.
`<count>` is the number of ids, in decimal. The blob is published on Blossom
servers, where it's fetched by its hash.

A rotation can keep the same signing key and only add checkpoints. That
spends a rotation key, but vouches for the user's history so that a later
leak can't cast doubt on it. Clients MAY do this periodically.

A verifier that hasn't fetched an identity's rotations can't know a
generation-0 key was compromised, and will accept events signed with it.
Clients SHOULD fetch the rotations of identities they show, and refresh them
from time to time.

## 6. Abandonment

A rotation whose `next` is 64 zeros
(`0000000000000000000000000000000000000000000000000000000000000000`) commits to
a key nobody can have, since no key has that digest, so the identity can never
rotate again. To close an identity, a user rotates this way to a new signing
key and destroys it. Clients SHOULD show such an identity as closed.

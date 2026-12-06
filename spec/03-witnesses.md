# 03 Witnesses and forks

A KEL proves which keys signed what, but not that the controller signed only
one version of it. Two valid key events at the same `seq` are a **fork**. A
fork can be made only by someone holding the right controller keys: the
owner acting in bad faith, or an attacker who stole keys.

did:plc prevents forks with one server that puts every operation in order.
Ankh does it with **witnesses** chosen per identity: each one promises to
receipt only the first version of each event it sees, and an event counts
only once enough of them have receipted it. No global party is involved, and a
user can change witnesses whenever they rotate.

## 1. Receipts

A **receipt** is a witness's signed statement that it accepted a key event:

| Member | Type | Description |
| --- | --- | --- |
| `v` | integer | `1` |
| `type` | string | `receipt` |
| `identity` | digest | The identity. |
| `seq` | integer | The key event's `seq`. |
| `event` | digest | The key event's `digest`. |
| `witness` | digest | The witness id (`kd` of its key). |
| `created_at` | integer | When the witness accepted the event, by its own clock. |
| `sig` | base64url | The witness's signature over `D(receipt; sig)`, context `ankh/v1/receipt`. |

A receipt is valid for a key event when its `identity`, `seq` and `event`
match the event, its `witness` is in the event's witness set (§2), and `sig`
verifies with that witness's key.

## 2. When a key event counts

The **witness set** of a key event is:

| Type | Witness set |
| --- | --- |
| `icp` | its own `witnesses` and `witness_threshold` |
| `rot` | its own (new) `witnesses` and `witness_threshold` |
| `dev`, `ixn` | the previous state's |

A rotation is receipted by its new witnesses so that a user whose witnesses
have all gone offline can still rotate to new ones. A rotation is signed by
next keys, which only the owner should hold, so this does not weaken it.

A key event is **accepted** when it is valid ([02 §5](02-identity.md#5-validating-a-kel)),
its predecessor is accepted, and it has valid receipts from at least
`witness_threshold` distinct witnesses of its witness set. With
`witness_threshold` 0, every valid event is accepted at once. That is allowed,
but such an identity has only first-seen protection against forks, and clients
SHOULD mark it as unwitnessed.

Only accepted events change the state that events refer to. A valid event that
isn't accepted yet is **pending**.

## 3. What witnesses do

A witness MUST:

1. **Validate** a key event against its own copy of the identity's accepted
   KEL before receipting it.
2. **Receipt only the first.** For each identity and `seq`, sign a receipt for
   at most one event, except for a recovery rotation (§4).
3. **Follow its own chain.** Receipt an event only if its `prev` is the
   accepted event at `seq - 1` in the witness's own view.
4. **Persist** the KEL and every receipt it has seen, and serve them
   ([05](05-relays.md)).
5. **Keep conflicts.** When it sees a valid event that conflicts with one it
   receipted, store it and serve it alongside the original, so others can see
   the duplicity.

A witness does not judge whether an event is wise; it only orders events.

## 4. Recovery

An attacker who steals enough current controller keys can sign `dev` and
`ixn` events: add their own devices, revoke the owner's, anchor claims. They
cannot rotate, because rotation needs the next keys. To undo what they did,
a rotation may replace them, within a window.

A `rot` event `R` at `seq` *n* is a **recovery rotation** for a witness when:

1. `R` is valid against the accepted state at *n − 1*, and its `prev` is the
   digest of the accepted event at *n − 1*;
2. the witness has already receipted a different event `E` at *n*;
3. every event the witness has receipted for this identity at *n* or later is
   a `dev` or an `ixn`; and
4. the witness receives `R` within the **recovery window**, 72 hours
   (259,200,000 milliseconds) of when it receipted `E`, by its own clock.

The witness MUST then receipt `R`. From then on it treats `R` as the accepted
event at *n*, and the events from `E` on as superseded. It keeps the
superseded events (rule 5 above). A `rot` can never be superseded by recovery.

The window bounds how long history can be rewritten. After it, the owner can
still rotate at the head of the KEL and then revoke the attacker's devices as
compromised, but the attacker's changes stay in the record.

## 5. Fork choice

Verifiers (clients and relays) gather KELs from several relays and witnesses
and choose one chain as follows:

1. Keep only events that are valid and accepted (§2), on top of a valid
   accepted prefix.
2. If all the chains are prefixes of one another, the longest is the KEL.
3. If chains diverge at *n*, with both events at *n* accepted:
   1. If one is a `rot` and the other branch has only `dev` and `ixn` events
      from *n* on, the `rot` branch wins. Witnesses receipt such a `rot` only
      as a recovery, so this branch is what honest witnesses accepted.
   2. Otherwise the identity is **disputed** at *n*. Verifiers MUST NOT apply
      either branch at *n* or later. Events referring to a state at *n* or
      later are invalid; events referring to earlier states keep their usual
      validity. Clients MUST show the identity as disputed.

A dispute means enough of the user's witnesses broke their promise, or the
owner colluded with them. The owner gets out by abandoning the identity, or by
[migrating](#7-leaving-a-disputed-identity).

### 5.1 Timestamp tie-breaking (optional)

A verifier MAY settle a dispute with [OpenTimestamps](https://opentimestamps.org/)
proofs over the digests of the two events at *n*: if one has a proof attested by
a Bitcoin block earlier than any proof for the other, the verifier MAY choose
it, and SHOULD say that it did. OpenTimestamps proofs depend on SHA-256 and
Bitcoin's proof of work, not on elliptic curves, so they still hold after the
break. Verifiers that do this can reach different answers from verifiers that
don't, which is why it's optional.

## 6. Choosing witnesses (non-normative)

- Clients SHOULD default to three witnesses with a threshold of two, run by
  different operators: for example the user's two main relays and one more.
- Relays offer witnessing by listing a witness key in their info document
  ([05 §7](05-relays.md#7-relay-information)).
- More witnesses make forks harder and rotation slower. A threshold above half
  the witnesses means two conflicting events can't both be accepted unless a
  witness signs both.

## 7. Leaving a disputed identity

A disputed identity can't be repaired, because there's no agreement on its
state. Its owner creates a new identity and links it from the old one's last
undisputed state where possible. Moving between Ankh identities works like
[migrating from Nostr](08-nostr-migration.md), and isn't specified yet; see
the [open questions](../docs/rationale.md#open-questions).

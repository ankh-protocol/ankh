# 03 Key events

A **key event** is how an identity's root issues a signing key, changes it, or
revokes it. It is the only kind of event the root signs, and the only one
with a large signature. Every other event names the key that signed it, and
a verifier checks it against that key's key event ([02 §3](02-identity.md#3-how-an-event-proves-its-author)).

## 1. The key event

A key event is an event ([04](04-events.md)) of kind `key`, with these
differences from other events:

| Member | In a key event |
| --- | --- |
| `key` | The author's root ([02 §1](02-identity.md#1-the-identity)), as a `did:key`: the root signs key events. For a `did:key` identity it is the same string as the `author`. No other event may name a root. |
| `slot` | The key digest ([01 §5](01-encoding.md#5-keys-and-key-digests)) of the signing key it issues. |
| `expires` | Not allowed: events signed with the key have to stay checkable. A key's lifetime is its `until` field. |

`sig` follows the rule for every event: it is made by the key `key` names,
which here is the root ([04 §2](04-events.md#2-validation)).

Its body:

| Field | Required | Meaning |
| --- | --- | --- |
| `key` | yes | The signing key it issues, as a `did:key` ([01 §5](01-encoding.md#5-keys-and-key-digests)) of a signing algorithm ([01 §4](01-encoding.md#4-algorithms)). Its key digest MUST equal `slot`. |
| `name` | no | A label for people, such as the device the key is on. |
| `scope` | no | Which events the key may sign (§1.1). Absent, any event except a key event. |
| `until` | no | A timestamp ([01 §7](01-encoding.md#7-timestamps)). After it, relays stop accepting new events signed with the key (§5). |
| `revoked` | no | The key is revoked (§4): `retired` or `compromised`. |
| `endorsed` | no | The ids of events signed with the key that the root vouches for (§5): an array of digests, each once. |
| `content` | no | A description of the key. |

No other fields are allowed. Example:

```json
{
  "id": "12205e0d…91b3",
  "author": "did:key:z4cyVf6g…tppm",
  "key": "did:key:z4cyVf6g…tppm",
  "published": "2026-12-07T01:13:20.000Z",
  "updated": "2026-12-07T01:13:20.000Z",
  "kind": "key",
  "slot": "1220dbc6…6453",
  "body": {
    "key": "did:key:zEAB…",
    "name": "Phone",
    "until": "2027-03-07T01:13:20.000Z"
  },
  "sig": "…7,856 bytes…"
}
```

Because the slot is the key digest of the key, every version of a key event
issues the same key, and an identity can't issue one key twice at different
addresses.

### 1.1 Scoped signing keys

An app can keep its own signing key. The root signs the limits on that key
once, and every relay and client checks them. For example, a chess app can
publish new posts tagged `chess`, sign in to one relay and manage one
settings record. This is the `scope` in its key event:

```json
[
  { "kind": "post", "where": [{ "path": "topics", "all": ["chess"] }] },
  { "kind": "auth", "where": [{ "path": "relay", "eq": "https://relay.example.com" }] },
  { "kind": "com.example.settings", "slot": "chess", "action": "write" },
  { "kind": "com.example.settings", "slot": "chess", "action": "delete" }
]
```

`scope` is an array of up to 100 rules. Its canonical form MUST fit in
65,536 bytes, leaving room to copy it into a revocation with `prev` and
the root signature. A non-deletion event MUST match
one `create` or `write` rule in full. For deletions, check each target
instead (below). `[]` allows nothing. Every rule names one exact `kind`
([04 §5](04-events.md#5-kinds)), never `key` or `deletion`. Its `action`
determines what else it may contain:

| `action` | What matches | Other members |
| --- | --- | --- |
| `create` (default) | A first version of that kind with the slot derived below | Optional `where` |
| `write` | Any version of that kind at exactly `slot`, including first versions, edits, forks and merges | Required `slot`, optional `where` |
| `delete` | A deletion target of that kind at exactly `slot` | Required `slot` |

`slot` follows [04 §1](04-events.md#1-format), including `""`. No other
members or actions are allowed. A malformed rule invalidates the entire
key event, even if another rule would match.

**New addresses.** For `create`, `prev` MUST be absent. Remove `id`, `sig`
and `slot` from the event to get `x`. The slot MUST be `H(C(x))`
in the notation of [01 §§1–2](01-encoding.md#2-hashing), written
as `1220` followed by the hash in lowercase hex. Compute it before the event
id. The hash includes the signing key digest, timestamps, body and index.
The same input gives the same event id. Changing the post changes the slot,
so the app can't pick an existing post's slot and fork it. Use `write` for
a kind that needs a particular slot.

**Body fields.** `where` is an array of 1 to 32 conditions. All MUST match
the signed body, whether indexed or not. Each condition has a `path` of
body member names joined by dots, without `body.` (for example `image.width`).
Follow each name through an object. A missing member or an array along the
way fails the condition. At the final member:

| Test | What matches |
| --- | --- |
| `eq` | A scalar equal to the given scalar |
| `in` | A scalar equal to one of the listed scalars |
| `all` | An array containing every listed scalar, possibly with others |
| `only` | A nonempty array whose every element is among the listed scalars |

A scalar is a string, integer or boolean. Compare types and values exactly,
without folding case or normalizing strings. Each list is a nonempty array
of scalars of one type. Array tests require an array of scalars of that
type. A condition has exactly one test, or both `all` and `only`, and no
other members besides `path`. For example, `"all": ["chess"]` allows
`["chess", "news"]`. Adding `"only": ["chess", "go"]` rejects it but
allows `["go", "chess"]`. Neither test checks what the text says.

**Replacements and deletions.** `write` grants the address, even if another
key wrote it. `where` limits the new body only. It doesn't protect old
versions from replacement or expiration. For a `deletion` event, each
address in `body.delete` MUST match the `kind` and `slot` of a `delete`
rule. One unmatched address invalidates the whole event.
The usual author and target checks still apply ([04 §8](04-events.md#8-deletion)).
A deletion covers the address, so it can't depend on fields of versions
a verifier may never have seen.

### 1.2 Keeping the same scope

The root MUST use a fresh key pair for each grant. Every version of its
key event, including renewals, revocations and endorsements, MUST preserve
`scope` in canonical form, including its absence. To change permissions,
revoke the old key and issue a new one. Never give an app a key previously
issued without limits.

If valid root signatures give the same key conflicting scopes for one
author, a verifier MUST apply **all** those scopes, even on separate
branches. Keep the restrictions when discarding old versions and recheck
stored events when a conflict arrives. A later grant can't undo an earlier
restriction. A verifier can't enforce a restriction it hasn't received.

## 2. Checking a key event

A key event is **valid** when it is a valid event
([04 §2](04-events.md#2-validation)) and follows §1. Its signature is checked
with the root key its `key` names, which MUST be the author's root
([02 §1](02-identity.md#1-the-identity)). For a `did:key` identity both are
in the `author`, and nothing else is needed.

## 3. A key's state

The versions of a key event (04 §6) say what has happened to its key. From the
valid versions a verifier has at the address:

- **The key** is the one in their `key` fields (always the same, by §1).
- **Revoked:** the key is revoked if any version has a `revoked` field:
  `compromised` if any of them says so, otherwise `retired`. It was revoked
  at the earliest `updated` among those versions.
- **Endorsed:** the ids in any version's `endorsed`. Like a revocation, an
  endorsement can't be withdrawn.
- **Until:** the earliest `until` among the heads (04 §6.1); none if no head
  has one.

A verifier that has no valid key event for a key can't check events signed
with it. They are **unresolved** ([04 §2](04-events.md#2-validation)).

## 4. Changing and revoking keys

To change a key's name or `until`, or to revoke it, the root publishes a new
version of its key event, with the current heads as `prev`. If the heads
disagree on scope, the root MUST NOT merge them or renew the key. To revoke
the key or endorse events, name one head in `prev` and copy its scope.
One such version revokes the key across all branches (§3). This also works
when there are more than 16 heads. Omit optional labels and descriptions
as needed to fit the size limit.

Revocation is permanent:

- A version that replaces a revoked version MUST have a `revoked` field, and if
  any version it replaces says `compromised`, so MUST it. Stores refuse
  anything else ([04 §6.4](04-events.md#64-rules-for-storing-versions)).
- Key events can't be deleted ([04 §8](04-events.md#8-deletion)).

The two reasons:

- **`retired`:** the key is no longer used, because the device was replaced or
  the user moved to a new algorithm. Nothing suggests anyone else has it.
- **`compromised`:** the key may have leaked. Whoever has it can sign events
  with any timestamps, so nothing tells the owner's events from theirs.

A user who isn't sure SHOULD choose `compromised`; a `retired` key can still
be marked `compromised` later, but not the other way around.

To renew a key, the root publishes a version with a later `until`.

## 5. What relays and clients do

Events signed with a revoked or expired key are still valid: they were signed
by a key the identity issued. What changes is how they're treated.

**Relays** take the events a key signed while it was in use, whenever they
arrive. An event can come years later, from another relay or from a user
moving to a new one, so what matters is when it was made:

- **Past its `until`:** a relay takes an event whose `updated` is no later
  than `until`, and refuses the rest with `key-expired`
  ([05 §1.6](05-relays.md#16-errors)).
- **Retired:** a relay takes an event whose `updated` is earlier than when
  the key was revoked (§3), and refuses the rest with `key-revoked`.
- **Compromised:** whoever has the key can sign events with any timestamps,
  so a relay takes only the events the root endorsed, and refuses the rest
  with `key-revoked`.

A key both retired and past its `until` follows both rules. Events a relay
already stored stay.

**Clients** SHOULD show a warning over every event signed with a key revoked
as `compromised`, unless the root endorsed it. They show events signed with
a `retired` key as usual. Clients MUST NOT sign with a revoked key, or with a
key whose `until` has passed.

**Endorsing.** The root vouches for events a key signed by listing their ids
in `endorsed`, in later versions of its key event, each adding to the list.
It matters once the key is compromised: what the root endorsed is still taken
and shown as usual. The root can endorse when it retires a key, before
anyone knows whether it leaked, or after it marks it compromised, from a
record the owner kept of what they published, or with the user reviewing
each event; not from what relays hold, which may include the thief's. A
version holds about 1,500 ids, and more versions hold more. A relay needs the
version that endorses an event before the event, so clients publish key
events first ([05 §3](05-relays.md#3-keys)).

Taking events by their timestamps means that whoever takes a retired or
expired key later, unnoticed, can publish events dated while it was in use.
When the owner finds out, they mark it compromised: from then on relays take
only what the root endorsed, and clients warn over everything else it signed.

A revocation only reaches verifiers that fetch it. Clients SHOULD refresh the
key events of the identities they show from time to time, and a key's `until`
bounds the dates a stolen key can sign for on relays that never see the
revocation.

## 6. Closing an identity

To close an identity, the user revokes every key it has issued and destroys
the root key's secret.

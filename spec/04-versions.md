# 04 Versions and deletion

An addressable record is edited by publishing another version at
its address, and everyone agrees which is current. Records can expire, and a
record can delete others, or all that its author ever published.

```diagram versions
first version ── edited ──▶ current version ── deleted ──▶ deletion, which stays
```

## 1. Addresses and versions

**Address** = `author` + `kind` + `slot` (+ `space`), as an `ankh:` URI.
Records at one address are versions.

**The current version** is, of all at the address:

1. those furthest along the kind's `ratchet`
   ([03 §6.1](03-definitions.md#61-ratchet)), if it has one: the field's value
   is last in `values`, and having none comes before the first;
2. of these, the one with the latest `updated`;
3. of any that tie, the one with the lowest `id`.

It doesn't depend on the order they arrive in. Queries return it
([08 §4](08-queries.md#4-versions)).

Reusing a slot replaces what's there ([03 §3.2](03-definitions.md#32-slot)).

### 1.1 Editing

An edit keeps the address, and:

- MUST keep `published` from the version it edits;
- MUST have a later `updated` than that version. If the clock isn't later, use
  that version's `updated` plus 1 ms.

**Two devices may edit one version, neither seeing the other's edit.** The
later would undo the earlier. So a client SHOULD say, when it publishes an
edit, which version it replaces
([07 §2.1](07-relays.md#21-replacing-a-version)): a relay where another is
current by then refuses it, and the client makes the user's change to that
one instead.

## 2. Storing versions

A relay takes any version unless it's deleted (§5), whatever others it has,
and whatever order they come in. Only a request that says what it replaces is
refused for what is there ([07 §2.1](07-relays.md#21-replacing-a-version)).

It MAY drop versions that aren't current. Its rules say how long it keeps them
at least, as `history` ([10 §1.1](10-policy.md#11-which-records-it-takes)).

## 3. Order

Sort by `published`, so edits don't bump records.

## 4. Expiration

- After `expires`, the record is invalid and stores MUST NOT serve it.
- Relays MAY only pass on records expiring within a minute.
- Kinds with `publish` `pass` are only passed to live subscribers
  ([08 §10](08-queries.md#10-subscriptions)). Kinds with `publish` `refuse`
  are used only where the protocol carries them, as `auth` records are in
  requests: relays refuse them published, with `invalid`.

## 5. Deletion

A **deletion** is a record that names others in a field with `deletes`
([03 §6.2](03-definitions.md#62-deletes)): regular records by id, or
addresses, in its space or none; or in a space, identities, for all of their
records there (§5.2). It deletes those its author may:

| Who | May delete |
| --- | --- |
| Whoever the kind's `deleters` name ([03 §3.6](03-definitions.md#36-deleters)), by default the author | a regular record, by id |
| Whoever they name by `author` or `slot`, by default the author | an address |
| In a space, its owner and moderators | anyone's of either, by [12 §4](12-spaces.md#4-removal) |

Whatever its kind, a deletion does the same, and the kinds of what it names
say who may. The kind `deletion` is for only deleting:

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<deletion>",
  "published": "2026-12-14T18:40:00.000Z",
  "body": {
    "addresses": ["ankh:did:key:uoCQVf6g…tppw/<post>/p6yqcueapkm3x"],
    "content": "The link was wrong."
  },
  …
}
```

```json definition
{
  "name": "deletion",
  "expires": "forbidden",
  "deleters": [],
  "body": {
    "type": "object",
    "fields": {
      "ids": {
        "type": "array",
        "of": { "type": "id", "deletes": true },
        "min": 1, "max": 256, "unique": true
      },
      "addresses": {
        "type": "array",
        "of": { "type": "address", "deletes": true },
        "min": 1, "max": 256, "unique": true
      },
      "identities": {
        "type": "array",
        "of": { "type": "identity", "deletes": true },
        "min": 1, "max": 256, "unique": true
      },
      "content": { "type": "string" }
    },
    "requiredAny": [["ids", "addresses", "identities"]]
  }
}
```

- Naming an address its author may not delete makes a deletion `invalid`
  ([03 §8.1](03-definitions.md#81-a-record-against-its-kind)); in a space,
  [12 §4](12-spaces.md#4-removal) says who may.
- An id of an addressable version, or of a record the deletion's author may
  not delete, deletes nothing. A relay that gets the deletion first keeps it,
  and checks when the record arrives.
- **Deletions are public**, even of records with `readers`: anyone sees who
  deleted which id, or which address, which shows its kind and slot.
- **Stores remove** named ids and every version at each address with
  `published` ≤ the deletion's, keep the deletion as a tombstone, and refuse
  them again with `deleted`. A later `published` starts the address over.
- Relays MUST keep every deletion that deleted something they had, or it could
  come back, and SHOULD keep the rest, but those an erasure removes (§5.1). They pass them
  on. `meta.deletes` finds them, of every kind
  ([02 §4.6](02-records.md#46-metadeletes)): `{"meta.deletes": {"$exists": true}}`,
  or with an id, address or identity, what deleted it.
- Clients SHOULD use the kind `deletion` unless a record says more than that
  something is gone: relays ask less of it
  ([10 §2](10-policy.md#2-challenges), [12 §6.1](12-spaces.md#61-publishing)).

### 5.1 Deleting everything

Someone who wants to be forgotten publishes an **erasure**, a deletion that
their root signs:

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreiacm6…4dxa",
  "kind": "<erasure>",
  "published": "2026-12-23T12:00:00.000Z",
  "body": { "identity": "did:key:uoCQVf6g…tppw" },
  …
}
```

```json definition
{
  "name": "erasure",
  "key": "root",
  "expires": "forbidden",
  "deleters": [],
  "body": {
    "type": "object",
    "fields": {
      "identity": { "type": "identity", "deletes": true }
    },
    "required": ["identity"]
  }
}
```

It deletes every record its author may delete, public or in any space, and
their public deletions, if `published` ≤ its own.

- **Only the root can do it.** Outside a space, a record that names an identity
  in a field with `deletes` is `invalid` unless its kind has `key` `root` and the
  identity is its author ([03 §8.1](03-definitions.md#81-a-record-against-its-kind)).
  So a stolen signing key can't, nor can an app.
- **What they may delete** is every record whose kind's `deleters` name them:
  by default all they wrote, and also what others wrote that names them, such
  as wraps to them ([Wrap](../kinds/wrap.md)) and their memberships of spaces
  ([12 §3](12-spaces.md#3-members)). An owner's or
  moderator's power over others' records doesn't count.
- It also cancels what they have scheduled
  ([07 §7.3](07-relays.md#73-listing-and-canceling)), or that would be published
  after everything else is gone.
- It goes by `published`, which edits keep: every version at an address goes,
  or none. What they publish later is taken as usual.
- **Stores remove** them all, remember the identity and the time, and refuse
  with `deleted` any that arrive later, whether or not they had them.
- **Public deletions go too**, whatever their kinds say in `deleters`: a
  public deletion reaches only what this one does. In a space they stay, since
  a moderator's may have removed others' records.
- **What stays:** key records, and all others of kinds with `deleters` `[]`; and
  what others wrote about them.
- Spaces they own go, as the spaces' records are theirs
  ([12 §5](12-spaces.md#5-deleting-a-space)).
- It is for every relay: it can't name some of them. Clients SHOULD send it to
  each relay that may have the identity's records.
- Relays that don't follow it, and people who kept copies, still have them.

### 5.2 Everything in a space

In a space, a deletion of any kind may name identities, and signing keys sign
it:

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<deletion>",
  "published": "2026-12-23T12:00:00.000Z",
  "space": "ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk",
  "body": { "identities": ["did:key:uoCQVf6g…tppw"] },
  …
}
```

| It names | It deletes, in that space |
| --- | --- |
| Its author | every record they may delete, as in §5.1, their membership too |
| Someone else | every record that identity wrote that its author may remove, as owner or moderator ([12 §4](12-spaces.md#4-removal)) |

It goes by `published`, cancels what's scheduled, and is remembered, as an
erasure is. An owner who names themselves deletes the space
([12 §5](12-spaces.md#5-deleting-a-space)).

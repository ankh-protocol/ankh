# 04 Versions and deletion

An addressable record is edited by publishing another version at
its address, and everyone agrees which is current. Records can expire, and a
record can delete others, or all that its author ever published.

```diagram versions
first version ── edited ──▶ current version ── deleted ──▶ deletion, which stays
```

## 1. Addresses and versions

**Address** = `author` + `kind` + `slot`, as an `ankh:` URI.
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

**It MUST keep a version that was current for an hour or more for 30 days after another
takes its place**, or as long as it keeps the address, if that's less. So if the other
was a thief's, it can be undone
([01 §8.1](01-keys.md#81-undoing-what-a-stolen-key-did)). It MAY drop the rest of those
that aren't current, or keep them longer. Its rules say how long it does at least, as
`history` ([10 §1.1](10-policy.md#11-which-records-it-takes)).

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
addresses. It deletes those its author may:

| Who | May delete |
| --- | --- |
| Whoever the kind's `deleters` name ([03 §3.6](03-definitions.md#36-deleters)), by default the author | a regular record, by id |
| Whoever they name by `author` or `slot`, by default the author | an address |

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
      "content": { "type": "string", "max": 1000 }
    },
    "requiredAny": [["ids", "addresses"]]
  }
}
```

- Naming an address its author may not delete makes a deletion `invalid`
  ([03 §8.1](03-definitions.md#81-a-record-against-its-kind)).
- An id of an addressable version, or of a record the deletion's author may
  not delete, deletes nothing. A relay that gets the deletion first keeps it,
  and checks when the record arrives.
- **A deletion reaches nothing published after it**, by id or by address. So its
  `published` MUST NOT be earlier than that of anything it's meant to delete. If
  the clock is behind, use the latest `published` among those.
- **Deletions are public**, even of records with `readers`: anyone sees who
  deleted which id, or which address, which shows its kind and slot. So a kind
  that few may read SHOULD have slots that tell nothing
  ([Storage and slots](../kinds/design.md#storage-and-slots)).
- **Stores remove** the records with named ids, and every version at each named
  address, whose `published` ≤ the deletion's. They keep the deletion as a
  tombstone, and refuse those again with `deleted`. A later `published` starts an
  address over. For 30 days, what's removed can still come back (§5.2).
- **Of several deletions of one thing, each holds by itself.** If one is undone, what
  the others delete stays deleted.
- Relays MUST keep every deletion that deleted something they had, or it could
  come back, and SHOULD keep the rest, but those an erasure removes (§5.1). They pass them
  on. `meta.deletes` finds them, of every kind
  ([02 §4.6](02-records.md#46-metadeletes)): `{"meta.deletes": {"$exists": true}}`,
  or with an id, address or identity, what deleted it.
- Clients SHOULD use the kind `deletion` unless a record says more than that
  something is gone: relays ask less of it
  ([10 §2](10-policy.md#2-challenges)).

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

It deletes every record its author may delete, and their deletions, if `published` ≤ its own.

- **Only the root can do it.** A field that deletes an identity's records is only
  for a kind with `key` `root` ([03 §6.2](03-definitions.md#62-deletes)), and a
  record that names anyone there but its author is `invalid` ([03 §8.1](03-definitions.md#81-a-record-against-its-kind)).
  So a stolen signing key can't, nor can an app.
- **What they may delete** is every record whose kind's `deleters` name them:
  by default all they wrote, and also what others wrote that names them, such
  as wraps to them ([Wrap](../kinds/wrap.md)).
- **It's at once, and can't be undone.** Relays MUST also drop what they had only
  removed from sight (§5.2).
- It also cancels what they have scheduled
  ([07 §7.3](07-relays.md#73-listing-and-canceling)), or that would be published
  after everything else is gone.
- It goes by `published`, which edits keep: every version at an address goes,
  or none. What they publish later is taken as usual.
- **Stores remove** them all, remember the identity and the time, and refuse
  with `deleted` any that arrive later, whether or not they had them.
- **Their deletions go too**, whatever their kinds say in `deleters`: a deletion
  reaches only what this one does.
- **What stays:** key records, and all others of kinds with `deleters` `[]`; and
  what others wrote about them.
- It is for every relay: it can't name some of them. Clients SHOULD send it to
  each relay that may have the identity's records.
- Relays that don't follow it, and people who kept copies, still have them.

### 5.2 What can come back

A stolen key can delete all it can name, and its owner can undo that
([01 §8.1](01-keys.md#81-undoing-what-a-stolen-key-did)). So a relay that deletes or undoes a
record MUST keep it for 30 days after that.

- **Until then nobody can read it**, not even its author: whoever stole the key could
  read what its owner had deleted. It's in no answer, count or stream.
- It's dropped sooner if it expires (§4), if an erasure reaches it (§5.1), or if the relay
  must, such as by law.
- It comes back as it was, once nothing deletes it and its key's `since` doesn't undo
  it. That is all that brings one back. To undo a deletion of one's own, publish the
  record anew.
- Relays SHOULD drop it after the 30 days, so that people know what deleting means.
- Clients SHOULD say, when someone deletes something, that relays may have it for 30
  days more, and that others may have copies.

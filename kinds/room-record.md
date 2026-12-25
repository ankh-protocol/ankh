# Room record

What relays see of anything said in a [Room](room.md): a signed record,
encrypted under the room's key, in a record by nobody
([01 §6](../spec/01-records.md#6-records-by-nobody)). It says where it belongs
only to those who know the room's locator.

| Kind | `room-record` |
| --- | --- |
| Id | `bafkreibsebfg5z4bamqikdmtwadkdz5dg343ytfsgman67zskiehzy6yke` |
| Storage | regular |
| In a space | never |
| By | nobody |
| Read by | whoever knows its `locator` ([06 §12.1](../spec/06-queries.md#121-unlisted-records)) |
| Deleted by | whoever it names in `deleter` |

```json record
{
  "id": "bafkreih4…",
  "author": "did:null:null",
  "key": null,
  "kind": "<room-record>",
  "published": "2026-12-20T11:02:44.519Z",
  "body": {
    "locator": "Zk1x…",
    "ciphertext": "…"
  },
  "sig": null
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `locator` | `string` | yes | The room's, made from its secret ([The secret](room.md#the-secret)) |
| `deleter` | `identity` | no | Who may delete it: an identity its sender made for this room ([below](#deleting)) |
| `ciphertext` | `base64url` | yes | The record, encrypted |

- `published` is the record's inside: its `updated`, or its `published` if it's
  regular. So relays sort a room as its members do.
- `expires` is the record's inside, if it has one, and only then.

## Encryption

```notation
ciphertext = box(key, aad, UTF-8(C(inner)) ‖ padding)

aad = UTF-8(C(the body without ciphertext))
```

- `box`: [11 §2](../spec/11-encryption.md#2-sealing). `key`: the room's
  ([The secret](room.md#the-secret)). `C`: the canonical form
  ([13 §1](../spec/13-encoding.md#1-json-and-canonical-form)).
- `inner`: a signed record of a [kind for rooms](room.md#kinds-for-rooms), whose
  `locator` is this one's.
- `padding`: as a sealed field's ([11 §2.1](../spec/11-encryption.md#21-sealed-fields)).

The room's secret is all it takes, so clients do it, not signers.

**Opening:** find the version of the room whose locator it has, open it, strip
trailing spaces, and parse the rest, which MUST be the canonical form of a
record. Ignore it unless that record:

1. is well formed, with a correct `id`, and follows its kind, one with `publish`
   `refuse`;
2. has this `locator`;
3. is by a member of that version of the room;
4. has the same `expires`, or neither has one;
5. is valid ([01 §8](../spec/01-records.md#8-validation)), its author's key
   record fetched as for any record; and
6. counts now ([Changing it](room.md#changing-it)).

Two that hold the same record are one. Relays can't see who signed it, so they
take one from a compromised key. Clients freeze it, as with a
[wrap](wrap.md#reading).

## Sending

Publish it to each of the room's relays, without authenticating. If one answers
`auth-required`, it has nothing in the room, as when it dropped all that was old:
open the room again ([Starting](room.md#starting)).

About 3.1 KB for a short message, once, however many are in the room
([Sizes](../docs/rationale.md#sizes)).

## Deleting

Deleting a message in a room ([Message](message.md#editing-and-deleting)) has
every client hide it. Relays still hold what it said, encrypted. To have them
drop that too, its sender must have named a `deleter`:

- It's a new identity, made for this room alone ([03 §1](../spec/03-keys.md#1-the-identity)),
  whose key record is on the room's relays. MUST NOT be the user's own, or that
  of another room.
- It deletes as any `deleters` do ([04 §5](../spec/04-versions.md#5-deletion)):
  one record by id, or all that name it at once
  ([04 §5.1](../spec/04-versions.md#51-deleting-everything)), as when its owner
  leaves.
- It tells the relay which records in the room are by one person, though not
  who. Without it, only `expires` takes a record off relays.
- Each costs a root and a key record, so an app MAY leave it out, or make it only
  when the user wants it.

## Definition

The exact definition, whose hash is the kind's id
([02 §2](../spec/02-definitions.md#2-kind-ids)):

```json definition
{
  "name": "room-record",
  "storage": "regular",
  "author": "null",
  "space": "forbidden",
  "deleters": ["body.deleter"],
  "unlisted": "body.locator",
  "body": {
    "type": "object",
    "fields": {
      "locator": { "type": "string", "pattern": "[A-Za-z0-9_\\-]{43}", "index": ["exact"] },
      "deleter": { "type": "identity" },
      "ciphertext": { "type": "base64url" }
    },
    "required": ["locator", "ciphertext"]
  }
}
```

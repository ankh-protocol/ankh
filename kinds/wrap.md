# Wrap

Carries one record, sealed to one reader
([06 §2.1](../spec/06-encryption.md#21-sealed-fields)). It is by nobody
([02 §6](../spec/02-records.md#6-records-by-nobody)), so relays see whom it's
for and the kind of record in it, not who sent it or what it says.

It's for reaching someone, once. It costs a public-key ciphertext for each
reader, and shows relays who receives, and when. So what goes on, such as a
conversation, has a wrap to start it, with a secret, and none after
([Room](room.md)).

```json record
{
  "id": "bafkreih4…",
  "author": "did:null:null",
  "key": null,
  "kind": "<wrap>",
  "published": "2026-12-20T09:41:07.000Z",
  "body": {
    "to": "did:key:uoCQ1CJy…dKsw",
    "kind": "<room>",
    "key": "bafkreid7…",
    "ciphertext": "…"
  },
  "sig": null
}
```

It is one kind with a sealed field, for general use. Another could, say, not
name the kind inside, or always expire. Signers open it just the same.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `to` | `identity` | yes | Whom it's for |
| `kind` | `cid` | yes | The kind of the record inside |
| `key` | `cid` | yes | The name of the encryption key of `to`'s that opens it ([06 §1](../spec/06-encryption.md#1-encryption-keys)) |
| `ciphertext` | `sealed` | yes | The record, sealed |

- `kind`: that of the record inside, so a reader can fetch only wraps it
  understands: `{"kind": <wrap>, "body.kind": <room>}`. Relays see it too,
  so a kind meant for wraps SHOULD be broad, and say what's particular in its
  body.
- `published` SHOULD be when it's made, less a random 0 to 48 hours, so it
  doesn't date the record inside. Readers fetching what's new look back 48
  hours further.
- No `expires`, unless the record inside has one; then the same.
- Relays serve it only to `to` ([08 §12](../spec/08-queries.md#12-readers)),
  and take it from any authenticated request
  ([07 §2](../spec/07-relays.md#2-publishing-records)). Send it authenticated
  as an identity made for the relay
  ([10 §3](../spec/10-policy.md#3-identities-for-one-relay)), not your own.

## Sending

Have a signer sign the record, then make one wrap for each of its
readers, its author among them if `readers` lists `author`, so their other
devices get it, each sealed alone to that identity's current encryption key
([06 §1](../spec/06-encryption.md#1-encryption-keys)). Publish each to its reader's homes
([11 §3](../spec/11-homes.md#3-publishing)).

## Reading

Have the signer decrypt it
([13 §3.4](../spec/13-signers.md#34-decrypt)), giving it the definitions of `wrap`
and of the kind that `kind` names, and validate the record inside. If
either fails, ignore the wrap, but you may say that the key is missing. Two
wraps of the same record are one.

Relays can't see who signed the record inside, so they take wraps of one from a
compromised key. The reader is the one to freeze it: one they didn't have
before SHOULD be shown as unverified
([01 §8](../spec/01-keys.md#8-what-relays-and-clients-do)). It may be an old one, on
a new device, or a thief's.

## Deleting

Only `to` may delete a wrap ([04 §5](../spec/04-versions.md#5-deletion)), or
all of theirs at once
([04 §5.1](../spec/04-versions.md#51-deleting-everything)). Clients MUST NOT
delete one only because it was read: the user's other devices, and their next,
get what's in it from there. As `published` is up to 48
hours early, deleting all of theirs also stops some wraps sent in the 48 hours
after. A deletion of one is signed and public: it shows that `to` deleted that
id, not that it was a wrap. The sender can't take one back.

## What a wrap doesn't hide

- Who receives, when, what kind of record, and about how much; which of their
  keys it's sealed to; and from which identity and network address the wrap
  was sent.
- The record inside is signed: a reader can show anyone that its author wrote it.
- A decapsulation key, once leaked, opens every wrap sealed to it
  ([06 §1](../spec/06-encryption.md#1-encryption-keys)).

Each wrap is sealed alone, so readers learn of each other only from the
record inside.
A room of two people, wrapped, is about 4.7 KB
([Sizes](../docs/rationale.md#sizes)).

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "wrap",
  "storage": "regular",
  "author": "null",
  "space": "forbidden",
  "deleters": ["body.to"],
  "readers": ["body.to"],
  "body": {
    "type": "object",
    "fields": {
      "to": { "type": "identity", "index": ["exact"] },
      "kind": { "type": "cid", "index": ["exact"] },
      "key": { "type": "cid", "index": ["exact"] },
      "ciphertext": { "type": "sealed", "to": "body.to", "key": "body.key", "kind": "body.kind" }
    },
    "required": ["to", "kind", "key", "ciphertext"]
  }
}
```

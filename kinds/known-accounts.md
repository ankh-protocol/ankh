# Known accounts

Which accounts a client found to be someone's ([Account](account.md)), when its
user followed them. It's encrypted for its author, in a personal space, so that
any of their apps can tell when those accounts change, and nobody but the
space's relays learns whom they checked.

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<known-accounts>",
  "space": "ankh:did:key:uoCQ1CJy…dKsw/<space>/known-accounts",
  "slot": "did:key:uoCQVf6g…tppw",
  "published": "2026-12-26T12:10:00.000Z",
  "updated": "2026-12-26T12:10:00.000Z",
  "body": {
    "key": "bafkreid7…",
    "known": "gMAC…"
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `key` | `cid` | yes | The name of the author's encryption key that opens `known` ([06 §1](../spec/06-encryption.md#1-encryption-keys)) |
| `known` | `encrypted` | yes | The accounts found, for the author alone |

In `known`:

| Member | Required | Meaning |
| --- | --- | --- |
| `accounts` | yes | Up to 64 accounts, each with the two below |
| `subject` | yes | The account, by its URI, as in an [Account](account.md) |
| `seen` | yes | When it was last seen linked |

With more than 64, the client keeps the one the profile shows, and those that
were linked first. It then MUST NOT call an account new
([below](#when-something-changed)), as it may be one left out.

## When to write it

- When the user follows someone, with what is linked then
  ([Checking](account.md#checking)), by the client's own check or a verifier the
  user chose.
- When the user accepts a change.
- **It MUST be in a personal space** of its author's
  ([12 §1.1](../spec/12-spaces.md#11-owners)) whose `visibility` is `hidden`, as
  it is by default. In public, or if that space were `public`, deleting it would
  show everyone its slot
  ([04 §5](../spec/04-versions.md#5-deletion)), and so whom they checked. The relays
  that hold the space see the slot too, though not what was found.
- The space's own slot SHOULD be `known-accounts`, so that every app of theirs
  finds it, and not random as other hidden spaces' are
  ([12 §1](../spec/12-spaces.md#1-the-space-record)): nobody is given a link to it.

## When something changed

Clients SHOULD compare it with what they find later:

| Found | Clients SHOULD |
| --- | --- |
| An account that was linked no longer names the identity | say so, and since when |
| It names another identity | say so, and offer to look at that one |
| An account that is new | show it as new until the user has seen it |
| It couldn't be checked | say nothing |

**A root can't be replaced** ([01 §1](../spec/01-keys.md#1-the-identity)), so
someone who lost theirs starts a new identity, and their accounts naming it may
be the only sign that it's them. It may also be that the account was stolen.
Clients MUST NOT follow the other identity, or move anything to it, unless the
user says so, and SHOULD say how many of the accounts name it.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "known-accounts",
  "slot": { "type": "identity" },
  "readers": ["author"],
  "body": {
    "type": "object",
    "fields": {
      "key": { "type": "cid" },
      "known": {
        "type": "encrypted",
        "key": "body.key",
        "of": {
          "type": "object",
          "fields": {
            "accounts": {
              "type": "array",
              "of": {
                "type": "object",
                "fields": {
                  "subject": { "type": "url", "max": 2048 },
                  "seen": { "type": "timestamp" }
                },
                "required": ["subject", "seen"]
              },
              "max": 64
            }
          },
          "required": ["accounts"],
          "open": true
        }
      }
    },
    "required": ["key", "known"]
  }
}
```

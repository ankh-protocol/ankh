# Known accounts

Which accounts a client found to be someone's ([Linked account](linked-account.md)), when its
user followed them. It's encrypted for its author, so that any of their apps can
tell when those accounts change, and nobody else learns whom they checked.

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<known-accounts>",
  "slot": "w4zq7mtc2nkxa",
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
| `known` | `encrypted` | yes | Whose accounts, and which were found, for the author alone |

In `known`:

| Member | Required | Meaning |
| --- | --- | --- |
| `identity` | yes | Whose accounts they are |
| `accounts` | yes | Up to 64 accounts, each with the next two |
| `subject` | yes, of each | The account, by its URI, as in a [Linked account](linked-account.md) |
| `seen` | yes, of each | When it was last seen linked |

With more than 64, the client keeps the one the profile shows, and those that
were linked first. It then MUST NOT call an account new
([below](#when-something-changed)), as it may be one left out.

## When to write it

- When the user follows someone, with what is linked then
  ([Checking](linked-account.md#checking)), by the client's own check or a verifier the
  user chose.
- When the user accepts a change.
- **The slot MUST be random**
  ([Storage and slots](design.md#storage-and-slots)), and not the identity.
  Deletions are public, and show the slots of what they delete
  ([04 §5](../spec/04-versions.md#5-deletion)), so it would show everyone whom the
  user had checked. Relays would see it too.
- So a client that needs what it knows of someone gets all of the user's, opens them,
  and SHOULD keep what it found. If two are of one identity, the one with the latest
  `updated` counts, and the client SHOULD delete the other.
- Publish it to its author's homes, as a [Private follow](private-follow.md#writing).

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
  "slot": { "type": "string", "max": 128, "pattern": "[A-Za-z0-9._~\\-]+" },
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
            "identity": { "type": "identity" },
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
          "required": ["identity", "accounts"],
          "open": true
        }
      }
    },
    "required": ["key", "known"]
  }
}
```

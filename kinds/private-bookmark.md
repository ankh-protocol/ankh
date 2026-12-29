# Private bookmark

Something its author wants to find again, encrypted so that only they can read what
it is. To remove it, delete it.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<private-bookmark>",
  "slot": "z5hmt3bqw4cxa",
  "published": "2026-12-28T09:20:00.000Z",
  "updated": "2026-12-28T09:20:00.000Z",
  "body": { "key": "bafkreid7…", "bookmark": "gMAC…" },
  …
}
```

Bookmarks that others may see are on a [List](list.md) of type `bookmarks`.
Clients SHOULD make private ones unless the user wants them seen.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `key` | `cid` | yes | The name of the author's encryption key that opens `bookmark` ([06 §1](../spec/06-encryption.md#1-encryption-keys)) |
| `bookmark` | `encrypted` | yes | What is bookmarked ([below](#what-is-in-it)), which only the author can open |

## What is in it

```json private-bookmark.body.bookmark
{
  "subject": "https://example.com/why-ankh",
  "folder": "To read",
  "title": "Why Ankh",
  "content": "For the part on keys."
}
```

| Member | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | What is bookmarked, in its one form ([02 §5.2](../spec/02-records.md#52-referring-to-things)) |
| `folder` | `string` | no | Where the user keeps it, by the name they gave it |
| `title` | `string` | no | What to show for it, before or without fetching it |
| `content` | `string` | no | A note of the user's own |

It's open: apps may add members of their own, and MUST keep those they don't know
when they edit it.

## Writing

- **The slot MUST be random**
  ([Storage and slots](design.md#storage-and-slots)), as deletions show it to
  everyone ([04 §5](../spec/04-versions.md#5-deletion)).
- So one thing may be bookmarked twice, from two devices, which means no more than
  once. **To remove it, delete them all.**
- Publish it to its author's homes, as a
  [Private follow](private-follow.md#writing).

## Reading

Relays can't tell what is in one, so a client gets them all, and looks through them
itself. It SHOULD keep what it has opened, and ask only for what is new
([Several relays](../docs/several-relays.md)).

Whoever serves what is bookmarked learns that someone reads it. Clients SHOULD show
the list from what is in the bookmarks, and fetch a thing when the user opens it.

## Queries

| Finds | Query |
| --- | --- |
| All one's bookmarks | `{"kind": <private-bookmark>, "author": <me>}`, authenticated as the author |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "private-bookmark",
  "slot": { "type": "string", "max": 128, "pattern": "[A-Za-z0-9._~\\-]+" },
  "readers": ["author"],
  "body": {
    "type": "object",
    "fields": {
      "key": { "type": "cid" },
      "bookmark": {
        "type": "encrypted",
        "key": "body.key",
        "of": {
          "type": "object",
          "fields": {
            "subject": { "type": "url", "max": 2048 },
            "folder": { "type": "string", "min": 1, "max": 256 },
            "title": { "type": "string", "min": 1, "max": 256 },
            "content": { "type": "string", "max": 10000 }
          },
          "required": ["subject"],
          "open": true
        }
      }
    },
    "required": ["key", "bookmark"]
  }
}
```

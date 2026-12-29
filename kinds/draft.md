# Draft

A record that isn't finished, of any kind, encrypted so that only its author can
read it. Any of their devices can go on with it. It's a post, an article or
something else once it's published as one.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<draft>",
  "slot": "c4rgn7vkp5sja",
  "published": "2026-12-28T09:30:00.000Z",
  "updated": "2026-12-28T09:42:10.000Z",
  "body": { "key": "bafkreid7…", "draft": "gMAC…" },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `key` | `cid` | yes | The name of the author's encryption key that opens `draft` ([06 §1](../spec/06-encryption.md#1-encryption-keys)) |
| `draft` | `encrypted` | yes | What there is so far ([below](#what-is-in-it)), which only the author can open |

## What is in it

```json draft.body.draft
{
  "kind": "<article>",
  "slot": "on-keys",
  "body": { "title": "On keys", "content": "A key is a promise that" }
}
```

| Member | Type | Required | Meaning |
| --- | --- | --- | --- |
| `kind` | `cid` | yes | The kind it is to be of |
| `slot` | `string` | no | The slot it is to have, if that's decided. A random one is chosen when it's published |
| `body` | `object` | yes | Its body so far. It needn't be valid: fields may be missing, or half written |

It's open: apps may add members of their own, and MUST keep those they don't know
when they edit it.

A draft may be of a change to a record that's published: it has that record's `kind`
and `slot`. Clients SHOULD then show both.

## Writing

- **The slot MUST be random**
  ([Storage and slots](design.md#storage-and-slots)), and not the one in `draft`:
  deletions show it to everyone ([04 §5](../spec/04-versions.md#5-deletion)).
- Say which version an edit replaces
  ([07 §2.1](../spec/07-relays.md#21-replacing-a-version)), so that two devices don't
  undo each other's. Clients SHOULD wait until the user pauses, not publish each
  letter.
- Publish it to its author's homes, as a
  [Private follow](private-follow.md#writing).
- **Encryption makes it larger**, by about a third, and pads it. So a text that just
  fits in a record may not fit in a draft ([10 §1.1](../spec/10-policy.md#11-which-records-it-takes)).
  A client keeps one that's too large on the device, and says so.
- **Its files are encrypted too**
  ([06 §3](../spec/06-encryption.md#3-encrypted-files)), with a `secret` in what
  `body` says of each, even if its kind has none. When it's published, clients upload
  them again as they are, and leave out `secret`.

## Publishing what's in it

1. Check it against its kind ([03 §8.1](../spec/03-definitions.md#81-a-record-against-its-kind)).
2. Sign and publish the record. `published` and `updated` are of now, not of the
   draft, or if it's a change, as for any edit ([04 §1.1](../spec/04-versions.md#11-editing)).
3. Once a relay has taken it, delete the draft.

To publish it at a later time, schedule the record
([07 §7](../spec/07-relays.md#7-scheduled-records)), and delete the draft then.

## Queries

| Finds | Query |
| --- | --- |
| All one's drafts, the last edited first | `{"kind": <draft>, "author": <me>}` with `"sort": {"updated": -1}`, authenticated as the author |

Relays can't tell of which kind each is: an app opens them all, and shows those of
the kinds it can write.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "draft",
  "slot": { "type": "string", "max": 128, "pattern": "[A-Za-z0-9._~\\-]+" },
  "readers": ["author"],
  "body": {
    "type": "object",
    "fields": {
      "key": { "type": "cid" },
      "draft": {
        "type": "encrypted",
        "key": "body.key",
        "of": {
          "type": "object",
          "fields": {
            "kind": { "type": "cid" },
            "slot": { "type": "string", "max": 512 },
            "body": { "type": "object", "fields": {}, "open": true }
          },
          "required": ["kind", "body"],
          "open": true
        }
      }
    },
    "required": ["key", "draft"]
  }
}
```

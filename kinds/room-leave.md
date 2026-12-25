# Room leave

Says that its author has left a [Room](room.md). It is never published by
itself, only in a [Room record](room-record.md).

| Kind | `room-leave` |
| --- | --- |
| Id | `bafkreidh5qbnqr7avpd5y2t2ydz3dxmlkl4u3op74nu2wscw36cqzdb66q` |
| Storage | regular |
| In a space | never |
| Published | never by itself: relays refuse it |
| Read by | the room's members |
| Deleted by | its author |

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<room-leave>",
  "published": "2026-12-21T09:15:00.000Z",
  "body": { "locator": "Zk1x…" },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `locator` | `string` | yes | The room's ([Kinds for rooms](room.md#kinds-for-rooms)) |

- **By a member of a group:** clients show that they left, and the owner's
  client SHOULD make a version of the room without them
  ([Leaving](room.md#leaving)).
- **By a group's owner:** the group has ended. Clients stop writing in it, and
  keep what was said.
- It counts until a later version of the room that has its author as a member.
- Rooms between two people don't have it: someone who has had enough stops
  reading, and says so or not.

## Definition

The exact definition, whose hash is the kind's id
([02 §2](../spec/02-definitions.md#2-kind-ids)):

```json definition
{
  "name": "room-leave",
  "storage": "regular",
  "publish": "refuse",
  "space": "forbidden",
  "body": {
    "type": "object",
    "fields": { "locator": { "type": "string", "pattern": "[A-Za-z0-9_\\-]{43}" } },
    "required": ["locator"]
  }
}
```

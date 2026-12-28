# Invitation

A code that lets in whoever has it, to the space it's in. Its author, the owner or a
moderator, gives it out as a link. Someone who opens the link sends the code
with a [Join request](join-request.md).

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<invitation>",
  "slot": "t6nqw3zkcy5hd",
  "published": "2026-12-16T10:00:00.000Z",
  "updated": "2026-12-16T10:00:00.000Z",
  "expires": "2026-12-23T10:00:00.000Z",
  "space": "ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk",
  "body": {
    "to": "did:key:uoCQQb8w…k2lQ",
    "code": "Uv3xK9aQ0wZr7TnB2cLs1g",
    "role": "writer",
    "content": "For the reading group"
  },
  …
}
```

Someone whose identity is known needs none. The owner adds them, and sends them a
[link](../spec/02-records.md#53-links) to the space.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `to` | `identity` | yes | The space's owner, who reads it to check requests |
| `code` | `string` | yes | 16 random bytes in base64url, 22 characters, or up to 64 |
| `role` | `string` | yes | What it makes whoever is let in: `reader`, `writer` or `moderator` ([12 §3](../spec/12-spaces.md#3-members)). Only the owner's may say `moderator` |
| `once` | `boolean` | no | Whether it's good for only one person |
| `content` | `string` | no | What it's for, as a note to those who can read it |

- It MUST be in the space. Outside it means nothing.
- Only its author and the owner can read it, so other members can't use or pass on
  its code.

## The link

It's a [link](../spec/02-records.md#53-links) to the space, with the relays that have it, and the code in
`invite`:

```uri
ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk?relay=https://relay.example.com&invite=Uv3xK9aQ0wZr7TnB2cLs1g
```

- **Whoever has the link can ask to join**, and learns that the space exists and
  whose it is. Clients MUST say so to whoever makes one.
- A client that opens it asks its user before it sends anything
  ([Asking](join-request.md#asking)).

## Writing

- **The slot is random**, and MUST NOT be the code: a deletion shows the slot to
  everyone in the space.
- Clients SHOULD suggest an `expires`, such as a week, and `once` for a link sent
  to one person.
- **To revoke it**, delete it. Those it let in stay.
- One by a moderator is good only while they are one
  ([Letting in](join-request.md#letting-in)).

## Queries

| Finds | Query |
| --- | --- |
| The one with a code, for the owner | `{"kind": <invitation>, "space": <space>, "body.code": <code>}` |
| One's own in a space | `{"kind": <invitation>, "space": <space>, "author": <me>}` |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "invitation",
  "slot": { "type": "string", "max": 128, "pattern": "[A-Za-z0-9._~\\-]+" },
  "readers": ["author", "body.to"],
  "body": {
    "type": "object",
    "fields": {
      "to": { "type": "identity", "index": ["exact"] },
      "code": { "type": "string", "pattern": "[A-Za-z0-9_\\-]{22,64}", "index": ["exact"] },
      "role": { "type": "string", "values": ["reader", "writer", "moderator"] },
      "once": { "type": "boolean" },
      "content": { "type": "string", "max": 1000 }
    },
    "required": ["to", "code", "role"]
  }
}
```

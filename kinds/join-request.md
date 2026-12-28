# Join request

Asks a space's owner ([12](../spec/12-spaces.md)) to be let in, with the code of an
[Invitation](invitation.md) or without. Whoever asks isn't in the space yet, so it's
outside it. Only the owner, its author and the relay can read it.

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<join-request>",
  "published": "2026-12-16T18:00:00.000Z",
  "expires": "2027-01-15T18:00:00.000Z",
  "body": {
    "to": "did:key:uoCQQb8w…k2lQ",
    "subject": "ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk",
    "code": "Uv3xK9aQ0wZr7TnB2cLs1g",
    "content": "Heidi sent me."
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `to` | `identity` | yes | The space's owner, whom its address begins with |
| `subject` | `address` | yes | The space's address |
| `code` | `string` | no | The invitation's `code`, if there's one |
| `content` | `string` | no | Something to say to the owner, plain text |

It MUST have `expires`, at most 90 days after it's made.

## Asking

1. Read the relays from the [link](../spec/02-records.md#53-links), or from the space's
   record if it's `listed` or `public`.
2. Show the user whose space it is, and that the owner will see who asks. A `hidden`
   space's name isn't known yet.
3. Publish the request to those relays. One that takes it is enough.
4. Wait for the member record, with a subscription or a push notification
   ([14](../spec/14-push.md)), signed in:

```json query
{ "where": { "kind": "<member>", "slot": "<me>", "space": "ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk" } }
```

To stop asking, delete the request.

## Letting in

Only the owner's keys sign member records ([12 §3](../spec/12-spaces.md#3-members)).
So requests are answered by the owner's client, or by a program that has a key of
the owner's, limited to that ([below](#a-program-that-lets-people-in)).

A request's author is let in if the owner says so, or by a `code`, if:

1. an invitation in the space has that `code`, and hasn't expired;
2. its author is the owner, or a member whose `role` is `moderator` now, and if
   the invitation's own `role` is `moderator`, its author is the owner; and
3. the owner hasn't banned them ([below](#keeping-people-out)).

Then:

1. Publish their member record, with the invitation's `role`. Someone who's a member
   already keeps theirs.
2. If the invitation is `once`, delete it. Two requests that come together
   MUST NOT both be let in by it.
3. Delete the request, which its `to` may, or leave it to expire.

To refuse one, do the last alone.

### A program that lets people in

Give it a key with this `allow` ([01 §4.1](../spec/01-keys.md#41-limited-keys)), so that
it can add members, delete used invitations, and sign in to the space's relays, but
not change the space, delete it or write in it:

```json key.body.allow
[
  { "kind": "<member>", "space": "ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk" },
  { "kind": "<deletion>", "space": "ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk",
    "meta.deletes": { "$nin": ["did:key:uoCQQb8w…k2lQ", "ankh:did:key:uoCQQb8w…k2lQ/<space>/01m98r3w0f9y2q8m5d1h6t4bzk"] } },
  { "kind": "<auth>", "body.url": "https://relay.example.com" }
]
```

It can't delete requests, which are outside the space, so it leaves them to expire. It's still a
strong key: it can remove members, and what they wrote. So it's for a server or
staff the owner trusts, and never goes in a link.

### Keeping people out

Removing a member doesn't stop them asking again with a link they kept. To ban
someone, the owner deletes their member record, and publishes in the space a
[Standing](standing.md) of `banned`, at the slot that is their identity.

## Leaving

A member leaves by deleting their own member record
([12 §3](../spec/12-spaces.md#3-members)). To come back, they ask again.

## Queries

| Finds | Query |
| --- | --- |
| Requests to a space, for its owner | `{"kind": <join-request>, "body.subject": <space>}` |
| One's own | `{"kind": <join-request>, "author": <me>}` |

Both are answered only when signed in as one of its `readers`
([08 §12](../spec/08-queries.md#12-readers)).

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "join-request",
  "expires": "required",
  "maxLifetime": 7776000,
  "deleters": ["author", "body.to"],
  "readers": ["author", "body.to"],
  "body": {
    "type": "object",
    "fields": {
      "to": { "type": "identity", "index": ["exact"] },
      "subject": { "type": "address", "index": ["exact"] },
      "code": { "type": "string", "pattern": "[A-Za-z0-9_\\-]{22,64}" },
      "content": { "type": "string", "max": 10000 }
    },
    "required": ["to", "subject"]
  }
}
```

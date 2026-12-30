# Badge award

Says that someone has earned a [Badge](badge.md). There is one for each of them, so each
can be given its own reason, end by itself, and be taken back.

```json record
{
  "author": "did:key:uoCQQb8w…k2lQ",
  "kind": "<badge-award>",
  "slot": "bafkreic7t…3wqe",
  "published": "2026-12-24T18:00:00.000Z",
  "updated": "2026-12-24T18:00:00.000Z",
  "body": {
    "badge": "ankh:did:key:uoCQQb8w…k2lQ/<badge>/first-light",
    "recipient": "did:key:uoCQVf6g…tppw",
    "content": "For the matches.",
    "mentions": ["did:key:uoCQVf6g…tppw"]
  },
  …
}
```

The slot is made `from` the badge and the recipient
([03 §3.2](../spec/03-definitions.md#32-slot)), so nobody has one badge twice.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `badge` | `address` | yes | The [Badge](badge.md), by its address |
| `recipient` | URI | yes | Who has earned it, on Ankh or elsewhere, as in `mentions` ([Mentions](fields.md#mentions)) |
| `content` | `string` | no | What this one is for, plain text |
| `mentions` | `array` of URI | no | Up to 8. SHOULD have the recipient, so they are told |
| `refs` | `array` of refs | no | The version of the badge it was, and relays ([References](fields.md#references)). It has no previews |

**It counts only if its author is the badge's**, whose identity is in `badge`. Clients MUST
ignore any other.

- **`expires`** ([04 §4](../spec/04-versions.md#4-expiration)) is for what has to be earned
  again, such as a first-aid certificate.
- **To take one back**, delete it. That says nothing of why.

## Wearing them

Someone's profile shows the badges that they chose, not all that anyone gave them. Those are
a [List](list.md) of type `badges`, at the slot `badges`, whose items are awards, by
their addresses:

```json query
{ "where": {
    "kind": "<badge-award>", "body.recipient": "<them>",
    "meta.uri": { "$in": {
      "$from": { "kind": "<list-item>", "author": "<them>", "body.list": "ankh:did:key:uoCQVf6g…tppw/<list>/badges" },
      "$select": "body.subject" } } },
  "include": [{ "where": { "meta.uri": { "$in": { "$select": "body.badge" } } } }] }
```

- **Only awards to them are found**, so an item that names someone else's, or one that has
  been taken back or has ended, shows nothing. One that isn't by the badge's author is
  ignored here too.
- They're shown in the list's order ([Order](list-item.md#order)).
- A client tells a user of an award, and offers to add it. It MUST NOT add one by itself.

## Queries

`<uri>` is the badge's address, and `<them>` its author:

| Finds | Query |
| --- | --- |
| Who has earned it | `{"kind": <badge-award>, "author": <them>, "body.badge": <uri>}`; counted, how many |
| What someone was awarded, worn or not | `{"kind": <badge-award>, "body.recipient": <someone>}` |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "badge-award",
  "slot": { "type": "cid", "from": ["body.badge", "body.recipient"] },
  "body": {
    "type": "object",
    "fields": {
      "badge": { "type": "address", "index": ["exact"] },
      "recipient": { "type": "url", "max": 2048, "index": ["exact"] },
      "content": { "type": "string", "max": 10000, "index": ["text"] },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 8, "unique": true, "index": ["exact"] },
      "refs": {
        "type": "array",
        "of": {
          "type": "object",
          "fields": {
            "uri": { "type": "url", "max": 2048 },
            "id": { "type": "id" },
            "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 4, "unique": true },
            "protocol": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }
          },
          "required": ["uri"]
        },
        "max": 64
      }
    },
    "required": ["badge", "recipient"]
  }
}
```

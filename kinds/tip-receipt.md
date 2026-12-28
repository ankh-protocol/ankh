# Tip receipt

Says that a [Tip](tip.md) arrived. Only the one it was to can say so, which is what
makes a tip more than a claim.

```json record
{
  "author": "did:key:uoCQ1CJy…dKsw",
  "kind": "<tip-receipt>",
  "slot": "bafkreid4r…9xum",
  "published": "2026-12-24T19:00:20.000Z",
  "updated": "2026-12-24T19:00:20.000Z",
  "body": {
    "subject": "ankh:did:key:uoCQVf6g…tppw/bafkreibbb2…e4",
    "mentions": ["did:key:uoCQVf6g…tppw"]
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | The tip's URI ([02 §5.1](../spec/02-records.md#51-a-records-uri)) |
| `mentions` | `array` of URI | no | Up to 8. SHOULD have the tip's author, so they are told |

It counts only if its author is the tip's `recipient`. Clients MUST ignore any
other.

## Writing

Before making one, whoever got the money, or a program of theirs, MUST check that:

1. the payment arrived, by looking at the wallet or account itself, not at the tip's
   `proof`;
2. its amount is the tip's `amount`, if the tip says one; and
3. no other tip has a receipt for the same payment. Otherwise two people could
   claim one.

- **A program can do it**, such as a wallet or a shop's server, with a key limited to
  this kind ([01 §4.1](../spec/01-keys.md#41-limited-keys)):
  `{"kind": <tip-receipt>}`.
- If the money is sent back, delete the receipt.
- In a space, it's in the same space as the tip.

## Queries

| Finds | Query |
| --- | --- |
| Whether a tip is confirmed | `{"kind": <tip-receipt>, "author": <its recipient>, "body.subject": <uri>}` |
| Confirmed tips for something | in [Tip](tip.md#queries) |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "tip-receipt",
  "slot": { "type": "cid", "from": ["body.subject"] },
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 8, "unique": true, "index": ["exact"] }
    },
    "required": ["subject"]
  }
}
```

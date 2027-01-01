# Monero tip

Says that its author paid someone in Monero: for a post, an app, or just because.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<monero-tip>",
  "published": "2026-12-24T19:00:00.000Z",
  "body": {
    "subject": "ankh:did:key:uoCQ1CJy…dKsw/<post>/dl4h5ttapvxwb",
    "recipient": "did:key:uoCQ1CJy…dKsw",
    "amountPiconero": 50000000000,
    "txid": "c83f5d…7a06",
    "proof": "OutProofV2SWYV…RiVY",
    "content": "I finally get lattices.",
    "mentions": ["did:key:uoCQ1CJy…dKsw"]
  },
  …
}
```

It's regular, as a payment is made once.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | What it's for, in its one form ([02 §5.2](../spec/02-records.md#52-referring-to-things)): a record, a web page, or the recipient, if it's for nothing else |
| `recipient` | URI | yes | Who was paid, on Ankh or elsewhere, as in `mentions` ([Mentions](fields.md#mentions)) |
| `amountPiconero` | `integer` | yes | How much, in piconero, of which 10¹² are 1 XMR, as its author says |
| `txid` | `string` | yes | The transaction's id, in hex |
| `proof` | `string` | yes | What shows whom it paid, and who paid: an `OutProof` ([below](#the-proof)) |
| `content` | `string` | no | Something to say with it, plain text |
| `mentions` | `array` of URI | no | Up to 8. SHOULD have the recipient, so they are told |
| `refs` | `array` of refs | no | Which version it's for, and relays ([References](fields.md#references)). It has no previews |

What goes for every tip is in [Tips](payment-methods.md#tips).

## The proof

The chain shows neither who was paid nor how much. Whoever paid proves it with an `OutProof`, as
Monero's wallets make one with `get_tx_proof`, from:

- the transaction's id;
- the recipient's address that was paid, as their [Payment methods](payment-methods.md) have it; and
- as its message, the tipper's DID.

It shows others that payment alone, and nothing else of either wallet.

## Checking the payment

It's paid if the `proof` holds, as with `check_tx_proof`, for the `txid`, one of the recipient's
addresses, and the DID of the tip's author as the message. What was paid is the amount that this finds.

- **A transaction that isn't in a block yet** may still fail to get in one. Clients SHOULD show it at
  once, as on its way.
- **Whoever runs the node** that a client asks learns which transactions it asks about. Clients SHOULD
  let the user choose it.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "monero-tip",
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "recipient": { "type": "url", "max": 2048, "index": ["exact"] },
      "amountPiconero": { "type": "integer", "min": 1, "index": ["exact", "sort"] },
      "txid": { "type": "string", "pattern": "[0-9a-f]{64}", "index": ["exact"] },
      "proof": { "type": "string", "max": 4096, "pattern": "OutProofV2[1-9A-HJ-NP-Za-km-z]+" },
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
    "required": ["subject", "recipient", "amountPiconero", "txid", "proof"]
  }
}
```

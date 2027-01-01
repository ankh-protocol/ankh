# Lightning tip

Says that its author paid someone over Lightning: for a post, an app, or just because.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<lightning-tip>",
  "published": "2026-12-24T19:00:00.000Z",
  "body": {
    "subject": "ankh:did:key:uoCQ1CJy…dKsw/<post>/dl4h5ttapvxwb",
    "recipient": "did:key:uoCQ1CJy…dKsw",
    "amountMsat": 21000000,
    "paymentHash": "0b9d6f…c41e",
    "verify": "https://wallet.example/verify/0b9d6f…c41e",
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
| `amountMsat` | `integer` | yes | How much, in thousandths of a satoshi, as its author says |
| `paymentHash` | `string` | yes | The payment hash of the invoice that was paid, in hex |
| `verify` | URL | yes | The `verify` URL that came with the invoice ([LUD-21](https://github.com/lnurl/luds/blob/luds/21.md)) |
| `content` | `string` | no | Something to say with it, plain text |
| `mentions` | `array` of URI | no | Up to 8. SHOULD have the recipient, so they are told |
| `refs` | `array` of refs | no | Which version it's for, and relays ([References](fields.md#references)). It has no previews |

What goes for every tip is in [Tips](payment-methods.md#tips).

## Checking the payment

A preimage shows that some invoice was paid, not whose, so a client goes by the provider of the
recipient's Lightning address or LNURL. It gets their details, as if to pay them
([LUD-06](https://github.com/lnurl/luds/blob/luds/06.md),
[LUD-16](https://github.com/lnurl/luds/blob/luds/16.md)), and checks that:

1. `verify` is an `https:` URL, on the same host as those details or their `callback`. It MUST NOT
   be fetched otherwise;
2. it answers that the invoice is `settled`;
3. the payment hash of the invoice it gives, `pr`, is the `paymentHash`; and
4. that invoice's description hash is the SHA-256 of the details' `metadata`. Without that,
   it could be anyone's with the same provider.

What was paid is the amount of that invoice.

So it's the provider's word. Not every provider has such a URL, or makes such invoices, or
keeps answering for good. A client MAY remember what it found.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "lightning-tip",
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "recipient": { "type": "url", "max": 2048, "index": ["exact"] },
      "amountMsat": { "type": "integer", "min": 1, "index": ["exact", "sort"] },
      "paymentHash": { "type": "string", "pattern": "[0-9a-f]{64}", "index": ["exact"] },
      "verify": { "type": "url", "max": 2048 },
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
    "required": ["subject", "recipient", "amountMsat", "paymentHash", "verify"]
  }
}
```

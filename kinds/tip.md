# Tip

Says that its author paid someone: for a post, an app, or just because. It's for
any means of paying, from Lightning to cash. The payment itself is made elsewhere,
by the ways its recipient names in [Payment methods](payment-methods.md) or any other.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<tip>",
  "published": "2026-12-24T19:00:00.000Z",
  "body": {
    "subject": "ankh:did:key:uoCQ1CJy…dKsw/<article>/why-ankh",
    "recipient": "did:key:uoCQ1CJy…dKsw",
    "amount": 21000000,
    "currency": "msat",
    "method": "lightning",
    "transaction": "0b9d6f…c41e",
    "content": "I finally get lattices.",
    "mentions": ["did:key:uoCQ1CJy…dKsw"]
  },
  …
}
```

**It's a claim until its recipient confirms it**, with a
[Tip receipt](tip-receipt.md). It's regular, so what they confirmed can't be changed
afterwards.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | What it's for, in its one form ([02 §5.2](../spec/02-records.md#52-referring-to-things)): a record, a web page, or the recipient, if it's for nothing else |
| `recipient` | URI | yes | Who was paid, on Ankh or elsewhere, as in `mentions` ([Mentions](fields.md#mentions)) |
| `amount` | `integer` | no | How much, in the smallest unit of `currency` ([Money](fields.md#money)) |
| `currency` | `string` | no | Of what: `msat`, `USD` ([Money](fields.md#money)) |
| `method` | `string` | no | By what means, in a word ([Methods](#methods)) |
| `transaction` | `string` | no | The payment's own id there |
| `proof` | `string` | no | What shows that it was paid, as the method has it |
| `content` | `string` | no | Something to say with it, plain text |
| `mentions` | `array` of URI | no | Up to 8. SHOULD have the recipient, so they are told |
| `refs` | `array` of refs | no | Which version it's for, and relays ([References](fields.md#references)). It has no previews |

- `amount` and `currency` go together. Without them it's a tip of an amount
  that isn't said. Clients ignore one without the other.
- **One tip is to one person.** To split a payment, make a tip for each.
- To tip in private, pay, and publish nothing, or say so in a [Room](room.md).

## Methods

`method` is a lowercase word, with hyphens. Any may be used, and a client shows one it
doesn't know as it is.

| `method` | `transaction` | `proof` |
| --- | --- | --- |
| `lightning` | The payment hash, in hex | The preimage, in hex. Its SHA-256 is the payment hash. It shows that an invoice was paid, not whose |
| `bitcoin` | The transaction's id | None: the chain has it. Only the recipient can tell a silent payment |
| `monero` | The transaction's id | An `OutProof` for the recipient's address, with the tipper's DID as its message |
| `ethereum` | The transaction's hash | None: the chain has it |
| `paypal`, `bank`, `card` | Whatever the recipient would know it by | None |
| `cash` | None | None |

For another blockchain, use its name: `solana`, `litecoin`.

## Writing

1. Read the recipient's [Payment methods](payment-methods.md), and pay by one.
2. Publish the tip, once it's paid, to its author's homes and the recipient's
   ([11 §3](../spec/11-homes.md#3-publishing)), or if its `subject` is in a space, in the space.

- **It's public**, and `transaction` ties an identity to a payment, and on a
  blockchain to all that its address ever paid. Clients MUST say so, and MUST NOT add
  `transaction` or `proof` unless the user agrees.
- Without `transaction`, the recipient can only go by the amount and the time.

## Reading

- **Count only confirmed tips** in totals, rankings and thanks: those with a receipt by their
  `recipient`. A client MAY show others, as what their authors say.
- Clients MAY check a `proof` themselves. One that holds shows that someone paid,
  not that it was the tip's author.
- Amounts in different currencies aren't added up unless converted, and shown as
  estimates.
- A tip whose `recipient` isn't the author of its `subject` is still one, but clients MUST show whom it
  was to.

## Queries

| Finds | Query |
| --- | --- |
| Tips for something | `{"kind": <tip>, "body.subject": <uri>}` |
| Tips to someone | `{"kind": <tip>, "body.recipient": <them>}` |
| Tips by someone | `{"kind": <tip>, "author": <them>}` |

Confirmed tips for something, `<them>` being who was paid
([08 §8](../spec/08-queries.md#8-joins)), the largest first:

```json query
{ "where": {
    "kind": "<tip>",
    "body.subject": "ankh:did:key:uoCQ1CJy…dKsw/<article>/why-ankh",
    "body.recipient": "<them>",
    "meta.uri": { "$in": { "$from": { "kind": "<tip-receipt>", "author": "<them>" }, "$select": "body.subject" } } },
  "sort": { "body.amount": -1 } }
```

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "tip",
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "recipient": { "type": "url", "max": 2048, "index": ["exact"] },
      "amount": { "type": "integer", "min": 1, "index": ["exact", "sort"] },
      "currency": { "type": "string", "min": 1, "max": 256, "index": ["exact"] },
      "method": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*", "index": ["exact"] },
      "transaction": { "type": "string", "min": 1, "max": 512, "index": ["exact"] },
      "proof": { "type": "string", "min": 1, "max": 10000 },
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
    "required": ["subject", "recipient"]
  }
}
```

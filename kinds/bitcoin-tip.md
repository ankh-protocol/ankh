# Bitcoin tip

Says that its author paid someone in bitcoin, on the chain: for a post, an app, or just because.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<bitcoin-tip>",
  "published": "2026-12-24T19:00:00.000Z",
  "body": {
    "subject": "ankh:did:key:uoCQ1CJy…dKsw/<post>/dl4h5ttapvxwb",
    "recipient": "did:key:uoCQ1CJy…dKsw",
    "amountSat": 21000,
    "txid": "4e7a10…93bf",
    "content": "I finally get lattices.",
    "mentions": ["did:key:uoCQ1CJy…dKsw"]
  },
  …
}
```

It's regular, as a payment is made once. One over Lightning is a [Lightning tip](lightning-tip.md).

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | What it's for, in its one form ([02 §5.2](../spec/02-records.md#52-referring-to-things)): a record, a web page, or the recipient, if it's for nothing else |
| `recipient` | URI | yes | Who was paid, on Ankh or elsewhere, as in `mentions` ([Mentions](fields.md#mentions)) |
| `amountSat` | `integer` | yes | How much, in satoshis, as its author says |
| `txid` | `string` | yes | The transaction's id, in hex, as wallets show it |
| `proof` | `base64url` | no | What shows that it paid a silent-payment address ([below](#silent-payments)). None for an ordinary address |
| `content` | `string` | no | Something to say with it, plain text |
| `mentions` | `array` of URI | no | Up to 8. SHOULD have the recipient, so they are told |
| `refs` | `array` of refs | no | Which version it's for, and relays ([References](fields.md#references)). It has no previews |

What goes for every tip is in [Tips](payment-methods.md#tips).

## Checking the payment

It's paid if the transaction has an output to one of the recipient's addresses. What was paid is
what those outputs hold.

- **To an ordinary address**, the chain shows it, but not who paid. When several tips name one
  transaction, clients count it, and SHOULD NOT say whose it was.
- **A transaction that isn't in a block yet** can still be replaced. Clients SHOULD show it at once,
  as on its way.
- **Whoever runs the server** that a client asks about the chain learns what it asks. Clients SHOULD
  let the user choose it.

### Silent payments

A payment to a silent-payment address
([BIP 352](https://github.com/bitcoin/bips/blob/master/bip-0352.mediawiki)) shows others
nothing, unless whoever made it proves where it went. `proof` is then 97 bytes:

1. The 33 bytes of `C`, compressed, which is `a·B_scan`: `a` is the sum of the private keys of
   the transaction's inputs, as BIP 352 adds them up, and `B_scan` the address's scan key.
2. The 64 bytes of a proof that `C` was made with that `a`
   ([BIP 374](https://github.com/bitcoin/bips/blob/master/bip-0374.mediawiki)), whose message
   `m` is the SHA-256 of the tipper's DID.

With `C`, anyone finds the outputs to the address as its owner does, `input_hash·C` being the
shared secret. It opens no payment made with other inputs' keys.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "bitcoin-tip",
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "recipient": { "type": "url", "max": 2048, "index": ["exact"] },
      "amountSat": { "type": "integer", "min": 1, "index": ["exact", "sort"] },
      "txid": { "type": "string", "pattern": "[0-9a-f]{64}", "index": ["exact"] },
      "proof": { "type": "base64url", "min": 130, "max": 130 },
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
    "required": ["subject", "recipient", "amountSat", "txid"]
  }
}
```

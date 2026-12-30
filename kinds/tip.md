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
    "proof": "https://wallet.example/verify/0b9d6f…c41e",
    "content": "I finally get lattices.",
    "mentions": ["did:key:uoCQ1CJy…dKsw"]
  },
  …
}
```

**It counts once its payment is found**, which any client can look for itself
([Checking the payment](#checking-the-payment)). Its recipient has nothing to do, so it counts
even while they're away. A tip whose payment can't be checked is only its author's word.

It's regular, as a payment is made once.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | What it's for, in its one form ([02 §5.2](../spec/02-records.md#52-referring-to-things)): a record, such as a [Fundraiser](fundraiser.md), a web page, or the recipient, if it's for nothing else |
| `recipient` | URI | yes | Who was paid, on Ankh or elsewhere, as in `mentions` ([Mentions](fields.md#mentions)) |
| `amount` | `integer` | no | How much, in the unit that `currency` names ([Money](fields.md#money)) |
| `currency` | `string` | no | Of what: `msat`, `USD` ([Money](fields.md#money)) |
| `method` | `string` | no | By what means, in a word ([Methods](#methods)) |
| `transaction` | `string` | no | The payment's own id there. Without it and `method`, the tip can't be checked |
| `proof` | `string` | no | What else it takes to check the payment, as the method has it |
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
| `bitcoin` | The transaction's id | None, if it was to an ordinary address. For a silent payment, [the one below](#silent-payments) |
| `ethereum` | The transaction's hash | None |
| `monero` | The transaction's id | An `OutProof` for the recipient's address, with the tipper's DID as its message |
| `lightning` | The payment hash, in hex | The `verify` URL that came with the invoice ([LUD-21](https://github.com/lnurl/luds/blob/luds/21.md)) |
| `paypal`, `bank`, `card`, `cash` | None: nobody else can look | None |

For another blockchain, use its name: `solana`, `litecoin`.

### Silent payments

A payment to a silent-payment address
([BIP 352](https://github.com/bitcoin/bips/blob/master/bip-0352.mediawiki)) shows others
nothing, unless whoever made it proves where it went. `proof` is then 97 bytes, in base64url:

1. The 33 bytes of `C`, compressed, which is `a·B_scan`: `a` is the sum of the private keys of
   the transaction's inputs, as BIP 352 adds them up, and `B_scan` the address's scan key.
2. The 64 bytes of a proof that `C` was made with that `a`
   ([BIP 374](https://github.com/bitcoin/bips/blob/master/bip-0374.mediawiki)), whose message
   `m` is the SHA-256 of the tipper's DID.

With `C`, anyone finds the outputs to the address as its owner does, `input_hash·C` being the
shared secret. It opens no payment made with other inputs' keys.

## Checking the payment

The payment has to have gone to one of the recipient's own methods: those in their
[Payment methods](payment-methods.md) or, if they're the author of the `subject` and it's a
[Fundraiser](fundraiser.md), its `methods`. Then:

| `method` | It's paid if |
| --- | --- |
| `bitcoin`, `ethereum` and other public chains | the transaction didn't fail, and paid that address |
| `bitcoin`, to a silent-payment address | the proof holds, for the tip's author, and the transaction has an output to that address |
| `monero` | the `OutProof` holds, for that address, with the tip's author in its message |
| `lightning` | all of what's [below](#lightning) holds |

- **The amount is what the payment paid**, not what the tip says.
- **A payment counts once** for each recipient, however many tips name it.
- **On an ordinary address, the chain doesn't say who paid.** When several tips name one payment,
  clients count it, and SHOULD NOT say whose it was, unless only one has a proof that names
  its author.
- **A payment that isn't in a block yet** can still be replaced. Clients SHOULD show it at once,
  as on its way.
- **What can't be checked** is shown as its author's word, or not at all, and MUST NOT count in
  totals or rankings. That includes a `method` the client can't check, or an address that is no
  longer among the recipient's methods. A client that couldn't look, as a server didn't answer,
  SHOULD say so rather than that nobody paid.
- **Whoever runs the server** that a client asks about a chain learns what it asks. Clients SHOULD let
  the user choose it.

### Lightning

A preimage shows that some invoice was paid, not whose, so a client goes by the provider of the
recipient's Lightning address or LNURL. It gets their details, as if to pay them
([LUD-06](https://github.com/lnurl/luds/blob/luds/06.md),
[LUD-16](https://github.com/lnurl/luds/blob/luds/16.md)), and checks that:

1. `proof` is an `https:` URL, on the same host as those details or their `callback`. It MUST NOT
   be fetched otherwise;
2. it answers that the invoice is `settled`;
3. the payment hash of the invoice it gives, `pr`, is the `transaction`; and
4. that invoice's description hash is the SHA-256 of the details' `metadata`. Without that,
   it could be anyone's with the same provider.

So it's the provider's word. Not every provider has such a URL, or makes such invoices, or
keeps answering for good. A client MAY remember what it found.

## Writing

1. Read the recipient's [Payment methods](payment-methods.md), and pay by one, if possible
   one that can be checked.
2. Publish the tip as soon as it's paid, to its author's homes and the recipient's
   ([11 §3](../spec/11-homes.md#3-publishing)). The app that paid knows that it did, so it shows
   the tip at once.

- **It's public**, and `transaction` ties an identity to a payment, and on a
  blockchain to all that its address ever paid. Clients MUST say so, and MUST NOT add
  `transaction` or `proof` unless the user agrees. They SHOULD also say that without them
  the tip won't count.
- **Recipients who want tips to count** offer a method that can be checked, and keep an address among
  their methods after they stop using it.

## Reading

- **Count only tips whose payment was found** in totals, rankings and thanks.
- Nothing stops people from paying themselves, so a total says what was paid, not how
  many wanted to.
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
| Tips for something that may be checked | `{"kind": <tip>, "body.subject": <uri>, "body.transaction": {"$exists": true}}` |
| Others that name the same payment | `{"kind": <tip>, "body.transaction": <its id>}` |

Relays don't look for payments, so the client does, for the tips it gets.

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

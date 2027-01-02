# Payment methods

How to pay someone.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<payment-methods>",
  "slot": "",
  "published": "2026-12-01T09:00:00.000Z",
  "updated": "2026-12-01T09:00:00.000Z",
  "body": {
    "methods": [
      "bitcoin:?sp=sp1qqgste7k9hx0qftg6qmwlkqtwuy6cycyavzmzj85c6qdfhjdpdjtdgqjuexzk6murw56suy3e0rd2cgqvycxttddwsvgxe2usfpxumr70xc9pkqwv",
      "monero:4AdUndXHHZ6cfufTMvppY6JwXNouMBzSkbLYfpAV5Usx3skxNgYeYTRj5UzqtReoS44qo9mtmXCqY45DJ852K5Jv2684Rge",
      "scruple:xsl1pjlffln3nxzqla4hfrvreua92jjxzpn7n43fm63jf7rfg6pau84gsph7z4r"
    ]
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `methods` | `array` of URI | yes | 1 to 16 ways to pay them, the ones they prefer first |

Each is a URI of its scheme's own: `bitcoin:`
([BIP 321](https://github.com/bitcoin/bips/blob/master/bip-0321.mediawiki)),
`monero:`, `scruple:` with an [address](https://scruple.money/spec) that starts with `xsl1`,
`ethereum:` ([EIP-681](https://eips.ethereum.org/EIPS/eip-681)).

- The order is only a preference: whoever pays can use any of them.
- To say that one paid, in public, is a [tip](#tips).
- Methods are public and stay put, so an on-chain one SHOULD be an address
  that can be paid many times unlinked: a silent-payment address
  ([BIP 352](https://github.com/bitcoin/bips/blob/master/bip-0352.mediawiki)),
  not an address every payment would reuse. It goes in `sp`: `bitcoin:?sp=sp1…`. An ordinary address does let anyone find what a
  [Bitcoin tip](bitcoin-tip.md) says was paid, with no proof, and shows all else that
  came to it.
- Scruple has no address of that sort, so anyone can see all that a `scruple:` one was paid. It
  SHOULD be one kept for this alone.
- A wallet's key can be limited to this kind
  ([01 §4.1](../spec/01-keys.md#41-limited-keys)), so it keeps them current
  and can't touch the rest.

## Tips

A tip says that its author paid someone. There's a kind for each way of paying, as each is checked
in its own way: [Bitcoin tip](bitcoin-tip.md), [Monero tip](monero-tip.md) and
[Scruple tip](scruple-tip.md). The payment itself is made elsewhere.

**It counts once its payment is found**, which any client can look for itself, as each kind's page
says. Its recipient has nothing to do, so it counts even while they're away.

- **The payment has to have gone to one of the recipient's `methods`.** So they keep an address there
  after they stop using it.
- **What counts is what the payment paid**, not the amount that the tip says.
- **A payment counts once** for each recipient, however many tips name it.
- **A tip whose payment isn't found** is shown as its author's word, or not at all, and MUST NOT count
  in totals or rankings. A client that couldn't look, as a server didn't answer, SHOULD say so
  rather than that nobody paid.
- **If its `recipient` isn't the author of its `subject`**, clients MUST show whom it was to.

To tip someone, pay them, and publish the tip at once, to its author's homes and the
recipient's ([13 §3](../spec/13-homes.md#3-publishing)).

- **One tip is to one person.** To split a payment, make a tip for each.
- **It's public, and ties an identity to a payment**, and on a blockchain maybe to all that its
  address ever paid. Clients MUST say so before they publish one.
- To tip in private, pay, and publish nothing, or say so in a [Room](room.md).

| Finds | Query |
| --- | --- |
| Tips for something | `{"kind": {"$in": [<bitcoin-tip>, <monero-tip>, <scruple-tip>]}, "body.subject": <uri>}` |
| Tips to someone | `{"kind": {"$in": [<bitcoin-tip>, <monero-tip>, <scruple-tip>]}, "body.recipient": <them>}` |
| Others that name the same payment | `{"kind": <bitcoin-tip>, "body.txid": <its id>}` |

Relays don't look for payments, so the client does, for the tips it gets.

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "payment-methods",
  "slot": { "type": "string", "max": 0 },
  "body": {
    "type": "object",
    "fields": {
      "methods": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 16, "unique": true }
    },
    "required": ["methods"]
  }
}
```

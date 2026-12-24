# Payment methods

How to pay someone.

| Kind | `payment-methods` |
| --- | --- |
| Id | `bafkreierof6ocz3n2yjdufzirvseejmat6m44vs5zvly4t6crpqnn7ojlm` |
| Storage | addressable |
| Slot | `""` |
| In a space | may be |
| Read by | anyone |
| Deleted by | its author |

```json
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<payment-methods>",
  "slot": "",
  "published": "2026-12-01T09:00:00.000Z",
  "updated": "2026-12-01T09:00:00.000Z",
  "body": {
    "methods": [
      "lightning:heidi@getalby.com",
      "bitcoin:sp1qqgste7k9hx0qftg6qmwlkqtwuy6cycyavzmzj85c6qdfhjdpdjtdgqjuexzk6murw56suy3e0rd2cgqvycxttddwsvgxe2usfpxumr70xc9pkqwv",
      "monero:4AdUndXHHZ6cfufTMvppY6JwXNouMBzSkbLYfpAV5Usx3skxNgYeYTRj5UzqtReoS44qo9mtmXCqY45DJ852K5Jv2684Rge"
    ]
  },
  …
}
```

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `methods` | `array` of URI | yes | 1 to 16 ways to pay them, the one to use first first |

Each is a URI of its scheme's own: `lightning:` with a Lightning address or an
LNURL, `bitcoin:`
([BIP 21](https://github.com/bitcoin/bips/blob/master/bip-0021.mediawiki)),
`monero:`, `ethereum:` ([EIP-681](https://eips.ethereum.org/EIPS/eip-681)).

- A client offers the first it can pay, and ignores the rest.
- Methods are public and stay put, so an on-chain one SHOULD be an address
  that can be paid many times unlinked: a silent-payment address (`sp1…`,
  [BIP 352](https://github.com/bitcoin/bips/blob/master/bip-0352.mediawiki)),
  not an address every payment would reuse.
- A wallet's key can be limited to this kind
  ([03 §4.1](../spec/03-keys.md#41-limited-keys)), so it keeps them current
  and can't touch the rest.
- In a space, they work as profiles do ([In a space](profile.md#in-a-space)).

## Definition

The exact definition, whose hash is the kind's id
([02 §2](../spec/02-definitions.md#2-kind-ids)):

<details>
<summary>Show it</summary>

```json
{
  "name": "payment-methods",
  "storage": "addressable",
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

</details>

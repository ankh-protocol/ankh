# 08 Migrating from Nostr

Nostr accounts are secp256k1 keys. Once those can be forged, anyone can sign
anything as any Nostr user, including "I moved to this Ankh identity". A
migration claim is only worth something if it can be shown to **predate** the
break. Ankh dates claims with OpenTimestamps, which rests on SHA-256 and
Bitcoin's proof of work, not on elliptic curves.

> **This is urgent.** Every claim made and timestamped before the cutoff can
> be trusted after it. Every claim after it can't. Clients should ship
> migration before anything else in Ankh.

## 1. Overview

1. The user creates an Ankh identity.
2. Their Nostr key signs a **claim** naming the identity, and publishes it on
   Nostr.
3. The claim's id is timestamped with OpenTimestamps right away.
4. Once the timestamp is confirmed in Bitcoin (usually within a few hours),
   the identity publishes the claim and its proof in a `nostr-link` event.
5. Clients map the Nostr key to the identity, so follows, mentions and
   history carry over.

Step 4 can happen at any time later. What has to be early is step 3.

## 2. The claim

A claim is a Nostr event ([NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md))
of kind `1776`, signed by the migrating Nostr key:

```json
{
  "kind": 1776,
  "pubkey": "<nostr pubkey hex>",
  "created_at": 1765070000,
  "tags": [["ankh", "<identity hex>"]],
  "content": "I've moved to Ankh: ankh1…",
  "id": "…",
  "sig": "…"
}
```

- It has exactly one `ankh` tag, holding the identity in hex.
- `content` is free text for Nostr clients that don't know the kind.
- It is a Nostr event, so its `created_at` is in seconds, as Nostr requires.

The client publishes it to the user's Nostr relays, and also publishes a
[NIP-03](https://github.com/nostr-protocol/nips/blob/master/03.md) attestation
(kind `1040`) when its OpenTimestamps proof is complete, so Nostr clients can
show "moved to" with evidence.

## 3. The link

The identity accepts the claim with an event of kind `nostr-link`, whose slot
is the Nostr public key in hex:

```json
{
  "kind": "nostr-link",
  "slot": "<nostr pubkey hex>",
  "tags": [
    ["claim", "<the claim event as JSON>"],
    ["ots", "<base64url OpenTimestamps proof>"]
  ],
  "content": "",
  …
}
```

| Tag | Holds |
| --- | --- |
| `claim` | The complete claim event, serialized as JSON. |
| `ots` | A complete OpenTimestamps proof whose digest is the claim's `id` (as in NIP-03), with at least one Bitcoin attestation, in base64url. |

Both tags appear exactly once. Publishing both sides makes the link two-way:
the Nostr key named the identity, and the identity accepted the Nostr key.

## 4. Validating a migration

A verifier accepts that Nostr key `P` migrated to identity `A` when:

1. `A` has published a valid `nostr-link` event with slot `P`, whose `claim`
   is a valid Nostr event (correct `id`, valid BIP-340 signature) by `P`, of
   kind `1776`, with one `ankh` tag equal to `A`.
2. Its `ots` proof is valid and attests the claim's `id` in a Bitcoin block at
   height no greater than the **cutoff height** (§5). Checking it needs
   Bitcoin block headers, from the verifier's own node or a source it trusts.
3. No other identity has a valid claim for `P` attested in an earlier block.
   If two identities have claims for `P` attested in the same block, neither
   wins, and clients show both as disputed.

The earliest attested claim wins even if the user later makes another one:
claims can't be withdrawn. Once on Ankh, a user changes keys by issuing new
ones ([03](03-keys.md)), not by migrating again.

## 5. The cutoff

The **cutoff height** is a Bitcoin block height after which claims stop being
trusted, because by then secp256k1 signatures may be forgeable. It is a
constant clients ship with, and it can only move earlier.

> **To be decided.** It should be set as soon as possible, and announced
> widely. Until it is set, clients accept claims at any height and show them
> as provisional.

Users who migrate after the cutoff have to prove themselves some other way:
a [name](07-names.md) at a domain their Nostr profile already named,
or people vouching for them. Clients can show such links, but not as proven.

An adversary who could already forge secp256k1 signatures before the cutoff
can make claims that pass these checks. Ankh can't defend against that, and
nothing else can either.

## 6. Carrying things over

- **Follows.** A client converting a Nostr follow list (kind `3`) looks up each
  key's migration and publishes one `follow` event per migrated identity, with
  that identity as the slot ([04 §9](04-events.md#9-nostrs-kinds-and-tags)).
  Keys that haven't migrated can be kept in a private list until they do.
- **Profile.** Kind 0's JSON becomes a `profile` event
  ([04 §10.1](04-events.md#101-profiles)): `about` becomes the content, each
  other member becomes a tag of the same name (`name`, `picture`, `banner`,
  `website`, `lud16`, `bot`), and `nip05` becomes a `name_address` tag
  ([07](07-names.md)) once its domain serves the Ankh identity.
- **History.** Old events can be republished as Ankh events signed by a device,
  with the kind mapped by [04 §9](04-events.md#9-nostrs-kinds-and-tags), their
  original `created_at` (multiplied by 1,000), and a tag
  `["nostr", <original event id>]`. Each gets a ULID slot made from its
  original time, so it sorts correctly. They are new events with new ids; the
  tag only says where they came from.
- **Mentions.** A client showing a Nostr event that mentions a migrated key
  can link to the identity.

## 7. For Nostr relays and clients

Nostr relays don't need to change. Nostr clients that understand kind `1776`
SHOULD show a "moved to Ankh" notice on profiles with a valid,
timestamped claim, and SHOULD warn about unverified claims.

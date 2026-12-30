# Linked account

Says that its author has an account elsewhere: a name on a domain, a GitHub or
fediverse account, a Nostr key, an address on a blockchain. Anyone can say so,
so it counts only if the account says the same of the identity.

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<linked-account>",
  "slot": "bafkreib4zt…7yqe",
  "published": "2026-12-26T12:00:00.000Z",
  "updated": "2026-12-26T12:00:00.000Z",
  "body": {
    "subject": "did:pkh:eip155:1:0x9d8a62f656a8d1615c1294fd71e9cfb3e4855a4f",
    "proof": {
      "signature": "0x51c0…1b",
      "signed": "2026-12-26T12:00:00.000Z",
      "until": "2027-12-26T12:00:00.000Z"
    }
  },
  …
}
```

One record is one account, and an identity can have any number. To unlink an
account, delete its record.

## Fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `subject` | URI | yes | The account ([Which accounts](#which-accounts)) |
| `proof` | object | no | What the account's key signed, if it has one ([Signatures](#signatures)) |

## Which accounts

Each account has one URI, the one [Mentions](fields.md#mentions) use, so equal
accounts are equal strings. Clients MUST ignore a `subject` written otherwise.

| Account | `subject` | Names the identity in |
| --- | --- | --- |
| A name on a domain | `acct:heidi@heidi.example`, in lowercase | the domain's names file ([Names](#names)) |
| GitHub | `https://github.com/heidi`, in lowercase | its bio ([Bios](#bios)) |
| ActivityPub | the actor's `id` | the actor's `summary`, or the `value` of an `attachment` ([Bios](#bios)) |
| Nostr | `nostr:npub1…`, with no relays | a signature |
| Ethereum | `did:pkh:eip155:1:0x…`, in lowercase; for a contract, its chain's number in place of `1`. A key is one account, on chain `1`, whatever chains it's used on | a signature |
| Bitcoin | `did:pkh:bip122:000000000019d6689c085ae165831e93:bc1…`, in lowercase | a signature |

- `did:pkh` is a [DID](https://github.com/w3c-ccg/did-pkh) that names a
  blockchain address. Bitcoin's are native SegWit addresses.
- An account of another sort is valid, and clients that don't know how to check
  it treat it as unknown ([Checking](#checking)).

## Bios

A bio says that an identity is its owner's with `ankh=` and the identity, about 60
characters, anywhere in it:

```
Mountains, mostly. ankh=did:key:uoCQVf6g…tppw
```

- ASCII letters, digits, `-` and `_` MUST NOT touch it on either side.
- **An identity without `ankh=` is only mentioned**, and MUST be ignored: people
  write about others in their bios.
- **Clients MUST read only the fields [Which accounts](#which-accounts) names**,
  never a page as a whole: others write on it too, in comments and replies.

| Account | Read from | MUST have |
| --- | --- | --- |
| GitHub | `https://api.github.com/users/heidi`, its `bio` | `login`, the account's name in any case |
| ActivityPub | the actor's `id`, asked for as `application/activity+json` | that media type, or `application/ld+json` with ActivityStreams' profile; `id`, the `subject` exactly, once written as a `url` is ([03 §5.10](../spec/03-definitions.md#510-url)); `type`, one of an actor: `Application`, `Group`, `Organization`, `Person`, `Service` |

An answer without what it must have isn't the account's, and the account is
unknown ([Checking](#checking)). Otherwise a file that anyone may upload to a
server could pass for an account there.

## Names

A domain says whose its names are in one file, which can be static:

```
GET https://heidi.example/.well-known/ankh.json?name=heidi
```

```json names-file
{
  "names": {
    "heidi": "did:key:uoCQVf6g…tppw",
    "_": "did:key:uoCQVf6g…tppw"
  },
  "relays": {
    "did:key:uoCQVf6g…tppw": ["https://relay.example.com", "https://ankh.example.org"]
  }
}
```

| Member | Required | Meaning |
| --- | --- | --- |
| `names` | yes | Whose each name is, by what's before its `@` |
| `relays` | no | Up to 3 relays to look for an identity's records on ([07 §1.1](../spec/07-relays.md#11-relay-urls)), SHOULD be its [homes](../spec/11-homes.md) |

- A name is 1 to 64 of `a`–`z`, `0`–`9`, `.`, `_` and `-`. Its domain has at
  least two labels, no port, and is in ASCII (`xn--…`).
- `_@heidi.example` is the domain's own, and is shown as `heidi.example`.
- `?name=` lets a server with many names answer with one. A static file ignores
  it, so the answer MAY have others.
- The server MUST NOT redirect ([Checking](#checking)).
- The server MUST send `Access-Control-Allow-Origin: *`, or apps on the web
  can't read it.
- Clients MUST ignore members they don't know, and MAY stop reading at 64 KiB.

**To find someone by name**, fetch the file, take the identity, and ask the
`relays` for their homes, profile and account records. Until those name the
account too, it's only the domain's claim, and clients MUST NOT show the name as
the identity's.

## Signatures

An account that is a key signs this text, with the record's `author`, `subject`,
`signed` and `until`, lines joined by `\n` and none after the last:

```
This account is linked to an Ankh identity.
Identity: did:key:uoCQVf6g…tppw
Account: did:pkh:eip155:1:0x9d8a62f656a8d1615c1294fd71e9cfb3e4855a4f
Signed: 2026-12-26T12:00:00.000Z
Until: 2027-12-26T12:00:00.000Z
```

`proof` has:

| Member | Required | Meaning |
| --- | --- | --- |
| `signature` | yes | As the account's kind of key writes it (below) |
| `signed` | yes | When it was signed, as its author says |
| `until` | yes | When it stops counting. SHOULD be at most a year after `signed` |

| Account | `signature` |
| --- | --- |
| Nostr | The `sig` of an event ([NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)) of kind `26540` with the text as `content`, no `tags`, and `signed` in whole seconds, rounded down, as `created_at`. A signer makes it with `nostr-sign` ([12 §3.9](../spec/12-signers.md#39-nostr-sign)). The event isn't published |
| Ethereum | `personal_sign`'s 65 bytes ([EIP-191](https://eips.ethereum.org/EIPS/eip-191)), as `0x` and lowercase hex. If they aren't by the address's own key, or its chain isn't `1`, it may be a contract's: ask its `isValidSignature` on that chain ([EIP-1271](https://eips.ethereum.org/EIPS/eip-1271)), whose signatures may have another length. A client that can't ask finds it unknown |
| Bitcoin | [BIP 322](https://github.com/bitcoin/bips/blob/master/bip-0322.mediawiki)'s simple form, with its prefix: `smp…` |

`until` is there because nobody can take a signature back: whoever has the
account's key, but no longer the identity, can only wait for it to pass. To
renew one, sign again and publish a new version.

## Checking

A client finds an account **linked** to an identity if both name each other:

1. The identity names the account: in the `subject` of an account record, or the
   `account` of its [Profile](profile.md#the-account-shown), whose author it is.
2. The account names the identity: where [Which accounts](#which-accounts) says,
   now, or in a `proof` whose `until` hasn't passed.

| State | When | Clients |
| --- | --- | --- |
| Linked | Both name each other | MAY show it, with where it is and when it was checked |
| Not linked | The account was read and doesn't name the identity; its server answered `404` or `410`; or there's no good signature, or its `until` has passed | MUST NOT show it as theirs |
| Unknown | It couldn't be read, by any other answer or none, or the client can't check it | MUST NOT show it as theirs, nor say that it isn't |

- **Clients MUST NOT follow redirects** when they read an account: many sites
  have one that leads wherever its URL says, and whatever is there would pass for
  the site's.
- **It says that one person controls both, not who they are.** Clients SHOULD say
  what was found, `heidi on GitHub, checked today`, and not that someone is
  "verified".
- **Checking tells the account's server who looks.** Clients SHOULD keep what
  they found for a day or so, and in feeds SHOULD use only that, or a verifier's
  word ([Account check](account-check.md)).
- Browsers can't read some servers, and some fediverse servers answer only signed
  requests. A verifier can check those.
- Whoever fetches for others, as a verifier does, MUST refuse domains that lead
  to private addresses: anyone can name any domain.

## What it's worth

- **A stolen signing key** can link the thief's accounts to the identity, but not
  its identity to the owner's accounts. [Known accounts](known-accounts.md) shows
  what's new.
- **Domains and names change hands.** So do GitHub's, once freed. The new owner's
  doesn't name the identity, so the link ends.
- **Nostr's, Ethereum's and Bitcoin's signatures aren't post-quantum.** Whoever
  breaks their curves can link anyone's address to an identity of their own.
- **An address shows all it ever paid.** Clients MUST say so before they publish
  one. For being paid, [Payment methods](payment-methods.md) needs no address
  that's linked to anyone.

## Queries

| Finds | Query |
| --- | --- |
| Someone's accounts | `{"kind": <linked-account>, "author": <them>}` |
| Who says that an account is theirs | `{"kind": <linked-account>, "body.subject": <its URI>}`: each to be checked |

## Definition

The exact definition, whose hash is the kind's id
([03 §2](../spec/03-definitions.md#2-kind-ids)):

```json definition
{
  "name": "linked-account",
  "slot": { "type": "cid", "from": ["body.subject"] },
  "body": {
    "type": "object",
    "fields": {
      "subject": { "type": "url", "max": 2048, "index": ["exact"] },
      "proof": {
        "type": "object",
        "fields": {
          "signature": { "type": "string", "min": 1, "max": 16384 },
          "signed": { "type": "timestamp" },
          "until": { "type": "timestamp" }
        },
        "required": ["signature", "signed", "until"]
      }
    },
    "required": ["subject"]
  }
}
```

# Test vectors

**TL;DR:** Deterministic JSON vectors built by `npm run vectors` from
[`scripts/build-vectors.ts`](../scripts/build-vectors.ts), so any other
implementation can rebuild the same bytes and check itself against them.

| File | Checks |
| --- | --- |
| `encoding.json` | Canonical JSON and CIDs; timestamps; keys, multicodec varints and the slots of key records issuing them; SLH-DSA-SHA2-128s and Falcon-512 signatures; X-Wing keys; `ankh:` addresses, including spaces ([10 §2](../../spec/10-spaces.md#2-records-in-a-space)); query URLs ([05 §2.2](../../spec/05-relays.md#22-queries)); CIDs, identities and keys that are malformed, or well-formed but unsupported (SHA3-256, dag-cbor, `did:web`, `did:plc`, ML-DSA-44, Ed25519…) ([01 §2](../../spec/01-encoding.md#2-hashing), [§5](../../spec/01-encoding.md#5-keys), [02 §1](../../spec/02-identity.md#1-the-identity)); HyperLogLog hashes, registers, estimates and merged counts ([05 §2.7](../../spec/05-relays.md#27-merging-counts-across-relays)) |
| `kinds.json` | Kind definitions ([04 §3](../../spec/04-records.md#3-kinds)) with ids and indexed paths: the nineteen kinds [04 §7](../../spec/04-records.md#7-kinds-this-specification-defines) lists and the example kinds the other vectors use; definitions with `readers`, `deleters` and `deletes`; invalid definitions with reasons ([04 §3.5](../../spec/04-records.md#35-checking-a-definition)); I-Regexp patterns ([04 §3.3](../../spec/04-records.md#33-types), [RFC 9485](https://www.rfc-editor.org/rfc/rfc9485)), allowed or refused, with strings they match |
| `keys.json` | An identity with Falcon-512 keys that are compromised, renewed (one of them after it was compromised, which changes nothing, [04 §4.1](../../spec/04-records.md#41-addresses)), retired and limited by `allow` ([03 §1.1](../../spec/03-keys.md#11-limited-keys)), plus an unsupported ML-DSA-44 key ([03 §1](../../spec/03-keys.md#1-the-key-record)); a second identity; an app's and a signer's connection identities ([09 §1](../../spec/09-channels.md#1-connection-identities)); each key's resolved state |
| `records.json` | Records checked against `keys.json`, each with its expected result (valid, invalid, unresolved, unsupported): edits and blind edits, deletions, of everything too ([04 §6.1](../../spec/04-records.md#61-deleting-everything)), references, proof of work ([04 §1.3](../../spec/04-records.md#13-proof-of-work)), patterns, auth records, bad signatures, limited keys, a space, its members and its owner's deletions of others' records ([10](../../spec/10-spaces.md)), unions ([04 §3.3](../../spec/04-records.md#33-types)), wraps by nobody and the message they carry ([04 §1.4](../../spec/04-records.md#14-records-by-nobody), [06 §3](../../spec/06-encryption.md#3-wraps)), a record of every kind the spec defines ([04 §7](../../spec/04-records.md#7-kinds-this-specification-defines)), profiles, one in a space too, follows, posts with facets, custom emoji, labels and previews of web pages, reactions and reposts ([13](../../spec/13-social.md)), media within their limits and over them ([08 §3](../../spec/08-conventions.md#3-media)), encrypted and not, and forms a later version adds ([04 §2](../../spec/04-records.md#2-validation)); bodies with the facets a client shows of them ([08 §8](../../spec/08-conventions.md#8-facets)) |
| `queries.json` | Queries over a store of the valid records, and the ids each returns in order: operators, indexes, text search, sorts, the order of arrival, joins, `meta` fields, `accept` ([05 §2.2](../../spec/05-relays.md#22-queries)), spaces, readers ([05 §2.8](../../spec/05-relays.md#28-readers)) and `as`, `fields`, key records by slot ([05 §3](../../spec/05-relays.md#3-keys)), `include` ([05 §2.9](../../spec/05-relays.md#29-includes)); queries that are refused, with the error; counts with registers; requests to publish, with the definitions they need, without them, and with others ([05 §2.1](../../spec/05-relays.md#21-publishing-records)); publishing into spaces step by step ([10 §6.1](../../spec/10-spaces.md#61-publishing)), and deleting everything someone wrote, there and everywhere; challenges to records and auth records short of work ([05 §4.1](../../spec/05-relays.md#41-challenges)), and records a relay's rules don't take ([05 §5.1](../../spec/05-relays.md#51-which-records-it-takes)) |
| `encryption.json` | Records with `encrypted` and `sealed` fields ([04 §3.3](../../spec/04-records.md#33-types)), wraps and a kind like them among them, what they decrypt to and which kinds a client needs permission for ([06 §2.1](../../spec/06-encryption.md#21-sealed-fields), [§2.2](../../spec/06-encryption.md#22-encrypted-fields), [07 §2.6](../../spec/07-signers.md#26-decrypt)); and ones that don't open: moved from another kind, field, author or reader, changed, or holding what they may not; encrypted files, whole, in several chunks and empty, with their secrets, lengths and CIDs, and ones that don't open ([06 §5](../../spec/06-encryption.md#5-encrypted-files)) |
| `signers.json` | What signers derive from an identity's derivation key ([02 §4](../../spec/02-identity.md#4-managing-keys-non-normative)): clients' secrets ([07 §2.4](../../spec/07-signers.md#24-derive)) and the default Nostr key ([07 §2.7](../../spec/07-signers.md#27-nostr)) |
| `auth.json` | `auth` records with the tokens they make ([12 §2](../../spec/12-http-auth.md#2-the-token)); requests to a service with tokens, for any request or one, good and bad, with who each is from or the error ([12 §3](../../spec/12-http-auth.md#3-what-a-service-checks), [§4](../../spec/12-http-auth.md#4-one-request)) |
| `sites.json` | Manifests of sites, valid and invalid, with the CID and size a record gives ([11 §2](../../spec/11-sites.md#2-the-manifest)); requests for paths, with the file, redirect or status each is answered with ([11 §4](../../spec/11-sites.md#4-paths)), by rules in `_redirects` too, valid and invalid ([11 §4.1](../../spec/11-sites.md#41-redirects)) |

## Deriving keys

`seed(label, n)` = the first `n` bytes of
`SHA-256("<label>:0") || SHA-256("<label>:1") || …`.

A key with label `L` and algorithm `A` uses `seed("A/L", n)` as its keygen
seed:

| `A` | Algorithm | `n` | Seed |
| --- | --- | --- | --- |
| `slh128s` | SLH-DSA-SHA2-128s | 48 | SK.seed ‖ SK.prf ‖ PK.seed (FIPS 205) |
| `falcon512` | Falcon-512 | 48 | the reference keygen seed |
| `xwing` | X-Wing | 32 | the decapsulation key (draft-connolly-cfrg-xwing-kem §5.2) |

Identity labels: `<name>/root`, `<name>/key/<n>`.

## Signatures

- **SLH-DSA:** deterministic (`opt_rand` = PK.seed). Real signers should
  hedge; verifiers accept both.
- **Falcon-512** (round 3, [01 §4](../../spec/01-encoding.md#4-algorithms)):
  randomness is fixed. Block `c` = `SHA-256(m ‖ sk ‖ c)`, with `m` the signed
  message ([01 §6](../../spec/01-encoding.md#6-signatures)), `sk` the encoded
  secret key, `c` a decimal ASCII counter. Nonce (40 bytes) = first 40 bytes
  of blocks 0‖1. Sampler seed (48 bytes) = first 48 bytes of blocks 2‖3.
  **Real signers MUST use fresh randomness.**

# Test vectors

Deterministic JSON vectors built by `npm run vectors` from
[`scripts/build-vectors.ts`](../scripts/build-vectors.ts), so any other
implementation can rebuild the same bytes and check itself against them.

| File | Checks |
| --- | --- |
| `encoding.json` | Canonical JSON and CIDs; timestamps; keys, multicodec varints and the slots of key records issuing them; SLH-DSA-SHA2-128s and Falcon-512 signatures; X-Wing keys; `ankh:` addresses, including spaces ([10 §2](../../spec/10-spaces.md#2-records-in-a-space)); query URLs ([06 §1](../../spec/06-queries.md#1-a-query)); CIDs, identities and keys that are malformed, or well-formed but unsupported (SHA3-256, dag-cbor, `did:web`, `did:plc`, ML-DSA-44, Ed25519…) ([13 §2](../../spec/13-encoding.md#2-hashing), [13 §5](../../spec/13-encoding.md#5-keys), [03 §1](../../spec/03-keys.md#1-the-identity)); HyperLogLog hashes, registers, estimates and merged counts ([06 §11.1](../../spec/06-queries.md#111-merging-counts-across-relays)) |
| `kinds.json` | Kind definitions ([02](../../spec/02-definitions.md)) with ids and indexed paths: the kinds [All kinds](../../kinds/README.md) lists and the example kinds the other vectors use; definitions with `readers`, `deleters` and `deletes`; invalid definitions with reasons ([02 §8.2](../../spec/02-definitions.md#82-a-definition)); I-Regexp patterns ([02 §5.1](../../spec/02-definitions.md#51-string), [RFC 9485](https://www.rfc-editor.org/rfc/rfc9485)), allowed or refused, with strings they match |
| `keys.json` | An identity with Falcon-512 keys that are compromised, renewed (one of them after it was compromised, which changes nothing, [04 §1](../../spec/04-versions.md#1-addresses-and-versions)), retired and limited by `allow` ([03 §4.1](../../spec/03-keys.md#41-limited-keys)), plus an unsupported ML-DSA-44 key ([03 §4](../../spec/03-keys.md#4-key-records)); a second identity; an app's and a signer's connection identities ([Connection identities](../../kinds/channel-message.md#connection-identities)); each key's resolved state |
| `records.json` | Records checked against `keys.json`, each with its expected result (valid, invalid, unresolved, unsupported): edits, deletions, of everything too ([04 §5.1](../../spec/04-versions.md#51-deleting-everything)), references, proof of work ([01 §7](../../spec/01-records.md#7-proof-of-work)), patterns, auth records, bad signatures, limited keys, a space, its members and its owner's deletions of others' records ([10](../../spec/10-spaces.md)), unions ([02 §5.16](../../spec/02-definitions.md#516-union)), wraps by nobody, the room they carry and what is said in it ([01 §6](../../spec/01-records.md#6-records-by-nobody), [Wrap](../../kinds/wrap.md), [Room](../../kinds/room.md)), a record of every kind defined here ([All kinds](../../kinds/README.md)), profiles, one in a space too, follows, posts with facets, custom emoji, labels and previews of web pages, reactions and reposts ([Social](../../kinds/README.md#social)), media within their limits and over them ([Media and emoji](../../kinds/media.md)), encrypted and not, and forms a later version adds ([01 §8](../../spec/01-records.md#8-validation)); bodies with the facets a client shows of them ([Facets](../../kinds/fields.md#facets)) |
| `queries.json` | Queries over a store of the valid records, and the ids each returns in order: operators, indexes, text search, sorts, the order of arrival, joins, `meta` fields, `accept` ([01 §4](../../spec/01-records.md#4-meta)), spaces, readers ([06 §12](../../spec/06-queries.md#12-readers)) and `as`, unlisted records ([06 §12.1](../../spec/06-queries.md#121-unlisted-records)), `fields`, key records by slot ([05 §3](../../spec/05-relays.md#3-keys)), `include` ([06 §9](../../spec/06-queries.md#9-includes)); queries that are refused, with the error; counts with registers, and in ranges of time ([06 §11.2](../../spec/06-queries.md#112-splitting-by-time)); requests to publish, with the definitions they need, without them, and with others ([05 §2](../../spec/05-relays.md#2-publishing-records)), and saying what they replace ([05 §2.1](../../spec/05-relays.md#21-replacing-a-version)); publishing into spaces step by step ([10 §6.1](../../spec/10-spaces.md#61-publishing)), and deleting everything someone wrote, there and everywhere; challenges to records and auth records short of work ([08 §2](../../spec/08-policy.md#2-challenges)), and records a relay's rules don't take ([08 §1.1](../../spec/08-policy.md#11-which-records-it-takes)) |
| `encryption.json` | Records with `encrypted` and `sealed` fields ([02 §5.19](../../spec/02-definitions.md#519-sealed)), wraps and a kind like them among them, what they decrypt to and which kinds a client needs permission for ([11 §2.1](../../spec/11-encryption.md#21-sealed-fields), [11 §2.2](../../spec/11-encryption.md#22-encrypted-fields), [12 §3.4](../../spec/12-signers.md#34-decrypt)); and ones that don't open: moved from another kind, field, author or reader, changed, holding what they may not, or without a definition they take ([12 §2.3](../../spec/12-signers.md#23-definitions)); encrypted files, whole, in several chunks and empty, with their secrets, lengths and CIDs, and ones that don't open ([11 §3](../../spec/11-encryption.md#3-encrypted-files)); versions of a room, their locators and keys, and room records, with what they hold or refused ([Room record](../../kinds/room-record.md#encryption)); a pairing URI, and what the app that shows it asks for, opened or refused ([Channel request](../../kinds/channel-request.md)) |
| `signers.json` | What signers derive from an identity's derivation key ([03 §10](../../spec/03-keys.md#10-managing-keys-non-normative)): clients' secrets ([12 §3.5](../../spec/12-signers.md#35-derive)) and the default Nostr key ([12 §6.3](../../spec/12-signers.md#63-the-nostr-key)) |
| `auth.json` | `auth` records with the tokens they make ([07 §2](../../spec/07-authentication.md#2-the-token)); the kinds of the operations defined here ([07 §8](../../spec/07-authentication.md#8-operations), [Uploading](../../kinds/media.md#uploading)); requests to a service with tokens, for any request or one, or for some operations, good and bad, with who each is from or the error ([07 §3](../../spec/07-authentication.md#3-what-a-service-checks), [07 §4](../../spec/07-authentication.md#4-one-request)); key records sent to a service that takes them itself, a revocation among them, and who can sign in after each ([07 §3.1](../../spec/07-authentication.md#31-key-records)) |
| `push.json` | What may be registered for push notifications, with ids, and what may not ([14 §1.1](../../spec/14-push.md#11-registering), [14 §2](../../spec/14-push.md#2-targets)); pushes of records, whole and by id, and a catch-up, with their encrypted bodies ([14 §3.3](../../spec/14-push.md#33-the-message)); the `Authorization` of one |
| `sites.json` | Manifests of sites, valid and invalid, with the CID and size a record gives ([The manifest](../../kinds/site.md#the-manifest)); requests for paths, with the file, redirect or status each is answered with ([Paths](../../kinds/site.md#paths)), by rules in `_redirects` too, valid and invalid ([Redirects](../../kinds/site.md#redirects)) |

## Deriving keys

`seed(label, n)` = the first `n` bytes of
`SHA-256("<label>:0") || SHA-256("<label>:1") || …`.

A key with label `L` and algorithm `A` uses `seed("A/L", n)` as its keygen
seed:

| `A` | Algorithm | `n` | Seed |
| --- | --- | --- | --- |
| `slh128s` | SLH-DSA-SHA2-128s | 48 | SK.seed ‖ SK.prf ‖ PK.seed (FIPS 205) |
| `falcon512` | Falcon-512 | 48 | the reference keygen seed |
| `xwing` | X-Wing | 32 | the decapsulation key ([draft-connolly-cfrg-xwing-kem §5.2](https://datatracker.ietf.org/doc/html/draft-connolly-cfrg-xwing-kem-11#section-5.2)) |

Identity labels: `<name>/root`, `<name>/key/<n>`.

## Signatures

- **SLH-DSA:** deterministic (`opt_rand` = PK.seed). Real signers should
  hedge; verifiers accept both.
- **Falcon-512** (round 3, [13 §4](../../spec/13-encoding.md#4-algorithms)):
  randomness is fixed. Block `c` = `SHA-256(m ‖ sk ‖ c)`, with `m` the signed
  message ([13 §6](../../spec/13-encoding.md#6-signatures)), `sk` the encoded
  secret key, `c` a decimal ASCII counter. Nonce (40 bytes) = first 40 bytes
  of blocks 0‖1. Sampler seed (48 bytes) = first 48 bytes of blocks 2‖3.
  **Real signers MUST use fresh randomness.**

# Test vectors

What an implementation of Ankh can check itself against: inputs, and what has to
come of them, in JSON. Nothing in them is random, so the same bytes can be made
again.

| File | Checks |
| --- | --- |
| [`encoding.json`](encoding.json) | Canonical JSON and CIDs; timestamps; keys, multicodec varints and the slots of key records issuing them; SLH-DSA-SHA2-128s and Falcon-512 signatures, and a Falcon-512 private key, which gives its public one; ML-KEM-1024 keys; `ankh:` addresses ([02 §5.1](../../spec/02-records.md#51-a-records-uri)), and links to them and to people ([02 §5.3](../../spec/02-records.md#53-links)); the Nostr URLs of relays that are on Nostr too, and the other way round ([07 §5.2](../../spec/07-relays.md#52-relays-that-are-on-nostr-too)); query URLs, and queries as bodies in any form, with the one URL each has ([08 §1](../../spec/08-queries.md#1-a-query)); fingerprints of ids, cut into pieces ([08 §11.1](../../spec/08-queries.md#111-splitting-by-time)); CIDs, identities and keys that are malformed, or well-formed but unsupported (SHA3-256, dag-cbor, `did:web`, `did:plc`, ML-DSA-44, Ed25519…) ([05 §2](../../spec/05-encoding.md#2-hashing), [05 §5](../../spec/05-encoding.md#5-keys), [01 §1](../../spec/01-keys.md#1-the-identity)) |
| [`kinds.json`](kinds.json) | Kind definitions ([03](../../spec/03-definitions.md)) with ids and indexed paths: the kinds [All kinds](../../kinds/README.md) lists and the example kinds the other vectors use; definitions with `readers`, `deleters` and `deletes`; invalid definitions with reasons ([03 §8.2](../../spec/03-definitions.md#82-a-definition)); I-Regexp patterns ([03 §5.1](../../spec/03-definitions.md#51-string), [RFC 9485](https://www.rfc-editor.org/rfc/rfc9485)), allowed or refused, with strings they match |
| [`keys.json`](keys.json) | An identity with Falcon-512 keys that are compromised, renewed (one of them after it was compromised, which changes nothing, [04 §1](../../spec/04-versions.md#1-addresses-and-versions)), retired and limited by `allow` ([01 §4.1](../../spec/01-keys.md#41-limited-keys)), plus an unsupported ML-DSA-44 key ([01 §4](../../spec/01-keys.md#4-key-records)); a second identity; an app's and a signer's connection identities ([Connection identities](../../kinds/connection-message.md#connection-identities)); each key's resolved state |
| [`records.json`](records.json) | Records checked against `keys.json`, each with its expected result (valid, invalid, unresolved, unsupported): edits, deletions, erasures ([04 §5.1](../../spec/04-versions.md#51-deleting-everything)), references, proof of work ([02 §7](../../spec/02-records.md#7-proof-of-work)), also one record with different proofs, and with one by an algorithm that no version has, the app that made them ([02 §2.9](../../spec/02-records.md#29-client)), what they're a copy of ([02 §2.10](../../spec/02-records.md#210-source)), patterns, auth records, bad signatures, limited keys, unions ([03 §5.16](../../spec/03-definitions.md#516-union)), wraps by nobody, the room they carry and what is said in it ([02 §6](../../spec/02-records.md#6-records-by-nobody), [Wrap](../../kinds/wrap.md), [Room](../../kinds/room.md)), a record of every kind defined here ([All kinds](../../kinds/README.md)), profiles, follows, private ones too, mutes and encrypted muted words, private bookmarks, drafts, reports, standings, labels of others' records, articles, tips, topics followed, emoji packs, posts with facets, custom emoji, labels and previews of web pages, reactions and reposts ([Posts](../../kinds/README.md#posts)), media within their limits and over them ([Media and emoji](../../kinds/media.md)), encrypted in messages, and members and forms a later version adds ([02 §2.13](../../spec/02-records.md#213-members-added-later), [02 §8](../../spec/02-records.md#8-validation)); bodies with the facets a client shows of them ([Facets](../../kinds/fields.md#facets)) |
| [`queries.json`](queries.json) | Queries over a store of the valid records, and the ids each returns in order: operators, indexes, text search, sorts, the order of arrival, joins, `meta` fields, `accept` ([02 §4](../../spec/02-records.md#4-meta)), readers ([08 §12](../../spec/08-queries.md#12-readers)) and `as`, unlisted records ([08 §12.1](../../spec/08-queries.md#121-unlisted-records)), `fields`, one record of each author ([08 §5.1](../../spec/08-queries.md#51-one-of-each-author)), key records by slot ([07 §3](../../spec/07-relays.md#3-keys)), `include` ([08 §9](../../spec/08-queries.md#9-includes)); queries that are refused, with the error; counts, also of authors, and in ranges of time ([08 §11.1](../../spec/08-queries.md#111-splitting-by-time)); requests to publish, with the definitions they need, without them, and with others ([07 §2](../../spec/07-relays.md#2-publishing-records)), and saying what they replace ([07 §2.1](../../spec/07-relays.md#21-replacing-a-version)); publishing versions and private records step by step, and deleting one and everything someone wrote ([04 §5](../../spec/04-versions.md#5-deletion)); challenges to records and auth records short of work ([10 §2](../../spec/10-policy.md#2-challenges)), and records a relay's rules don't take ([10 §1.1](../../spec/10-policy.md#11-which-records-it-takes)); records scheduled, and what becomes of them when they're due ([07 §7](../../spec/07-relays.md#7-scheduled-records)); what a stolen key did, undone step by step ([01 §8.1](../../spec/01-keys.md#81-undoing-what-a-stolen-key-did)) |
| [`encryption.json`](encryption.json) | Records with `encrypted` and `sealed` fields ([03 §5.20](../../spec/03-definitions.md#520-sealed)), wraps and a kind like them among them, what's in each field that opens, and which kinds a client needs permission for ([06 §2.1](../../spec/06-encryption.md#21-sealed-fields), [06 §2.2](../../spec/06-encryption.md#22-encrypted-fields), [12 §3.4](../../spec/12-signers.md#34-decrypt)); and ones that don't open: moved from another kind, field, author or reader, changed, holding what they may not, without a definition they take ([12 §2.3](../../spec/12-signers.md#23-definitions)), or of a type of ciphertext this version doesn't support, marked `unsupported` ([06 §2](../../spec/06-encryption.md#2-sealing)); encrypted files, whole, in several chunks and empty, with their secrets, lengths and CIDs, and ones that don't open ([06 §3](../../spec/06-encryption.md#3-encrypted-files)); rooms, their locators and keys, and room records, with what they hold or refused ([Room record](../../kinds/room-record.md#encryption)); a pairing URI, and what the app that shows it asks for, opened or refused ([Connection request](../../kinds/connection-request.md)); and what the two sides of a connection first say, sealed and then in boxes, with both shared secrets ([Connection message](../../kinds/connection-message.md#encryption)) |
| [`signers.json`](signers.json) | Seeds, each as text and as the signs of a picture by number ([The secret ankh](../../docs/secret-ankh.md)), and the keys made from it ([01 §10](../../spec/01-keys.md#10-the-seed)); and what signers derive from an identity's derivation key: clients' secrets ([12 §3.5](../../spec/12-signers.md#35-derive)) and the default Nostr key ([12 §6.3](../../spec/12-signers.md#63-the-nostr-key)) |
| [`auth.json`](auth.json) | `auth` records with the tokens they make ([09 §2](../../spec/09-authentication.md#2-the-token)); the kinds of the operations defined here ([09 §8](../../spec/09-authentication.md#8-operations), [14 §8](../../spec/14-files.md#8-who-may-upload)); requests to a service with tokens, for any request or one, or for some operations, good and bad, with who each is from or the error ([09 §3](../../spec/09-authentication.md#3-what-a-service-checks), [09 §4](../../spec/09-authentication.md#4-one-request)); key records sent to a service that takes them itself, a revocation among them, and who can sign in after each ([09 §3.1](../../spec/09-authentication.md#31-key-records)) |
| [`push.json`](push.json) | What may be registered for push notifications, with ids, and what may not ([13 §1.1](../../spec/13-push.md#11-registering), [13 §2](../../spec/13-push.md#2-targets)); pushes of records, whole and by id, and a catch-up, with their encrypted bodies ([13 §3.3](../../spec/13-push.md#33-the-message)); the `Authorization` of one |
| [`live.json`](live.json) | A live channel, an experimental draft, from its secret to its messages: what comes from the secret ([15 §2](../../spec/15-live.md#2-channels)), two hellos ([15 §4.1](../../spec/15-live.md#41-the-hello)), the keys of the two and of a sender ([15 §4](../../spec/15-live.md#4-keys)), and messages, good and changed, to one alone and to several ([15 §5.1](../../spec/15-live.md#51-encrypting)) |
| [`accounts.json`](accounts.json) | URIs of accounts, well-formed and not ([Which accounts](../../kinds/linked-account.md#which-accounts)); names files, GitHub users and ActivityPub actors, with the identities each names ([Names](../../kinds/linked-account.md#names)); what accounts' keys sign, with Nostr, Ethereum and Bitcoin signatures, good and bad ([Signatures](../../kinds/linked-account.md#signatures)) |
| [`sites.json`](sites.json) | Manifests of sites, valid and invalid, with the CID and size a record gives ([The manifest](../../kinds/site.md#the-manifest)); requests for paths, with the file, redirect or status each is answered with ([Paths](../../kinds/site.md#paths)), by rules in `_redirects` too, valid and invalid ([Redirects](../../kinds/site.md#redirects)); the URL of a file on a mirror ([Mirrors](../../kinds/site.md#mirrors)) |
| [`containers.json`](containers.json) | OCI digests with the CIDs of the same files, or the error ([Digests and CIDs](../../kinds/container-image.md#digests-and-cids)); manifests of container images, with the files each names, or why it's refused ([The manifest](../../kinds/container-image.md#the-manifest)); images as people write them ([Naming an image](../../kinds/container-image.md#naming-an-image)) |
| [`git.json`](git.json) | Manifests of repositories, valid and invalid, with what a repository's state says of them ([The manifest](../../kinds/repository-state.md#the-manifest)); names of refs, well-formed and not; which packs to merge ([Merging packs](../../kinds/repository-state.md#merging-packs)); what became of issues, by which statuses ([Whose word counts](../../kinds/issue-status.md#whose-word-counts)) |
| [`files.json`](files.json) | The URL of a file on a relay ([14 §1](../../spec/14-files.md#1-relays-that-store-files)); what may follow `/files/` to read one; the type that a file's first bytes show ([14 §2.1](../../spec/14-files.md#21-types)); requests to keep files, taken or refused as a whole ([14 §4](../../spec/14-files.md#4-keeping-files-without-sending-them)); whether a server takes a media type ([14 §7](../../spec/14-files.md#7-what-it-says-of-itself)) |
| [`markdown.json`](markdown.json) | Texts in Markdown, with what a client shows of them ([Markdown](../../kinds/fields.md#markdown)): HTML as text, links by schemes that may be one and others, people in `mentions`, pictures in `media` and not, and what isn't in this Markdown, such as footnotes |

## Deriving keys

`seed(label, n)` = the first `n` bytes of
`SHA-256("<label>:0") || SHA-256("<label>:1") || …`.

A key with label `L` and algorithm `A` uses `seed("A/L", n)` as its keygen
seed:

| `A` | Algorithm | `n` | Seed |
| --- | --- | --- | --- |
| `slh128s` | SLH-DSA-SHA2-128s | 48 | SK.seed ‖ SK.prf ‖ PK.seed (FIPS 205) |
| `falcon512` | Falcon-512 | 48 | the reference keygen seed, below |
| `mlkem1024` | ML-KEM-1024 | 64 | d ‖ z (FIPS 203) |

Identity labels: `<name>/root`, `<name>/key/<n>`.

Falcon keygens make different keys from the same seed
([rationale](../../docs/rationale.md#signing-keys-are-random)), so only one that
follows the reference makes these. Others need only load the private key in
`encoding.json`, and verify.

## Encryption

What is random when sealing is fixed here, from the same `seed`. **Real clients
MUST use fresh randomness.**

- **What's sealed** ([06 §2](../../spec/06-encryption.md#2-sealing)):
  ML-KEM-1024's encapsulation takes `seed("vector/sealed/<label>/encapsulation", 32)`,
  with a label for each. Opening them doesn't take it.
- **Room records** ([Room record](../../kinds/room-record.md)): the salt is
  `seed("vector/room/salt/<n>", 24)`.
- **Files' secrets:** `seed("vector/file/<name>", 32)`.
- **Live channels** ([15](../../spec/15-live.md)): what each encapsulates takes
  `seed("vector/live/<name>/encapsulation", 32)`, and the salts of their hellos' boxes are
  `seed("vector/live/salt/hello/<name>", 24)`.

## Signatures

- **SLH-DSA:** deterministic (`opt_rand` = PK.seed). Real signers should
  hedge; verifiers accept both.
- **Falcon-512** (round 3, [05 §4](../../spec/05-encoding.md#4-algorithms)):
  randomness is fixed. Block `c` = `SHA-256(m ‖ sk ‖ c)`, with `m` the signed
  message ([05 §6](../../spec/05-encoding.md#6-signatures)), `sk` the encoded
  secret key, `c` a decimal ASCII counter. Nonce (40 bytes) = first 40 bytes
  of blocks 0‖1. Sampler seed (48 bytes) = first 48 bytes of blocks 2‖3.
  **Real signers MUST use fresh randomness.**

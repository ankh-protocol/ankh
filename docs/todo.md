# To do

TL;DR: what the draft still needs, grouped. `[x]` done, `[ ]` open.

## Across the spec

### What's optional

Every option is something clients can't count on.

- [x] 05 is the floor every relay supports, with least limits
  ([05 §7](../spec/05-relays.md#7-what-every-relay-supports), [rationale](rationale.md#a-high-floor)).
- [ ] **Before launch:** a conformance suite that checks any relay over HTTP against 05 §7, from the vectors and relay tests.
- [ ] Tune 05 §7's floors against real feeds and relays.
- [ ] Review what else is optional (old versions, compression, resuming subscriptions, exact counts): require it, or say how clients learn support.

## Wire and transport

### HTTP transport

Base URL, fixed endpoints, `GET` queries, SSE subscriptions, CORS, compressed JSON
([05 §1](../spec/05-relays.md#1-http), [rationale](rationale.md#http-instead-of-websockets)).

- [x] Publishing: `POST /records`, status, error code, `overwrote` ([05 §2.1](../spec/05-relays.md#21-publishing-records)).
- [x] Queries: `GET /query?q=`, `POST` for long ones, cursors ([05 §2.2](../spec/05-relays.md#22-queries)).
- [x] One canonical URL per query; other forms refused ([05 §2.2](../spec/05-relays.md#22-queries)).
- [x] No paths for a record by id or address: each is a long-cached query ([05 §1.2](../spec/05-relays.md#12-endpoints)).
- [x] Subscriptions: `/query` with `Accept: text/event-stream`, `live`, `Last-Event-ID` ([05 §2.5](../spec/05-relays.md#25-subscriptions), [rationale](rationale.md#subscriptions-are-queries)).
- [x] Compression: `Content-Encoding` both ways ([05 §1.3](../spec/05-relays.md#13-requests-and-responses)).
- [x] Authentication: signed `auth` record in `Authorization`, names the relay, 10 minutes ([05 §4](../spec/05-relays.md#4-authentication)).
- [x] CORS and caching ([05 §1.4](../spec/05-relays.md#14-cors), [§1.5](../spec/05-relays.md#15-caching)).
- [x] Measured vs. binary ([#13](https://github.com/ankh-protocol/ankh/pull/13)): pages within ~1.5% in brotli, a lone record 9–10% (80–90 B) larger ([rationale](rationale.md#json-over-http-compressed), `ref/scripts/measure-compression.ts`).
- [ ] A shared dictionary ([RFC 9842](https://www.rfc-editor.org/rfc/rfc9842)): zstd takes a lone post from ~10% to 3–6% over binary, pages unchanged. Worth it?
- [ ] Publishing several records at once, for relay sync. HTTP/2 may make it unnecessary.
- [ ] A sync endpoint, for what [NIP-77](https://github.com/nostr-protocol/nips/blob/master/77.md) does. Decide: rounds over HTTP (request each, or a session), comparing ids or addresses+versions, or just a "stored since cursor" feed.
- [ ] Try it in the prototype relay behind a CDN, with cross-origin web clients.

### Media uploads

No way yet to upload a file or find it when its server is gone.

- [ ] Where files go: Blossom, a relay upload endpoint, or both. Authorized by Ankh records, not kind 24242.
- [ ] Authorization: an `auth`-like record ([05 §4](../spec/05-relays.md#4-authentication)) naming server, action and hashes, with scope fields for signers ([07 §2.3](../spec/07-signers.md#23-sign)).
- [x] Media, like `imeta`: images, videos, sounds and files of any type by variant, with URL, CID, type, size, dimensions, duration, name, alt, a ThumbHash and a video's poster ([08 §3](../spec/08-conventions.md#3-media)).
- [x] Limits: images of at most 512 KiB and avatars of 128 KiB, with size, hash, dimensions and ThumbHash required, or the record is invalid; `file` for the rest ([08 §3](../spec/08-conventions.md#3-media), [rationale](rationale.md#heavy-media-is-invalid)).
- [ ] **Before launch:** check the limits against screenshots, artwork, comics and animations; they were set from photos.
- [ ] Servers that do the work, like Blossom's [`PUT /media`](https://github.com/hzrd149/blossom/blob/master/buds/05.md), for apps that can't, video above all: return an image within the limit, a poster, renditions, their CIDs and ThumbHashes, for the author to sign.
- [ ] A user's media servers, like Blossom's kind 10063.
- [ ] Mirroring, and finding a file by hash.
- [ ] Whether files are read as Blossom has it, by hash in hex, or by CID. Sites read them so ([11 §3](../spec/11-sites.md#3-fetching)), and follow what's decided.
- [ ] Servers' limits and deletion.
- [ ] Uploading encrypted files ([06 §5](../spec/06-encryption.md#5-encrypted-files)) without telling the server who: an identity made for it, as for relays ([05 §4.2](../spec/05-relays.md#42-identities-for-one-relay))?

### Push notifications

Subscriptions end with the connection ([05 §2.5](../spec/05-relays.md#25-subscriptions)); phones need push.

- [ ] Registering: a query plus a target ([Web Push](https://www.rfc-editor.org/rfc/rfc8030)/VAPID, APNs, FCM). Authenticated, expiring, withdrawable.
- [ ] Payload: Web Push uses P-256 ([RFC 8291](https://www.rfc-editor.org/rfc/rfc8291)), ~4 KB. Send a hint (an id) or an X-Wing re-seal ([06 §2](../spec/06-encryption.md#2-sealing)), not the record.
- [ ] Many relays: client registers with each and dedupes, or a push service subscribes for the user (and sees what?).
- [ ] Privacy and abuse: relay learns endpoint and query. Limit registrations per identity and push rate.
- [ ] Spaces: match only if the query names the space ([05 §2.2](../spec/05-relays.md#22-queries)); recheck read access on every push.

### Channels

App ↔ program over relays: connection identities, `channel-message`, one envelope, sealing, session keys, pairing URIs ([09](../spec/09-channels.md)).

- [x] One channel for every protocol, unlike NIP-46/47/90; remote signers first ([07 §8](../spec/07-signers.md#8-remote-signers)). Regular records, recipient as associated data.
- [ ] More protocols: wallets (like NIP-47), maybe a push service.
- [ ] Test vectors: pairing, session keys, a message each way, plus ref code.

### Finding where people publish

No answer yet to what [NIP-65](https://github.com/nostr-protocol/nips/blob/master/65.md) tries. Only a `relays` kind ([from-nostr](from-nostr.md#kinds)).

- [ ] Decide how readers find an identity's records and how records about someone reach them. Outbox failed: indexers became the directory, clients gave up routing, lists go stale, strangers' replies can't be found. Ideas: home relays recorded everywhere, aggregator relays, delivery to mentioned identities' homes (like inboxes). First decide what to protect: authors no relay can hide, any client with any relay, small relays viable.

### Proof of work

`nonce` and leading zero bits of the id ([04 §1.3](../spec/04-records.md#13-proof-of-work)), asked per kind ([05 §5](../spec/05-relays.md#5-relay-information)) as a challenge ([05 §4.1](../spec/05-relays.md#41-challenges)), filterable ([05 §2.2](../spec/05-relays.md#22-queries)).

- [x] Work on requests: the `auth` record's own ([05 §4](../spec/05-relays.md#4-authentication)); readers without an identity make one for the relay ([05 §4.2](../spec/05-relays.md#42-identities-for-one-relay), [rationale](rationale.md#readers-make-identities)).
- [x] Work that rises with load: a bit a minute at most, learned from the refusal, with 10 minutes' grace for work asked before ([05 §4.3](../spec/05-relays.md#43-work-under-load), [rationale](rationale.md#prices-move-within-a-grace-window)).

### Challenges and paid relays

A relay refuses any request with challenges, any one of which lets it through; grants go to identities ([05 §4.1](../spec/05-relays.md#41-challenges), [rationale](rationale.md#challenges-asked-of-identities)).

- [x] A gated refusal: `challenge-required`, listing `work` and `url` challenges.
- [x] Other gates (invites, captchas, payment pages) as a `url` challenge, polled as JSON; alternatives in one refusal, several gates in turn.
- [x] Relay information lists the types it may ask (`challenges`) and the least work (`work`) ([05 §5](../spec/05-relays.md#5-relay-information)). Prices and durations are the relay's, given in refusals and on its pages.
- [ ] Paying in the client: Lightning, Cashu, [L402](https://docs.lightning.engineering/the-lightning-network/l402) as challenge types, not only a page; maybe a wallet over a channel ([09](../spec/09-channels.md)).
- [ ] A publication's approval as a challenge.
- [ ] Privacy: anonymous gates such as blinded tokens (Cashu, Privacy Pass), since a grant links an identity's requests.

## Queries

### One filter language

MongoDB filters over members and body paths ([05 §2.2](../spec/05-relays.md#22-queries)), plus a subquery operator for joins ([05 §2.3](../spec/05-relays.md#23-joins)).

- [x] MongoDB's operators replace the old filters.
- [x] Relays can answer a home feed without the client sending its follows.
- [x] One filter per subscription.
- [x] Limits by complexity ([05 §2.4](../spec/05-relays.md#24-what-relays-index)).
- [ ] Limits by bandwidth over time.
- [x] `GET /count`: one URL, counts addresses, `approximate` ([05 §2.6](../spec/05-relays.md#26-counts)).
- [x] HyperLogLog registers, as NIP-45 ([05 §2.7](../spec/05-relays.md#27-merging-counts-across-relays)).
- [ ] Counts of distinct values (e.g. distinct reply authors).
- [ ] Counts for a whole feed in one request; measure per-post counts over HTTP/2 first.
- [x] Key records with a page: `keys` ([05 §3.1](../spec/05-relays.md#31-keys-with-a-page)).
- [ ] Other records with a page (authors' profiles, replied-to posts): maybe `include` with `$page`, e.g. `{"kind": "<profile>", "author": {"$in": {"$page": "author"}}}`. Needs limits, order, and rules with joins and streams.
- [ ] Measure `keys` vs. a second request: how often clients have the keys, and cache cost.
- [ ] Aggregates (trending): optional endpoint, `$match`, `$group`, `$sort`, `$limit`, no live updates, marked as the relay's claim.

### Search

`$text` over all `text` paths, with phrases and exclusions ([05 §2.2](../spec/05-relays.md#22-queries)).

- [ ] One field only, e.g. `{"$text": {"$search": "…", "$path": "body.title"}}`, if needed.
- [ ] Language: a `$language` hint, or a per-record or per-kind language.

### Indexing

Envelope plus body paths the definition marks ([04 §3.4](../spec/04-records.md#34-indexes), [05 §2.4](../spec/05-relays.md#24-what-relays-index)).

- [x] Index hints live in kind definitions; `exact` is a contract, `text` and `prefix` SHOULD.
- [x] Sorts: `published`, `updated`, `meta.score` with `$text`, `sort` body paths of one value ([04 §3.4](../spec/04-records.md#34-indexes)).
- [ ] Compound indexes: named as hints in definitions? Advertised by relays?
- [ ] More modes, such as geographic.
- [ ] Check the 32-path and 256-value limits while porting kinds.
- [x] One value vs. array: definitions say which, relays check ([04 §3.3](../spec/04-records.md#33-types)).
- [x] Filtering by signature algorithm: via `accept`, every relay ([05 §2.2](../spec/05-relays.md#22-queries)).
- [x] `accept`: DID methods, root and signing key types, CID types; defaults; unknowns ignored; applies to joins, subscriptions, counts; replaces `meta` paths ([05 §2.2](../spec/05-relays.md#22-queries), [rationale](rationale.md#clients-say-what-they-can-check)).
- [x] Unsupported vs. invalid: unknown forms make a record unsupported only in its own id, kind, key, author, `prev`, space ([04 §2](../spec/04-records.md#2-validation), [rationale](rationale.md#unsupported-not-invalid)).
- [ ] Sizes of single fields (`content`, `sig`). Wait for a use `meta.bytes` doesn't serve.
- [ ] Common `meta` fields (language, spam score, reply/reaction counts): a registry or conventions ([08](../spec/08-conventions.md)).

### Edit history and deletions

Old versions via `versions: "all"` ([04 §4.4](../spec/04-records.md#44-rules-for-storing-versions)), declared in relay info.

- [ ] Edit history as a first-class feature; start from Ditto Relay's.
- [ ] How deletions interact with history.
- [x] Deleting everything, like NIP-62: a deletion names an identity ([04 §6.1](../spec/04-records.md#61-deleting-everything), [rationale](rationale.md#deleting-everything-names-an-identity)).
- [ ] Leaving one relay: asking it alone to delete everything. A request to it, not a record, since records mean the same everywhere?
- [ ] A stolen key can delete everything, for good. Should it take the root, or a wait in which the root can stop it?
- [x] Latest `updated` wins; optional `prev` says what the author saw, for `overwrote`; versions taken without predecessors; deletion by `published` ([04 §4](../spec/04-records.md#4-addresses-and-versions), [rationale](rationale.md#the-latest-version-wins-and-says-what-it-overwrote)).
- [ ] An expired current version ([04 §5](../spec/04-records.md#5-expiration)) brings back the one before. Should it keep hiding them, like a deletion? How does a store that dropped it know?
- [ ] Measure how often `overwrote` happens (profiles, relay lists, settings), and whether clients merge field by field or ask.

### Spaces

Non-public records ([10](../spec/10-spaces.md)): a space record, member records with roles, relays serve only readers and hide the rest.

- [x] Who reads: members, or anyone if the space says ([10 §6.2](../spec/10-spaces.md#62-reading)); envelope `space`, refused by relays without spaces.
- [x] Members are owner's records; edits change access without republishing ([10 §3](../spec/10-spaces.md#3-members)).
- [x] Queries respect it everywhere, filters match only when they name the space ([05 §2.2](../spec/05-relays.md#22-queries)), no shared caching ([10 §6.4](../spec/10-spaces.md#64-caching)).
- [x] Who writes: roles, moderators' deletions of others' records ([10 §3](../spec/10-spaces.md#3-members), [§4](../spec/10-spaces.md#4-removal)).
- [x] What it doesn't protect ([10 §8](../spec/10-spaces.md#8-what-spaces-dont-protect)).
- [x] Relay info: `space` in `members` ([05 §5](../spec/05-relays.md#5-relay-information)).
- [x] Apps: space-limited keys ([03 §1.1](../spec/03-keys.md#11-limited-keys)), space permissions ([07 §3](../spec/07-signers.md#3-permissions)).
- [ ] Revocation: removed members read on where the change hasn't reached ([10 §6.5](../spec/10-spaces.md#65-when-membership-changes)). Short-lived read credentials, like AT Protocol? Issued by whom?
- [ ] Deniability: signed records prove authorship; AT Protocol uses MACs ([rationale](rationale.md#compared-with-at-protocols-spaces)). Needed? How, when relays serve?
- [ ] Should moderators manage members, and how do relays check?
- [ ] Former members' records are lost when a space moves ([10 §6.1](../spec/10-spaces.md#61-publishing)). Judge by role at the record's time?
- [ ] Rules beyond roles: readers from a query (owner's follows) or a bot.
- [ ] Final records: no new versions or deletions.
- [x] Small conversations: lighter than a space per DM: kinds naming a readers field ([05 §2.8](../spec/05-relays.md#28-readers), [rationale](rationale.md#readers-for-records-to-a-few)), and wraps ([06 §3](../spec/06-encryption.md#3-wraps)).
- [ ] Space `type`s can collide; signers granting by type need one that can't.
- [ ] Authentication by default: anonymous unless needed ([05 §4](../spec/05-relays.md#4-authentication))?
- [ ] Encryption inside a space: MLS (Group messages, below), and whether it scales.
- [ ] Invitations to hidden spaces ([10 §7](../spec/10-spaces.md#7-finding-spaces-non-normative)).
- [x] Test vectors for publishing into a space: `space-missing`, `restricted`, `overwrote` (`publishing` in `queries.json`).

### Friends

Make mutual friends and friends-only posts as natural as public posting.

- [ ] Friendship: request, accept, either ends it. Two records relays pair? Relation to follows?
- [ ] Audiences: public, friends, friends of friends, lists, some. A space each ([10](../spec/10-spaces.md)), or relays check friendships (see rules beyond roles)? Can relays afford friends of friends?
- [ ] Friend permissions: reply, react, tag, see list or profile parts, post on profile. Per friend, list, post, with defaults.
- [ ] Changing an audience: fixed at publish, or follows the list? What unfriending revokes.
- [ ] Friends on many relays: where friendship records go, how relays learn them.
- [ ] Privacy of the graph: what relays learn; friendships in their own space?

## Records and kinds

### Follow lists

One record per followed identity ([from-nostr](from-nostr.md#kinds)) fixes Nostr's wipes and size limit ([example](https://ditto.pub/nevent1qgsqvcu68pkfcyq5y9mz9n9u7sys33835rpnuglc6mtg7j4lv40c7ugqyq8mtc7r0rm7tl43r79efg25mgr73mtk63lrqxv05lt7c7mv0vfvuch68a0)).

- [x] Home feeds via joins ([05 §2.3](../spec/05-relays.md#23-joins)).
- [ ] Cost of fetching thousands of Falcon-signed follows, and keeping them in sync.

### How ids are made

- [ ] Ids hash RFC 8785 JSON ([01 §1](../spec/01-encoding.md#1-json-and-canonical-form)). A Nostr-style array or a binary layout would leave fewer edge cases between languages; it would change only what is hashed.

### Slots that hold addresses

- [x] One-per-target records about an address put it in the slot ([04 §3.2](../spec/04-records.md#32-definitions)); ~125 chars, slots up to 512 ([04 §1](../spec/04-records.md#1-format)).
- [ ] A long-slot address won't fit in another slot. Matters? Shorter form?

### Cleaner text posts

- [x] Mentions, links and topics as facets, like Bluesky, by code points ([08 §8](../spec/08-conventions.md#8-facets), [rationale](rationale.md#facets-mark-plain-text)); mentions are URIs, so they name accounts elsewhere ([rationale](rationale.md#mentions-are-uris)).
- [ ] Media placed in the text, and formatting (bold, code), as more facet variants.

### Kind definitions

A kind is its definition's CID, served at `/kinds/<kind>` ([04 §3](../spec/04-records.md#3-kinds), [05 §6](../spec/05-relays.md#6-kinds), [rationale](rationale.md#kinds-are-definitions-named-by-their-hash)).

- [x] Naming: CIDs, no allocation (was `pub.ditto.theme`).
- [x] Publishing definitions: with every record, always ([05 §2.1](../spec/05-relays.md#21-publishing-records), [rationale](rationale.md#definitions-travel-with-every-record)); docs in `kind-info` ([04 §7.2](../spec/04-records.md#72-kind-information)).
- [x] Conventions page ([08](../spec/08-conventions.md)) of shared field names, types, indexes.
- [ ] Standard definitions for common kinds, and who publishes them.
- [ ] Audit flags (`storage`, `expires`, `maxLifetime`, `deleters`, `publish`, `space`, `author`, `readers`, `scope`, `confirm`; [04 §3.2](../spec/04-records.md#32-definitions)). `editable` is gone. Open: is `publish: "pass"` a short `expires`? Is `deleters` relay policy?
- [ ] Evolving the schema language ([04 §3.5](../spec/04-records.md#35-checking-a-definition)): a version in definitions, or relays declare which schema they check.
- [x] String patterns: linear-time I-Regexp ([04 §3.3](../spec/04-records.md#33-types)).
- [ ] Publish a linear-time I-Regexp matcher for JS; `ref/src/iregexp.ts` could be it.
- [x] References: a URI in one field, `ankh:` for records, the version seen and `relays` hints in `refs` ([04 §4.3](../spec/04-records.md#43-references-to-records), [rationale](rationale.md#references-are-uris)); deletions list `ids`, `addresses` and `identities`.
- [x] Unions, tagged and untagged; `closed` `false` objects, bodies and tagged unions ([04 §3.3](../spec/04-records.md#33-types), [rationale](rationale.md#unions-and-kinds-that-arent-closed)).
- [ ] **Before launch:** which standard kinds aren't closed (profiles open; key records, deletions, `auth` closed). Changing it changes the id.
- [ ] Export definitions as JSON Schema and TypeScript, one way only.
- [x] Slots as the CID of body fields (`from`), keys in a role (`role`), fields that only move forward (`ratchet`): key records' rules in their definition ([04 §3.2](../spec/04-records.md#32-definitions), [§3.3](../spec/04-records.md#33-types), [rationale](rationale.md#definitions-state-their-kinds-own-rules)).
- [x] At least one of several fields (`requiredAny`), and what an id or address names (`target`): deletions' rules in their definition ([04 §3.3](../spec/04-records.md#33-types), [§6](../spec/04-records.md#6-deletion)).
- [x] Any kind may delete, by a field with `deletes`; `meta.deletes` finds and limits it ([04 §3.3](../spec/04-records.md#33-types), [rationale](rationale.md#any-kind-may-delete)).
- [x] What relays do with a kind's records published (`publish`), how they relate to spaces (`space`), and that only the space's owner writes them (`author`): `auth`'s, spaces' and members' rules in their definitions ([04 §3.2](../spec/04-records.md#32-definitions), [rationale](rationale.md#definitions-state-their-kinds-own-rules)).
- [ ] Other rules the schema can't state (cross-field ones), kept linear.
- [ ] Which `kind-info` clients trust by default.
- [x] Finding a definition: `GET /kinds/<kind>` or `/ipfs/<kind>` ([05 §6.1](../spec/05-relays.md#61-serving-definitions)).
- [ ] Who pins standard definitions on IPFS.
- [ ] Cost of 59-char kinds everywhere; does compression or a dictionary erase it?

### Profiles

A profile has a name, pictures, a website and a bio ([04 §7.1](../spec/04-records.md#71-profiles)); how to pay someone is its own kind ([04 §7.4](../spec/04-records.md#74-payment-methods)).

- [x] Payment methods as native URIs (`lightning:`, `bitcoin:`, `monero:`), not one Lightning address in the profile, nor `payto:`.
- [ ] Web aliases: a domain or `alice@example.com` that names an identity, and the identity names back, as NIP-05 did. Which standard: our own file per name at `/.well-known/` (works on static hosting), WebFinger `aliases` (needs a server for more than one user), `did:web` `alsoKnownAs`, atproto-style domain handles? Where relay hints go.
- [ ] Accounts elsewhere (a Nostr npub, a fediverse actor, a Bluesky DID) as URIs, with protocols in `refs`. How they're verified (each links back), and whether reverse lookup is worth relays indexing a kind for it.

### Porting existing kinds

- [ ] Definitions with `kind-info` for every official NIP kind and common custom ones, fixing their problems on the way.

## Keys, signers and encryption

### Identities and keys as DIDs

- [x] Identities as `did:key` ([02 §1](../spec/02-identity.md#1-the-identity)), keys without the `did:key:` ([01 §5](../spec/01-encoding.md#5-keys), [rationale](rationale.md#keys-are-multibase-strings)), addresses as `ankh:` URIs ([01 §8](../spec/01-encoding.md#8-uris)).
- [x] Digests as multihashes ([01 §2](../spec/01-encoding.md#2-hashing)).
- [x] Digests as CIDv1 (later superseded: `raw` everywhere, base32) ([01 §3](../spec/01-encoding.md#3-binary-values)).
- [x] Called CIDs, type `cid` ([rationale](rationale.md#cids-not-digests)).
- [x] Every CID `raw` ([rationale](rationale.md#raw-not-json)).
- [x] CIDs in lowercase base32; keys in base64url; CID types in `accept` as `raw/sha2-256` ([01 §2](../spec/01-encoding.md#2-hashing), [rationale](rationale.md#base32-for-cids-base64url-for-payloads)).
- [ ] Should identities be allowed more than 256 characters ([02 §1](../spec/02-identity.md#1-the-identity))? A `did:key` of Falcon-512 has 1,208 and of ML-DSA-44 1,761, so neither is well-formed as an identity, and older software would refuse records by them as invalid, not unsupported. Slots (512), which hold identities and addresses, would have to grow too, and perhaps fields for URIs (2,048).
- [ ] Ask multicodec whether `/` can ever appear in a codec or hash name ([01 §2](../spec/01-encoding.md#2-hashing)).
- [ ] A multicodec code for a binary record form, if there is one.
- [x] Root named in a key record's `key`, apart from `author` ([03 §1](../spec/03-keys.md#1-the-key-record)).
- [ ] Other DID methods (`did:web`, `did:plc`)? If so: which, may relays refuse, how a document names a root, cache time, CORS. After a root change the new root reissues keys at the same addresses ([rationale](rationale.md#identities-are-dids), [01 §8](../spec/01-encoding.md#8-uris)).
- [ ] A DID document view of an identity's key records (signing keys, relays); never a second DID.
- [x] A URI for regular records: `ankh:<identity>/<id>` ([01 §8](../spec/01-encoding.md#8-uris)), selected as `meta.uri` ([05 §2.2](../spec/05-relays.md#22-queries)).
- [ ] Shareable links with relay hints, like `nprofile`/`nevent`. Never a second wire form ([04 §4.3](../spec/04-records.md#43-references-to-records)).
- [ ] Copyable secret keys (like `nsec`), or BIP-39 words only ([02 §4](../spec/02-identity.md#4-managing-keys-non-normative)).

### Signing algorithm

Round 3 Falcon-512 ([01 §4](../spec/01-encoding.md#4-algorithms), [rationale](rationale.md#falcon-512-for-signing-keys)).

- [x] Launch with it, not waiting for FIPS 206 nor using ML-DSA-44 (+1,754 B).
- [x] **Before launch:** merge `falcon-512-pub` (`0x1230`) in [multicodec#419](https://github.com/multiformats/multicodec/pull/419). Permanent; private-use is a poor fallback.
- [ ] After FIPS 206: FN-DSA-512 as another key type in 01 §4 and §6, with its context string and code ([multicodec#394](https://github.com/multiformats/multicodec/pull/394), Greg Bernstein).
- [ ] Recommend constant-time signers; warn in 02 §4 that variable-time ones can leak the key.

### Root key parameters

Root is SLH-DSA-SHA2-128s: 7,856 B signatures, ~12 KB key records, 2^64 signatures for a few dozen uses.

- [ ] **Before launch:** consider a smaller-budget SLH-DSA (SHA-256, n=16, h=24, d=2, h′=12, a=16, k=9, lg_w=4, m=22):

  | | SLH-DSA-SHA2-128s today | Candidate |
  | --- | --- | --- |
  | Signature | 7,856 B | 3,968 B |
  | Key record | about 12 KB | about 6.9 KB |
  | Signatures at 128-bit security | 2^64 | 2^24 (about 16 million) |
  | Signatures at 112-bit security | | about 2^27 (about 140 million) |
  | Create a root, JS on a laptop | 0.19 s | 1.4 s |
  | Sign a key record, JS on a laptop | 1.4 s | 4.2 s |
  | Verify a key record, JS on a laptop | 1.6 ms | 0.5 ms |

  2^24 matches NIST's limited sets ([SP 800-230](https://csrc.nist.gov/pubs/sp/800/230/ipd)), but two layers sign in seconds, not minutes. Analysis: [Fluhrer and Dang](https://eprint.iacr.org/2024/018) (C-9), [Kölbl and Philipoom](https://eprint.iacr.org/2022/1725). Against: 1–2 min on a very cheap phone (workers, WASM, background help); `@noble/post-quantum` doesn't export custom params; budget holds only if roots sign with approval; nonstandard, needs a multicodec code.
- [x] Identities carry their type as a multicodec code ([02 §1](../spec/02-identity.md#1-the-identity)).
- [ ] Pick one parameter set before launch; not several.

### History signed by old keys

From Danny M's [#16](https://github.com/ankh-protocol/ankh/pull/16).

- [x] Relays take what a key signed while valid, whenever it arrives: retired or expired by `updated`, compromised only if endorsed by id ([03 §5](../spec/03-keys.md#5-what-relays-and-clients-do), [rationale](rationale.md#revocation-and-endorsing-what-a-compromised-key-signed)).
- [ ] A per-device journal of what it published, backed up apart from the key, for endorsing after a compromise (#16: frozen at next root use, encrypted, append-only on a relay).
- [ ] Endorsing many at once: a version holds ~1,500 ids; #16 proposes a Merkle root plus proofs from relays.
- [ ] Should expired keys' records need endorsing too? A stolen key can backdate past `until`.

### Encryption keys

X-Wing keys, shared by an identity's devices, each in an `encryption-key` record, the latest current ([06 §1](../spec/06-encryption.md#1-encryption-keys)).

- [x] A hybrid: X-Wing, ML-KEM-768 with X25519 ([rationale](rationale.md#encryption-is-a-hybrid)).
- [ ] X-Wing is still an Internet-Draft: follow it to its RFC.
- [ ] Against quantum computers it rests on ML-KEM, a lattice scheme, like Falcon: add HQC once standardized?
- [ ] Issue encryption keys by key records from the root, like signing keys?
- [x] Which key to encrypt to, and which one something was encrypted to: the current one, named in `key` ([06 §1](../spec/06-encryption.md#1-encryption-keys), [§2](../spec/06-encryption.md#2-sealing)).
- [ ] The latest key of many people in one query: queries can't take one record per author.
- [ ] How devices share decapsulation keys, new and old.
- [x] Encrypting to yourself: `encrypted` fields, sealed to your own key ([06 §2.2](../spec/06-encryption.md#22-encrypted-fields), [rationale](rationale.md#one-way-to-encrypt)).
- [x] Encryption keys change only if they leak, and old ones are kept ([06 §1](../spec/06-encryption.md#1-encryption-keys), [rationale](rationale.md#encryption-keys-are-kept)).
- [x] Keeping clients from publishing an encryption key of their own: `confirm` in its definition has signers always ask ([04 §3.2](../spec/04-records.md#32-definitions), [rationale](rationale.md#kinds-say-when-signers-always-ask)).
- [ ] Which other kinds need `confirm`. `payment-methods`, which says where money goes?
- [ ] Replacing the derivation key if it's stolen: it gives every app's secrets ([07 §2.4](../spec/07-signers.md#24-derive)), and nothing revokes it.

### Direct messages and giftwraps

Wraps carry signed records, by nobody, to one reader each ([06 §3](../spec/06-encryption.md#3-wraps), [rationale](rationale.md#wraps-are-by-nobody)); messages are the first kind they carry ([06 §4](../spec/06-encryption.md#4-messages)).

- [x] Hiding the sender: records by `did:null:null`, unsigned, of kinds with `author` `null` ([04 §1.4](../spec/04-records.md#14-records-by-nobody)); relays limit the request's identity instead ([05 §2.1](../spec/05-relays.md#21-publishing-records)).
- [x] Many recipients, the sender's devices included: one wrap each, sealed alone ([06 §3](../spec/06-encryption.md#3-wraps)).
- [x] Only the recipient deletes their wraps: `deleters` ([04 §6](../spec/04-records.md#6-deletion)).
- [ ] Deleting without saying so in public: a deletion names its author and the wrap's id.
- [x] Only the recipient reads their wraps: `readers` ([05 §2.8](../spec/05-relays.md#28-readers)).
- [ ] Hiding the recipient ([#11](https://github.com/ankh-protocol/ankh/issues/11)) from relays too: a tag only they recognize, or shared mailboxes.
- [ ] Where messages fit: edits, deletions, reactions, read receipts.
- [ ] Deniable rather than signed: authentication only the reader can check needs both sides' keys in the encryption; with a KEM alone, an exchange first.
- [x] Encrypted files: a secret for each, naming its type, required in messages and allowed in posts ([06 §5](../spec/06-encryption.md#5-encrypted-files), [rationale](rationale.md#encrypted-files-have-a-secret-each)).
- [ ] Encrypted files on cheap phones: ChaCha20-Poly1305 in JS opens about 200 MB/s on a laptop. Measure images in a feed and video.
- [ ] A file's server can tell that a message's readers share a conversation, as they fetch the same one: a copy for each, or fetching through relays or proxies.
- [ ] Files in a post that everyone sees but only some can open, such as subscribers: marking one locked, and giving its secret apart from the post.
- [ ] Where a reader's wraps go: inbox relays, like NIP-17's kind 10050 ([finding where people publish](#finding-where-people-publish)).
- [x] Sealing and opening in the reference implementation, with test vectors.
- [ ] Sealing channel messages in the reference implementation ([09 §4](../spec/09-channels.md#4-encryption)); the vectors use stand-in bytes.
- [ ] Wrap channel messages too ([09](../spec/09-channels.md)), or give `channel-message` readers, so relays don't show who pairs with whom.
- [ ] Group messages: MLS ([RFC 9420](https://www.rfc-editor.org/rfc/rfc9420)), as [Marmot](https://github.com/marmot-protocol/marmot) does on Nostr, with a cipher suite using X-Wing for HPKE and [01 §4](../spec/01-encoding.md#4-algorithms) signatures; a credential carries the identity and one signing key, checked against its key record. Cipher suite and record kinds to choose. Or Concord.

### Signer interfaces

One interface for browser, Unix socket, Android and relays ([07](../spec/07-signers.md), [rationale](rationale.md#one-interface-for-signers)).

- [x] One interface everywhere.
- [x] Signers may hold the root: `issue` and `revoke`, always asking ([07 §2.5](../spec/07-signers.md#25-issue-and-revoke)).
- [x] HKDF per client from a shared derivation key ([07 §2.4](../spec/07-signers.md#24-derive)).
- [x] What people keep for themselves: clients encrypt it, `decrypt` opens it, allowed by kind ([07 §2.6](../spec/07-signers.md#26-decrypt), [rationale](rationale.md#encrypted-fields-have-a-schema)).
- [x] Finding the definitions of kinds only published sealed: in `kind-info` ([04 §7.2](../spec/04-records.md#72-kind-information)).
- [x] Opening wraps: `decrypt` opens any `sealed` field, allowed by the kind of the record inside; clients seal, which takes no secret ([07 §2.6](../spec/07-signers.md#26-decrypt), [06 §2.1](../spec/06-encryption.md#21-sealed-fields), [rationale](rationale.md#sealed-fields-are-typed)).
- [ ] Definitions in `ankh+connect:` URIs, which are too short for them ([07 §8.1](../spec/07-signers.md#81-pairing-uris)): fetch them from the channel's relays?
- [ ] Scope fields for more kinds: NIP-98 and Blossom replacements ([07 §2.3](../spec/07-signers.md#23-sign)).
- [x] App keys limited by `allow` filters in the key record's slot ([03 §1.1](../spec/03-keys.md#11-limited-keys)); `issue`'s `allow` ([07 §2.5](../spec/07-signers.md#25-issue-and-revoke)). From [#20](https://github.com/ankh-protocol/ankh/pull/20).
- [ ] What a limited key signed itself: filters can't say "deletions or edits of my own". Should relays check against targets they hold? What do verifiers without them do?
- [ ] Keys limited to addresses they started: a posts key can replace any post; `prev` is optional so can't stop it ([03 §1.1](../spec/03-keys.md#11-limited-keys)).
- [ ] Showing limits in words in a real signer ([07 §2.5](../spec/07-signers.md#25-issue-and-revoke)); a friendlier filter form?
- [ ] Try real signers: Din's browser and Unix socket (nostrd), Android, remote.

## Built on Ankh

### Concord

[Concord](https://github.com/concord-protocol/concord): encrypted Discord-style communities on Nostr, on NIP-59.

- [ ] What Concord needs to work on Ankh.
- [ ] How its deletions fit Ankh's.
- [ ] Can Concord rest on wraps ([06 §3](../spec/06-encryption.md#3-wraps))?
- [ ] Do spaces ([10](../spec/10-spaces.md)) cover members-only messages and no edits or deletions?

### Sites

Static websites: a record naming a manifest of files ([11](../spec/11-sites.md), [rationale](rationale.md#a-site-names-a-manifest)).

- [x] The kind, the manifest, how paths are answered, and test vectors.
- [x] Redirects, rewrites and pages for errors: `/_redirects`, as on IPFS ([11 §4.1](../spec/11-sites.md#41-redirects)).
- [ ] Uploading: needs [media uploads](#media-uploads), and a key limited to one site that can also upload its files.
- [ ] Gateways, for browsers that don't know Ankh: a host name for each site, within DNS's 63 characters a label, and one for a fixed version; what to do with long slots.
- [ ] Domains of one's own ([web aliases](#profiles)).
- [ ] `servers` could be optional once there's a list of a user's media servers.
- [ ] Links from one site to another, or to a page in it: `ankh:` URIs name a site, but no path in it ([01 §8](../spec/01-encoding.md#8-uris)).
- [ ] Headers a site may want, such as `Content-Security-Policy`, and compressed copies of files, as members of the manifest.
- [ ] Sites only members can load: a space hides the record, not the files.

### Moderation

- [x] Publications (allow and block lists) in clients, via joins ([05 §2.3](../spec/05-relays.md#23-joins)).
- [ ] Define the kinds: a bot publishes `approval` records (slot = identity), clients join on them. Also weigh relays as gates (captcha etc.) and paid filtering modules on relays.
- [x] Publications restricting who reads or posts: spaces ([10](../spec/10-spaces.md)) with removals.

## Implementations

- [x] A relay ([`relay/`](../relay/)): HTTP API, SQLite, benchmark.
- [ ] Run it behind a CDN with cross-origin clients; measure per-post counts over HTTP/2, batch publishing, sync, bandwidth limits.
- [ ] Proof of work's cost on cheap Android and old iPhones, JS and WASM, main thread and worker; set targets ([rationale](rationale.md#proof-of-work-on-the-id) has laptop numbers).
- [ ] A prototype client.

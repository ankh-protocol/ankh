# Ankh Protocol

*The protocol formerly known as Nostr.*

Ankh is a post-quantum protocol for decentralized social media, a spiritual
successor to Nostr. It keeps what works about Nostr (signed JSON events,
which Ankh calls records; dumb relays; the meaning of its kinds) and replaces
the part that can't survive quantum computers: **an Ankh identity is a key
that only issues other keys.** It is an SLH-DSA root key, which rests on
SHA-256 alone. It signs nothing but key records, and the keys they issue sign
everything else. Those can be revoked and replaced with new algorithms without
the identity changing.

> **Status: draft 0.** Everything here can change. Wire formats are not yet
> stable.

## Why

In December 2026, after AI labs disclosed weaknesses in cryptography in use,
the NSA told operators of national security systems to move to post-quantum
cryptography at once, and flagged every elliptic curve except P-384 and P-521,
along with EdDSA.
On Nostr the public key *is* the identity, so there is no way to upgrade an
account. Once its key can be forged, the account is gone. Every protocol whose
identity is the key that signs its posts has the same problem, and will have
it again at the next break.

Ankh fixes this by putting the identity on the one primitive least likely to
fall, SHA-256:

- **Identity = an SLH-DSA root key** (FIPS 205), which is built from nothing
  but hashes, written as a `did:key` DID. It never changes, whatever happens
  to the keys it issues.
- **Key records.** The root signs only key records, which issue, renew and
  revoke signing keys, one per device if you like. Only they carry the root's
  7.9 KB signature, and a client fetches each one once.
- **Small everyday signatures.** Records are signed with Falcon-512 and name
  their key by its CID, so a short post is about 1.3 KB. A new algorithm is a new type of key for the root to
  issue.
- **Nostr-shaped, with Nostr's annoyances fixed.** Signed JSON records like
  Nostr's events, but relays speak plain HTTP, so records are compressed,
  cached by CDNs and fetched with any HTTP tool; a kind is the hash of a definition
  anyone can publish, which tells relays how to validate and index its
  records; addressable records can be edited, and updates can't overwrite each
  other by accident (addresses are `ankh:` URIs); and a record's data is one
  JSON object that relays query with a syntax modeled on MongoDB's, joins
  included, so a relay can serve a home feed without the client sending its
  follow list.

## The specification

| Document | Covers |
| --- | --- |
| [01 Encoding and cryptography](spec/01-encoding.md) | JSON canonicalization, hashes, algorithms, keys as `did:key`, signatures, timestamps, `ankh:` URIs |
| [02 Identities and keys](spec/02-identity.md) | The root key, signing and encryption keys, how records prove their author, and how a Nostr key names the identity it moved to |
| [03 Key records](spec/03-keys.md) | Issuing, renewing and revoking signing keys, limiting a key to some records for an app to hold, and what relays and clients do with revoked keys |
| [04 Records](spec/04-records.md) | The record format and its body, references, kinds and their definitions (schemas, indexes, core kinds), regular and addressable records, addresses and versions, expiration, deletion, revocation |
| [05 Relays](spec/05-relays.md) | The HTTP API: endpoints, CORS, caching and errors; publishing, forks and merges, queries and joins, indexes, subscriptions over Server-Sent Events, key records and sending them with a page, auth, relay info, kind definitions at `/kinds/` |
| [06 Encryption](spec/06-encryption.md) | ML-KEM encryption keys, sealing payloads to them, groups |
| [07 Names](spec/07-names.md) | Human-readable names over HTTPS |
| [08 Signers](spec/08-signers.md) | One interface for apps to have an identity sign without holding its keys, in browsers, over Unix sockets, on Android and through relays |
| [09 Conventions](spec/09-conventions.md) | Names, types and indexes for the fields kinds share, media, references, slots, and evolving kinds |
| [10 Channels](spec/10-channels.md) | Encrypted requests, responses and notifications between two programs through relays, which remote signers and other protocols use, and pairing them |
| [11 Spaces](spec/11-spaces.md) | Records only a space's members can read, enforced by any relay from the records alone: the owner's space record, members and roles, moderators' removals, and hiding that a space exists |

[Coming from Nostr](docs/from-nostr.md) sets what Nostr developers know
beside what Ankh calls it or does instead. [Rationale](docs/rationale.md)
explains the choices, compares Ankh with prior
work and lists the open questions. [To do](docs/todo.md) lists the work the
draft still needs. [Symbolism](docs/symbolism.md) counts the number.

## At a glance

```
identity  = a DID naming the root; in this draft, the root's SLH-DSA-SHA2-128s
            public key itself, as a did:key:
            did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw

kind:      D(definition), the CID of a schema, which relays serve at /kinds/<kind>:
            {"name": "post", "storage": "addressable", "slot": {"type": "string"},
             "fields": {"content": {"type": "string", "index": ["text"]}, ...}}

key record: {"author": <identity>, "key": <root>, "kind": <key>, "slot": kc(signing key),
            "published": ..., "updated": ..., "prev": [<versions replaced>],
            "body": {"key": "did:key:u<Falcon key>", "until": ..., "revoked": ...}, ...}
            signed with SLH-DSA by the root; later versions renew or revoke the key

record:    {"author": <identity>, "key": kc(signing key), "kind": <post>,
            "slot": "p6yqcueapkm3x", "published": "2026-12-11T21:13:20.123Z",
            "updated": "2026-12-11T21:13:20.123Z",
            "body": {"content": "Hello", "topics": ["ankh"]}, ...}
            signed by the signing key, checked against its key record and its kind

address:   ankh:<identity>/<kind>/<slot>, for addressable records, with the
            space's address before it for those in a space:
            ankh:<owner>/<space>/<space slot>/<identity>/<kind>/<slot>

relay:     https://relay.example.com, with POST /records, GET /query?q=<query>
            (JSON, or with Accept: text/event-stream, Server-Sent Events that stay
            open for new records), GET /count?q=<query>, GET /info

query:     {"where": {"kind": <post>, "author": {"$in":
              {"$from": {"kind": <follow>, "author": <me>}, "$select": "slot"}}}}
```

## Reference implementation

[`ref/`](ref/) is a TypeScript implementation of the parts that have to agree
byte for byte: canonical encoding, key records, kind definitions, records,
versions, and queries. It runs on Node 24 with no build step, and generates the
[test vectors](ref/vectors/).

```sh
cd ref
npm ci
npm test          # unit tests, and checks the vectors still reproduce
npm run check     # type check
npm run vectors   # regenerate ref/vectors/*.json
```

## Relay

[`relay/`](relay/) is a relay: the HTTP API of [05](spec/05-relays.md) over
`ref/`'s rules, in SQLite, with paging, subscriptions, counts, auth and
spaces, fast enough to measure the protocol with.

```sh
cd relay
npm start -- --port 8787 --database relay.db
npm test && npm run test:ref   # its tests, and ref's on its backend
npm run bench                  # timings on 100,000 records
```

## Website

[`site/`](site/) builds this specification into a static website with
navigation, in `site/dist`, with [Astro](https://astro.build):

```sh
cd site
npm ci
npm run build     # fails on links to pages or headings that don't exist
npm run dev       # serves it at http://localhost:8642, reloading on changes
npm run check     # type check
```

Its Kinds page lists the kinds [04 §10](spec/04-records.md#10-kinds-this-specification-defines)
defines with their definitions, taken from the [test vectors](ref/vectors/)
and checked against their ids, and the site serves each definition at
`/kinds/<kind>` as relays do ([05 §6.1](spec/05-relays.md#61-serving-definitions)).
`npm run dev` sends the headers relays send there; a static host sends its own.

## Conventions

The key words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are used as described
in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and
[RFC 8174](https://www.rfc-editor.org/rfc/rfc8174) when, and only when, they
appear in capitals.

# Ankh Protocol

*The protocol formerly known as Nostr.*

**TL;DR:** Nostr, made post-quantum. **An identity is a key that only issues
other keys**, so signing keys can be revoked and replaced without the
identity changing.

> **Status: draft 0.** Everything here can change. Wire formats are not yet
> stable.

## Why

On Nostr the key *is* the identity. Once the key can be forged, the account
is gone. Ankh fixes that:

- **Identity = an SLH-DSA root key** (FIPS 205, hashes only), as a `did:key`.
  It never changes.
- **Key records.** The root signs only these. They issue, renew and revoke
  signing keys (one per device, if you like).
- **Small signatures.** Records are signed with Falcon-512. A short post is
  about 1.3 KB. A new algorithm is just a new key type.
- **Small media.** A post's images are at most 512 KiB each, with a
  placeholder and a hash, or the post is invalid. Anything heavier loads only
  when the reader asks.
- **Nostr-shaped.** Signed JSON records, over plain HTTP (compressed,
  CDN-cacheable). A kind is the hash of a published definition. **Relays
  follow each kind's rules**, so clients don't have to guess how relays
  validate and index its records. Addressable records can be edited. Queries
  use a MongoDB-like syntax, with joins, so a relay can serve a home feed
  without the client sending its follow list.

## The specification

| Document | Covers |
| --- | --- |
| [01 Encoding and cryptography](spec/01-encoding.md) | JSON canonicalization, hashes, algorithms, keys, signatures, timestamps, `ankh:` URIs |
| [02 Identities and keys](spec/02-identity.md) | The root key, signing and encryption keys, proving authorship |
| [03 Key records](spec/03-keys.md) | Issuing, renewing, revoking and limiting signing keys |
| [04 Records](spec/04-records.md) | The record format, kinds and their definitions, addresses and versions, expiration, deletion |
| [05 Relays](spec/05-relays.md) | The HTTP API: publishing, queries, joins and includes, indexes, subscriptions, counts, auth, `/kinds/` |
| [06 Encryption](spec/06-encryption.md) | X-Wing keys, sealed and encrypted fields, wraps, private messages, encrypted files |
| [07 Signers](spec/07-signers.md) | One signer interface for browsers, Unix sockets, Android and relays |
| [08 Conventions](spec/08-conventions.md) | Shared fields, media, custom emoji, references, slots, facets, evolving kinds |
| [09 Channels](spec/09-channels.md) | Encrypted requests and responses between programs through relays |
| [10 Spaces](spec/10-spaces.md) | Records only members can read, enforced by any relay |
| [11 Sites](spec/11-sites.md) | Static websites: a record, a manifest of files, and how paths are answered |
| [12 HTTP authentication](spec/12-http-auth.md) | Signing in to any website or API, and to relays |
| [13 Social media](spec/13-social.md) | Profiles, follows, posts, comments, reactions, reposts, feeds, payment methods |
| [14 Homes](spec/14-homes.md) | The relays that hold all someone publishes: finding them, reading and reaching people |

Also: [Coming from Nostr](docs/from-nostr.md),
[Rationale](docs/rationale.md), [To do](docs/todo.md).

## At a glance

```
identity:   did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw  (SLH-DSA-SHA2-128s root)

kind:       CID of a definition, served at /kinds/<kind>:
            {"name": "post", "storage": "addressable", "slot": {"type": "string"},
             "body": {"type": "object",
                      "fields": {"content": {"type": "string", "index": ["text"]}, ...}, ...}}

key name:   D({"author": <identity>, "body": {"publicKey": <a key>}})

key record: {"author": <identity>, "key": <the root's name>, "kind": <key>,
             "slot": <the Falcon key's name>,
             "published": ..., "updated": ..., "prev": [...],
             "body": {"publicKey": <Falcon key, "usCQ…">, "until": ..., "revoked": ...}, ...}
            signed by the root

record:     {"author": <identity>, "key": <the Falcon key's name>, "kind": <post>,
             "slot": "p6yqcueapkm3x", "published": "2026-12-11T21:13:20.123Z",
             "updated": "2026-12-11T21:13:20.123Z",
             "body": {"content": "Hello", "topics": ["ankh"]}, ...}
            signed by the signing key

address:    ankh:<identity>/<kind>/<slot>
            ankh:<owner>/<space>/<space slot>/<identity>/<kind>/<slot>  (in a space)

relay:      POST /records {"record": ..., "definitions": [<its kind's>, ...]},
            GET /query?q=<query> (JSON, or SSE with Accept: text/event-stream),
            GET /count?q=<query>, GET /kinds/<kind>, GET /info

query:      {"where": {"kind": <post>, "author": {"$in":
              {"$from": {"kind": <follow>, "author": <me>}, "$select": "slot"}}}}
```

## Reference implementation

[`ref/`](ref/): TypeScript, Node 24, no build step. Covers what must agree
byte for byte, and generates the [test vectors](ref/vectors/).

```sh
cd ref
npm ci
npm test          # unit tests; checks the vectors still reproduce
npm run check     # type check
npm run vectors   # regenerate ref/vectors/*.json
```

## Relay

[`relay/`](relay/): [05](spec/05-relays.md) over `ref/`'s rules, in SQLite.

```sh
cd relay
npm start -- --port 8787 --database relay.db
npm test && npm run test:ref   # its tests, and ref's on its backend
npm run bench                  # timings on 100,000 records
```

## Website

[`site/`](site/) builds the spec into `site/dist` with
[Astro](https://astro.build).

```sh
cd site
npm ci
npm run build     # fails on broken links or headings
npm run dev       # http://localhost:8642
npm run check     # type check
```

The Kinds page lists the kinds of
[04 §7](spec/04-records.md#7-kinds-this-specification-defines), from the
vectors, and serves each at `/kinds/<kind>`
([05 §6.1](spec/05-relays.md#61-serving-definitions)).

## Conventions

MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are as in
[RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and
[RFC 8174](https://www.rfc-editor.org/rfc/rfc8174), only in capitals.

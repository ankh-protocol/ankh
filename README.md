# Ankh Protocol

*The protocol formerly known as Nostr.*

Nostr, made post-quantum. **An identity is a key that only issues
other keys**, so signing keys can be revoked and replaced without the
identity changing.

> **Status: draft 0.** Everything here can change. Wire formats are not yet
> stable.

## Why

On Nostr the key *is* the identity. Once the key can be forged, the account
is gone. Ankh fixes that:

- **Identity = an SLH-DSA root key** (FIPS 205, hashes only), as a `did:key`.
  It never changes.
- **Key records.** They issue, renew and revoke signing keys (one per device, if
  you like). The root signs only these, and the key people encrypt to.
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

New here? Follow [a post, end to end](docs/walkthrough.md). Know Nostr? See
[Coming from Nostr](docs/from-nostr.md).

## The specification

What every client, relay and signer has in common:

| Document | Covers |
| --- | --- |
| [01 Records](spec/01-records.md) | A whole record, member by member: the envelope, the body, and `meta`, what relays know about it |
| [02 Kind definitions](spec/02-definitions.md) | How a kind says what its records hold, who may read and delete them, and what relays index |
| [03 Identities and keys](spec/03-keys.md) | The root key, and the records that issue, limit and revoke signing keys |
| [04 Versions and deletion](spec/04-versions.md) | Editing, which version is current, expiring, deleting |
| [05 Relays](spec/05-relays.md) | The HTTP API: publishing, keys, definitions, errors, and what every relay supports |
| [06 Queries](spec/06-queries.md) | Filters, search, pages, joins, includes, streams and counts |
| [07 Authentication](spec/07-authentication.md) | Signing in to relays, and to any website or API |
| [08 Relay policy](spec/08-policy.md) | What a relay may choose: its rules, limits and challenges |
| [09 Homes](spec/09-homes.md) | The relays that hold all someone publishes: finding them, reading and reaching people |
| [10 Spaces](spec/10-spaces.md) | Records only members can read, enforced by any relay |
| [11 Encryption](spec/11-encryption.md) | Encryption keys, sealed and encrypted fields, encrypted files |
| [12 Signers](spec/12-signers.md) | What apps ask of whatever holds the keys: the same requests in browsers, over Unix sockets, on Android and from afar |
| [13 Encoding and cryptography](spec/13-encoding.md) | Canonical JSON, hashes, algorithms, keys, signatures, timestamps |
| [14 Push notifications](spec/14-push.md) | Waking apps that aren't running, on the web, Apple's devices and Android |

## Kinds

What people make with it. Anyone can add to these without asking, and nothing
in the specification depends on them:

| Document | Covers |
| --- | --- |
| [All kinds](kinds/README.md) | Posts, profiles, comments, reactions, private messages, websites and the rest, each with a page of its own |
| [Designing a kind](kinds/design.md) | How to name, store and index something new |
| [Shared fields](kinds/fields.md) | Mentions, facets, topics, references and labels, the same in every kind |
| [Media and emoji](kinds/media.md) | Images, videos, sounds, files and custom emoji |

Also: [Index](docs/index.md) of every field, operator and error,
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
             "published": ..., "updated": ...,
             "body": {"publicKey": <Falcon key, "usCQ…">, "until": ..., "revoked": ...}, ...}
            signed by the root

record:     {"author": <identity>, "key": <the Falcon key's name>, "kind": <post>,
             "slot": "p6yqcueapkm3x", "published": "2026-12-11T21:13:20.123Z",
             "updated": "2026-12-11T21:13:20.123Z",
             "body": {"content": "Hello", "topics": ["ankh"]}, ...}
            signed by the signing key

address:    ankh:<identity>/<kind>/<slot>
            ankh:<owner>/<space>/<space slot>/<identity>/<kind>/<slot>  (in a space)

relay:      POST /records {"record": ..., "definitions": [<its kind's>, ...],
                           "replaces": <the version it edits>},
            GET /query?q=<query> (JSON, or SSE with Accept: text/event-stream),
            GET /count?q=<query>, GET /kinds/<kind>, GET /info,
            POST /push {"name": ..., "target": ..., "queries": ...}

query:      {"where": {"kind": <post>, "author": {"$in":
              {"$from": {"kind": <follow>, "author": <me>}, "$select": "slot"}}}}
```

## Reference implementation

[`ref/`](ref/): TypeScript, Node 24, no build step. Covers what must agree
byte for byte, and generates the [test vectors](ref/vectors/) and the
[schemas](ref/schemas/): JSON Schema for the protocol's JSON, and OpenAPI for
a relay's HTTP API.

```sh
cd ref
npm ci
npm test          # unit tests; checks the vectors still reproduce
npm run check     # type check
npm run vectors   # regenerate ref/vectors/*.json
npm run schemas   # regenerate ref/schemas/*.json
```

## Relay

[`relay/`](relay/): `ref/`'s rules over HTTP ([05](spec/05-relays.md)), in SQLite.

```sh
cd relay
npm start -- --port 8787 --database relay.db
npm test && npm run test:ref   # its tests, and ref's on its backend
npm run bench                  # timings on 100,000 records
```

## Push gateway

[`push/`](push/): passes relays' pushes on to Apple and Google, for an app's
developer to run ([14 §5](spec/14-push.md#5-gateways)).

```sh
cd push
npm start -- gateway.json
npm test
```

## Website

[`site/`](site/) builds the Markdown into `site/dist` with
[Astro](https://astro.build): a homepage, the specification, the kinds, the
guides, and tools that run [`ref/`](ref/)'s code in the browser.

```sh
(cd ref && npm ci)
cd site
npm ci
npm run build     # fails on broken links or headings
npm run dev       # http://localhost:8642
npm run check     # type check
```

It also serves the definition of each kind [All kinds](kinds/README.md) lists,
from the vectors, at `/kinds/<kind>`, as relays do
([05 §4.1](spec/05-relays.md#41-serving-definitions)).

## Conventions

MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are as in
[RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and
[RFC 8174](https://www.rfc-editor.org/rfc/rfc8174), only in capitals.

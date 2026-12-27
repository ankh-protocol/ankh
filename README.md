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

## Documents

| | |
| --- | --- |
| [Specification](spec/README.md) | The protocol: an overview, and its 14 chapters |
| [Kinds](kinds/README.md) | Posts, profiles, comments, private messages, websites, apps and the rest, and [how to design one](kinds/design.md) |
| [A post, end to end](docs/walkthrough.md) | One post from definition to deletion, for those new to Ankh |
| [Coming from Nostr](docs/from-nostr.md) | Ankh in the words of Nostr |
| [Index](docs/index.md) | Every field, operator, error and limit |
| [Rationale](docs/rationale.md) | Why each choice was made |
| [To do](docs/todo.md) | What's open |

## At a glance

```
identity:   did:key:uoCQ1CJyemdIo1SAUDfgirxhzxZEHkO2T_yfeV6pYECdKsw  (SLH-DSA-SHA2-128s root)

kind:       CID of a definition, served at /kinds/<kind>:
            {"name": "post", "slot": {"type": "string"},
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
            GET /query?q=<query> or ?json=<query> (JSON, or SSE with Accept: text/event-stream),
            GET /count?q=<query>, GET /kinds/<kind>, GET /info,
            POST /scheduled {"record": ..., ...} to publish at the record's time,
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

[`relay/`](relay/): `ref/`'s rules over HTTP ([07](spec/07-relays.md)), in SQLite.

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
([07 §4.1](spec/07-relays.md#41-serving-definitions)).

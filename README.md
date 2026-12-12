# Nostr 3.0: Ankh Protocol

Ankh is a post-quantum protocol for decentralized social media. It keeps what
works about Nostr (signed events, dumb relays, the meaning of its kinds) and
replaces the part that can't survive quantum computers: **an Ankh identity is
a key that only issues other keys.** It is an SLH-DSA root key, which rests on
SHA-256 alone. It signs nothing but key events, and the keys they issue sign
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
  but hashes. It never changes, whatever happens to the keys it issues.
- **Key events.** The root signs only key events, which issue, renew and
  revoke signing keys, one per device if you like. Only they carry the root's
  7.9 KB signature, and a client fetches each one once.
- **Small everyday signatures.** Events are signed with Falcon-512 and name
  their key by its digest, so a short note is about 830 bytes. A new algorithm is
  a new type of key for the root to issue.
- **Binary events.** Ankh hashes the binary header and deterministic CBOR
  body. Relays exchange CBOR arrays over binary WebSocket messages.
- **Edits and queries.** Every event has an address and names the version
  it replaces on edit. Relays query body fields with MongoDB-style filters.
  Joins let a relay serve a home feed without the client sending its follow list.

## The specification

| Document | Covers |
| --- | --- |
| [01 Encoding and cryptography](spec/01-encoding.md) | Deterministic CBOR, canonical JSON, hashes, algorithms, typed keys, signatures, timestamps, display formats |
| [02 Identities and keys](spec/02-identity.md) | The root key, signing and encryption keys, how events prove their author |
| [03 Key events](spec/03-keys.md) | Issuing, renewing and revoking signing keys, and what relays and clients do with revoked keys |
| [04 Events](spec/04-events.md) | The event format and its body, references, kind names, addresses and versions, editing, expiration, deletion, revocation |
| [05 Relays](spec/05-relays.md) | The WebSocket protocol, conflicts, queries and joins, indexes, key events, envelopes, auth, relay info |
| [06 Encryption](spec/06-encryption.md) | ML-KEM encryption keys, sealing, private envelopes, groups |
| [07 Names](spec/07-names.md) | Human-readable names over HTTPS |

[Rationale](docs/rationale.md) explains the choices, compares Ankh with prior
work and lists the open questions. [To do](docs/todo.md) lists the work the
draft still needs.

## At a glance

These sketches show the JSON view. On the wire, header identifiers are raw
bytes and times are Unix milliseconds. Slots and filter literals use the
same Bech32m identifiers as JSON: `ankh1…` for identities, `akey1…` for key
digests and `aevt1…` for event and envelope ids.

```
identity  = an slh128s public key (the root), 32 bytes

key event: {"author": <identity>, "kind": "key", "slot": "akey1…",
            "body": {"key": "falcon512:<897 bytes>", "until": ..., "revoked": ...}, ...}
            signed with SLH-DSA by the root; later versions renew or revoke the key

event:     {"author": <identity>, "key": "akey1…", "kind": "note", "slot": <ULID>,
            "published": "2026-12-11T21:13:20.123Z", "updated": ..., "prev": <version replaced>,
            "body": {"content": "Hello", "topics": ["ankh"]}, ...}
            signed with Falcon-512 by the signing key, checked against its key event

query:     ["REQ", "feed", {"where": {"kind": "note", "author": {"$in":
              {"$from": {"kind": "follow", "author": <me>}, "$select": "slot"}}}}]
```

## Reference implementation

[`ref/`](ref/) is a TypeScript implementation of the parts that have to agree
byte for byte: canonical encoding, key events, events, versions, queries
and sealing. It runs on Node 24 with no build step, and generates the
[test vectors](ref/vectors/).

```sh
cd ref
npm ci
npm test          # unit tests, and checks the vectors still reproduce
npm run check     # type check
npm run vectors   # regenerate ref/vectors/*.json
```

## Website

[`site/`](site/) builds this specification into a static website with
navigation, in `site/dist`:

```sh
cd site
npm ci
npm run build     # also warns about links to headings that don't exist
```

## Conventions

The key words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are used as described
in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and
[RFC 8174](https://www.rfc-editor.org/rfc/rfc8174) when, and only when, they
appear in capitals.

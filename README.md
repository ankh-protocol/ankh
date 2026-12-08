# Nostr 3.0: Ankh Protocol

Ankh is a post-quantum protocol for decentralized social media. It keeps what
works about Nostr (signed JSON events, dumb relays, the meaning of its kinds) and
replaces the part that can't survive quantum computers: **an Ankh identity is
not a key.** It is the hash of a genesis document. Keys belong to an identity,
and they can be rotated, revoked and replaced with new algorithms without the
identity changing.

> **Status: draft 0.** Everything here can change. Wire formats are not yet
> stable.

## Why

In December 2026 the NSA and the US government told everyone to move off
elliptic-curve cryptography at once, and flagged secp256k1 and Ed25519 by name.
On Nostr the public key *is* the identity, so there is no way to upgrade an
account. Once its key can be forged, the account is gone. Every protocol whose
identity is a key has the same problem, and will have it again at the next
break.

Ankh fixes this by betting on the one primitive least likely to fall,
SHA-256, and nothing else:

- **Identity = a SHA-256 hash** of the first signing key and a commitment to a
  hidden rotation key. It never changes, whatever happens to the keys.
- **Every signature is SLH-DSA** (FIPS 205), which is built from nothing but
  hashes. A weakness in lattices or curves costs Ankh nothing.
- **Pre-rotation.** The rotation key is published only as its hash until the
  day it's used, so breaking or stealing the signing key doesn't let anyone
  take the identity.
- **Self-contained events.** Each event carries its 32-byte signing key and
  checks out on its own, as on Nostr. There's no identity document, directory
  or witness to consult, unless the identity has rotated.
- **Nostr-shaped, with Nostr's annoyances fixed.** The same events, tags,
  filters and WebSocket messages, but kinds are names, timestamps are in
  milliseconds, and every event is addressable, so anything can be edited and
  updates can't overwrite each other by accident.
- **A way out of Nostr.** A Nostr key can claim an Ankh identity, and an
  OpenTimestamps proof dates the claim before ECC fell.

## The specification

| Document | Covers |
| --- | --- |
| [01 Encoding and cryptography](spec/01-encoding.md) | JSON canonicalization, hashes, algorithms, typed keys, signatures, display formats |
| [02 Identity and keys](spec/02-identity.md) | The identity hash, the three keys, how events prove their author |
| [03 Rotation](spec/03-rotation.md) | Rotation events, checking a chain, forks, compromised keys and checkpoints |
| [04 Events](spec/04-events.md) | The event format, kind names, addresses and versions, editing, expiration, deletion, revocation |
| [05 Relays](spec/05-relays.md) | The WebSocket protocol, conflicts, filters, rotations, envelopes, auth, relay info |
| [06 Encryption](spec/06-encryption.md) | ML-KEM encryption keys, sealing, private envelopes, groups |
| [07 Names](spec/07-names.md) | Human-readable names over HTTPS |
| [08 Migrating from Nostr](spec/08-nostr-migration.md) | Claims, timestamps, the cutoff, carrying over follows and history |

[Rationale](docs/rationale.md) explains the choices, compares Ankh with prior
work and lists the open questions.

## At a glance

```
identity = SHA-256("ankh/v1/identity" ‖ kd(signing key 0) ‖ kd(rotation key 1))

event:    {"author": <identity>, "key": "slh128s:<32 bytes>", "next": kd(rotation key 1),
           "kind": "note", "slot": <ULID>, "prev": <version replaced>, ...}
           signed with SLH-DSA by the signing key: checkable on its own

rotation: reveals rotation key 1 (its hash matches the commitment), installs signing key 1,
          commits to kd(rotation key 2). Later events name the rotation instead of "next".
```

## Reference implementation

[`ref/`](ref/) is a TypeScript implementation of the parts that have to agree
byte for byte: canonical encoding, identities, rotations, events, versions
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

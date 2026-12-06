# Nostr 2.0: Ankh Protocol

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

Ankh fixes this with ideas from [KERI](https://trustoverip.github.io/kswg-keri-specification/),
[did:plc](https://web.plc.directory/spec/v0.1/did-plc) and
[Polycentric](https://docs.polycentric.io/), without a central directory:

- **Identity = SHA-256 of a genesis key event.** It survives a quantum computer
  because hashes do.
- **Pre-rotation.** Each key event commits to the *hash* of the next keys. An
  attacker who breaks the current keys still cannot rotate them.
- **Conservative keys guard the identity.** Controller keys are SLH-DSA
  (hash-based, FIPS 205). Each device posts with its own ML-DSA key (FIPS 204).
  A lost phone is revoked without touching the identity.
- **Discoverable on any relay.** Key event logs prove themselves, so any relay
  can store and serve them. Forks are prevented by witnesses the user picks
  (their own relays, by default), not by a global server.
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
| [02 Identity and key event logs](spec/02-identity.md) | Identifiers, key events, pre-rotation, devices, checkpoints, validation |
| [03 Witnesses and forks](spec/03-witnesses.md) | Receipts, first-seen, recovery, fork choice, duplicity |
| [04 Events](spec/04-events.md) | The event format, kind names, addresses and versions, editing, expiration, deletion, revocation |
| [05 Relays](spec/05-relays.md) | The WebSocket protocol, conflicts, filters, KEL discovery, witnessing, auth, relay info |
| [06 Encryption](spec/06-encryption.md) | ML-KEM device keys, sealing, private envelopes, groups |
| [07 Names](spec/07-names.md) | Human-readable names over HTTPS |
| [08 Migrating from Nostr](spec/08-nostr-migration.md) | Claims, timestamps, the cutoff, carrying over follows and history |

[Rationale](docs/rationale.md) explains the choices, compares Ankh with prior
work and lists the open questions.

## At a glance

```
                 ┌──────────────── identity = SHA-256(icp) ────────────────┐
key event log:   icp ──► dev ──► ixn ──► rot ──► dev ...   (signed by controller keys,
                  │                       ▲                 receipted by witnesses)
                  │ next = [H(k1'),H(k2')]│ reveals k1', k2'
                  └───────────────────────┘
devices:         phone (ML-DSA-44), laptop (ML-DSA-44) ... authorized by dev events
events:          {"author": <identity>, "kind": "note", "slot": <ULID>, "prev": <version replaced>,
                  "device": <device id>, "kel": [seq, digest], ...}   signed by the device
```

## Reference implementation

[`ref/`](ref/) is a TypeScript implementation of the parts that have to agree
byte for byte: canonical encoding, key events, receipts, fork choice, events, versions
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

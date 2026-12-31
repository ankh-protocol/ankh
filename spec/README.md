# Overview

Ankh is a protocol for social apps. People publish signed records to relays,
and apps ask the relays for them. An account belongs to whoever holds its
root key, not to an app or a relay, and its signatures are made to withstand
quantum computers.

```diagram overview
identity ── issues ──▶ signing key ── signs ──▶ record ── goes to ──▶ relay ── answers ──▶ app
```

## The parts

- **An identity** is a root key that never changes, and signs little but the
  identity's other keys. If a phone is stolen, its key is revoked, and the
  account is still the same one ([01](01-keys.md)).
- **A record** is a signed JSON object: a post, a profile, a reaction
  ([02](02-records.md)). Most can be deleted, and some kinds can be edited
  ([04](04-versions.md)).
- **A kind** says what a record holds, and what it can be found by. It's named
  by the hash of its definition, so anyone can make one without asking
  ([03](03-definitions.md)).
- **A relay** stores records, files or both. It takes them and answers queries over HTTP. It follows each
  kind's definition, even of kinds it has never seen before
  ([07](07-relays.md), [08](08-queries.md)). Everyone names a few relays as
  their homes, where all they publish is found ([11](11-homes.md)). Records name
  pictures and other files by their hashes, so those can be on any relay
  ([14](14-files.md)). A relay can also pass on what's live, such as voice
  ([15](15-live.md), an experimental draft).
- **An app** shows records and makes new ones. It checks them itself, so it
  needn't trust a relay for what they say. A signer keeps the keys, so the app
  never sees them ([12](12-signers.md)).

This is a whole record, a post:

```json record
{
  "id": "bafkreiaaab7…q4",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "kind": "<post>",
  "slot": "p6yqcueapkm3x",
  "published": "2026-12-14T18:09:58.412Z",
  "updated": "2026-12-14T18:09:58.412Z",
  "work": { "hashwx": 48213 },
  "body": {
    "content": "Falcon signatures are 666 bytes. Worth it.",
    "topics": ["quantum"]
  },
  "sig": "…666 bytes…"
}
```

[A post, end to end](../docs/walkthrough.md) follows it from its definition to
its deletion. If you know Nostr, see
[Coming from Nostr](../docs/from-nostr.md).

## Chapters

Each builds mostly on those before it, from what everything needs to what an
app can do without.

### What a record is

Who makes a record, what it holds, and how it's signed and encrypted.

| Document | Covers |
| --- | --- |
| [01 Identities and keys](01-keys.md) | The root key, the records that issue, limit and revoke signing keys, and grants, which let others sign |
| [02 Records](02-records.md) | A whole record, member by member: the envelope, the body, and `meta`, what relays know about it |
| [03 Kind definitions](03-definitions.md) | How a kind says what its records hold, who may read and delete them, and what relays index |
| [04 Versions and deletion](04-versions.md) | Editing, which version is current, expiring, deleting |
| [05 Encoding and cryptography](05-encoding.md) | Canonical JSON, hashes, algorithms, keys, signatures, timestamps |
| [06 Encryption](06-encryption.md) | Encryption keys, sealed and encrypted fields, encrypted files |

### Relays

Where records are kept and found, and who is let read them.

| Document | Covers |
| --- | --- |
| [07 Relays](07-relays.md) | The HTTP API: publishing, now or at a later time, keys, definitions, errors, and what every relay supports |
| [08 Queries](08-queries.md) | Filters, search, pages, joins, includes, streams, counts, and counts split to compare relays by |
| [09 Authentication](09-authentication.md) | Signing in to relays, and to any website or API |
| [10 Relay policy](10-policy.md) | What a relay may choose: its rules, limits and challenges |
| [11 Homes](11-homes.md) | The relays that hold all someone publishes: finding them, reading and reaching people |

### Built on top

How apps use keys they don't hold, hear of records while they aren't running, keep
files, and talk or play live.

| Document | Covers |
| --- | --- |
| [12 Signers](12-signers.md) | What apps ask of whatever holds the keys: the same requests in browsers, over Unix sockets, on Android and from afar |
| [13 Push notifications](13-push.md) | Waking apps that aren't running, on the web, Apple's devices and Android |
| [14 Files](14-files.md) | How relays store files: where pictures, videos and other files are uploaded, and found by their CIDs |
| [15 Live channels](15-live.md) | Games, voice and video among a few people, through a relay that can't read them. An experimental draft |

The specification has only what every app, relay and signer must agree on.
Posts, profiles, private messages and the rest are [kinds](../kinds/README.md),
built on it, and nothing in it depends on them.

## Conventions

MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are as in
[RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and
[RFC 8174](https://www.rfc-editor.org/rfc/rfc8174), only in capitals.

This is draft 0: everything in it can still change. The
[rationale](../docs/rationale.md) says why each choice was made, and
[To do](../docs/todo.md) what's still open.

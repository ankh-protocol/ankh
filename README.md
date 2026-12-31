<p align="center">
  <img src="docs/art/banner.webp" alt="A golden ankh over the lights of a city at dusk" width="100%">
</p>

<h1 align="center">Ankh /ɑŋk/ - Key of Life</h1>

<p align="center"><strong>A sovereign protocol built to last forever.</strong></p>

<p align="center">
  <a href="https://ankh.social"><img alt="website: ankh.social" src="docs/art/badges/website.svg"></a>
  <a href="spec/README.md"><img alt="spec: draft 0" src="docs/art/badges/spec.svg"></a>
  <a href="spec/05-encoding.md#4-algorithms"><img alt="post-quantum: SLH-DSA, Falcon, ML-KEM" src="docs/art/badges/post-quantum.svg"></a>
  <a href="ref/"><img alt="reference: TypeScript" src="docs/art/badges/reference.svg"></a>
  <a href="relay/"><img alt="relay: Node 24 and SQLite" src="docs/art/badges/relay.svg"></a>
</p>

<p align="center">
  <a href="spec/README.md">Specification</a> ·
  <a href="kinds/README.md">Kinds</a> ·
  <a href="docs/walkthrough.md">Walkthrough</a> ·
  <a href="docs/from-nostr.md">Coming from Nostr</a> ·
  <a href="docs/rationale.md">Rationale</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

---

```json
{
  "id": "bafkreiaaab7…q4",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "kind": "<post>",
  "slot": "p6yqcueapkm3x",
  "body": {
    "content": "Thanks @ivy, @fiatjaf, @gargron@mastodon.social, @jay.bsky.team and @elonmusk",
    "mentions": [
      "did:key:uoCQ1CJy…dKsw",
      "nostr:npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6",
      "https://mastodon.social/users/Gargron",
      "did:plc:oky5czdrnfjpqslsw2a5iclo",
      "https://x.com/elonmusk"
    ],
    "facets": [
      { "start": 7,  "end": 11, "feature": { "variant": "mention", "uri": "did:key:uoCQ1CJy…dKsw" } },
      { "start": 13, "end": 21, "feature": { "variant": "mention", "uri": "nostr:npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6" } },
      { "start": 23, "end": 47, "feature": { "variant": "mention", "uri": "https://mastodon.social/users/Gargron" } },
      { "start": 49, "end": 63, "feature": { "variant": "mention", "uri": "did:plc:oky5czdrnfjpqslsw2a5iclo" } },
      { "start": 68, "end": 77, "feature": { "variant": "mention", "uri": "https://x.com/elonmusk" } }
    ],
    "refs": [
      { "uri": "https://mastodon.social/users/Gargron", "protocol": "activitypub" }
    ]
  },
  "published": "2026-12-14T18:09:58.412Z",
  "updated": "2026-12-14T18:09:58.412Z",
  "sig": "…666 bytes…"
}
```

Ankh combines the best ideas of social protocols into a timeless design that resists AI attacks. Identities are quantum resistant SPHINCS+ keys. The network supports smooth transitions to upgrade its cryptography.

Ankh exists because we don't think any of the "decentralized" protocols have nailed it yet. [Nostr](https://github.com/nostr-protocol/nostr) has come the closest, and Ankh is inspired heavily by its architecture. But many issues have held Nostr back from achieving breakthrough success: spam, discovery, privacy, bandwidth, and security. Ankh fixes all of these issues with smart clients and smart relays.

> **Ankh is a draft.** Nothing has been released, and anything in it can still
> change: wire formats, kind ids and test vectors included.

## How it works

- **Your account is a key that issues other keys, and does little else.** The root key
  ([SLH-DSA](spec/05-encoding.md#4-algorithms), the standard form of SPHINCS+)
  is kept offline and never changes. Each device gets a signing key of its own,
  so a stolen phone costs a key, not the account
  ([01](spec/01-keys.md)).
- **Records are signed JSON.** A post, a profile, a reaction: each is a record
  like the one above, signed with Falcon-512 and named by its hash
  ([02](spec/02-records.md)).
- **Anyone can make a kind.** A kind is the hash of its definition, which says
  what its records hold, who may read them, and how they're indexed. Relays
  follow it, even for kinds they've never seen
  ([03](spec/03-definitions.md)).
- **Relays speak plain HTTP.** Publishing is a `POST`, a query is a `GET` that
  is easy to cache, and a subscription is a stream of server-sent events
  ([07](spec/07-relays.md)). They can store pictures and other files too
  ([14](spec/14-files.md)).
- **Games and calls go through relays too,** encrypted so that the relay can't read
  them ([15](spec/15-live.md), an experimental draft).
- **Queries can join.** One query asks for the posts of everyone someone
  follows, so a relay builds the home feed itself
  ([08](spec/08-queries.md)).
- **Private things stay private.** Messages are encrypted under a secret shared
  with ML-KEM-1024 ([06](spec/06-encryption.md)), and relays give nobody else what
  someone keeps for themselves, such as mutes and drafts
  ([08 §12](spec/08-queries.md#12-readers)).

## Read the specification

Everything is Markdown, and reads well right here. Start with the
[overview](spec/README.md), or follow [one post, end to end](docs/walkthrough.md).

**What a record is**

| | |
| --- | --- |
| [01 Identities and keys](spec/01-keys.md) | The root key, and the records that issue, limit and revoke signing keys |
| [02 Records](spec/02-records.md) | A whole record, member by member |
| [03 Kind definitions](spec/03-definitions.md) | How a kind says what its records hold, who may read and delete them, and what relays index |
| [04 Versions and deletion](spec/04-versions.md) | Editing, which version is current, expiring, deleting |
| [05 Encoding and cryptography](spec/05-encoding.md) | Canonical JSON, hashes, algorithms, keys, signatures, timestamps |
| [06 Encryption](spec/06-encryption.md) | Encryption keys, sealed and encrypted fields, encrypted files |

**Relays**

| | |
| --- | --- |
| [07 Relays](spec/07-relays.md) | The HTTP API: publishing, keys, definitions, errors |
| [08 Queries](spec/08-queries.md) | Filters, search, pages, joins, streams and counts |
| [09 Authentication](spec/09-authentication.md) | Signing in to relays, and to any website or API |
| [10 Relay policy](spec/10-policy.md) | What a relay may choose: its rules, limits and challenges |
| [11 Homes](spec/11-homes.md) | The relays that hold all someone publishes |

**Built on top**

| | |
| --- | --- |
| [12 Signers](spec/12-signers.md) | What apps ask of whatever holds the keys |
| [13 Push notifications](spec/13-push.md) | Waking apps that aren't running, on the web, Apple's devices and Android |
| [14 Files](spec/14-files.md) | How relays store files: where pictures, videos and other files are uploaded, and found by their CIDs |
| [15 Live channels](spec/15-live.md) | Games, voice and video among a few people, through a relay that can't read them. An experimental draft |

### Kinds

What social apps are made of, each defined on a page of its own in
[`kinds/`](kinds/README.md):
[signing key](kinds/signing-key.md) ·
[homes](kinds/homes.md) ·
[deletion](kinds/deletion.md) ·
[profile](kinds/profile.md) ·
[follow](kinds/follow.md) ·
[post](kinds/post.md) ·
[comment](kinds/comment.md) ·
[reaction](kinds/reaction.md) ·
[repost](kinds/repost.md) ·
[mute](kinds/mute.md) ·
[standing](kinds/standing.md) ·
[room](kinds/room.md) ·
[message](kinds/message.md) ·
[site](kinds/site.md) ·
[app](kinds/app.md) ·
[container image](kinds/container-image.md) ·
[repository](kinds/repository.md) ·
[issue](kinds/issue.md) ·
[and more](kinds/README.md).
[Designing a kind](kinds/design.md) says how to make your own.

### Guides

| | |
| --- | --- |
| [A post, end to end](docs/walkthrough.md) | One post from its definition to its deletion |
| [Coming from Nostr](docs/from-nostr.md) | Ankh in the words of Nostr |
| [Direct messages](docs/messages.md) | Private conversations in an app, from finding them to sending |
| [Moderation](docs/moderation.md) | An app that shows only whom its community has let in |
| [Several relays](docs/several-relays.md) | Reading from several relays as fast as from one, syncing, and using less data |
| [The secret ankh](docs/secret-ankh.md) | An identity kept as a picture: how to draw one and read one |
| [Rationale](docs/rationale.md) | Why each choice was made, and what was rejected |
| [Index](docs/index.md) | Where each member of a record or definition, operator, error and limit is defined |
| [To do](docs/todo.md) | What's still open |

## What's in this repository

| | |
| --- | --- |
| [`spec/`](spec/) | The specification |
| [`kinds/`](kinds/) | The standard kinds |
| [`docs/`](docs/) | The guides |
| [`ref/`](ref/) | The reference implementation in TypeScript, with the [test vectors](ref/vectors/) and [JSON Schemas](ref/schemas/) |
| [`relay/`](relay/) | A relay, for records, files or both: `ref/`'s rules over HTTP, in SQLite |
| [`push/`](push/) | A push gateway, passing relays' pushes on to Apple and Google |
| [`live/`](live/) | Star duel, a game with voice and video over a [live channel](spec/15-live.md), and WebTransport for a relay |
| [`git/`](git/) | Git over Ankh: a remote helper, and a command for issues and pull requests |
| [`containers/`](containers/) | Container images over Ankh: a command to push and pull them |
| [`site/`](site/) | [ankh.social](https://ankh.social), built from the Markdown |

Everything runs on Node 24 with no build step. Install `ref/` first, as the
others import from it:

```sh
(cd ref && npm ci && npm test)
(cd relay && npm ci && npm start -- --port 8787 --database relay.db)
(cd site && npm ci && npm run dev)   # http://localhost:8642
```

## Contributing

Ankh is still being designed, and the best time to change it is now. See
[CONTRIBUTING.md](CONTRIBUTING.md).

## License

Everything here is in the public domain, under the [Unlicense](LICENSE): the
specification, the code and the art. Use it for anything, without asking.

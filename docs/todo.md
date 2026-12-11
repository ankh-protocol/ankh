# To do

Work that the draft still needs, roughly grouped. Each item says where the
spec stands today, if anywhere. The [open questions](rationale.md#open-questions)
in the rationale are smaller, narrower versions of some of these.

## Wire and transport

### Binary wire format

Replace JSON on the wire with a binary format, for events and for the
messages relays and clients exchange. Signatures and keys are now much larger
than Nostr's ([Sizes](rationale.md#sizes)), so bandwidth is the reason this
can't wait. This may need to split into several documents:

- [ ] **Binary events.** A binary layout for events, with a documented JSON
  representation and lossless conversion both ways.
- [ ] **What gets signed.** Once binary events exist, reconsider signing their
  binary form instead of canonical JSON. That would remove the need for JCS
  ([01 §1](../spec/01-encoding.md#1-json-and-canonical-form)) and settle
  [open question 9](rationale.md#open-questions).
- [ ] **Binary messages.** The same for `EVENT`, `REQ`, `OK` and the rest of
  [05 §1](../spec/05-relays.md#1-messages).
- [ ] **Compression.** Compression over the connection, and deduplication
  tricks, such as a header of definitions (authors, keys, kinds) that later
  events refer to by index instead of repeating.
- [ ] **Negotiation.** A place for clients and relays to negotiate, like
  HTTP's request and response headers: formats, compression, versions,
  limits.

### HTTP transport

- [ ] Define HTTP as a transport alongside WebSockets. Nostr's developers have
  argued against it as protocol bloat, but people want it, and the lack of
  it is used to justify HTTP gateways that put a server between clients and
  relays. Better to let clients talk to relays over HTTP directly.
  Background: [this note](https://ditto.pub/nevent1qgsqgc0uhmxycvm5gwvn944c7yfxnnxm0nyh8tt62zhrvtd3xkj8fhgqyptvrj5gz9cewlt4wxe88ztwra524ann2p5dstaf54jkwswemgutsm5yyk4).

## Queries

### One filter language

- [ ] Replace the filter syntax ([05 §2.2](../spec/05-relays.md#22-filters))
  with one that can express much more: either a query language (something
  like GraphQL or Elasticsearch's Painless) or a JSON syntax that closes the
  gap with Elasticsearch or MongoDB queries. Not an extension next to the
  simple filters: the one filter syntax.
- [ ] For example, a relay should be able to answer "a home feed for this
  identity" without the client sending its whole follow list.
- [ ] A subscription has exactly one filter.
- [ ] Relays may limit queries by complexity, or by bandwidth over time.
- [ ] Filtering by signature algorithm. Identities may sign with algorithms
  that some clients can't verify, and those clients should be able to ask for
  only the events they can. An event names its key only by digest
  ([01 §5](../spec/01-encoding.md#5-typed-keys-and-key-digests)), so either the
  relay answers from the key events it already holds to verify signatures, or
  events carry their algorithm where it can be seen.

### Edit history and deletions

Relays may keep old versions and return them with `versions: "all"`
([04 §6.4](../spec/04-events.md#64-rules-for-storing-versions)), and say whether
they do in their relay information. That's the start of it.

- [ ] Spec how relays store and serve edit history as a first-class feature,
  including in the new filter language. Ditto Relay already saves edit
  history and has a way to serve it; start from what it does.
- [ ] How deletions interact with history, in storage and in queries.

## Events and kinds

### Timestamps

`created_at` is in milliseconds and keeps Nostr's name
([rationale](rationale.md#milliseconds-keeping-the-name-created_at)). A post
is placed in a feed by the `created_at` of the earliest version the store has
([04 §6.5](../spec/04-events.md#65-order)), which only works if the store has
that version.

- [ ] Sort events by when they were first published, not when an edit was
  applied, without depending on what the store happens to keep: probably
  separate fields for when the address was created and when this version was
  made.
- [ ] Rename `created_at` to a single word: it's the only event field with an
  underscore, and a single word reads the same in any language's naming
  convention. Settle `published_at` (a Nostr tag) at the same time.

### Follow lists

On Nostr, follow lists are often wiped by naive apps that publish a stale
copy, and their size limits how many people anyone can follow
([example](https://ditto.pub/nevent1qgsqvcu68pkfcyq5y9mz9n9u7sys33835rpnuglc6mtg7j4lv40c7ugqyq8mtc7r0rm7tl43r79efg25mgr73mtk63lrqxv05lt7c7mv0vfvuch68a0)).
Ankh already makes a follow one event per followed identity
([04 §9](../spec/04-events.md#9-nostrs-kinds-and-tags)), which fixes both.

- [ ] Make sure that design holds up: what it costs to fetch thousands of
  follows when each carries a Falcon signature, how clients keep them in
  sync, and how the filter language lets relays use them (a home feed)
  without the client fetching them all.

### Cleaner text notes

- [ ] Represent mentions, links and media in notes the way Bluesky does, with
  facets (ranges of the text annotated with what they are), instead of
  Nostr's inline URIs and media URLs in the content.

### Kind names

- [ ] Decide how custom kinds are named: `ditto/theme` or `ditto.pub/theme`,
  or something else. See [open question 7](rationale.md#open-questions).

### Publishing kind definitions

- [ ] A way for people to publish their own kind definitions and spec
  documents as events, as NostrHub does for Nostr today. This may be part of
  the naming answer: a custom kind could point at the event that defines it.

### Porting existing kinds

- [ ] Write Ankh definitions for every kind in the official NIPs, and for the
  common custom kinds. Look at each closely and fix its inconsistencies and
  other problems on the way, rather than carrying them over.

## Keys, signers and encryption

### Root key parameters

The root is SLH-DSA-SHA2-128s ([01 §4](../spec/01-encoding.md#4-algorithms)):
7,856-byte signatures, which make key events about 12 KB. It allows 2^64
signatures per key, though a root signs only key events, a few dozen in its
life.

- [ ] Before launch, consider switching the root to SLH-DSA with a smaller
  signature budget, which roughly halves the signature. The candidate is
  SHA-256 with n=16, h=24, d=2, h′=12, a=16, k=9, lg_w=4, m=22:

  | | `slh128s` today | Candidate |
  | --- | --- | --- |
  | Signature | 7,856 B | 3,968 B |
  | Key event | about 12 KB | about 6.9 KB |
  | Signatures at 128-bit security | 2^64 | 2^24 (about 16 million) |
  | Signatures at 112-bit security | | about 2^27 (about 140 million) |
  | Create a root, JS on a laptop | 0.19 s | 1.4 s |
  | Sign a key event, JS on a laptop | 1.4 s | 4.2 s |
  | Verify a key event, JS on a laptop | 1.6 ms | 0.5 ms |

  2^24 is the limit NIST chose for its limited-signature SLH-DSA sets
  ([SP 800-230](https://csrc.nist.gov/pubs/sp/800/230/ipd), draft), but those
  use a single tree and take minutes to sign. This one has two layers, so it
  signs in seconds. It isn't a standardized parameter set: the analysis comes
  from [Fluhrer and Dang](https://eprint.iacr.org/2024/018) (their C-9 is the
  same shape with k=8 and a 2^20 budget) and
  [Kölbl and Philipoom](https://eprint.iacr.org/2022/1725). To weigh:
  - Signing is slow on weak phones: an estimated one to two minutes to create
    a root and sign its first key event in single-threaded JS on a very cheap
    Android phone. Web Workers, WASM and generating the root in the
    background bring that down.
  - `@noble/post-quantum` supports custom parameters internally but doesn't
    export them.
  - The budget holds only while roots sign key events with the user's
    approval, never automatically.
- [ ] There is one type of root key, and it stays that way: choose one
  parameter set before launch and keep it. No support for several, so
  identities stay bare 32-byte keys with no type to signal.

### Encryption keys

There is an `encryption-key` kind with one ML-KEM key shared by all of an
identity's devices ([06 §2](../spec/06-encryption.md#2-encryption-keys)).

- [ ] Decide whether encryption keys should be issued and published the way
  signing keys are, by key events from the root.
- [ ] How a client chooses which of an identity's encryption keys to encrypt
  to, and how it encrypts data to itself.

### Signer interfaces

- [ ] One interface, the same everywhere, for signers in the browser, remote
  signers over relays, Android signers and UNIX signers, instead of the
  separate mess Nostr has. See [open question 5](rationale.md#open-questions).
- [ ] Whether signers also hold the root key and can issue and revoke keys.
- [ ] Deriving secrets (with HKDF, for example), which no Nostr signer offers.

## Built on Ankh

### Concord

[Concord](https://github.com/concord-protocol/concord) builds encrypted,
Discord-style communities on Nostr, which it uses for identity and transport,
and is built on NIP-59 giftwraps.

- [ ] Work out what Concord needs to keep working on Ankh.
- [ ] Deletions: how Concord's use of them fits Ankh's.
- [ ] Giftwraps: how to represent them when every event is addressable, or
  something better than NIP-59 built into the protocol from the start.
  Private envelopes ([06 §4](../spec/06-encryption.md#4-private-envelopes))
  are a start. Or something Concord itself can rest on.

### Moderation

- [ ] Let people run publications (fiefdoms) in their clients: allow lists and
  block lists of identities, events and so on. This may need no feature of its
  own beyond the filter language.
- [ ] The likely shape: a publication runs a bot that publishes events approving
  users, and clients ask relays for only approved users through the filter
  language. Other options to weigh:
  - Relays acting as a gate themselves (a captcha, or something else), so
    each app doesn't have to run a bot that approves users.
  - Publications installing filtering modules on relays, probably for a fee.

## Implementations

- [ ] A prototype relay.
- [ ] A prototype client.

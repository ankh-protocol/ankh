# Rationale

Why Ankh is built the way it is, how it compares with what came before, and
what's still open.

## The lesson from Nostr

Nostr made the public key the identity because it is the simplest thing that
works without servers: nothing to register, nothing to look up. The price is
that the identity lives exactly as long as the algorithm. secp256k1 lasted
long enough for Nostr to grow, and its fall now takes every account with it.

Ankh keeps Nostr's simplicity where it can: an event still carries everything
needed to check it. What changes is that the identity is a hash, and the only
thing everything rests on is SHA-256.

## Choices

### SHA-256 as the keystone

Any signature algorithm might turn out to have a weakness. Elliptic curves did;
lattices, the basis of ML-DSA and Falcon, are much younger, and their
underlying problems have already been weakened in published work. SHA-256 has
withstood about 25 years of attack, secures Bitcoin, and loses only half its
bits to quantum computers (Grover's algorithm), not all of them (Shor's).

So Ankh bets on SHA-256 alone:

- **The identity is a hash** of the first signing key and a commitment to the
  next rotation key ([02](../spec/02-identity.md)).
- **Pre-rotation:** the rotation key is published only as its hash until the
  day it's used, so neither breaking nor stealing the signing key lets anyone
  take the identity ([03](../spec/03-rotation.md)).
- **Every signature is SLH-DSA** ([FIPS 205](https://csrc.nist.gov/pubs/fips/205/final)),
  which is built from nothing but hashes: one-time signatures under a tree of
  hashes. If SHA-256 holds, Ankh holds. Implementing SLH-DSA is also simple
  (a few hundred lines), and leaks less through timing than lattice schemes.

Encryption is the exception: there is no hash-based way to agree on a key, so
it uses ML-KEM ([06](../spec/06-encryption.md)).

The [NIPs discussion](https://github.com/nostr-protocol/nips/pull/2566) about
post-quantum Nostr reached a similar shape (a SHA-256 identity hash and an
SLH-DSA root with pre-committed rotation) but kept faster lattice keys for
everyday signing. Ankh uses SLH-DSA for everyday signing too, so a break of
lattices costs nothing.

### Self-contained events, no identity document

Each event carries its 32-byte SLH-DSA signing key and, until the identity
first rotates, the 32-byte commitment that, hashed with the key, gives the
identity. A verifier needs nothing else. There is no log to fetch, no
directory and no witnesses. An identity that has rotated is checked against
its rotation events, fetched once and cached; most identities never rotate.

### One signing key, one rotation key

Thresholds, multiple rotation keys, per-device keys and witnesses all serve
recovery and fine-grained revocation. Each adds rules, size and things to
fetch. Ankh accepts what Nostr already accepts: whoever holds the credentials
controls the identity, and losing them is final. In exchange, a user has
exactly three keys (signing, rotation and encryption), devices share them, and
identities need no supporting infrastructure.

### Rotation keys use SLH-DSA-256s

Rotation keys are used rarely, so they use SLH-DSA's strongest parameter set,
whose internal hashes keep all 256 bits (the 128-bit sets truncate them). Its
30 KB signatures and few-second signing don't matter for something done once
in a long while.

### Two signing parameter sets

`slh128s` makes 7.9 KB signatures but signs slowly (hundreds of milliseconds
natively, over a second in JavaScript). `slh128f` signs in tens of
milliseconds but makes 17 KB signatures. Users choose; both rest only on
SHA-256. Batched signatures are planned to cut the per-event cost of either
(see open questions).

### Checkpoints instead of trusting timestamps

A stolen signing key can sign posts with any date. Nothing in a post can tell
the owner's old posts from a thief's backdated ones, so a rotation that marks
the old key compromised can list the events the owner really made. The list is
a plain sorted blob on Blossom, not a Merkle tree, because a verifier needs it
only after a compromise, and ten thousand ids are 320 KB.

### Full-length hashes

did:plc truncates its identifiers to 120 bits, which Grover's algorithm would
cut to 60. Ankh's identities and ids are full 256-bit SHA-256 digests. SHA-256
rather than SHA-3 or BLAKE3 because it's everywhere, and already what Nostr and
Blossom use.

### Nostr's shape, with names for kinds

Most of what makes Nostr useful is
its kinds and NIPs. Ankh keeps the event shape, tags, filters and message
names, and the meaning NIPs give each kind, but kinds are names
([nips#511](https://github.com/nostr-protocol/nips/issues/511)). Numbers
needed a registry to avoid collisions, and hid meaning in number ranges. Core
names are short; anyone can define more under a domain they own, so no
registry is needed at all ([nips#162](https://github.com/nostr-protocol/nips/issues/162)).
A name costs a few bytes more than a number, which is nothing next to an
8 KB signature.

### Every event is addressable

Nostr has four storage rules chosen by kind
number: regular, replaceable, addressable and ephemeral. Ankh has one: every
event lives at an address (author, kind, slot), and a new version replaces the
old. That gives editing for every kind ([nips#646](https://github.com/nostr-protocol/nips/issues/646)),
makes follows and reactions impossible to duplicate when their slot is the
target, and lets relays store any kind correctly without knowing what it is.
AT Protocol works the same way: every record has a key within its collection
and can be updated. Ephemeral events became a short `expires`, which is
signed, so nobody can store them permanently.

### Compare-and-swap instead of last write wins

On Nostr, a client that
publishes a replaceable event before it has synced overwrites what it hadn't
seen, which is how people lose all their follows
([nips#349](https://github.com/nostr-protocol/nips/pull/349),
[nips#1179](https://github.com/nostr-protocol/nips/issues/1179)). In Ankh a
version names the version it replaces, and a relay refuses it unless that is
the current head, saying what the head is. The client merges and tries again.
Nothing is lost silently, and old versions are ordinary events, which gives
edit history and rollback ([nips#1731](https://github.com/nostr-protocol/nips/issues/1731)).

### Slots are required

If a missing slot meant `""`, a client that forgot the
slot on a post would aim it at the author's single default address. Requiring
the member means `""` is just a value, chosen on purpose.

### Kind definitions decide the rest

Whether a kind can sensibly be edited,
what its slot holds, and whether references to it pin a version are left to
each kind's definition. The protocol only gives the means. Deletion is the
exception, because relays act on it.

### JCS for canonical form

Nostr hashes a fixed array of fields. Ankh has
several object types with optional members, so it uses a general
canonicalization standard, RFC 8785, which has implementations in most
languages.

### Milliseconds, keeping the name `created_at`

Nostr's second precision
puts a quick reply before its parent and makes paging by `until` skip events
from the same second ([nips#759](https://github.com/nostr-protocol/nips/issues/759)).
Ankh keeps the field name so ported code finds it; the cost is that code
which still assumes seconds produces dates in 1970, which is easy to spot
and which [01 §7](../spec/01-encoding.md#7-timestamps) asks software to warn
about.

### No elliptic curves anywhere, not even hybrid

Hybrids make sense when
the new algorithm is the risk. Here the old one is the known risk.

## Sizes

| Object | Approximate size (JSON) |
| --- | --- |
| Event signed with `slh128s` (short note) | 10.9 KB |
| Event signed with `slh128f` | 23.2 KB |
| Rotation (`slh256s`) | 40 KB |
| A Nostr note, for comparison | 0.5 KB |

These are measured from the [test vectors](../ref/vectors/). Almost all of it
is the signature. Batched signatures (see open questions) would let many
events share one, leaving each with a few hundred bytes of hash path, still
resting only on SHA-256.

## Compared with prior work

| | Nostr | did:plc | KERI | [NIPs #2566](https://github.com/nostr-protocol/nips/pull/2566) | Ankh |
| --- | --- | --- | --- | --- | --- |
| Identity | public key | truncated hash of genesis | hash of inception | SHA-256 hash | SHA-256 hash |
| Rotation | impossible | rotation keys, recovery window | pre-rotation | pre-rotation of an SLH-DSA root | pre-rotation |
| Everyday signatures | Schnorr | P-256, secp256k1 | algorithm-agile | Schnorr or ML-DSA | SLH-DSA |
| Rests on | elliptic curves | elliptic curves, one server | the chosen algorithms, witnesses | SHA-256 for identity, lattices or curves for posts | **SHA-256 only** (ML-KEM for encryption) |
| Identity document to fetch | none | yes, from the directory | yes, the key log | yes, a key-state event | none, unless rotated |
| Content protocol | yes | separate (AT Protocol) | none | Nostr | Nostr-shaped |

## Open questions

1. **The cutoff height** for Nostr migration ([08 §5](../spec/08-nostr-migration.md#5-the-cutoff)).
   The most urgent decision in this document.
2. **Batched signatures.** One SLH-DSA signature over a Merkle root of many
   events, with each event carrying its path, would cut the per-event cost from
   about 8 KB to a few hundred bytes. The next big piece of design.
3. **Encryption.** ML-KEM is a lattice scheme, the one non-hash assumption left.
   Alternatives include a hybrid with HQC, or HQC alone, once standardized.
4. **Moving between Ankh identities**, for owners of disputed or abandoned
   identities.
5. **Deniable direct messages.** Letters are signed, so recipients can prove
   who wrote them. A deniable design might sign letters with a key shared
   only within the conversation.
6. **MLS for groups:** the cipher suite and event kinds.
7. **Signing for apps** that shouldn't hold the user's key, like NIP-46 does
   for Nostr: remote signers, or short-lived session keys.
8. **Blossom authorization** uses Nostr-signed events and needs an Ankh
   equivalent, which checkpoint blobs depend on.
9. **Kind names.** Who maintains the list of core names, and registering the
   Nostr migration claim's kind `1776` on Nostr.
10. **Structured references.** References are positional tags for now
    (`["a", author, kind, slot, version]`); a typed form may replace them along
    with the rest of the tag format.
11. **How ids are made.** Ids hash RFC 8785 canonical JSON. A Nostr-style array
    or a length-prefixed binary layout would leave fewer edge cases between
    languages; to be decided with the wire format.

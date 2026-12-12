# Rationale

Why Ankh is built the way it is, how it compares with what came before, and
what's still open.

## The lesson from Nostr

Nostr made the public key the identity because it is the simplest thing that
works without servers: nothing to register, nothing to look up. The price is
that the identity lives exactly as long as the algorithm. secp256k1 lasted
long enough for Nostr to grow, and its fall now takes every account with it.

Ankh keeps Nostr's simplicity where it can: the identity is still a public
key, with nothing to register. What changes is that the identity is a key that
does nothing but issue other keys, and it rests on SHA-256 alone.

## Choices

### The root rests on SHA-256

Any signature algorithm might turn out to have a weakness. Elliptic curves did;
lattices, the basis of ML-DSA and Falcon, are much younger, and their
underlying problems have already been weakened in published work. SHA-256 has
withstood about 25 years of attack, secures Bitcoin, and loses only half its
bits to quantum computers (Grover's algorithm), not all of them (Shor's).

The root key is the one key that can never change, so it is SLH-DSA
([FIPS 205](https://csrc.nist.gov/pubs/fips/205/final)), which is built from
nothing but hashes: one-time signatures under a tree of hashes. As long as
SHA-256 holds, nobody can issue keys for an identity but its owner. A break of
the algorithm the signing keys use would let someone forge events until the
root revokes those keys and issues keys of another algorithm, but it couldn't
take an identity.

Encryption is the exception: there is no hash-based way to agree on a key, so
it uses ML-KEM ([06](../spec/06-encryption.md)).

The [NIPs discussion](https://github.com/nostr-protocol/nips/pull/2566) about
post-quantum Nostr reached a similar split, an SLH-DSA root and faster lattice
keys for everyday signing, with a SHA-256 identity hash and pre-committed
rotation of the root. In Ankh the root key itself is the identity.

### Key events, no identity document

An event carries the 32-byte digest of the key that signed it, not the key.
The 897-byte Falcon key, and the root's 7.9 KB signature over it, are in the
key event ([03](../spec/03-keys.md)), which a verifier fetches once per key and
caches. There is no log to fetch, no directory and no witnesses.

### Identities and keys are `did:key`

An identity is a public key, which is exactly what a
[`did:key`](https://w3c-ccg.github.io/did-key-spec/) is: a DID that holds a
key and needs nothing looked up. Writing identities, and every other key, as
`did:key` ([01 §5](../spec/01-encoding.md#5-keys-and-key-digests)) puts the
key's type in the key, as a [multicodec](https://github.com/multiformats/multicodec)
code, so a later version of Ankh can add another type of root key, such as
SLH-DSA with other parameters, without any existing identity changing form or
two types being confused. It also makes Ankh's identities and keys readable
by DID and Verifiable Credential tools, and the codes come from a registry
that already lists SLH-DSA, ML-DSA and ML-KEM.

DID methods that resolve through a server, such as did:plc and did:web, would
make identities depend on that server and bring back the identity document
Ankh avoids; relays would have to resolve them to check anything. Only
`did:key` is allowed.

A `did:key` resolves to a document made from the key alone, naming the root
as the identity's only key. Ankh's delegation to signing keys is in key
events, which that document can't express, so Ankh doesn't use it. If DID
tools need a document listing an identity's current signing keys and relays,
one can be built from its key events as a view of the same DID. It mustn't be
a second DID for the same identity: identities compare as strings, which
joins rely on.

### One root, many signing keys

Thresholds, multiple roots and witnesses all serve recovery. Each adds rules,
size and things to fetch. Ankh accepts what Nostr already accepts: whoever
holds the root controls the identity, and losing it is final. Signing keys,
on the other hand, are cheap: each device can have its own, and losing a
device means revoking one key, not losing the identity.

### The root uses SLH-DSA-SHA2-128s

The root can't be replaced, so its parameter set is permanent for each
identity. SLH-DSA-SHA2-128s has 32-byte keys, the size of a Nostr key (56
characters as a `did:key`), and makes key events of about 12 KB.
SLH-DSA-SHA2-256s would make 64-byte keys and key events of about 40 KB,
which every reader fetches for every new key they see.

### FN-DSA for signing keys

Every event carries a signature, so its size is what users feel. Falcon makes
666-byte signatures and verifies in well under a millisecond; ML-DSA's
smallest are 2,420 bytes, and SLH-DSA's 7.9 KB.

Ankh signs with FN-DSA, the standard NIST is making from Falcon, rather than
Falcon as submitted to NIST's third round. Every event ever signed with an
algorithm has to stay checkable, so whatever Ankh launches with, every client
verifies forever, and that should be the standard, not a variant that's
about to be replaced. FIPS 206 hasn't been published yet, so the draft uses
round 3 Falcon as a placeholder ([01 §4](../spec/01-encoding.md#4-algorithms)),
and Ankh waits for FIPS 206 before launching. If it's late, the fallback is
ML-DSA-44, which is final but whose signatures are 1,754 bytes larger, about
2.3 KB more on every event in JSON.

### Revocation instead of trusting timestamps

A stolen signing key can sign posts with any date, so nothing in a post can
tell the owner's old posts from a thief's backdated ones. Ankh doesn't try:
clients warn about everything signed with a key revoked as compromised, and
relays refuse new events from revoked keys by when they arrive, not by the
date they claim. Revoking is a new version of a key event, not a deletion, so
it can't be withdrawn or lost.

### Full-length hashes

did:plc truncates its identifiers to 120 bits, which Grover's algorithm would
cut to 60. Ankh's identities and ids are full 256-bit SHA-256 digests. SHA-256
rather than SHA-3 or BLAKE3 because it's everywhere, and already what Nostr and
Blossom use.

### Nostr's shape, with names for kinds

Most of what makes Nostr useful is
its kinds and NIPs. Ankh keeps signed JSON events, the message names, and the
meaning NIPs give each kind, but kinds are names
([nips#511](https://github.com/nostr-protocol/nips/issues/511)). Numbers
needed a registry to avoid collisions, and hid meaning in number ranges. Core
names are short; anyone can define more under a domain they own, written
reversed (`pub.ditto.zap-split`), as Java packages and AT Protocol's NSIDs
are, so no registry is needed at all ([nips#162](https://github.com/nostr-protocol/nips/issues/162)).
A name costs a few bytes more than a number, which is little next to a
666-byte signature.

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

### Addresses are `ankh://` URIs

An address needs to be one string, to put in a body, a slot or a link, and
to compare. `<author>:<kind>:<slot>` worked while identities were hex, but a
`did:key` has colons of its own. An `ankh://` URI, like AT Protocol's
`at://`, splits on `/`, which neither identities nor kinds contain, and
percent-encodes the slot, which may contain anything. The encoding is fixed
to one form ([01 §8](../spec/01-encoding.md#8-uris)), so that equal addresses
are equal strings, as joins need.

Event ids stay bare hashes, not URIs. An id is self-verifying and needs no
address to look up, and putting the address in it would repeat members the
event already signs. A reference that pins a version names the address and
the id in two fields ([04 §6.3](../spec/04-events.md#63-references-to-events)),
as AT Protocol's strong references pair a URI with a CID.

### Slots are required

If a missing slot meant `""`, a client that forgot the
slot on a post would aim it at the author's single default address. Requiring
the member means `""` is just a value, chosen on purpose.

### Kind definitions decide the rest

Whether a kind can sensibly be edited,
what its slot holds, and whether references to it pin a version are left to
each kind's definition. The protocol only gives the means. Deletion is the
exception, because relays act on it.

### A body object instead of tags and content

Nostr's tags are arrays of strings whose meaning depends on their position, and
anything structured ends up either spread over several tags (`imeta`, zap
splits) or as JSON inside `content`, where relays can't see it. Ankh replaces
tags and content with one JSON object, the body
([04 §1.1](../spec/04-events.md#11-the-body)). Nested data is natural, every
field has a name, and the same dotted path names a field in the event, in a
query and in an index.

What keeps the body from becoming ActivityPub's free-for-all is the fixed
header around it and a few rules: one type per path, no `null`, no floats, no
JSON-LD, and references written exactly as the header writes identities and
ids ([04 §1.2](../spec/04-events.md#12-references)), so values compare across
events with no conversion. A one-per-target event such as a follow names its
target in the slot and needs no body at all.

### MongoDB-style queries

Nostr's filters can't express "both of these topics", "a range of prices" or
"not from these people", and every new need became a new single-letter tag.
Ankh's queries use MongoDB's filter syntax
([05 §2.2](../spec/05-relays.md#22-queries)), which most developers already
know, over the event's members and the body's paths. MongoDB's aggregation
pipeline is left out: its results aren't signed events, its cost can't be
bounded, and it can't be kept live for a subscription.

From Firestore comes the rule that makes it safe to expose to strangers: a
relay answers only what its indexes can serve, refuses the rest at once and
says why, and never scans everything it holds
([05 §2.4](../spec/05-relays.md#24-what-relays-index)).

### Joins

A home feed on Nostr means fetching a follow list and sending it back as a
filter of thousands of authors. Ankh's queries can say "authors my follow
events name" themselves ([05 §2.3](../spec/05-relays.md#23-joins)), and the
same operator covers mutes, notifications and moderation: a publication's
allow list, or the reports of moderators it trusts, are just events a query
can depend on. MongoDB has no such operator outside its pipeline, so this one
is Ankh's own, with limits each relay sets and advertises. A subquery that's
too large is refused, never truncated, so a feed never silently loses people.

### Relays choose what to index

Client developers want every field indexed; relay developers need limits.
Not indexing a field is like not keeping an event, which relays already may
do, so Ankh lets relays index what they choose, beyond the header and
references, and say what they left out. How authors or kind definitions
could ask for particular indexes, such as full text or ranges on a field, is
an [open question](#open-questions).

### JCS for canonical form

Nostr hashes a fixed array of fields. Ankh's events have optional members and
a free-form body, so it uses a general canonicalization standard, RFC 8785,
which has implementations in most languages.

### Timestamps: `published` and `updated`, in ISO 8601

Nostr's second precision puts a quick reply before its parent and makes
paging skip events from the same second
([nips#759](https://github.com/nostr-protocol/nips/issues/759)), and it has
one timestamp, so an edited post either keeps its old date or jumps to the
top of feeds. Ankh events carry two: `published`, the same in every version,
which places an address in a feed, and `updated`, when this version was
made.

They're ISO 8601 strings with milliseconds, in one fixed form
([01 §7](../spec/01-encoding.md#7-timestamps)): readable in raw JSON, unable
to be mistaken for seconds, and, because every timestamp has the same shape,
comparable as plain strings, which is what queries and indexes need. It's
the form JavaScript's `toISOString()` produces.

### Hex for hashes, DIDs for keys, base64url for payloads

Event ids and key digests are hex: it sorts in byte order (which matters for
tie-breaks and indexes), has one case, and is copied whole by a double click.
Keys, identities included, are `did:key`, which requires base58btc. Signatures
and ciphertexts are base64url, which is a third smaller than hex; on a
666-byte signature hex would add about 450 bytes to every event. A binary wire
format would make the question moot.

## Sizes

| Object | Approximate size (JSON) |
| --- | --- |
| A short note, signed with Falcon-512 | 1.3 KB |
| A key event, signed by the root | 12 KB, fetched once per key |
| A Nostr note, for comparison | 0.5 KB |

These are measured from the [test vectors](../ref/vectors/). Most of each is
the signature.

## Compared with prior work

| | Nostr | did:plc | KERI | [NIPs #2566](https://github.com/nostr-protocol/nips/pull/2566) | Ankh |
| --- | --- | --- | --- | --- | --- |
| Identity | public key | truncated hash of genesis | hash of inception | SHA-256 hash | SLH-DSA root key, as a `did:key` |
| Changing keys | impossible | rotation keys, recovery window | pre-rotation | pre-rotation of an SLH-DSA root | the root issues and revokes signing keys |
| Everyday signatures | Schnorr | P-256, secp256k1 | algorithm-agile | Schnorr or ML-DSA | FN-DSA-512 (Falcon-512 in the draft) |
| Rests on | elliptic curves | elliptic curves, one server | the chosen algorithms, witnesses | SHA-256 for identity, lattices or curves for posts | SHA-256 for identity, lattices for posts (ML-KEM for encryption) |
| Identity document to fetch | none | yes, from the directory | yes, the key log | yes, a key-state event | none; one key event per signing key |
| Content protocol | yes | separate (AT Protocol) | none | Nostr | Nostr-shaped |

## Open questions

1. **Encryption.** ML-KEM is a lattice scheme, like Falcon.
   Alternatives include a hybrid with HQC, or HQC alone, once standardized.
2. **Moving between Ankh identities**, for owners who lost their root key or
   abandoned an identity.
3. **Deniable direct messages.** Letters are signed, so recipients can prove
   who wrote them. A deniable design might sign letters with a key shared
   only within the conversation.
4. **MLS for groups:** the cipher suite and event kinds.
5. **Signing for apps** that shouldn't hold the user's key, like NIP-46 does
   for Nostr: remote signers, or short-lived session keys.
6. **Blossom authorization** uses Nostr-signed events and needs an Ankh
   equivalent.
7. **Kind names.** Who maintains the list of core names.
8. **Index hints.** Who says which body fields relays should index, and how
   (exact values, ranges, full text, prefixes): each event, kind definitions,
   or clients asking a relay for an index, as Firestore lets developers do.
   Until then relays choose ([05 §2.4](../spec/05-relays.md#24-what-relays-index)).
9. **How ids are made.** Ids hash RFC 8785 canonical JSON. A Nostr-style array
   or a length-prefixed binary layout would leave fewer edge cases between
   languages; to be decided with the wire format.

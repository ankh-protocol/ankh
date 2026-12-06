# Rationale

Why Ankh is built the way it is, how it compares with what came before, and
what's still open.

## The lesson from Nostr

Nostr made the public key the identity because it is the simplest thing that
works without servers: nothing to register, nothing to look up. The price is
that the identity lives exactly as long as the algorithm. secp256k1 lasted
long enough for Nostr to grow, and its fall now takes every account with it.

Ankh keeps Nostr's simplicity where it can, and adds exactly one layer: a small
self-certifying log that says which keys speak for an identity. The identity
is a hash, so it lives as long as SHA-256, and every algorithm under it can be
replaced.

## Choices

**SHA-256 everywhere, full length.** Hashes are the part of cryptography a
quantum computer only dents: Grover's algorithm halves the bits of preimage
security, leaving SHA-256 with about 128. did:plc truncates its identifiers to
120 bits, which Grover would cut to 60; Ankh doesn't truncate. SHA-256 rather
than SHA-3 or BLAKE3 because it's everywhere, and already what Nostr and
Blossom use.

**SLH-DSA for controller keys.** Controller keys guard the identity and sign
rarely, so they can be slow and large in exchange for the most conservative
assumptions available. SLH-DSA's security rests only on its hash function. The
`128s` parameter set has 32-byte public keys and 7,856-byte signatures, and
signs in about 1.4 seconds in JavaScript (3 ms to verify). Pre-rotation adds a
second layer: even if SLH-DSA itself fell, an attacker would still need
SHA-256 preimages to rotate.

**ML-DSA for devices.** Posts are signed often and verified by everyone, so
they need speed: ML-DSA-44 signs in about 11 ms and verifies in 2 ms in
JavaScript. Its lattice assumptions are newer than hash-based ones, but a
break would cost only device keys, which the controller keys can replace.

**Pre-rotation instead of recovery keys.** did:plc has a recovery key that can
override the rotation key for 72 hours. KERI's pre-rotation is stronger: the
next keys' public halves aren't published at all, so nothing can attack them
until they're used. Ankh uses pre-rotation and keeps a 72-hour window for
undoing what stolen *current* keys did.

**Witnesses instead of a directory.** Self-certifying logs solve everything
except forks. did:plc solves forks with one server; KERI with witnesses chosen
by each identity. Ankh follows KERI, but simplified: witnesses are relays
identified by a key, with no KEL of their own, and the rules for them fit on a
page. Users choose their own; the default is their own relays.

**Device keys sign posts, not controller keys.** Each device has its own key,
so losing a phone means revoking one key. Polycentric showed this works for
social media. Ankh records devices in the KEL, so every verifier agrees which
devices are authorized.

**Checkpoints instead of trusting timestamps.** A stolen device key can sign
posts with any date. Nothing in a post can distinguish the owner's old posts
from a thief's backdated ones, so Ankh lets the controller vouch for a set of
event ids. The blob is a plain sorted list on Blossom, not a Merkle tree,
because a verifier needs it only when a device is compromised, and a list of
ten thousand ids is 320 KB.

**No batch signing.** A Merkle-batch scheme (sign one root, attach a path to
each event) saves signing time but not space: every event still needs the root
signature to be verifiable on its own. The real fix for size is FN-DSA, whose
signatures are a quarter of ML-DSA-44's, once FIPS 206 is final.

**Nostr's shape, with names for kinds.** Most of what makes Nostr useful is
its kinds and NIPs. Ankh keeps the event shape, tags, filters and message
names, and the meaning NIPs give each kind, but kinds are names
([nips#511](https://github.com/nostr-protocol/nips/issues/511)). Numbers
needed a registry to avoid collisions, and hid meaning in number ranges. Core
names are short; anyone can define more under a domain they own, so no
registry is needed at all ([nips#162](https://github.com/nostr-protocol/nips/issues/162)).
A name costs a few bytes more than a number, which is nothing next to a
2.4 KB signature.

**Every event is addressable.** Nostr has four storage rules chosen by kind
number: regular, replaceable, addressable and ephemeral. Ankh has one: every
event lives at an address (author, kind, slot), and a new version replaces the
old. That gives editing for every kind ([nips#646](https://github.com/nostr-protocol/nips/issues/646)),
makes follows and reactions impossible to duplicate when their slot is the
target, and lets relays store any kind correctly without knowing what it is.
AT Protocol works the same way: every record has a key within its collection
and can be updated. Ephemeral events became a short `expires`, which is
signed, so nobody can store them permanently.

**Compare-and-swap instead of last write wins.** On Nostr, a client that
publishes a replaceable event before it has synced overwrites what it hadn't
seen, which is how people lose all their follows
([nips#349](https://github.com/nostr-protocol/nips/pull/349),
[nips#1179](https://github.com/nostr-protocol/nips/issues/1179)). In Ankh a
version names the version it replaces, and a relay refuses it unless that is
the current head, saying what the head is. The client merges and tries again.
Nothing is lost silently, and old versions are ordinary events, which gives
edit history and rollback ([nips#1731](https://github.com/nostr-protocol/nips/issues/1731)).

**Slots are required.** If a missing slot meant `""`, a client that forgot the
slot on a post would aim it at the author's single default address. Requiring
the member means `""` is just a value, chosen on purpose.

**Kind definitions decide the rest.** Whether a kind can sensibly be edited,
what its slot holds, and whether references to it pin a version are left to
each kind's definition. The protocol only gives the means. Deletion is the
exception, because relays act on it.

**JCS for canonical form.** Nostr hashes a fixed array of fields. Ankh has
several object types with optional members, so it uses a general
canonicalization standard, RFC 8785, which has implementations in most
languages.

**Milliseconds, keeping the name `created_at`.** Nostr's second precision
puts a quick reply before its parent and makes paging by `until` skip events
from the same second ([nips#759](https://github.com/nostr-protocol/nips/issues/759)).
Ankh keeps the field name so ported code finds it; the cost is that code
which still assumes seconds produces dates in 1970, which is easy to spot
and which [01 §7](../spec/01-encoding.md#7-timestamps) asks software to warn
about.

**No elliptic curves anywhere, not even hybrid.** Hybrids make sense when
the new algorithm is the risk. Here the old one is the known risk.

## Sizes

| Object | Approximate size |
| --- | --- |
| Event (ML-DSA-44, short note) | 3.7 KB (a Nostr note is about 0.5 KB) |
| `icp` (3 controller keys, 2 signatures, 3 witnesses, 1 device) | 29 KB |
| `rot` (2 signatures, 3 witnesses) | 27 KB |
| `dev` adding one device (2 signatures) | 23 KB |
| `ixn` or `dev` removing a device (2 signatures) | 21 KB |
| Receipt (ML-DSA-44) | 3.5 KB |

These are measured from the [test vectors](../ref/vectors/).

A KEL is typically a handful of events, so 100–300 KB with receipts. A relay
holding a million identities' KELs needs a few hundred gigabytes, about what
the events themselves would need. Events are about seven times bigger than
Nostr's, which matters for relays' bandwidth and storage, and for mobile data.
FN-DSA would bring them to about 1.5 KB.

## Compared with prior work

| | Nostr | did:plc | KERI | Ankh |
| --- | --- | --- | --- | --- |
| Identity | public key | truncated hash of genesis | hash of inception | hash of inception |
| Rotation | impossible | rotation keys, recovery window | pre-rotation | pre-rotation, recovery window |
| Who orders key changes | nobody | one directory server | witnesses chosen per identity | witnesses chosen per identity |
| Devices | share one key | — | delegated identifiers | device keys in the KEL |
| Post-quantum | no | no (P-256, secp256k1) | algorithm-agile | yes, from the start |
| Content protocol | yes | separate (AT Protocol) | none | Nostr-shaped |

## Open questions

1. **The cutoff height** for Nostr migration ([08 §5](../spec/08-nostr-migration.md#5-the-cutoff)).
   The most urgent decision in this document.
2. **Moving between Ankh identities**, for owners of disputed identities.
3. **Deniable direct messages.** Letters are signed, so recipients can prove
   who wrote them. A deniable design might sign letters with a key shared
   only within the conversation.
4. **MLS for groups:** the cipher suite and event kinds.
5. **Remote and hardware signing** for controller keys, like NIP-46 does for
   Nostr keys.
6. **Relay lists.** NIP-65 should carry over as kind `relays`, but KEL lookup
   might deserve its own list of where an identity's KEL lives.
7. **Witness costs.** Witnessing is cheap, but a witness has to keep everything
   it signed. Spam limits, and whether witnesses are paid, aren't specified.
8. **Blossom authorization** uses Nostr-signed events and needs an Ankh
   equivalent, which checkpoint blobs depend on.
9. **The recovery window.** 72 hours copies did:plc. Longer gives owners more
   time; shorter limits how much can be rewritten.
10. **Kind names.** Who maintains the list of core names, and registering the
    Nostr migration claim's kind `1776` on Nostr.
11. **Structured references.** References are positional tags for now
    (`["a", author, kind, slot, version]`); a typed form may replace them along
    with the rest of the tag format.

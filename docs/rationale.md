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
does nothing but issue other keys, and it rests on SHA-256 alone. Hence the
name, if you like: **A** **N**ew **K**ey **H**ierarchy. The rest of what it
means is in [Symbolism](symbolism.md).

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
the algorithm the signing keys use would let someone forge records until the
root revokes those keys and issues keys of another algorithm, but it couldn't
take an identity.

Encryption is the exception: there is no hash-based way to agree on a key, so
it uses ML-KEM ([06](../spec/06-encryption.md)).

The [NIPs discussion](https://github.com/nostr-protocol/nips/pull/2566) about
post-quantum Nostr reached a similar split, an SLH-DSA root and faster lattice
keys for everyday signing, with a SHA-256 identity hash and pre-committed
rotation of the root. In Ankh the root key itself is the identity.

### Key records, no identity document

A record carries the key CID of the key that signed it, 36 bytes, not the key.
The 897-byte Falcon key, and the root's 7.9 KB signature over it, are in the
key record ([03](../spec/03-keys.md)), which a verifier fetches once per key and
caches. There is no log to fetch, no directory and no witnesses.

### Identities are DIDs

An identity is a public key, which is exactly what a
[`did:key`](https://w3c-ccg.github.io/did-key-spec/) is: a DID that holds a
key and needs nothing looked up. Writing identities, and every other key, as
`did:key` ([01 §5](../spec/01-encoding.md#5-keys-and-key-cids)) puts the
key's type in the key, as a [multicodec](https://github.com/multiformats/multicodec)
code, so a later version of Ankh can add another type of root key, such as
SLH-DSA with other parameters, without any existing identity changing form or
two types being confused. It also makes Ankh's identities and keys readable
by DID and Verifiable Credential tools, and the codes come from a registry
that already lists SLH-DSA, ML-DSA and ML-KEM.

Identities are DIDs, not bare keys, so that a later version of Ankh could
admit another DID method without changing the form of any identity or record.
A key record names the root that signed it in `key`, apart from the `author`
([03 §1](../spec/03-keys.md#1-the-key-record)); for a `did:key` the two are
the same string. This draft supports only `did:key`, and reads any other
method's identity as a value it can show and compare but not check records
by ([02 §1](../spec/02-identity.md#1-the-identity),
[Unsupported, not invalid](#unsupported-not-invalid)).

A `did:key` resolves to a document made from the key alone, naming the root
as the identity's only key. Ankh's delegation to signing keys is in key
records, which that document can't express, so Ankh doesn't use it. If DID
tools need a document listing an identity's current signing keys and relays,
one can be built from its key records as a view of the same DID. It mustn't be
a second DID for the same identity: identities compare as strings, which
joins rely on.

### Identities never move

A new type of root key is for new identities. If a root algorithm, or
SHA-256 itself, is ever broken, the identities resting on it are broken, and
their owners make new ones of a type that isn't. Ankh doesn't move identities
from one root to another: a move signed after a break proves nothing, since a
forger can sign one too, and a move prepared before a break can be forged
after it with any date. What survives is the protocol: clients and relays add
the new type, and nobody has to start a new network.

### Coming from Nostr by attestation

Nobody's Nostr account survives the fall of secp256k1, but its followers can
come with it. A Nostr key signs an event naming the Ankh identity its owner
moved to ([02 §6](../spec/02-identity.md#6-coming-from-nostr)), and clients
take it at face value. It needs nothing but Nostr as it is: a regular event
that any Nostr client can sign and any relay can store.

**Face value, because breaks are targeted first.** A curve that falls the way
SHA-1 did falls to whoever can afford the computation, one key at a time,
long before anyone can forge every key. An attacker spending that on a key
gets one account, and most keys will never be anyone's target, so an
attestation from most keys is what it looks like. No timestamping, no proof
that it was made before the break: those would cost every user a step to
protect against an attack few of them face, and a forger with a key can
still make an attestation that looks old.

**Conflicts, rather than trusting the first or the last.** A key that has
been taken can name an identity of the thief's. If its owner attested first,
the two attestations conflict, and clients show both rather than choosing.
Taking the first would make a thief's backdated event win; taking the last
would make every key's followers the thief's to redirect. Showing the
conflict loses one key's followers to a choice the followers make, and only
for keys someone took the trouble to break. That is why an attestation is a
regular event, which relays keep every one of, and why a deletion doesn't
withdraw it: a replaceable event, or one that could be deleted, would let a
thief erase the owner's.

**On Nostr, not Ankh.** The Nostr key is what vouches, so the event is
Nostr's, signed and checked as Nostr's are. A link the other way, from an
identity's profile to the Nostr keys it was, would let Ankh clients show an
identity's history, but a Nostr key pointing to an identity that doesn't
point back would still move only that key's own followers, so it isn't
needed for the move.

### CIDs name their hash function

Record ids and key CIDs are CIDs around a multihash
([01 §2](../spec/01-encoding.md#2-hashing)), which names the function that made
them, from the same registry `did:key` uses. Every signature covers an id, so
a break of SHA-256 would let content be swapped under existing signatures
whatever the root algorithm. Naming the function lets a later version add
another and stop accepting SHA-256 for new records without changing the form
of ids or references, as a new type of key does for identities. For SHA-256 it
costs two bytes in each CID.

### CIDs, not digests

Ankh called these digests, and the type that holds one `digest`. But a
digest reads as a SHA-256 in hex, as Blossom writes a file's hash, and
someone filling a `digest` field would write that. A CID says what it is: a hash
that names what it hashed and with which function, which IPFS tools read
([01 §2](../spec/01-encoding.md#2-hashing)). "Hash" would be no better, as
it too reads as hex.

Ankh writes CIDs in only one form, lowercase base32 CIDv1, as IPFS writes
them, and supports only `raw`
with SHA-256, so a `zb2rh…` or `Qm…` CID of the same bytes is
refused, and one of another codec or hash function is a value that names
what this version can't check. That is a
narrower `cid` than IPFS's, as Ankh's `did:key` is narrower than the method,
allowing only the algorithms of [01 §4](../spec/01-encoding.md#4-algorithms):
a familiar name with one allowed form, which 01 states, rather than a name of
Ankh's own that people have to learn.

### One root, many signing keys

Thresholds, multiple roots and witnesses all serve recovery. Each adds rules,
size and things to fetch. Ankh accepts what Nostr already accepts: whoever
holds the root controls the identity, and losing it is final. Signing keys,
on the other hand, are cheap: each device can have its own, and losing a
device means revoking one key, not losing the identity.

### Keys for apps

A signer ([08](../spec/08-signers.md)) lets an app sign without holding the
user's keys, but the app asks it for every record, and a permission that
signs without asking still sends each one through the signer. A chess app
that posts every move, or a bot, wants a key of its own, and no key of an
identity should be able to do everything the identity can. So the root can
limit a key with `allow` ([03 §1.1](../spec/03-keys.md#11-limited-keys)),
filters one of which every record the key signs must match. The app signs on
its own, and relays and readers check the limits against the key record they
already fetch to check its signature: nothing else to look up, and an app
that oversteps its key is refused everywhere, not just by a well-behaved
client.

**Filters, not a language of their own.** The limits are written as queries'
`where` is ([05 §2.2](../spec/05-relays.md#22-queries)), less what needs a
relay's indexes or other records, so whoever writes a query can write a
limit, and every implementation already has the code. A body's member names
can't start with `$` or contain `.`, which a filter needs, so `filter` is a
type of its own ([04 §5.3](../spec/04-records.md#53-types)) whose contents are
exempt: no query reaches inside it, so its names can't be mistaken for paths.
The same type can hold other rules on records later, such as who may read
them. A body is at most 8 levels deep, and an `allow` that says "tagged
chess, and nothing but chess or go" uses all eight, so `allow` is a list of
filters, any of which may match, rather than one filter with `$or`, which
would need a ninth.

**The limits are part of the key's address.** A key record's slot is the
CID of its `allow` and its key, so every version has the same limits and
no verifier can see a different set from another. Otherwise the root could
sign two versions with different limits, and a relay that had seen only the
looser one would take what the stricter forbids. Changing what an app may do
takes a new key, which a revocation of the old one follows.

**Limits are public.** They are in a key record anyone can fetch, so they say
which apps a user runs and what each may do. A key record's `name` tells
much of that already.

### The root uses SLH-DSA-SHA2-128s

The root can't be replaced, so its parameter set is permanent for each
identity. SLH-DSA-SHA2-128s has 32-byte keys, the size of a Nostr key (55
characters as a `did:key`), and makes key records of about 12 KB.
SLH-DSA-SHA2-256s would make 64-byte keys and key records of about 40 KB,
which every reader fetches for every new key they see.

### Falcon-512 for signing keys

Every record carries a signature, so its size is what users feel. Falcon makes
666-byte signatures and verifies in well under a millisecond; ML-DSA's
smallest are 2,420 bytes, and SLH-DSA's 7.9 KB. ML-DSA-44 would add about
2.3 KB to every record in JSON, nearly tripling a short post.

Ankh signs with Falcon-512 as submitted to NIST's third round, not FN-DSA,
the standard NIST is making from it, because FIPS 206 hasn't been published,
not even as a draft, and Ankh can't wait for it. Round 3 Falcon is what is
deployed: Tidecoin has signed with it for years, and it is in liboqs, PQClean,
Bouncy Castle and `@noble/post-quantum`, which the reference implementation
uses. FN-DSA isn't expected to be compatible with it, so when FIPS 206 is out
it becomes another type of signing key, with a code of its own, which roots
issue beside Falcon-512 or instead of it, as the key hierarchy was built to
allow. Falcon-512 stays in [01 §4](../spec/01-encoding.md#4-algorithms), and
every client checks it for as long as records it signed are read.

Falcon's signing is harder to get right than its verifying: it samples
with floating-point arithmetic, and a signer that isn't constant-time can leak
its key through timing. That is a risk to the signing key alone, which the
root can revoke, and it falls on signers, few and replaceable, rather than on
every verifier.

### Revocation, and endorsing what a compromised key signed

A stolen signing key can sign posts with any date, so nothing in a post can
tell the owner's old posts from a thief's backdated ones. For a key revoked
as compromised, Ankh doesn't try: relays take, and clients show without a
warning, only what the root endorsed by id
([03 §5](../spec/03-keys.md#5-what-relays-and-clients-do)). Only the root
can say which records were the owner's, and the root is the one key a thief
of a device doesn't have.

A retired or expired key is different: nobody else is known to have it, so
its records are taken by the date they claim. Relays once judged them by when
they arrived instead, but then no relay could take a retired key's records
from another: a user moving relays, or relays copying each other, would lose
everything every old device signed. If a retired key turns out to have
leaked, the owner marks it compromised, and from then on only what the root
endorsed is taken. Revoking and endorsing are new versions of a key record,
not deletions, so they can't be withdrawn or lost.

### Full-length hashes

did:plc truncates its identifiers to 120 bits, which Grover's algorithm would
cut to 60. Ankh's ids and key CIDs are full 256-bit SHA-256 hashes, and
identities full public keys. SHA-256
rather than SHA-3 or BLAKE3 because it's everywhere, and already what Nostr and
Blossom use.

### Kinds are definitions, named by their hash

Most of what makes Nostr useful is its kinds and NIPs. Ankh keeps signed JSON
records and the meaning NIPs give each kind, but a kind is no longer a number
whose meaning lives in a document relays never read. It is the CID of a
**definition**: a schema that says what the body holds, which fields relays
index and how, whether records are regular or addressable, what the slot
holds and whether records may expire
([04 §5](../spec/04-records.md#5-kinds)). Relays serve definitions at
`/kinds/<kind>` and take them there
([below](#definitions-at-kinds-not-in-records)), and refuse records of kinds
they have no definition for.

That solves several problems at once:

- **No registry, and no collisions.** Numbers needed a registry, and hid
  meaning in their ranges ([nips#511](https://github.com/nostr-protocol/nips/issues/511),
  [nips#162](https://github.com/nostr-protocol/nips/issues/162)). Names
  needed a namespace; an earlier draft used reversed domains,
  `pub.ditto.zap-split`, which ties a kind to whoever holds a domain. A hash
  needs neither: anyone can define a kind, and two kinds collide only if
  they are the same definition.
- **Relays know what they store without knowing what it means.** A Nostr
  relay can't check a kind it doesn't know, and has to guess which fields to
  index. An Ankh relay checks every record against its definition and indexes
  what the definition says, for kinds written after the relay was.
- **Indexing is declared once.** An earlier draft had each record carry an
  `index` saying which of its fields relays index. Every record of a kind
  repeated the same declaration, and a client that copied it wrong made its
  own records hard to find. The definition says it once for every record of
  the kind ([below](#kind-definitions-say-how-records-are-indexed)).
- **A kind never changes under its records.** The id is the definition's
  hash, so a record's kind says exactly what it was checked against, and
  nobody, not even whoever published the definition, can change the rules
  for records already signed. A fix is a new kind. Apps that want both query
  both, and parse each strictly by its own definition; a definition that's
  been replaced says so in `kind-info` records, which can be edited
  ([04 §10.2](../spec/04-records.md#102-kind-information)).
- **The hash is of the definition, not a record that carries it.** So the
  core kinds need no author: this specification gives their definitions, and
  their ids follow. And a kind doesn't depend on any identity, record or
  key: a definition isn't signed, and whoever has it can give it to a relay,
  which checks it by hashing it. Had a kind been the id of the record that
  defines it, a definition signed with a key later revoked as compromised
  would be refused by relays, and every record of the kind, whoever wrote
  it, would go with it.

A definition holds only what relays check, plus a `name`, so that two kinds
with the same fields but different meanings, a like and a bookmark, say,
aren't one kind. Documentation, descriptions and which kind replaces which
are in `kind-info` records, where anyone can publish them and they can change.

What this costs: a kind is 59 characters instead of a number or a word, in
every record and in every address, though it compresses well since every record
of a kind repeats it; a relay has to be given a definition before it takes a
new kind, as it has to be given a key record before it takes a new key; and
people and code refer to kinds by constants in their libraries, as Nostr
developers already write `kinds.ShortTextNote`. Nothing stops two
definitions of the same idea: that's for conventions and the apps that
adopt them to settle, as it is on Nostr.

This is close to AT Protocol's Lexicons, which describe records and are
published in repositories, but AT Protocol names a Lexicon by a domain-based
NSID and resolves it through DNS, so a schema can change under its name.
Ceramic's ComposeDB names models by stream id, and its nodes index only the
models they choose, which Ankh's relays also may.

### Definitions at `/kinds/`, not in records

An earlier draft carried definitions in `def` records: addressable, each at
the slot of the kind it defined, so a definition was found with the query
that finds a key record, and an export was one stream of signed records. The
signature did nothing, since a definition's hash already shows it is the
kind's, whoever sent it, and it cost a good deal:

- A definition depended on keys. A copy signed with a key later revoked as
  compromised was refused, so relays were asked to keep copies by several
  authors.
- The same definition signed by two authors was a fork that never needed
  merging, and `def` had rules of its own: its slot was the CID of its
  body, it couldn't be edited or deleted, and it was never in a space. It
  was the only kind that needed `editable: false`, a flag that went with
  it.
- Clients shipped the key records of whoever signed their kinds'
  definitions, so that relays would take a schema.

A kind is a CID of its definition's canonical form
([01 §2](../spec/01-encoding.md#2-hashing)), so a definition has one URL on
a relay, named by its kind: `/kinds/<kind>`
([05 §6](../spec/05-relays.md#6-kinds)). The bytes are what the kind names,
so anyone checks them by hashing, wherever they came from; they never
change, so they're cached for good. A relay serves only what it has, and
fetches nothing to answer.

A relay takes a definition with `PUT` at the same URL. HTTP's `PUT` asks that
the resource at the URL take the state the body gives it
([RFC 9110 §9.3.4](https://www.rfc-editor.org/rfc/rfc9110#section-9.3.4)).
At a URL named by a hash, that state is fixed by the URL, so exactly one
body is acceptable, sending it twice changes nothing, and what is put is
what `GET` returns. `POST` would be the odd choice, since the client already
knows the URL.

**Not `/ipfs/`.** An earlier draft served definitions at `/ipfs/<kind>`, as an
IPFS [trustless gateway](https://specs.ipfs.tech/http-gateways/trustless-gateway/)
serves a block, so that IPFS tools would see an ordinary gateway. It bought
less than it seemed, and cost the protocol something:

- **What IPFS shares with Ankh is the CID, not the path.** A kind is the CID
  `ipfs add --cid-version=1` gives its definition, so a definition pinned on
  IPFS is at `/ipfs/<kind>` on every public gateway, whatever relays call
  their own endpoint, and a client checks it by hashing as it checks one
  from a relay.
- **No IPFS node would have fetched from a relay.** Nothing announces what a
  relay has to IPFS's routing, so the gateway's behaviour a relay had to
  copy, `?format=raw`, `application/vnd.ipld.raw`, `406` for CAR and paths
  under a CID, served almost no one.
- **`/ipfs/` didn't say what the bytes were.** A relay has to know, since it
  refuses an invalid definition and learns the kind of a valid one, and a
  CID names bytes, not what they are for. So a definition was put with a
  media type of its own, `application/vnd.ankh.kind+json`, to be registered
  with IANA, and the same bytes as `application/json` were refused with
  `415`. At `/kinds/` the path says it, and a definition is put as JSON like
  any other request body.
- **It kept room for other documents, and none came.** Files belong on
  Blossom servers, which name a file by the same SHA-256 a `raw` CID holds
  ([09 §3](../spec/09-conventions.md#3-media)), and a record by its id is a
  query ([05 §1.2](../spec/05-relays.md#12-endpoints)). Should Ankh ever need
  bytes by CID that aren't definitions, they can have a path of their own.
- **IPFS has no standard way to write to a gateway** in any case. Kubo's
  writable gateway took `POST` and `PUT` under `/ipfs/` until it was removed
  in v0.20 ([kubo#9743](https://github.com/ipfs/kubo/pull/9743)), and the
  design meant to replace it
  ([ipfs/specs#375](https://github.com/ipfs/specs/issues/375)) has had no
  implementation in four years.

A relay takes only definitions there, and isn't a store for files. Writes
anyone can make are abused, so a relay may take definitions only from
authenticated requests, as its own policy, and refuse kinds it doesn't want
to carry.

What this costs: definitions can't be found by a query. Kinds are found by
their `kind-info` records
([04 §10.2](../spec/04-records.md#102-kind-information)), which anyone can
publish, with titles and text to search, whereas a definition's `name` was
never unique anyway. And an export is records and the definitions of their
kinds, rather than one stream of records; CAR files already package content
by CID, if a format is ever needed.

### Thirteen members, seven of them in a public regular record

A Nostr event has seven members. An Ankh record has thirteen
([04 §1](../spec/04-records.md#1-format)), of which a public regular record
uses seven. Nostr's seven were never the whole header, though: the `d` tag, which
makes a record addressable, and the `expiration` tag are protocol fields that
relays have to dig out of `tags`, and the kind number's range decides how a
record is stored. Ankh moves those into the open, and each other change
follows from something Ankh does that Nostr doesn't:

| Nostr | Ankh | Why |
| --- | --- | --- |
| `id` | `id` | |
| `pubkey` | `author`, `key` | The identity outlives the keys that sign for it |
| `created_at` | `published`, and `updated` when addressable | Addressable records can be edited |
| `kind` | `kind` | |
| `d` tag | `slot` | Addressable records have an address |
| `expiration` tag | `expires` | Relays enforce it |
| | `prev` | A relay tells a client what its edit overwrote unseen |
| `nonce` tag (NIP-13) | `nonce` | Relays count work without reading tags |
| `h` tag (NIP-29) | `space` | Relays serve some records only to a space's members |
| `tags`, `content` | `body` | Relays query a structured body without knowing what it means |
| `sig` | `sig` | |

The members that look redundant earn their place:

- **`id`** can be recomputed from the record, and every verifier does. It
  stays because `prev`, references, relays' answers, logs and deduplication
  all name records by it, and nothing that only reads them should have to hash
  first.
- **`key`** saves a verifier from fetching every key the author has issued and
  trying each. In a key record it repeats `author`; leaving it out there would
  move the exception from the key to the kind, not remove it.
- **`published`** could be read from an address's first version, but a store
  that keeps only current versions ([04 §6.4](../spec/04-records.md#64-rules-for-storing-versions))
  doesn't have it, and feeds are sorted by it, and deletions go by it
  ([04 §8](../spec/04-records.md#8-deletion)). Leaving it out of first
  versions, where it equals `updated`, would save about 40 bytes before
  compression and make every reader fall back from one member to the other.
- **`body`** is required even when empty, as in a follow, and **`slot`** even
  when `""` ([below](#slots-are-required)), so neither has a second way to be
  written.

### A closed envelope

The members of a record are the protocol's, and everything a kind adds goes
in the body ([04 §1](../spec/04-records.md#1-format)). An earlier sketch put
common fields, a title, mentions, a reply, at the top level, ActivityStreams
style, so that relays could index them across kinds. But a kind that names a
top-level field takes that name from the protocol: if a later version of
Ankh needs a member called `title` or `to`, every kind that already used it
is in the way. With kinds in the body, the envelope can grow without
colliding with anything. A relay refuses a record with a member it doesn't
know, rather than storing what it can't enforce, and lists the members it
accepts.

Fields that many kinds share keep their meaning by convention, not by
position: definitions that use `mentions` or `content` use them the same way,
so that queries across kinds work.

### Proof of work on the id

[NIP-13](https://github.com/nostr-protocol/nips/blob/master/13.md) made
spam cost something: a `nonce` tag varied until the event id has enough
leading zero bits. Ankh keeps the idea and the measure, and moves the nonce
into the envelope, since the body is the kind's
([04 §1.3](../spec/04-records.md#13-proof-of-work)). What changed:

- **No committed target.** NIP-13's `nonce` tag names the difficulty its
  author aimed for, so that a lucky event can't count for more than was
  meant. But a spammer's lucky records cost the same work on average as
  anyone's, and spam is a matter of averages. A record's work is just what
  its id shows, with one member instead of two numbers.
- **The client does the work.** The id covers the author, the key and the
  time, so whoever does the work has to know them first. As with NIP-07,
  the client sets the time; a client doing work also names the key, which
  it learns from the signer ([below](#one-interface-for-signers)).
- **Bound to the record, not to a relay or a moment.** Work that names a
  relay would have to be done again for each one, though a record is meant
  to go to many. The id covers the record's time, and relays refuse records
  dated ahead of their clocks, so work can't be stocked up for the future;
  old records keep the work they were made with, as they should, since
  relays copy them from one another.
- **Relays say what they ask, and the refusal says it again.** A relay
  lists its minimum by kind in its information document, and `work-required`
  names the number, so a client never has to guess, and never does more
  work than the relay asks.
- **Queries ask for it as `meta.work`.** Work is a property of the id, not
  a member, so it lives with the other things a relay knows about a record
  ([`meta`](#what-relays-know-goes-in-meta)), where nobody mistakes it for a
  field of the record, and ranges and `$not` work on it as on anything else.
  Work is counted on the decoded hash, not read off the id's string, and
  ids are ordered only as strings, for ties, so no range on `id` asks for
  it; and relays index ids to look them up, not to scan ranges of them. A relay that keeps each record's work beside its id answers
  `meta.work`, and one that doesn't refuses it plainly.

**The cost.** The canonical form sorts `nonce` after the body, so each try
hashes only what follows it, about 120 bytes, however long the body. In
JavaScript on a laptop (`npm run measure:work` in the reference
implementation), that is about 350,000 tries a second against 115,000 when
rehashing a short post each time, and 17,000 for a post of 10,000
characters; 16 bits take about 0.2 seconds, 20 bits 3 seconds, and 24 bits
48 seconds, against 2 ms for the Falcon signature. A cheap phone is several
times slower, so 16 to 20 bits is where a relay can ask everyone for work.
A member sorting last would hash one block per try instead of three, but
in JavaScript the overhead of each call is most of the cost, and it measured
only about 1.5 times faster: not worth a name that says less than `nonce`.

### Records, not events

Nostr calls what users publish events, and an event is something that
happens: done once, and never changed. That fits a deletion or a sign-in, but
not a post, a profile, an article or a follow, which Ankh lets authors edit,
version and delete. A record is an account kept as evidence, signed
and attributable, and records can be amended without the word getting in the
way. The alternatives each clashed with something: "object" with JSON
objects, which Ankh's bodies and definitions are; "document" with DID
documents, which Ankh has none of, and with the relay's information document.
"Record" also suits the name: Egyptians held that a person lived as long as their name stayed
written, and *ꜥnḫ* meant an oath as well as life.

### Regular and addressable records

Nostr has four storage rules chosen by kind number: regular, replaceable,
addressable and ephemeral. An earlier draft of Ankh had one: every record
lived at an address and could be edited. That gave editing everywhere
([nips#646](https://github.com/nostr-protocol/nips/issues/646)), but a few
things must never change: an auth record, which proves something once; a
deletion, which relays act on and has to be final. Each had to be given a
throwaway slot, carried `updated` and `slot` for nothing, and could still be
edited by its author.

So Ankh has two, chosen by the kind's definition
([04 §1](../spec/04-records.md#1-format)). A **regular** record is named by its
id, and is what it is forever, as on Nostr. An **addressable** record lives at
an address (author, kind, slot), and a new version replaces it, which gives
editing, makes follows and reactions impossible to duplicate when their slot
is the target, and keeps one profile per author. Which a record is shows in
the record itself: an addressable one has `slot` and `updated`, a regular one
neither. Replaceable records are addressable records with an empty slot, and
ephemeral ones are records with a short `expires`, which is signed, so nobody
can store them permanently.

Addressable is the default, and regular the exception
([09 §4](../spec/09-conventions.md#4-storage-references-and-slots)). Posts,
comments and chat messages, regular on Nostr, are addressable with a random
slot, so their authors can fix them: a post others have answered is no reason
to forbid it, since a reply pins the version it answered
([04 §6.3](../spec/04-records.md#63-references-to-records)) and clients show
that it has changed since. Reports are one per target, so a moderator can
withdraw or revise one.

A post's slot is any string; 09 suggests 13 random base32 characters, but
no kind enforces it. An earlier draft had a `ulid` type for these slots, a
timestamp and 80 random bits, so that slots sorted in the order they were
made. Nothing sorts by slot, though: relays order by `published` and
`updated`, which the ULID's time only repeated, and nobody checked the two
agreed. Nor need a slot be unique beyond its author and kind, so 65 random
bits are plenty, and a relay tells the client when a repeated slot
overwrote something. A pattern would only have made a convention into a
rule.

### The latest version wins, and says what it overwrote

On Nostr, a client that
publishes a replaceable event before it has synced overwrites what it hadn't
seen, which is how people lose all their follows
([nips#349](https://github.com/nostr-protocol/nips/pull/349),
[nips#1179](https://github.com/nostr-protocol/nips/issues/1179)). Ankh fixes
that by granularity: a follow is a record of its own, its slot the identity
followed ([04 §5.2](../spec/04-records.md#52-definitions)), as are reactions,
reposts and reports, and posts have random slots. What is left at one
address that two devices might both edit is a profile, a relay list, an
article, a space's settings, a key's name. For those, an address's current
version is the one with the latest `updated`, as on Nostr, and every store
that has the same versions agrees on it, in whatever order they came: a
last-writer-wins register, which converges without anyone acting.

What Nostr lacks is knowing it happened. A version's `prev` names what its
author had seen, and when it becomes current without naming the version it
replaced, the relay answers `overwrote`
([05 §2.1](../spec/05-relays.md#21-publishing-records)). A client that cares
fetches that version, which is still there as an old one, and publishes
another that takes in both. A client that doesn't care, or doesn't know what
is there, leaves out `prev` and writes anyway: "I see it, but I don't care"
is a version without `prev`, and needs nothing first. Old versions are
ordinary records, which gives edit history and rollback
([nips#1731](https://github.com/nostr-protocol/nips/issues/1731)).

`prev` also keeps a slow clock from losing an edit to the version it edited:
a version's `updated` must be later than that of every version it names, so
a client sets it past them if its clock says otherwise. Clocks that run fast
are bounded by relays, which refuse records dated more than ten minutes
ahead ([05 §2.1](../spec/05-relays.md#21-publishing-records)).

Two earlier drafts made `prev` decide. The first refused an edit unless its
`prev` named the relay's current version, which kept one relay's history a
line but not the network's: two relays that each took a different edit would
never take the other's, and couldn't sync. The second kept a graph, as Git
does: every version whose `prev` the relay had was taken, the versions no
other named were the address's heads, a relay answered `forked` when there
were several, and clients merged them in a version naming them all, showing
the newest head meanwhile. Nothing was lost, and stores given the same
versions agreed on the heads, but not on the value until someone merged, and
it cost what such graphs cost elsewhere:

- **History had to travel whole.** A relay refused a version with `missing`
  until it had every version before it, back to the first, so an address
  couldn't be published to a relay that hadn't been given its history, nor
  at all once every relay had dropped an old version. CouchDB's revision
  trees and Matrix's backfill of `prev_events` have the same burden.
- **Forks waited on clients.** A client that showed the newest head and never
  merged left the fork open, which is how conflicts pile up unseen in
  CouchDB, and why many applications on Riak, whose siblings were kept for
  clients to resolve, turned on last write wins instead. Two devices merging
  the same heads made two merges, a new fork.
- **It bought little.** Once follows were one record each, the case the graph
  was for was rare, and where it happened, the newest head was what readers
  saw anyway. The same takeover that a stale write is under last write wins
  was open to any key that could publish a first version at the slot
  ([03 §1.1](../spec/03-keys.md#11-limited-keys)).

AT Protocol stopped relying on `prev` in repository commits, made optional
in its third version of repositories, but it can: each repository has one
host that orders its writes. Ankh has no such
host, so it keeps `prev`, as a record of what the author saw, and lets the
latest version win. `prev` is an array even for one version, so there is one
way to write it.

Deleting an address went by `updated` while `prev` chained versions to what
they replaced, and a later version naming a deleted one was refused. Without
that, an edit made after a deletion, by a device that hadn't seen it, would
bring the address back. So a deletion goes by `published`, which every
version of an address keeps: it removes and refuses every version of an
address first published by then, however late each was made, and an address
published after it starts again ([04 §8](../spec/04-records.md#8-deletion)).

### Addresses are `ankh:` URIs

An address needs to be one string, to put in a body, a slot or a link, and
to compare. `<author>:<kind>:<slot>` worked while identities were hex, but a
`did:key` has colons of its own. An `ankh:` URI splits on `/`, which neither
identities nor kinds contain, and percent-encodes the slot, which may contain
anything. The encoding is fixed to one form
([01 §8](../spec/01-encoding.md#8-uris)), so that equal addresses are equal
strings, as joins need.

There is no `//`. AT Protocol's `at://<did>/…` puts a DID where a URI's host
goes, and a host can't contain colons, so `at://` URIs are valid under
neither RFC 3986 nor the WHATWG URL Standard, and many URL parsers, Go's and
most of Rust's among them, can't read them. Bluesky is fixing that at the
IETF: its spaces launched with `at:space/…`, and it has
[proposed](https://mailarchive.ietf.org/arch/msg/atp/qdQW8uhv_eIKkTAq0DB8On-Ijfg/)
`at:public/…` for everything else, keeping `at://` forever for the records
that already hold it. With nothing deployed, Ankh can start with the valid
form: `ankh:<did>/<kind>/<slot>` puts the DID in the path, where colons are
allowed, as Nostr's `nostr:` links do without a `//`. Ankh needs no word like
AT Protocol's `public/` or `space/` after the scheme: those tell apart two
forms of the same shape, and every form of an `ankh:` URI starts with a DID,
so a form added later can start with anything else.

Record ids stay bare hashes, not URIs. An id is self-verifying and needs no
address to look up, and putting the address in it would repeat members the
record already signs.

### References by their parts

A body refers to a record with a reference, an object of its `author`,
`kind` and `id`, its `slot` if it's addressable, and `relays` as hints
([04 §6.3](../spec/04-records.md#63-references-to-records)). It is NIP-19's
`nevent` and `naddr` as fields, and AT Protocol's strong references, which
pair a URI with a CID, with the URI taken apart.

- **One field, one type.** An earlier draft had a `reference` type that took
  an identity, an id or an address, so a reply could name a person and a
  deletion needed a rule of its own against identities. A field now refers
  to records or to people, never either.
- **Parts, not a URI.** A draft had `{uri, version}`, with a URI by id,
  `ankh:<author>/<id>`, for regular records. Its URIs never meant two things,
  but a kind and a record id are both CIDs, so people couldn't tell
  `ankh:<did>/<id>` from an address at a glance, and it needed a field
  `version` that applies only to addresses. With parts, every member is
  required but `slot` and `relays`, which the schema states, and each is
  indexed: "replies to me" is `body.reply.author`, with no URI to parse.
- **Always pinned.** `id` is required, so a reference always names the
  version its author answered. With `slot` it is to the address as well, so
  replies to every version of a post are one query, on `author`, `kind` and
  `slot` together
  ([04 §6.3](../spec/04-records.md#63-references-to-records)).
- **Relay hints, at last.** Records otherwise carry no relay hints, which go
  stale once signed. But until a reader can find where anyone publishes
  ([to-do](todo.md#finding-where-people-publish)), the relay a reference was
  found on is often its only lead, as NIP-10's `e` tags have. So `relays` is
  allowed in references, as hints a client may try, never as where a record
  lives.
- **The cost.** A reference is about 260 characters, against 70 for a bare
  id, and a slot still needs one string, so one-per-target kinds about
  records name an address, and every kind they're about is addressable.
  Queries name a record's address `meta.address`, so slots join with what
  they name. A URI for a regular record, for links, is still to be decided.

### Slots are required

If a missing slot meant `""`, a client that forgot the slot on an
addressable record would aim it at the author's single default address.
Requiring the member in addressable records means `""` is just a value, chosen
on purpose, and its absence means the record is regular.

### Kind definitions decide the rest

What a kind's slot holds, whether its records are regular or addressable, and
whether they may expire are said by its definition, and relays enforce them.
Whether references to it pin a version, and how to combine two edits, are for
the clients that use it, and its `kind-info` says so. The protocol defines
only the means, and the core kinds relays act on: definitions themselves,
key records, deletions and authentication.

### A body object instead of tags and content

Nostr's tags are arrays of strings whose meaning depends on their position, and
anything structured ends up either spread over several tags (`imeta`, zap
splits) or as JSON inside `content`, where relays can't see it. Ankh replaces
tags and content with one JSON object, the body
([04 §1.1](../spec/04-records.md#11-the-body)). Nested data is natural, every
field has a name, and the same dotted path names a field in the record, in a
query and in an index.

What keeps the body from becoming ActivityPub's free-for-all is the closed
envelope around it, and the kind's definition, which gives every field one
type and, unless it says otherwise
([below](#unions-and-kinds-that-arent-closed)), allows nothing else: no
`null`, no floats, no JSON-LD anywhere, and
references written exactly as the envelope writes identities and ids
([04 §1.2](../spec/04-records.md#12-references)), so values compare across
records with no conversion. A one-per-target record such as a follow names its
target in the slot and needs no body at all.

### camelCase names

Every member name of several words is camelCase, in bodies, definitions,
queries and relays' documents alike, and a body's member names can't be
written any other way ([04 §1.1](../spec/04-records.md#11-the-body)). Neither
style dominates REST APIs: Stripe, GitHub, OAuth and Nostr's NIP-11 use
snake_case, Google, Microsoft Graph and JSON:API camelCase. But Ankh's
clients are mostly JavaScript talking to relays from the browser, whose own
APIs are camelCase, and so is what Ankh borrows from: ActivityStreams, AT
Protocol's Lexicons, DID documents and MongoDB's operators. Making it the
grammar rather than a recommendation means fields of different kinds match
without anyone agreeing to it. Values, such as kind names, error codes and
index modes, stay lowercase words joined by hyphens: they are never part of
a path.

### Queries modeled on MongoDB's

Nostr's filters can't express "both of these topics", "a range of prices" or
"not from these people", and every new need became a new single-letter tag.
Ankh's queries are modeled on MongoDB's filter syntax
([05 §2.2](../spec/05-relays.md#22-queries)), which most developers already
know, over the record's members and the body's paths. Modeled on, not the
same: the spec says what every filter means, and where it departs from
MongoDB it says so, so nobody has to know MongoDB's rules, or follow them
where they don't fit. MongoDB's aggregation
pipeline is left out: its results aren't signed records, its cost can't be
bounded, and it can't be kept live for a subscription.

One rule differs on purpose. In MongoDB, each bound of a range finds its own
element of an array, so `{"$gte": 10, "$lte": 20}` matches `[5, 25]`. That
surprises people, and it means an index can use only one bound: a relay
reading values from 10 to 20 never sees that record. In Ankh the bounds in
one condition are met by the same value, which is what a range is read to
mean and what an index finds by reading from one bound to the other; bounds
written as separate conditions in `$and` still find their own elements
([05 §2.2](../spec/05-relays.md#22-queries)).

What makes it safe to expose to strangers is that a relay bounds what each
request costs it: it publishes limits on how many values and subqueries a
query may hold, it may send a short page with a cursor rather than read on,
and it may refuse a client that asks too much
([05 §2.4](../spec/05-relays.md#24-what-relays-index)). Within those limits
every relay answers every query ([05 §7](../spec/05-relays.md#7-what-every-relay-supports),
[below](#a-high-floor)); beyond them, each decides what it can afford. The
protocol says which queries a relay answers, not how it indexes them.

### A high floor

Whatever a protocol leaves optional, apps can't count on, and what apps can't
count on goes unused: they build for what the weakest relay does. Nostr
shows it. NIP-50 search, NIP-45 counts and NIP-29 groups each work on some
relays, so clients treat them as extras, and the protocol's capabilities are
in practice NIP-01's. Ankh starts with nothing deployed, and that is the one
time a floor can be set high without leaving anyone behind.

So most of what 05 describes is what an Ankh relay is
([05 §7](../spec/05-relays.md#7-what-every-relay-supports)): every query
operator and index mode, joins, full-text search, subscriptions, counts with
HyperLogLog registers, authentication and spaces. A relay that says it
speaks version 1 supports all of it, and an app written against one relay
works on all of them. What stays optional is what an app can do without:
`meta` fields a relay adds, edit history, `QUERY`, resuming streams.

**The cost is a harder relay to write.** A relay in an afternoon is
something Nostr got right, and Ankh gives it up. It is meant to be paid once,
by libraries: the reference implementation and relay do everything §7 asks,
on SQLite, and a conformance suite run against any relay over HTTP
([to do](todo.md#whats-optional)) is what keeps the floor where it is.

**Floors on limits, not just on features.** A relay that supported joins but
let a subquery produce ten values would support them in name only, so §7
sets the least each limit may be: enough for a home feed over a follow list
of 10,000, a page of 100 and a record of 64 KB, which holds a key record five
times over. Relays may allow more, and keep control of their costs with short
pages, rate limits, authentication and work rather than by refusing what a
query asks.

### What relays know goes in `meta`

Queries keep needing values that aren't members of a record: its address,
its work, how well it matches a search, and its size. Relays have more: Ditto's knows each post's language and
sentiment, and ranks posts by who engaged with them. On Nostr these became
words inside NIP-50's `search` (`language:en`, `sort:hot`) or separate signed
events, and a client could filter on a post's language but never see it.
Ankh first gave each its own exception, a pseudo-member `address`, a sort key
`score` and an operator `$work`, which is how such things pile up.

MongoDB's keys are paths in the document, and it reaches values that aren't
stored only through operators (`$size`, `$type`), `$expr` (a document's size
is `$bsonSize` of `$$ROOT`) and `$meta`, its name for computed values such as
a text score. Elasticsearch marks its own fields with `_`: `_id`, `_score`,
`_size` (the source's size in bytes), next to `_source`, the document. Both
keep the document's names and the server's apart. Ankh does it with one name
rather than a second sigil: the query runs over each record as if it had a
member `meta` holding what the relay knows, and `meta.bytes` is a path like
`body.title` ([05 §2.2](../spec/05-relays.md#22-queries)). Nothing new is
needed to filter or join on it, a record can never have a member that
collides with it, since the envelope is closed and `meta` reserved, and the
same path names the value when a relay sends it.

A wrapper around each record, `{record, info}` as AT Protocol's
`listRecords` gives `{uri, cid, value}`, would have put the relay's values
beside the record too, but every answer and every subscription would change
shape for values most queries never ask for. `meta` is sent only when
`fields` asks, attached to the record and removed in one step.

**Clients limit what they download.** Ankh sets no limit on a record's
size, so a client has to be able to say what it can take. It says so with
`maxBytes`, a member of the query rather than a condition on `meta.bytes`,
for the reasons `accept` is one (below): a limit has to hold for the whole
answer, wherever a filter's conditions are and whether the client remembers
to write one, and a condition at the top level of `where` that relays had to
apply, as `meta.bytes` was, is a limit written as a filter. Its reach is
narrower than `accept`'s, though: it bounds what is sent, records and the
key records `keys` brings, not what subqueries read to choose by, since a
follow list too large for a client to take still says whose posts it wants,
and leaving it out would drop people from a feed without saying so.
`meta.bytes` stays, as a question: small records from strangers, any size
from friends. A limit costs a relay little: it checks it as it reads each
record, and a page may come back short. A cap on each record bounds a page
too, at `limit` records, so there is no second cap for a page's bytes.

### Clients say what they can check

Ankh is built to change its algorithms: a root can issue keys of a new type,
a CID names its hash function, an identity is a DID so that another method
can be added. Each of those is a record an older client can't check, and
the relays it reads from may already hold them. So each query says what the
client can check, in `accept`: the DID methods, types of root and signing
key, and types of CID it supports
([05 §2.2](../spec/05-relays.md#22-queries)). It is how HTTP's `Accept`
works, and how TLS's client hello lists the cipher suites a client has.

It was first `meta.alg` and `meta.hash` conditions in `where`, which a
client was asked to add with `$in`, and for a while `meta.did`, `meta.root`,
`meta.alg` and `meta.cid` stayed beside `accept`, for filters and `fields`.
They are gone: a filter is the wrong place for it, and two ways to name
forms, one of which leaks, are worse than one. A client reads a record's
forms from the record itself. Why a filter can't do it:

- **Defaults.** A client that leaves a condition out gets everything. Old
  clients, which never knew to add one for a hash function added after them,
  are exactly the ones a condition is for. `accept` has defaults, the forms
  this version defines, fixed forever, so a client that says nothing is
  treated as knowing only what it was written for, and a client written
  later names everything it can check, old and new.
- **Reach.** A condition applies to the records a filter returns, not to the
  follows a subquery selects from or the reactions a count counts, which a
  client can't check either. `accept` applies to everything a query reads.
- **All, not any.** A record holds several CIDs, its id, its kind, its
  key's, those of the versions it replaces and its space's kind, and names
  as many as two identities, its author and its space's owner, and a client
  must support each. On an array, `$in` matches when any
  one value does.
- **Each part apart.** The root and the signing key are separate choices: a
  key record is signed by the root, so `"meta.alg": {"$in":
  ["falcon-512-pub"]}`, the spec's own example, left out every key record,
  which a client needs to check anything. A new type of root, or a DID method, changes the identity
  itself, which no signing key's algorithm shows.

**Unknown values and members are ignored, and `accept` exists from the
start.** A relay that refused a query naming a type of key it doesn't know
would break every client newer than it; one that drops the name answers what
both can check. And a query's members are closed, so a member added later
would have every older relay refuse queries that carry it: the member has to
be in the first version for later ones to extend it, and only its own
members are open.

**Types of CID, by name.** A CID is a version, a codec, a hash function and
a length ([01 §2](../spec/01-encoding.md#2-hashing)), and any of them can
change: a binary form of records would be a new codec with SHA-256 still, a
truncated hash a new length. A client that can't read one of them can't
check the record, so `accept.cid` names a codec and a hash function
together, `raw/sha2-256`, not hash functions alone, and a length when it
isn't the function's whole output. They are multicodec names, as `root` and
`alg` name types of key, so every member of `accept` names what it accepts
the same way and none holds bytes: the bytes before a CID's hash, in hex,
would have been a third encoding, and in base32 they aren't the start of the
CID's string, since five bits don't divide a byte. Only a version can't be
named, and there is only one. The multibase isn't part of it either, since
it never changes ([Base32 is permanent](#base32-is-permanent)).

### Unsupported, not invalid

When Ankh adds a form, records in it reach implementations that don't know
it. If they were invalid there, a later version's every record would be
malformed to an earlier one, and a post that only mentioned a `did:web`
identity, or replied to a record hashed another way, would be invalid
everywhere older. So the documents tell what is well-formed, which an
implementation can parse, from what it supports, which it can check
([01 §2](../spec/01-encoding.md#2-hashing),
[02 §1](../spec/02-identity.md#1-the-identity)), and use the second only
where checking is needed: a record's own id, kind, key, author, `prev` and
space. A record
with a form there that its verifier doesn't support is unsupported, neither
valid nor invalid ([04 §2](../spec/04-records.md#2-validation)), and a relay
answers it `unsupported`, so the client learns the relay is older, not the
record wrong. Anywhere else a value need only be well-formed, and is compared
as a string, as Nostr clients show a `p` tag of a pubkey they know nothing
about.

The well-formed forms are bounded, so that a value no implementation can
check still costs little to read: an identity is a DID of at most 256
characters, a CID a hash of at most 64 bytes, a key at most 4 KB. DIDs have no `/`, so an
`ankh:` URI holds any method's ([01 §8](../spec/01-encoding.md#8-uris)), as
`did:web` writes a port as `%3A` and a path with `:`.

### Fields

A client that shows a list of titles doesn't need the bodies, and one that
trusts its relay doesn't need the signatures, which are half of a short post
and most of anything signed with SLH-DSA. `fields` is MongoDB's projection
([05 §2.2](../spec/05-relays.md#22-queries)), `1` to send only some paths
and `0` to send all but some, with `meta` paths attaching the relay's values
as MongoDB's `$meta` does, so one member says both what to leave out and what
to add. What comes back with members left out isn't a record and can't be
checked, so it is for relays a client trusts, and never stored or passed on
as a record. Without `fields`, answers are records, as they always were.

### Joins

A home feed on Nostr means fetching a follow list and sending it back as a
filter of thousands of authors. Ankh's queries can say "authors my follow
records name" themselves ([05 §2.3](../spec/05-relays.md#23-joins)), and the
same operator covers mutes, notifications and moderation: a publication's
allow list, or the reports of moderators it trusts, are just records a query
can depend on. MongoDB has no such operator outside its pipeline, so this one
is Ankh's own, with limits each relay sets and advertises. A subquery that's
too large is refused, never truncated, so a feed never silently loses people.

### Keys with a page, by choice

A client can't check a record without its key record, so a client with
nothing cached waits a round trip after each page for the keys to check it.
`keys` sends them with the page instead
([05 §3.1](../spec/05-relays.md#31-keys-with-a-page)). It is something a
query asks for, not what relays always do, because key records are large: a
key record is about 12 KB, most of it the root's signature, against 1.3 KB for
a short post, so sending them every time would make a feed of posts by
different people about ten times larger, for clients that kept the keys from
the page before. They would cost caches too. Each key's own query has one URL,
cached once for everyone who reads that identity, and key records sent with
pages are cached again in every page that holds them. So clients ask with
`keys` when they have little, and fetch the keys they lack one query each
the rest of the time, which suits HTTP/2's many small requests
([05 §1.3](../spec/05-relays.md#13-requests-and-responses)).

A page brings every version of each key, as a key's state needs them all, and
the keys of its own records even when an earlier page sent them, so that any
page, cached or not, can be checked by itself and the relay keeps nothing
between pages. Key records are found by address, author and key, so another
identity's key record for the same key is never sent. Not considered further:
a query listing the keys the client has, which would give each client its
own URL and keep its answers out of shared caches; `Link` headers or 103
Early Hints naming the keys' queries, which save nothing, as the client finds
the keys in the records as soon as it reads them; and the relay sending keys
only once per client, which would make answers depend on what the relay
remembers of each client. Profiles of a page's authors are the same problem,
and a general way to send records with a page, an `include`, is on the to-do
list; keys come first because nothing on a page can be checked without them.

### Kind definitions say how records are indexed

If relays chose which body fields to index, no client could count on a query
working anywhere, which is the problem the body was meant to fix. If they
indexed everything, a large record would cost them for every value in it, most
of which no one will ever search. And whether to index a field isn't the only
question: a post's text wants full-text search, a title wants autocomplete,
and a price wants ranges.

A Nostr relay has to guess. Ditto Relay, which doesn't know kinds either,
decides from field names it hardcodes: `title`, `summary`, `alt` and
`description` for search, `title`, `name` and `d` for autocomplete, a list of
fields to pick out of profiles, a sniffer for ciphertext, a list of kinds
that aren't prose, and a rule that only a reaction's last `p` tag is indexed.
Every relay would write its own lists and answer the same query differently.

In Ankh the kind's definition says it. Each field's type may name how it's
indexed: `exact`, `text` or `prefix`
([04 §5.4](../spec/04-records.md#54-indexes)). In MongoDB, whoever runs a
collection declares its indexes. Ankh has no collections and no one who runs
them, but a kind's definition is the next best thing: one schema for every
record of the kind, which relays learn once. A large record indexes only what
its kind needs, limits on paths and values bound what any record can cost, and
a query on a body path looks only at records whose kinds index it, so relays
never scan to find what isn't indexed.

A kind says what it can be sorted by the same way, with `sort`, on fields
that hold one value. A relay can answer the first page of a sorted query
only by reading in that order, so it has to know ahead which orders to keep;
a sort on anything else, an author or a field no kind declared, would mean
reading every match to send twenty. Records sort by `published` and
`updated` whatever their kinds, and a search by `meta.score`. A relay that
won't keep an order a kind asks for says so when it takes the definition, or
refuses the kind.

An earlier draft put the declaration in each record, as an `index` member,
because relays didn't know kinds. It cost every record a few dozen bytes, and
a client that copied the wrong `index` made its own records harder to find.
Conventions alone, such as indexing every field that holds a reference,
were considered too, but they can't say that a price wants ranges and a bio
full-text search, and every relay would have to agree on the list forever.

### Patterns, but only safe ones

A definition can require a string to match a regular expression
([04 §5.3](../spec/04-records.md#53-types)), which is JSON Schema's most useful
check: a slug, a hash, a currency code. But a relay runs the patterns of
anyone who publishes a kind against the strings of anyone who publishes a
record, and in a backtracking engine, which most languages have built in, a
short pattern can take exponential time. So patterns are I-Regexps
([RFC 9485](https://www.rfc-editor.org/rfc/rfc9485)), a subset designed for
interoperability that every engine reads the same way, bounded in length and
in how far they expand, and implementations must match them in linear time,
as RE2 and Rust's `regex` do: 256 atoms written out, so that the costliest
pattern against a record's longest string is tens of millions of steps. JSON Schema itself was weighed and left
out: its patterns are full ECMAScript regular expressions, its combinators
(`anyOf`, `oneOf`, `not`) can make validation search, and its dialects
disagree. A subset of it would also look more compatible than it is:
validators that take JSON Schema take `format` as a note rather than a check
unless told otherwise, so an identity or a CID written as a format would pass
unchecked, and an `integer` there takes `1.0`. Every tool that reads JSON
Schema would accept records Ankh's relays refuse, and Ankh's own types,
`identity`, `id`, `address`, `cid`, `key` and `filter`, and its indexes, would
be extensions in any case. JSON Type Definition ([RFC 8927](https://www.rfc-editor.org/rfc/rfc8927))
was too: it describes shapes for code generation, with no lengths, ranges or
patterns, which are most of what Ankh's definitions check.

### Unions, and kinds that aren't closed

A definition said exactly what every record holds, and two things it
couldn't say were common: a value that is one of several shapes, an
attachment that is an image or a poll, a price that is a number or `free`;
and a kind whose records apps can add to, as Nostr's profiles gather fields
nobody planned. Without the first, a kind spread one value over several
optional fields, and nothing said only one may be set; without the second,
every addition was a new kind, and a client read every version of it.

**Unions that never search.** JSON Schema's `anyOf` and `oneOf` try each
branch, and nested, the tries multiply. Ankh has two unions in which a
value names its variant itself, so checking one costs what checking its
variant does ([04 §5.3](../spec/04-records.md#53-types)). A tagged union's
values carry their variant in a member, as JSON Type Definition's
discriminators ([RFC 8927](https://www.rfc-editor.org/rfc/rfc8927)) and AT
Protocol's Lexicon unions do; Lexicon's tag is `$type`, which a body's names
can't be, so the kind names the tag, and the conventions say `variant`
([09 §1](../spec/09-conventions.md#1-names)). An untagged union's variants
hold different JSON types, so the value's own type is the tag: a number or a
string, a URL or a list of them. Unions of two objects without a tag, or two
strings, would need a search, or rules about which branch wins, and are left
out. The variants are named, though only the tag writes a name in a record,
so code generated from a definition has names for them, as a Rust enum
needs.

**A path is a path, whichever variant.** Relays index paths, not types, so
an index on `attachment.url` indexes the image's and the video's URL alike.
So a path reached through several variants is indexed one way in all of them
([04 §5.4](../spec/04-records.md#54-indexes)): a definition can't say one
variant's URLs are indexed and another's aren't, which relays wouldn't do.
But only what a definition types is indexed: a variant that is a `ref`
reaches no path, as a `ref` never does, and a variant the union doesn't
name, or a member an object doesn't, has no type, so a value it holds at
`url` is not an image's URL, unchecked and maybe not a URL at all, and
relays leave it out. A tagged union's tag is indexed as a string, so
records can be found by variant, an unnamed one too, and in an array of
them; an untagged union isn't sorted, as its values have no one order.

**Closed by default, open by choice.** Zod's `looseObject`, JSON Schema's
`additionalProperties` and Lexicon's open unions each let a schema take what
it doesn't name, and so does Ankh's `closed` `false`, on an object, a body
or a tagged union. Being open is part of the definition, so part of the
kind: a kind's records are all checked by the same rule, closed or not,
forever ([above](#kinds-are-definitions-named-by-their-hash)).
What an open kind lets in still follows the body's rules
([04 §1.1](../spec/04-records.md#11-the-body)): member names, no `null`, no
floats, at most 8 levels; a body that isn't closed holds JSON, not
anything. It has no type, so relays don't index it, and two apps may use one
name for different things, which is why kinds are closed unless they say
otherwise, and why a member that catches on belongs, named and typed, in the
next version of the kind ([09 §7](../spec/09-conventions.md#7-kinds-over-time)).
The name follows the protocol's other booleans, `deletable` and `store`,
which are `true` unless a kind says `false`, and the closed envelope's word
for the same rule. Definitions themselves stay closed: a member a later
version adds to definitions may forbid what an older relay would take, and a
relay that refuses a definition it doesn't understand fails safe.

### Full text across fields

MongoDB's `$text` searches every text-indexed field of a collection at once,
as NIP-50's `search` does. Ankh's does the same over a record's `text` paths
([05 §2.2](../spec/05-relays.md#22-queries)), so a search finds words in a
title or a post's body alike and can rank the two together. Autocomplete,
which is always about one field (people whose name starts with what's been
typed), stays an operator on a path.

The search string is modeled on MongoDB's too: `"quoted phrases"` and
`-excluded` words, which every full-text engine (SQLite's FTS5, Postgres,
Tantivy, Elasticsearch) already supports, so relays don't have to translate
much. Every word must match, as on NIP-50 relays and most search boxes,
rather than any word, as in MongoDB. Exclusions only narrow a search: one
with nothing but exclusions would mean everything that lacks a word, which a
relay could answer only by scanning, so it's refused.

### JCS for canonical form

Nostr hashes a fixed array of fields. Ankh's records have optional members and
a free-form body, so it uses a general canonicalization standard, RFC 8785,
which has implementations in most languages.

### Timestamps: `published` and `updated`, in ISO 8601

Nostr's second precision puts a quick reply before its parent and makes
paging skip records from the same second
([nips#759](https://github.com/nostr-protocol/nips/issues/759)), and it has
one timestamp, so an edited post either keeps its old date or jumps to the
top of feeds. Ankh records carry two: `published`, the same in every version,
which places an address in a feed, and `updated`, when this version was
made.

They're ISO 8601 strings with milliseconds, in one fixed form
([01 §7](../spec/01-encoding.md#7-timestamps)): readable in raw JSON, unable
to be mistaken for seconds, and, because every timestamp has the same shape,
comparable as plain strings, which is what queries and indexes need. It's
the form JavaScript's `toISOString()` produces.

### Base32 for CIDs, base64url for payloads

Ankh writes its own binary values in two encodings. CIDs (record ids, kinds
and key CIDs) are lowercase base32 with the multibase prefix `b`, and
payloads (signatures and ciphertexts) are base64url with none. Keys are
`did:key`, which writes them as that method says.

Base32 is how IPFS writes a CIDv1, and what its tools print and take: `ipfs
add --cid-version=1` of a kind's definition gives the kind, the same string,
and an IPFS gateway's `/ipfs/<kind>` is the kind as it is. It has one case, so a
CID survives where case is lost or folded: a hostname, as subdomain gateways
put CIDs (`<cid>.ipfs.dweb.link`), a file name on a case-insensitive file
system, a CID read aloud or typed from a screen. It is letters and digits, so
an id is selected whole by a double click; base64url's `-` and `_` would
split it, and an id could start with `-`, which command lines read as an
option. And it cuts bytes into characters five bits at a time, so its time to
encode grows only with a value's length.

What it costs is length: a SHA-256 CID is 59 characters, against 49 in
base58btc and 72 in hex, and every record has three or more, its id, its
kind and its key. Compressed, the difference is gone: hashes are random, and
a compressor's entropy coding wins back what each encoding spends beyond its
bits, so hex, base32, base64url and base58btc all come within about 2% of
the raw bytes, and on the wire the choice is about readability and speed
more than size. Base32's alphabet isn't in ASCII order, so CIDs sorted as
strings aren't sorted as bytes; nothing needs them to be, only that every
implementation sorts them the same way.

Ankh wrote CIDs in base58btc first, because `did:key` was thought to require
it and one encoding for every identifier seemed simpler than two. Neither
held. `did:key` allows base64url too, and its current draft gives each type
of key one of the two, base64url for the post-quantum keys, so that each key
has one DID ([01 §5](../spec/01-encoding.md#5-keys-and-key-cids)). And
base58btc is slow for long values. Base 58 isn't a power of two, so a value
can't be cut into characters a few bits at a time: it is converted as one
large number, and the time grows with the square of the length. Measured in
JavaScript (`@scure/base`), a 36-byte CID takes about 10 µs, a 666-byte
Falcon signature 2 ms, a 7,856-byte SLH-DSA signature 280 ms and 16 KB over
a second, where base32 and base64url take microseconds for all of them, and
the library refuses values over 2 KB, which a later version's keys may be.

Ankh's CIDs are CIDv1s rather than bare multihashes. A bare SHA-256
multihash is IPFS's CIDv0, a dag-pb block, so IPFS tools would take every
Ankh id for a link to something it isn't. A CIDv1 says what was hashed
instead: `raw`, the bytes as they are, a permanent code in the multicodec
table, so Ankh registers nothing. Every CID starts `bafkrei`
([`raw`, not `json`](#raw-not-json)), the start of every `raw` CID of SHA-256
IPFS gives.

Signatures and ciphertexts are base64url, and carry no prefix: their
encoding is given by where they appear, and other formats (JOSE, WebAuthn)
write base64url bare too.

### Keys as `did:key` writes them

An identity is a DID ([Identities are DIDs](#identities-are-dids)), and
software that reads DIDs reads a `did:key` by its method's rules. So Ankh's
keys are written exactly as `did:key` writes them, base64url with the
multibase `u` for SLH-DSA, as for ML-DSA, and Ankh's own types, Falcon and
ML-KEM, which `did:key` doesn't list, take `u` as the post-quantum keys it
lists do. Writing them in base32, to match CIDs, would have made Ankh's
identities DIDs that no `did:key` resolver takes; giving up `did:key` for a
method of Ankh's own would have been honest about it, and cost the same. So
an identity and its addresses mix two alphabets, a base64url key and base32
CIDs, which is how they look, not how they work.

A key of a type Ankh doesn't support is well-formed in either of `did:key`'s
multibases, since a later version may add one `did:key` writes in base58btc,
as it does Ed25519; base58btc keys are limited to 256 bytes, which every
classical key fits and no post-quantum key needs.

### `raw`, not `json`

Every CID in Ankh is `raw`, a record's id and a kind as well as a key CID,
though most of them hash JSON. The multicodec table has `json` (`0x0200`),
and Ankh used it for the CID of an object.

A codec tells IPFS software how to decode a block, and so which links in it
to follow. Ankh's objects have none, and its ids are only compared and
checked by hashing, so the codec does one thing for Ankh: it decides which
CID the bytes have. `raw` is the one other tools give them.
`ipfs add --cid-version=1` of a definition writes it as one `raw` block, and
gives its kind, the same string. AT Protocol's blobs are
`raw` CIDs of SHA-256, and a Blossom server's hash of a file is the same
SHA-256 in hex. With `json`, only code written to give that codec would find
an Ankh id: IPFS's tools make a `json` CID only when asked to
(`ipfs dag put --store-codec=json`, `ipfs block put --cid-codec=json`), and
few systems use one. The code was added to the table with no stated purpose
([multicodec#141](https://github.com/multiformats/multicodec/pull/141)).

What `json` would add is a type a gateway serves the bytes with, and that
comes anyway: IPFS gateways serve a `raw` block of JSON as
`application/json`, finding the type from the bytes, and relays set their
own headers at `/kinds/` ([05 §6.1](../spec/05-relays.md#61-serving-definitions)).
The codec doesn't tell an id from a key CID either, which nothing needed: a
CID's place says what it names, as when ids were hashes in hex. A binary form
of records, if one comes, would have a codec of its own, and `raw` would go on
meaning the bytes as they are.

### Base32 is permanent

Hash functions and algorithms can be broken, and Ankh can add others
([Clients say what they can check](#clients-say-what-they-can-check)). An
encoding can't be: base32 says nothing about how safe what it writes is, so
nothing would make Ankh change it but taste. And changing it would cost what
one string per value buys. The same CID in base58btc is another string, so a
reply written in it wouldn't equal its parent's id, and joins, `$in`,
sorting by id and cache URLs, which all compare strings, would each have to
decode CIDs first. Nor could a relay write them back for a client in the
other base: the CIDs in a record are part of its signed bytes. So a query's
`accept` names types of CID, not a multibase, and 01 says the multibase
never changes ([01 §2](../spec/01-encoding.md#2-hashing)). This draft
changed it once, from base58btc
([Base32 for CIDs](#base32-for-cids-base64url-for-payloads)), while nothing
was published in it. A `did:key`'s multibase is its method's, fixed for each
type of key.

### JSON over HTTP, compressed

The signatures and keys Ankh needs are much larger than Nostr's (see
[Sizes](#sizes)), which argued for a binary wire format. Compression answers
it differently, and measuring it against the binary layout proposed in
[#13](https://github.com/ankh-protocol/ankh/pull/13) bears that out where
most bytes go (`npm run measure` in `ref`):

| | JSON | JSON, brotli | Binary | Binary, zstd |
| --- | --- | --- | --- | --- |
| A page of 50 posts | 67,813 | 38,396 | 47,208 | 38,462 |
| A page of 10 profiles | 13,536 | 8,283 | 8,993 | 8,161 |
| 10 key records | 121,403 | 89,207 | 89,840 | 88,966 |
| One key record | 12,138 | 9,086 | 8,982 | 8,992 |
| One post, alone | 1,350 | 1,003 | 939 | 920 |

A page of answers in brotli is within about 1.5% of the same page in binary
compressed, and smaller than binary uncompressed: signatures make up most of
the bytes in both, and repeated values (authors, keys, kinds) compress away
without a format of their own. A small record on its own is where binary wins,
by 9 to 10%, 80 to 90 bytes; a shared dictionary of member names and kinds
brings that to 3–6%. JSON stays what
people can read in a log, a browser or a terminal, and there's one form of a
record rather than two with a conversion between them.

HTTP already does what a binary format would have had to add: compression
(`Content-Encoding`) and negotiation (`Accept-Encoding`) are standard.

### HTTP instead of WebSockets

Nostr's WebSocket protocol is one of the things people complain about most.
Every request, even fetching one record, opens a connection and a
subscription; nothing can be cached, by a browser or a CDN; `curl` can't talk
to a relay; and load balancers, proxies, rate limiters and logs all see one
long connection instead of requests. Those who want HTTP build gateways that
stand between clients and relays, which Nostr's developers in turn point to
as a reason not to add it
([background](https://ditto.pub/nevent1qgsqgc0uhmxycvm5gwvn944c7yfxnnxm0nyh8tt62zhrvtd3xkj8fhgqyptvrj5gz9cewlt4wxe88ztwra524ann2p5dstaf54jkwswemgutsm5yyk4)).

Ankh relays speak HTTP and nothing else ([05](../spec/05-relays.md)), as if
the protocol had started there rather than translating Nostr's messages:

- **A base URL and fixed endpoints**, so a relay can live under a path next to
  a website, and its URL alone says where everything is. The information
  document has its own path instead of NIP-11's `Accept` header, so a relay's
  front page stays the operator's.
- **Queries with `GET`**, the query in the URL. A `GET` can be cached, by the
  browser and by a CDN, and a `GET` without `Authorization` needs no CORS
  preflight, which saves a round trip. `POST` is
  there for queries too long for a URL. HTTP's `QUERY` method
  ([RFC 10008](https://www.rfc-editor.org/info/rfc10008)) says what such a
  `POST` means, a safe query that can be repeated, and relays may take it,
  but it doesn't replace `POST` until the proxies between clients and relays
  all pass it, and gives no caching until CDNs key answers by their bodies.
- **One URL for each query.** A cache keys answers by the exact bytes of the
  URL, so if clients could write the same query in several ways (members in
  another order, spaces, other escapes), each would be its own cache entry,
  and only clients written to agree would share answers. In an open network
  nobody can make every client careful, so relays refuse every form but one:
  the canonical JSON every client already makes for signatures, escaped one
  way ([05 §2.2](../spec/05-relays.md#22-queries)). Then caching doesn't
  depend on clients' good behavior. A record by id and the current version
  at an address are queries like any other, with one URL each, cached like
  any other; they have no paths of their own, which would be second URLs for the
  same answers, and ones clients might not use. The query stays a URL parameter, not a path segment, because most
  queries hold `/` (every `ankh:` address does), which servers and proxies
  decode, refuse or merge when it's escaped in a path.
- **Many small requests, not batches.** Over HTTP/2 a client's requests
  share one connection, run at once, and repeat headers for a few bytes each,
  so a client asks for each count on its own
  ([05 §2.6](../spec/05-relays.md#26-counts)). A batch, such as the counts of
  every post in a feed, would be unique to each feed and almost never
  cached; one request per post has a URL every reader of that post shares.
  Relays limit by what requests cost, not by how many there are.
- **Counts that merge.** Relays can give HyperLogLog registers with a count,
  as NIP-45 does, so a client can add up several relays without counting
  anything twice ([05 §2.7](../spec/05-relays.md#27-merging-counts-across-relays)).
  NIP-45 reads register bits straight out of a pubkey, at an offset taken from
  the filter, and leaves the estimate to each client. Ankh hashes each
  counted address together with the canonical query, which works for any
  query and any kind of slot, gives each query registers of its own, and
  names one estimator, so clients show the same number.
- **Statuses and error codes** instead of prefixes in strings. The status is
  what HTTP software (retries, caches, monitoring) understands; the code is
  what clients act on, since several share a status; and data such as the
  key `key-missing` names is a member, not text to parse.
- **Cursors for paging** instead of Nostr's `until`, which repeats or skips
  records that share a timestamp.
- **Server-Sent Events for live queries.** A subscription is a query whose
  answer doesn't end (below): plain HTTP, through every proxy and CDN,
  multiplexed with other requests over HTTP/2, compressed like any other
  response, and resumed after a drop with `Last-Event-ID`, which browsers'
  `EventSource` sends by itself. WebSockets would need their own framing,
  their own reconnection, their own way through proxies, and their own
  authentication, since browsers can't set headers on them either, for a
  stream that only goes one way: clients publish and query with ordinary
  requests.
- **Authentication per request**, with a signed record in `Authorization`, as
  [NIP-98](https://github.com/nostr-protocol/nips/blob/master/98.md) does.
  NIP-42's challenge needs a connection to hold it; over HTTP it would need a
  round trip and a store shared by every server behind the relay's load
  balancer. Naming the relay, and expiring within ten minutes, do the
  challenge's work. Binding each auth record to one request, as NIP-98 does,
  would mean signing every request; one auth record serves a client's
  requests to a relay for its few minutes, as a bearer token would.
- **CORS is required**, because web clients talk to relays directly, from any
  origin. Without it, a web client would need a server of its own between it
  and every relay.

It costs little: a client that subscribes and publishes makes several
requests where it had one socket, but over HTTP/2 they share one connection
anyway.

### Subscriptions are queries

A subscription isn't an endpoint of its own: it is `/query` asked for its
answer as a stream, with `Accept: text/event-stream`
([05 §2.5](../spec/05-relays.md#25-subscriptions)). It sends what the JSON
answer would, then `live`, then each new record that matches, so it does
everything a query does and more, and a client that wants to follow a feed
has one request to make.

Splitting them, so that a stream sends only what's new, would keep stored
records in answers caches can hold, but it opens a gap: a record that arrives
between the query's answer and the stream's start is in neither. Closing it
takes a position in the relay's order of arrival, handed from one to the
other, or a client that opens the stream first, waits for it, queries, and
merges, then queries again past what a cache served it. Every client would
have to get that right, and the ones that didn't would lose records without
noticing. Nostr's `REQ` sends stored events, `EOSE`, then new ones, and has no
gap; so does Ankh's stream.

What the split would have saved isn't worth that. Caches help where many
clients ask the very same thing: a record everyone is opening, a profile, a
count on a post that's spreading. A feed is a query over the authors one
person follows, which no one else asks, and an answer in a space depends on
who asked ([11 §6.4](../spec/11-spaces.md#64-caching)). Divine built
[a gateway](https://github.com/divinevideo/divine-rest-gateway) that answers
Nostr filters over HTTP and caches them, and its apps stopped reading through
it; what they read instead is an API of their own, whose URLs the server
chooses and everyone shares, cached for seconds in front of aggregates that
are costly to compute. Nor does a stream compress worse than an answer: it is
one response with one compression context, so its stored records compress
together as an answer's do, and the relay flushes only once they are sent
([05 §1.3](../spec/05-relays.md#13-requests-and-responses)).

Others came to the same place. MCP's first HTTP transport had an endpoint for
its stream and another for requests; its second has one endpoint, answering
JSON or a stream. OpenAI's and Anthropic's APIs, which nearly every client of
a language model speaks, stream the same endpoint's answer when asked.
Kubernetes clients listed, then watched from the list's version, and its API
servers now send the list in the watch, because answering the lists cost too
much.

The client asks for a stream with `Accept`, rather than a member of the
query or a parameter, because that is what the header is for, and because
browsers' `EventSource` sends `Accept: text/event-stream` by itself, while
`fetch` and `curl` send `*/*`: each gets the form it can read without being
told. Relays send `Vary: Accept`, so that caches keep the two apart, and
streams aren't stored. A CDN told to cache everything by URL ignores `Vary`,
and a relay behind one doesn't let it cache queries
([05 §1.5](../spec/05-relays.md#15-caching)).

### One interface for signers

Nostr has a signer interface for each place a signer lives:
[NIP-07](https://github.com/nostr-protocol/nips/blob/master/07.md) in
browsers, [NIP-46](https://github.com/nostr-protocol/nips/blob/master/46.md)
through relays, [NIP-55](https://github.com/nostr-protocol/nips/blob/master/55.md)
on Android, and the NIP-5F draft over Unix sockets. Each names its methods
differently (`signEvent`, `sign_event`, `SIGN_EVENT`), takes its parameters
differently, asks for permissions differently or not at all, and fails
differently, so a library supports them one by one, and a feature added to
one, such as NIP-46's permissions, reaches the others late or never. Ankh defines the methods, permissions and errors once
([08](../spec/08-signers.md)), and each transport says only how a request
gets there and how the signer knows who sent it.

Making Din's signer serve all four showed what else to leave behind:

- **No current account.** NIP-07's `window.nostr` acts as whichever account
  the signer has selected, so switching accounts switched every open tab's
  identity underneath it, and clients that keep several accounts had no way
  to name one. Din added `connect()`, `getSigner()` and `disconnect()` beside
  NIP-07's methods, and kept the old ones acting as the selected account so
  existing sites still worked. Ankh starts where Din ended up: a client holds
  the identities the user gave it, every call names one, and a signer object
  in the browser has its identity as a property, fixed for its life.
- **Permissions when connecting.** NIP-46's `perms` and NIP-55's
  `permissions` let a client say what it will do, so the user isn't asked
  about every post; NIP-07 has nothing, so Din added it. Here it's part of
  `connect` on every transport, a request the user can trim, never a grant.
- **Scope fields, not special cases.** Some Nostr kinds reach beyond the
  client: NIP-98 HTTP auth proves the user to the server its `u` tag names,
  NIP-42 AUTH signs in to a relay, and Blossom tokens act on servers. Din
  learned each one's tags so it could ask "sign in to relay.example.com?"
  rather than "sign kind 22242?". Ankh's kind definitions name these fields
  instead, so one rule covers them all, and kinds yet to be written.
- **The client writes the record, as on Nostr.** NIP-07's `signEvent`
  takes `created_at`, `kind`, `tags` and `content`, and the signer adds only
  `pubkey`, which the client already knows, so a Nostr client knows every
  byte of the id before it asks. An earlier draft had the signer fill in the
  time and a post's slot as well, so that an app couldn't date a post next
  year to head every feed. But a signer guards only its own clients, and
  anyone can sign a record with any time, so relays now refuse records dated
  more than ten minutes ahead of their clocks
  ([05 §2.1](../spec/05-relays.md#21-publishing-records)), which
  stops future-dating for everyone. The signer still fills in `author` and
  `key` when the template leaves them out, as NIP-07's fills in `pubkey`.
  But `key`, unlike `pubkey`, is the signer's choice, so a client that has
  to know the id first, to do [work](#proof-of-work-on-the-id) on it, names
  the key it learned from `connect`, and hears `key-changed` if the signer
  has moved on.
- **No encryption retrofits.** NIP-04 and NIP-44 are separate methods because
  they came at different times, and both rest on elliptic curves. Ankh's
  `encrypt` and `decrypt` wait for private messages to be specified, and
  then there will be one of each.
- **Secrets for apps.** An app that needs a secret of its own, to encrypt
  its settings or seed a wallet, has nothing to derive it from on Nostr, so
  each signer invents a way, or the app asks for a signature and hashes it.
  `derive` gives each client its own, the same on every signer for the
  identity.

**Remote signers use a channel, which isn't theirs alone.** Nostr's
request and response protocols over relays each came with their own kinds,
encryption and pairing: NIP-46 for signers, NIP-47 for wallets, NIP-90 for
services, each solving the same problem again, and a library supports them
one by one. Ankh has channels ([10](../spec/10-channels.md)) from the start:
one `channel-message` kind, one envelope for requests, responses and notifications, one
way to encrypt and one way to pair, with the signer as the first protocol
over them and others to follow. Relays see only `channel-message` records between
identities they can't link, so they can't tell a signer's channel from a
wallet's.

A channel's sides make identities of their own. NIP-46 sends its messages
as records signed by keys made for the connection. An Ankh identity costs a
root and a 12 KB key record, which makes a new one per message, as giftwraps
would need, too expensive. A channel needs only one per side, made at
pairing and kept until it ends, so channels can use records like any
other, checked like any other, through relays that know nothing about them.
Once paired, the other side's identity is like a host name: it does one
thing, so messages don't need to say which protocol they speak. Each side
seals its first message to the other's encryption key, and the session key
is made from both, so neither side's key alone reads the channel. The
messages are regular records: none is ever edited, and the sender's
signature binds each ciphertext to its record, so they need no slot. An
HTTPS endpoint on the service would be simpler, but a signer or wallet on a
phone, or behind NAT, has no address to reach; relays already do.

### Spaces are records

A space ([11](../spec/11-spaces.md)) is made of records signed by its
owner: the space record, one member record per member, and moderators'
removals. NIP-29 groups belong to one relay, which signs their metadata, so
a group is stuck where it was made. Here the authority is an identity, so
any relay holding the records can enforce the space, a space can live on
several relays at once, and it moves by being published elsewhere.
Membership is ordinary records, so it is edited, deleted, queried and joined
against like anything else, and a relay needs nothing but what it holds to
decide who may read.

The three kinds are core ([04 §5.7](../spec/04-records.md#57-core-kinds)),
since relays act on them, and each takes the storage its job needs. The
space record and member records are addressable, so the owner edits the
settings and changes a role with a new version, and deletes a member as it
deletes anything. A removal is regular, as a deletion is: relays act on it,
so it has to be final.

`space` is a member of the envelope, not a body field. Relays have to act
on it whatever the kind, and the envelope is closed
([below](#a-closed-envelope)), so a relay that doesn't hold spaces doesn't
know the member and refuses the record, rather than serving to everyone
what was meant for a few. That is also how a relay says it holds spaces: it
lists `space` among the members it accepts, with no flag of its own.

An earlier idea was **private kinds**, whose definition names a body field
of readers, so that a relay serves a direct message only to the identities
in its `to`. Readers per record are lighter for a message to two people,
but a group's readers would be copied into every record, and changing them
would mean republishing everything. With spaces, readers are records of
their own, and a change of membership changes who can read what is already
there. Whether small conversations want something lighter is on the
[to-do list](todo.md#spaces).

The cost is that a change of membership has to reach every relay a space
lives on, and until it does, a removed member can still read from a relay
that hasn't heard ([11 §6.5](../spec/11-spaces.md#65-when-membership-changes)).
Short-lived read credentials signed by the owner, as AT Protocol uses, would
bound that, but need the owner, or a service holding its key, online to
issue them.

Roles are fixed (`reader`, `writer`, `moderator`) rather than rules every
relay would evaluate on every read, such as "readers are the people the
owner follows". Fixed roles are cheap to check and mean the same on every
relay; rules can come later if spaces need them.

### The space is part of the address

A record in a space has the same author, kind and slot as it might outside,
so the space has to be part of the address, or the two collide: following
someone in a community and following them publicly would be one follow, the
same address, and a profile for one space would replace the public one.
Putting the space in the slot instead would mean a convention for each kind,
and would break joins that compare slots with identities
([05 §2.3](../spec/05-relays.md#23-joins)). With the space in the address,
every kind works in a space as it does outside. For the same reason a
reference to a record in a space names the space
([04 §6.3](../spec/04-records.md#63-references-to-records)): a group can
discuss a public post, and the reference has to say which it means.

An address in a space is the space's address followed by the record's
([01 §8](../spec/01-encoding.md#8-uris)), so the space's address is a prefix
of everything in it. AT Protocol's spaces need a separate form,
`at:space/…`, because a space and a record there have the same shape, a DID,
an NSID and a key, and nothing in the string says which an NSID is. An Ankh
space is itself a record, of the core kind `space`, so its address is an
address like any other, and the number of segments tells the forms apart.
The space record's slot is kept to lowercase letters, digits and hyphens, so
that the address every record in the space starts with has no escapes.

### Filters name their spaces

A filter matches records in a space only when it names spaces, with a
condition on `space` ([05 §2.2](../spec/05-relays.md#22-queries)). Without
the rule, a client that asks for an author's posts would get the ones from
every space it can read mixed in with the public ones, and show a post from
a private group on a public profile. It is a rule of the filter language,
not only of queries, so the same filter means the same everywhere: a key's
`allow` ([03 §1.1](../spec/03-keys.md#11-limited-keys)) that names no space
signs nothing in one, and a signer's permission works the same way
([08 §3](../spec/08-signers.md#3-permissions)), so an app allowed to post
in public can't post into the user's spaces by accident.

### Spaces are hidden by default

Once a relay serves a space only to its members, hiding that it exists costs
little more: the space record and the member list are in the space too, and
outsiders get the answers they'd get if it didn't exist, `space-missing`
included. So hidden is the default, and `discoverable` is what a space sets
to be found. The rest follows: a space record can't sit anywhere public, a
member finds its spaces by asking for its own member records, publishing
into a space needs a request that may see it, so that a copy of one leaked
record can't be used to find which relays hold the rest, and a reference
from outside gives a space away.

### Compared with AT Protocol's spaces

AT Protocol's [spaces](https://github.com/bluesky-social/proposals/tree/main/0016-permissioned-data),
in public beta since December 2026, solve the same problem, with many of the
same answers: an identity at the root of each space, a dedicated identity for
a community, personal spaces, access control rather than encryption, each
record in exactly one space, member lists private by default, and moderation
by records inside the space. They differ in where things are kept and
checked:

- **Where records live.** In AT Protocol each member's records stay on their
  own PDS, and apps pull a space together from every member's host. In Ankh a
  space lives on the relays it names, which hold all of it, and clients query
  them as they would for anything public.
- **Who decides who reads.** AT Protocol's authority issues short-lived
  credentials, which every host checks by signature alone, so revocation
  takes effect within minutes everywhere and no host keeps the member list.
  Ankh's relays keep the member records and decide themselves, so no one
  service has to be up for a space to be read, at the cost of revocations
  that reach relays one by one.
- **Writes.** AT Protocol lets anyone write into any space in their own
  repo; the authority decides whose writes to sync, and apps filter the
  rest. Ankh's relays refuse writes from anyone who isn't a writer.
- **Deniability.** AT Protocol's space records aren't signed: a host proves
  them to each reader with a MAC under a secret set up for that request, so
  a leaked record can't be proved genuine. Every Ankh record is signed, so
  one leaked from a space proves who wrote it. Whether that should change is
  on the [to-do list](todo.md#spaces).
- **Apps.** AT Protocol spaces can admit only certain apps, and users grant
  apps access by space type. In Ankh an app holds a key the root limited to
  the spaces it may use ([03 §1.1](../spec/03-keys.md#11-limited-keys)), or
  asks a signer, whose permissions name spaces
  ([08 §3](../spec/08-signers.md#3-permissions)); a space's `type` is there
  for when signers grant access by it.

## Sizes

| Object | Approximate size (JSON) |
| --- | --- |
| A short post, signed with Falcon-512 | 1.3 KB |
| A key record, signed by the root | 12 KB, fetched once per key |
| A Nostr note, for comparison | 0.5 KB |

These are measured from the [test vectors](../ref/vectors/). Most of each is
the signature.

## Compared with prior work

| | Nostr | did:plc | KERI | [NIPs #2566](https://github.com/nostr-protocol/nips/pull/2566) | Ankh |
| --- | --- | --- | --- | --- | --- |
| Identity | public key | truncated hash of genesis | hash of inception | SHA-256 hash | SLH-DSA root key, as a `did:key` |
| Changing keys | impossible | rotation keys, recovery window | pre-rotation | pre-rotation of an SLH-DSA root | the root issues and revokes signing keys |
| Everyday signatures | Schnorr | P-256, secp256k1 | algorithm-agile | Schnorr or ML-DSA | Falcon-512 |
| Rests on | elliptic curves | elliptic curves, one server | the chosen algorithms, witnesses | SHA-256 for identity, lattices or curves for posts | SHA-256 for identity, lattices for posts (ML-KEM for encryption) |
| Identity document to fetch | none | yes, from the directory | yes, the key log | yes, a key-state record | none; one key record per signing key |
| Content protocol | yes | separate (AT Protocol) | none | Nostr | Nostr-shaped |

## Open questions

1. **Encryption.** ML-KEM is a lattice scheme, like Falcon.
   Alternatives include a hybrid with HQC, or HQC alone, once standardized.
2. **MLS for groups:** the cipher suite and record kinds.
3. **Blossom authorization** uses Nostr-signed events and needs an Ankh
   equivalent ([to do](todo.md#media-uploads)).
4. **Standard kinds.** Who publishes the definitions of common kinds, such as
   posts, follows and reactions, and the conventions for the field names
   kinds share, so that apps agree on them.
5. **How ids are made.** Ids hash RFC 8785 canonical JSON. A Nostr-style array
   or a length-prefixed binary layout would leave fewer edge cases between
   languages. Records stay JSON on the wire, so this is only about what is
   hashed and signed.

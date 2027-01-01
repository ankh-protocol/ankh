# Rationale

Why Ankh is built the way it is, where someone might ask why it isn't built another way. Each
entry has a decision, the reasons for it, what it costs, and what was rejected. They follow the
order of the chapters, and the first kinds come last.

## Why now

**Elliptic curves are on their way out, and an identity that is a curve key goes with them.**

- In December 2026 the NSA [told operators of national security
  systems](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662430/nsa-advises-immediate-transition-to-post-quantum-cryptography-to-protect-nation/)
  to move to post-quantum cryptography immediately. [Five US
  agencies](https://www.nist.gov/news-events/news/2026/12/usg-follow-joint-statement-post-quantum-cryptography)
  then named what to replace first: every curve over a prime field but P-384 and P-521, and so
  Nostr's secp256k1.
- [Anthropic](https://www.anthropic.com/news/joint-statement-cryptography) and
  [OpenAI](https://openai.com/index/joint-statement-recent-advances-cryptography/) said that
  each had found weaknesses in the mathematics of cryptography in use, without saying which.
- Nothing published is a practical attack on a 256-bit curve. But an identity has to last
  decades, and on Nostr the identity is the key, so when secp256k1 falls, every account falls
  with it.

Ankh keeps "the identity is a public key, nothing to register", but that key only issues other
keys, and rests on SHA-256 alone: **A** **N**ew **K**ey **H**ierarchy.

## Identities and keys

### The root rests on SHA-256

**The root key is SLH-DSA-SHA2-128s, which is built from hashes only.**

- SHA-256 has held up for about 25 years, and quantum computers only halve its bits. Lattices
  are young, and [attacks on them](https://github.com/anthropics/formal-math/tree/main/lattices)
  are already published, though none is practical at the sizes in use.
- If the signing algorithm breaks, the root revokes those keys and the identity goes on.
- Its keys are of 32 bytes, and a key record is about 12 KB. With 256s, that would be 64 bytes
  and 40 KB.

Rejected: a lattice or curve root.

### One root, for good

**Whoever holds the root controls the identity. It can't be replaced, and losing it is final.**

- A move to a new root that's signed after a break proves nothing, as the forger can sign one
  too. One prepared before can be forged later with an old date.
- Each device has a signing key of its own, so losing a device costs one key.

Rejected: recovery, thresholds, several roots and witnesses. Each adds rules, and things to
fetch.

### Key records, no identity document

**A record names the key that signed it by a CID, and the key is in a key record, fetched once**
([01 §4](../spec/01-keys.md#4-key-records)).

- There's no log, directory or witness to ask.
- The name is of the author and the key together. Of the key alone, two identities could have
  key records at one slot, and whoever looks one up could get a stranger's.

Rejected:

- An identity document or key log, as in did:plc and KERI.
- A label in key records, such as "Phone". Only the owner needs it, but everyone could read
  which devices and apps someone has, for good.

### Identities are DIDs

**An identity is written as a `did:key`, and nothing else is.**

- The key's type is inside it, so a new type of root changes no identity's form. Other DID
  methods can come later.
- Signing and encryption keys are bare keys, so a person and their phone's key never look alike.

Rejected: `did:key`'s DID document, which can't express delegation to signing keys.

### Falcon-512 for signing keys

**Round 3 Falcon-512 signs records.**

- Its signatures are 666 bytes, and quick to check. ML-DSA-44 would add some 2.3 KB to every
  record.
- FN-DSA, its standard, isn't published yet, and NIST
  [proposed](https://groups.google.com/a/list.nist.gov/g/pqc-forum/c/7z-y5qp-W2Y) different
  arithmetic for it, so libraries named after it are guesses. It can come later as another type
  of key.
- Signing uses floating point, which can leak the key through timing. That risk is on a key that
  can be revoked.

The cost: there's no other. If Falcon breaks, identities survive, but nobody can sign safely
until software takes another type.

Rejected: SLH-DSA to fall back on. Its signatures are 7,856 bytes, and what's allowed gets used.

### Signing keys are random

**A signing key isn't made from the identity's seed, as its other keys are**
([01 §10](../spec/01-keys.md#10-the-seed)).

- The same seed gives different Falcon keys in different implementations.
- Two devices with one seed might both take key 0, and revoking one's would revoke the other's.
- Nothing is lost with one: what it signed stays valid, and the root issues another.

### The seed is 24 bytes of text

**`ankh-secret:` and 36 characters, in every app** ([01 §10.1](../spec/01-keys.md#101-as-text)).

- One guess tries every identity at once. With 2³³ of them, 128 bits would leave 2⁹⁵ guesses for
  somebody's, and an identity can't be moved. 192 leave 2¹⁵⁹.
- With its check, it's exactly 36 characters: short enough to write down, and a typing mistake
  shows.
- Its start says what it is, to people and to software that looks for leaked secrets.

Rejected:

- **BIP-39 words.** Wallets would take them, and so would whoever asks for "your 12 words".
- **A passphrase over it.** Forgetting it would lose the identity.

### A signing key can be pasted into an app

**`ankh-key:`, with the key's name and its private key**
([01 §11](../spec/01-keys.md#11-a-signing-key-as-text)).

- Where there's no signer, people will paste something. If apps asked for the seed, they'd have
  the whole identity for good. This key ends, and can be revoked.
- Only the seed is called a secret in its scheme, so an app that asks for a key isn't given it.
- It starts with the key's name, as a private key doesn't say whose it is.

The cost: encryption keys are the same everywhere, so an app that was given one can read on
after its signing key is revoked.

Rejected: a link that opens an app. Links are kept in histories and sent to servers.

### Keys can be limited

**The root can limit a key with `allow`, a filter that every record it signs must match**
([01 §4.1](../spec/01-keys.md#41-limited-keys)).

- A key that leaks can do only so much. Relays check that against the key record they fetch
  anyway.
- The limits are hashed into the key's name, so no relay can see looser ones.

The cost: limits are public.

Rejected: sending every record through a signer.

### What a stolen key did can be undone

**Once a key is marked compromised, relays take nothing more from it, and undo what they
received from it after the time the root gives**
([01 §8](../spec/01-keys.md#8-what-relays-and-clients-do)).

- A thief can write any date, so only when a relay received a record says anything.
- Without undoing, whoever had a phone for an hour could delete years for good. So relays keep
  what's deleted for 30 days, out of sight, and what's replaced too, or a thief would edit
  everything instead.
- One time undoes everything, of any kind. It's in the record that revokes the key anyway, and
  can be corrected.
- The root says it, as a thief may have two signing keys.

The costs: what the author did with the key after that time is undone too. Relays that got the
records later undo more. After 30 days, what was deleted is gone.

Rejected:

- **A list of what to undo, or of what to keep.** A thief can sign thousands, and the root would
  have to name each.
- **Going by the dates in records.** A thief would put theirs before.
- **Removing all that the key signed.** Its author would lose everything.
- **Showing the author what was deleted.** Until the key is revoked, the thief is the author.

### A ratchet, not a freeze

**A version further along a kind's `ratchet` is current, whatever the dates**
([03 §6.1](../spec/03-definitions.md#61-ratchet)). So a device with a fast clock can't bring
back a revoked key, and one key record says all there is to know of a key.

Rejected: no edits after a version that matches a condition. "After" is the order versions
arrived in, which differs between relays, so they'd disagree for good.

## Records

### A body object instead of tags and content

**A record's content is one JSON object, typed by its kind**
([02 §3](../spec/02-records.md#3-the-body)).

- Positional tags push structure into JSON inside `content`, where relays can't see it.
- One dotted path names a field in the record, in queries and in the index.

### A closed envelope

**Members at the top level belong to the protocol, and all are hashed but `id`, `work`, `sig`
and `meta`** ([02 §2](../spec/02-records.md#2-the-envelope)).

- Kinds' fields there would take names the protocol may need later.
- `id`, `work` and `sig` can be checked against what's hashed. What must be taken on a relay's
  word is in `meta`, and is never part of a record.
- Relays refuse members they don't know, rather than store what they can't enforce.

Rejected: an object for whatever apps like to add, hashed or not. Everything would end up there,
unchecked and unindexed. An app makes a kind of its own.

### Client and source are members

**The app that made a record and what it's a copy of are named in the envelope, by URI**
([02 §2.9](../spec/02-records.md#29-client), [02 §2.10](../spec/02-records.md#210-source)).

- They mean the same whatever the kind. As fields, only the kinds that thought of them would
  have them.
- Bridges copy what people post elsewhere. Without `source`, an original and its copy both turn
  up in a feed. The original is what's shown, so claiming to be a copy only hides the claimant.
- A URI is one string to filter by, and where to look up the app's current name.

The cost: `client` shows everyone which apps someone uses, so people can turn it off.

Rejected: the app's name and URL in each record. Anyone can write any name, and it goes out of
date.

### Work outside the id

**Neither `id` nor `sig` covers `work`, so anyone can add work to a record**
([02 §7](../spec/02-records.md#7-proof-of-work)).

- People move, and take years of records with them. If work changed their ids, a relay that asks
  for more couldn't take them, as replies and links name them by those.
- It takes no key, so an app adds work without asking the signer, or the root, again.
- It costs as much, as the hash covers the `id`.

The cost: work doesn't show that the author did it. It's a price for a relay to ask, and no
more.

Rejected: a nonce in the `id`, as in NIP-13, and asking less of records that say they're old, as
anyone can date one back.

### Proof of work that graphics cards do little faster

**Work is the leading zero bits of a HashWX hash, and is kept under its algorithm's name**
([02 §7.1](../spec/02-records.md#71-hashwx)).

- A graphics card does SHA-256 about 150 times as fast as a browser, so no number of bits
  hinders a spammer and spares a phone. With HashWX it's [about
  twice](https://github.com/tevador/hashwx/blob/v1.0.0/doc/design.md), as it runs small random
  programs, which processors are good at.
- In a browser, 16 bits take some 0.2 s on a laptop, and 20 bits 3 s. Checking takes 0.02 ms.
- HashWX is from 2026, and may turn out to be easy on some hardware. As proofs are named and
  outside the `id`, old records can be given another, and relays can ask for either while
  clients move.

The cost: browsers without WebAssembly are some 100 times slower, so relays that ask for much
offer a page as well.

Rejected: RandomX, Argon2 and Equihash, which are slow to check or fast on graphics cards. And
several algorithms from the start, as a relay is as strong as the weakest it takes.

### What relays know goes in `meta`

**`meta` has what a relay computes, and `meta.seq` puts what it stores in one order**
([02 §4](../spec/02-records.md#4-meta)).

- `published` is the author's claim, so "what's new since" can't be asked by it. `meta.seq` only
  goes up, so a client reads on from where it stopped.
- The order settles races without the relay knowing what they're about, as between members of an
  encrypted group.
- Numbers come from the clock, as a relay that counted 1, 2, 3 and was restored from a backup
  would give numbers again that clients have read past.

The cost: a relay of many servers has to agree on its numbers.

Rejected: sorting by time received, as two records can arrive in one millisecond, and clocks are
set back.

### References are URIs

**Whatever a record refers to, it names by one URI, compared as a string**
([02 §5](../spec/02-records.md#5-uris-and-references)).

- Records, people, web pages and Nostr events go in the same field, and one condition finds or
  joins them.
- Hints of where to find something can't be part of the string. They're in `refs`, or in a link,
  which is the URI with relays after a `?`.

The cost: anyone can put any relay in a link, to learn who opens it, so clients wait until its
user does.

Rejected: an object of author, kind and id, which took three conditions to search for.

### Unsupported, not invalid

**A form that software doesn't know is unsupported**
([02 §8](../spec/02-records.md#8-validation)). Otherwise each new algorithm would make records
malformed to older software. Only the forms needed to check a record count. Anywhere else, a
value need only be well-formed.

## Kind definitions

### Kinds are definitions, named by their hash

**A kind is the CID of a definition, which says what its records hold and how relays treat
them** ([03](../spec/03-definitions.md)).

- There's no registry, and there are no collisions.
- Relays check and index kinds that were written after the relays were.
- A kind never changes under its records.

The cost: 59 characters per kind, and a definition sent with every record.

Rejected: Nostr's numbers, which need a registry, and AT Protocol's NSIDs, which resolve through
DNS and so can change.

### What's in the protocol, and what's only a kind

**If someone else could have published it as a kind, and every relay and signer would work the
same, it isn't part of the protocol.** That leaves seven kinds in it
([03 §9](../spec/03-definitions.md#9-the-protocols-own-kinds)), which rules name. A rule that
named any other, such as a post, would make that kind part of the protocol, and nobody could
replace it.

### A record has only what its kind names

**No body, object or union takes a member that the definition doesn't name**
([03 §5.13](../spec/03-definitions.md#513-object)).

- A misspelled field is refused, not stored where nobody sees it.
- Nostr's clients add tags of their own to notes and profiles. Here such a field couldn't be
  checked or indexed, and everyone would load what every app left there.
- What an app adds is a kind of its own, beside the record, which has its own permission and
  isn't lost when another app edits.

The cost: a field that catches on needs a new version of the kind ([Kinds over
time](design.md#kinds-over-time)).

### The schema of definitions is final

**A definition that breaks the schema is invalid, and no later version adds to it**
([03 §8.2](../spec/03-definitions.md#82-a-definition)).

- A definition says what relays must enforce, such as who may read a record. A relay that
  understood one in part would break its promises.
- Every relay reads every definition, so any kind works on all of them.
- One that writes out a default is invalid too. It would mean the same with another id, and a
  tool that fills in defaults would do that unnoticed.

The cost: what's missing at release stays missing.

### Patterns are safe, and unions name their variant

**Checking a record costs little, whatever its definition says**
([03 §5](../spec/03-definitions.md#5-types)). Relays run strangers' definitions against
strangers' records. So patterns are I-Regexps, matched in linear time, and a union's value says
in `variant` which it is, so there's nothing to search.

Rejected: JSON Schema, whose `anyOf` searches, and JTD, which has no lengths, ranges or
patterns.

### Kinds say when the root signs

**`key` `root` in a definition has the author's root sign its records**
([03 §3.11](../spec/03-definitions.md#311-key)).

- A stolen device could otherwise publish an encryption key of the thief's, and what people send
  from then on would be sealed to that.
- Signers never use the root for an app, whatever the kind, as a person can't tell an app's
  encryption key from their own.

The cost: changing an encryption key takes the root. `homes` doesn't, as another signing key
puts right what a thief did to it.

### A filter in a record isn't a query

**The type `filter` looks like a query's `where`, but is defined by itself, with fewer
operators** ([03 §5.17](../spec/03-definitions.md#517-filter)).

- A key's `allow` decides which records are valid for as long as they exist. If it were whatever
  a query is, queries could never change.
- `$not` around `$elemMatch` also matches a record with no values, and so allows more than it
  seems to. `$only` is there instead.
- A name that software doesn't know makes a record unsupported, so operators can be added, and
  nobody gets around a limit by it.

The cost: relays take a key whose limits are misspelled, which then signs nothing they accept.

## Versions and deletion

### The latest version wins

**The current version is the one with the latest `updated`**
([04 §1](../spec/04-versions.md#1-addresses-and-versions)). Every store agrees on that, in
whatever order versions arrive. Most lost edits are avoided by small records: each follow,
repost and mute is one of its own.

Rejected: a graph of versions with merges. History had to travel whole, and two merges made a
new fork.

### An expired version isn't undone

**When an address's current version expires, the one before it doesn't come back**
([04 §4](../spec/04-versions.md#4-expiration)).

- Relays may drop old versions at once, or keep them for years. If one came back, it would on
  some and not on others.
- Someone who says until when an edit holds hasn't asked for the old text again.
- Anyone can send a relay an old version, so it remembers that a later one expired.

The cost: a relay that never had the version that expired still gives the one before. To be sure
that something goes, delete it.

Rejected: bringing back the one before. Every store would have to keep it until then.

### An edit can say what it replaces

**A request to publish may name the version its record replaces, and a relay where another is
current refuses it** ([07 §2.1](../spec/07-relays.md#21-replacing-a-version)).

- The second of two edits is stopped before it undoes the first, while its app has both.
- It's in the request, not the record, as it's a question about one relay at one moment. So
  copies between relays are taken in any order.

The cost: two devices that reach different relays both succeed.

Rejected: a signed list of versions replaced. Relays with different versions would disagree on
whether the record is valid.

### Any kind may delete

**A field with `deletes` deletes what it names, in a kind of any definition**
([04 §5](../spec/04-versions.md#5-deletion)).

- If relays knew one kind for it by its id, a better one would do nothing on older relays.
- It gives nobody new power, as the kind of what's deleted says who may.
- What the author may not delete stays, and the deletion is valid. So nobody needs the
  definition of another kind to check one, and whether it's valid never depends on what else
  a relay has.

The cost: signers must look in the definition to warn, and whoever names another's record gets
no error.

Rejected: refusing a deletion that names an address its author may not delete. It would take
the definition of each address's kind, in every request that deletes.

### Deleting everything takes the root

**One record deletes all an identity published, and only the root can sign it**
([04 §5.1](../spec/04-versions.md#51-deleting-everything)).

- Being forgotten has to be final, and theft has to be repairable. A relay can't tell which of
  the two a signing key's record is. The root tells them apart.
- One by one, people can delete only what they find, and the deletions list all they had.

The cost: whoever has lost their root can delete only what they can name.

Rejected: letting any key do it, with signers that always ask. A thief's signer doesn't.

## Encoding

### CIDs, in one form

**Every hash is a CID: `raw`, SHA-256, lowercase base32, and never another base**
([05 §2](../spec/05-encoding.md#2-hashing)).

- It names its hash function, so SHA-256 can be replaced without changing the form of ids.
- `raw` is what `ipfs add` and AT Protocol's blobs give for the same bytes, and Ankh's objects
  have no links for another codec to describe.
- Another base would be another string, which breaks joins, sorting and caches. Base32 survives
  lost case and selects whole on a double click.

Rejected: hex digests, which don't say what they are; truncated hashes, as quantum computers
halve their bits; and base58, which takes 280 ms for one SLH-DSA signature.

### Keys are multibase strings

**A key is its type and its bytes, in one string** ([05 §5](../spec/05-encoding.md#5-keys)).
`publicKey` holds one, and `key` the CID that names one.

Rejected: JWK. It has no settled names for these algorithms, and gives a key many forms, where
slots need one.

## Encryption

### Encryption is ML-KEM-1024 alone

**There's no elliptic curve beside it** ([05 §4](../spec/05-encoding.md#4-algorithms)).

- Whoever copied something sealed can wait for a better attack, so the margin has to be there
  from the start. After [the attacks of November 2026](https://cirg.org/statements/1),
  cryptographers advise the highest level that an application can support.
- A curve would be a backup that quantum computers break, and ordinary ones may.
- Little is sealed, and opening takes under a millisecond.

The cost: nothing stands behind ML-KEM. A break years from now opens what was sealed.

Rejected: X-Wing, which adds a curve to ML-KEM-768, and takes nearly four times as long to open.
And ML-KEM-768 alone, which saves some 500 bytes.

### One cipher, and one way to encrypt

**Everything but pushes is ChaCha20-Poly1305 under a key used once, and what people keep for
themselves is sealed to their own encryption key**
([06 §2](../spec/06-encryption.md#2-sealing)).

- A nonce used twice breaks the cipher. With a new key for each message, there's none to get
  wrong.
- A ciphertext starts with its type, one code for all of how it's made. So a new way can come
  later, and an app can say that it needs an update, rather than that something is corrupt.
- Encrypting takes only a public key, so clients do it, and signers only decrypt.

The cost: some 1.5 KB more than a symmetric box for what one keeps.

Rejected: a symmetric key for one's own data. It could never be changed, and whoever stole it
opened everything.

### Encryption keys are kept

**An encryption key is replaced only if it leaks, and old ones are never thrown away**
([06 §1](../spec/06-encryption.md#1-encryption-keys)).

- People expect to open their old messages. An old key thrown away takes with it all that was
  sealed to it.
- Each key has a record of its own, so whatever is sealed can name its key even once that's
  replaced.
- Each type has a latest of its own, so whoever moves to a new algorithm still hears from older
  apps.

The cost: a leaked key opens everything ever sealed to it.

Rejected: a new key each month, with the old ones deleted. It protects only what's truly
deleted, on every device.

### Encrypted and sealed fields are typed

**A kind says which fields are encrypted and what's in them, and permission to decrypt is for
one kind** ([03 §5.19](../spec/03-definitions.md#519-encrypted),
[03 §5.20](../spec/03-definitions.md#520-sealed)).

- On Nostr, "always decrypt" covers everything, so an app that may read its settings may read a
  wallet's seed too. Here a user is asked about one kind, by name.
- The author, kind and field are bound to the ciphertext, so an app can't put a stolen one in a
  record of a kind it may decrypt.
- For something sealed, permission is for the kind inside. Signers know such fields by the
  definition, so anyone can make another kind of [wrap](../kinds/wrap.md).

The cost: relays see the kind, and so who uses which app.

Rejected: one kind for all apps' data, with a label inside. Nothing would say what's in it, and
two apps may choose one label.

### Encrypted files have a secret each

**A file is encrypted under a key of its own, which the record that names it holds**
([06 §3](../spec/06-encryption.md#3-encrypted-files)).

- One copy serves every reader, as each has the record.
- It's in chunks, so a video plays before it has all arrived, and no byte is used unchecked.
  NIP-17's way, one box for the whole file, allows neither.
- It's padded, as an exact length is enough to recognize a known file. That adds at most 6.3%.

Rejected: a key made from the file's hash, so that equal files are stored once. It tells the
server who has a file it knows.

## Relays

### A relay is an origin, and says where its endpoints are

**A relay's URL has no path, and its document at `/.well-known/ankh/relay.json` says where the
rest is** ([07 §1.2](../spec/07-relays.md#12-endpoints)).

- One domain can be someone's website and their relay.
- It's short enough to say, and there's no path to forget.
- An origin has one operator, certificate and set of permissions, and tokens are for one too.
- A protocol [mustn't fix paths on others'
  servers](https://www.rfc-editor.org/rfc/rfc8820#section-2.3), but may have one under
  `/.well-known/`. Clients need the document anyway.

Rejected: a URL for each service, on hosts of their own. Every client would have to ask what
that means for tokens and trust. And endpoints under `/.well-known/`, which isn't for a site's
own API.

### HTTP instead of WebSockets

**Relays speak plain HTTP, in JSON, and a subscription is a query with
`Accept: text/event-stream`** ([07](../spec/07-relays.md),
[08 §10](../spec/08-queries.md#10-subscriptions)).

- Browsers and CDNs can cache queries, as each has one URL.
- A stream sends what's stored and then what's new, so there's no gap between the two.
- Compressed, a page of posts in JSON is within 1% of the size in binary, as signatures are most
  of it.

Rejected: WebSockets, which can't be cached, and need framing and authentication of their own.
And an endpoint for streams, whose gap every client would have to close.

### A definition travels with every request

**A request to publish or to sign carries the definition of the record's kind, and is refused
without it, even by a relay or signer that has it**
([07 §2](../spec/07-relays.md#2-publishing-records),
[14 §2.3](../spec/14-signers.md#23-definitions)).

- Leaving it out fails on the first relay a developer tries, not only on those that don't know
  the kind.
- A signer needs no network, and tells no relay what its user is about to sign.
- A relay stores a definition only with a record it took. Sent alone, they'd be storage that
  anyone could fill.

The cost: 0.1 to 1 KB more in each request, compressed.

Rejected: an error that asks for a definition, and a retry. It's seldom needed, so clients would
leave it untested.

### A high floor

**Every relay supports everything that the specification says of relays**
([07 §5](../spec/07-relays.md#5-what-every-relay-supports)).

- Apps build for what the weakest relay does. On Nostr, search and counts are extras.
- What a relay asks, whom it lets in and what it keeps stay its own choice, as those are its
  costs and its community.
- So its document says only what differs ([10 §1](../spec/10-policy.md#1-relay-information)). A
  list of what's supported, as NIP-11 has, invites leaving things out.

The cost: a relay is harder to write.

### Relays hold what is scheduled

**A scheduled record is an ordinary one with a later time, which a relay keeps to itself until
then** ([07 §7](../spec/07-relays.md#7-scheduled-records)).

- Something has to be running when the time comes, and a phone may not be. The record goes to
  the relay anyway.
- Other relays refuse it before its time, if it leaks.

The cost: the relay reads it early, and has it signed even if it's canceled.

Rejected: a service with a key of its own, which is one more thing to trust and does what the
relay does.

## Queries

### Queries modeled on MongoDB's

**Filters are in a language that developers know, over members and body paths**
([08 §2](../spec/08-queries.md#2-filters)).

- Nostr's can't say "and", "not", or ranges.
- The bounds of one range must be met by one value, unlike MongoDB's, so an index can use both.
- What could match nothing is an error where the relay can tell. An empty answer looks as if
  nobody had written anything, and developers would believe it.

Rejected: aggregation. Its cost has no bound, and it can't be kept live.

### Queries can be replaced

**What a query at `/query` means never changes, but it can be added to. A language that breaks it
goes at another endpoint, which the relay's document names**
([07 §1.2](../spec/07-relays.md#12-endpoints)).

- Nothing signed is a query, so relays can have both, and drop the old one once few use it.
- As unknown names are unsupported, an app can tell an older relay from its own mistake, and ask
  for less.
- Apps that are never updated have to know from the start that they can be too old, or they'd show
  an empty feed.

The cost: a misspelled name gets the same answer as a new one, so the message has to name it.

Rejected: a version in each query. A new language would have to keep the form of the old.

### Clients say what they can check

**Each query's `accept` lists the types of identity, key and CID that the client supports, with
defaults that never change** ([08 §7](../spec/08-queries.md#7-accept)). So old clients get only
what they can check, and whoever looks for an encryption key gets the latest that they can
encrypt to.

Rejected: conditions in `where`, as whoever left them out would get everything.

### Includes

**A query can ask for the records its page leads to, such as quotes, profiles and keys**
([08 §9](../spec/08-queries.md#9-includes)).

- Otherwise a client can't ask for the profiles until it has the posts, and each such step is a
  round trip. Simulated on a phone's connection, a first load took 418 ms and not 436, and its
  first post 123 ms and not 221.
- Each is a lookup, so what it finds is bounded by the page. "The comments on each post" could
  be any number.

The cost: every relay has to do it, and what the client has is sent again. With keys and
profiles kept, going without is faster. It has yet to be tried in a real
client.

### Relays rank by fields of their own

**A relay can say of a `meta` field of its own that queries may sort by it**
([02 §4.8](../spec/02-records.md#48-a-relays-own)).

- What's popular takes knowing who reacted to what, and whom to believe. Any one formula would
  be gamed, so each relay has its own, and people choose the relay.
- As a sort, it goes with every filter, search and join.
- One that favors the new needn't change as time passes: `log2(score) + published ÷ day` gives
  the same order as a score that halves every day. So pages don't move by themselves.

Rejected: an endpoint for feeds, which would need filters, pages and includes of its own.

### A count is one relay's

**Relays answer with a number, and a client that asks several shows the largest**
([08 §11](../spec/08-queries.md#11-counts)).

- Relays hold the same records, so counts can't be added up. Reactions and follows go to the
  homes of whom they're about, so one of those has nearly all.
- `"distinct": "author"` counts people, and `by` counts for each post of a page at once. More
  than that, such as the most used topics, no index answers.

The cost: a count is too low where no relay has everything, as for a web page.

Rejected: HyperLogLog, as in NIP-45. Authors choose their ids, so anyone can make a few hundred
records count as millions.

### Relays compare by ranges of time

**A count can be split into ranges of time, each with a fingerprint, and a relay finds what it
lacks where they differ** ([08 §11.1](../spec/08-queries.md#111-splitting-by-time)).

- Following by `meta.seq` can't find what was missed before.
- What relays lack is mostly recent, so by time it's in one place. To find 100 records of 10,000
  took 44 KB, and 353 KB with buckets by hash.
- Each step is a query of its own, so a relay keeps nothing for whoever asks.
- Fingerprints are made of pieces that end where an id says so. A new record changes one piece,
  so a relay that keeps them splits a million records in 0.02 s.

Rejected: NIP-77's Negentropy, which is the same idea in a binary message of its own. And a sum
of the ids' hashes, as whoever chooses ids can make others with the same sum.

### Readers, and unlisted records

**A kind can say who alone may read its records, or name a value one must know to find them**
([08 §12](../spec/08-queries.md#12-readers)).

- Without readers, anyone could ask a relay who receives private messages, how many and when.
- With readers, the relay knows who talks with whom. People who share a secret show only a value
  made from it.
- A query has to name the kind, so no other query's answer depends on who asks. Without
  authentication it's refused, or an app that forgot would say that there are no messages.

The cost: a signer with many apps needs a subscription for each, as a request authenticates one
identity.

## Authentication and relay policy

### One way to sign in, anywhere

**An `auth` record names a service by its URL, and relays are one such service**
([09](../spec/09-authentication.md)).

- It's for the service and not for one request, so one signature does for 10 minutes. It can be
  bound to one request, or to some operations, for what a stolen token shouldn't do. Both are
  there from the start, as a service that didn't check them would take a narrow token as a wide
  one.
- A service needn't ask a relay. The client brings the key record, which proves itself, and in
  the same way the one that revokes a stolen key.
- The token is the whole record, so it's checked as any record is.

The cost: a stolen key works at a service until the user next signs in there, or its `until`.
Passwords and passkeys are no better.

Rejected: services that ask the user's homes, or a relay that the client names. They'd fetch
URLs that strangers give them, and a thief would name a relay that hasn't heard.

### Rules for records are filters

**A relay says what it takes, and for how much work and how long, by filters**
([10 §1.1](../spec/10-policy.md#11-which-records-it-takes)). Clients have these already, for a
key's `allow`, and so know before they do work or sign. The first match decides, so there's
nothing to combine.

Rejected: a list of kinds, and a member for each other thing that a rule may depend on. They
can't be combined.

### Challenges, asked of identities

**A relay can refuse any request with challenges, any one of which lets it through, and what it
grants goes to an identity** ([10 §2](../spec/10-policy.md#2-challenges)).

- A page at a URL can ask for a captcha, a payment or an invite, so the protocol needs no type
  for each. A phone can solve a captcha instead of doing work.
- Nothing comes back to the client, so there's no token to steal or share.
- What's asked rises by a bit a minute at most, and work done to what was asked in the last 10
  minutes counts, or a phone's minute of work would be lost.

Rejected: ways to pay in the challenge itself. A relay would make and watch an invoice for
everyone it refuses.

### The user signs in only where it matters

**Clients don't authenticate as the user unless what they ask for depends on it, and otherwise
make an identity for the relay** ([09 §7.1](../spec/09-authentication.md#71-as-whom)).

- Authentication hides nothing from the relay. It adds a lasting identity to a network address,
  with a signature that the relay can show others.
- Making identities is where a scraper or spammer starts, so there relays ask the most.

Rejected: no authentication at all. Anyone could then list who gets private messages.

## Homes

### Homes, not a relay list

**An identity names at most three relays, each of which holds everything it publishes**
([13](../spec/13-homes.md)).

- Nostr's lists say where someone's events are, where to reach them and what their app reads
  from. Apps overwrote each other's, lists grew to hundreds, and clients waited for the slowest.
- As each has everything, one that answers is enough. Whoever writes to a home finds out first
  that it's gone, and can replace it.
- What an app reads from is its own setting, and isn't published.

The costs: most people will keep the homes their first app suggests, so a few relays will have
most of them. What protects people is that leaving takes a copy and one record.

Rejected: one home, which could hide its users or take them down with it. And homes in the key
record, which only the root could change.

### Homes follow for their users

**A home gets what those its users follow publish, from their homes**
([13 §4.1](../spec/13-homes.md#41-what-a-home-gets-for-its-users)). Otherwise a feed is only
full at a relay that nearly everyone uses.

- Simulated with 100,000 people at 1,000 relays, a user's home had 22% of what those they follow
  publish. If clients also sent it to the homes of those who follow each other, it was 74%, and
  all of it if homes get it.
- If clients pushed, a phone would send each record to 37 homes for half of all people. And a
  relay that takes what it's sent can't tell a friend's post from spam.
- It's small for small relays: one with 52 users took 110 MB a day, and 3% of a processor's
  core.
- It's a SHOULD, as a relay for a topic or for files has no use for it.

The cost: a big relay takes in nearly everything.

Rejected: apps that ask everyone's homes when a feed is opened, as the slowest decides. And a
big relay in the middle, as whoever runs it decides what everyone sees.

### Private groups are encrypted

**Relays keep no group's records for its members alone. A private group is a
[Room](../kinds/room.md), which relays can't read.**

- Every relay a group is on could leak what it keeps from others, with signatures that prove who
  wrote it. People would take it for private.
- Who may read would depend on other records at the time of asking, so queries, deletions,
  limited keys and signers would each need rules for it.

The cost: a room takes up to 64 people. Nothing is for larger communities yet.

Rejected: groups that a relay owns, as in NIP-29. The group is gone with it.

## Signers

### One interface for signers

**One set of requests, permissions and errors, which every transport carries as they are**
([14](../spec/14-signers.md)).

- Nostr has four signer interfaces, each different.
- There's no current account, as every request names an identity.

The cost: a page writes `signer({ method: 'sign', params })`, not `sign(…)`.

### Only the client shows a pairing link

**An app shows the link and a signer takes it, never the other way round, and what the app asks
for is on a relay, encrypted** ([Pairing](../kinds/connection-message.md#pairing)).

- With links from either side, as Nostr has, an app that shows one can't pair with a signer that
  only shows the other.
- On one device, the app's link opens the signer.
- Permissions need the definitions of their kinds, which don't fit in a code to scan.

The cost: someone can be sent a link to let a stranger's app in, so signers always ask, and warn
of it.

### Signers may have a Nostr key

**A signer may give each identity one Nostr key, and sign Nostr events with it**
([14 §6.3](../spec/14-signers.md#63-the-nostr-key)).

- People on Nostr can bring their key, and one app can post to both.
- The default is derived, so it's the same in every signer. No record is signed with it, so the
  identity is as safe as before when its curve falls.

The cost: permission to decrypt covers all of someone's messages on Nostr, and signers must say
so.

Rejected: apps that derive a Nostr key themselves. Each would have another, and hold it.

## Push notifications

### Push is Web Push

**An app registers queries with the relay, which sends what matches by Web Push, and Apple and
Google are behind a gateway** ([12](../spec/12-push.md)).

- The relay checks each record against open subscriptions already. An app's own server would
  have to sign in as each of its users to hear of their messages.
- Only an app's developer may push to it on Apple's and Google's services, so something of
  theirs has to be in the way. This way it keeps nothing, and can't read what passes.
- Web Push uses P-256, but its key also comes from `auth`, 16 random bytes that only the app and
  its relays have. So what's recorded stays safe if P-256 breaks.
- The app makes the key that pushes are signed with, as a browser ties a subscription to one,
  and an app has several relays.

The cost: whoever can forge a relay's TLS certificate while an app registers gets `auth`.

Rejected: ML-KEM inside as well, which takes 1,568 of a message's 2,697 bytes. And relays that
send the record to any URL, as whoever answers there reads it.

## Files

### Relays store records, files or both

**There's one kind of server, a relay, and what it stores is its choice**
([11 §1](../spec/11-files.md#1-relays-that-store-files)).

- A server for files needs all that a relay has but queries: tokens, key records, challenges,
  errors. With a name of its own, each would be defined twice.
- It isn't required, as files take a thousand times the disk and bandwidth, and bring other law.
- One for files alone refuses queries. With an empty answer, a reader would think that someone
  never posted.

### Files of its own, and not Blossom's

**A small HTTP API puts files at `/files/<cid>`** ([11](../spec/11-files.md)).
[Blossom](https://github.com/hzrd149/blossom) has the right idea, files by their hashes on
servers that don't matter, but its tokens are signed on an elliptic curve. With those replaced,
none of its servers or clients would have worked as they were.

- Reading takes no token, so a picture can be an `<img>`, and any cache can have it. What isn't
  for everyone is encrypted.
- A file's type is what its bytes show, so nobody can have a relay call your picture a web page.
- Files are kept for people, so deleting one takes it only from whoever deletes it.
- Relays don't change files, as a resized picture has another hash.

The cost: text, JSON and Android packages don't show what they are.

Rejected: an extension in the URL. Each file would have as many URLs as there are extensions,
and whoever writes the link would say its type.

### A relay can be on Nostr too, at the same host

**A relay's Nostr URL is its URL, with `wss` for `https`**
([07 §5.2](../spec/07-relays.md#52-relays-that-are-on-nostr-too)). A Nostr relay's URL is in
people's lists and links, and one that becomes an Ankh relay too keeps all of them. Nothing of
Ankh's is where Nostr's is, so a proxy can send each to its own program.

Rejected: turning events into records as part of it. That's a bridge, which anyone can run.

## Live channels

Chapter 15 is an experimental draft, and may change or go when the rest no longer can.

### Messages aren't records

**Each participant signs one record on joining, and what follows is bytes under symmetric keys**
([15 §1](../spec/15-live.md#1-how-it-goes)). A signature is 666 bytes, and a voice is 50 messages
a second of some 80 bytes each.

The cost: those there know who sent what, but can't prove it to others, as in speech. What has to
be proved, such as the result of a match, is a record.

Rejected: signing every so often, for what was said since. What's said until the next signature
would be by nobody.

### The relay delivers bytes, and no more

**A message is to everyone or to some, and is reliable or may be lost. The relay knows of nothing
else** ([15 §5](../spec/15-live.md#5-messages)).

- Whoever wants something asks who has it, so nobody makes, encrypts or sends what isn't wanted.
- A game's own program can send each player what they alone may see.
- Lanes keep a file from holding up every shot and every key.
- A relay can't tell a voice from a video, so the sender says which to leave out first.

The cost: two apps for calls share nothing unless they agree on a format.

Rejected: tracks, each with a format, that participants ask the relay for. They suit calls, and
all else had to look like one.

### One key for what's to several

**What's for one person is under a key of the two. All else is encrypted once, under a key that
everyone there has** ([15 §5.1](../spec/15-live.md#51-encrypting)). Encrypting for each reader
would have a sender upload everything as many times as there are people.

The cost: a relay and a participant together can fake a message to several. What must not be
faked can go to each alone.

Rejected: a tag for each reader after each packet, which is safe only among a few; and a signature
on each message, which is larger than what it signs.

### Every two exchange keys

**Each two make keys from a secret of each** ([15 §4.2](../spec/15-live.md#42-of-each-two)).

- Anyone in the channel has the others' hellos, and could show one as their own. Only its author
  can open what's encapsulated to its key.
- The keys are new for each session, so an identity's keys, should they leak, don't open what a
  relay recorded.

The cost: n² exchanges among n people, which take one processor some 3 seconds for 32.

Rejected: a tree of keys, as in MLS ([RFC 9420](https://www.rfc-editor.org/rfc/rfc9420)). It needs
an order of changes that all agree on, which is worth it for hundreds of people.

### Joining takes the secret alone

**Whoever opens a channel signs in, and whoever joins needn't**
([15 §3](../spec/15-live.md#3-joining)). Someone has to answer for what the relay carries, and one
is enough. If all signed in, the relay would have a list of who talks with whom.

### WebTransport, and a WebSocket where it doesn't get through

**Both carry the same messages** ([15 §6.2](../spec/15-live.md#62-transports)). Over TCP, one lost
packet holds up all that follow: with 3% lost each way, half of voice came late over a WebSocket,
and 8% late or never over WebTransport. But some networks let no UDP through, so every relay with
live channels has the WebSocket.

Rejected: WebRTC. It shows each one's address to the other, and through a server it brings keys,
formats and negotiation of its own.

### Relays may leave them out

**Live channels aren't in [the floor](#a-high-floor).** They take bandwidth that records don't, and
connections that a relay behind a CDN hasn't got, and only live apps need them.

## The first kinds

### Few kinds at first

**The kinds here are those that the protocol's rules name, and those without which two social
apps wouldn't understand each other on the first day** ([All kinds](../kinds/README.md)).

- A definition never changes, so a mistake stays in what was written with it. A kind that comes
  later costs nothing, as every relay takes it at once.
- Whoever makes an app for events or music knows best what its kinds need. One of ours would be
  taken for the right one, though nobody had tried it.
- There's none for lists. Relays couldn't check what's on one, and whoever lets an app change a
  shelf of books would let it change every other list.

The cost: two people may make a kind for the same thing. Apps then read both, until one wins.

### Posts and comments are two kinds

**A post answers nothing. A comment answers anything, and lists everything above it**
([Comment](../kinds/comment.md)).

- A feed is one condition. Nostr's kind 1 mixes both, so relays send every reply and clients
  drop them.
- One kind answers posts, articles and web pages, so a client shows comments under kinds it
  doesn't know.
- As a comment lists all above it, one query finds everything under any comment, not only under
  the first of a thread.

### Facets mark plain text

**`content` is plain text, and `facets` mark mentions, links, topics, emoji and styles in it by
code points** ([Facets](../kinds/fields.md#facets)).

- Clients that know no facets, and search, see only the words.
- There's no escaping, no dialect and no HTML. Code points can't split a character, as bytes
  can.

The cost: relays can't check offsets against the text, so clients drop facets that don't fit.

Rejected: Markdown, which would put a whole identity in the text for each mention.

### Labels, not warnings

**`labels` say what a record is, in words that clients know**
([Labels](../kinds/fields.md#labels)). A reader sets what to see once, and that can't go by a
warning in its author's own words, in any language.

### Heavy media is invalid

**An image is at most 512 KiB and an avatar 128 KiB, and all media say their size, hash,
dimensions and placeholder** ([Media and emoji](../kinds/media.md)).

- On Nostr, the bandwidth goes to pictures that other people's apps didn't compress. As relays
  check every record, an app that doesn't compress can't publish, and its developer learns that
  from the first post.
- 512 KiB fits 28 of 30 large photos at 1600 pixels wide and quality 80, and all of them at 65.
- Nobody checks the size but the reader, who stops there. An app that lies breaks its own
  pictures.
- A `file` can be of any size, and loads only when asked for.

The cost: large GIFs become videos, and bridges shrink what they carry.

Rejected: proxies that resize for readers. They see what everyone looks at.

### Custom emoji are files, named by hash

**Facets and reactions name a custom emoji by its picture's CID** ([Custom
emoji](../kinds/media.md#custom-emoji)). There are many `:blobcat:`s, and counting by name would
add them together. The record holds the picture's address, so it outlives the set it came from.

### One record of someone's reactions to a thing

**One reaction record holds all of its author's to a subject, at a slot made from that**
([Reaction](../kinds/reaction.md)).

- So every count is of people, and whether you reacted to a post is one lookup.
- How many reactions to allow is for each app, as one with a single heart and one with a row of
  emoji write the same kind.

The cost: two devices that react at once can lose a reaction.

### A follow is of any URI

**A follow has a `subject`, which can be anyone or anything with a URI**
([Follow](../kinds/follow.md)). One list holds whom people follow on Ankh, Nostr, the fediverse
or a blog, so it goes with its owner to any app.

The cost: a relay can't tell apart what is `https:`, so an app that wants only the fediverse's
gets the blogs too.

Rejected: the protocol beside the subject. It repeats what most URIs say, and one written wrong
was missing from feeds without a word.

### Mutes and reports aren't public

**Only its author reads a mute, and only its author and those it's sent to read a report. Relays
can read both** ([Mute](../kinds/mute.md), [Report](../kinds/report.md)).

- A public mute or report tells whoever it's about, who can hit back.
- Relays need mutes to leave people out of feeds and notifications, and reports to act on them.
- Their slots are random, as deletions are public. If a slot were made from the subject,
  unmuting someone would tell them that they had been muted.

### Wraps are by nobody

**A wrap's author is `did:null:null`, and what it carries is an ordinary signed record**
([Wrap](../kinds/wrap.md)).

- NIP-59 signs each with a key thrown away. That proves nothing, and here it would cost a root
  and a 12 KB key record each.
- `author` stays in every record, so queries and stores need no case for its absence. Relays
  limit the identity that sends it instead.
- Readers don't see each other's wraps, and relays can't tell that several carry one record.

The cost: relays learn the kind inside, as a filter by kind would otherwise miss wraps that
don't name it.

### A room has one secret, not a ratchet

**Wraps bring each member a room's secret, and all they say after is one record each, under that
secret** ([Room](../kinds/room.md)). There's no forward secrecy.

- NIP-17 wraps each message for each reader: 20 records of 5.3 KB in a group of 20. A room
  record is 3.1 KB, once.
- A ratchet, as Signal's or MLS's, gives each device state that mustn't be lost, copied or fall
  behind, and in Ankh each app would be another device. Few apps would do it, and people would
  send messages elsewhere, unencrypted.
- People expect a new device to have their old messages. If it can get them, so can whoever
  takes its keys.
- Each message inside is signed, as all members have the key.

The cost: whoever gets the secret reads everything under it. Replacing it ends a leak.

### The people are the conversation

**A room is named by who is in it, and that never changes** ([Other
people](../kinds/room.md#other-people)).

- Nobody can remove another, so there's no need of owners, roles, or rules for when two act at
  once.
- Two who start a conversation at once have started the same one.

The costs: with someone new, a chat starts afresh, and the same people can't have two.

Rejected: an owner, as when they're gone nobody can add or remove anyone. Groups that need one
are communities, which have no kinds yet.

## Sizes

| Object | Approximate size (JSON) |
| --- | --- |
| A short post, signed with Falcon-512 | 1.3 KB |
| A key record, signed by the root | 12 KB, fetched once per key |
| An encryption key's record, signed by the root | 13 KB |
| A room of two people, wrapped | 5.3 KB, per member, once |
| A short message in a room | 3.1 KB, however many read it |
| A Nostr note, for comparison | 0.5 KB |

Measured from the [test vectors](../ref/vectors/).

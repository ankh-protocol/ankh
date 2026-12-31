# Rationale

Why Ankh is built the way it is. Each section has the decision,
the reasons for it, and the main alternative it turned down. They follow the
order of the chapters, and the standard kinds come last.

## Elliptic curves are on their way out

**In December 2026 the case for leaving elliptic curves went from "someday"
to "now".**

- **December 2:** AI companies had disclosed discoveries affecting
  cryptography in use. The NSA
  [told operators of national security systems](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662430/nsa-advises-immediate-transition-to-post-quantum-cryptography-to-protect-nation/)
  to speed up their move to post-quantum cryptography immediately.
  [Its advisory](https://media.defense.gov/2026/Dec/01/2004039413/-1/-1/0/CSA_Immediate_Actions_Push_Toward_PQC.PDF)
  flags EdDSA and every curve but P-384 and P-521. Nostr's secp256k1 isn't on
  the approved list.
- **December 5:** Anthropic and OpenAI confirmed the discoveries were theirs
  ([Anthropic](https://www.anthropic.com/news/joint-statement-cryptography),
  [OpenAI](https://openai.com/index/joint-statement-recent-advances-cryptography/)):
  weaknesses "in the underlying mathematics", found separately. They didn't
  say which algorithms. They are moving their own systems by mid-2027.
- **December 15:** [a preprint by Kaiyi Zhang](https://hexagonmath.org/2612.02490)
  claims a subexponential, L[1/2], algorithm for discrete logarithms on any
  elliptic curve. [Another](https://hexagonmath.org/2612.03048) claimed a
  better bound a day later. Both are mostly AI-generated and await human
  review.
- **December 30:** [five US agencies](https://www.nist.gov/news-events/news/2026/12/usg-follow-joint-statement-post-quantum-cryptography)
  named what to replace first. Every curve over a prime field but P-384 and P-521 is to be
  "quickly transitioned": P-256 and Ed25519 by name, and so secp256k1 too. NIST
  [deprecated curves under 384 bits](https://csrc.nist.gov/News/2026/accelerating-cryptographic-algorithm-transition)
  the same day. It disallows them after 2027, but for old signatures and what's already
  encrypted, and deprecates the larger ones after 2028. Nobody has said how much an attack costs.

Nothing published is a practical attack on a 256-bit curve. But an identity has to
last decades, and one that is a curve key can't be upgraded.

## The lesson from Nostr

**On Nostr the identity is the key, so it dies with the algorithm.** When
secp256k1 falls, every account falls with it. Ankh keeps "the identity is a
public key, nothing to register", but that key only issues other keys, and
it rests on SHA-256 alone: **A** **N**ew **K**ey **H**ierarchy.

## Identities and keys

### The root rests on SHA-256

**The root key is SLH-DSA, which is built from hashes only.**

- SHA-256 has held up for about 25 years. Quantum computers halve its bits
  (Grover). They don't break it outright (Shor).
- Lattices are young, and attacks on them are already published.
  [Anthropic's](https://github.com/anthropics/formal-math/tree/main/lattices),
  from November 2026, cover NTRU lattices, Falcon's family, though only with keys somewhat
  shorter than Falcon's. They are impractical at the sizes in use.
- A break of the signing algorithm allows forgeries until the root revokes
  those keys. It can't take the identity.
- Encryption is the exception: hashes can't agree on a key, so it uses
  ML-KEM-1024, a lattice ([below](#encryption-is-ml-kem-1024-alone)).

Rejected: a lattice or curve root.
[NIPs #2566](https://github.com/nostr-protocol/nips/pull/2566) arrived at a
similar split.

### The root uses SLH-DSA-SHA2-128s

**The 128s parameter set, which is permanent for each identity.**

- 32-byte keys, the size of a Nostr key, and key records of about 12 KB.
- 256s would mean 64-byte keys and key records of about 40 KB, fetched for
  every new key.

### Key records, no identity document

**A record carries a 36-byte CID that names the key that signed it, not the
key.**

- The key and the root's signature over it are in a key record
  ([01](../spec/01-keys.md)). It is fetched once per key and cached.
- **The name has whose key it is**, not only the key: `D` of the author and the
  key ([01 §4](../spec/01-keys.md#4-key-records)). Without the author, two
  identities could have key records at one slot, for one key, and whoever looks
  up a slot could be answered with a stranger's. With it, the slot alone finds
  the one key record, and those for a page of records by many authors take one
  condition.
- A key record names its signer the same way: `key` is a CID of one form in
  every record, and only which key it stands for differs. The root is the
  author's, so nothing is fetched.
- There is no log, directory or witness to fetch.

Rejected:

- An identity document or key log, as in did:plc and KERI.
- A label, such as "Phone", in key records and those of encryption keys. Only the
  owner needs it, to know which key to revoke, but everyone could read which
  devices and apps someone has, and which of them wrote each record. It could
  never be deleted, and no rule used it.

### Identities are DIDs

**An identity is written as a `did:key`, and nothing else is.**

- The multicodec code puts the key's type inside the key, so a new type of
  root can be added without any identity changing form.
- DID and VC tools can read them. The `did:key` specification lists
  SLH-DSA-SHA2-128s, in the same form.
- Being DIDs leaves room for other methods later. Today, any other method is
  a value to show and compare, not one to check records by
  ([Unsupported, not invalid](#unsupported-not-invalid)).

Rejected: using `did:key`'s DID document. It can't express delegation to
signing keys. A view built from key records is fine, but never a second DID,
because joins compare identities as strings.

Rejected: calling a `did:key` of a signing or encryption key malformed. Bare
keys ([below](#keys-are-multibase-strings)) already can't be mistaken for
identities, and a later version might want one.

### Identities never move

**A new type of root is for new identities.**

- A move signed after a break proves nothing, because the forger can sign
  one too.
- A move prepared before a break can be forged afterwards with an old date.
- What survives a break is the protocol, not the accounts.

Rejected: migrating identities to a new root.

### One root, many signing keys

**Whoever holds the root controls the identity, and losing it is final.**

- Each device gets a cheap signing key. Losing a device means revoking one
  key.
- Thresholds, multiple roots and witnesses each add rules, size and things
  to fetch.

Rejected: recovery schemes. Nostr already accepts this trade.

### Falcon-512 for signing keys

**Round 3 Falcon-512 signs records.**

- 666-byte signatures and fast verification. ML-DSA-44 would add about
  2.3 KB to every record.
- FIPS 206 (FN-DSA) isn't published yet, not even as a draft. In September 2026
  NIST [proposed](https://groups.google.com/a/list.nist.gov/g/pqc-forum/c/7z-y5qp-W2Y)
  fixed-point arithmetic for it, so libraries named after it are guesses. Round 3
  Falcon is deployed (Tidecoin, liboqs, PQClean, `@noble/post-quantum`).
- FN-DSA can be added later as another key type with its own code.
  Falcon-512 stays in [05 §4](../spec/05-encoding.md#4-algorithms).
- Its floating-point signing can leak through timing. That risk falls on the
  revocable signing key and on a few signers, not on verifiers.

The cost: it's the only one. If Falcon is broken, identities survive, but nobody
can sign safely until relays and clients take another type of key.

Rejected: waiting for FN-DSA, or using ML-DSA-44. And SLH-DSA for signing keys
too, to fall back on: its signatures are 7,856 bytes, and what's allowed gets used.

### Signing keys are random

**A signing key isn't made from the identity's seed, as its other keys are**
([01 §10](../spec/01-keys.md#10-the-seed)).

- **Nothing is lost with one.** What it signed stays valid, and the root issues
  another. Without the root or the encryption keys, the identity or its messages
  would be gone, so the seed gives those.
- **The same seed gives different Falcon keys.** Keygen draws candidates until one
  will do, and implementations draw them, and calculate, in ways of their own: the
  reference in floating point, newer ones without. Any key is good, but not the
  same one. NIST's plan for FN-DSA doesn't ask that keygens match either.
- **Numbers would clash.** Two devices with the same seed might both take key 0,
  so revoking one's would revoke the other's.
- A private key itself is the same everywhere, so that's what is kept and moved
  ([05 §5.1](../spec/05-encoding.md#51-private-keys)).

The cost: a device given the seed needs the root once, to issue its key. It has it,
from the seed.

Rejected: requiring the reference's keygen, floating point and all, of every
implementation.

### A seed is 24 bytes

**192 bits, for every identity** ([01 §10](../spec/01-keys.md#10-the-seed)).

- **Nobody can guess it.** The root and signing keys are made to be as hard to break as a
  128-bit cipher. ML-KEM-1024 is made to be as hard as a 256-bit one, but what it has over
  192 is for better attacks on lattices ([below](#encryption-is-ml-kem-1024-alone)),
  which are no help in guessing a seed.
- **One guess tries every identity at once**, as their keys are public. With 2³³ of
  them, 128 bits leaves 2⁹⁵ guesses for somebody's, and an identity can't be moved
  to another root. 192 leaves 2¹⁵⁹.
- **With the check, it's 27 bytes: 36 characters exactly**, each of 6 bits. So the text
  needs no padding, and each character is a sign of the picture.
- HKDF stretches it to what each keygen takes, so those lengths, of 48 and 64
  bytes, say nothing of how long it must be.

Rejected:

- **16 bytes**, for the reasons above, though nobody could guess one today.
- **32 bytes.** 192 bits are already beyond guessing, and it leaves the picture 14 signs to
  repair itself with, not 24.

### The seed is kept as text or a picture, not words

**`ankh-secret:` and 36 characters, or the same as hieroglyphs on an ankh**
([01 §10.1](../spec/01-keys.md#101-as-text), [The secret ankh](secret-ankh.md)).

- **It has one form that every app takes.** Were it up to each, someone couldn't log
  in to one app with what another gave them.
- **A picture is easier to keep.** People save pictures already, and don't copy 18 words
  onto paper. It can lose more than a third of itself, and a wrong one is never read as right.
- **Text is for the rest**: password managers, and those who can't see or save a picture. Its
  start says what it is, to people and to software that looks for leaked secrets.
- **The check says so if it was mistyped.** Its label has the version, so if a later
  one makes keys differently, older software refuses its secrets, and doesn't
  make another identity from them.
- **Phones back up photos.** Among them, it's still there when the phone is lost, with
  nothing more to do.

The costs: a picture looks harmless, so it says on itself that it's a secret. Whoever gets
into someone's photos, or the cloud they're in, has the identity, so apps offer the text too,
to keep elsewhere. And it can't be read out over a telephone as words can.

Rejected:

- **BIP-39 words.** They're known from wallets, whose keys and derivation paths Ankh has
  none of. A wallet would take them, and so would whoever asks for "your 12 words".
- **A QR code.** It looks like something to scan, share and print, and like every other
  one. It's also harder to know again in a folder of pictures.
- **A passphrase over it.** Forgetting it would lose the identity too. An app can encrypt the
  file it saves, in its own way.

### A signing key can be pasted into an app

**`ankh-key:`, the key's name, and the private key as `secret`, with encryption keys if
the user wants** ([01 §11](../spec/01-keys.md#11-a-signing-key-as-text)).

- **People will paste something.** Where there's no signer, an app that asked for the
  seed would have the whole identity for good. This gives it a key that ends and can be
  revoked, and the identity stays where it is.
- **Only the seed is called a secret in its scheme.** An app that asks for "your secret
  key" gets the seed from people who have both. A signing key that leaks can be
  revoked, and the root can't. What's secret in an `ankh-key:` is still called so, just
  before it.
- **It starts with the key's name**, as an `ankh:` link starts with what it leads to. A
  private key doesn't say whose it is, and one request for the name gets the record that
  does. Cut short, as in a list, the text shows which key it is and nothing secret.
- **Every private key in it is a `secret`**, and its type says what it's for. Were they
  `signing` and `encryption`, the name and the type could disagree.
- **Private keys have types of their own**, as public ones do, so neither passes for the
  other. As an unknown type, a private key in a record's `publicKey` would be well-formed,
  and published.
- It needs no check, as the public key it gives has to be the record's.

The costs: it's some 1.8 KB, too much to type or to scan well. And encryption keys are
the same everywhere, so an app that was given one can read on after its signing key is
revoked, until the root changes it, and older messages for good.

Rejected:

- **The identity first, in place of the key's name.** A limited key's name depends on its
  limits, so finding its record would take all of the identity's, at 12 KB each.
- **The key's record in it.** That's 12 KB more to paste, and may be out of date.
- **`ankh-root:` for the seed.** People should see that it's a secret, and its picture is
  the secret ankh.
- **A link that opens an app.** Links are kept in histories and sent to servers.

### Keys can be limited

**The root can limit a key with `allow`, a list of filters. Every record the
key signs must match one of them**
([01 §4.1](../spec/01-keys.md#41-limited-keys)).

- A key that leaks, or whose holder oversteps, can do only so much. Relays
  check the limits against the key record they already fetch, so what's beyond
  them is refused everywhere.
- Who makes or holds the key makes no difference. A signer can keep one for
  each of its uses, and a bot or a chess app can sign on its own.
- The limits are written in the query filter language, so there is no new
  language and the code already exists.
- The key record's slot is the CID of its author, `allow` and key. Every version
  therefore has the same limits, and no relay can see looser ones.
- `allow` is a list rather than one `$or`, so it fits within the 8-level
  depth limit.

Rejected: routing every record through a signer. Note that limits are
public.

### A compromised key is frozen

**Once a key is marked compromised, relays keep what they have from it and take
nothing more** ([01 §8](../spec/01-keys.md#8-what-relays-and-clients-do)).

- A thief can backdate posts, so no date can be trusted. Only when a record
  arrived says anything: none that comes after the revocation needs taking.
- It's one rule, with no state but the key record.
- **What lasted can be signed again.** An address doesn't name the key, so another key
  can sign a record again, with its `published`, and links to it hold. It
  takes no root, and there's no limit to how many.
- Clients that keep records do the same, since they may read from a relay that
  hasn't heard. So do readers of wraps, whose signers no relay sees.
- Keys past their `until` are taken by their claimed dates, so relays can
  still copy old devices' records.
- Retiring a key is setting `until` to now. A `retired` beside `compromised`
  said the same thing twice, and needed a date of its own.

The costs: relays differ in what they have from a frozen key. New relays take none of
its records until they're signed again, and regular ones can't be. On a new device, real
old messages look the same as forged ones.

Rejected:

- A list of records the root endorses. It takes the root to choose them, has to
  fit in the key record, about 850, and does less than signing them again.
- Removing all that a compromised key signed. Its author would lose everything it
  ever signed.

### What a stolen key did can be undone

**The root says from when on a key was stolen, and relays undo what they received from it
after that** ([01 §8.1](../spec/01-keys.md#81-undoing-what-a-stolen-key-did)).

- **Otherwise a thief's deletions were for good.** The author's own copy didn't help: the
  tombstone refused it, and a regular record can't be signed again. Whoever had a phone for
  an hour could destroy years.
- **It goes by when a relay received a record**, the one time a thief can't write. The
  freeze did already. `since` only puts it back to when the key was stolen, not to when
  someone noticed.
- **One time does for everything**: deletions, edits and posts, however many, of any
  kind. It's in the record that is published anyway to revoke the key, so there's
  no other kind, and definitions have nothing more to say.
- It's of one key, so what the author did meanwhile on another device stands.
- The root signs it. Another signing key could bring back what its owner had
  deleted, and a thief may have two.
- It can be changed. People guess the time wrong, and what is undone is kept, so nothing is
  lost by a wrong guess.

**So deleting isn't at once.** Relays keep what's deleted for 30 days
([04 §5.2](../spec/04-versions.md#52-what-can-come-back)), and replaced versions too, as
otherwise a thief would edit everything in place of deleting it.

- It's the same on every relay, not each one's choice, so that people know what deleting
  means, and what can be saved.
- 30 days is time to notice, and to get to the root. More would keep for longer what people
  want gone.
- Nobody can read it meanwhile, or a thief could read what the owner had deleted.
- An erasure drops all at once. The root signs it, so a thief can't use it to make what
  they did final.
- Of replaced versions, those that were current for an hour are enough. An app
  that saves a draft every few seconds would otherwise fill a relay. The cost is that a
  version less than an hour old when a thief replaced it may be gone.

It costs relays little: what's deleted is out of their indexes, so no query is slower,
and finding what a key signed since then is one range of an index. In the
reference relay, undoing 100,000 records took about a minute and a half, a hundred at a time, with
others answered in between.

The costs:

- What the author did with the key after `since` is undone too.
- A relay that first got the author's records after `since` undoes older ones, as they
  look the same as backdated ones.
- After 30 days, what was deleted is gone.

Rejected:

- **A record that lists what to undo.** A thief can sign thousands, and the root would have
  to name each.
- **Going by the dates in records.** A thief would put theirs before `since`.
- **A time for all of an identity's keys.** It would undo what the author did on a
  laptop after their phone was stolen.
- **Undoing all the key's deletions.** What the author had deleted over the years would be back.
- **Letting the author read what was deleted**, to choose what comes back. Until the key is
  revoked, the thief is the author.

### One key record says it all

**A key's state is its current version's**
([01 §6](../spec/01-keys.md#6-a-keys-state)), and a version that revokes is
current before any that doesn't.

- Checking a post takes one key record of 12 KB, however often the key was
  renewed. Every version, for a key renewed each quarter, would be 240 KB after
  five years.
- Relays can drop old versions, and nobody has to know whether some are missing.
- By `updated` alone, a device with a fast clock that renewed a key without
  having seen its revocation would bring it back. So `ratchet` goes first.

Rejected: working the state out from every version, revoked if any said so.
Every lookup had to ask for them all, and one that forgot would miss
a revocation only in the rarest case.

### A ratchet holds a field, not the record

**A version further along is current, and of those equally far, the latest is**
([03 §6.1](../spec/03-definitions.md#61-ratchet)). So relays that have the same
versions agree, in whatever order they came.

Rejected:

- A `freeze`: a filter in the definition, and no edits after a version that
  matches it. "After" is the order in which versions arrived, and that differs
  between relays: with two that match, each would keep the one it got first, for
  good. By date, the latest of them is what a ratchet gives, and with the earliest,
  a backdated one replaces what was frozen. A filter also has no steps, such as
  placed, shipped and delivered.
- Relays keeping for good whatever has moved along a ratchet, as they do key
  records. Any kind can have one, so anyone could get around a relay's `keep`.

## Records

### Records, not events

**"Record", because records can be edited and versioned.**

- An event happens once. A post or a profile doesn't.
- "Object" and "document" clash with JSON objects and DID documents.

### A body object instead of tags and content

**One JSON object, typed by the kind**
([02 §3](../spec/02-records.md#3-the-body)).

- Positional string tags push structure into JSON inside `content`, where
  relays can't see it.
- One dotted path names a field in the record, the query and the index.
- No `null`, no floats and no JSON-LD. Values compare across records.

Rejected: tags, and ActivityPub's free-for-all.

### Fourteen members, seven of them in a public regular record

**Nostr's hidden protocol fields become members**
([02 §2](../spec/02-records.md#2-the-envelope)).

| Nostr | Ankh | Why |
| --- | --- | --- |
| `pubkey` | `author`, `key` | The identity outlives its keys |
| `created_at` | `published`, `updated` | Addressable records are edited |
| `d` tag | `slot` | Addressable records have an address |
| `expiration` tag | `expires` | Relays enforce it |
| `nonce` tag | `work` | Work without reading tags, or signing again, by an algorithm that can change |
| `client` tag | `client` | Every kind has it, and the app fills it in |
| `proxy` tag | `source` | Copies of any kind are found by it |
| `tags`, `content` | `body` | A structured, queryable body |

- `id` stays: everything names records by it.
- `key` saves trying every key the author has.
- `published` stays in every version, because feeds sort by it and
  deletions go by it.
- A record by nobody has the same seven, its `key` and `sig` `null`
  ([02 §6](../spec/02-records.md#6-records-by-nobody)).

### Work outside the id

**Neither `id` nor `sig` covers `work`, so anyone can add work to a record**
([02 §7](../spec/02-records.md#7-proof-of-work)).

- People move, and take years of records with them. A relay that asks for more work
  than those have couldn't take them if work changed their ids: replies, reactions
  and links name them by those.
- It takes no key. An app adds work without asking the signer again, and a key
  record gets it without the root, which signs slowly and is put away.
- It costs as much: each `id` takes a search of its own. The hash covers the `id`,
  so nobody can have one search do for many records.
- The most work wins, so relays that hold a record come to agree. Each proof a
  relay takes has to beat the last, which bounds how often it changes.
- `sig` was outside the `id` already, so two copies of a record could differ before.
- `meta.bytes` leaves it out, so a record's size is still the same everywhere, and
  work never makes one too large.

The cost: work no longer says that the author did it, so it's a price for a relay
to ask, and not a sign of how much an author cares. A relay can drop a proof or
send a worse one, and whoever copies a record from there may have to do the work
again. And its `meta.work` can rise after a record arrived, which who follows by it
isn't told.

Rejected:

- A nonce in the `id`, as in NIP-13. An old record could never get more work, and
  one refused for too little had to be signed again.
- A second proof, in the request to publish, for more work than the record's own.
  Two places for one thing, and work added so would be lost on the next relay.
- Work on a token bound to the one request
  ([09 §4](../spec/09-authentication.md#4-one-request)) counting for its record.
  It takes a signature for each, by an identity that the relay knows, and the
  work is good on that relay only.
- Asking less of records that say they're old. Anyone can date one back.

### A closed envelope

**Members belong to the protocol. Everything a kind adds goes in the body.**

- Kind fields at the top level would take names the protocol may need later.
- Relays refuse unknown members rather than store what they can't enforce.

Rejected: top-level common fields, in the style of ActivityStreams.

### All is hashed, but for four members by name

**Everything at a record's top level is in its `id`, except `id`, `work`, `sig` and
`meta`** ([02 §2](../spec/02-records.md#2-the-envelope)).

- What matters to a reader is what they can believe. `id`, `work` and `sig` aren't
  hashed but can be checked against what is. Only `meta` holds what must be taken on
  a relay's word, so that has an object of its own, and is never part of a record.
- A list is safe where a rule wouldn't be: nobody can put something of their own
  on another's record and have it pass as the author's.
- A new member is hashed unless that's impossible, so whoever adds one needn't
  think about it.
- One that isn't hashed can be left out for old software. One that is can't, so
  old software refuses every record that has it
  ([02 §2.13](../spec/02-records.md#213-members-added-later)). For one that restricts
  something, that's right. For one that only tells something, it's
  a loss, so those are best there from the start: `client`, and `source`.
- An unknown member is unsupported, not invalid, and looked for before the `id` is
  checked. Old software can't tell a wrong `id` from a member that isn't in it.

Rejected:

- **Names that start with `_` for what isn't hashed**: `_id`, `_work`, `_sig`,
  `_meta`. They'd put what proves itself together with what doesn't, and `_id` would
  look the least certain, though it's what the signature signs. Software would let
  through any name with the sign, so anyone could add to others' records. And every
  query and app would carry it.
- **An object for whatever is added after signing**, whose unknown members old software
  drops. `work` is one for the only such thing there is. A second signature or
  a proof of time is better as a record that names this one: it has an author, and
  can be found.
- **An object for whatever apps like to add.** Everything would end up there,
  unchecked and unindexed. An app makes a kind of its own instead
  ([A record has only what its kind names](#a-record-has-only-what-its-kind-names)).

### A copy names its original

**`source` is the URI of what a record is a copy of**
([02 §2.10](../spec/02-records.md#210-source)).

- People follow accounts of other networks from here, and bridges copy what those
  post. Without it, both turn up in a feed, and nothing tells that they're one.
- It's in the envelope since it means the same whatever the kind: posts, profiles and
  articles are all copied. As a field, closed kinds that hadn't thought of it
  couldn't have it, and every definition would repeat it.
- It's a URI in one form, so a filter finds every copy of a thing, and a join finds
  those of what's here.
- The original is what's shown if both are there, never the copy. So claiming to be
  a copy of something gets a record hidden, and not the thing.

The costs: nobody checks it, and it can only lead to an original that's still there.

Rejected:

- The original's id as the slot, alone. It doesn't say of which network it is, and
  regular records have no slot.
- Its protocol beside it, as NIP-48 has. A URI is enough to compare, and to open.
- A signature by the original, or by its author. Most networks have none to give.
  Who has an account elsewhere is for a [Linked account](../kinds/linked-account.md) to say.
- `copiedFrom`, which a [Site](../kinds/site.md) has, for this too. That's what a thing began
  as a copy of, and it's its own thing since.

### An app is named by its address

**`client` is the address of a record about the app that made a record, and
nothing else** ([02 §2.9](../spec/02-records.md#29-client)).

- It's in the envelope since it means the same whatever the kind, and the app
  fills it in without asking the author. As a field, only kinds that thought of it
  would have it, and every definition would repeat it.
- An address is one app. Two may share a name, and anyone can write a name.
- An app's new name or icon shows on all it ever made, and none of that is
  repeated in each record. It's a string, so filters, `allow` and joins need
  nothing new.
- Relays check no more than its form. The protocol relies on no standard kind, and
  a record shouldn't be refused for want of another about an app.
- Records by nobody can't have it: which app made a wrap narrows down who sent it.

The costs: it shows everyone which apps someone uses, so people can turn it off;
a client fetches an app's record once to show its name; and an app that hasn't
published one can't be named.

Rejected:

- An object with a name and a URL, as in Nostr's tag. Anyone can write any name,
  it goes out of date, and it would be the only member with others inside.
- A URL in place of an address, for apps with no record. Then one app could have
  two names, and finding what it made would take both.
- Making the signer vouch for it. Few signers know which app asks, and nobody
  reading the record could tell that one did.

### camelCase names

**Multi-word member names are camelCase, by grammar.**

- Clients are mostly JavaScript, and Ankh borrows from camelCase sources
  (ActivityStreams, Lexicon, DID, MongoDB).
- As a grammar rule, it makes fields match across kinds. Values stay
  kebab-case.

### Regular and addressable records

**Two sorts of record, chosen by the kind: with a slot, or without.**

- Regular records are named by id and never change. Auth records and
  deletions have to be final.
- Addressable records live at (author, kind, slot) and can be edited. That
  covers replaceable records (slot `""`) and ephemeral ones (a short
  `expires`).
- **Having a `slot` is what makes a kind addressable**
  ([03 §3.2](../spec/03-definitions.md#32-slot)). A member that said so as well
  could only repeat it, or contradict it.
- Most kinds should be addressable. Posts get random slots, so authors can fix
  them ([Storage and slots](../kinds/design.md#storage-and-slots)).

Rejected: everything addressable (finality is lost), Nostr's four ranges,
and a `ulid` slot type (nothing sorts by slot).

### What relays know goes in `meta`

**One reserved path, `meta.*`, for values a relay computes:** URI, work,
score, bytes, what it deletes, order and time of arrival.

- It replaces one-off pseudo-members (`address`, `score`, `$work`).
- Filters and joins work on it unchanged, and it can't collide with a member.
- It is sent only when `fields` asks for it.
- `meta.bytes` lets a client cap record size, and every relay must apply it.

Rejected:

- A `{record, info}` wrapper, which would change every answer's shape.
- `meta.address`, the URI of an addressable record alone. It would be
  `meta.uri` again, and a second way to ask the same thing. An address never
  equals a regular record's URI, so joins need no path of their own for it, and
  `slot` tells which records are addressable.

### Relays put what they store in order

**Every relay numbers what it stores, and `meta.seq` only ever goes up**
([02 §4.2](../spec/02-records.md#42-metaseq)).

- `published` is the author's claim. It can be backdated, and a record made
  long ago can arrive now, so "what's new since" can't be asked by it.
- With one order that never changes behind a reader, a client reads on from
  where it stopped, and whoever copies a relay does too.
- It settles races without the relay knowing what they're about. An encrypted
  group whose members change it at once must agree on which change came
  first: in MLS, one Commit ends each epoch
  ([RFC 9750 §5.2](https://www.rfc-editor.org/rfc/rfc9750#section-5.2)). They
  take the first valid one in one relay's order, and the relay can read none.
- The relay is trusted for that order, not for the content: it could still
  leave records out, or show people different ones.
- Numbers may skip, so a relay can take them from its clock. One that counted
  1, 2, 3 and was restored from a backup would hand out numbers again that
  clients have read past, and they'd miss those records. It would also show how
  many records it holds that a client can't read.
- `meta.received` is apart from it, and says when. Every relay knows it, so
  clients needn't do without.

The cost: a relay of many servers has to agree on the numbers it gives, for
all it stores ([to do](todo.md#requests)).

Rejected:

- One field for both, a time that only goes up. Two records can arrive in one
  millisecond, and clocks are set back, so it would have to give times that
  aren't true.
- A [ULID](https://github.com/ulid/spec). Many servers can make them without
  asking each other, but then two of one millisecond are in random order, and
  a slow clock puts records in the past. With the rule that prevents it, it's
  a number in a longer form.
- Sorting by `meta.received`. It's `meta.seq`'s order, but for ties and clocks
  set back, and would cost an index.
- The first record to claim a name winning, with the rest refused. A relay
  can't tell a broken or malicious claim from a good one if it's encrypted, so
  one could block a group for good. In an order, readers skip it.
- A rule for ties by `published` and `id` alone. It needs no relay, but the
  winner may arrive last, so everyone has to be ready to undo, and backdating
  wins.

### Addresses are `ankh:` URIs

**`ankh:<did>/<kind>/<slot>`, in one fixed encoding**
([02 §5.1](../spec/02-records.md#51-a-records-uri)).

- `did:key` contains colons, so addresses split on `/`.
- No `//`: `at://<did>` is an invalid URI that many parsers reject.
- One form means equal addresses are equal strings.
- Ids stay bare hashes.

Rejected: `<author>:<kind>:<slot>`.

### References are URIs

**A field that refers to something holds its URI; `refs` holds the version
seen and relay hints** ([References](../kinds/fields.md#references)).

- One string, so one condition finds it, and a join compares it with
  `meta.uri` as it is: `{"body.parent": {"$in": {…, "$select": "meta.uri"}}}`.
- Records and the rest of the web are named the same way, so a field takes
  either without a union.
- A record's author isn't a value of its own, so replies notify by
  `mentions`, as Nostr's `p` tags do.
- A URI names an address, not a version: edits keep it. `id` in `refs` says
  what was seen, unindexed, since no query asks for it.
- `relays` gives hints, for someone who has nothing else of the author's and so
  can't look up their homes.

Rejected: `{author, kind, id, slot?, relays?}`, which took three conditions to
find replies to an address and a union to also name a web page, and a map of
hints keyed by URI, since member names are camelCase.

### Links are for outside, and carry relays

**A link is a record's URI, or `ankh:` and a person's DID, with `relay` parameters**
([02 §5.3](../spec/02-records.md#53-links)).

- Whoever opens one may have no relay in common with whoever sent it. An address
  alone would then lead nowhere.
- A URI is compared as a string in every field, so hints can't be part of it. In
  records they're in `refs`; in a chat or on a poster there's only the link itself.
- Taking off everything from `?` gives the URI, so software that knows no links
  needs one line to read them. Nostr has `nevent`, `nprofile` and `naddr` for
  this, in an encoding of their own.
- A kind can add parameters, such as a site's page, without a new form.

The cost: anyone can put any relay in a link, to learn who opens it. So a client
waits until its user opens it, as with any web link.

Rejected: the version seen as a parameter, since a link is to what a thing is now;
and web links to one host, which would have to stay up for as long as the links do.

### Proof of work that graphics cards do little faster

**The leading zero bits of a HashWX hash of the `id` and a nonce**
([02 §7.1](../spec/02-records.md#71-hashwx)).

- Work keeps a relay up under load, and makes a new identity cost something. It
  isn't what holds back spam: whom people follow and
  [standings](moderation.md) are.
- NIP-13 counts the zeros of the id's SHA-256. A graphics card tries billions of
  those a second and a browser a few hundred thousand, so no number of bits
  both hinders a spammer and spares a phone.
- HashWX runs small random programs, with the branches and memory reads that
  processors are good at. Its author [measured](https://github.com/tevador/hashwx/blob/v1.0.0/doc/design.md)
  a graphics card at about twice a processor running WebAssembly on all its cores,
  against 150 times for SHA-256.
- WebAssembly has all its operations, so a browser gets most of a native
  program's speed.
- 65,536 nonces to a function, as its author advises for browsers. With the 463
  advised for native programs, a browser spends most of its time compiling.
- No committed target. Spam is about averages, and lucky hashes average out.
- The work is bound to the record, not to a relay, so work done for one relay
  counts on the next.
- Work can be done long before it's used, on a record dated back. That's no
  cheaper, and dating back can't be told from bringing an old record.
- Without a proof there's no work, so no record has some by chance.
- Relays publish their minimums, and a `work` challenge names the number. A
  query filters on work with `meta.work.hashwx`.
- Requests carry work in their `auth` record, so work on requests needs
  nothing new. It doesn't count for the record a request publishes: one token does
  for 10 minutes of requests, and so would pay for any number of records.

The cost: whoever does or checks work needs HashWX, some hundreds of lines, where they had
SHA-256 already, and the id alone no longer shows the work. HashWX is from 2026, and
few have looked for a faster way to run it. A server's processor still outdoes a
phone's.

On a laptop, Chromium tries some 300,000 nonces a second on one core, about what it did
with SHA-256: 16 bits take 0.2 s and 20 bits 3 s. To check a record's work takes
0.02 ms, and its signature 0.4. [Cap](https://trycap.dev/guide/hashwx),
a captcha that uses HashWX, measured 456,000 a second on all cores of a cheap phone
of 2022, so 16 bits take it 0.15 s and 20 bits 2.3 s.

Tor Browser's safer levels and Safari's Lockdown Mode have no WebAssembly, and
plain JavaScript is some 100 times slower: 8 bits take 0.1 s, and 16 bits 20 s. So a relay
that asks for more offers a page as well.

Rejected: RandomX, which takes 256 MiB and 15 ms to check, or 2 GiB and 2 ms, and
doesn't run well in browsers; Argon2, slower to check, and faster on a graphics card;
Equihash, up to 100 times faster on one; SHA-256 for browsers without WebAssembly,
which whoever has a graphics card would ask for; and Equi-X, which its author has replaced
with HashWX.

### Work names its algorithm

**A record's `work` has a proof under the name of each algorithm, and relays say how
many bits they ask by which** ([02 §7](../spec/02-records.md#7-proof-of-work)).

- HashWX is new, and may turn out to be easy on some hardware. Then relays have to
  ask for something else, while the records of years stay as they are. Proofs are
  outside the `id` already, so a record can be given another.
- A nonce alone doesn't say what it's for. Under two algorithms, the same number is a
  proof of two different things, and a relay would have to try both.
- One can take over from another with nothing broken in between. Relays ask for either.
  Clients move to the new one, and add its proof to old records. Then relays stop
  asking for the old.
- A relay that takes several takes any one, since each client knows some, and asking
  for all would shut out those that haven't changed yet.
- Bits don't compare: each algorithm's hash takes its own time, on each kind of
  hardware. So each has its own number, and its own most.
- Whoever doesn't know an algorithm ignores its proofs, from the first version on. If
  they made a record invalid, no client could use a new one until every relay knew it.
- Relays drop the proofs they can't check. Kept, they would be room for anyone to
  put anything in anyone's record.
- A proof may be a string, as some algorithms need more than a number for one.

The cost: a few bytes more in each record, and a relay that learns an algorithm lacks
the proofs by it that it was sent before.

Only one for now. Whoever floods a relay picks the algorithm that's cheapest for
them, so a relay is as strong as the weakest it takes, and every client and relay
has to have each.

Rejected:

- An algorithm beside one nonce, as `"alg"`. A record could have work by one only,
  so a new proof would put out the old, and relays that ask for different ones would
  replace each other's.
- Rates between algorithms, to compare their bits. They differ on every device, and
  change with hardware.

### Unsupported, not invalid

**A form a verifier doesn't know is "unsupported", not invalid**
([02 §8](../spec/02-records.md#8-validation)).

- Otherwise every new form would make later records malformed to older
  software.
- Only the forms that must be checked count: which members the record has, and its
  own id, kind, key and author. Anywhere else a value need only be well-formed.
- Well-formed values are bounded in size, so unknown ones stay cheap.

## Kind definitions

### Kinds are definitions, named by their hash

**A kind is the CID of a definition: a schema plus slot, expiry and
index rules** ([03](../spec/03-definitions.md)).

- No registry and no collisions. Numbers need a registry. Domains tie a kind
  to whoever owns the domain.
- Relays check and index kinds written after the relays were.
- A kind never changes under its records. A fix is a new kind.
- Definitions are unsigned, so no revoked key can take a kind down, and
  the kinds defined here need no author.

The cost: 59 characters per kind (they compress well), and a definition sent
with every record
([below](#definitions-travel-with-every-record)). Rejected: Nostr's numbers, and
AT Protocol's NSIDs, which resolve through DNS and so can change.

### Definitions leave out defaults

**A definition that writes out a default is invalid**
([03 §2](../spec/03-definitions.md#2-kind-ids)).

- With `"expires": "optional"` added, a kind works the same and has another id, so no
  query for one finds the records of the other. Nobody would mean that.
- A tool would do it for them, by filling defaults in as it reads a definition and
  writing them out again. Refused, that's found at once, not when records go missing.
- Ignoring defaults in the hash would do too, but then the bytes a relay serves
  wouldn't be those the id is of.

Rejected: a rule for the order of lists such as `required`. Sorted, hours came after
days, and an end before its start. A tool that writes a definition again seldom
reorders a list.

### What's in the protocol, and what's only a kind

**If someone else could have published it as a kind, and every relay and
signer would work the same, it isn't part of the protocol.** That leaves seven
kinds in it ([03 §9](../spec/03-definitions.md#9-the-protocols-own-kinds)).

- A post passes the test: relays store it, index it and delete it by its
  definition, and by nothing else. So do wraps, sites and the messages of
  connections, though they look like machinery.
- `signing-key`, `auth` and `encryption-key` don't: rules name them. Nor does
  `homes`, which relays take from anyone whose keys they hold.
  `deletion` does what any kind with `deletes` can, but relays ask less of it, and
  of `erasure`. `live-hello` is what the keys of a [live channel](#live-channels) come from, so all
  who are in one need the same.
- The test goes both ways. A rule in the protocol that named a standard kind
  would make that kind part of it, and no one could replace it. So what's
  said of `mentions`, or of who gets a comment, is said of kinds, not of
  relays.
- It shows in where things are: the [specification](../spec/README.md) has what every
  implementation needs, and [the kinds](../kinds/README.md) what an app picks from.
- Its chapters go from what the rest is built on to what can be done without.
  Identities are first, as every record is by one. Relays come after records, and
  signers and push build on both.

Turned down: one numbered list of documents for both. Social posts were
chapter 13 of the protocol, which made them look like part of it, and anyone
else's kinds like guests.

### Kind definitions decide the rest

**Definitions set slots and expiry. Clients decide pinning and merging.** The
protocol defines only the means, plus seven kinds of its own.

### Definitions state their kinds' own rules

**A slot can be the CID of what's in the record (`from`), a key field can need a
role (`role`), an address can only move forward along a field (`ratchet`), an
object can need one of several members (`requiredAny`), a field can delete what
it names (`deletes`), and a kind can say what relays do with its records
published (`publish`), what signs them, if anything (`key`), and who may read
them (`readers`) and delete them (`deleters`)**
([03 §3.6](../spec/03-definitions.md#36-deleters),
[03 §5](../spec/03-definitions.md#5-types)).

- A rule a definition can't state is code every relay writes for one kind.
  Key records needed three: slot matches key, key is a signing key, revoked
  stays revoked. Now their definition says all three.
- `from` also makes a version's key and limits fixed: other ones hash to
  another address.
- Deletions needed two more: at least one of `ids` and `addresses`
  (`requiredAny`), and that naming a record deletes it (`deletes`,
  [below](#any-kind-may-delete)). Who may delete is said once, in the kind
  deleted, not in the deletion.
- `deleters` replaced the boolean `deletable`: no one, the author, or people
  the record names is one list. The author counts only if listed, there and
  in `readers`, so each list says all who may.
- `deleters` takes the slot in any kind, but a body field only in a regular one.
  Versions of an address may name different people in their bodies, so whoever
  deleted one could bring back another. All have the same slot, so
  whoever it names can delete it.
- `auth` needed one: never published (`publish` `refuse`). It's a bearer token,
  so a relay that stored one would hand it to anyone who asked. `publish`
  replaced the boolean `store`: kept, passed on, or refused is one choice,
  not two flags.
- That an auth record names this service stays with what `auth` does: only the
  service it's sent to can tell, when it's used.
- Wraps needed three: by nobody (`key` `null`), and read and deleted only
  by whom they're for (`readers`, `deleters`). `null` brings regular with it,
  since such a record has no author to edit it, and makes the kind say who
  deletes it, since the default is the author.
- No member says who the author is. Only one kind of author was worth a rule,
  nobody, and it's about the key, which is `null` in such a record. As a value
  of `key`, a root of nobody's can't be written.
- What stays in [03 §9](../spec/03-definitions.md#9-the-protocols-own-kinds)
  is what a kind does to other records or requests: revocation, deletion,
  authentication.

Rejected: a rule on whose records an id or address may name, such as only the
author's own. No kind needed one, a relay can't check it of an id whose record it
hasn't got, and whoever may delete is said by the kind deleted. And a name of its
own for unlimited keys: theirs is made by the same rule as a limited key's, with
`allow` absent.

### Definitions name things by their path in the record

**Whatever in a definition points at something in a record gives its path from
the top, `author`, `slot` or `body.to`, as queries do**
([03 §4](../spec/03-definitions.md#4-paths)).

- One way to name a field, in definitions, queries, `allow` and what relays
  answer. Names from the body alone could never reach the author or the slot,
  and a field named `author` would look like the record's.
- `from` needs them: a slot can have its author in it, as
  [a key's name](#key-records-no-identity-document) does. It is `D` of the
  record itself, cut down to those paths, so there is no second form to define.
- **The body is a type like any other** (`body`), not a list of fields with
  `required` of its own beside the record's rules. What an object
  can say, a body can, and the other way round, so `requiredAny` works in an
  object inside one.
- `required` and `requiredAny` are names, not paths. They belong to an
  object type, which may be in an array or used in several places, and so has no
  one path.
- **What may ever be several is a list**, since a kind can't change and a later
  form would be another way to say the same: the roles a key may have,
  and groups of which one member is needed. Whom a `sealed` field is to, its key
  and its kind stay single: a ciphertext has one of each.

### Slots are required

**Addressable records always carry `slot`.** If a missing slot meant `""`, a
forgotten slot would overwrite the default address.

### A slot is bounded in bytes

**A slot is at most 512 bytes, not characters**
([02 §2.5](../spec/02-records.md#25-slot)).

- In its record's address each byte takes up to three characters, so any address fits
  the 2,048 that kinds give a URI. With 512 characters, a kind whose slots are long
  names could have a record in Russian that nobody can answer, as its address is over
  3,000.
- A word in a script of two or three bytes a letter gets fewer letters: 256 in
  Cyrillic, 170 in Chinese. Slots are names, and that's a long one.
- `max` still counts characters, as it's for what people write and see. So a slot has
  a limit in each, and a `max` of 512 doesn't promise 512 letters.

### Kind definitions say how records are indexed

**Each field may declare `exact`, `text` or `autocomplete`, and kinds declare
`sort`** ([03 §7](../spec/03-definitions.md#7-indexes)).

- If relays chose, queries wouldn't work everywhere. Indexing everything
  costs too much.
- Relays never scan for unindexed paths.
- A sort must be declared, because only a kept order can be paged.

- **`autocomplete` says what it's for**: names and titles, as someone types them. It
  goes by words, so `rou` finds *Haute Route*. How a whole string begins
  needs no mode, as `exact` values are compared in order, and those that begin alike
  are side by side.

Rejected: an `index` member on each record; naming conventions; and `prefix` for
`autocomplete`. Developers would take it for how the string begins, and look for
`nostr:` with it, which by words also finds `https://nostr.com`.

### Patterns, but only safe ones

**I-Regexp ([RFC 9485](https://www.rfc-editor.org/rfc/rfc9485)), bounded,
matched in linear time.**

- Relays run strangers' patterns against strangers' strings, and
  backtracking can take exponential time.
- With both bounds no pattern is costly, so none is a reason to refuse a kind.

Rejected: JSON Schema, whose combinators search and whose `format` goes
unchecked, and JTD ([RFC 8927](https://www.rfc-editor.org/rfc/rfc8927)),
which has no lengths, ranges or patterns.

### Unions name their variant

**A union's value names its variant, always in `variant`**
([03 §5.16](../spec/03-definitions.md#516-union)).

- Checking costs what checking one variant costs, with no search.
- A path is indexed one way across all variants.
- One name for the member means that software can read a union in a kind it has
  never seen, and that a definition has one less thing to say.

Rejected: `anyOf`/`oneOf`, and unions without `variant`, told apart by the JSON
type of their value, so that a price can be `450` or `"free"`. They need rules of
their own for which types go together, and for indexes. Two optional fields say
the same, or a union of two objects.

### A record has only what its kind names

**No body, object or union takes a member or a variant that the definition doesn't
name** ([03 §5.13](../spec/03-definitions.md#513-object)).

- A valid record is one whose every field has a type and a meaning that its kind
  gives. A misspelled field is refused, not stored where nobody sees it.
- Nostr's clients all add tags of their own to notes and profiles. Here such a field
  couldn't be checked or indexed, so the app that wrote it couldn't even find the
  records that have it. All who load a profile would load what every app left in it,
  and names would collide.
- What an app adds is a kind of its own, beside the record: a theme for a profile, or
  a sign that someone uses the app. It can be queried, has its own permission to
  sign, and isn't lost when another app edits the profile.
- Which app wrote a record isn't such a field, since it's the same question for
  every kind ([An app is named by its address](#an-app-is-named-by-its-address)).

The costs: what an app adds to a post is another record to fetch, and a field that
catches on needs a new version of the kind
([Kinds over time](../kinds/design.md#kinds-over-time)). An app's private settings
need one for each new setting too, unless they're JSON in a string.

Rejected: a member that opens a body, an object or a union to what it doesn't name.
A kind can't change, so one left open would stay so for good.

### Kinds say when the root signs

**`key` `root` in a definition has the author's root sign its records, and no
other record can name the root**
([03 §3.11](../spec/03-definitions.md#311-key)). `signing-key`, `encryption-key`
and `erasure` have it.

- A stolen device could otherwise publish an encryption key of the thief's, and
  what people send from then on would be sealed to them. It could revoke the
  real one too.
- It's one rule for both, which every relay reads in the definition. Before, that
  the root signs key records, and nothing else, was a rule about one kind's id.
- It's named for the member it's about, as `slot` and `expires` are.
  With `null`, for records by nobody, it says all that a record's `key` can be.
- `deleters` must be `[]`. A signing key can delete any record its author may, so
  otherwise it could remove what it can't make.
- `sign` never uses the root, whoever's kind it is. An app could ask for an
  encryption key of its own to be signed, and a person can't tell it from
  theirs.
- An encryption key can be checked with nothing fetched, as the root is in its
  author.

The costs: an encryption key's record is about 13 KB, not 3, and changing the key
takes the root. That is rare, as they're [kept](#encryption-keys-are-kept). Each
side of a [connection](../kinds/connection-message.md#connection-identities) makes two
root signatures, not one.

`homes` stays with signing keys. Another key puts right what a thief did to it,
and nothing sent meanwhile can be read for it. Moving to another relay shouldn't
take the root.

Rejected:

- One kind for both sorts of key. They have little in common but who signs
  them: one has limits and an end, and people use the latest of the other.
- A mark for kinds that signers must ask about every time, whatever the user
  allowed. It would stop apps, not thieves, nor an app with a key of its own. A
  kind that needs guarding needs it from all three, which the root does. For
  the rest, such as `homes`, the user decides what to allow, and another key or
  app puts right what one did. Kinds that overused it would teach people to
  click yes.

### The schema of definitions is final

**A definition that breaks the schema is invalid, not unsupported, and no later
version adds to the schema**
([03 §8.2](../spec/03-definitions.md#82-a-definition)).

- A definition says what relays must enforce, such as who may read a record. A
  relay that took one it understood in part would break its promises.
- Every relay reads every definition, so any kind works on all of them. A second
  schema would split them in two.
- What will change has its own way to: types of key and hash, which are
  unsupported where they're not known, and index modes, which are skipped.

The cost: what's missing at release stays missing.

## Versions and deletion

### The latest version wins

**The current version is the one with the latest `updated`.** That makes it
a last-writer-wins register, which every store agrees on.

- A kind's `ratchet` goes before `updated`
  ([04 §1](../spec/04-versions.md#1-addresses-and-versions)), for what must not go back,
  as a revocation. It's part of the order, not a reason to refuse a version,
  so stores agree whatever order versions arrive in. One field at most, so
  there is one order.
- Granularity prevents most lost writes: each follow, repost and mute is a
  record of its own, and so are one person's reactions to one thing.
- Deletion goes by `published`, so a late edit from a device that missed the
  deletion can't bring the address back.
- Old versions are a relay's to keep or drop, after the 30 days in which
  [a thief's edit can be undone](#what-a-stolen-key-did-can-be-undone). Nothing else
  depends on them, and it may have good reason not to go on serving what someone replaced.

Rejected: a version graph with heads and merges. History had to travel
whole, forks waited on clients, and two merges made a new fork (as in
CouchDB and Riak).

### An edit can say what it replaces

**A request to publish may name the version its record replaces, and a relay
where another is current refuses it**
([07 §2.1](../spec/07-relays.md#21-replacing-a-version)).

- What granularity leaves is an edit to a profile, an article or a group, from
  two devices at once. The second is stopped before it undoes the first, while
  its app has both, and the user is there to ask.
- It's in the request, not the record. It's a question about one relay at one
  moment, and means nothing to those who read the record later. Copies between
  relays don't carry it, so they're taken in any order, and all relays agree.
- As it isn't signed, a client can answer a relay that lags behind with the
  same record. A signature may take a person's approval.
- It's what HTTP has `If-Match` for. A member of the body needs no header that
  browsers must be allowed to send, and is part of what an `auth` record for
  one request covers ([09 §4](../spec/09-authentication.md#4-one-request)).
- It's optional: a revocation must land whatever is there, and some records are
  only ever written blind.

The cost: it's as good as the relays asked. Two devices that each reach only a
relay the other doesn't both succeed. If only the relays then copy from each
other, the earlier edit is replaced and nobody is told. A client that
publishes to all of its user's homes finds out from the first one that has the
other edit.

Rejected:

- **A signed list of the versions replaced**, in the record. A relay could only
  say afterwards what had been overwritten, and had to keep it for a while so
  that someone could repair it. If it checked the list against the versions it
  had, relays with different ones disagreed on whether the record was valid. If
  it refused on it, copies between relays would depend on their order.
- **Always asking for it.** Then no one could write to a relay without reading
  from it first.

### Any kind may delete

**A field with `deletes` deletes what it names, in a kind of any definition**
([03 §6.2](../spec/03-definitions.md#62-deletes),
[04 §5](../spec/04-versions.md#5-deletion)).

- Before, relays knew the kind `deletion` by its id. A better one would have
  a new id, which older relays would store and do nothing with.
- Kinds can say more than that something is gone: a withdrawal with a
  reason from a list, or a correction that takes a regular record's place in
  one step.
- It gives no one new power. The kind of what's deleted says who may
  (`deleters`), whatever kind does the deleting.
- The condition is the field's presence. One on a value, such as
  `"status": "deleted"`, would have to say what happens when it changes back.
  So a kind that deletes is regular, and never expires, or is deleted but
  [with everything else](#deleting-everything-takes-the-root).
- `meta.deletes` does what the one kind id did: finds every deletion, to copy
  or explain it, and limits keys. It is the one `meta` path `allow` takes, as
  the record and its definition fix it and every verifier has both.
- Relays go easier on `deletion` and `erasure` alone: no challenge.
  Others could put a deletion of nothing on spam to get past one.

The cost: "every kind but `deletion`" no longer keeps a key from deleting, and
signers must look in the definition to warn. Rejected: effects in general.
The protocol's other kinds have one use each: checking any record needs
`signing-key`, and `auth` is part of a request.

### Deleting everything takes the root

**One record deletes all an identity published, and only the root can sign it**
([04 §5.1](../spec/04-versions.md#51-deleting-everything)).

- One by one, people can delete only what they find, a record they missed
  can be published again, and the deletions list all they had.
- A relay remembers one name and time per identity, as it does per address,
  and refuses even what it never had. That costs a lookup per record.
- **Being forgotten has to be final, and theft has to be repairable.** A relay
  can't tell which of the two a record signed with the same key is. The root
  tells them apart. So this is at once, and what a signing key deletes
  can be undone for 30 days.
- It's more than deleting one by one, a few hundred at a time, which a stolen signing key
  can still do. That takes a list of what there is, and time in which the key can
  be revoked, and [can be undone](#what-a-stolen-key-did-can-be-undone). An erasure is one record, and keeps out what a relay
  never had.
- It belongs with closing an identity, which takes the root anyway, to revoke its
  keys.
- The kinds deleted still say who may, and wraps, whose `deleters` is their
  reader, go too, as NIP-62 asks for gift wraps.
- It's a kind of its own, as a kind says what signs its records. Relays neither
  challenge it nor refuse it by their rules: someone leaving shouldn't have to
  pay to.
- It names its author, though it could be no one else, so that `deletes` and
  `meta.deletes` mean what they do in any kind.
- Earlier deletions go, as they do nothing more. They could carry
  text, and they list what was deleted.
- Key records stay: without them no one could check what's published later, or
  that a key was revoked.

The cost: whoever has lost their root can delete only what they can name.

Rejected:

- An `identities` field of `deletion`, beside `ids`. One kind would then need the root
  for some of its records and not for others.
- Letting any key do it, with signers that always ask. A thief's signer doesn't.
- Lifting it if its key is later marked `compromised`. Someone who had meant it
  could undo it by mistake, years later.
- A key that deletes only what it signed. Nobody could unfollow on a laptop whom
  they followed on a phone, and a lost phone's posts would take the root, which
  people would then keep at hand.

- `deletes` on a `filter`, with `{}` for everything. It could say "my posts
  before 2025", but relays would run every filter anyone ever published on
  each record they wrote since, and `meta.deletes` couldn't name what it
  deletes.
- NIP-62's `relay` tag, to vanish from one relay. A deletion means the same
  everywhere, and relays pass them on.

## Encoding

### JCS for canonical form

**RFC 8785.** Records have optional members and a free-form body, and JCS
has implementations in most languages.

### CIDs name their hash function

**Ids and slots of key records are CIDs around a multihash**
([05 §2](../spec/05-encoding.md#2-hashing)).

- Every signature covers an id. If SHA-256 broke, content could be swapped
  under existing signatures.
- Naming the function lets a later version replace SHA-256 without changing
  the form of ids. It costs 2 bytes.

Rejected: bare SHA-256 digests.

### CIDs, not digests

**"CID", in one form only: lowercase base32 CIDv1, `raw`, SHA-256.**

- "Digest" and "hash" read as hex, as Blossom writes them. People would fill
  them in that way.
- A CID says what it hashes and how, and IPFS tools read it.
- Other forms of the same bytes (`zb2rh…`, `Qm…`) are refused.

Rejected: a name of Ankh's own.

### `raw`, not `json`

**Every CID uses the `raw` codec.**

- Ankh's objects have no links, so the codec only decides which CID the
  bytes get. `raw` is the one `ipfs add`, AT Protocol blobs and Blossom give.
- Gateways serve JSON as `application/json` anyway.

Rejected: the `json` codec, which tools make only when asked.

### Full-length hashes

**256-bit SHA-256 everywhere, and full public keys as identities.**

- did:plc's 120 bits fall to 60 under Grover.
- SHA-256 is everywhere, and Nostr and Blossom already use it.

Rejected: truncation, SHA-3, BLAKE3.

### Base32 for CIDs, base64url for payloads

**CIDs are base32 (`b…`). Signatures and ciphertexts are base64url, with no
prefix.**

- Base32 is what IPFS prints. It survives lost case and selects whole on a
  double click.
- Compressed, every encoding comes within 2% of the raw bytes.
- base58btc is quadratic: 280 ms for an SLH-DSA signature.
- CIDv1 `raw` (`bafkrei…`) rather than a bare multihash, which IPFS reads as
  dag-pb.

Rejected: base58btc, Ankh's first choice.

### Base32 is permanent

**The multibase never changes** ([05 §2](../spec/05-encoding.md#2-hashing)).

- An encoding can't be broken, so only taste would change it.
- Another base gives another string, which breaks joins, `$in`, sorting and
  cache keys. Signed bytes can't be rewritten.

### Keys are multibase strings

**A key is its multicodec code and bytes in base64url, multibase `u`, with no
`did:key:`** ([05 §5](../spec/05-encoding.md#5-keys)).

- A DID names a subject. Signing and encryption keys belong to an identity
  and aren't one, so writing them as DIDs would make a person and their
  phone's key look alike. Bare, neither passes where the other belongs.
- An identity is still `did:key:` and its root, with nothing to convert.
  `did:key` writes post-quantum keys in `u`, so its resolvers take them.
- Signing and encryption keys need only multicodec's codes, not a place in
  the `did:key` specification, which lists neither Falcon nor ML-KEM.
- Unsupported keys may be in either of `did:key`'s multibases, and
  base58btc is capped at 256 bytes.

**`publicKey` is a key, and `key` the CID that names one.** One name for both
would make a key record's two `key`s different things. Not `pubkey`, which in
Nostr is the author.

Rejected: JWK, the web's JSON form for keys. It has no settled names for these
algorithms. Its optional members give a key many forms, where slots need one.
And an identity needs a string anyway.

### Timestamps: `published` and `updated`, in ISO 8601

**Two timestamps in ISO 8601 with milliseconds**
([05 §7](../spec/05-encoding.md#7-timestamps)).

- Seconds put quick replies before their parents and break paging.
- With one date, an edit either keeps the old one or jumps to the top of
  feeds.
- One fixed form compares as plain strings.

## Encryption

### Encryption is ML-KEM-1024 alone

**Encryption keys are ML-KEM-1024, with no elliptic curve beside it**
([05 §4](../spec/05-encoding.md#4-algorithms)).

- **What's sealed can't be sealed again.** Whoever copied it can wait for a better
  attack, so the margin has to be there from the start. Attacks on lattices like
  ML-KEM's are new, and expected to improve. The cryptographers who reviewed
  [those of November 2026](https://cirg.org/statements/1) advise the highest level that
  an application can support.
- **Few things are sealed.** A conversation takes one decapsulation, for the wrap that
  starts it, and its messages none ([Room](../kinds/room.md)). Each encrypted field
  takes one.
- **Opening is fast enough.** A new device opens every wrap and encrypted field its
  owner has. In the reference implementation, on a laptop, one takes 0.57 ms, so
  10,000 take 6 seconds, once. Native code takes 0.04 ms.
- A curve would be a backup that may not hold. Quantum computers break it, and
  [ordinary ones may](#elliptic-curves-are-on-their-way-out).
- It's a finished standard, in wide use.
- ChaCha20-Poly1305 does the encrypting ([below](#one-cipher)), under a key
  ML-KEM agrees on. Quantum computers at best halve its 256 bits.

The cost: nothing stands behind ML-KEM. Ciphertext, once copied, can't be
sealed again, so a break years from now, or a flaw in an implementation, opens
what was sealed. For what's sealed after, a new algorithm is a new type of key.

Rejected:

- **X-Wing**, ML-KEM-768 with X25519, so both must break. It takes 2.1 ms to open,
  nearly four times as long, for a backup worth less each year.
- **ML-KEM-768.** Its ciphertexts are 480 bytes shorter and its keys 384, and it takes
  0.36 ms to open. No known attack makes it practical to break. But the
  difference is small, and it's the margin that can't be added later. TLS to relays
  mostly has 768, as that's what browsers offer.

### One cipher

**ChaCha20-Poly1305 encrypts everything but pushes, each message under a key of
its own, which HKDF makes** ([06 §2](../spec/06-encryption.md#2-sealing)). Web
Push has its own cipher for those ([13 §3.3](../spec/13-push.md#33-the-message)).

- A nonce used twice under one key breaks the cipher. With a key for each
  message, the nonce is always zero, and there's none to get wrong.
- Many devices share a room's key and can't count together. So each box has 24
  random bytes, enough never to repeat, from which HKDF makes its key.
- What's sealed has a new secret from ML-KEM already, so it needs no random
  bytes beside it.
- Files, room records and sealed fields need one cipher, a finished standard,
  which more platforms have built in, Apple's among them.

The cost: an HKDF for each box, little beside checking a signature, and a step
of our own where a library has a function.

Rejected:

- **XChaCha20-Poly1305** for all but files. It makes a key from a long nonce as
  this does, but with a function of its own, HChaCha20, and never got past a
  draft.
- **XChaCha20-Poly1305 for everything.** As safe, and with no step of our own,
  but fewer platforms have it.
- **ChaCha20-Poly1305 with random nonces.** Of 12 bytes, two are the same with
  a chance of one in a billion after 13 billion messages under a key: plenty
  for a room, but a small margin where a large one is cheap.

### Ciphertexts say their type

**Every ciphertext starts with the code of what encrypted it, as keys and CIDs
do** ([06 §2](../spec/06-encryption.md#2-sealing)).

- Whoever opens one knows how, from it alone. So a new cipher can come later
  beside this one, and old records still open as they did.
- One it can't open for its type isn't mistaken for a corrupt one, so an app can
  say that it needs an update.
- **One code for the whole of it**, cipher, nonce and derivation, so there are no
  parts to combine wrongly, and nothing to negotiate.
- **The code goes into the key**, so changing it only makes opening fail. Nobody
  can have a reader take one cipher's output for another's.
- `ciphertext` is a type of field, so relays refuse one without it, and no kind
  can forget.

The cost: 3 bytes each.

Rejected:

- **The cipher in the encryption key's type.** A key says how to agree on a
  secret, which is another matter. A new cipher would take a new key from
  everyone, and rooms and connections have ciphertexts with no such key.
- **A field beside the ciphertext.** It can be lost or disagree, and what isn't in
  a record has nowhere to put it.
- **It in a file's bytes.** The file's secret says it already
  ([below](#encrypted-files-have-a-secret-each)), and its server would learn whose
  format it is.

### One way to encrypt

**What people keep for themselves is sealed to their own encryption key, as
what others send them is**
([06 §2.2](../spec/06-encryption.md#22-encrypted-fields)).

- One scheme, one kind of key, and one rule: whatever is encrypted names its
  key. So if a key leaks, its owner moves to another.
- It takes only a public key. Clients encrypt, signers only decrypt.

The costs: 1,544 bytes more than a symmetric box, and it's as safe as ML-KEM,
not as a symmetric cipher alone.

Rejected: a symmetric box, under one key from the derivation key. Nothing named
the key, so it could never be changed, and whoever stole it opened everything,
new as well as old. Only signers could make one, so `sign` had to encrypt.

### Encryption keys are kept

**An encryption key is replaced only if it leaks, and old ones are never thrown
away** ([06 §1](../spec/06-encryption.md#1-encryption-keys)).

- People expect to open their old messages and notes. An old key thrown away
  takes with it all that was sealed to it.
- Everyone who sends seals to the latest key, and all the owner's devices need
  it. Each change is a chance for one of them to miss it.

The cost: a leaked key opens everything ever sealed to it.

Rejected: a new key each month, the old ones deleted, so a stolen key opens
little. It protects only what's truly deleted, on every device, with the seed
the keys come from, and the messages have to be kept some other way.

### Encryption keys each have a record

**An encryption key's slot is its CID, as a signing key's is, and people
encrypt to the latest of a type** ([06 §1](../spec/06-encryption.md#1-encryption-keys)).

- So the `key` of a wrap, or anything sealed, is an address, even once the key
  is replaced. With one record per identity, each new key hid the last.
- Two devices that change the key at once make two keys, both known, rather
  than one overwriting the other.
- The latest by `published`, which edits keep, so an old key can be revoked
  without becoming current.
- None is deleted or expires, since the one before would become current again,
  perhaps a stolen one. `revoked` on the latest says to encrypt to none of its
  type.
- **Each type has a latest of its own**, so a new algorithm can come in beside the
  old. With one latest of all, whoever published a new type of key could get
  nothing from anyone whose app didn't know it yet, so nobody could be first.
- The sender picks among types, not the latest date: replacing a leaked key of an
  older type would otherwise bring everyone back to that type.

The costs: until its owner revokes the old type, messages from older apps are
only as safe as that. About 13 KB stays per change, and it takes one query
per recipient, where one could fetch many people's only key.

### What is sealed names its key

**A record with something sealed names the key it's sealed to**
([06 §2](../spec/06-encryption.md#2-sealing)).

- Keys may change, and a KEM doesn't say when it has the wrong one. Unnamed, a
  reader would try every old key, and couldn't tell a missing key from a
  corrupt payload.
- The same CID form as the `key` that signed a record, so keys are named one
  way everywhere.
- A field, not a prefix of the ciphertext: it can be seen, and queried, so an
  owner can find what a leaked key still opens.
- It tells relays which of a reader's keys was used, which is public anyway.

### Sealed fields are typed

**A kind says which field holds a sealed record, whom it's to and which key
opens it** ([03 §5.20](../spec/03-definitions.md#520-sealed),
[06 §2.1](../spec/06-encryption.md#21-sealed-fields)).

- Otherwise signers would know wraps by their kind's id, and nobody could make
  a wrap a little different, one that hides the kind inside, say, without
  every signer learning it.
- Permission is for the kind inside. For the wrap's, it would be for
  everything anyone sends: Nostr's "always decrypt" again.
- Signers open wraps but don't make them. Making one takes only a public key,
  and nobody signs it.
- It's bound to the kind and field it's in, as `encrypted` fields are.

Rejected: private messages as one record by nobody, with an `encrypted` field
its reader opens and the sender's signature inside. It needs no wrap, but what
hides the sender must then hold an author, key, time, readers and signature
beside the message: a record in all but name, which signers would have to
learn to sign. A signed record in an unsigned envelope says the same in one
sentence.

### Encrypted fields have a schema

**A kind says which fields are encrypted and what's in them, and permission to
decrypt is for one kind** ([03 §5.19](../spec/03-definitions.md#519-encrypted),
[12 §3.4](../spec/12-signers.md#34-decrypt)).

- On Nostr, "always decrypt" covers everything. A wallet's seed that one app
  encrypted is open to any other app its user lets read their settings, and
  signers can only guess from the plaintext what they give away.
- What's encrypted is data like any other, so it gets what other data gets: a
  schema, checked by whoever writes and reads it.
- Kinds are free to make, so each app has its own, and the kind is what a user
  needs to be told: this app wants your `example-notes`. Its name is hashed into
  its id, so nobody can show another.
- **The author, kind and field are authenticated with the ciphertext.** An app
  could otherwise put a stolen ciphertext in a record of a kind it may decrypt.
  Comparing the inside with the outside would catch that, but everyone would
  have to remember to, as ActivityPub's implementers do with embedded objects.
  Here a ciphertext in the wrong place doesn't open.
- Not the whole record: the signature covers it, and binding it would mean
  decrypting to edit a title, or even `updated`. Moving one among one's own
  records of a kind takes a key that may replace them anyway.
- A whole record in, so several fields take one call and one question, and a
  client can't pass the wrong place for a ciphertext.
- **Only what was opened out**, by field. The client has the rest already, and
  the signer hasn't checked it.
- There's no `encrypt`: it takes only a public key, so clients do it.
- Plaintext is never in a record, only beside it. One put in the field by mistake
  is refused, unless it's a string that could be a ciphertext: base64url, with a
  type, and as long as one.

The costs: relays see the kind, so they know who has `example-notes`; `readers`
hides it from the rest. And a changed schema is a new kind, to be allowed
again.

Rejected:

- One kind for all apps' data, with a label inside the ciphertext to ask about
  and allow by. It hides more from relays, but nothing says what's in the data,
  two apps may choose one label, and what apps share needs a label they agree
  on, which is what a kind is.
- NIP-44 v3's `kind` and `scope`, authenticated beside the ciphertext. It binds
  them as here, but clients pass them by hand, and nothing says what's inside.
- Doing without the type: a sealed record to oneself, in one kind for all apps'
  data. It hides the kind from relays. But it's a record in a record, each
  signed, and an app allowed to save its notes could replace another's, as the
  outer kind is the same.
- Encrypting inside arrays and objects: a field is enough, and its name says
  where it is.
- `decrypt` giving back the record with its fields opened in place. Each would
  need a mark to tell what's opened from what isn't, and it would look like a
  record without being a valid one.

### Encrypted files have a secret each

**A file is encrypted under a key of its own, which the record naming it holds
beside its URL** ([06 §3](../spec/06-encryption.md#3-encrypted-files)).

- Files are too big for records, and one copy serves every reader: each has
  the record, and so the secret.
- **The secret says how it's used**, as every key here names its type. NIP-17
  has the algorithm, key and nonce in three tags, which can disagree. A later
  type needs no new kinds, and software without it still shows the rest of
  the record.
- **In chunks**, as [age](https://c2sp.org/age) does, with its nonces, a
  published construction (STREAM). A video plays and seeks before it has all
  arrived, and no byte is used unchecked. NIP-17's AES-GCM over the whole file
  allows neither.
- **ChaCha20-Poly1305**, as [everywhere](#one-cipher). Chunks count their nonces,
  under a key for that file alone. AES-256-GCM in
  WebCrypto is faster, about 1,400 MB/s against 200 in JS on a laptop, but
  200 is far more than video needs, and without hardware AES is slow or leaks
  its key through timing.
- **`cid` is of what the server has, `size` of the file.** A hash of the plain
  file would let nobody but readers check a copy. The limit on images
  ([below](#heavy-media-is-invalid)) is on what they are, and the encrypted
  length follows from `size`.
- **Padded by [Padmé](https://lbarman.ch/blog/padme/)**, since an exact length
  is enough to recognize a known file. It adds at most 6.3%, and less the
  larger the file; a power of two, as for sealed fields, would add up to 100%.

**A kind says whether its files are encrypted.** Messages require it, so an app
that forgets can't send one. Posts and profiles can't have it: whoever has the
record could open the file, so it would hide nothing, and could look private.

The costs: a web client needs script to show an encrypted file. Someone who leaves a
room can still open what they read.

Rejected: `secret` as plain bytes, with the algorithm fixed for good or in a
field beside it; one secret for all of a message's files, which would need a
nonce for each; and deriving it from the file's hash, so that equal files are
stored once, which tells the server who has a file it knows.

## Relays

### A relay is an origin, and says where its endpoints are

**A relay's URL has no path, and its document at `/.well-known/ankh` gives the
`path` of all else** ([07 §1.1](../spec/07-relays.md#11-relay-urls),
[07 §1.2](../spec/07-relays.md#12-endpoints)).

- **`https://alice.example` can be someone's website and their relay.** Whoever has one domain
  needn't make another for the relay, nor know that one is wanted. The relay takes one path that
  no website uses, and whatever other they give it.
- **It's short enough to say.** People type relays, read them in settings and see them in links,
  and an app can show the host alone. With paths, `https://example.com/` and
  `https://example.com/ankh` could both be relays, and someone who left out the path would
  be told that there's none.
- **It's the web's own unit.** An origin has one certificate, one operator and one set of
  permissions, so nothing at one path is safe from another. A token is
  for an origin too, so there's no asking whether a URL is under another, which is easily got wrong.
- **RFC 8820 says to do it so.** A protocol
  [mustn't fix paths on others' servers](https://www.rfc-editor.org/rfc/rfc8820#section-2.3), as
  the URLs of a site are its owner's. It may have one under `/.well-known/`
  ([RFC 8615](https://www.rfc-editor.org/rfc/rfc8615)), and a document that says where the rest
  is.
- **It costs no request.** A client needs the document anyway, to know what the relay takes and
  asks. It's fetched once, and cached.

**`path` is a path, and not a URL.** One operator, one host and one connection answer for all of a
relay. A URL could name another's host, and every client would have to ask what that means for
tokens, CORS and trust, for each endpoint. It's joined to the origin as a string, and has only
characters that mean nothing in a URL, so it can't lead off the host.

The document allows no redirect for the same reason. A host that only sends people on to another
isn't a relay, and its owner can name the other instead.

Rejected:

- A URL with a path, as the relay's name. It needs no `path` in the document, but has all the
  above against it.
- A bare host as the name, `example.com`. It's shorter by eight characters, but isn't a URL, so
  it couldn't be in a field of URLs, nor say `http` or a port without rules of its own.
- Fixed paths at the root, such as `/records` and `/query`. They'd be in the way of a website's.
- Everything under `/.well-known/ankh/`. RFC 8615 has that for what's looked up about a site, not
  for the site's own API, and many servers treat it apart, as static files.
- A URL for each service, such as one for files, on hosts of their own. Files can be anywhere
  already, as records have their URLs, and someone may have a home for files alone.
- `ankh-relay` or `ankh/relay` as the name. The document may yet say more of a host than its
  relay, and nothing else is to be there.
- An existing document, such as `host-meta.json`, `api-catalog` or `did.json`. Each is another's,
  with links to follow before anything is known of the relay. So is a record in DNS, which web
  pages can't read.

### JSON over HTTP, compressed

**JSON, compressed by HTTP.**

| | JSON | JSON, brotli | Binary | Binary, zstd |
| --- | --- | --- | --- | --- |
| A page of 50 posts | 67,813 | 38,344 | 47,208 | 38,451 |
| One post, alone | 1,350 | 1,006 | 939 | 929 |

- Compressed, a page of posts is within 1% of binary. Signatures dominate.
- People can read it, and there is one form of a record.

Rejected: the binary format in [#13](https://github.com/ankh-protocol/ankh/pull/13).

### HTTP instead of WebSockets

**Relays speak plain HTTP** ([07](../spec/07-relays.md)).

- `GET` queries can be cached by browsers and CDNs, with one canonical URL
  per query. Proxies and logs see requests.
- A query typed by hand, for `curl` say, is a `POST`, which takes any form.
- Always over TLS, though records are signed: a signature doesn't hide tokens,
  private follows, push secrets or what someone reads, nor show that a revocation was
  left out. But for a `.onion` address, which Tor encrypts to the key that the address is, and
  for which certificates are hard to get.
- The key exchange only should be post-quantum, and none is named. What's private in a record is
  encrypted so already ([06](../spec/06-encryption.md)), a web app can't choose or see its
  browser's, and the web will move on from today's. Tor's to onion services
  [isn't yet](https://spec.torproject.org/proposals/355-revisiting-pq.html), so what's read
  over it, and by whom, could be recorded now and known later.
- HTTP/2 makes many small requests cheap, so there are no batches.
- Errors are status plus code ([below](#one-form-of-error)). Paging uses cursors.
  Live queries use SSE.
- Auth is a signed record in `Authorization`
  ([below](#one-way-to-sign-in-anywhere)). CORS is required.

Rejected: WebSockets, which can't be cached, need their own framing and
auth, and push people to build gateways.

### One form of error

**What went wrong is always `error`, an object with a `code`**
([07 §1.6](../spec/07-relays.md#16-errors)): as a relay's whole answer, for a
scheduled record that failed, and for a file it wouldn't keep.

- The last two are lists, whose entries have members of their own. With the code
  itself in `error`, what comes with it would be among those, and `key` wouldn't say
  whose it is.
- Signers need the object too, as `error` is beside `id` there
  ([12 §2.2](../spec/12-signers.md#22-errors)).
- A relay's own failure is `failed`, not `error`, which every one of them is.

### CORS allows everything

**Relays answer `*` for origins, methods and headers alike**
([07 §1.4](../spec/07-relays.md#14-cors)).

- Listing them protects no one. Any origin is let in, and with no cookies, a page
  can only act as someone who gave it a token.
- Lists go stale. Uploads could be resumed by every app but those on the web, as
  `PATCH` and its headers weren't listed.
- `*` works only for requests without cookies, and with `Access-Control-Allow-Origin: *`
  so does everything else.
- Browsers do let `*` cover `Authorization`, though the standard says it doesn't. It's
  named so that nothing depends on which of them changes.

### Answers link to their schemas

**A `Link` header on each JSON answer says where its JSON Schema is, and
relays should send it, but needn't** ([07 §1.7](../spec/07-relays.md#17-schemas)).

- Someone who opens an answer in a browser can be told what each member means,
  by a viewer that knows nothing of Ankh.
- JSON Schema recommends this header. It leaves the body alone, so it can be on
  every answer, errors too.
- Relays serve the schemas themselves. Software that has them built in is never
  behind them or ahead, as it could be of a copy elsewhere, and a relay on a
  private network has them too.
- It isn't required. It's useful on each relay that has it, whatever others do,
  and no client may depend on it.

Rejected: `$schema` in the information document. In JSON Schema it names what a schema is written
in, and only editors take it as a link from what isn't one. Records couldn't
have it without signing it, so it would describe one answer out of many.

### Definitions travel with every record

**A request to publish carries every definition its record is checked against,
and is refused without them, even by a relay that has them**
([07 §2](../spec/07-relays.md#2-publishing-records)).

- Publishing is one request that depends on nothing the relay already knows.
  Clients don't track which relay has which kind, ask first, or retry.
- Leaving one out fails at once, on the first relay a developer tries. If
  relays took records of kinds they knew, a client that forgot definitions
  would work on its author's relay and fail on someone else's. For the same
  reason the protocol's own kinds are no exception, nor are records the
  relay already has.
- A relay stores a definition only with a record it took, so the author's
  limits, work and challenges cover it. Definitions given alone, unsigned,
  would be storage anyone could fill.
- A deletion's addresses need theirs too: whether an address may be deleted is
  for its kind to say.

The cost is upload. Definitions of the kinds defined here are 0.2 to
6.1 KB, 0.1 to 1 KB compressed, and a post's is larger than most posts.
Readers never pay it: queries send no definitions, and each is fetched once
and cached for good. A relay that knows a kind only hashes its definition.

Rejected:

- An error for a kind the relay lacks, and a retry with the definition. It
  comes up only for a new kind on a relay new to it, so it's the path clients
  would leave untested.
- Optional definitions, for the reason above.
- Key records sent the same way. They're about 12 KB, and every new identity
  meets `key-missing` on every relay, so clients can't miss it.

### Definitions are files, not records

**Relays serve a definition at `GET /files/<kind>`**
([07 §4.1](../spec/07-relays.md#41-serving-definitions)).

- Signing a definition did nothing, since its hash proves it. Signed `def`
  records tied kinds to keys and needed special rules.
- A kind is the CID of its definition's bytes, so the definition already is a
  file, like any other: public, checked by its hash, and never
  changing. One path and one set of rules does for both, and whoever defines a
  kind can put it on any relay that stores files.
- A folder of static files on any host answers for them too, so the host of a kind's
  documentation can have its definition, as this site does. It may not know that they're
  JSON, which is no matter to a client that checks the hash.
- Relays never see records sealed in others, so they don't learn their kinds.
  An app that opens one needs code for it anyway, and has its definition there.

The cost is for whoever runs a relay that stores files: all of
`/files` can't go to a bucket unless the definitions are put there too.

Rejected:

- `def` records.
- `/kinds/<kind>`, which said what the bytes are. Whoever asks for a kind knows.
- `/ipfs/`. No IPFS node fetches from relays. A kind is still the CID that
  `ipfs add --cid-version=1` gives, so gateways serve it anyway.
- Records by their ids there too, as one path for all that has a CID. They can be
  private, deleted and replaced, and an id isn't the hash of the bytes sent, which
  have the `id` and `sig` in them.
- `/blobs`, for all of it. It's the more exact word, as they have no names, but
  "file" is everyone's.

### Relays ship with seven kinds

**A relay has only the protocol's own kinds until records teach it others**
([07 §4](../spec/07-relays.md#4-kinds)).

- Every request carries the definitions it needs, so a relay loses nothing by
  not having them beforehand.
- If relays had the standard kinds built in, something would come to depend on
  it, and new kinds would work less well than old ones.
- A relay can't say that a kind it doesn't know has readers. So a stream asked
  for before the first wrap arrives is ended when it does
  ([08 §12](../spec/08-queries.md#12-readers)), rather than left silent.

### A high floor

**A relay speaking v1 supports everything in 07**
([07 §5](../spec/07-relays.md#5-what-every-relay-supports)).

- Apps build for what the weakest relay does. On Nostr, NIP-50, NIP-45 and
  NIP-29 are extras.
- Nothing is deployed yet, so this is the moment to set the floor high.
- Limits have floors too, or a feature exists only in name.
- What's cheap for a relay and useless unless every relay has it is required:
  `meta.work`, which filters strangers out of a feed, and a comment on idle
  streams, without which a client can't tell a quiet one from a dead one.
- HTTP/2, because 20 subscriptions don't fit in the six connections a browser
  opens to a host over HTTP/1.1. A proxy gives it to any relay.
- `gzip` and `zstd` both ways. Browsers can make `gzip` themselves; `zstd` is
  faster and smaller. Others are named by HTTP's own `Accept-Encoding`.
- What a relay asks, whom it lets in and what it keeps stay its own choice.
  Those are its costs and its community, and no app can be built on every
  relay agreeing.

The cost: a relay is harder to write. Libraries and a conformance suite pay
it once. Rejected: optional features.

### Relays hold what is scheduled

**A scheduled record is an ordinary one with a later time, which a relay keeps
to itself until then** ([07 §7](../spec/07-relays.md#7-scheduled-records)).

- Something has to be running when the time comes, and a phone may not be. The
  relay is, and the record goes there anyway.
- The record says when it's from already. So there's no other time to sign or
  compare, and once it's published nothing shows that it was scheduled.
- It has a time of its own, so a relay that leaks it can't have others take it
  early.
- It's checked twice: when it's scheduled, so the user hears of what's wrong
  while they're there, and when it's published, as keys, roles and versions
  change.
- One that fails stays in the list. The user isn't there to be told.
- Every relay does it, as anyone's home may be any relay. On some alone, a post
  would come out at one home and not another.
- It has an endpoint of its own, so a device whose clock is wrong is still told
  `future`, rather than have its posts wait for days unseen.

The cost: the relay reads it early, and a canceled record is one that the relay
has, signed.

Rejected:

- A kind that holds a record to be published. Relays would act on it by its
  name, others could see that it's there, and canceling it would be a public
  deletion.
- A service with a limited key, or one that is given the record. It's one more
  thing to trust and to run, and does what the relay does.
- Signers publishing it. They never publish what clients ask them to sign, and
  one on a phone is off as often as the app.
- Encrypting it to the relay's future self, or to a service that gives out keys
  by the hour. The first hides nothing from the relay, and the second is another
  party that everyone has to rely on.
- Canceling by a deletion. It's public, and one dated now doesn't reach an
  address first published later.

## Queries

### Queries modeled on MongoDB's

**MongoDB-style filters over members and body paths**
([08 §2](../spec/08-queries.md#2-filters)).

- Developers already know them. Nostr filters can't say "and", ranges or
  "not".
- The spec defines every operator, so nobody needs to know MongoDB.
- `sort` takes `-1` for descending, as MongoDB's does. It's the one negative
  number allowed ([05 §1](../spec/05-encoding.md#1-json-and-canonical-form)), as
  a query isn't signed or hashed to an id.
- One deliberate difference: the bounds within a single range condition must
  be met by the same value, so an index can use both.
- **`$only` is Ankh's own**: all of an array's values are among these. Limited
  keys need it ([01 §4.1](../spec/01-keys.md#41-limited-keys)), and in MongoDB's
  operators it takes a double negative, `{"$not": {"$elemMatch": {"$nin": […]}}}`,
  which also matches a record with no values, and so a sign-in for everything.
  Whoever forgot that gave a key away.
- Relays bound costs with limits, short pages and refusals.
- **Records that tie by a value or score go by `published`**, and only then by id. An
  order by hash means nothing to people, and many comments share a depth. Relays keep
  the time beside each value they sort by, so it takes no more reading.
- **What could match nothing is an error**, if the relay can tell: a path that no kind
  the filter names indexes, or a kind with readers named in `$or`. An empty answer
  looks the same as nobody having written anything, and developers would believe it.
  With kinds the relay doesn't know, it can't tell, and finds nothing.

Rejected:

- MongoDB's aggregation pipeline. Its results aren't signed, its
  cost is unbounded and it can't be kept live.
- `$nor`. Every condition has its opposite, such as `$ne` for `$eq`, so
  none of several is those side by side, and `$nor` would be a second way to
  say it.
- A URL that takes a query in any form, and redirects to its one URL. Every
  relay would have to do it, to spare whoever types one by hand a `POST`.

### Clients say what they can check

**Each query's `accept` lists the DID methods, types of key and types of CID
the client supports** ([08 §7](../spec/08-queries.md#7-accept)).

- Defaults are fixed forever, so old clients get only what they can check.
- It reaches everything a query reads, subqueries and counts included.
- A record must pass all of its forms, which `$in` can't express.
- Unknown values are ignored, so newer clients work with older relays.
- `encryption` is for keys the client can check but not use. A query for
  someone's key wants the latest of those it can encrypt to, and without this
  would get the latest of all.
- So a relay refuses an encryption key of a type it doesn't know. It couldn't
  tell whom to send it to, and to keep it and never send it would leave its owner
  thinking that it's published.

Rejected:

- `meta.alg`-style conditions in `where`. With no condition, a client gets
  everything, and they left key records out.
- An `algorithm` beside an encryption key's `publicKey`, to filter by. The key
  says its type already, so the two could disagree, and a client that forgot the
  condition would find a key it can't use.

### Fields

**`fields` is MongoDB's projection, plus `meta` paths.** A partial answer
isn't a record. It is for trusted relays and must never be stored as a
record.

### Joins

**A query can depend on records**, such as "authors my follows name"
([08 §8](../spec/08-queries.md#8-joins)).

- Feeds, mutes and moderation work without sending thousands of authors.
- A subquery that is too large is refused, never truncated.

### Includes

**A query can ask for the records its page leads to**, such as quotes,
profiles and keys ([08 §9](../spec/08-queries.md#9-includes)).

- Otherwise a client can't ask for the profiles until it has the posts. Each
  such step is a round trip, perhaps 100 to 300 ms on a poor mobile network.
- It is the join there already is, on the page: `$select` without `$from`.
- Each sees what the ones before found, so nothing nests, and one include at
  the end gets the keys of everything.
- Each is a lookup, so what it finds is bounded by the page. "The comments on
  each post" could be any number, and would need limits for each post, and
  cursors within pages.
- A stream sends what's included again when it changes, so a client learns of
  a revoked key.

The cost: every relay has to do it, streams included, and records the client
has are sent again: a key record is about 12 KB against 1.3 KB for a post.
Requests themselves cost little on one HTTP/2 connection, and those for one
record are shared by every cache. So it is only when asked, best for a first
load.

In streams it costs a relay most, and saves most too. For 20 posts by 9 people, over a
simulated phone's connection (90 ms, 10 Mbit/s), with nothing kept from before:

| | First post | Five | All | KB |
| --- | --- | --- | --- | --- |
| A stream that includes profiles and keys | 123 ms | 303 ms | 418 ms | 104.5 |
| A stream, then requests for them | 221 ms | 313 ms | 436 ms | the same |
| A page that includes them | 462 ms | 478 ms | 538 ms | the same |

- That's if relays flush what they compress after each stored record. It takes 5% more
  bytes, and without it nothing arrives before `live`.
- With the keys and profiles kept, a stream without `include` is faster: all is there
  in 234 ms and 17.2 KB, not 402.
- A stream with both takes the reference relay some 12 KB of memory more, and 28 µs
  more for each new post that matches.

It's in the first version because a feature is easier to drop after release
than to add: apps can't count on a new one until every relay has it. It has yet to be
[tried in a real client](todo.md#requests).

Rejected:

- A query member for keys alone. They are one include.
- Always sending keys, client key lists, `Link` hints, and per-client memory.

### Full text across fields

**`$text` searches every `text` path of a record.**

- Every word must match. Phrases and `-exclusions` work.
- A search that only excludes is refused, since it needs a scan.
- Autocomplete stays per field.

### Relays rank by fields of their own

**A relay can say of a `meta` field of its own that queries may sort by it**
([02 §4.8](../spec/02-records.md#48-a-relays-own)).

- What's popular, or whose name to suggest first, takes knowing who reacted to what,
  and whom to believe. Only a relay has all that at hand, and it can't be told from
  the records of one page.
- **How to rank isn't in the protocol.** Any formula would be gamed, and would have to
  change. Each relay has its own, says what it means, and people choose the relay.
- As a sort, it goes with every filter, search, join and include there is. So one
  field gives what's popular on a topic, among those someone follows, or for some
  words.
- A relay's document says which fields can be sorted by, as a relay needs an index for each.
  Others can still be filtered by, or sent.
- **What favors the new needn't change with time.** A score that halves every day,
  `score × 2^(−age ÷ day)`, puts records in the same order as
  `log2(score) + published ÷ day`, which changes only with the score. So pages
  don't move by themselves, and an index holds. As an integer, it's that times a
  million, say.

The costs: a record whose score changes between two pages may come twice, or be missed.
And an app that wants a ranked feed needs a relay that has one.

Rejected:

- **An endpoint for feeds.** It would need filters, pages and includes of its own, and
  couldn't search.
- **Standard fields, such as `meta.hot` on every relay.** Each would mean something else
  anyway, and a small relay would have to work out what nobody asks it for.
- **Records by the relay with a score each,** joined to what they're of. That works
  already, for a list that all can check who made. But a join gives no order, so it
  can't rank what a filter or a search finds.
- **Sorting by any `meta` field.** `meta.bytes` or `meta.work` would need an index on
  every relay, and nobody reads in that order.

### Subscriptions are queries

**A subscription is `/query` with `Accept: text/event-stream`**
([08 §10](../spec/08-queries.md#10-subscriptions)). It sends stored records,
then `live`, then new ones.

- There is no gap between the stored answer and the stream, as with Nostr's
  `REQ`/`EOSE`.
- Feeds are personal, so caching them saves little.
- `EventSource` sends that `Accept` by itself. Relays add `Vary: Accept`.
- A client that lost its connection goes on from the last `meta.seq` it read,
  on every relay, whatever it missed.
- MCP, LLM APIs and Kubernetes arrived at the same design.
- `gone` says what was deleted, or replaced by what doesn't match, as an app
  would go on showing it. To find out by itself, it would have to subscribe to every
  deletion by everyone it shows. The relay checks what the deletion names against the
  query, so it needn't remember what it sent to whom.

Rejected: a separate stream endpoint, whose gap every client would have to
close; and SSE's `Last-Event-ID`, a second way to resume, which would need the
relay to know what a client was sent, and can't work with `include`.

### A count is one relay's

**Relays answer with a number, and a client that asks several shows the
largest** ([08 §11](../spec/08-queries.md#11-counts)).

- Counts can't be added, as relays hold the same records. The largest is never
  more than there are, if the relay is honest.
- It's seldom far off where people look: follows of someone, and reactions and
  comments to what they wrote, go to their homes too
  ([11 §3](../spec/11-homes.md#3-publishing)), so one of those has nearly all.
- A relay can keep a number up to date as records come and go, however many
  there are.

The cost: a count is too low where no one relay has everything, as of reactions
to a web page, which has no homes.

Rejected: HyperLogLog registers with each count, as NIP-45 has, which merge
without counting anything twice.

- Authors choose their slots and ids, and so their hashes. 20 million tries, half
  a minute in JavaScript, find 256 comments by one identity that it takes for 16
  million. Hashing the query too only makes that a search for each query.
- So clients had to keep the estimate between the largest count and the sum. An
  attacker could still choose where in between, which is all that it told.
- Relays had to hash every match for each count: 0.3 s of blocking for 70,000,
  and seconds for a million, to answer clients who mostly ask one relay.

### One of each author

**A query can ask for only the first match of each author, and a count for how
many authors there are** ([08 §5.1](../spec/08-queries.md#51-one-of-each-author),
[08 §11](../spec/08-queries.md#11-counts)).

- Follows, reactions and reposts have one address for each author and target, so
  counting them counts people. Posts, comments and reports don't. How many people
  use an app, or write on a topic, took reading every record.
- A join comes close: the profiles of whoever wrote what matches. But it leaves out
  those whose profile the relay hasn't got, and a relay may refuse it over
  `maxSubqueryValues` ([10 §1.2](../spec/10-policy.md#12-limits)).
- In a query, one who writes a lot can't fill the page. A client can leave out
  repeats itself, but may read thousands of records for twenty people.
- **A page needs no memory of the ones before.** A record is sent if its author has no
  match before it in the order, which a relay can look up, so the cursor is a
  position as in any query.
- Relays needn't keep anything new. Of 70,000 statements by 2,000 people, the
  reference relay counts the authors in 0.1 s, or in 3 ms those of the last thirtieth
  by time. A first page takes under 1 ms.

The costs: a later page looks up each author on it who's new to it. In the reference relay, one
that reads as much as it may takes up to 170 ms, against 66 ms for a query without
`distinct`. And after someone who wrote 20,000 records in a row, some pages are short.

Rejected:

- **Any field in place of `author`.** That's grouping, and next come sums and the
  largest groups, which no index answers. Who wrote something is what's asked, and
  every record has an author.
- **`distinct` in a subscription.** Each new record would be its author's first in the
  usual order, so it would leave out nothing, or have to take back what it sent.
- **With a sort by `meta.score`.** Relays rank all that a search finds, and would
  again for each author.
- **With `split`.** Its ranges are to compare records by. The authors of each
  don't add up to those of all.

### Counts by value, but only named ones

**A count can say how many match with each of several values**
([08 §11.2](../spec/08-queries.md#112-for-each-of-several-values)).

- A page of 20 posts shows the reactions, comments and reposts of each. That took 60
  requests, and now takes three.
- It costs a relay what those counts would, as each is a look in the same index, and
  the large ones it keeps up to date serve both.
- The numbers are in the order that the values were asked in. As members of an
  object they'd repeat URIs that the client has, and 5 would be the same as `"5"`.

The cost: for a page of few posts that everyone reads, counts of one post each may
come from a cache, and counts of just these 20 won't.

Rejected: any value there is, such as the most used topics. That's MongoDB's
`$group`. No index answers it, so a relay would read all that matches, and refuse it when
that's a lot. Whoever wants that can read the records and count.

### Relays compare by ranges of time

**A count can be split into ranges of time, each with a fingerprint, and a relay
finds what it lacks where they differ**
([08 §11.1](../spec/08-queries.md#111-splitting-by-time),
[07 §6](../spec/07-relays.md#6-syncing)). It does what
[NIP-77](https://github.com/nostr-protocol/nips/blob/master/77.md) does for
Nostr.

What one relay sends and gets to find what it lacks, when each has 10,000
records that the other has too, 1,000 of them since the last time, and as many
of its own as it lacks. Queries, and answers compressed, without headers:

| Missing | Following by `meta.seq` | 16 buckets by hash | Ranges of time |
| --- | --- | --- | --- |
| Nothing | 45 KB | 0.9 KB | 1.0 KB |
| 10, since the last time | 47 KB | 264 KB | 24 KB |
| 100, since the last time | 50 KB | 353 KB | 44 KB |
| 10, from before it | not found | 222 KB | 41 KB |
| 100, from before it | not found | 353 KB | 226 KB |

- Following can't find what was missed before the last `meta.seq` read, so
  something has to compare.
- What relays lack is mostly recent, and by time it's in one place.
- Each step is a query of its own, so a relay keeps nothing for whoever asks.
  It works over any connection, however often that breaks.
- It takes any query, so a phone can compare one day, or one author.
- It's a member of counts, not an endpoint, since what it answers is a count.
- Every relay has it. A relay can't be compared with one that doesn't, and two
  that can't compare never know what they lack.
- Ids are hashed in the order of the ranges, by time and then id, so a relay
  hashes as it reads its index, and sorts nothing.
- **Pieces end where an id says so**, so everyone cuts the same, and a record
  that comes or goes changes its own piece and no other. A relay keeps a CID
  for each, some 4,000 for a million records, and reads again only the pieces
  that changed, and those that a range ends inside. The reference relay takes
  2 s to split a million records the first time, in steps of some 30 ms, and
  then 0.02 s, whatever was published since.
- Pieces cut by count would all move when one record is added to the first, and
  pieces cut by time would hold one record or a million.
- An author can choose ids that end pieces, or don't. That makes pieces
  shorter or longer, and so a relay's work, but never hides a record: each
  CID is still of every id in it.

The cost: a relay has to be told of every record that comes or goes to keep its
pieces, and reads every id the first time, or when it doesn't keep them.

Rejected:

- **Buckets by hash**, such as by an id's first digit. New records land in all of
  them, so between two live relays most differ, and are listed whole.
- **Negentropy itself.** It's the same idea, in a binary message of its own. Here
  the ranges are JSON, asked for by the queries relays have.
- **A filter of all that one has**, as bitchat sends. It's smaller for a few hundred
  records, but grows with all of them, and by chance leaves some out.
- **One hash of all of a range's ids.** Every change to a range, and every move of
  where it ends, would take reading and hashing all of it again.
- **A sum of the ids' hashes**, which an index could keep, so that nothing is
  read. Whoever chooses ids can make other records with the same sum, and
  so hide that some are missing. One made to withstand that, such as
  [LtHash](https://eprint.iacr.org/2019/227), is another hash in the protocol,
  with 2 KB to make and add for each record, and pieces do without.

### Readers, for records to a few

**A kind can name a field of identities who alone may read its records**
([08 §12](../spec/08-queries.md#12-readers)).

- Without it, anyone could ask a relay for everyone's wraps, and learn who
  receives how many and when.
- A filter must name the kind: no other query's
  answer depends on who asks, so they still cache.
- Asked for without authenticating, they're refused, not left out, or an app
  that forgot to sign in would say there are no messages.
- The author reads only if listed, so the definition says everyone who may,
  and a kind can be the author's alone.
- It hides records from other users of a relay, not from the relay, as
  NIP-42-gated reads do.
- Connection messages have it too, though their identities are random. Without
  it, anyone could list every connection on a relay: which two talk, when and how
  much, with the ciphertexts to keep. Only `to` reads them: the sender has its
  own, and the relay's answer says they were stored.

The cost: a side of many connections, such as a signer with many apps, needs a
subscription for each, as each has its own identity and a request
authenticates one. Without `readers`, one subscription would cover them all
([to do](todo.md#requests)).

### Unlisted records, for those who share a secret

**A kind can name a field whose value one must know to find its records**
([08 §12.1](../spec/08-queries.md#121-unlisted-records)).

- `readers` needs readers named in the record, and a request signed by one, so
  the relay knows who talks with whom. People who already share a secret can
  show that they do by naming a value made from it, and nothing else.
- Without it, `{"kind": "<room-record>"}` would list every private conversation
  on a relay, with its ciphertexts, for anyone to count, date and keep.
- It must be named outright. If a range or `$exists` found them, values could be
  searched for.
- It's in the protocol, as relays enforce it. What the value is made from isn't.

**A relay that keeps such a place takes records there from anyone who knows it**
([10 §1.1](../spec/10-policy.md#11-which-records-it-takes)). Otherwise each
member would have to be let in by each relay, or authenticate as an identity
made for it: 12 KB and a slow signature a head. The relay limits the place
instead, or whoever opened it.

Rejected: `readers` naming an identity that all in a conversation share, whose
key they all hold. Every request would be signed, each room would cost a root
and a key record, and a subscription to each, as a request authenticates one.

## Authentication and relay policy

### One way to sign in, anywhere

**An `auth` record names a service by its URL, and relays are one such
service** ([09](../spec/09-authentication.md)). Nostr has two: NIP-42 for relays
and NIP-98 for the rest.

- It names the service, not the request, so one signature does for 10 minutes
  of requests, and the user is asked once. TLS already protects the request.
- **It can be bound to one request**, as NIP-98's always is, for services that
  spend or delete. It's in the first version because adding it later would
  make another kind. Every service must check it, or a client that bound a
  token would be no safer.
- A Nostr event carries its key. Here the service needs a ~12 KB key record,
  more than many servers take in headers, so it's sent apart, once.
- The refusal says it all in `WWW-Authenticate`, as services have error bodies
  of their own. Clients check `url` against the URL they asked, or one service
  could get a token for another.
- Signers and limited keys go by `url`: leave to sign any `auth` record is
  leave to sign in everywhere.

**A token can be for some operations only**
([09 §8](../spec/09-authentication.md#8-operations)).

- A token is a bearer's. An app that only reads shouldn't have to hold one
  that can publish, nor one that uploads an album one that can delete it.
- Between a token for everything and one for a single request there was
  nothing: the first allows too much, and the second takes a signature for
  each file.
- It's in the first version for `request`'s reason. A service that didn't
  check it would take a narrow token as a wide one.
- Signers and limited keys can go by it, as they do by `url`, so a stolen key
  may be good for queries alone.
- Operations are named by kinds, as records' types are: no registry, and
  anyone can add some. A relay's are in the protocol.
- A service that names none refuses a token that lists some, so a client
  learns that it isn't limited there, rather than thinking it is.

Rejected:

- Plain names, as `file-upload`. They're shorter, but a client could write
  anything there, for a signer to show as if it knew it. A CID is known or not.
- Letting an empty list mean everything, or nothing. One is a trap, and the
  other of no use.
- Methods and paths. They'd need patterns, and a signer couldn't say in words
  what they allow.

**A service can take key records itself, and never ask a relay**
([09 §3.1](../spec/09-authentication.md#31-key-records)).

- A key record proves itself, as the root that signed it is in the identity. So
  it doesn't matter who brings it, and a website needs no more than one
  endpoint, a table and a check of signatures.
- The endpoint is a relay's own, `POST /records`. So a service that has a relay
  can name that instead, and clients do the same either way.
- **A revocation is a version of the key record,** so it's sent the same way.
  The client brings it, as a user whose key was stolen signs in with another.
- **`connect` gives the key's record** ([12 §3.1](../spec/12-signers.md#31-connect)),
  or a website's page would have to ask a relay for its user's. A new user's may
  be on no relay that the app knows, so its first post would fail too.

The cost: a stolen key works at a service until the user next signs in there, or
its `until`. Passwords, passkeys and SSH keys are no better, and most have no
`until`. An app that talks to no relay never learns of a revocation, so it brings
none.

Rejected:

- A signer's method for the records of the key and all revoked ones. The first is
  needed by every app, so it comes with `connect`. The others are on the
  identity's homes, and at 12 KB each, three were more than a remote signer's
  message holds.
- Every service looking on a relay it chose. It would depend on one, which may
  be down or refuse the user, and would hear only of what reached that one.
- Every service asking the user's homes. It would have to fetch URLs that users
  give it, and do without when they don't answer, and whoever has an unlimited
  key can name other homes.
- A relay named by the client: a thief would name one that hasn't heard.
- Relays signing that a key isn't revoked: services would have to choose which
  relays to believe.

**The token is the whole record, in base64url.**

- It's what the signer gave, and is checked as any record is, so there's no
  second form to take apart and put together.
- It says its `kind`. A service can tell a later version's `auth`, or a record
  that was signed for something else, from a bad token.
- The cost is about 490 characters: 1.7 KB, not 1.2. That fits easily in the
  8 KB services take, and one token does for 10 minutes of requests.

Rejected:

- Leaving out `id` and `kind`, which a service can work out, and putting the
  signature after a dot, so it isn't encoded twice. That saves the 490, about
  300 of them the signature's, and 90 each for the others. It needs rules of
  its own for what's missing, and for when it isn't.
- Leaving out `author` too, which the key record gives. The id couldn't be
  computed, or its work checked, before the key record is found.
- A binary form: a second encoding of records.

### A relay says only what differs

**A relay's document has what it adds and what it asks. What every relay does
isn't in it** ([10 §1](../spec/10-policy.md#1-relay-information)).

- A list of what's supported invites leaving things out of it. NIP-11's
  `supported_nips` is the menu that made Nostr's extras optional.
- With defaults for all but `path`, a client has one
  case, not one for "absent" too.
- What comes after is a member of its own: later documents' by name, others' by
  URL, so two can't take one name. Its settings go with it.
- `accept` lists the forms a relay takes, in the names records use for them. So
  a client that passes on others' records can look one up, without knowing the
  document that added it.
- Every limit a relay refuses by is listed, with a floor. A limit that isn't
  can't be told from a relay that's broken.

Rejected:

- A version of the specification. There's only one, so it says nothing. If
  another ever has to be told apart, it can add a member, and a relay without it
  is of the first.
- A list of features, apart from the other members. Clients ignore members they
  don't know anyway, so it adds a level and nothing else.
- The types of challenge a relay may ask. A client can do work before it's asked,
  but not finish a page it has no URL of, and the refusal lists what will do.
- The software it runs. No client should act on it, and HTTP has `Server` for it.
- A default page size of each relay's own. The same query would send different
  records on each, and whoever cares gives a `limit`.
- A limit on the size of records beside the rules' `maxBytes`. Every record goes
  by a rule, so there would be two for one thing.
- A limit on how deep subqueries nest. How many there are bounds that too, and
  how many values they find bounds what they cost.
- How many pushes a relay sends before it holds back. It refuses nothing, and
  the last push says that there may be more.

**Rules for records are filters**
([10 §1.1](../spec/10-policy.md#11-which-records-it-takes)).

- What a relay asks depends on the record: its kind, its author, its topic. A
  member for each, as `kinds`, or work by kind,
  can't be combined, and each new policy would need another.
- Clients and signers have the filters already, for a key's `allow`, which are
  decided from the record alone. So a client knows before it mines or signs.
- The first match decides, so there's nothing to combine, and exceptions go
  above what they're exceptions to.
- `keep` and `history` say what NIP-11's `retention` did: people should know
  that a post will be gone in a month before they post it there.
- Deletions and revocations go past the rules, or a relay could hold records
  whose author can't take them back.
- Lists of those let in stay with the relay, as they say who its members are.

The cost: a relay's own list of refused words, or a limit by address, isn't
said by any filter. The refusal says it.

Rejected: a flat list of kinds; leaving it to `description`; and letting the
strictest or the sum of several rules apply, which no one could read.

### Challenges, asked of identities

**A relay can refuse any request with challenges, any one of which lets it
through, and what it grants goes to an identity**
([10 §2](../spec/10-policy.md#2-challenges)).

- One mechanism for every gate: work, a captcha, a payment, an invite, the
  relay's rules. A page at a URL covers all but work, so relays add gates
  without the protocol growing a type for each.
- Alternatives, not one gate: a phone can solve a captcha instead of
  mining, and a bot that can't solve one has to mine.
- Tied to an identity, so a relay limits, prices and remembers by identity.
  The auth record already says who; a token apart from it would need work of
  its own when a request needs both.
- Grants are relay state. Nothing comes back to the client, so there is no
  token to steal, share or expire.
- The client polls a `url` challenge rather than giving a callback, which
  would need an address the relay can reach, or more machinery.

Rejected: ways to pay in the challenge itself, for wallets to pay without the
page. A relay would make an address or invoice, and watch it, for everyone it
refuses, and refusals are free to cause. On the page it makes one once someone
chooses to pay, in whatever way it takes, and the protocol needs no rules for
budgets, late payments or paying twice.

**A relay can offer a `url` challenge before it asks for one, in a header of an
answer that went through.** Otherwise a person first hears of it when they're
stopped, halfway through a post say.

- A header, as it's the same for publishing, queries, counts and streams, and
  leaves answers as they are. It has only the URL: a description in any
  language doesn't fit in a header, and the URL answers with it.
- Only `url` challenges, as clients do work by themselves when asked.
- What is left isn't a number in the protocol, as relays may count time,
  requests or anything else. The description says it, for people.

Rejected: an unsigned work token for anonymous readers. It needs work of its
own beside an `auth` record, and a second kind of credential everywhere.

### Prices move, within a grace window

**What a relay asks may rise with load, a bit a minute at most, and work
meeting what it asked an identity in the last 10 minutes is still taken**
([10 §4](../spec/10-policy.md#4-work-under-load)).

- Clients learn the price from the refusal, not a header. The price differs
  by identity and address, so no number for the whole relay would be right.
- A refusal costs little: each bit doubles the work, so work done to the old
  price is a small part of the new.
- The grace window keeps a phone's minute of mining from being lost because
  the price rose meanwhile. Ten minutes matches how long an `auth` record
  lives and how far ahead a record may be dated.
- A bit a minute, because each bit doubles the cost: a jump could shut out
  phones without warning.

Rejected: a header giving the surcharge on every response, so clients mine to
the price first time. It saves a few percent of the work, at the cost of a
number that is wrong for anyone priced on their own.

### The user signs in only where it matters

**Clients don't authenticate as the user unless what they ask for depends on
it** ([09 §7.1](../spec/09-authentication.md#71-as-whom)).

- Authentication is access control, not privacy. It keeps a relay's other users
  from reading or listing what isn't theirs, and hides nothing from the relay.
- It costs privacy. A relay sees a network address anyway. A token adds a
  lasting identity to it, with a signature that the relay can show others.
- So a relay that anyone may read shouldn't ask it of every reader
  ([10 §1](../spec/10-policy.md#1-relay-information)).

Rejected: no authentication at all. Anyone could then list who gets wraps, and
keep the ciphertexts until the encryption is broken. Unlisted records avoid that
only for those who already share a secret, and a stranger's first message can't.

### Readers make identities

**A reader who needn't be known makes an identity for the relay**
([10 §3](../spec/10-policy.md#3-identities-for-one-relay)), as each side of a
connection does
([Connection identities](../kinds/connection-message.md#connection-identities)).

- It costs the client a root and one signed key record, once per relay.
- What it costs the relay is a ~12 KB key record. So that is where a relay
  asks most, and the one place it limits by address: making identities is
  where a scraper or spammer starts.
- A relay may drop the key records of identities that never published
  there, and the identity sends its key record again. One that revokes a key
  stays, or whoever has the key could send an older version and bring it back.

## Homes

### Homes, not a relay list

**An identity names at most three relays, each of which holds everything it
publishes** ([11](../spec/11-homes.md)).

Nostr's relay list answered three questions at once: where someone's events are,
where to reach them, and what their app reads from. The last is an app's
setting, so apps overwrote each other's, and lists grew to hundreds of relays,
many of them gone. Clients waited for the slowest.

- **Each has everything**, so one that answers is enough, and there's nothing to
  gain from a longer list. Where a list means "some of it is on each", a reader
  has to ask them all.
- **Whoever writes to a home finds out first that it's gone**, and is the one
  who can replace it. On Nostr, only readers did.
- **They belong to the person.** Apps share someone's homes and choose their own
  relays for feeds, which nobody publishes. An app changes homes
  only when asked to.
- **One list for reading and reaching.** What's sent to someone is found where
  they are, so strangers' replies are too, and no inbox list goes stale by
  itself.
- **The record travels with the key records**, which readers need anyway, so no
  indexer has to be the directory. That's why relays take it whatever their
  rules.
- **Feeds don't come from homes.** Following 500 people would mean hundreds of
  connections, as with the outbox model. An app's relays serve the feed, and
  homes show what they left out.

The costs: a home stores more than a relay that takes only what it likes. Most
people will keep the homes their first app suggests, so a few relays will have
most of them; what protects people is that leaving takes a copy and one record.
Nothing finds the homes of an identity no relay you know has heard of.

Rejected:

- One record for each relay someone uses. No app overwrites them all, but
  they go stale as a list does, and readers have to guess which matter.
- Homes in the key record. Only the root could change them, and each key's
  record could say something else.
- Lists for each app or kind. Readers would have to know which app wrote
  something to find it.
- One home. It could hide its users, or take them down with it.

### Private groups are encrypted

**Relays keep no group's records for its members alone.** A private group is a
[Room](../kinds/room.md), which relays carry and can't read, nor tell who is in.

- **A record that relays keep from others is one they read themselves.** Every relay a
  group is on could leak all of it, with signatures that prove who wrote what. People
  would take it for private.
- **It would be in everything.** Who may read depends on other records, at the time of
  asking. So addresses, deletions, queries, subscriptions, limited keys and signers
  would each need rules for records in a group, and every relay would have to get them
  right, or leak.
- What one person keeps to themselves needs none of that. The kind says that only its
  author reads it ([Readers](#readers-for-records-to-a-few)), and encrypts what relays
  have no use for.
- A community that is public, but chooses whom it shows, is a matter of
  [standings](#a-standing-is-one-authors-word-and-apps-choose-whose), and its
  members' records stay theirs.

The costs: a room takes up to 64 people, and nobody can search one but its members' own
apps. Larger communities are [to do](todo.md#communities), and so are private
sites and container images ([to do](todo.md#private-work)). They can be kinds, on what rooms
use, with nothing new of relays.

Rejected:

- NIP-29's groups, owned by a relay. The group is gone with it.
- Groups as records that their owner signs, and any relay enforces, as in
  [AT Protocol's proposal](https://github.com/bluesky-social/proposals/tree/main/0016-permissioned-data).
  They could move between relays, but relays would still read them.
- Readers listed in each record of a group. Membership would be copied into every
  record, and changing it would change none of them.

## Signers

### One interface for signers

**One set of requests, permissions and errors, which every transport carries as
they are** ([12](../spec/12-signers.md)).

- Nostr has four signer interfaces (NIP-07, 46, 55, and 5F, which is only [proposed](https://github.com/nostr-protocol/nips/pull/2565)), each different.
- A transport only carries messages, so there's one API to learn, and a library
  written for one transport works over all.
- What a transport needs of its own, such as a pairing's secret, is beside the
  `result`, so no method changes with what carries it.
- **In browsers it's one function**, `window.ankh.signer`, which takes the same
  `method` and `params`. `window.ankh` is a provider, of which the signer is one
  part, so other things can be added beside it.
- It rejects with the same `code`s, on a plain `Error`: an extension can't always
  hand a page an error of a class of its own.
- There is no current account: every call names an identity.
- Permissions are requested at `connect`. Scope fields come from the kind
  definition.
- The client writes the record. Relays stop future-dating for everyone, and
  hold what is meant for later.
- `derive` gives apps secrets.
- Remote signers run over connections ([Connection message](../kinds/connection-message.md)), one
  envelope for signers, wallets and services, with one identity per side.
- What a connection encrypts is bound to its author
  ([Encryption](../kinds/connection-message.md#encryption)). Otherwise a relay could copy
  a signer's first message, with the pairing URI's secret in it, into a record of its
  own, and the client would take the relay for the signer.
- A side whose first message expired unanswered seals its next one too. Messages
  last ten minutes, so a signer that was off for longer never had the first, and
  could open nothing that came after it: the connection would be dead before it began.

The cost: a page writes `signer({ method: 'sign', params })`, not `sign(…)`, unless
it uses a library.

Rejected:

- An API for each transport. In browsers that was an object with a function for
  each method: a second design to keep like the first, which it soon wasn't. It
  had no way to say `key-changed`, for one.
- The signer filling in time and slot.

### Requests to signers carry definitions

**A request carries every definition the signer needs, and is refused without
them, even by a signer that has them**
([12 §2.3](../spec/12-signers.md#23-definitions)).

- It's as [publishing](#definitions-travel-with-every-record) is, for the same
  reason: a client that left one out would work with a signer that knows the
  kind, and fail with one that doesn't. The client has them, as it publishes
  the record with the same ones.
- A signer needs no network. One that holds keys best has none, and one that
  fetched definitions would tell a relay what its user is about to sign.
- New kinds work as well as old ones, on the day they're made.
- Checking a deletion takes the definitions of the kinds it deletes from too,
  and saying what a limited key may do takes those its `allow` names.
- Permissions name kinds by id, with the definitions beside them, as several may
  be for one kind, such as signing in to several relays.
- **For what is sealed, a missing one is `unsupported`**, since a client can't
  always know what's inside. It gets only kinds it says it takes, so an app for
  messages never has the user asked about another app's records. The signer
  doesn't say which kind it was, as nobody has allowed the client to know.

The cost: 0.2 to 6.1 KB with each request. In a browser or on a phone that's
nothing. A remote signer's goes through relays each time.

Rejected: optional definitions, signers that fetch or remember them, and an
error that asks for one, which clients would leave untested.

### Only the client shows a pairing URI

**An app shows the link, and a signer takes it, never the other way round. The
link's scheme says what the app needs: `ankh+signer:`**
([Pairing](../kinds/connection-message.md#pairing)).

- With a link from either side, as Nostr has in `bunker:` and `nostrconnect:`, an
  app that shows one can't pair with a signer that only shows the other. Everyone
  has to build both, and users have to know which they're looking at.
- On one device, the app's link opens the signer. A signer's link would have to be
  copied into the app by hand, as nothing says which app it's for.
- The app's request is on the relay before anyone takes the link, so only one of
  the two has to be running at a time.
- It works for a signer on a server, or an app in a terminal: a link is also text to
  paste.
- **The scheme names the protocol**, since systems choose what opens a link by its
  scheme alone. With one scheme for all, a wallet might open what's for a signer.

The cost: a signer that can't scan, such as one on a computer with no camera, needs
the link sent to it from the phone the app is on. An app can't be set up ahead of time
with a signer's link in its settings, though a link that's good once was never much
use there. And someone can be sent a link to let a stranger's app in, so signers always
ask, and warn of it.

Rejected:

- Only the signer's link: it's copied by hand even on one phone, and the app has to be
  told what it is before it can ask for anything.
- `ankh+connect:`, with the protocol as a parameter.

### A pairing URI holds no request

**What an app asks for when it pairs is on the relay, encrypted with the URI's
secret** ([Connection request](../kinds/connection-request.md)).

- People scan these from a screen, so they have to stay small: an identity, a
  relay and a secret. Each permission has a kind's id, of 59 characters, and
  needs the kind's definition, of up to 6.1 KB.
- The app has published its key records there already, so it's one more record.
- It's there before the URI is shown. On a phone, opening the signer often
  suspends the app, which then couldn't send anything until the user went back.
- The user is asked once, with all of it in view.
- It's one form for every protocol, and the same request as over any other
  transport.
- It takes only the secret to open, since the app doesn't know yet who will.
  That's 256 random bits, so nothing here is for a quantum computer to break.

The cost: the signer fetches a record before it can ask.

Rejected:

- Permissions in the URI, as Nostr's `nostrconnect:` has them: a long list makes
  a code no camera reads, and definitions don't fit at all.
- Asking for permissions after pairing: a second question, to a user who has
  just answered one.
- The app sending its request once the signer has answered: it may be suspended.

### Signers say which methods they have

**`connect` answers with the optional methods**
([12 §3.1](../spec/12-signers.md#31-connect)).

- Most are required, so an app can count on them. `issue` and `revoke` can't
  be: they take the root, which is best kept off the phone that signs posts.
- Without the list, an app finds out by asking, which may put a question to
  the user only to fail.
- It comes with `connect`, after the user has agreed, so a page can't tell
  signers apart by it before.

### Signers may have a Nostr key

**A signer may give each identity one Nostr key, and sign Nostr events with
it** ([12 §6.3](../spec/12-signers.md#63-the-nostr-key)).

- Much that takes a Nostr signature is useful now, Nostr itself first.
- People on Nostr can bring their key, and one app can post to both.
- It's one key for each identity, not one for each app: a Nostr key is an
  account, and has followers.
- **The default is derived**, so it's there without setting up, and is the same
  in every signer. Its label is apart from `derive`'s, so no app can get it by
  asking for a secret. The rest is the signer's: a pasted key and a remote
  signer look the same to apps.
- Changing the key clears what apps were allowed. Leave to decrypt with an empty
  new account isn't leave to read ten years of messages.
- Its methods are like the others, over every transport. NIP-07's form, in
  browsers alone, would let Nostr libraries use it as it is, but be a second
  API; to give them one from these methods takes a few lines.
- It's kept apart from the identity. No record is signed with it, and Ankh is as
  safe as before when its curve falls.
- **NIP-44 and NIP-04 have methods of their own**, rather than one that takes
  which, or that guesses it from the payload. `connect` then says which a signer
  has, as for any optional method, and leave to open old messages isn't leave to
  open new ones. Nostr has replaced NIP-04, but years of messages and lists are
  in it, and some apps still read nothing else.

The cost: both need the secret key to encrypt as well, and say nothing of
what they hold, so "always decrypt" covers everything again, for Nostr alone.
Signers must say so. Without it, people couldn't bring their messages and
private lists.

Rejected:

- Letting apps derive a Nostr key with `derive`: each would have another, and
  hold it itself.
- Apps asking a Nostr signer beside the Ankh one: two to install, connect and
  pair, with nothing to say which account goes with which identity.
- A permission to sign every kind.

## Push notifications

### Relays push

**An app registers queries with the relay, and the relay sends what matches**
([13](../spec/13-push.md)).

- The relay already knows what an identity may read, and checks each record
  against open subscriptions as it arrives. A registration is one that
  outlives its connection.
- Joins do what a server for notifications would: leave out the muted, take
  in only the followed. That matters more here, since phones show what they're
  sent.
- Every relay does it, as anyone's home may be any relay. If some didn't, their
  users would miss messages and not know why.

The cost: relays make requests, to URLs that strangers give them, and check
records against more queries.

Rejected: the app's own server subscribing for its users. For private messages
and mutes it would have to sign in as each of them, and every app would hold
all its users' interests in one place. And a relay calling any URL with the
record, as drafts for Nostr do: whoever answers there reads it all, and it's
one more server for web apps, which need none.

### Push is Web Push

**A relay speaks only Web Push, and Apple and Google are behind a gateway that
looks like a browser's push service**
([13 §5](../spec/13-push.md#5-gateways)).

- Only an app's developer may push to it on Apple's and Google's services. So
  something of theirs has to be in the way, whatever the protocol. This way it
  is small, keeps nothing and can't read what passes.
- Relays have one thing to do, nothing in the specification is about a
  company, and the next platform needs no change to it.
- It's encrypted to the app, so the push may carry the record itself, and
  most need no request to show.

**What's recorded stays safe if P-256 is broken**, though that's what Web Push uses.

- The key comes from the P-256 secret and `auth` together, `auth` keying an
  HMAC over the other. Whoever breaks P-256 still lacks 128 random bits, which
  only the app and its relays have.
- `auth` reaches the relay over TLS. Where its key exchange is post-quantum, as it should be
  ([07 §1.1](../spec/07-relays.md#11-relay-urls)), a recording of that doesn't
  give it away later.
- Forging `vapid`'s signatures lets someone send pushes that don't open.

The cost: TLS certificates aren't post-quantum yet. Whoever can forge one, and is between
an app and its relay while it registers, can pass as the relay and get `auth`. With P-256
broken too, they can read the pushes to that subscription, but for what's encrypted
in the records themselves. It has to be done at the time, not from a recording, and it
ends when browsers and relays have post-quantum certificates.

Rejected: sealing the message with ML-KEM inside as well. It adds 1,568 bytes
to a message of at most 2,697, so few records would fit, to protect against
someone who has `auth`.

### The app makes the key pushes are signed with

**`vapid` is the app's, given to each relay**
([13 §2](../spec/13-push.md#2-targets)). Usually it's the sender's own.

- A browser gives a service worker one subscription, tied to one such key. With
  a key for each relay, an app would need a service worker for each of its
  user's homes.
- Made for one subscription, it links nothing: push services can't tell by it
  which users share a relay, or an app.

The cost: relays that share it can't be told apart by the push service, so one
that misbehaves can only be stopped by subscribing anew.

### Rooms are registered for as someone else

**What relays shouldn't tie to a user gets an identity and a target of its
own** ([13 §4](../spec/13-push.md#4-what-an-app-does)). A push service must know
where the device is, but the relay needn't know that it's the device that hears
of the user's mentions. Gateways give as many URLs for one device as it asks
for, and no two can be told to be its.

The cost: a browser gives one subscription for each service worker, so a web app
needs a second, and the user's other devices can't list these registrations.
What's left is that the push service sees a push for each message, as it would
of any app.

### Registrations aren't records

**They're kept by a request, not published**
([13 §1](../spec/13-push.md#1-registrations)).

- One is between a device and a relay, as a subscription is. Nobody else has
  anything to check.
- A record would hold the target's secrets, be kept a while once replaced
  ([04 §2](../spec/04-versions.md#2-storing-versions)), and be deleted in public.
- A signed record would show who registered it. Naming the key does as well,
  and revoking the key ends it.

Its id is the hash of its URL, so an app that shows someone's devices can tell
one on several relays from several.

### Every push is as long

**2,800 bytes, whatever is in it** ([13 §3.2](../spec/13-push.md#32-the-request)).

- Its length would tell a push service a post from a message, or whose bio it
  is.
- It's near the most that fits everywhere: Apple and Google take 4,096 bytes
  of JSON, in which 2,800 become 3,734.

What it doesn't hide is that there was a push, and when. Only sending some for
nothing would, and phones show each one.

### Bursts end in a catch-up

**Once a relay has sent as many as it will, the last says only that there may
be more** ([13 §3.1](../spec/13-push.md#31-which-records)). A post that ten
thousand people react to would otherwise be ten thousand pushes, or some
number after which the reader hears nothing and doesn't know it.

An edit of what was pushed isn't, for the same reason: a `reaction` is one
record that changes with each emoji.

## Files

### Relays store records, files or both

**There's one kind of server, a relay, and what it stores is its choice**
([14 §1](../spec/14-files.md#1-relays-that-store-files)).

- Whoever runs a relay for themselves or a community needs somewhere for its pictures.
  One program, one URL and one set of keys is less to run, and one address does for
  someone's posts and their pictures. So relays should do both, and the reference one
  does unless told not to.
- **It isn't required.** Files take a thousand times the disk and bandwidth of records,
  and bring other law. Some relays will leave them out, and others will have nothing else.
- A server for files needs all that a relay has but queries: a URL, tokens, key
  records, challenges, errors and an information document. With a name and
  rules of its own, each of those would be defined twice, and clients would have to do
  both.

**`publish` says that a relay is for files alone**, as it takes only key records. It has
filters for what a relay takes already, and they say more than a type of relay could, such
as files and profiles only. A client asks what it always does: whether a rule takes its
record.

**One for files alone doesn't answer queries**
([07 §5.1](../spec/07-relays.md#51-relays-for-files-alone)). It has nothing to be asked
for, and a front for a disk or a bucket shouldn't need a database that can join. It's the
only thing that lowers [the floor](#a-high-floor), and it isn't a way to pick and choose.
It mustn't answer them either: with an empty answer, a reader would think that someone
never posted.

Rejected:

- A type of relay in its document, or a member `records` beside `files`. Either could
  disagree with `publish`.
- Files on every relay. Many would then have none, and not say so.

### A relay can be on Nostr too, at the same host

**A relay's Nostr URL is its URL, with `wss` for `https`**
([07 §5.2](../spec/07-relays.md#52-relays-that-are-on-nostr-too)).

- A Nostr relay's URL is in people's relay lists, in links and in what they sign to log in
  to it. One that becomes an Ankh relay too keeps all of them.
- Nothing else is there. Nostr has only WebSockets, NIP-11's document and NIP-86's requests at
  a relay's URL, each told apart by its headers. Ankh has its document at a path that's its own,
  and the rest where that says. Blossom's paths start with a hash, or are names that none of
  Ankh's has.
- Either URL gives the other, so neither document has one that could be wrong, or lead to
  someone else's relay.
- A proxy can send each to its own program, so it takes no new software.

**Each side's document names the other**, as clients have fetched one of them already. `nostr`
in Ankh's is required, as whoever runs the relay writes that. `ankh` in NIP-11 only should be
there, as Nostr software may have no way to add it. NIP-11 has clients ignore what they don't
know, and its `supported_nips` has numbers of NIPs, which Ankh isn't.

It's optional, unlike [all else that relays do](#a-high-floor): no app on Ankh needs it.

Rejected:

- A path of its own, `/nostr`. Every relay on Nostr would have to change its URL, or answer at
  two, which Nostr clients would take for two relays.
- A URL in `nostr` or `ankh`, for the reason above.
- What the Nostr side supports, in Ankh's document. NIP-11 says it, and the two could disagree.
- Records made of events, and events of records, as part of it. That's a bridge, which
  anyone can run, and which has many more questions to answer than where a relay is.

### Files of its own, and not Blossom's

**A small HTTP API puts files at `/files/<cid>`** ([14](../spec/14-files.md)).
[Blossom](https://github.com/hzrd149/blossom) has the right idea: files by their
hashes, on servers that don't matter, each as good as another.

- Records name files by CID, as they name everything. Blossom's hex says
  nothing of the hash function, so changing that would need new URLs.
- Its tokens are Nostr events, signed on an elliptic curve. With Ankh's in their
  place, no Blossom server or client would have worked as it was, so little was
  left to gain.
- Its endpoints came one by one, and overlap: `/upload`, `/mirror`, `/media` and
  `/<sha256>` all take files. Here a file has one URL, for reading, uploading and
  deleting alike.
- Reading a site or a file from Blossom still works
  ([Mirrors](../kinds/site.md#mirrors)), as a CID has the hash in it.

It's in the specification, not left to each app, as people should be able to
change apps and still upload where they did.

**`PUT` at the file's own URL.** The client has the hash before it starts, so the
request says what the file will be, can be repeated safely, and can have a token
for that file alone. `POST` to a collection would need all of that in headers.

**`POST /files` does three things that are one** ([14 §4](../spec/14-files.md#4-keeping-files-without-sending-them)):
asks what is there, claims it, and has the relay get the rest. Asked apart, a
file could go between the question and the claim. A site of 1,000 files of which
two changed takes one request and two uploads. An app that asks first also learns
that a file is too large before it sends it, which a browser often can't tell
from an upload that was cut off.

**Reading takes no token.** What isn't for everyone is encrypted, so it's safe on
any server, in any cache and in any backup. With tokens, a picture couldn't be an
`<img>`, and no CDN could be in front.

**A file has one URL, and its bytes say its type** ([14 §2.1](../spec/14-files.md#21-types)).
Most pictures, videos and sounds start with bytes that say what they are, which are the
same for everyone. So nobody can have a relay call your picture a web page, or anything
that it isn't, and caches have it once.

- The table is in the specification, and has to be followed, so every relay answers alike.
- It's there for browsers. Apps go by the `type` in the record, which is signed. But
  Safari plays no FLAC, Ogg or M4A that it's told is `application/octet-stream`, nor an MP3
  without a tag.
- An MP3 without a tag shows only two bytes. One in some 11,000 files of random
  bytes, as encrypted ones are, has those by chance. That harms nothing, as whoever reads it
  knows better.
- Web pages, SVG, scripts and styles aren't in it. A relay that takes only pictures
  would else show a web page at its own address. `sandbox` stops its scripts, but not what
  it says.

The cost: what the bytes don't show isn't said. Text and JSON are
`application/octet-stream`, and an Android package is a ZIP, which is what it is inside. An app
that has the record knows better, and saves the file by its `name`. A browser that's given
only the URL doesn't.

Rejected:

- An extension in the URL, such as `.webp`. It would say the type of any file, and make a link
  look like what it's to. But each file would have as many URLs as there are extensions,
  for strangers to fill caches with, and whoever writes a link could have a relay call a file
  what it isn't. Whoever looks for a file at another relay, by its CID, would have to put it back,
  and with an encrypted file it would tell the relay what's in it.
- An extension that relays ignore. It would still make many URLs of one file.
- The type that the first uploader said. A relay has a file once, so that would be its
  type for all who keep it. Someone could call your picture a web page before you
  upload it, and browsers would be told so.
- A type for each identity that keeps the file, as readers don't say whose they want.
- The type in a query string, which many caches leave out.

**The files are kept for people**, so deleting one takes it only from whoever
deletes it. Otherwise whoever uploaded the same picture as you could delete yours.
They can take that back for 30 days, as a thief may have done it. It takes no root, as
having a file kept needs no more than its CID, and shows nobody anything.

**Relays don't change files.** Many strip or resize pictures, but then it's
another file, with another hash, which the client hasn't seen, and signs anyway.
Clients do that before they upload.

**Files go to one's homes** ([14 §9](../spec/14-files.md#9-what-clients-do)). Who reads
someone's records knows those already, and needs them for the same reason: a relay that
is gone.

- **`homes` is one list, and doesn't say which store files.** Each relay says so itself.
  Said twice, it would be wrong once a relay starts or stops storing them.
- **That costs readers nothing.** They ask the homes in order. One without records or
  without files says so at once, and those with records come first.
- **Homes must have every record, but only should have every file.** An empty answer looks
  just like someone who never posted, while a file that's missing is seen to be, and the
  next home is asked. So a home may be full, or take only pictures.

The cost: nobody can say in the record that a home isn't for their files, though it
stores them. An app can have a setting for it.

Rejected:

- A list for each in `homes`, `records` and `files`. Most people would have the same
  relays in both, or leave one out, and what that means needs a rule of its own.
- A way to list anyone's files. It shows what they never posted, and who reads
  someone's records has the files those name.
- A way to report a file. A [report](../kinds/report.md) to the relay's
  `operator` does it, with the file's URL as its `subject`.
- Uploading in parts by a scheme of our own. The IETF has one, for any `PUT`.
- Hashing files as trees, as BLAKE3 or IPFS's own do, so that part of a video can
  be checked. No browser has it, and SHA-256 is what everything else here uses.
  Encrypted files can be checked in parts already.

## Live channels

Chapter 15 is an experimental draft: it's here to be tried, and may change or go when
the rest no longer can.

### Messages aren't records

**Each participant signs one record on joining, and what follows is bytes under symmetric keys**
([15 §1](../spec/15-live.md#1-how-it-goes)).

- A record has a signature of 666 bytes, JSON around it and a check by the relay. A voice is 50
  messages a second, of some 80 bytes each, and a position in a game is 17.
- Rejected: signing every so often, for what was said since. It would prove things to others
  that they don't need, and what's said until the next signature is by nobody.
- Those there know who sent what, but can't prove it to others, as in speech. What has
  to be proved is a record: the result of a match, signed by who played.

### The relay delivers bytes, and no more

**A message is to everyone or to some, and is reliable or may be lost. The relay knows of
nothing else** ([15 §5](../spec/15-live.md#5-messages)). A draft before this had tracks, each with a
format, a list of them that everyone got, a request to the relay for each, and
groups of packets for video. All that was for calls, and the rest had to look like one.

- **Whoever wants something asks who has it**, and is then among those it's sent to. So the
  sender knows what's wanted, and needn't make, encrypt or send what isn't. With requests to the
  relay they never heard.
- **Naming whom a message is to** also lets a game's own program send each player
  what they alone may see. With tracks, whoever was in the channel could ask for any and read it.
- **A video is a message for each picture.** After a gap, its reader asks for a whole one.
  Groups needed one every few seconds, whether anything was lost or not, and all of a group after a
  lost part was lost too.
- The cost: two apps for calls share nothing unless they agree on a format. That's
  theirs to make, as a kind is, and can change without the protocol.

**Lanes, so that what's reliable waits only for what it follows**
([15 §5.3](../spec/15-live.md#53-what-may-be-lost)). In one order for all, a file would hold up every shot
and every key.

**A priority, as the relay can't tell a voice from a video.** When someone's connection is too
slow, something is left out, and only the sender knows what matters least.

### One key for what's to several

**What's for one person is under a key of the two. All else is encrypted once, under a key that
everyone there has** ([15 §5.1](../spec/15-live.md#51-encrypting)).

- Encrypting for each reader would have a sender upload everything as many times as there
  are people.
- So whoever reads what's for everyone could also write it. The relay says which connection a message
  came by, and it takes the relay and a participant together to fake one.
- Rejected: a tag after each packet for each reader, by which they'd know the sender whatever
  the relay does. It was 8 bytes for each, so it stopped at 8 people, and what's safe among
  eight and not among nine is hard to build on. What must not be faked can go to each alone.
- Rejected: a signature on each message, which is larger than what it signs.

**Each pair's keys take a secret from both sides** ([15 §4.2](../spec/15-live.md#42-of-each-two)). Anyone
in the channel has the others' hellos, and could show one as if it were their own, then or
later. Only its author can open what's encapsulated to its key.

**The keys are new for each session**, so what a relay recorded can't be opened with an identity's
keys, should they leak later.

### Every two exchange keys

**No tree of keys, as in MLS** ([RFC 9420](https://www.rfc-editor.org/rfc/rfc9420)). With n people it's n²
exchanges of 1,568 bytes, which for 32 takes some 3 seconds of one processor doing the work of
all of them, and for 8 half a second. MLS would need an order of changes that all agree on, and
much more to implement. It's worth that for hundreds of people, which this isn't for.

### Joining takes the secret alone

**Whoever opens a channel signs in, and whoever joins needn't** ([15 §3](../spec/15-live.md#3-joining)). Someone
has to answer for what the relay carries, and one is enough. If all signed in, the relay
would have a list of who talks with whom.

**The first message joins**, and no request before it. Browsers can't send a header with a
WebSocket, and a ticket to put in its URL would be one more thing to ask for, keep and expire.

### WebTransport, and a WebSocket where it doesn't get through

**Both carry the same messages** ([15 §6.2](../spec/15-live.md#62-transports)). Over TCP, one lost packet holds
up all that follow. With 3% lost each way, half of voice came late over a
WebSocket, and 8% late or never over WebTransport.

- Every relay with live channels has the WebSocket, as some networks let no UDP through, and many
  proxies pass nothing else on.
- Rejected: WebRTC. Between two people it's shorter, but shows each one's address to the
  other, and often needs a relay (TURN) anyway. Through a server it brings its own keys, formats and
  negotiation, all to do again what's here.

### Relays may leave them out

They take bandwidth that records don't, and connections that a relay behind a CDN hasn't got. No app
on Ankh needs them but those that are live, so they aren't in [the floor](#a-high-floor).

## The standard kinds

### Few kinds at first

**The kinds here are those that the protocol's rules, a social app or Ankh's own tools need**
([All kinds](../kinds/README.md)).

- A definition never changes, so a kind with a mistake in it is replaced by another, and what was written in
  the first stays there. One that comes later costs nothing: it needs no new version of the protocol, and every relay takes
  it at once.
- Whoever makes an app for events or music knows best what its kinds need. Those made without one are guesses.
- The rest were designed too, to see whether the protocol can do them, and then left out: events, live streams, music,
  podcasts, books, torrents, reviews, ads, fundraisers, badges, statuses, highlights, polls,
  and Git repositories with their issues and pull requests. It could. What they taught is worth keeping for whoever makes them:
  - What's going on now has a time when that runs out, which its program keeps putting off. A field that says
    "live" stays so when the program crashes.
  - An event starts at a moment in UTC, with its time zone only to show, so one query sorts them all. One that
    repeats is a record for each time.
  - An album names its tracks, and doesn't hold them, as people share single songs.
  - An award is a record for each person, so that one can be taken back.
  - A poll can't be edited, or its author could swap the answers once people voted. A vote is at a slot made from the
    poll, so each person has one.
  - A repository's branches and commits can be files, which a record names by hash, so it needs no Git server. Only its
    author's word on it counts, and those who work on it hold limited keys of the author's. With several authors, two who
    push at once would undo each other without knowing.

The cost: until someone makes them, apps can't share these. And two may make a kind for the same thing.

### Names of kinds stand alone

**A kind's name says what it is, with nothing around it** ([Names](../kinds/design.md#names)):
`linked-account`, and not `account`.

- It's shown alone. A signer asks whether an app may sign one, and there it can't be
  explained. A name that's right only on its own page misleads there.
- `account` was taken for one's own.
- The cost is longer names. Nobody types them often, and a record has the hash instead.

### Posts and comments are two kinds

**A post answers nothing; a comment answers anything, and lists everything
above it** ([Comment](../kinds/comment.md)).

- A feed is `{"kind": <post>}`. Nostr's kind 1 mixes both, so relays send
  every reply and clients drop them.
- One kind answers posts, articles, videos and web pages, as NIP-22 does,
  so a client shows comments under any kind, even one it doesn't know.
- `ancestors` holds the whole chain, so one query finds everything under any
  comment, not only under the first of a thread. Queries can't ask for an
  array's last element, so `parent` repeats it for replies alone.
- Nor its length, so `depth` says how deep, to cap a thread at a depth or
  load it a level at a time. It stays true where `ancestors` is cut.
- 32 ancestors keep a deep thread under a few kilobytes.

Rejected: `reply` in posts (NIP-10), and `root` with `reply` (NIP-22), which
find a thread only from its first record.

### Facets mark plain text

**`content` is plain text; `facets` mark mentions, links, topics, custom emoji
and styles in it by code points** ([Facets](../kinds/fields.md#facets)), as Bluesky does.

- A client that knows no facets, and `$text`, see only the words.
- Markdown links would put an identity, of 55 characters now and up to 256 with
  a later type of root, in the text for each `@ivy`, in front of any client that
  doesn't render it, and where search finds it. A facet costs about 60
  characters more than the identity in it.
- No escaping, no dialect, no HTML: `5 * 3 * 2` and `my_var` stay as typed.
- Code points are the unit `max` counts, and no offset can split a
  character. Bluesky's UTF-8 bytes can; JavaScript's UTF-16 units are
  JavaScript's alone.
- `mentions` and `topics` stay the indexed lists; facets only place them.
- **Styles are beside the feature, not variants of it.** Then a link can be bold
  and facets still never overlap, so showing them is one pass, with nothing to
  nest. Without styles, people write bold in Unicode's mathematical letters,
  which search can't find and screen readers can't read.
- **Styles are any word, and features are four.** A style that a client doesn't know
  costs its readers nothing, as the text is still there. A feature has members to
  check, so a new one is a new kind of post
  ([A record has only what its kind names](#a-record-has-only-what-its-kind-names)).
  A link takes any URI, so few should be needed.

The cost: relays can't check offsets against the text, so clients drop
facets that don't fit, and an edit means new offsets. Markdown stays for
long-form kinds that say so. Rejected: Markdown with URIs as
links, `ref:N` Markdown links, and text split into segments.

### One form for each value

**URLs, languages and topics are checked for form, so that equal ones are equal
strings** ([03 §5.10](../spec/03-definitions.md#510-url),
[Shared fields](../kinds/fields.md)).

- Queries, joins and slots made `from` a URI compare strings. If
  `https://example.com`, `https://example.com/` and `HTTPS://EXAMPLE.com` were
  all valid, a page would have three counts of reactions.
- A URL's form is the URL Standard's own, as libraries give it, with no exceptions. So
  `https://example.com/` has its `/`, and relays' URLs do too
  ([07 §1.1](../spec/07-relays.md#11-relay-urls)). Rejected: an origin alone without it, which
  reads better. Whoever used a library as it is would make records that are refused, whenever
  someone links to a website. Also rejected: a type for origins alone. It couldn't say that
  there's a relay at one, which only asking tells.
- `pt-br` and `pt-BR` are one language, but a query for one doesn't find the
  other.
- Hashtags have what Twitter's do besides letters and digits, such as the
  zero-width non-joiner that Persian words need and the middle dot of Japanese
  and Catalan ones. Without them, those tags couldn't be written.
- NIP-19 gives no order for what's in an `naddr`, so libraries differ, and one
  article on Nostr would have two threads of comments. Ascending is what most of them
  write, and what's [proposed for NIP-19](https://github.com/nostr-protocol/nips/pull/2590).
  Relays don't check it, as they know nothing of Nostr's identifiers.

### Mentions, up to 128

**A post or comment names at most 128 people, and a reaction or repost 8.** A
record holds at most 256 indexed values
([03 §7.6](../spec/03-definitions.md#76-limits)). With 256 mentions, one topic
would have made a post invalid, though its definition allowed both.

### Mentions are URIs

**`mentions` holds URIs: an Ankh identity, `nostr:npub1…`, an ActivityPub
actor's id, a Bluesky DID** ([Shared fields](../kinds/fields.md)).

- An identity is a `did:` URI, so one field names anyone, and
  `{"body.mentions": <me>}` is the same query it was.
- A bridge finds posts mentioning someone elsewhere, to tell them, by the
  same index.
- A mention facet is one variant for all of them, not one for Ankh and one
  for the rest. What its host can't say of an https URI, `refs` does:
  `"protocol": "activitypub"`.
- `refs` describes a URI once, wherever the body names it: a mention with no
  facet, as a comment's of its parent's author, and a link to a Mastodon
  post, get a protocol as a faceted mention does, and an `npub1…` gets the
  relay hints an `nprofile1…` held.

The cost: `url` doesn't check that a `did:key:` mention is a well-formed
identity, so a malformed one is valid and notifies no one. Rejected: a
separate `accounts` field, and leaving accounts elsewhere unindexed.

### Previews of web pages are in refs

**A web page's title, summary and picture go in its `refs` entry, written by
the author's client** ([Previews](../kinds/fields.md#previews)).

- If each reader's client fetched the page, its server would learn who reads
  what, and browsers can't fetch most pages at all, for want of CORS. A proxy
  that does it for them is the platform in the middle again.
- A preview is something known of a URI, which is what `refs` is for. So it
  works wherever a URI does: a page that's commented on, reacted to or reposted
  has one as much as a link in a post, and the URI is written once.
- Messages have `refs` for this alone: opening one must not tell a stranger.

The costs: an author can say what they like of a page, so clients show its host.
A page that isn't in the text has to be the `quote`, so a post can't quote a
record and show such a page too. Rejected: a `card` field, which only posts and
comments would have, and a variant of `media`, which are files.

### Labels, not warnings

**`labels` say what a record is, in words clients know: `nudity`, `spoiler`,
`ai-generated`, `bot`** ([Labels](../kinds/fields.md#labels)).

- A reader sets what to see once, and an app may have to keep some of it from
  minors. Neither can go by a warning in its author's own words, in any
  language.
- One indexed list does for what to hide, what must be disclosed, and what an
  account is, so a query can ask for it or leave it out.
- It's a pattern, not a list, so a new label needs no new kind.

The cost: no reason in one's own words. It can go in the text. Rejected: both
fields, as each client would have to heed two.

### Media are images, videos, sounds and files

**A post's media is a union by `variant`; single pictures are `image` or
`avatar`; a file's hash is its `cid`** ([Media and emoji](../kinds/media.md)).

- Each variant takes only what it has: no `durationMs` on a picture, no
  `width` on a sound, and an avatar can't be a video.
- A video's placeholder is its `poster`, an image like any other.
- A video says if it's a moving picture, by `loop`, since large GIFs have to be
  sent as videos and nothing else tells the two apart.
- `captions` are files, not text in the record, as they can be longer than the
  post, and are only wanted once it plays.
- An avatar or icon is an `avatar`, an image with a lower limit and no larger
  copy.
- `file` takes any type: a PDF, an archive, or a picture sent as a file. The
  variant says how to present it, so a client needn't guess from `type`. It
  has no dimensions, duration or placeholder, but has a `name`, since a
  Blossom URL gives only a hash. Without it, each new sort of file would
  need a new variant, and so new kinds.
- `type` is a pattern, of its variant's top-level type if it has one, not a list of
  formats, since a list would make every kind that names media a new kind
  when JPEG XL comes.
- `cid`, not `hash`, as everywhere else ([CIDs, not digests](#cids-not-digests)).

**ThumbHash, not BlurHash.** It keeps aspect ratio and transparency, its
colours are truer, and at ~25 bytes it is smaller. It is bytes, so it is
`base64url`; BlurHash needs an alphabet of its own. The cost: Nostr's
`imeta` carries a BlurHash, and one can't be turned into the other without
the file, so a bridge has to fetch it.

### Heavy media is invalid

**An image is at most 512 KiB, an avatar 128 KiB, and all media say their
size, hash, dimensions and placeholder; a record that doesn't is invalid**
([Media and emoji](../kinds/media.md)).

On Nostr, the bandwidth goes to pictures and videos that other people's apps
didn't compress, not to events. A 4 MB photo weighs as much as 3,000 posts
signed with Falcon-512. A platform compresses what's uploaded to it, but here
nobody is in the middle to do so. `imeta` is optional and unchecked, so
the readers of careless apps pay for them.

- **A definition is the lever.** Relays check every record against its kind,
  so an app that doesn't compress can't publish. Its developer learns that
  from the first post, instead of its readers from their bills.
- **Not advice.** If heavy images were only left unloaded, feeds would fill
  with boxes to press, and readers would blame the client that shows them.
- **`size` is a claim nobody checks but the reader.** Relays never fetch
  files. A client stops at `size` and checks `cid`, so an app that lies
  breaks its own pictures, and costs a reader no more than the limit.
- **Required, all of it.** With dimensions and a ThumbHash, a feed never
  jumps or shows an empty box. An app that can scale an image can make both.
  A ThumbHash has a least length, or `""` would do.
- **`file` is the way out.** It takes anything of any size, and loads only
  when asked. So nothing is forbidden, only put in front of people unasked.
- **`full` belongs to its image.** An original sent as a `file` beside it
  would be a second attachment, with nothing to say they're one picture.
- **Videos have no limit**, since a fair one depends on length, and types
  can't compare fields. Their poster is what a feed loads. `renditions` let a
  phone play a smaller copy.

The limits, from 30 photos of up to 3600 × 2700, as WebP by libwebp:

| | Median | Largest | Fit |
| --- | --- | --- | --- |
| 2048 px wide, quality 80 | 308 KiB | 888 KiB | 26 of 30 |
| 1600 px wide, quality 80 | 193 KiB | 555 KiB | 28 of 30 |
| 1600 px wide, quality 65 | | 442 KiB | 30 of 30 |
| Avatar, 512 px square, quality 80 | 34 KiB | 81 KiB | 30 of 30 |

JPEG came within about 10%. Better codecs will fit more in the same bytes, so
a limit set for good only gets kinder.

The costs: a picture whose bytes may change can be linked but not embedded.
Large GIFs become videos. Bridges fetch and shrink what they carry, or send
it as a `file` or a link. Web clients have to `fetch` images to stop at
`size`, which an `<img>` can't, so media servers need CORS.

Rejected: proxies that resize for readers. They are the platform in the
middle again, see what everyone looks at, and serve bytes that don't match
the author's hash.

### Custom emoji are files, named by hash

**`emojis` holds each custom emoji as a picture of at most 128 KiB with a name;
facets and reactions name it by its `cid`**
([Custom emoji](../kinds/media.md#custom-emoji)).

- A name isn't enough: there are many `:blobcat:`s, and counting by name
  would add them together. A URL isn't either, since the same file is at many,
  and what's there can change.
- The record holds the picture's address and size, not a set's, so showing it
  takes nothing else, and it outlives the set it came from.
- It's in `emojis` once, however often the text has it, as `mentions` and
  `topics` are lists that facets place. The text says `:blobcat:` to clients
  that know none, and to search.
- Reactions stay an array of strings, so a query finds `🔥` and a custom emoji
  the same way.

- No ThumbHash or `alt`. `:blobcat:` stands in until it loads, and says what it
  is. Its dimensions stay, so that a wide one doesn't move the line.

The cost: a picture encoded again is another emoji. Rejected: `:name:` alone
marking one, as in NIP-30, which would turn `10:30:45` into a question; and a
union of two sorts of reaction, which takes two paths to query.

### One record of someone's reactions to a thing

**A reaction or a repost names its `subject` by URI, and its slot is made from
that; one reaction record holds all of its author's to that subject**
([Reaction](../kinds/reaction.md),
[Storage and slots](../kinds/design.md#storage-and-slots)).

- A URI names records, people, web pages and Nostr events alike, as in `parent`
  and `quote`, so one kind does for all of them. Nostr needed a second for web
  pages (kind 17).
- The URI can't be the slot: a slot has 512 bytes, and a URI up to 2,048 characters.
  Even an address may not fit, as its own slot is percent-encoded in it, and a
  regular record has none. A slot made `from` a field was there already, for
  keys, and relays check it.
- **Every count is of people.** All records of a subject: who reacted. Those
  with 🔥: who chose it. With a record for each reaction, counting them all
  counts someone with five of them five times, and to ask which of a page's
  posts you reacted to has no bounded answer, so no `include` could.
- How many reactions to allow is a question for apps. One with a single heart
  and one with a row of emoji write and read the same kind.
- Deletion undoes it, whatever was in it.
- `❤️`, not `+`, so that every app shows what its author chose. Unicode says
  how each emoji is written, and no app has to say what a like looks like.

The costs: two devices that react to one thing at the same moment can lose a
reaction, if their apps don't say which version they replace. Relays
can't check that a string is an emoji: a pattern has no emoji class, and a list
would need a new kind each time Unicode adds some. The slot no longer shows the
target, so queries go by `body.subject`.

Rejected: only one reaction each, which settles for everyone what apps differ
on; and separate kinds for records, people and everything else.

### A follow is of any URI

**A follow has a `subject`, which can be anything with a URI, and what else is
known of it is in `refs`** ([Follow](../kinds/follow.md)).

- **People follow others wherever they are.** One list holds them all, on Nostr,
  the fediverse, Bluesky or a blog, so it goes with its owner to any app. An
  app that reads those networks shows them in one feed, and one that doesn't
  still has the list.
- A feed on a relay joins the same records with `author`. A URI that is no
  identity matches none, as a muted thread doesn't.
- **`refs` says the protocol where the URI doesn't**, as in every other kind: a
  fediverse account, a blog's feed and a web page are all `https:`. Most follows
  are of a `did:key:`, which tells by itself, so they're a URI and no more.
- **Relays find part of one's follows by how the URI begins**, with a range on the
  subject. A feed that asks for `did:key:` leaves out what isn't a person on
  Ankh, so following thousands elsewhere doesn't use up the values its
  subqueries may have. A range can't miss a follow written wrong, as a
  field that repeats what the URI says could.
- **Only the subject is in the slot**, so there's one follow of each thing, and a count of
  followers counts people. The slot is a hash of the subject, as a reaction's
  is, since a URI may not fit in one.
- One kind that never needs a successor, for whatever protocols come. More about
  someone followed can be a kind of its own, with the same slot.
- Relay hints are for those elsewhere. On Ankh they go stale, and
  [homes](../spec/11-homes.md) say where someone is, in one record that they keep
  current.
- No name of one's own for them, nor what to show of theirs: these are settings,
  and would be public.
- No `mentions`, which would repeat the subject. Notifications ask for follows by
  `subject`.
- **A private one is a kind of its own** ([Private follow](../kinds/private-follow.md)). A
  kind says who may read its records, and its slot is random, as a
  [mute's](#mutes-are-private-but-relays-read-them) is and for the same reason. It
  isn't encrypted, so a relay's feed can join it. It has no previews, since the copy
  of a page's image would be on a server for anyone to see.

The costs: a relay can't tell apart what is `https:`, so an app that wants only
the fediverse's gets those with the blogs, and reads `refs`. Someone followed on two networks has two
follows, which only a link between the accounts shows to be of one person.

Rejected:

- The identity as the slot, with an empty body. It's smaller, but only those on
  Ankh, or with a DID elsewhere, could be followed, and an app for several networks
  would need another list for the rest.
- A `protocol` beside the subject, required and indexed. It said again what most URIs
  say, and one written wrong was missing from its author's feeds without a word.
- An index on the protocol in `refs`. Whatever was written without it would be
  missed, and `refs` would be one thing here and another in every other kind.
- A kind for follows elsewhere. Every app would have to ask for both, and
  someone's followers would be counted by two queries.

### Mutes are private, but relays read them

**A mute is a record for each person or thread, which only its author and their
relays can read** ([Mute](../kinds/mute.md)).

- Whom someone mutes is nobody else's business, and a public list tells those on
  it. On Nostr the list is public, or encrypted if the app does so.
- **Relays have to read it to leave anything out.** That matters most for push
  notifications, since a phone shows nearly all it's sent. The homes that get
  them see whom someone follows, and what they read, already.
- One record each, so two devices that mute at once don't undo each other, and
  each can end by itself.
- A person and a thread are both a URI, so one subquery selects both, and values
  that don't fit where it's used match nothing.

**Its slot is random**, though a follow's is made from its subject. Deletions are
public, and have to be, for relays to pass them on. If the slot were made so,
unmuting someone would tell them that they had been muted, as anyone can hash
the identities they know. The cost: there can be two
mutes of one person, which do no harm, as a subquery's values are a set.

**Words are encrypted, in a kind of their own**
([Muted words](../kinds/muted-words.md)). No filter can leave out records by the
words in them, so relays would have no use for these, and they can say more of
someone than whom they mute does. Topics could be left out, but are muted for the
same reasons. The cost: pushes with a muted word are still sent.

Rejected:

- All of it encrypted, in one list. It hides mutes from relays too, but muted
  people could still make a phone ring, and two devices could undo each
  other's edits.
- Stopping whoever is muted from reading or answering, as "blocking" does
  elsewhere. What's public can be read by anyone, so it would promise what it
  can't do. Who may comment is for a kind about the post
  ([to do](todo.md#standard-kinds)).

### Reports are to someone, not to everyone

**A report is a request to those who can act on it, and only they, its author and
the relay can read it** ([Report](../kinds/report.md)).

- Nostr's are public. So whoever is reported learns who did it, and can hit back;
  a crowd can use them to shame someone; and anyone can ask a relay for a list of
  the worst that's on it.
- **What it asks and what others think are two things.** A report goes to one
  relay's operator, or an app's turnstile, who look and decide. What someone
  says of a record for all to use, such as friends' apps hiding it, is a
  [label](#a-label-is-one-authors-word-of-anything).
- An operator is named in a relay's information document already, so it needs nothing new of relays:
  `readers` does it all.
- It isn't encrypted. Relays read what is reported and act on it, and encrypting
  would keep them from limiting or sorting reports.
- `reason` is a word from a list, so that the worst can be looked at first, in any
  language. As with labels, it's a pattern, so a new one needs no new kind.
- No word is both a reason and a label with another meaning, as labelers use both. So porn without its label is
  `unlabeled`, and not `sexual`, which as a label says that it isn't explicit.

**Its slot is random**, as a mute's is and for the same reason: deletions are
public. The cost: one person can have several reports of one thing, so whoever
counts them counts authors.

Rejected:

- A slot made from the subject, one for each person and thing. Taking a report
  back would tell everyone what it was of.
- Sending it to the homes of whoever is reported, which could act too. Those may
  be their own.
- A member for whether it was dealt with. Only its author can edit it, and it's
  the operator's own business.

### A standing is one author's word, and apps choose whose

**Who is let in to a place, or kept out, is a record for each, by whoever decides there, and
an app's queries join it** ([Standing](../kinds/standing.md),
[Moderation](moderation.md)).

- **What people write stays theirs.** It's on their homes, and any app can show it.
  What is one app's own is only whom it shows, so two apps can disagree about
  someone, and neither has to remove anything.
- **It needs little of relays.** A subquery joins it on any relay that has the
  standings, so a community needs no relay of its own, and can use several.
- How people get in isn't said, as it's what communities differ in most. Whatever it
  is, it ends in the same record.
- **A record for each person, not a list.** One can change or expire without writing
  thousands again, and an include finds those of the people on a page, however many
  there are in all.
- **It says in which place.** With one for each person and author, an owner who kept someone out of one app would
  have ended their membership in another, and each community would need an identity. `place` is
  required, as a query that forgot an optional one would let in those of every place.
- **Its subject is a person or a record.** So an app can hide one post and not all that its author
  says, and a community can approve or hide single posts, with nothing else to learn.
- `standing` is a word of its author's, not one of a list. A list would have to fit
  every community, and nothing but the apps that chose the author goes by it. `excluded` alone means the same to
  all, as every client of an open place goes by its owner without having chosen
  their words.
- An include finds the standings of a page's authors by `body.subject`, given the place. It's still a lookup,
  since the slot is made from those two.
- **No reason in it.** It's public, and would be there for all to read of someone who
  can't answer it.

The costs: everyone can see who uses an app, and whom it suspended. Queries that
join over 10,000 people need a relay with a higher limit, or an app that hides the
rest itself. And relays without the standings, such as people's homes, can't go by
them.

Rejected:

- A place that people write in. What they write would be there, not on their homes,
  and gone from every other app.
- A relay that takes only members' records. Someone has to run it, and what it
  refuses is missing for every app that reads from it.
- Approving each record as the only way, as in Nostr's communities. Everything waits for someone, and
  relays hold a record for each. Whoever wants it can, with a standing for each record.
- A kind for keeping someone out. It would be a standing with one word.
- A [Label](../kinds/label.md) for that. It says what something is, to those who chose to go by its
  author, and doesn't decide what's shown in a place.

### A label is one author's word, of anything

**A `label` is what someone says of a person, a record or a web page, in words, and
apps go by the labelers they or their users choose**
([Label](../kinds/label.md)).

- It works as a standing does: one record for each author and subject, joined by
  queries and includes, and nothing new for relays to do.
- **It isn't a standing.** That says who's let in, one word for each person or
  thing in a place. A label is of anything with a URI, in several words,
  and says nothing of who gets in.
- **It isn't `labels`**, which is what an author says of their own. The words are the
  same, so one setting does for both. The field is called `words`, as a shared field means
  one thing.
- It's public, since it's for whoever wants to use it. What is meant for someone who can
  act on it is a [report](#reports-are-to-someone-not-to-everyone).
- It isn't sent to whom it's of. A label isn't said to them, and a crowd could use it to
  bother someone.

The cost: anyone can say anything of anyone, and it can be found by a query. So
clients never show labels of someone nobody chose. Rejected: a namespace for each
word, as Nostr's `L` tags have. Whose word it is already says how to take it.

### An article is Markdown

**A post is plain text with facets; an article is Markdown, with no HTML**
([Article](../kinds/article.md)).

- Facets suit a line or two. Headings, lists, tables and quotes in them would be a
  format of our own that no editor writes.
- Writers have Markdown already, and it's readable as it is, so `$text` and clients
  that know none of it still work.
- Its slot is a name, as links to an article are read by people and last for years.

### One Markdown, without HTML

**Every kind with Markdown has the same: CommonMark, GitHub's four extensions, and HTML
shown as text** ([Markdown](../kinds/fields.md#markdown)).

- One client shows articles and releases, and what works in one should in all.
- CommonMark says exactly how it's read, unlike the Markdown before it, and comes with tests.
  It's named by its version, so a later one can't change what a signed text says.
- GitHub's extensions are the only ones that are specified as exactly, and most libraries
  have them. Footnotes, alerts and formulas have no such text: GitHub itself has them, but
  not in its specification, and each library reads them a little differently.
- **HTML is someone else's code in a reader's page.** Cleaning it is a list of tags and
  attributes that has to be right in every client, and holes in such lists are
  found every year. An app without a browser in it couldn't show it at all.
- **It's shown, not dropped**, so that readers see what was signed. If some clients left it out,
  a comment could tell one reader what another never sees.
- It's found as CommonMark does and then shown, as any library's tree has it. To have none
  to find would read better, as Markdown in a `<div>` would still work, but many libraries
  can't turn it off.
- **Only pictures in `media` load.** Otherwise a text could name any server, which would learn
  who reads it. It also gives each a size, a hash and a place on the page before
  it's there.
- **Links have a list of schemes**, not a list of those that are refused, which would miss
  the next one. Those within a page would need every client to name headings alike, and
  CommonMark doesn't say how.
- A line break alone is a space, so a text wrapped at 80 columns, as commit messages
  and changelogs are, isn't ragged on a phone.

The costs: a `<br>` in a table, or a comment left from a template, is there to see. Who
types a line break in a release's notes may have meant one. And an essay's footnotes
have to be links or a list at its end. Rejected: a few safe tags, since each brings
attributes and nesting with it, and a dialect of our own, which no editor writes.

### There is no kind for lists

**No kind is a list of anything.** What people keep in lists on Nostr is a kind of its own here if
the protocol or most apps need it, each with the fields and readers that fit:
[follows](../kinds/follow.md), [mutes](../kinds/mute.md), [standings](../kinds/standing.md),
[topics](../kinds/topic-follow.md), [bookmarks](../kinds/private-bookmark.md).

- One kind for them all needs a word in each record that says what it's of. That's a second
  kind inside the first, whose name isn't a hash, so two apps can mean different things by it.
- Relays can't check it. A list of people could have a book on it, and one of emoji packs a person.
- Signers ask by kind, so whoever lets an app change a shelf of books lets it change
  everything else that's a list too.
- Pinned posts, shelves, sets of people to read and shops of apps have no kind at all yet. A definition can't
  change once it's out, so each is better made with an app that needs it, and anyone can make one.

The cost: until someone does, apps don't share these, such as which emoji packs someone uses.

### A bookmark is private

**A `private-bookmark` is a record for each thing, encrypted whole**
([Private bookmark](../kinds/private-bookmark.md)). Relays have no use for what's in it, and it says
what someone reads. Two devices that each add one can't undo each other's. To recommend a thing to others,
people post or repost it.

### A draft holds a record of any kind

**A `draft` is one encrypted record, with a kind, a slot and a body in it**
([Draft](../kinds/draft.md)).

- Every kind that people write needs drafts. One of its own for each, or a flag in each,
  would be a rule for every kind, and a flag is public.
- What's in it needn't be valid, so half a text can be kept. Its body is JSON in a
  string, as no type could say what's in the body of any kind.
- Relays see that someone is writing, and when, but not what, nor of which kind.
- Its slot is random, not the one the record is to have, which may be the title.

The costs: an app opens all of them to find those it can go on with. And encrypting takes
a third more room, so the longest article fits in a record but not in a draft.

### An emoji pack is one record

**An `emoji-pack` holds its emoji itself** ([Emoji pack](../kinds/emoji-pack.md)).

- A picker needs all of a pack or none of it, and 200 pictures' names and hashes fit in one
  record. One for each would be 200 signatures to check before a row of cats is there.
- The cost is that two devices can undo each other's changes, which is why an edit says what it
  replaces. A pack is edited by one person, now and then.
- Each `cid` is indexed, so an emoji seen in a post leads to its pack. A pointer from the post
  would tie it to a pack that can go.

### What one reads about is for relays, not for everyone

**A `topic-follow` has readers, and a random slot** ([Topic follow](../kinds/topic-follow.md)). To
follow a person is public, as people want to be seen to have followers. A topic has nobody
to tell, and can say what someone suffers from. A relay still has to read it, to join it with
posts, as with mutes.

### A tip is of any means, and its payment confirms it

**A `tip` says that its author paid, by whatever means, and counts if a client finds the
payment** ([Tip](../kinds/tip.md)).

- **Its recipient may be away.** Most have no server that signs for them, so what
  waits for them to confirm it would show hours or days after it was paid.
- NIP-57 is for Lightning alone. Its receipts are made by the recipient's Lightning
  server, whose key has to be looked up, and which has to know of Nostr. LNURL's `verify`
  asks the same server, which needn't know of Ankh.
- **What a payment shows depends on the means.** An ordinary address shows who was paid,
  a silent payment and Monero do with a proof, and that names who paid as well.
  A Lightning preimage shows that some invoice was paid, not whose, so there it's the provider's
  word, and only for an invoice that says whose it is.
- **The amount and the address are taken from the payment and the recipient's own methods**, so
  a tip can't claim more than was paid, or a payment to someone else.
- `method` is a word, not one of a list, so a new means needs no new kind.
- It has one recipient. A payment to three people is three tips, each checked
  against that person's methods.

The costs: a tip in cash or by bank never counts, as nobody else can look. Clients
need code for each means they check, and someone to ask. It ties an identity to a payment in public,
which clients have to say. On an ordinary address, someone can claim another's payment, which counts
once all the same, but maybe under no name. And people can pay themselves, which no protocol for
any means of paying prevents.

Rejected:

- **A receipt by the recipient**, even beside this one, for what can't be checked. It comes late, needs a
  key on a server to come at once, and is only their word: they can confirm what never came.
- A kind for each means, which apps that only show tips would have to know
  one by one.
- Asking a wallet to pay, which is between an app and a wallet, and not a
  record.

**`amount` counts one fixed unit for each currency**
([Money](../kinds/fields.md#money)), chosen so that what people really pay fits in
an integer. Tokens with 18 places after the point wouldn't, so they're counted in
millionths. Rejected: a decimal in a string, which queries can't sort.

**The two are one object, with both required**, so relays refuse a number of nothing in particular.
As two fields of a body they could only be asked to go together, and each client would have to look.
The cost is longer paths in queries.

**A tip has to say what it `paid`**, though the payment decides what counts. It's shown before anyone has
looked, or where they can't. Leaving it out would hide nothing, as whoever can find the payment
sees how much it was.

### Profiles are small; payment methods are their own kind

**A profile is a name, two pictures, a bio, links and a few words more; how to pay its
author is `payment-methods`, a list of URIs**
([Profile](../kinds/profile.md),
[Payment methods](../kinds/payment-methods.md)).

- Every feed fetches profiles, and few readers pay. Methods kept apart
  leave the profile about the same size for everyone.
- A wallet's key can be limited to the kind, so it keeps addresses current
  without being able to change a name.
- Each URI is its scheme's own (`lightning:`, `bitcoin:`, `monero:`), which
  wallets already open. `payto:` (RFC 8905) wraps them in a scheme few
  wallets know; one `lightning` field knows only one network.
- `links` have titles, as people have more than one page, and used to need
  another site to list them. That they're the person's isn't checked: what can be
  is an [account](#an-account-counts-only-if-it-names-the-identity-back).
- `account` is the one account to show beside the name, and only a URI. It's in
  the profile because feeds show it, and another signed record for each author
  would cost far more. Which one it is, its author chooses: some are known by their
  GitHub account, others by one on the fediverse or Nostr.
- A name is of 64 characters at most, as it's beside all that someone writes, and each app would cut a longer one
  its own way. One that's empty isn't valid, so there's one way to have none.
- A bio has facets, as a post does. It mentions at most 8, since every
  feed loads it, for each author.
- A pinned post would cost as much, for something only the profile's page shows,
  so it isn't here.

### An account counts only if it names the identity back

**A `linked-account` record names an account elsewhere, and is worth nothing until the
account names the identity** ([Linked account](../kinds/linked-account.md)). It's Keybase's
idea, without Keybase.

- Keybase had people post a signed statement on each account. No signature is needed: only
  the account's owner writes its gist or its profile, and only the identity signs the record.
- **GitHub's is a gist**, as in Nostr's NIP-39. A bio needs no `proof` to be
  found, but it's short, and is for saying who one is. An identity in it would also need
  something beside it to tell a claim from a mention, and a gist says nothing else.
- The record has the gist's id, as nothing else says which it is. A record that says where
  its proof is could point to what someone else wrote, so clients check whose the gist is.
  Its text names the account too: whoever forks Ivy's gist has a copy of the text under their
  own name, and Ivy could otherwise claim their account with it.
- **On the fediverse it's a field on the profile**, which is made for such things. A post
  would do, but a client would have to check who wrote it, and would need its URL. The cost:
  a server without such fields can't link its accounts.
- **A Nostr account signs an event, and the record has all of it**, so any Nostr library
  can check it, and nobody asks a Nostr relay. As only its signature, the event would have
  to be made again from a text, exactly. One published on Nostr could be taken back, but each check would need
  the account's relays.
- Its kind is `26540`: ANKH on a telephone's keys is 2654, and the 0 puts it among the
  kinds that Nostr's relays don't store.
- **A proof has no end.** A Nostr account can't take back what it signed, and an `until`
  would let it lapse. But whoever has the identity can delete the record, so it would help
  only those who lost their identity and not their Nostr key, and only after months. Everyone else
  would have to sign again each year, or lose a true link without knowing.
- **Addresses on blockchains aren't accounts here.** Few would want one linked to them: it shows all it
  ever paid. For being paid there are payment methods. And checking them took two more kinds of signature,
  and for contracts a question to their chain.
- One record for each, not a list: one can be deleted, found by its account, and
  written by a key limited to it.
- Rules for each site are in the text, not in records that clients run. Keybase's
  server sent its clients scripts for checking each site, and as its own
  documents say, whoever had the server could have made false proofs pass.

The cost: some sites can't be read from a browser, so an app there can't show accounts on them, and
reading any says who is looking.

Rejected: a kind for what someone else found, who can read them. Each reader would have to choose whom to
believe, and one that every client trusted would be Keybase's server again. Also a signature by the root, which is offline, so few would link anything;
and proofs from all sites in one format, as each site lets its users write in
different places.

### Wraps are by nobody

**A wrap's author is `did:null:null`, and its key and signature are `null`**
([02 §6](../spec/02-records.md#6-records-by-nobody),
[Wrap](../kinds/wrap.md)).

- A NIP-59 gift wrap is signed by a key made for it and thrown away. The
  signature proves nothing, and here it would cost a new identity: an SLH-DSA
  root, a 12 KB key record and a slow root signature per recipient, where
  relays challenge hardest
  ([10 §3](../spec/10-policy.md#3-identities-for-one-relay)).
- An author that is nobody, rather than none: `author` stays in every
  record, so queries, indexes and stores need no case for its absence. What
  needs care is what treats an author as a person (limits, grants, deletion,
  key records), and [01 §1.1](../spec/01-keys.md#11-nobody) says nobody is
  none of those.
- `key` and `sig` are `null`, not left out, so every record has the same
  members and a reader can't mistake one by nobody for a record cut short.
  `null` appears nowhere else, and queries treat it as absent.
- `did:null:null` is
  [Digital Bazaar's](https://digitalbazaar.github.io/did-method-null-spec/)
  DID for nothing. `did:null:` isn't a DID: its last part is empty.
- A record is by nobody exactly when its kind says so, so nobody can't be
  made to author a post, a key record or a deletion.
- Relays limit the request's identity instead, which may be one made for
  that relay: it costs a key record once, not per wrap, and tells the relay
  that wraps came from one sender, not who.

Rejected: a key embedded in the wrap, about 2 KB of signature that proves
nothing; a mailbox endpoint beside records, which would need its own
queries, subscriptions and storage.

### Wraps carry signed records

**A wrap is one layer: sealing needs no sender key, so NIP-59's seal and
wrap are one** ([Wrap](../kinds/wrap.md)).

- What it carries is an ordinary record, signed by its author, checked as
  any record is. A reader knows who sent it; so can anyone they show it to.
  Authentication that can't be shown to others needs both
  sides' keys in the encryption, which a KEM alone can't do without an
  exchange.
- One wrap per reader, each sealed alone, as in NIP-59: readers don't see
  each other's wraps, and a relay can't tell they carry one record. One
  record with a ciphertext per reader would be smaller and tell how many.
- The inner record's kind has `readers` too, so who may open which wrap is
  checked the same way relays check who may read. It must also say `publish`
  `refuse`, so a reader can't hand it to relays bare. That doesn't make it
  deniable.
- A wrap names the kind inside, always. If it were optional, as NIP-59's `k`
  tag is, a filter by kind would silently miss wraps without it. The cost is
  that relays learn the kind.

Rejected: compressing before sealing. Most of a short record is its
signature, ids and keys, which hardly compress, and padding to a power of two
usually undoes the rest: a 500-character message is padded to 2 KB either
way.

### Wraps start conversations, and don't carry them

**A wrap brings each member a room's secret. All they say after is one record
each, under that secret** ([Room](../kinds/room.md)).

- NIP-17 wraps every message for every reader. A group of 20 costs 20 records of
  5.3 KB for "ok", each a post-quantum ciphertext. A room record is
  3.1 KB, once.
- Each wrap names its reader, so relays see how often someone is written to, and
  when. They see that a room was started with someone once.
- Clients subscribe to a room, not to a pile of wraps that a signer has to open
  one by one to know what is in them. A new device asks the signer once a room.
- One order, one place: a room's relays hold all of it, so nobody misses what one
  reader's homes refused.

### A room has one secret, not a ratchet

**Everyone in a room, on every device, has the same secret, until one of them
replaces it** ([The secret](../kinds/room.md#the-secret)). There is no forward
secrecy.

- A ratchet, as Signal's or MLS's, gives each device keys of its own that change
  with each message or commit. So devices have state that mustn't be lost, copied
  or fall behind; groups agree on one order of changes, with no server to give
  it; and people publish keys to be used once. In Ankh each app someone uses
  would be another such device.
- People expect a new device to have their old messages. If it can get them, so
  can whoever takes its keys, so a ratchet protects those who don't keep
  history. `expires` protects both.
- An app needs HKDF, one cipher and a hash to take part. Private messages that
  few apps can do are ones that people send elsewhere, unencrypted.
- A new secret does what matters most: it ends a leak. And other people are another
  conversation, with a secret that whoever was left out never had.
- Encryption is as post-quantum as the wraps that carry the secret: with no
  public keys in it, a room record gives a quantum computer nothing.

Rejected: a secret for each message, made from the last by hashing, which needs
all to be read in order and gives little when the first secret is kept.

### The people are the conversation

**A room is named by who is in it, and who is in it never changes**
([Other people](../kinds/room.md#other-people)).

- **There's nothing to decide, so nobody has to.** No one can remove another, so it
  doesn't matter who may, or what happens when two try at once. What members can
  change (the name, the picture, the relays, the secret) harms nobody for long, as any
  other can change it back, and the latest counts.
- **One rule does for all.** Notes to oneself, two people and a group are the same
  record, read and written alike. Two who start a conversation at once have started the
  same one.
- **Nobody can be lost.** A group doesn't depend on whoever started it.
- Little is given up. Whoever joined later couldn't have read what came before, and
  whoever was removed had to lose the secret. So it was another conversation, whatever
  it was called.

The costs: with someone new, a chat starts afresh, and the same people can't have two.

Rejected:

- **An owner, who alone adds and removes.** When the owner is gone, nobody can. Clients
  would need rules for one who leaves, for what those who were removed say under the old
  secret, and for whether a room is one person's or two people's.
- **Several who may.** Two could remove each other, or one add whom another removes. Each
  answer to that is a protocol of its own: roles, an order all accept, and a way to show
  who was allowed what, when. Groups that need it are communities
  ([to do](todo.md#communities)), however few are in them, and an app can show a
  small one as it does a room.

### What is said in a room is signed

**A room record holds an ordinary signed record**
([Room record](../kinds/room-record.md)).

- All members have the key, so only a signature says which of them wrote
  something.
- It's checked like any other, edits are versions, and any kind can be made for
  rooms. The `locator` in it keeps members from moving it to another room, and is
  made from who is in it as well as the secret. From the secret alone, a member could
  start a room with others under the same one, and show them there what was said here.
- So it can be shown to others, as with wraps. Relays see no signature.

**Members' names aren't on the outside**, nor a count of them: a record is by
nobody, for a place nobody else can name. What relays could still learn is how
many write, from their addresses.

**Deleting off relays takes an identity made for the room**, since only an author
or a deleter may, and nobody is the author. It's optional: it costs a key
record, and tells the relay which records are one person's.

### A site names a manifest

**A site's record names a manifest by CID; the manifest, a file like the
rest, lists the site's files** ([Site](../kinds/site.md)). Nostr's NIP-5A
lists them in the event.

- A file takes about 140 bytes to list, so a 64 KiB record, the most relays
  take by default, holds fewer than 500. Documentation and games have more. A
  manifest can list 100,000, and the record stays under 2 KB.
- Relays keep and send only the record. Listing someone's sites, or searching
  them, fetches no file lists.
- The CID of the manifest names all of a version. NIP-5A needs an aggregate
  hash for that, and a third kind for snapshots.
- Canonical JSON, so the same files give the same CID whoever publishes them,
  and copies are found by one query.
- Definitions can't describe it: a `map`'s names are camelCase, which paths
  aren't. As an array, a path could be given twice.

**A site says once where its files are, by hash; other files have a `url`
each** ([Mirrors](../kinds/site.md#mirrors)).

- A URL for each file would add about 100 bytes to its 140 in the manifest, and
  moving the site would change the manifest, and so its CID, though no file had
  changed.
- Other records name a few files, and a `url` can be anywhere: a release on
  GitHub, an emoji on a server that knows nothing of hashes. The `cid` beside
  it lets a client look elsewhere when it's dead.
- A template, not a base URL, as relays and IPFS have CIDs in different
  places, and Blossom goes by hex. All work as they are, and so does a plain
  directory or bucket of files. `{cid}` will
  do for any later hash function.
- Two variables and no more of RFC 6570, so filling one in is replacing a
  string. Not in the host, as each file would then need a connection of its own.
- `mirrors`, as each has the same files, and any of them will do. `servers`
  could be of anything, and a plain directory or a gateway isn't much of a
  *server*. There's no original: the manifest's CID says what the files
  are, wherever they're from.

Rejected: a list of relays in every record, in place of `url`. A post with one
picture gains nothing, a borrowed emoji has to be copied or its server listed
and tried for every file, and no definition can require the list only where
there are files.

**Each file has a size and a type.**

- With its size, a reader knows what a file costs, and when to stop reading.
- With its type, a file is what the author says, not what its server or its
  extension suggests. Servers often guess, or don't know. `/about` can be
  a page, with no `.html`.

**Unknown paths are answered by `_redirects`**, as on IPFS
([Redirects](../kinds/site.md#redirects)), not by a file named `404.html`,
as in NIP-5A.

- Sites that route in the browser would copy `index.html` to `404.html`, and
  every page would be served as an error. `/* /index.html 200` says what they
  mean.
- Moved pages can redirect, so links to them last.
- The format is Netlify's, which site builders already write, and IPFS has
  specified the part that needs no server. A site with one works on both.
- It is a file, so a manifest only lists files, and the rules can grow without
  a change to it.
- What IPFS's document leaves open, how paths are decoded and what `*` matches,
  is as its gateways do it. Where we are stricter: what a rule matched is
  encoded in `to`, and can't turn a path into another site's address, as
  `//evil.example` would; and a rule that could never work is an error.

Rejected: a `fallback` member in the manifest, which does one of these things
and would need another member for each of the others.

**One origin per address**, not per author, since an author's sites may hold
others' code, and not per version, since an update would lose what readers
saved.

The cost: one more fetch before the first page, kept for good once made; and
relays can't check a manifest, so readers do.

Rejected: files listed in the record, or there when few and in a manifest when
many, which is two ways to do one thing; a directory tree as in IPFS, which
takes a fetch per directory; an archive of the whole site, which can't be
fetched or reused in part; and naming the first of a line of copies as well as
the last, as NIP-5A's `A` does, since following `copiedFrom` finds it.

### An app is described once

**One `app` record says what an app is, what it runs on and which kinds it
opens** ([App](../kinds/app.md)). Nostr has two kinds for it: NIP-89's, of apps
that open events, and NIP-82's, of apps to install. An app that is both is
described twice, by records that don't know of each other.

- **`opens` is a prefix**, to which the URI is added, not a template. Every
  thing on Ankh has one URI, so there's no form to choose, as between `nevent`
  and `nprofile`, and nothing to replace.
- The kinds an app opens say what it supports better than a list of documents.
- Recommending an app is a reaction to it. NIP-89's recommendation is one record
  for each kind, that lists apps, so liking an app takes many, and two
  devices that change one undo each other.
- **`builds` repeats what the releases have**, on purpose. A store for one
  sort of package would otherwise read every release of every app to find those
  it can offer. If the two disagree, a store lists an app that it has nothing
  of, and no more harm is done.
- The system and the processor are two members, each with one name for a thing.
  NIP-82 has one for both, so what runs on every Linux lists them all, and one
  processor is `aarch64`, `arm64` or `arm64-v8a`.

### A release has its files in it

**One `app-release` record has the notes and every file of a version**
([App release](../kinds/app-release.md)). NIP-82 has a record for each file, which the
release names by id.

- Nobody asks for one file without its release, and a file means nothing
  without one. Apart, a reader makes two requests and checks a signature for
  each, and a relay can hold some of a version and not the rest.
- A file takes about 400 bytes, so a release of 64 fits in the 64 KiB that
  relays take by default.
- A file has one `url`, and no `mirrors`: its `cid` finds any other copy, on
  its author's homes first. A container's image is many files, but
  its manifest names them all, by hash, so they're found the same way.
- What's to be trusted of a file, such as that someone built the same one, can
  be said of its `cid`, which stays as it is wherever the file is listed.

**A release can be edited, but its files can't.** Notes have mistakes, and a
build for one system is often ready after the others. NIP-82's can be edited
too, but there an edit changes the only date, so nothing tells an old release
corrected from a new one. Here `published` stays, and orders them.

**The latest is by date, in a channel, not by version.** Versions are written in
too many ways to compare: is `1.0-hotfix` before `1.0` or after? A rule for it
would have to be the same in every client, and a relay couldn't sort by it. The
cost: fixes to an old version need a channel of their own.

**The slot is made from the app and version**, so a version can't be released
twice, or at an address that says another.

**Only the app's author releases it.** The app's address then says whom to
trust, and an updater needs nothing else. People who work on an app together,
and the machines that build it, have keys limited to its releases, so there's no
list of maintainers to look up, or to get wrong.

**A bad release is `withdrawn`**, each by itself, not all before some version,
since versions aren't compared. It stays so (`ratchet`): a machine that builds
releases has a key that could otherwise bring back a harmful one, and people who
were told to stop using it would be told it's fine. The cost: one withdrawn by
mistake needs a new version.

The cost: relays can't check that a release is by its app's author, as a
definition relates no field to another, so readers do.

Rejected: a regular record, which can't be corrected; a release of a repository,
not of an app, as many apps have none that is public, and some repositories have
several; and only packages that need nothing else, as NIP-82 has it, since a
`.deb` is what people want on Debian.

### A container image's files stay as they are

**A `container-image` record says what a name and tag stand for, and names OCI's own
manifest** ([Container image](../kinds/container-image.md)). The manifest and layers are
uploaded without a change.

- OCI already does what a [Site](../kinds/site.md)'s manifest does: a small file names
  the rest, by SHA-256. A digest and a CID are the same hash, so nothing has to say which
  file on a server is which layer. A manifest of our own would say it all twice.
- Digests stay what they are elsewhere, so an image can come from a registry, or go
  to one, and whoever has written down its digest can still check it.
- A registry is what OCI needs only to say which manifest a tag is, and to hold files. A
  signed record does the first, and any relay that stores files the second. The registry's word for
  a tag has no signature, so tools add some of their own, and people have to know whose
  to expect. Here it's the author's, as with anything else.

**Each tag is a record**, not each image with a list of its tags. Machines that push
several at once don't wait for each other, an image can have any number of them, and
a query finds one by its name, or all, by date.

**The slot is made from the name and tag**, as a release's from its app and version. One
that people can read, such as `lantern:1.4.0`, could disagree with the body, and names
are longer with their `/`s than a slot in a link should be.

**The manifest's `type` is in the record**, as OCI's own descriptors have it, since
a manifest needn't say what it is, and one that can be read in two ways could show a
scanner another image than the one that runs
([CVE-2021-41190](https://github.com/opencontainers/distribution-spec/security/advisories/GHSA-mc8v-mgrf-8f4m)).

**A digest goes in a link**, as a parameter of the kind's own. A record can't say it for
whoever runs the image, as it's they who choose to stay with what they've tried. And an
address and its digest are then one text to copy, which any app that opens links can read.

The costs: a layer is one file, so a server that takes only small ones can't have the
image; and programs that run containers can't pull from a relay by themselves.

Rejected: layers cut into pieces that every relay takes, since the digest is of
the whole, so a second list would be needed, and a program to join them; a registry's
API on every relay, which would have to know about tags, and so read records, and be
trusted to say what they name; and an image as the files of a release alone, as many images are of no app, and `latest` is no version.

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

## Compared with prior work

| | Nostr | did:plc | KERI | [NIPs #2566](https://github.com/nostr-protocol/nips/pull/2566) | Ankh |
| --- | --- | --- | --- | --- | --- |
| Identity | public key | truncated hash of genesis | hash of inception | SHA-256 hash | SLH-DSA root key, as a `did:key` |
| Changing keys | impossible | rotation keys, recovery window | pre-rotation | pre-rotation of an SLH-DSA root | the root issues and revokes signing keys |
| Everyday signatures | Schnorr | P-256, secp256k1 | algorithm-agile | Schnorr or ML-DSA | Falcon-512 |
| Rests on | elliptic curves | elliptic curves, one server | the chosen algorithms, witnesses | SHA-256 for identity, lattices or curves for posts | SHA-256 for identity, lattices for posts and encryption |
| Identity document to fetch | none | yes, from the directory | yes, the key log | yes, a key-state record | none; one key record per signing key |
| Content protocol | yes | separate (AT Protocol) | none | Nostr | Nostr-shaped |

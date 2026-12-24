# To do

**TL;DR:** what has to be settled before release, since it can't be changed
after; what's missing that apps need; and what has to be tried. What's
decided is in the [specification](../README.md#the-specification) and the
[rationale](rationale.md), and leaves this list. What a new kind or key type
can add later isn't on it.

## Settle before release

### Root keys

- **A smaller root signature?** One parameter set, for good. SLH-DSA-SHA2-128s
  allows 2^64 signatures, for a key that makes a few dozen. A set limited to
  2^24 (n=16, h=24, d=2, h′=12, a=16, k=9, lg_w=4, m=22) would make key
  records 6.9 KB, not 12, and checking them three times faster. Against it:
  signing takes 4.2 s in JS on a laptop, not 1.4, so perhaps minutes on a
  cheap phone; it isn't a standard set, though NIST drafts others like it
  ([SP 800-230](https://csrc.nist.gov/pubs/sp/800/230/ipd)); libraries lack
  it; and it needs a multicodec code. Analysis:
  [Fluhrer and Dang](https://eprint.iacr.org/2024/018),
  [Kölbl and Philipoom](https://eprint.iacr.org/2022/1725).
- **Longer identities?** At most 256 characters are well-formed
  ([02 §1](../spec/02-identity.md#1-the-identity)), so a later root of
  Falcon-512 (1,208) or ML-DSA-44 (1,761) would be invalid to older software,
  not unsupported. Slots hold identities and addresses, so their 512 would
  have to grow too, and maybe the 2,048 of URIs.

### Stolen keys

- **Encryption keys** are signed by any unlimited key, so whoever steals a
  device can publish their own. `confirm` stops apps, not thieves. Should the
  root sign them, as it does signing keys?
- **The derivation key** gives every app's secrets
  ([07 §2.4](../spec/07-signers.md#24-derive)) and the default Nostr key
  ([07 §2.7](../spec/07-signers.md#27-nostr)), and nothing replaces it.

### Kinds

- **Definitions that relays can't read yet.** One that uses a later version's
  schema is invalid to older relays
  ([04 §3.5](../spec/04-records.md#35-checking-a-definition)), where every
  other new form is unsupported. How do they tell the two apart?
- **A last look at the definitions** of
  [04 §7](../spec/04-records.md#7-kinds-this-specification-defines), as any
  change makes a new kind: which are open, which need `confirm`
  (`payment-methods`?).
- **Limits on images**, set from photos
  ([08 §3](../spec/08-conventions.md#3-media)): try screenshots, artwork,
  comics and animations. A custom emoji has an avatar's, 128 KiB, and a post
  up to 32: try sets people use.

### Requests

- **Is `include` worth it?** ([05 §2.9](../spec/05-relays.md#29-includes))
  It saves round trips, and costs every relay a good deal of work, most of it
  in streams. Try a client with and without it, on slow networks, cold and
  warm, and against single requests that a CDN caches. If it isn't clearly
  faster, remove it, or only its part in streams.
- **Several identities at once?** A request authenticates one
  ([05 §4](../spec/05-relays.md#4-authentication)), so a service with many
  channels, each with its own, holds a subscription for each on every relay
  ([09 §2](../spec/09-channels.md#2-the-channel-message-kind)). If a request
  could carry several `auth` records, and read as any of them, one would do.
  Which would then be challenged, limited, or taken as who publishes?
- **Queries that read too much.** A relay may refuse only what's over a limit it
  lists ([05 §5.2](../spec/05-relays.md#52-limits)), but a subquery or a count
  within them can match millions of records, and neither can be cut short. The
  reference relay refuses those that read over 50,000, which nothing allows. A
  limit on records read means little to a client. Estimates would do for
  counts, but not for subqueries.
- **One order for the whole relay?** `meta.seq` only goes up, across all a
  relay stores ([05 §2.2](../spec/05-relays.md#22-queries)). That's simple on
  one server. On many, each write waits for all to agree on a number. An order
  only among records of one kind, or with one value, would be easier to
  spread, but not enough to copy a relay by.

### Records

- **An expired version** at an address
  ([04 §5](../spec/04-records.md#5-expiration)): does the one before come
  back? Stores that kept it and stores that dropped it must agree.
- **Spaces that move** lose what former members wrote, as relays judge
  records by the roles held when they arrive
  ([10 §6.1](../spec/10-spaces.md#61-publishing)).

## Missing

### Links to share

A link to a record or an identity, with its author's
[homes](../spec/14-homes.md) as relay hints, as `nevent` has, and to a page in a
[site](../spec/11-sites.md). Someone with nothing but an identity can only ask
the relays they know for its homes: is there a way to look it up that no one
runs, such as a hash table shared by relays?

### Media uploads

- Blossom, an endpoint of relays, or both; and files by hash in hex, as
  [11 §3](../spec/11-sites.md#3-fetching) fetches them, or by CID.
- Authorization: an `auth` record bound to a request
  ([12 §4](../spec/12-http-auth.md#4-one-request)) names the server, the
  action and one file. Is that enough? It takes a signature for each file, and
  a key can't be limited to one site's files. Blossom's takes a Nostr key's
  signature, which signers may offer
  ([07 §2.7](../spec/07-signers.md#27-nostr)), but it isn't post-quantum, and
  limited keys can't make it.
- A list of the servers someone uses.

### Names

A domain, or `alice@example.com`, that names an identity which names it back,
as NIP-05 did. It should work on static hosting. The same check could link
accounts elsewhere, such as a Nostr npub or a fediverse actor. If the name goes in
the profile, that has to be settled before release, as a new field is a new kind.

### Messages

- Edits, deletions and reactions
  ([06 §4](../spec/06-encryption.md#4-messages)).
- How a new device gets the identity's decapsulation keys, old and new
  ([06 §1](../spec/06-encryption.md#1-encryption-keys)).
- Encrypted groups: MLS ([RFC 9420](https://www.rfc-editor.org/rfc/rfc9420)),
  as [Marmot](https://github.com/marmot-protocol/marmot) uses it, or
  [Concord](https://github.com/concord-protocol/concord). One relay's
  `meta.seq` can order a group's Commits
  ([05 §2.2](../spec/05-relays.md#22-queries)). Open: the kinds, KeyPackages
  meant for one use, how a group moves when its relay goes, and hiding which
  records are one group's.

### Push notifications

Subscriptions end with the connection, and phones need waking. How an app
registers a query and a target (Web Push, APNs, FCM) with a relay, and what a
push says without telling the push service much.

### Syncing relays

What a relay stored since some time is a query, by `meta.seq`
([05 §2.5](../spec/05-relays.md#25-subscriptions)), but it leaves out records
with readers and in spaces, and versions the relay no longer keeps. Is that
enough, or is a way to compare two sets needed too, as
[NIP-77](https://github.com/nostr-protocol/nips/blob/master/77.md) has?

### Standard kinds

Definitions for what Nostr's common kinds do, with `kind-info` and their
problems fixed: reports; mutes; sets of custom emoji to pick
from ([08 §3.1](../spec/08-conventions.md#31-custom-emoji)); and approvals for
moderation. And what other networks have that Nostr's common kinds don't:

- Polls: one that can't change once people vote, which a post quotes, and votes.
- Pinned posts, kept out of the profile.
- Who may comment on or quote a post, and comments its author hides.
- What others say of someone or something: labels, and that an account is who
  it says.
- That someone is live now.

Porting them also tests the schema and its limits.

## Try

- **Homes** ([14](../spec/14-homes.md)), with several relays and apps: how
  often a feed lacks what only its author's homes have, what delivering to the
  homes of those mentioned costs, and how much spam arrives that way.
- **A client**, against the relay behind a CDN. It shows whether feeds,
  counts for each post and key records are fast enough.
- **Signers**: a browser's, a Unix socket's, Android's and a remote one. Can
  they say a limited key's `allow` in words?
- **Cheap phones**: proof of work, root signatures and encrypted files.
- **Channels** in the reference implementation: sealing is done, but not
  pairing and session keys ([09 §4](../spec/09-channels.md#4-encryption)), and
  the vectors have stand-in bytes.
- **A conformance suite** that checks any relay over HTTP against
  [05 §7](../spec/05-relays.md#7-what-every-relay-supports), whose limits
  should then be tuned on real feeds.

# To do

What has to be settled before release, since it can't be changed
after; what's missing that apps need; and what has to be tried. What's
decided is in the [specification](../spec/README.md) and the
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
  ([03 §1](../spec/03-keys.md#1-the-identity)), so a later root of
  Falcon-512 (1,208) or ML-DSA-44 (1,761) would be invalid to older software,
  not unsupported. Slots hold identities and addresses, so their 512 would
  have to grow too, and maybe the 2,048 of URIs.

### Where the root lives

The root is meant to be offline
([03 §10](../spec/03-keys.md#10-managing-keys-non-normative)), yet a key's
`until` is suggested to be 90 days away
([03 §7](../spec/03-keys.md#7-changing-and-revoking-keys)), and only the root
renews it. If that is a chore, people will keep the seed on their phone. Work
out the whole of it: making an identity, adding a device, renewing its key,
changing the encryption key, and what to do after a theft. How long should
`until` be?

### Stolen keys

- **The derivation key** gives every app's secrets
  ([12 §3.5](../spec/12-signers.md#35-derive)) and the default Nostr key
  ([12 §6.3](../spec/12-signers.md#63-the-nostr-key)), and nothing replaces it.

### Kinds

- **The schema of definitions is final at release**
  ([02 §8.2](../spec/02-definitions.md#82-a-definition),
  [rationale](rationale.md#the-schema-of-definitions-is-final)), so go over
  every member and type of it until none is missing, wrong or unneeded.
- **A last look at the definitions** of
  [All kinds](../kinds/README.md), as any
  change makes a new kind, such as which are open.
- **Limits on images**, set from photos
  ([Media and emoji](../kinds/media.md)): try screenshots, artwork,
  comics and animations. A custom emoji has an avatar's, 128 KiB, and a post
  up to 32: try sets people use.

### Requests

- **Is `include` worth it?** ([06 §9](../spec/06-queries.md#9-includes))
  It saves round trips, and costs every relay a good deal of work, most of it
  in streams. Try a client with and without it, on slow networks, cold and
  warm, and against single requests that a CDN caches. If it isn't clearly
  faster, remove it, or only its part in streams.
- **Several identities at once?** A request authenticates one
  ([07 §7](../spec/07-authentication.md#7-relays)), so a service with many
  channels, each with its own, holds a subscription for each on every relay
  ([Channel message](../kinds/channel-message.md)). If a request
  could carry several `auth` records, and read as any of them, one would do.
  Which would then be challenged, limited, or taken as who publishes?
- **Queries that read too much.** A relay may refuse only what's over a limit it
  lists ([08 §1.2](../spec/08-policy.md#12-limits)), but a subquery or a count
  within them can match millions of records, and neither can be cut short. The
  reference relay refuses those that read over 50,000, which nothing allows. A
  limit on records read means little to a client. Estimates would do for
  counts, but not for subqueries.
- **One order for the whole relay?** `meta.seq` only goes up, across all a
  relay stores ([01 §4.2](../spec/01-records.md#42-metaseq)). That's simple on
  one server. On many, each write waits for all to agree on a number. An order
  only among records of one kind, or with one value, would be easier to
  spread, but not enough to copy a relay by.

### Records

- **An expired version** at an address
  ([04 §4](../spec/04-versions.md#4-expiration)): does the one before come
  back? Stores that kept it and stores that dropped it must agree.
- **Spaces that move** lose what former members wrote, as relays judge
  records by the roles held when they arrive
  ([10 §6.1](../spec/10-spaces.md#61-publishing)).

## Missing

### Links to share

A link to a record or an identity, with its author's
[homes](../spec/09-homes.md) as relay hints, as `nevent` has, and to a page in a
[site](../kinds/site.md). Someone with nothing but an identity can only ask
the relays they know for its homes: is there a way to look it up that no one
runs, such as a hash table shared by relays?

### Media uploads

- Blossom, an endpoint of relays, or both; and files by hash in hex, as
  [Fetching](../kinds/site.md#fetching) fetches them, or by CID.
- Authorization: Blossom servers that take `auth` records
  ([Uploading](../kinds/media.md#uploading)). None does yet, and a key can be
  limited to uploads, but not to one site's files. Blossom's own takes a Nostr
  key's signature, which signers may offer
  ([12 §6.3](../spec/12-signers.md#63-the-nostr-key)), but it isn't post-quantum, and
  limited keys can't make it.
- A list of the servers someone uses.

### Names

A domain, or `alice@example.com`, that names an identity which names it back,
as NIP-05 did. It should work on static hosting. The same check could link
accounts elsewhere, such as a Nostr npub or a fediverse actor. If the name goes in
the profile, that has to be settled before release, as a new field is a new kind.

### Messages

- How a new device gets the identity's decapsulation keys, old and new
  ([11 §1](../spec/11-encryption.md#1-encryption-keys)). Until it does, it has
  none of the user's [Room](../kinds/room.md)s.
- **Read markers, typing, and settings all share**, such as how long messages
  last: kinds for rooms, and for what only the user's own devices should know, an
  `encrypted` field.
- **Channels as rooms?** [Channel message](../kinds/channel-message.md) pairs two
  programs in a way of its own. With a secret from the pairing, they could write
  room records.

### Communities

What Discord and Slack do: many channels, roles, thousands of people, and staff
who aren't always the owner. It would be kinds of its own, on what
[rooms](../kinds/room.md) use. A sketch:

- **A channel is a room's secret**: messages in it are the same room records, so
  relays can't tell a community from a group chat, nor who is in it. Who can
  read a channel is who has its secret.
- **What a community is** (its channels, roles, members and bans) can't be in
  records by nobody that any member could write: one of them could bury it in
  junk. It would be in a kind that is `unlisted` too, but signed by an
  identity made for the community, so relays refuse everyone else's. Staff
  hold limited keys of it ([03 §4.1](../spec/03-keys.md#41-limited-keys)), which
  the owner can revoke, and what they sign inside says who did what.
- **Members don't get a wrap for every change.** New secrets go out in one
  record that has them for each remaining member, or for each role.
- Open: how a ban takes effect in channels of thousands, how often secrets then
  change, invitations by link, whether staff's order of changes needs one
  relay's `meta.seq` ([01 §4.2](../spec/01-records.md#42-metaseq)), and what
  [Concord](https://github.com/concord-protocol/concord) has learned of each.

A community that trusts its relays is a space already
([10](../spec/10-spaces.md)).

### Syncing relays

What a relay stored since some time is a query, by `meta.seq`
([06 §10](../spec/06-queries.md#10-subscriptions)). It leaves out records
with readers and in spaces, and versions the relay no longer keeps. It also
can't show a relay that it lacks something older than the last `meta.seq` it
read. For that, two sets have to be compared, as
[NIP-77](https://github.com/nostr-protocol/nips/blob/master/77.md) does.

**Measured**: what one pull costs a relay, between two stores that share
10,000 records, 1,000 of them stored since the last pull. Each also has as many
of its own as the other lacks, as when both are live. KB are of queries and
answers, with answers over 1 KB compressed, and no headers. Run
`npm run measure:sync` in `ref/` for requests too.

| Missing from the relay | Feed by `meta.seq` | 16 buckets by hash | Ranges of time |
| --- | --- | --- | --- |
| Nothing | 1,000 ids, 46 KB | 0 ids, 0.9 KB | 0 ids, 1.0 KB |
| 1, since the last pull | 1,001 ids, 46 KB | 1,226 ids, 44 KB | 79 ids, 6.4 KB |
| 10, since the last pull | 1,010 ids, 47 KB | 7,521 ids, 264 KB | 550 ids, 27 KB |
| 100, since the last pull | 1,100 ids, 50 KB | 10,100 ids, 353 KB | 1,092 ids, 50 KB |
| 1, from before it | not found | 1,250 ids, 45 KB | 80 ids, 6.5 KB |
| 10, from before it | not found | 6,331 ids, 222 KB | 666 ids, 42 KB |
| 100, from before it | not found | 10,100 ids, 353 KB | 5,384 ids, 246 KB |

Buckets by hash are out: new records land in all of them, so with 100 missing
none match. Ranges differ only where something is missing. They took 3 rounds of
requests in every case where something was.

**The proposal** is one member more in a count
([06 §11](../spec/06-queries.md#11-counts)), `split`, and no new endpoint:

- The relay divides what the query matches by `updated`, which in a filter is a
  regular record's `published`, into at most that many ranges of about as many
  records. For each it answers where the range starts, its count and a fingerprint: the CID of
  the canonical form of an array of its ids, sorted.
- Whoever asked compares each with what they have in the same range. Where
  they differ, they ask for a split of that range, or, once it has 100 records or
  fewer, query for its ids. Then they fetch what they lack and publish it to
  themselves: key records first, then deletions, then the rest.
- Each request is a query of its own. The relay keeps nothing between them, and
  the one asking says nothing of what it has but which ranges it asks about.
- It takes any query a count takes, so one author, one kind, or all of it.
- It compares `"current"` versions. With `"all"`, two relays that keep
  different old versions would never match, but it does find versions that were
  overwritten.
- A record that the relay asking refuses, such as one it had deleted, would
  differ on every pull. It has to remember those, and count them as its own.

Open:

- **What it costs the relay answering.** The first split reads every id it
  matches. A sum of the ids' hashes could be kept in an index and wouldn't need
  that, but it's easier to forge than a hash of them all, and a forged one hides
  what's missing.
- **Backdated records.** `updated` is the author's to choose, so someone can
  spread records over old ranges, and each makes a relay list up to 100 ids.
- **Spaces and readers.** Records in spaces, and those with readers, still need
  someone who may read them.

### The URI scheme

`ankh:` isn't registered with IANA.

### Standard kinds

Definitions for what Nostr's common kinds do, with `kind-info` and their
problems fixed: reports; mutes; sets of custom emoji to pick
from ([Custom emoji](../kinds/media.md#custom-emoji)); and approvals for
moderation. And what other networks have that Nostr's common kinds don't:

- Polls: one that can't change once people vote, which a post quotes, and votes.
- Pinned posts, kept out of the profile.
- Who may comment on or quote a post, and comments its author hides.
- What others say of someone or something: labels, and that an account is who
  it says.
- That someone is live now.

Porting them also tests the schema and its limits.

## Try

- **Homes** ([09](../spec/09-homes.md)), with several relays and apps: how
  often a feed lacks what only its author's homes have, what delivering to the
  homes of those mentioned costs, and how much spam arrives that way.
- **A client**, against the relay behind a CDN. It shows whether feeds,
  counts for each post and key records are fast enough.
- **Signers**: a browser's, a Unix socket's, Android's and a remote one. Can
  they say a limited key's `allow` in words? The reference implementation has the
  methods every signer has, in a browser and over a Unix socket, but not
  `issue`, `revoke`, Nostr's, Android or channels.
- **Push notifications** ([14](../spec/14-push.md)), with Apple's and Google's
  real servers and every browser's: whether an extension opens a push, and
  fetches a record, in the time iOS gives it; whether Google keeps delivering
  promptly; whether each browser takes a key that the app made; and what
  registrations with subqueries cost a relay with many users.
- **Cheap phones**: proof of work, root signatures and encrypted files.
- **Channels** in the reference implementation: sealing and requests
  are done, but not session keys
  ([Encryption](../kinds/channel-message.md#encryption)), and the vectors have
  stand-in bytes for a message.
- **A conformance suite** that checks any relay over HTTP against
  [05 §5](../spec/05-relays.md#5-what-every-relay-supports), whose limits
  should then be tuned on real feeds.

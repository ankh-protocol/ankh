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
  ([01 §1](../spec/01-keys.md#1-the-identity)), so a later root of
  Falcon-512 (1,208) or ML-DSA-44 (1,761) would be invalid to older software,
  not unsupported. Slots hold identities and addresses, so their 512 would
  have to grow too, and maybe the 2,048 of URIs.

### Where the root lives

The root is meant to be offline
([01 §10](../spec/01-keys.md#10-managing-keys-non-normative)), yet a key's
`until` is suggested to be 90 days away
([01 §7](../spec/01-keys.md#7-changing-and-revoking-keys)), and only the root
renews it. If that is a chore, people will keep the seed on their phone. Work
out the whole of it: making an identity, adding a device, renewing its key,
changing the encryption key, and what to do after a theft. How long should
`until` be?

Key records don't say which device or app a key is for, so only the signer that
issued it knows. Another signer of the same identity needs that too, to revoke
the right one: perhaps a kind with an `encrypted` list of the keys' labels.

### Stolen keys

- **The derivation key** gives every app's secrets
  ([13 §3.5](../spec/13-signers.md#35-derive)) and the default Nostr key
  ([13 §6.3](../spec/13-signers.md#63-the-nostr-key)), and nothing replaces it.

### Kinds

- **The schema of definitions is final at release**
  ([03 §8.2](../spec/03-definitions.md#82-a-definition),
  [rationale](rationale.md#the-schema-of-definitions-is-final)), so go over
  every member and type of it until none is missing, wrong or unneeded.
- **Limits on images**, set from photos
  ([Media and emoji](../kinds/media.md)): try screenshots, artwork,
  comics and animations. A custom emoji has an avatar's, 128 KiB, and a post
  up to 32: try sets people use.

### Requests

- **Is `include` worth it?** ([08 §9](../spec/08-queries.md#9-includes))
  It saves round trips, and costs every relay a good deal of work, most of it
  in streams. Try a client with and without it, on slow networks, cold and
  warm, and against single requests that a CDN caches. If it isn't clearly
  faster, remove it, or only its part in streams.
- **Several identities at once?** A request authenticates one
  ([09 §7](../spec/09-authentication.md#7-relays)), so a service with many
  channels, each with its own, holds a subscription for each on every relay
  ([Channel message](../kinds/channel-message.md)). If a request
  could carry several `auth` records, and read as any of them, one would do.
  Which would then be challenged, limited, or taken as who publishes?
- **Does a repeated subquery count once?** Leaving out who and what is muted takes
  the same one up to three times ([Notifications](../kinds/feeds.md#notifications)),
  and each counts towards `maxSubqueries` and `maxSubqueryValues`
  ([10 §1.2](../spec/10-policy.md#12-limits)). So at the least limits, whoever mutes
  over 3,333 gets fewer left out.
- **Queries that read too much.** A relay may refuse only what's over a limit it
  lists ([10 §1.2](../spec/10-policy.md#12-limits)), but a subquery or a count
  within them can match millions of records, and neither can be cut short. The
  reference relay refuses those that read over 50,000, which nothing allows. A
  limit on records read means little to a client. Estimates would do for
  counts, but not for subqueries.
- **One order for the whole relay?** `meta.seq` only goes up, across all a
  relay stores ([02 §4.2](../spec/02-records.md#42-metaseq)). That's simple on
  one server. On many, each write waits for all to agree on a number. An order
  only among records of one kind, or with one value, would be easier to
  spread, but not enough to copy a relay by.

### Records

- **An expired version** at an address
  ([04 §4](../spec/04-versions.md#4-expiration)): does the one before come
  back? Stores that kept it and stores that dropped it must agree.
- **Spaces that move** lose what former members wrote, as relays judge
  records by the roles held when they arrive
  ([12 §6.1](../spec/12-spaces.md#61-publishing)).

## Missing

### Links to share

A link to a record or an identity, with its author's
[homes](../spec/11-homes.md) as relay hints, as `nevent` has, and to a page in a
[site](../kinds/site.md), which an [App](../kinds/app.md#opening-records) that is one
needs to open records. Someone with nothing but an identity can only ask
the relays they know for its homes: is there a way to look it up that no one
runs, such as a hash table shared by relays?

### Media uploads

- What takes uploads: Blossom, a server of Ankh's own that goes by CID, or
  relays. Reading needs none of them in particular
  ([File servers](../kinds/site.md#file-servers)).
- Authorization: Blossom servers that take `auth` records
  ([Uploading](../kinds/media.md#uploading)). None does yet, and a key can be
  limited to uploads, but not to one site's files. Blossom's own takes a Nostr
  key's signature, which signers may offer
  ([13 §6.3](../spec/13-signers.md#63-the-nostr-key)), but it isn't post-quantum, and
  limited keys can't make it.
- Where someone's files go, for the apps they use to upload to, and for readers
  to look in by `cid` when a `url` is dead. It could be in
  [homes](../spec/11-homes.md), which every relay that has the author's keys
  keeps. A site's `fileServers` say only how to read, so it needs more.

### Messages

- How a new device gets the identity's decapsulation keys, old and new
  ([06 §1](../spec/06-encryption.md#1-encryption-keys)). Until it does, it has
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
  hold limited keys of it ([01 §4.1](../spec/01-keys.md#41-limited-keys)), which
  the owner can revoke, and what they sign inside says who did what.
- **Members don't get a wrap for every change.** New secrets go out in one
  record that has them for each remaining member, or for each role.
- Open: how a ban takes effect in channels of thousands, how often secrets then
  change, invitations by link, whether staff's order of changes needs one
  relay's `meta.seq` ([02 §4.2](../spec/02-records.md#42-metaseq)), and what
  [Concord](https://github.com/concord-protocol/concord) has learned of each.

A community that trusts its relays is a space already
([12](../spec/12-spaces.md)).

### Comparing relays

What [07 §6](../spec/07-relays.md#6-syncing) leaves open:

- **Fingerprints from an index.** The first split of all a relay has reads every
  id, 2.4 s for a million records in the reference relay, which answers nothing
  else meanwhile. A sum that withstands forgery, such as
  [LtHash](https://eprint.iacr.org/2019/227), could be kept for each stretch of
  time and added up, for about 2 KB each. Is it worth another hash in the
  protocol?
- **Backdated records.** `updated` is the author's to choose, so someone can
  spread records over old ranges, and each makes a relay list a page of ids.
- **Slow links between phones**, such as Bluetooth, with a few hundred records:
  how many rounds does it take there, and how much?
- **Records with readers, and in spaces**, take someone who may read them. A
  relay can't ask another for all of them.

### The URI scheme

`ankh:` isn't registered with IANA.

### Standard kinds

Definitions for what Nostr's common kinds do, with their problems fixed: sets
of custom emoji to pick from ([Custom emoji](../kinds/media.md#custom-emoji));
and approvals and removals of single records, where a
[Standing](../kinds/standing.md) is of a person. And what other networks have that Nostr's common kinds don't:

- Articles: long texts in Markdown, which the documentation's examples call
  `article`.
- Lists of [App](../kinds/app.md)s, as a store or a friend would make, and of
  anything else with a URI.
- An app's name and description in several languages.
- That whoever holds an Android certificate is who publishes the app.
- Polls: one that can't change once people vote, which a post quotes, and votes.
- Pinned posts, kept out of the profile.
- Who may comment on or quote a post, and comments its author hides.
- What others say of someone or something: labels, public where a
  [Report](../kinds/report.md) isn't.
- A report of a private message that shows what was said. Messages are signed, so
  it could be proved, but no type holds a whole signed record that isn't sealed.
- That someone is live now.
- What people should know of a kind: what its fields mean, what replaced it, and
  what to show of its records in an app that doesn't know it.

Porting them also tests the schema and its limits.

## Try

- **Homes** ([11](../spec/11-homes.md)), with several relays and apps: how
  often a feed lacks what only its author's homes have, what delivering to the
  homes of those mentioned costs, and how much spam arrives that way.
- **Linked accounts** ([Account](../kinds/account.md)): which wallets show the
  text to sign as it is; how many fediverse servers let a browser read an actor;
  and a verifier that reads X and Instagram, if their sites let it.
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
  [07 §5](../spec/07-relays.md#5-what-every-relay-supports), whose limits
  should then be tuned on real feeds.

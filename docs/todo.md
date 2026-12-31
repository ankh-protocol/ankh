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
  not unsupported. Slots hold identities and addresses, so their 512 bytes would
  have to grow too, and maybe the 2,048 of URIs.

### Where the root lives

The root is meant to be offline
([01 §10](../spec/01-keys.md#10-the-seed)), yet a key's
`until` is suggested to be 90 days away
([01 §7](../spec/01-keys.md#7-changing-and-revoking-keys)), and only the root
renews it. If that is a chore, people will keep the seed on their phone. Work
out the whole of it: making an identity, adding a device, renewing its key,
changing the encryption key, and what to do after a theft. How long should
`until` be?

Key records don't say which device or app a key is for, so only the signer that
issued it knows. Another signer of the same identity needs that too, to revoke
the right one: perhaps a kind with an `encrypted` list of the keys' labels.

### Private keys of Falcon

`falcon-512-priv`, `0x132e`, isn't in
[multicodec's table](https://github.com/multiformats/multicodec/blob/master/table.csv)
yet ([05 §5.1](../spec/05-encoding.md#51-private-keys)). It's the first code free after
ML-KEM's private keys. If another is given, it changes here.

### Live channels

Chapter 15 is an experimental draft until these are settled:

- **The key exchange needs a cryptographer** ([15 §4](../spec/15-live.md#4-keys)), above all that a
  hello shown by someone else leads nowhere.
- **Coming back** after a lost connection is joining anew, as someone new, which makes
  everyone's keys new, and loses what was on its way. Should one be able to go on?
- **Nobody is in charge.** Whoever has the secret can join, fill the channel, or come and go to
  keep everyone making keys. Could whoever opened it have the relay throw someone out,
  without the relay learning who anyone is?
- **Broadcasts**, of one to hundreds or thousands, want something else: relays that pass on to relays, and
  a key that doesn't change with each who comes.
- **A format for calls**, so that two apps can be in one: who sends which sound and pictures, and
  how one asks for them. It needs nothing of the protocol.

### Stolen keys

- **The derivation key** gives every app's secrets
  ([12 §3.5](../spec/12-signers.md#35-derive)) and the default Nostr key
  ([12 §6.3](../spec/12-signers.md#63-the-nostr-key)), and nothing replaces it.
- **A relay that came late** undoes too much
  ([01 §8.1](../spec/01-keys.md#81-undoing-what-a-stolen-key-did)): what it copied after
  `since`, however old. Could it go by when another relay received it, such as one of the
  author's homes, without a thief being able to choose which?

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
  in streams. [Simulated](rationale.md#includes), a first load is faster with it. Try a
  real client, with quotes, on networks that lose packets, and against single
  requests that a CDN caches.
- **Several identities at once?** A request authenticates one
  ([09 §7](../spec/09-authentication.md#7-relays)), so a service with many
  connections, each with its own, holds a subscription for each on every relay
  ([Connection message](../kinds/connection-message.md)). If a request
  could carry several `auth` records, and read as any of them, one would do.
  Which would then be challenged, limited, or taken as who publishes?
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

## Missing

### Names on domains

An identity has no name that people can type, as `heidi@heidi.example` would be. A file on the
domain can say whose a name is, as NIP-05's does, and whoever reads it checks that the identity
says the same. What's open is which file: one of Ankh's own is simple, but nothing else reads it.
[`did:web`](https://w3c-ccg.github.io/did-method-web/) is a standard that others use, and could
say where someone's homes are, but its document can say much more, which clients would have to
ignore. Names also want a short way to be written in a link, for images
([Naming an image](../kinds/container-image.md#naming-an-image)) and for people.

### Finding someone's homes

A link names relays ([02 §5.3](../spec/02-records.md#53-links)), but someone with
nothing but an identity can only ask the relays they know for its homes. Is there a
way to look it up that no one runs, such as a hash table shared by relays?

### Files

- **Resuming uploads** ([14 §3](../spec/14-files.md#3-uploading)) is by a draft of
  the IETF's, which may still change. The reference relay doesn't have it.
- A limited key can be limited to uploads, but not to one site's files, for
  whatever builds a site and publishes it.
- **Large layers** of a [Container image](../kinds/container-image.md#pushing) are one file
  each, so they need a relay that takes them, and its information document is the only way to find out.
- Who pays: a relay may ask for a challenge
  ([10 §2](../spec/10-policy.md#2-challenges)), but its information document can't say what storage
  costs before that.

### Container images

- **Pulling by programs that run containers.** They speak only to registries. A small one
  on the user's own machine could look up the record and get the files from relays, so that
  `podman run` and compose files work with an image's name. Such a name can't hold an
  identity as it's written, as it has to be in lowercase.

### Private work

Container images and sites are public. A private one needs a record that
only some can read, whose files are encrypted ([06 §3](../spec/06-encryption.md#3-encrypted-files)).
Who they are changes, so it takes what [rooms](../kinds/room.md) or communities (below)
have: a secret that its members share, and a new one when someone leaves. A layer of an
image that is encrypted has another digest, so the record would have to say which file is
which.

### Messages

- How a new device gets the identity's decapsulation keys, old and new
  ([06 §1](../spec/06-encryption.md#1-encryption-keys)), other than by an `ankh-key:`
  that someone pastes ([01 §11](../spec/01-keys.md#11-a-signing-key-as-text)). Until it
  does, it has none of the user's [Room](../kinds/room.md)s.
- **Read markers, typing, and settings all share**, such as how long messages
  last: kinds for rooms, and for what only the user's own devices should know, an
  `encrypted` field.
- **Connections as rooms?** [Connection message](../kinds/connection-message.md) pairs two
  programs in a way of its own. With a secret from the pairing, they could write
  room records.

### Communities

What Discord and Slack do: many channels, roles, and people who come and go, from a
family to thousands. A [Room](../kinds/room.md) is for people who don't change, with
nobody in charge, and this is for the rest. It would be kinds of its own. A sketch:

- **A channel is read and written as a room is.** What's said in it are the same
  [Room record](../kinds/room-record.md)s and [Message](../kinds/message.md)s, so relays
  can't tell one from a group chat, nor who is in it. Only where the secret comes from
  differs, and whose messages count.
- **Its identity is its own**, whose root the founder keeps and seldom uses, so that a
  community can be handed on. The founder acts as themselves, in its highest role.
- **Members share a secret.** The key of a channel that all may read is made from it, and
  another has a secret of its own, sent to those whose roles let them in.
- **What only some may write is signed by a key they share**: what the community is (its
  channels, roles and bans), and channels for announcements. Readers ask only for what
  that key signed, so members can't bury it in junk. Who did what is signed inside.
- **What someone did counts by the powers they had then.** Each act of the staff (a
  channel made, a role given, a ban) names the latest acts its author had seen, and so all
  before those. Clients decide acts by their authors' ranks, the highest first. One counts if:
  - its author could do it, by the acts that count among those it had seen;
  - no act that counts, and that neither had seen the other of, put its author lower; and
  - none such raised whom it's about to its author's rank, or above.

  So what someone did stands when they lose a role, and nothing they date back to before it
  does. Of acts on one thing that hadn't seen each other, the one by the higher in rank
  stands. But of those on someone's rank, the one that leaves them lowest does, or
  whoever was put out could choose what to have seen, so that they weren't.
- **A ban** has every client leave someone out at once. Then the secrets change, and each
  member who remains fetches theirs, not everyone's. Each shares a key with the staff from
  when they join, under which new secrets go. With ML-KEM for each it would be some 2.2 kB a
  member, 22 MB for 10,000, and with such a key 64 bytes. ML-KEM is for when someone who
  has those keys is put out.
- **An invitation** is a link that works while nobody is there, and can be withdrawn.

Acts were tried in simulated communities, whose relays held things back, whose staff were
often offline, and where those put out worked together to undo it. None of what they
forged counted. Time cut into terms was tried too, each a list of the staff that
follows one other: of two that followed the same one, all done since in the other was lost, up
to 30% of what honest staff did.

To find out:

- **Whether acts hold with roles.** In what was simulated, each act gave one person a rank.
  Moving a role, or changing what it may do, does that to all who have it.
- **What a new member fetches.** All acts, for years, may be some megabytes. A summary
  signed by the community itself would do instead, but its root is seldom at hand, and one by
  anyone else is their word until the acts are checked.
- **A channel that only some may write in.** They sign with a key they share, which is
  revoked when one of them goes, so relays take no more from it
  ([01 §8](../spec/01-keys.md#8-what-relays-and-clients-do)). Is that enough, or does a reader
  have to notice what a dishonest relay took later?
- **What relays keep only for those who listen**, such as who is typing or in a call: a room
  record that isn't kept.
- **Members' key records**, at 12 KB each, fetched one at a time where the community is, so that
  no other relay learns who is in it.
- **Deleting a room record** without a `deleter`, whose key record is 12 KB: it could hold the
  hash of a secret, and whoever shows the secret deletes it.

### Comparing relays

What [07 §6](../spec/07-relays.md#6-syncing) leaves open:

- **Backdated records.** `updated` is the author's to choose, so someone can
  spread records over old ranges, and each makes a relay list a page of ids.
- **Slow links between phones**, such as Bluetooth, with a few hundred records:
  how many rounds does it take there, and how much?
- **Records with readers** take someone who may read them. A relay can't ask
  another for all of them.

### The URI scheme

`ankh:` isn't registered with IANA.

### Standard kinds

What other networks have that Nostr's common kinds don't:

- An app's name and description in several languages.
- That whoever holds an Android certificate is who publishes the app.
- A block of code, a list or a quote in a [Comment](../kinds/comment.md), which has only
  facets, though what it answers may be an article in Markdown.
- Who may comment on or quote a post, and comments its author hides.
- A report of a private message that shows what was said. Messages are signed, so
  it could be proved, but no type holds a whole signed record that isn't sealed.
- **What was left out of the first kinds** ([Few kinds at first](rationale.md#few-kinds-at-first)): events and answers to
  them, for everyone or for those in a [Room](../kinds/room.md); live streams and their chats; music, podcasts, books and
  reviews of them; ads, fundraisers and what a sale was; badges; a status; highlights; polls and votes; Git
  repositories, with their issues and pull requests.
- Places one follows, near or far, without telling relays exactly where.
- What people should know of a kind: what its fields mean, what replaced it, and
  what to show of its records in an app that doesn't know it.

Porting them also tests the schema and its limits.

## Try

- **Homes** ([11](../spec/11-homes.md)), with several relays and apps: how
  often a feed lacks what only its author's homes have, what delivering to the
  homes of those mentioned costs, and how much spam arrives that way.
- **Linked accounts** ([Linked account](../kinds/linked-account.md)): how many fediverse
  servers have fields on profiles, and let a browser read an actor; and what to do about
  sites that browsers can't read, such as X and Instagram.
- **Kind `26540` on Nostr** ([Linked account](../kinds/linked-account.md#nostr)): list it in
  Nostr's registry of kinds before a release, so nobody else takes it.
- **Ranking by a relay's own field** ([02 §4.8](../spec/02-records.md#48-a-relays-own)):
  a relay that has one, over many records. How often does a record come twice, or go
  missing, as scores change between pages? And do relays come to use the same names, so that an
  app can offer what's popular on any of them?
- **A client**, against the relay behind a CDN. It shows whether feeds,
  counts for each post and key records are fast enough.
- **Signers**: a browser's, a Unix socket's, Android's and a remote one. Can
  they say a limited key's `allow` in words? The reference implementation has the
  methods every signer has, in a browser, over a Unix socket and over a connection,
  but not `issue`, `revoke`, Nostr's or Android. The tools on Ankh's site are both
  sides of a remote one, for trying others against.
- **Push notifications** ([13](../spec/13-push.md)), with Apple's and Google's
  real servers and every browser's: whether an extension opens a push, and
  fetches a record, in the time iOS gives it; whether Google keeps delivering
  promptly; whether each browser takes a key that the app made; and what
  registrations with subqueries cost a relay with many users.
- **Live channels** ([15](../spec/15-live.md)), between people far apart, over phones' networks and with
  more than two: how voice does, and how a sender should go down to what gets through.
- **Cheap phones**: proof of work, root signatures and encrypted files.
- **HashWX** ([02 §7](../spec/02-records.md#7-proof-of-work)): whether someone other
  than its author can run it much faster on a graphics card, and how fast an iPhone
  app is, which may have to interpret it. If it fails, another algorithm can take its
  place ([Work names its algorithm](rationale.md#work-names-its-algorithm)).
- **Less work for those let in**: a relay's rules
  ([10 §1.1](../spec/10-policy.md#11-which-records-it-takes)) ask the same of everyone, as
  they see only the record. One could ask less of whoever has a
  [Standing](../kinds/standing.md), but clients would have to learn that before they do the work.
- **What every relay supports** ([07 §5](../spec/07-relays.md#5-what-every-relay-supports)): its
  limits should be tuned on real feeds.

# To do

Work that the draft still needs, roughly grouped. Each item says where the
spec stands today, if anywhere. The [open questions](rationale.md#open-questions)
in the rationale are smaller, narrower versions of some of these.

## Across the spec

### What's optional

Much of the draft is SHOULD or MAY, and every option is something a client
can't count on: it has to check, fall back, or do without, and features
nobody can rely on go unused.

- [x] Make what 05 describes the floor every relay supports, with the
  least each limit may be: every query operator and index mode, joins,
  full-text search, subscriptions, counts with HyperLogLog registers,
  authentication and spaces
  ([05 §7](../spec/05-relays.md#7-what-every-relay-supports),
  [rationale](rationale.md#a-high-floor)).
- [ ] **Before launch:** a conformance suite that runs against any relay over
  HTTP and checks everything 05 §7 requires, from the test vectors and the
  relay's tests.
- [ ] Tune the floors on limits in 05 §7 against real feeds and relays.
- [ ] Review what else is optional in every document and consider making it
  required: keeping old versions, compression, resuming subscriptions and
  exact counts among them. For each, decide whether it's needed for clients
  to work everywhere, whether it's cheap enough to require of every relay,
  and if it stays optional, how clients learn whether a relay supports it.

## Wire and transport

### HTTP transport

Relays speak HTTP: a base URL with fixed endpoints, queries with `GET`,
subscriptions as Server-Sent Events, CORS, and compressed JSON
([05 §1](../spec/05-relays.md#1-http),
[rationale](rationale.md#http-instead-of-websockets)).

- [x] **Publishing.** `POST /records`, answered with a status, an error code
  and members such as `overwrote` ([05 §2.1](../spec/05-relays.md#21-publishing-records)).
- [x] **Queries.** `GET /query?q=`, or `POST` for long ones, with cursors for
  paging ([05 §2.2](../spec/05-relays.md#22-queries)).
- [x] **One URL for each query**, its canonical form escaped one way, so
  every client shares cached answers; relays refuse other forms
  ([05 §2.2](../spec/05-relays.md#22-queries)).
- [x] **No paths for a record by id or an address.** Each is a query with
  one URL, cached for a long time ([05 §1.2](../spec/05-relays.md#12-endpoints)).
- [x] **Live subscriptions.** `/query` with `Accept: text/event-stream`
  answers with Server-Sent Events: the stored records, `live` where they end,
  then new ones, resuming with `Last-Event-ID`; no endpoint of their own, so
  nothing falls between a query and its stream
  ([05 §2.5](../spec/05-relays.md#25-subscriptions),
  [rationale](rationale.md#subscriptions-are-queries)).
- [ ] **`QUERY` in place of `POST`.** Relays may take queries with `QUERY`
  ([RFC 10008](https://www.rfc-editor.org/info/rfc10008)) and say so in their
  information document ([05 §2.2](../spec/05-relays.md#22-queries)). Once
  proxies and serverless platforms pass it and CDNs cache it, make it the way
  to send a query in a body, and `POST` the fallback.
- [x] **Compression.** `Content-Encoding` on responses, and on requests with
  the encodings a relay lists ([05 §1.3](../spec/05-relays.md#13-requests-and-responses)).
- [x] **Authentication.** A signed `auth` record in `Authorization`, naming
  the relay and good for ten minutes ([05 §4](../spec/05-relays.md#4-authentication)).
- [x] **CORS and caching** ([05 §1.4](../spec/05-relays.md#14-cors),
  [§1.5](../spec/05-relays.md#15-caching)).
- [x] **Measure compression** against the binary layout proposed in
  [#13](https://github.com/ankh-protocol/ankh/pull/13): pages of answers in
  brotli come within about 1.5% of binary compressed, but a small record on
  its own is 9 to 10% larger, 80 to 90 bytes
  ([rationale](rationale.md#json-over-http-compressed),
  `ref/scripts/measure-compression.ts`).
- [ ] **A shared dictionary** ([RFC 9842](https://www.rfc-editor.org/rfc/rfc9842))
  of common members and kinds. In zstd it brings a lone post from
  about 10% over binary to 3 to 6%, now that kinds are CIDs, and does nothing for pages; decide
  whether that's worth defining one.
- [ ] **Publishing several records at once**, for relays syncing with each
  other. HTTP/2 makes many requests cheap, so this may not be needed.
- [ ] **A sync endpoint**, for the purpose of
  [NIP-77](https://github.com/nostr-protocol/nips/blob/master/77.md): a client
  or another relay that holds a set of records finds which ones it and the relay
  each lack, for the same query, without sending them all. Not necessarily a
  copy of NIP-77's Negentropy messages: decide whether its rounds suit HTTP
  requests (each round a request, or a session), what it compares (ids, or
  addresses and versions, so a newer version shows as a difference), and whether a simpler feed of what a relay stored since a
  cursor covers relays syncing with each other.
- [ ] **The `QUERY` method**, once browsers and CDNs support it: a body, like
  `POST`, that can be cached, like `GET`.
- [ ] **Try it in a prototype relay** (below), behind a CDN, with web clients
  on other origins.

### Media uploads

Records point to files by URL, but there is no way yet to upload one, or to
find it again when its server is gone.

- [ ] **Where files go.** Blossom servers, which already name files by their
  SHA-256 hash as Ankh names records; an upload endpoint on relays, now that
  they speak HTTP; or both. Either way, authorized by Ankh records, not
  Blossom's kind 24242.
- [ ] **Authorization.** Probably a record like `auth`
  ([05 §4](../spec/05-relays.md#4-authentication)) naming the server, the
  action and the files' hashes, with scope fields so signers ask "Upload
  files to cdn.example.com?" ([08 §2.3](../spec/08-signers.md#23-sign)).
  This is [open question 3](rationale.md#open-questions).
- [x] **Media in records.** A media object, for what NIP-92's `imeta` tags
  say: the URL, the hash as a CID, the type, size and dimensions, alt
  text and a placeholder, so clients can check a file and find copies of it
  elsewhere ([09 §3](../spec/09-conventions.md#3-media)).
- [ ] **A user's servers**, as Blossom's kind 10063 lists them, so clients
  know where to upload and where else to look.
- [ ] **Mirroring, and finding a file by its hash** when the server in its
  URL is gone.
- [ ] **Limits, deletion, and encrypted media** for private messages.

### Push notifications

A subscription lasts only while its connection is open
([05 §2.5](../spec/05-relays.md#25-subscriptions)). Phones, and browsers
with the app closed, need relays to push instead.

- [ ] **Registering.** A client gives a relay a query, in the same language
  as a subscription's, and where to push: [Web
  Push](https://www.rfc-editor.org/rfc/rfc8030) with VAPID, APNs or FCM. The
  relay pushes when a new record matches. Registrations are authenticated
  ([05 §4](../spec/05-relays.md#4-authentication)), expire, and can be
  withdrawn.
- [ ] **What a push carries.** Web Push encrypts payloads with P-256
  ([RFC 8291](https://www.rfc-editor.org/rfc/rfc8291)), an elliptic curve,
  and allows about 4 KB. So a push carries a hint to fetch, such as a record
  id, or something sealed again with ML-KEM
  ([06 §3](../spec/06-encryption.md#3-sealing)), not the record itself.
- [ ] **Many relays.** A user's notifications come from many relays. Either
  the client registers with each and drops duplicates on the device, or a
  push service subscribes for the user. Decide which, and what such a service
  sees.
- [ ] **Privacy and abuse.** The relay learns the push endpoint and the
  query. Limit registrations per identity, and how often a relay pushes.
- [ ] **Spaces.** A registration matches records in a space only if its
  query names the space, as any query does
  ([05 §2.2](../spec/05-relays.md#22-queries)), and the relay checks that
  the identity can still read the space each time it pushes, not only when it
  registered.

### Channels

Programs that ask each other things through relays, such as an app and a
remote signer, use a channel: connection identities, `channel-message` records, one
envelope for requests, responses and notifications, sealing and session
keys, and pairing URIs ([10](../spec/10-channels.md)).

- [x] **One channel for every protocol**, rather than Nostr's separate kinds
  and encryption for NIP-46, NIP-47 and NIP-90, with remote signers as the
  first protocol ([08 §8](../spec/08-signers.md#8-remote-signers)). `channel-message`
  records are regular, with the recipient as the associated data.
- [ ] **More protocols**: wallets, as NIP-47 gives apps, and perhaps a push
  service that subscribes for the user (above).
- [ ] **Test vectors**: a pairing, its session keys, and a message each way,
  and the reference implementation to make them.

### Finding where people publish

Ankh has no answer yet to the problem Nostr's outbox model
([NIP-65](https://github.com/nostr-protocol/nips/blob/master/65.md)) tries
to solve: given an identity, which relays hold its records, and where do
replies and mentions of it go. The draft has only a `relays` kind ported
from 10002 ([04 §9](../spec/04-records.md#9-nostrs-kinds-and-tags)) and the
optional `relays` of a name ([07 §1](../spec/07-names.md#1-lookup)).

- [ ] **Decide how a reader finds an identity's records, and how records about
  someone reach them.** The outbox model failed in practice: finding a relay
  list needs a relay to ask first, so a few indexers became the directory;
  every client has to route queries itself and hold connections to hundreds
  of relays, so most give up and read from a few large ones; lists go stale
  and users don't keep them; and replies and mentions from strangers can't
  be found at all. Ideas raised so far, none settled: home relays with an
  identity's record of them stored by every relay; aggregator relays that
  gather a home feed for the client; delivering records to the homes of the
  identities they mention, like ActivityPub's inboxes. Decide first what
  the answer must protect (an author no relay can hide, any client working
  with any relay, small relays staying viable), since these pull apart.

### Proof of work

Records can carry work: a `nonce` member, and the leading zero bits of the
id ([04 §1.3](../spec/04-records.md#13-proof-of-work)), which relays ask for
by kind ([05 §5](../spec/05-relays.md#5-relay-information)) and can
filter on ([05 §2.2](../spec/05-relays.md#22-queries)).
What's left:

- [ ] **Cost on real phones.** The rationale's numbers are a laptop's
  ([rationale](rationale.md#proof-of-work-on-the-id)). Measure JavaScript and
  WASM SHA-256 on cheap Android phones and older iPhones, in a browser and
  in a web worker, and say what targets relays should ask of everyone.
- [ ] **Work on requests**: work on an authentication or a query rather
  than a record, so a relay can ask it of anonymous readers too. An auth
  record ([05 §4](../spec/05-relays.md#4-authentication)) already takes a
  `nonce`, but anonymous requests have none.
- [ ] **Work that rises with load.** Whether a relay can raise what it asks
  while it is flooded, and how clients learn the new number without
  being refused first.

### Paid and gated relays

Relays may refuse what they like (`blocked`, `restricted`, `rate-limited`;
[05 §1.6](../spec/05-relays.md#16-errors)), but there is no standard way for
one to say what it would take to be let in: payment, membership, an invite,
a captcha, proof of work. On Nostr, NIP-11's `limitation` and `fees` describe
paid relays loosely, and each paid relay has its own sign-up page.

- [ ] **Saying what a relay requires.** Relay information
  ([05 §5](../spec/05-relays.md#5-relay-information)) lists its gates, for
  reading and for writing, per kind where it differs: what each costs and for
  how long, and where to satisfy it. Clients show this before a user picks a
  relay.
- [ ] **Answering a gated request.** An error that says which gate applies
  and how to pass it, perhaps `402 Payment Required` with a code such as
  `payment-required` and a body naming the price and a payment endpoint, as
  `401` with `auth-required` does for authentication
  ([05 §4](../spec/05-relays.md#4-authentication)).
- [ ] **Paying.** Which methods to standardize (Lightning invoices, Cashu
  tokens sent with the request, [L402](https://docs.lightning.engineering/the-lightning-network/l402)
  macaroons, card checkout on a web page) and whether payment is per
  identity (a subscription bound to the authenticated identity), per request,
  or per record. A wallet over a channel ([10](../spec/10-channels.md)) could
  let clients pay without leaving the app.
- [ ] **Proving access afterwards.** Once paid, how the relay recognizes the
  user: membership tied to the authenticated identity, a token or receipt the
  client presents, or a record the relay publishes, such as a membership
  record a join could check.
- [ ] **Gates other than payment**: invites, captchas, proof of work (above),
  approval by a publication (see Moderation), and how a relay combines them
  ("pay, or be invited").
- [ ] **Privacy.** Payment and authentication link a user's identity to what
  they read; consider gates satisfied anonymously, such as blinded tokens
  (Cashu, Privacy Pass), so a reader can pay without the relay learning who
  they are.

## Queries

### One filter language

Queries now use MongoDB's filter syntax over the record's members and body
paths ([05 §2.2](../spec/05-relays.md#22-queries)), with Ankh's own subquery
operator for joins ([05 §2.3](../spec/05-relays.md#23-joins)).

- [x] Replace the filter syntax with one that can express much more: MongoDB's
  filter operators, not an extension next to the old filters.
- [x] For example, a relay should be able to answer "a home feed for this
  identity" without the client sending its whole follow list.
- [x] A subscription has exactly one filter.
- [x] Relays may limit queries by complexity
  ([05 §2.4](../spec/05-relays.md#24-what-relays-index)).
- [ ] Relays may limit queries by bandwidth over time.
- [x] Counts: `GET /count` with the same query, one URL each, of addresses
  so an edited record counts once, estimates marked `approximate`
  ([05 §2.6](../spec/05-relays.md#26-counts)).
- [x] HyperLogLog registers with counts, as in NIP-45, so clients merge counts
  from several relays ([05 §2.7](../spec/05-relays.md#27-merging-counts-across-relays)).
- [ ] Counts of distinct values, such as distinct authors of replies, which
  counting records doesn't give.
- [ ] Counts for a whole feed in one request. They'd save requests but rarely
  hit a cache; measure per-post counts over HTTP/2 in a prototype first.
- [x] Key records with a page, asked for with `keys`
  ([05 §3.1](../spec/05-relays.md#31-keys-with-a-page)).
- [ ] Other records with a page, such as the profiles of its authors or the
  posts its replies answer: perhaps an `include` of named filters, each with
  a `$page` operator that takes values from the page's records as a subquery
  takes them from the records it matches, `{"kind": "<profile>", "author":
  {"$in": {"$page": "author"}}}`. Needs limits, an order, and an answer to how
  it combines with joins and streams.
- [ ] Measure `keys` against a second request on real feeds: how often clients
  have the keys they need, and what the repeated key records cost caches.
- [ ] Aggregates: trending topics and other groupings. Probably a separate,
  optional endpoint with a few stages (`$match`, `$group` with counts,
  `$sort`, `$limit`), no live updates, and results marked as the relay's
  claim, as counts are.

### Search

`$text` searches every `text` path of a record together, with phrases and
excluded words ([05 §2.2](../spec/05-relays.md#22-queries)).

- [ ] **Searching one field**, such as titles only, perhaps MongoDB-style
  `{"$text": {"$search": "…", "$path": "body.title"}}`, if clients need it.
- [ ] **Language.** Stemming and splitting words depend on the language: a
  `$language` hint in the query, as MongoDB has, or a language each record
  declares, perhaps in its kind's definition, that relays use when they
  index it.

### Indexing

Relays index the envelope, and the body paths each kind's definition marks,
in the modes it names ([04 §5.4](../spec/04-records.md#54-indexes),
[05 §2.4](../spec/05-relays.md#24-what-relays-index)).

- [x] Index hints: a way to say which body fields should be indexed and how
  (exact values, ranges, full text, prefixes). In each record, in kind
  definitions, or requested by clients from a relay, as Firestore lets
  developers ask for an index. Whether a hint is a request or a contract.
  Kind definitions say it, once for every record of the kind, and `exact` is
  a contract while `text` and `prefix` are what relays SHOULD do.
- [x] What queries sort by: `published`, `updated`, `meta.score` with
  `$text`, and body paths a kind indexes `sort`
  ([04 §5.4](../spec/04-records.md#54-indexes)), on fields of one value.
- [ ] Compound indexes. Which queries a relay answers is up to it
  ([05 §2.4](../spec/05-relays.md#24-what-relays-index)). Decide whether
  kind definitions should name compound indexes as hints, as MongoDB
  and Firestore let developers do, and whether relays should advertise the
  ones they keep.
- [ ] More modes: geographic search for places, and perhaps others.
- [ ] Check the limits of 32 paths and 256 indexed values against real kinds
  while porting them.
- [x] Whether a field may hold one value or an array interchangeably, as in
  Elasticsearch, or kind definitions say which, as in Typesense. Kind
  definitions say which, and relays check it
  ([04 §5.3](../spec/04-records.md#53-types)).
- [x] Filtering by signature algorithm. Identities may sign with algorithms
  that some clients can't verify, and those clients should be able to ask for
  only the records they can. Relays answer it from the key records they hold
  to check signatures, and every relay must, by `accept`, below
  ([05 §2.2](../spec/05-relays.md#22-queries)).
- [x] Clients declare what they can check, in a query's `accept`: DID
  methods, types of root and signing key, and types of CID, with defaults
  fixed at what this version defines, unknown values and members ignored,
  and applied to joins, subscriptions and counts, the one way a query names
  forms: no `meta` paths for them, which had done it badly, with no defaults,
  no reach into joins and counts, and `$in` matching any one of a record's
  CIDs rather than all ([05 §2.2](../spec/05-relays.md#22-queries),
  [rationale](rationale.md#clients-say-what-they-can-check)).
- [x] Tell well-formed from supported: identities of other DID methods, CIDs
  of other codecs and hash functions, and keys of other types are values in
  bodies, and make a record unsupported, not invalid, only in its own id,
  kind, key, author, `prev` and space
  ([04 §2](../spec/04-records.md#2-validation),
  [rationale](rationale.md#unsupported-not-invalid)).
- [x] A limit on the size of what is sent, `maxBytes`, a member of the
  query rather than a condition on `meta.bytes` relays had to apply: it
  bounds records and the key records `keys` brings, not what subqueries read
  ([05 §2.2](../spec/05-relays.md#22-queries),
  [rationale](rationale.md#what-relays-know-goes-in-meta)).
- [ ] Sizes of single fields, such as a body's `content` or a record's
  `sig`, in queries. `maxBytes` and `meta.bytes` measure a whole record; a limit on one path
  would need an index of its own, or a check of every record against paths
  its kind may not index. Wait for a use that the whole record's size
  doesn't serve.
- [ ] Which `meta` fields relays commonly give (a language, a spam score,
  counts of replies and reactions), so that relays that give one name it and
  type it the same way. A registry of names, or conventions
  ([09](../spec/09-conventions.md)), as for body fields.

### Edit history and deletions

Relays may keep old versions and return them with `versions: "all"`
([04 §6.4](../spec/04-records.md#64-rules-for-storing-versions)), and say whether
they do in their relay information. That's the start of it.

- [ ] Spec how relays store and serve edit history as a first-class feature,
  beyond `versions: "all"` in queries. Ditto Relay already saves edit
  history and has a way to serve it; start from what it does.
- [ ] How deletions interact with history, in storage and in queries.
- [x] An address's current version is the one with the latest `updated`, and
  `prev`, optional, says what its author had seen, so a relay can answer
  `overwrote`; versions are taken without the ones before them, and deleting
  an address goes by `published`
  ([04 §6](../spec/04-records.md#6-addresses-and-versions),
  [rationale](rationale.md#the-latest-version-wins-and-says-what-it-overwrote)).
- [ ] **An expired current version brings back the one before it.** A store
  that deletes a current version once it expires
  ([04 §7](../spec/04-records.md#7-expiration)) makes the version before it
  current again, as it did when heads were counted. Decide whether an
  expired version should go on hiding the versions it replaced, as a
  deletion does, and how a store that has dropped it knows.
- [ ] **Measure how often `overwrote` comes up**, on profiles, relay lists
  and settings edited from several devices, and whether clients should take
  in what they overwrote on their own, field by field, or ask.

### Spaces

Spaces ([11](../spec/11-spaces.md)) are where records go that aren't public:
an owner's space record says what the space is, member records say who's in
it and with which role, and relays serve what's in a space only to those who
may read it, and hide that it exists from everyone else.

- [x] **Who can read a record**: the members of its space, or anyone if the
  space says so ([11 §6.2](../spec/11-spaces.md#62-reading)), in an envelope
  member, `space`, that relays which don't hold spaces refuse, as they
  refuse any member they don't know.
- [x] **Rules as records.** Members are ordinary records by the owner, so
  changing them changes who can read without republishing anything
  ([11 §3](../spec/11-spaces.md#3-members)).
- [x] **Queries respect it everywhere**: results, subqueries, counts and
  registers, and publishing's answers, with filters matching records in a
  space only when they name it ([05 §2.2](../spec/05-relays.md#22-queries)),
  and no shared caching of answers that depend on who asked
  ([11 §6.4](../spec/11-spaces.md#64-caching)).
- [x] **Who can write**: roles, and removals by moderators
  ([11 §3](../spec/11-spaces.md#3-members), [§4](../spec/11-spaces.md#4-removal)).
- [x] **What it protects and what it doesn't**
  ([11 §8](../spec/11-spaces.md#8-what-spaces-dont-protect)).
- [x] Relay information says whether a relay holds spaces: `space` among
  its `members` ([05 §5](../spec/05-relays.md#5-relay-information)).
- [x] **Apps.** A key limited to a space
  ([03 §1.1](../spec/03-keys.md#11-limited-keys)), and signers' permissions
  that name spaces ([08 §3](../spec/08-signers.md#3-permissions)).
- [ ] **Revocation.** A removed member reads on from any relay the change
  hasn't reached ([11 §6.5](../spec/11-spaces.md#65-when-membership-changes)).
  Decide whether that's enough, or whether the owner should also sign
  short-lived read credentials, as AT Protocol's authorities do, and who
  issues them.
- [ ] **Deniability.** Every record in a space is signed, so a leaked one
  proves who wrote it. AT Protocol proves space records to each reader with a
  MAC instead ([rationale](rationale.md#compared-with-at-protocols-spaces)).
  Decide whether spaces need that, and how, when relays, not authors, serve
  records.
- [ ] **Who manages members.** Only the owner signs member records, with any
  key it issues, limited to the space or not. Decide whether moderators
  should be able to add and remove members too, and how relays would check
  it.
- [ ] **Records by former members.** A relay judges a record in a space by
  the roles it holds when the record arrives
  ([11 §6.1](../spec/11-spaces.md#61-publishing)), so a space moved to a new
  relay leaves behind what former members wrote. Decide whether relays
  should judge by the role the author had at the record's time, from the
  versions of member records.
- [ ] **Rules beyond roles**: readers drawn from a query, such as the
  owner's follows, or a bot that decides who's in, as AT Protocol's managed
  spaces ask an app.
- [ ] **Final records.** A record marked final, whose relays refuse new
  versions and deletions, so a message in a community can't be rewritten or
  withdrawn after others have answered it.
- [ ] **Small conversations.** A space for each direct message or channel
  is heavy: a space record and member records before the first message.
  Decide whether they want something lighter, such as private kinds, whose
  definitions name a body field of readers
  ([rationale](rationale.md#spaces-are-records)).
- [ ] **Space types.** A space's `type` is a name anyone can use. Signers
  granting an app access to spaces by type would need one that can't
  collide.
- [ ] **Authentication by default.** Reading a space needs it, and
  authenticating links an identity to everything it fetches
  ([05 §4](../spec/05-relays.md#4-authentication)). Decide what clients do
  elsewhere: anonymous by default, and authenticated only where they must.
- [ ] **Encryption inside a space**, so its relays can't read it: MLS
  ([06 §4](../spec/06-encryption.md#4-groups)), and whether it scales to the
  spaces that need it.
- [ ] **Invitations**: the message or link that tells someone new where a
  hidden space lives ([11 §7](../spec/11-spaces.md#7-finding-spaces-non-normative)).
- [x] **Test vectors** for what relays answer when publishing into a space:
  `space-missing` to those who may not see it, `restricted`, and `forked`
  only to those who may read it (`publishing` in `queries.json`).

### Friends

Decentralized protocols mostly copy Twitter: everything is public, and a
follow is one-way and asks no one. Most people's social lives look more like
Facebook: friends, who both agree to it, and posts only they can see. Ankh
should make that as natural as posting in public, not a community bolted on.

- [ ] **Friendship.** A mutual relationship: a request, an acceptance, and
  either side ending it. Decide whether it's two records, one by each, which
  relays pair up, and how it relates to follows.
- [ ] **Audiences.** Who a post is for: public, friends, friends of friends,
  a list of the author's (close friends, family), or only some. Decide
  whether each audience is a space ([11](../spec/11-spaces.md)) whose
  members follow from friendship records, or whether relays check readers
  against friendships directly, as **rules beyond roles** under spaces asks.
  Friends of friends is a join over both people's friends; decide whether
  relays can afford it.
- [ ] **Permissions for friends.** What friends may do that others may not:
  reply, react, tag you, see your friends list, see parts of your profile,
  post to your profile. Per friend, per list, and per post, with defaults.
- [ ] **Changing an audience.** Unfriending someone takes away what they
  could read; posting to a list that changes later. Decide whether an
  audience is fixed when a post is published or follows the list as it is
  now, and what revocation (under spaces) means here.
- [ ] **Your friends on many relays.** Friends' posts live on their relays,
  which must know who your friends are to serve you. Decide where friendship
  records go and how a relay learns them.
- [ ] **Privacy of the graph.** A friends list can itself be private, and a
  relay that checks friendships sees it. Decide what relays learn, and
  whether friendship records are in a space of their own.

## Records and kinds

### Timestamps

- [x] Sort records by when they were first published, not when an edit was
  applied: `published` is carried by every version, and `updated` says when
  this one was made ([04 §1](../spec/04-records.md#1-format)).
- [x] Rename `created_at` to a single word. Timestamps are ISO 8601 strings in
  one fixed form ([01 §7](../spec/01-encoding.md#7-timestamps)).

### Follow lists

On Nostr, follow lists are often wiped by naive apps that publish a stale
copy, and their size limits how many people anyone can follow
([example](https://ditto.pub/nevent1qgsqvcu68pkfcyq5y9mz9n9u7sys33835rpnuglc6mtg7j4lv40c7ugqyq8mtc7r0rm7tl43r79efg25mgr73mtk63lrqxv05lt7c7mv0vfvuch68a0)).
Ankh already makes a follow one record per followed identity
([04 §9](../spec/04-records.md#9-nostrs-kinds-and-tags)), which fixes both.

- [x] Let relays use them for a home feed without the client fetching them
  all: joins ([05 §2.3](../spec/05-relays.md#23-joins)).
- [ ] Make sure the rest holds up: what it costs a client to fetch thousands
  of follows when each carries a Falcon signature, and how clients keep them
  in sync.

### Slots that hold addresses

- [x] A one-per-target record about an address (a reaction to an article)
  puts the address in its slot ([04 §5.2](../spec/04-records.md#52-definitions)).
  An `ankh:` address with a random slot is about 125 characters, now that its
  kind is a CID. Slots are up to 512 characters
  ([04 §1](../spec/04-records.md#1-format)), as AT Protocol allows for its
  space keys, which fits that.
- [ ] An address with a long slot still won't fit in another's slot, its
  escapes included. Decide whether that matters, or find a shorter way to
  name an address in a slot.

### Reports

- [x] Make reports one per target (the slot is the reported record or
  identity), so a moderator's report can be edited or withdrawn and
  moderation joins select `slot`, as for follows and approvals.

### Cleaner text posts

- [ ] Represent mentions, links and media in posts the way Bluesky does, with
  facets (ranges of the text annotated with what they are), instead of
  Nostr's inline URIs and media URLs in the content. Text is now the body's
  `content` field; options include Bluesky's byte ranges, a list of text and
  reference segments, or `ref:N` links in Markdown.

### Kind definitions

A kind is the CID of its definition, a schema relays check records against
and index by, which relays serve and take at `/kinds/<kind>`
([04 §5](../spec/04-records.md#5-kinds), [05 §6](../spec/05-relays.md#6-kinds),
[rationale](rationale.md#kinds-are-definitions-named-by-their-hash)).

- [x] Decide how custom kinds are named. Earlier drafts used a reversed
  domain and a name, `pub.ditto.theme`; a kind is now the CID of its
  definition, so no names need allocating.
- [x] A way for people to publish their own kind definitions, which relays
  enforce: `PUT /kinds/<kind>`, and documentation in `kind-info` records
  ([04 §10.2](../spec/04-records.md#102-kind-information)), as NostrHub
  publishes NIPs for Nostr today.
- [x] **A conventions page** ([09](../spec/09-conventions.md)): the field names kinds share (`content`,
  `mentions`, `reply`, `root`, `topics`, `title`…) and their types and
  indexes, so that queries across kinds, such as notifications, work.
- [ ] **Standard definitions** for the common kinds (posts, follows,
  reactions, reposts, articles, reports, relay lists), and who publishes
  them ([open question 4](rationale.md#open-questions)).
- [ ] **Audit the kind flags** (`storage`, `expires`, `maxLifetime`,
  `deletable`, `store`, `scope`;
  [04 §5.2](../spec/04-records.md#52-definitions)), and consider removing or
  merging some before they're set in stone. `editable` is gone: an
  addressable kind that can't be edited was close to a regular one, and
  only `def` records used it. Still open: whether `store: false` is just a
  short `expires`, and whether `deletable` belongs to the kind or to
  relays' policy.
- [ ] **Evolving the schema language.** A relay refuses a definition that uses
  a type or member it doesn't know, which the schema of definitions lists
  ([04 §5.5](../spec/04-records.md#55-checking-a-definition)), so adding one
  changes what relays accept. Decide how that happens: a version in
  definitions, or relays saying in their information document which
  schema they check.
- [x] **Patterns for strings**: I-Regexp, matched in linear time
  ([04 §5.3](../spec/04-records.md#53-types)).
- [ ] **A linear-time I-Regexp matcher for JavaScript**, published as a
  package: browsers' `RegExp` backtracks, so clients that check records
  they didn't get from a relay need one. The reference implementation's
  (`ref/src/iregexp.ts`) has no dependencies and could be it.
- [x] **A type for "a record or an address".** `reference`, which also took
  an identity, is gone: a field refers to records or to people. A reference
  to a record is an object of its `author`, `kind`, `id` and `slot`, with
  `relays` as hints ([04 §6.3](../spec/04-records.md#63-references-to-records)),
  and a deletion lists `ids` and `addresses` apart.
- [x] **Unions**, tagged and untagged, neither of which searches, and
  **objects, bodies and tagged unions that aren't closed** (`closed`
  `false`), so apps can add to a kind's records without a new kind
  ([04 §5.3](../spec/04-records.md#53-types),
  [rationale](rationale.md#unions-and-kinds-that-arent-closed)).
- [ ] **Which standard kinds aren't closed.** Profiles gather fields nobody
  planned, as Nostr's do; key records, deletions and `auth`, which relays
  act on, should stay closed. Decide before launch, as `closed` `false`
  gives a kind a new id.
- [ ] **Definitions as JSON Schema and TypeScript**: the reference
  implementation could write a definition out as JSON Schema, for editors
  and form builders, and as TypeScript types, one way only, with Ankh's
  types as `format`s and patterns noted as I-Regexps, so tools get what
  they can use without relays ever reading JSON Schema.
- [ ] **Rules the schema can't state**: "at least one of these fields" (a
  deletion's `ids` and `addresses`, which only its core rules say), and
  rules across fields. Decide whether to add any, keeping every check
  linear in the record's size.
- [ ] **Which `kind-info` to believe.** Anyone can publish one for any kind.
  Decide what clients should trust by default.
- [x] **Finding a definition by its kind.** `GET /kinds/<kind>` on any relay
  that has it, or `/ipfs/<kind>` on any IPFS gateway that does
  ([05 §6.1](../spec/05-relays.md#61-serving-definitions)).
- [x] **Relays sharing definitions**: a relay fetches a definition it lacks
  from other relays' `/kinds/`, as clients do, and checks it by hashing.
- [ ] **Definitions on IPFS**: who pins the standard definitions, so that any
  public gateway serves them.
- [ ] The cost of 59-character kinds in every record and address, and whether
  compression and a shared dictionary make it negligible.

### Porting existing kinds

- [ ] Write Ankh definitions for every kind in the official NIPs, and for the
  common custom kinds, as definitions with `kind-info`. Look at each closely and fix its inconsistencies and
  other problems on the way, rather than carrying them over.

## Keys, signers and encryption

### Identities and keys as DIDs

- [x] Write identities and every other key as `did:key`
  ([01 §5](../spec/01-encoding.md#5-keys-and-key-cids)), and addresses as
  `ankh:` URIs ([01 §8](../spec/01-encoding.md#8-uris)).
- [x] Write digests as multihashes, so they name their hash function
  ([01 §2](../spec/01-encoding.md#2-hashing)).
- [x] Write digests as CIDv1s in base58btc, `json` for objects and `raw`
  for other bytes, so Ankh has two encodings: base58btc for identifiers and
  base64url for payloads ([01 §3](../spec/01-encoding.md#3-binary-values)),
  since replaced by `raw` for every CID, and base32.
- [x] Call them CIDs rather than digests, and the type that holds one `cid`,
  since a digest reads as a SHA-256 in hex
  ([rationale](rationale.md#cids-not-digests)).
- [x] Make every CID `raw`, objects' too, the CID IPFS's own tools give the
  same bytes, rather than `json` for objects
  ([rationale](rationale.md#raw-not-json)).
- [x] Write CIDs in lowercase base32, as IPFS does, rather than base58btc,
  and keys as `did:key` writes them, base64url for SLH-DSA and the other
  post-quantum keys; name types of CID in `accept`,
  `raw/sha2-256`, as `root` and `alg` name types of key, rather than their
  prefixes in hex ([01 §2](../spec/01-encoding.md#2-hashing),
  [rationale](rationale.md#base32-for-cids-base64url-for-payloads)).
- [ ] Ask `did:key`'s editors to list Falcon (and FN-DSA, once FIPS 206 is out)
  and ML-KEM with the multibase `u`, as the draft does ML-DSA and SLH-DSA
  ([01 §5](../spec/01-encoding.md#5-keys-and-key-cids)).
- [ ] Ask multicodec's maintainers whether `/` may ever appear in a codec's
  or hash function's name, which types of CID use between them
  ([01 §2](../spec/01-encoding.md#2-hashing)).
- [ ] A multicodec code of Ankh's own for a binary form of records, if
  there is one, beside `raw`.
- [x] Name the author's root in a key record's `key`, apart from the
  `author`, so another DID method would change rules, not the format
  ([03 §1](../spec/03-keys.md#1-the-key-record)).
- [ ] **Other DID methods for identities**, such as `did:web` and `did:plc`.
  If admitted, the document names the root; key records are
  checked against the root it names now, and versions by an earlier root
  stop checking, so after a change of root the new root reissues the same
  signing keys at the same addresses and old records still check. Decide:
  whether to admit them at all; which methods; whether relays may refuse
  them; how a document names an Ankh root; how long a resolution is cached;
  and CORS for `did:web` in browsers
  ([rationale](rationale.md#identities-are-dids)). Records already carry
  them as values, and `ankh:` URIs already hold them, since DIDs have no `/`
  ([01 §8](../spec/01-encoding.md#8-uris)).
- [ ] A DID document for an identity built from its key records, listing its
  current signing keys and relays, for DID and Verifiable Credential tools.
  A view of the same `did:key`, never a second DID
  ([rationale](rationale.md#identities-are-dids)).
- [ ] **Links to share, with relay hints.** Relay hints appear only in
  references ([04 §6.3](../spec/04-records.md#63-references-to-records)), but
  a link pasted outside Ankh needs somewhere to look, as NIP-19's `nprofile`
  and `nevent` give. Decide its form, such as something added to an `ankh:`
  URI, and the URI of a regular record, which has none yet: `ankh:<id>`,
  `ankh:id:<id>`, or `ankh:<identity>/<id>`, which names whose relays to ask
  but looks like an address to people. It must not become a second form of
  the identity, record id or address on the wire.
- [ ] Secret keys and seeds: whether to give them a form people can copy, like
  `nsec`, or only the BIP-39 words ([02 §5](../spec/02-identity.md#5-managing-keys-non-normative)).

### Coming from Nostr

- [x] A Nostr event of kind `2026` naming the Ankh identity a Nostr key
  moved to, taken at face value unless a key names more than one
  ([02 §6](../spec/02-identity.md#6-coming-from-nostr),
  [rationale](rationale.md#coming-from-nostr-by-attestation)).
- [ ] **Before launch:** submit it as a NIP and add kind `2026` to the
  [registry of kinds](https://github.com/nostr-protocol/registry-of-kinds),
  so Nostr clients can offer it.
- [ ] A tool that signs one with a Nostr signer (NIP-07, NIP-46), and an
  import in clients that turns a kind `3` follow list into follows of the
  identities its keys moved to.
- [ ] Whether a profile lists the Nostr keys an identity was, for clients to
  show its history.

### Signing algorithm

Signing keys are round 3 Falcon-512 ([01 §4](../spec/01-encoding.md#4-algorithms),
[rationale](rationale.md#falcon-512-for-signing-keys)).

- [x] Launch with round 3 Falcon-512 rather than waiting for FIPS 206 or
  falling back to ML-DSA-44, whose signatures are 1,754 bytes larger.
- [ ] **Before launch:** get `falcon-512-pub` (`0x1230`) merged in
  [multicodec#419](https://github.com/multiformats/multicodec/pull/419). It
  is now permanent: records signed with it are checked for as long as they
  are read, so a code from the private-use range is a poor fallback.
- [ ] Once FIPS 206 is published, specify FN-DSA-512 as another type of
  signing key in [01 §4](../spec/01-encoding.md#4-algorithms) and §6,
  including how it takes the context string, with FN-DSA's multicodec code.
  Greg Bernstein, who added the ML-DSA and SLH-DSA codes, plans to add it
  then ([multicodec#394](https://github.com/multiformats/multicodec/pull/394)).
- [ ] Recommend Falcon signers that are constant-time, and say in 02 §5 that
  signing with a variable-time one can leak the signing key.

### Root key parameters

The root is SLH-DSA-SHA2-128s ([01 §4](../spec/01-encoding.md#4-algorithms)):
7,856-byte signatures, which make key records about 12 KB. It allows 2^64
signatures per key, though a root signs only key records, a few dozen in its
life.

- [ ] Before launch, consider switching the root to SLH-DSA with a smaller
  signature budget, which roughly halves the signature. The candidate is
  SHA-256 with n=16, h=24, d=2, h′=12, a=16, k=9, lg_w=4, m=22:

  | | SLH-DSA-SHA2-128s today | Candidate |
  | --- | --- | --- |
  | Signature | 7,856 B | 3,968 B |
  | Key record | about 12 KB | about 6.9 KB |
  | Signatures at 128-bit security | 2^64 | 2^24 (about 16 million) |
  | Signatures at 112-bit security | | about 2^27 (about 140 million) |
  | Create a root, JS on a laptop | 0.19 s | 1.4 s |
  | Sign a key record, JS on a laptop | 1.4 s | 4.2 s |
  | Verify a key record, JS on a laptop | 1.6 ms | 0.5 ms |

  2^24 is the limit NIST chose for its limited-signature SLH-DSA sets
  ([SP 800-230](https://csrc.nist.gov/pubs/sp/800/230/ipd), draft), but those
  use a single tree and take minutes to sign. This one has two layers, so it
  signs in seconds. It isn't a standardized parameter set: the analysis comes
  from [Fluhrer and Dang](https://eprint.iacr.org/2024/018) (their C-9 is the
  same shape with k=8 and a 2^20 budget) and
  [Kölbl and Philipoom](https://eprint.iacr.org/2022/1725). To weigh:
  - Signing is slow on weak phones: an estimated one to two minutes to create
    a root and sign its first key record in single-threaded JS on a very cheap
    Android phone. Web Workers, WASM and generating the root in the
    background bring that down.
  - `@noble/post-quantum` supports custom parameters internally but doesn't
    export them.
  - The budget holds only while roots sign key records with the user's
    approval, never automatically.
  - It isn't a standard parameter set, so it has no multicodec code, and
    would need one registered.
- [x] Identities carry their type: as `did:key`s, they hold a multicodec code
  ([02 §1](../spec/02-identity.md#1-the-identity)), so another type of root
  key can be added later without any identity changing form.
- [ ] Choose one parameter set before launch. Supporting several from the
  start is still not planned: every verifier would need them all.

### History signed by old keys

From Danny M's proposal in
[#16](https://github.com/ankh-protocol/ankh/pull/16).

- [x] Relays take what a key signed while it was in use, whenever it
  arrives, so moving relays, and relays copying each other, keep what old
  devices signed: a retired or expired key's records by their `updated`, a
  compromised key's only if the root endorsed them by id
  ([03 §5](../spec/03-keys.md#5-what-relays-and-clients-do),
  [rationale](rationale.md#revocation-and-endorsing-what-a-compromised-key-signed)).
- [ ] **A record of what each device published**, backed up apart from its
  key, for the root to endorse from after a compromise without trusting
  what relays hold. #16 sketches one: a journal of what the owner released,
  frozen whenever the root is next used, and kept encrypted on a relay
  that the device can only append to.
- [ ] **Endorsing many records at once.** A version of a key record holds about
  1,500 ids. #16 proposes a Merkle tree of the ids instead, with its root in
  the key record and proofs fetched from relays: any number in one version,
  but relays have to serve the proofs.
- [ ] **Whether an expired key's records should need endorsing too.** Taking
  them by their `updated` means a key stolen unnoticed keeps working after
  its `until`, as long as what it signs is dated before; `until` was meant
  to bound that.

### Encryption keys

There is an `encryption-key` kind with one ML-KEM key shared by all of an
identity's devices ([06 §2](../spec/06-encryption.md#2-encryption-keys)).

- [ ] Decide whether encryption keys should be issued and published the way
  signing keys are, by key records from the root.
- [ ] How a client chooses which of an identity's encryption keys to encrypt
  to, and how it encrypts data to itself.

### Direct messages and giftwraps

There is no way yet to send a private message
([06](../spec/06-encryption.md)). Nostr does it with NIP-17 direct messages
in NIP-59 giftwraps, and Concord (below) builds on the same giftwraps.

- [ ] Encrypting a payload to one or more ML-KEM keys: to the recipient's
  devices, and to the sender's own so they see what they sent. Sealing to
  one key is specified ([06 §3](../spec/06-encryption.md#3-sealing)), for
  remote signers; several recipients need one payload key sealed to each.
- [ ] Hiding the sender from relays, as giftwraps do. On Nostr a giftwrap is
  an ordinary record signed by a throwaway key. Here a throwaway identity costs
  an SLH-DSA root and a 12 KB key record per message, so that doesn't carry
  over as it is. Options: cheaper throwaway signers, unsigned records as a
  general feature, or not hiding the sender from the relay and relying on
  spaces (see Queries) to hide it from everyone else.
- [ ] Hiding the recipient from relays too
  ([#11](https://github.com/ankh-protocol/ankh/issues/11)). A relay has to
  know whom to deliver a message to, so options include delivering by a
  tag only the recipient can recognize, or recipients fetching everything
  addressed to a mailbox they share with others.
- [ ] Where messages fit in the record model: whether a wrapped message is a
  record with an address, and how edits and deletions of messages work.
- [ ] Whether messages are signed, so recipients can prove who wrote them, or
  deniable, as NIP-17's unsigned inner events are.
- [ ] Group messages: MLS ([06 §4](../spec/06-encryption.md#4-groups)), and
  how it relates to Concord.

### Signer interfaces

Signers have one interface: the same methods, permissions and errors in
browsers, over Unix sockets, on Android and through relays
([08](../spec/08-signers.md),
[rationale](rationale.md#one-interface-for-signers)).

- [x] One interface, the same everywhere, for signers in the browser, remote
  signers over relays, Android signers and UNIX signers, instead of the
  separate mess Nostr has.
- [x] Whether signers also hold the root key and can issue and revoke keys:
  they may, with `issue` and `revoke`, which always ask
  ([08 §2.5](../spec/08-signers.md#25-issue-and-revoke)).
- [x] Deriving secrets with HKDF, per client, from a derivation key every
  signer for an identity shares
  ([08 §2.4](../spec/08-signers.md#24-derive)).
- [ ] `encrypt` and `decrypt`, once private messages are specified
  ([08 §2.6](../spec/08-signers.md#26-encrypt-and-decrypt)).
- [ ] Scope fields for more kinds, as they're ported: whatever replaces
  NIP-98 HTTP auth and Blossom's tokens, and app data
  ([08 §2.3](../spec/08-signers.md#23-sign)).
- [x] **Keys for apps.** The root can limit a key with `allow`, filters one
  of which every record it signs must match, in the key record's slot so they
  never change ([03 §1.1](../spec/03-keys.md#11-limited-keys)); signers
  issue one with `issueLimited`
  ([08 §2.5](../spec/08-signers.md#25-issue-and-revoke)). From Danny M's
  [#20](https://github.com/ankh-protocol/ankh/pull/20).
- [ ] **What a limited key signed itself.** A filter can't say "deletions of
  what this key signed" or "edits of versions this key made", since a
  deletion can name records its verifier doesn't have, and a filter sees one
  record. Today an app's key that may edit an address may also replace what
  the user's other keys wrote there. Decide whether relays should check
  either against the targets they hold, and what a verifier without them
  does.
- [ ] **Keys limited to their own addresses.** Posts, comments and chat
  messages are addressable with random slots, so a key allowed to publish posts
  can replace any of the user's posts with a later version, and a filter on
  `prev` can't stop it, since `prev` is optional
  ([03 §1.1](../spec/03-keys.md#11-limited-keys)). Decide whether a limited
  key should only touch addresses it started, and how a verifier would know
  that.
- [ ] **Showing limits to people.** Signers have to put a key's filters in
  words before the user approves them ([08 §2.5](../spec/08-signers.md#25-issue-and-revoke)).
  Work out how in a real signer, and whether filters need a form that's
  easier to describe.
- [ ] Try the transports in real signers: Din's for the browser and Unix
  socket (as nostrd), an Android app, and a remote signer.

## Built on Ankh

### Concord

[Concord](https://github.com/concord-protocol/concord) builds encrypted,
Discord-style communities on Nostr, which it uses for identity and transport,
and is built on NIP-59 giftwraps.

- [ ] Work out what Concord needs to keep working on Ankh.
- [ ] Deletions: how Concord's use of them fits Ankh's.
- [ ] Giftwraps: how to represent them as regular records, or
  something better than NIP-59 built into the protocol from the start, or
  something Concord itself can rest on.
- [ ] Whether spaces (see Queries) cover part of this: messages only
  members can fetch ([11](../spec/11-spaces.md)), and messages relays won't
  let their authors edit or delete.

### Moderation

- [x] Let people run publications (fiefdoms) in their clients: allow lists and
  block lists of identities, records and so on. Joins do this with no feature
  of their own ([05 §2.3](../spec/05-relays.md#23-joins)).
- [ ] Define the kinds: a publication runs a bot that publishes `approval`
  records (one per approved identity, in the slot), and clients ask relays for
  only approved users with a join. Other options to weigh:
  - Relays acting as a gate themselves (a captcha, or something else), so
    each app doesn't have to run a bot that approves users.
  - Publications installing filtering modules on relays, probably for a fee.
- [x] Publications that restrict who can read or post, not just whom readers
  see: spaces ([11](../spec/11-spaces.md)), with moderators' removals.

## Implementations

- [x] A relay ([`relay/`](../relay/)): the HTTP API over the reference's
  rules, in SQLite, with a benchmark.
- [ ] Run it behind a CDN, with web clients on other origins, and measure what
  the items above wait on: per-post counts over HTTP/2, publishing several
  records at once, sync, and limits by bandwidth.
- [ ] A prototype client.

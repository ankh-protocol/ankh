# Coming from Nostr

The Rosetta Stone carried one decree in three scripts, and that is how
hieroglyphs were read again. This page does the same for Ankh: what you know
from Nostr, and what Ankh calls it, puts there or does instead, with links to
where the specification says more. Examples come in pairs, Nostr first and
Ankh second.

Most of Nostr carries over: signed JSON published to relays that don't need to
understand it, kinds that give records their meaning, and the meaning NIPs
give those kinds. What changes is the identity, which no longer has to die
with its key, and the wire, which is plain HTTP.

## Words

| Nostr | Ankh | |
| --- | --- | --- |
| event | record | Records can be edited and versioned, which events never were ([rationale](rationale.md#records-not-events)). |
| pubkey, npub | identity: a DID, `did:key:uoC…` | An SLH-DSA root key that only issues other keys ([02](../spec/02-identity.md)). One form everywhere, no bech32. |
| nsec | the root's seed | Kept offline if you can; devices hold signing keys of their own ([02 §5](../spec/02-identity.md#5-managing-keys-non-normative)). |
| the key that signs | a signing key, issued in a key record | One per device or app, revocable ([03](../spec/03-keys.md)). |
| kind number | kind: the CID of a definition | Anyone can define one; relays check records against it ([04 §5](../spec/04-records.md#5-kinds)). |
| NIP | definition, and `kind-info` | The definition is what relays check; `kind-info` is the documentation, which anyone can publish and edit ([04 §10.2](../spec/04-records.md#102-kind-information)). |
| `tags` and `content` | `body` | One JSON object, with named fields ([04 §1.1](../spec/04-records.md#11-the-body)). |
| `d` tag | `slot` | Which instance of an addressable kind. |
| replaceable, addressable event | addressable record | Lives at an address; new versions replace it ([04 §6](../spec/04-records.md#6-addresses-and-versions)). |
| `a` tag coordinate, `naddr` | address, an `ankh:` URI | `ankh:<identity>/<kind>/<slot>` ([01 §8](../spec/01-encoding.md#8-uris)). |
| NIP-29 group | space | Records only its members can read, on any relays that hold it ([11](../spec/11-spaces.md)). |
| event id, `note`, `nevent` | record id | `bafkrei` and 52 more base32 characters, a CID of the SHA-256 of its canonical JSON ([01 §2](../spec/01-encoding.md#2-hashing)). |
| WebSocket relay | HTTP relay | A base URL with fixed endpoints ([05](../spec/05-relays.md)). |
| filter | query | A filter syntax modeled on MongoDB's, with joins ([05 §2.2](../spec/05-relays.md#22-queries)). |
| subscription | subscription | A query kept open, over Server-Sent Events ([05 §2.5](../spec/05-relays.md#25-subscriptions)). |
| signer, bunker | signer | One interface on every transport ([08](../spec/08-signers.md)). |

## An event and a record

A reply with a hashtag and a mention:

<div class="rosetta">

```json
{
  "id": "4376c65d…",
  "pubkey": "6e468422…",
  "created_at": 1796596400,
  "kind": 1,
  "tags": [
    ["e", "5c83da77…", "", "root"],
    ["e", "f9cbb1e0…", "", "reply"],
    ["p", "1bc70a01…"],
    ["t", "quantum"]
  ],
  "content": "Bigger signatures. Worth it.",
  "sig": "908a15e4…"
}
```

```json
{
  "id": "bafkreibbb2…e4",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "kind": "<post>",
  "published": "2026-12-06T22:33:20.123Z",
  "updated": "2026-12-06T22:33:20.123Z",
  "slot": "p6yqcueapkm3x",
  "body": {
    "content": "Bigger signatures. Worth it.",
    "root": { "author": "did:key:uoCQVf6g…tppw", "kind": "<post>", "slot": "nhtbebcwhozq4", "id": "bafkreic7d2…5e" },
    "reply": { "author": "did:key:uoCQ1CJy…dKsw", "kind": "<post>", "slot": "yhyykxfpcx3d7", "id": "bafkreia6fz…3a", "relays": ["https://relay.example.com"] },
    "mentions": ["did:key:uoCQ1CJy…dKsw"],
    "topics": ["quantum"]
  },
  "sig": "…666 bytes…"
}
```

</div>

Member by member ([04 §1](../spec/04-records.md#1-format)):

| Nostr | Ankh | Why |
| --- | --- | --- |
| `id`: SHA-256 of `[0, pubkey, created_at, kind, tags, content]`, in hex | `id`: the CID of the record's canonical JSON ([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785)) without `id` and `sig` | Records have optional members and a free-form body, so they're hashed as JSON, not as a fixed array |
| `pubkey` | `author`, the identity, and `key`, the CID of the signing key | The identity outlives the keys that sign for it |
| `created_at`, Unix seconds | `published`, an ISO 8601 timestamp with milliseconds, and `updated` on addressable records | A quick reply no longer ties its parent, and an edit keeps its place in feeds ([01 §7](../spec/01-encoding.md#7-timestamps)) |
| `kind`, a number | `kind`, a CID | `<post>` in examples stands for its 59 characters |
| `tags`, `content` | `body` | Fields with names, which relays can query by path |
| `d` tag | `slot` | A member relays don't have to dig out of `tags`. Posts have one too, a random string, so they can be edited |
| `expiration` tag (NIP-40) | `expires` | Relays enforce it; it's signed, so no one can keep an ephemeral record ([04 §7](../spec/04-records.md#7-expiration)) |
| | `prev` | The versions an edit replaces, so a relay can say what an edit overwrote without having seen it |
| `nonce` tag (NIP-13) | `nonce` | Work is the id's leading zero bits, as in NIP-13, with no committed target ([04 §1.3](../spec/04-records.md#13-proof-of-work)) |
| `sig`, Schnorr, 64 bytes in hex | `sig`, Falcon-512, 666 bytes in base64url | Post-quantum. A short post is about 1.3 KB, against Nostr's 0.5 KB |

A record may hold no member but these: everything a kind adds goes in the
body ([rationale](rationale.md#a-closed-envelope)).

## Tags become fields

A NIP's tags become body fields named for what they mean, and each kind's
definition says which fields it has
([04 §9](../spec/04-records.md#9-nostrs-kinds-and-tags),
[09 §2](../spec/09-conventions.md#2-common-fields)):

| Nostr tag | Ankh field | Type |
| --- | --- | --- |
| `p` | `mentions` | array of identities |
| `t` | `topics` | array of strings, lowercase, no `#` |
| `e` with `root` | `root` | reference: the record's `author`, `kind` and `id`, its `slot` if it has one, and `relays` |
| `e` with `reply` | `reply` | reference |
| `q` | `quote` | reference |
| `a` | an address, in a slot | `ankh:` URI |
| `content-warning` (NIP-36) | `contentWarning` | string |
| `title`, `summary` | `title`, `summary` | string |
| `imeta` (NIP-92) | `media`, an array of objects with `url`, `type`, `hash`, `width`, `alt`… | media ([09 §3](../spec/09-conventions.md#3-media)) |
| `L`, `l` language labels | `language` | a BCP 47 tag |
| relay hints in tags | `relays` in a reference, and nowhere else | Hints only: they go stale once signed, and clients look up where an identity publishes first |

A reference always names the version its author saw in `id`, and the
address with `slot` when there is one, so that a post can't be edited into
something else after people have answered it
([04 §6.3](../spec/04-records.md#63-references-to-records)). A field refers
to people or to records, never either, so a report of a post and a report of
a person are two kinds.

Values have one form everywhere: an identity is its DID in `author`, in a
body and in a query alike, so values from one record compare equal to the
same values in another with no conversion, which is what joins rely on.

## Kinds

Ankh's kinds have names for people and code, but are named on the wire by the
hash of their definition, so they need no registry and never collide
([rationale](rationale.md#kinds-are-definitions-named-by-their-hash)). The
ones in common use map like this
([04 §9](../spec/04-records.md#9-nostrs-kinds-and-tags)):

| Nostr | Ankh kind | Storage, slot |
| --- | --- | --- |
| `0` profile | `profile` ([04 §10.1](../spec/04-records.md#101-profiles)) | addressable, `""` |
| `1` note | `post` | addressable, a random slot |
| `3` follow list | `follow`, one record per followed identity | addressable, the identity followed |
| `5` deletion | `deletion` ([04 §8](../spec/04-records.md#8-deletion)) | regular |
| `6`, `16` repost | `repost` | addressable, the record reposted |
| `7` reaction | `reaction` | addressable, the record reacted to |
| `14` chat message | `chat` | addressable, a random slot |
| `1111` comment | `comment` | addressable, a random slot |
| `1984` report | `report` | addressable, the record or identity reported |
| `10002` relay list | `relays` | addressable, `""` |
| `22242` relay auth | `auth` ([05 §4](../spec/05-relays.md#4-authentication)) | regular |
| `24133` remote signing, `23194` and `23195` wallet requests and responses | `channel-message`, for every protocol of requests and responses ([10 §2](../spec/10-channels.md#2-the-channel-message-kind)) | regular |
| `30023` long-form article | `article` | addressable, its `d` tag |

A Nostr relay can't check a kind it doesn't know, and guesses which tags to
index. An Ankh relay refuses a record until it has the definition of its
kind, then checks every record against it, and indexes the fields it marks
`exact`, `text` or `prefix` ([04 §5.4](../spec/04-records.md#54-indexes)). A
client that publishes a kind a relay hasn't seen puts its definition at
`/kinds/<kind>` first, when the relay answers `kind-missing`, and anyone
fetches a kind's definition from the same URL
([05 §6](../spec/05-relays.md#6-kinds)).

A kind never changes, since it is the hash of what it says. A NIP that
changes over time becomes a series of kinds, and `kind-info` records say
which replaces which.

## Storage

Nostr chooses how an event is stored by the range its kind number falls in.
Ankh's kind definitions say it, and a record shows which it is: an
addressable record has `slot` and `updated`, a regular one neither
([rationale](rationale.md#regular-and-addressable-records)).

| Nostr | Kinds | Ankh |
| --- | --- | --- |
| regular | `1`–`9999` and others | `addressable` with a random slot for posts, comments and messages, so they can be edited; `regular`, named by its id and never changing, only where that matters, as for deletions |
| replaceable | `0`, `3`, `10000`–`19999` | `addressable`, with a slot that is always `""` |
| addressable (parameterized replaceable) | `30000`–`39999` | `addressable`, with a slot the definition describes |
| ephemeral | `20000`–`29999` | `store: false` in the definition, so relays only pass records on to subscribers; or a short `expires` |

### Last write wins, and says so

On Nostr, a client that publishes a replaceable event before it has seen the
latest overwrites it, which is how people lose their follow lists. In Ankh a
follow list is one record per followed identity, each at its own address, so
following someone touches nothing else.

Where one address is still edited from several places, as a profile is, the
version with the latest `updated` wins, as on Nostr, but a new version names
the ones it replaces in `prev`, and when it replaced one it didn't name, the
relay answers `overwrote`, naming it
([05 §2.1](../spec/05-relays.md#21-publishing-records)). The client can
fetch that version and publish one that takes in both, or leave it. A client
that doesn't care what's there leaves `prev` out. Old versions are ordinary
records, so a relay that keeps them has edit history.

<div class="rosetta">

```json
{
  "kind": 3,
  "tags": [
    ["p", "1bc70a01…"],
    ["p", "6e468422…"],
    ["p", "82341f88…"]
  ],
  "content": "",
  …
}
```

```json
{
  "kind": "<follow>",
  "slot": "did:key:uoCQ1CJy…dKsw",
  "published": "2026-12-06T22:33:20.123Z",
  "updated": "2026-12-06T22:33:20.123Z",
  "body": {},
  …
}
```

</div>

Unfollowing is a deletion of that one address. Reactions and reposts work the
same way, with the slot naming the record, so nobody can react to one post
twice.

### Deletion

NIP-09's kind `5` becomes the core kind `deletion`, which relays act on
([04 §8](../spec/04-records.md#8-deletion)). Its body names regular records
in `ids` and addressable records in `addresses`, which deletes every version
there. A deletion can't name another author's records, nor key records, which
others need to check what was signed. Kind definitions aren't records, so
there is nothing of theirs to delete.

## Talking to relays

An Ankh relay is a base URL, and speaks HTTP and nothing else
([rationale](rationale.md#http-instead-of-websockets)). Publishing is a
`POST`, a query a `GET` that browsers and CDNs can cache, and a subscription
the same query asked for as a stream, a response that doesn't end:

<div class="rosetta">

```
→ ["EVENT", {"id": "4376c65d…", …}]
← ["OK", "4376c65d…", true, ""]

→ ["REQ", "s1", {"kinds": [1],
                 "#t": ["quantum"]}]
← ["EVENT", "s1", {…}]
← ["EOSE", "s1"]
← ["EVENT", "s1", {…}]
→ ["CLOSE", "s1"]
```

```
→ POST /records {"id": "bafkreibbb2…e4", …}
← 201 Created   {"id": "bafkreibbb2…e4"}

→ GET /query?q={"where":
      {"body.topics":"quantum",
       "kind":"<post>"}}
  Accept: text/event-stream
← event: record  {…}
← event: live    {}
← event: record  {…}
  the client closes the response
```

</div>

| Nostr | Ankh |
| --- | --- |
| `["EVENT", event]` | `POST /records` ([05 §2.1](../spec/05-relays.md#21-publishing-records)) |
| `["OK", id, true, ""]` | `201 Created`, or `200` with `duplicate` if the relay had it already |
| `["OK", id, false, "blocked: …"]` | An HTTP status, and a JSON body whose `error` is a code such as `blocked` or `rate-limited` ([05 §1.6](../spec/05-relays.md#16-errors)) |
| `["REQ", id, filter]`, then `["CLOSE", id]` once stored events arrive | `GET /query?q=<query>`, answered with records and a cursor for the next page ([05 §2.2](../spec/05-relays.md#22-queries)) |
| `["REQ", id, filter]`, kept open | `GET /query?q=<query>` with `Accept: text/event-stream`, answered with Server-Sent Events ([05 §2.5](../spec/05-relays.md#25-subscriptions)) |
| `["EVENT", id, event]` | `event: record` |
| `["EOSE", id]` | `event: live` |
| `["CLOSE", id]` | The client closes the response |
| `["CLOSED", id, reason]` | `event: closed`, with an error |
| `["NOTICE", message]` | Nothing: every error answers the request it belongs to |
| `["COUNT", …]` (NIP-45), with `hll` | `GET /count?q=<query>`, with `hll` registers that merge across relays ([05 §2.6](../spec/05-relays.md#26-counts)) |
| `["AUTH", challenge]` (NIP-42), NIP-98 HTTP auth | `Authorization: Ankh <auth record>` on any request, signed once every few minutes ([05 §4](../spec/05-relays.md#4-authentication)) |
| NIP-11 information document, by `Accept` header | `GET /info` ([05 §5](../spec/05-relays.md#5-relay-information)) |
| Reconnect and send `since` | `Last-Event-ID`, which `EventSource` sends by itself |
| Relays take an event whatever they lack | `409` with `missing`, `key-missing` or `kind-missing` when the relay lacks the versions an edit replaces, the key record or the kind's definition, naming what to publish first |

Requests and answers are compressed (`zstd`, `br` or `gzip`), and relays
allow requests from any origin, so web clients talk to them directly
([05 §1](../spec/05-relays.md#1-http)).

### Filters and queries

A query is a JSON object whose `where` is a filter modeled on MongoDB's, over
the record's members and dotted paths into its body. It goes in the URL in
one canonical form, so every client asking the same question shares one
cached answer ([05 §2.2](../spec/05-relays.md#22-queries)).

<div class="rosetta">

```json
["REQ", "feed", {
  "kinds": [1],
  "authors": ["6e468422…", "1bc70a01…"],
  "#t": ["quantum"],
  "since": 1796083200,
  "limit": 20
}]
```

```json
{
  "where": {
    "kind": "<post>",
    "author": { "$in": [
      "did:key:uoCQVf6g…tppw",
      "did:key:uoCQ1CJy…dKsw"
    ] },
    "body.topics": "quantum",
    "published": {
      "$gte": "2026-12-01T00:00:00.000Z"
    }
  },
  "limit": 20
}
```

</div>

| Nostr filter | Ankh `where` |
| --- | --- |
| `ids` | `"id": {"$in": [...]}`, with `"versions": "all"` for one version of an addressable record |
| `authors` | `"author": {"$in": [...]}` |
| `kinds` | `"kind": {"$in": [...]}` |
| `#t`, `#p`, `#e`… | the body path the kind indexes: `"body.topics"`, `"body.mentions"`, `"body.reply"`… |
| `#d` | `"slot"` |
| `since`, `until` | `"published": {"$gte": …, "$lte": …}` |
| `limit` | `limit`, beside `where` |
| whole events, always | whole records by default; `fields`, beside `where`, sends only some paths or all but some (`sig`, from a relay the client trusts), with `meta` values attached |
| `search` (NIP-50) | `"$text"`, with `"quoted phrases"` and `-excluded` words, and `"sort": {"meta.score": -1}` for the best matches first |
| search extensions (`language:en`, `pow:20`) | conditions on what the relay knows, under `meta`: `"meta.lang": "en"`, `"meta.work": {"$gte": 20}`, on relays that give them |
| NIP-13 difficulty in a filter | `"meta.work": {"$gte": …}` |
| no way to refuse large events | `"meta.bytes": {"$lte": …}`, and a query's `accept` for the algorithms, hash functions and DID methods a client can check |
| several filters, ORed | `"$or": [...]` |
| paging back with `until` | the `next` cursor, sent back as `after` |
| no way to say "both tags", "not these", "a range" | `$all`, `$nin`, `$ne`, `$not`, `$gt`, `$lt`, `$exists`, `$elemMatch`, and `$prefix` for autocomplete |

The newest come first by default, as on Nostr. A relay may refuse any query
with `unsupported`, saying why, and may send a short page with a cursor
rather than read on ([05 §2.4](../spec/05-relays.md#24-what-relays-index)).

### Joins

A home feed on Nostr means fetching the follow list and sending back every
key in it. In Ankh the query says "authors my follows name" itself, with a
subquery in `$in` or `$nin` ([05 §2.3](../spec/05-relays.md#23-joins)):

```json
{ "kind": "<post>",
  "author": {
    "$in":  { "$from": { "kind": "<follow>", "author": "did:key:uoCQVf6g…tppw" }, "$select": "slot" },
    "$nin": { "$from": { "kind": "<mute>",   "author": "did:key:uoCQVf6g…tppw" }, "$select": "slot" } } }
```

## Keys and identity

On Nostr the key that signs is the identity, so when the key is stolen, or
its algorithm broken, the account is gone. An Ankh identity is a root key
that signs nothing but **key records**, which issue the keys that sign
everything else ([02](../spec/02-identity.md), [03](../spec/03-keys.md)).

| Nostr | Ankh |
| --- | --- |
| One secp256k1 key, forever | An SLH-DSA root, which rests on SHA-256 alone, and Falcon signing keys it issues and revokes |
| A leaked nsec ends the account | Revoke the leaked key as `compromised`; the root endorses, by id, the records that were really yours ([03 §5](../spec/03-keys.md#5-what-relays-and-clients-do)) |
| The same nsec on every device | A key per device, each revoked on its own |
| NIP-26 delegation | Key records ([03 §1](../spec/03-keys.md#1-the-key-record)), and limited keys whose `allow` filters say what an app may sign ([03 §1.1](../spec/03-keys.md#11-limited-keys)) |
| Verify with the `pubkey` in the event | Fetch the key record the record's `key` names, once, and cache it ([05 §3](../spec/05-relays.md#3-keys)), or have it sent with the page, with `keys` ([05 §3.1](../spec/05-relays.md#31-keys-with-a-page)) |
| An npub you've had for years | An identity of its own, which the npub names in a kind `2026` event on Nostr, so clients carry its follows over ([02 §6](../spec/02-identity.md#6-coming-from-nostr)) |
| NIP-05, `nip05` in the profile | Names: `/.well-known/ankh.json`, and `nameAddress` in the profile ([07](../spec/07-names.md)) |

### Signers

Nostr has a signer interface for each place a signer lives. Ankh has one set
of methods, permissions and errors, carried by four transports
([08](../spec/08-signers.md)):

| Nostr | Ankh |
| --- | --- |
| NIP-07, `window.nostr` | `window.ankh` ([08 §5](../spec/08-signers.md#5-browsers)) |
| NIP-46, `bunker://` and `nostrconnect://` | `ankh+signer:` and `ankh+connect:?protocol=signer` ([08 §8](../spec/08-signers.md#8-remote-signers)), over a channel |
| NIP-55, Android | Android intents and a content provider ([08 §7](../spec/08-signers.md#7-android)) |
| NIP-5F, Unix sockets | Unix sockets ([08 §6](../spec/08-signers.md#6-unix-sockets)) |
| `getPublicKey()`, the signer's current account | No current account: `connect()` gives the client an identity, and every call names one |
| `signEvent`, `sign_event`, `SIGN_EVENT` | `sign` |
| `nip04.encrypt`, `nip44.encrypt` | `encrypt` and `decrypt`, once private messages are specified |

## Encryption

NIP-04 and NIP-44 agree on keys over secp256k1, so whatever was recorded can
be read once the curve falls. Ankh encrypts with ML-KEM-768, to an
`encryption-key` record that can change as often as its owner likes
([06](../spec/06-encryption.md)).

| Nostr | Ankh |
| --- | --- |
| NIP-04, NIP-44 | Sealing to an ML-KEM-768 key ([06 §3](../spec/06-encryption.md#3-sealing)) |
| NIP-17 direct messages, NIP-59 giftwraps | Not specified yet ([to do](todo.md#direct-messages-and-giftwraps)) |
| Marmot (MLS) groups | MLS with a post-quantum cipher suite, not specified yet ([06 §4](../spec/06-encryption.md#4-groups)) |

## Groups

A NIP-29 group lives on one relay, which signs its metadata and member
lists, so it can't leave. An Ankh space ([11](../spec/11-spaces.md)) is
defined by records its owner signs, which any relay can hold and enforce,
and it hides that it exists from everyone who isn't in it.

| Nostr | Ankh |
| --- | --- |
| The group's relay, and its id | The space record, an addressable record whose address names the space and whose `relays` say where it lives ([11 §1](../spec/11-spaces.md#1-the-space-record)) |
| `h` tag | `space`, a member of the envelope, and part of the address ([11 §2](../spec/11-spaces.md#2-records-in-a-space)) |
| `39000` metadata, signed by the relay | The space record, signed by the owner |
| `39001` admins, `39002` members, `39003` roles | `member` records by the owner, one per member, with a role: `reader`, `writer` or `moderator` ([11 §3](../spec/11-spaces.md#3-members)) |
| `9000` put user, `9001` remove user | A new version of a member record, and its deletion |
| `9005` delete event | `removal`, by a moderator ([11 §4](../spec/11-spaces.md#4-removal)) |
| `9007` create group, `9008` delete group | Publishing the space record, and deleting it ([11 §5](../spec/11-spaces.md#5-deleting-a-space)) |
| Private groups, read after NIP-42 auth | Spaces are private by default, read with `Authorization` ([11 §6.2](../spec/11-spaces.md#62-reading)), and hidden: outsiders get the answers they'd get if the space didn't exist |

Queries see records in a space only when they name it, as
`{"space": <address>, "kind": <post>}`, so a group's posts never turn up
among an author's public ones.

## Not there yet

Some things Nostr has, Ankh doesn't yet:

- **Links with relay hints**, as `nprofile`, `nevent` and `naddr` carry
  ([to do](todo.md#identities-and-keys-as-dids)).
- **Finding where people publish**, the problem NIP-65's outbox model tries to
  solve ([to do](todo.md#finding-where-people-publish)).
- **Media uploads.** Blossom's authorization uses Nostr events
  ([to do](todo.md#media-uploads)).
- **Direct messages**, above, and zaps.
- **Wallets**, as Nostr Wallet Connect (NIP-47) gives apps: they'd be a
  protocol over channels ([10](../spec/10-channels.md)), not defined yet.

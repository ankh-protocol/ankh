# Coming from Nostr

Nostr terms and their Ankh equivalents. The identity outlives its
keys, and the wire is plain HTTP. Examples: Nostr first.

## Words

| Nostr | Ankh |
| --- | --- |
| event | record ([rationale](rationale.md#records-not-events)) |
| pubkey, npub | identity, `did:key:uoC…` ([01](../spec/01-keys.md)) |
| nsec | seed, kept offline as text, `ankh-secret:…`, or as a picture ([The secret ankh](secret-ankh.md)) ([01 §10](../spec/01-keys.md#10-the-seed)) |
| signing key | per-device key in a key record ([01](../spec/01-keys.md)) |
| kind number | CID of a definition ([03](../spec/03-definitions.md)) |
| NIP | definition ([03](../spec/03-definitions.md)), and a page that says what its fields mean, as those of [All kinds](../kinds/README.md) do |
| replaceable event | addressable record ([04 §1](../spec/04-versions.md#1-addresses-and-versions)) |
| `a` tag | `ankh:<identity>/<kind>/<slot>` ([02 §5.1](../spec/02-records.md#51-a-records-uri)) |
| `note` | record id, `bafkrei…` ([05 §2](../spec/05-encoding.md#2-hashing)) |
| `naddr`, `nevent`, `nprofile`, for sharing with relays | a link: the `ankh:` URI, or `ankh:` and the DID, with `?relay=https://…` ([02 §5.3](../spec/02-records.md#53-links)) |
| WebSocket relay | HTTP relay ([07](../spec/07-relays.md)) |
| filter | MongoDB-like query ([08 §2](../spec/08-queries.md#2-filters)) |

## An event and a record

A reply with a hashtag and a mention:

<div class="rosetta">

```json nostr-event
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

```json record
{
  "id": "bafkreibbb2…e4",
  "author": "did:key:uoCQVf6g…tppw",
  "key": "bafkreig3y…3ekm",
  "kind": "<comment>",
  "published": "2026-12-06T22:33:20.123Z",
  "updated": "2026-12-06T22:33:20.123Z",
  "slot": "p6yqcueapkm3x",
  "body": {
    "content": "Bigger signatures. Worth it.",
    "parent": "ankh:did:key:uoCQ1CJy…dKsw/<comment>/yhyykxfpcx3d7",
    "ancestors": [
      "ankh:did:key:uoCQVf6g…tppw/<post>/nhtbebcwhozq4",
      "ankh:did:key:uoCQ1CJy…dKsw/<comment>/yhyykxfpcx3d7"
    ],
    "depth": 2,
    "refs": [{ "uri": "ankh:did:key:uoCQ1CJy…dKsw/<comment>/yhyykxfpcx3d7", "relays": ["https://relay.example.com"] }],
    "mentions": ["did:key:uoCQ1CJy…dKsw"],
    "topics": ["quantum"]
  },
  "sig": "…666 bytes…"
}
```

</div>

Members ([02 §2](../spec/02-records.md#2-the-envelope)):

| Nostr | Ankh |
| --- | --- |
| `id`, hash of an array | CID of canonical JSON ([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785)) |
| `pubkey` | `author` + `key` (its signing key's name, [01 §4](../spec/01-keys.md#4-key-records)) |
| `created_at` | `published`, `updated` ([05 §7](../spec/05-encoding.md#7-timestamps)) |
| `kind` number | `kind` CID |
| `tags`, `content` | `body` |
| `d` tag | `slot` (random for posts) |
| `expiration` | `expires` ([04 §4](../spec/04-versions.md#4-expiration)) |
| `client` tag | `client`, only its address ([02 §2.9](../spec/02-records.md#29-client)) |
| `proxy` tag (NIP-48) | `source`, the original's URI, without its protocol. A copy of a Nostr event has `nostr:note1…`, or `nostr:naddr1…` if it's addressable ([02 §2.10](../spec/02-records.md#210-source)) |
| `nonce` | `work`, with a proof under the name of its algorithm. The id leaves it out, so anyone can add work to a record that's signed already ([02 §7](../spec/02-records.md#7-proof-of-work)) |
| `sig`, 64 B Schnorr | `sig`, 666 B Falcon-512 |

**No other members**: kinds add only to `body`
([rationale](rationale.md#a-closed-envelope)).

## Tags become fields

[Shared fields](../kinds/fields.md):

| Nostr tag | Ankh field |
| --- | --- |
| `p` | `mentions`: an identity, or `nostr:npub1…` for one not on Ankh |
| `t` | `topics`, lowercase |
| `e` root / reply, `q` | `ancestors` / `parent`, `quote`: URIs ([02 §5.2](../spec/02-records.md#52-referring-to-things)) |
| `E` / `e`, `A` / `a`, `I` / `i` (NIP-22) | `ancestors` / `parent`: an `ankh:` URI, or another, `nostr:` among them ([Comment](../kinds/comment.md)) |
| `e`, `a`, `p` or `r` in kinds about one thing (`6`, `7`, `16`, `17`, `1984`) | `subject`, a URI, from which the slot is made, but for a report's ([Storage and slots](../kinds/design.md#storage-and-slots)) |
| `emoji` (NIP-30) | `emojis`, each placed by a facet, or named in `reactions`, by its file's `cid` ([Custom emoji](../kinds/media.md#custom-emoji)). Size and dimensions are required, so a bridge fetches the file. A profile has them in its bio, not its name |
| `content-warning` | `labels`: `sensitive`, and any other that fits ([Labels](../kinds/fields.md#labels)); its reason is dropped |
| `title`, `summary` | same |
| `imeta` | `media`, its `variant` from `m`, `file` for any but an image, video or audio ([Media and emoji](../kinds/media.md)): `x` as a `cid`, `dim` as `width` and `height`, `image` as a video's `poster`; `blurhash` is dropped. Size, dimensions and a ThumbHash are required and images are at most 512 KiB, so a bridge fetches the file, and shrinks it or sends it as a `file` |
| `L`, `l` | `languages`, for a language; `labels`, for what a label there means |
| relay hints | `relays`, in `refs` only |

- `refs` gives the version seen (`id`)
  ([References](../kinds/fields.md#references)), and a web page's
  preview ([Previews](../kinds/fields.md#previews)), which on Nostr
  each client fetches.
- A comment lists every URI above it, so one query finds everything under
  any comment. Bridged Nostr comments list only their root and parent.
- **Values have one form everywhere**, so joins compare them directly.
- `nostr:npub1…` and `nostr:nprofile1…` in `content` become `mention`
  facets, `#hashtags` `topic` facets, and URLs `link` facets
  ([Facets](../kinds/fields.md#facets)); the text stays.
- An `nprofile1…` or `nevent1…` becomes `npub1…` or `note1…`, its relays in
  `refs` ([References](../kinds/fields.md#references)).

## Kinds

Named by their definition's hash: no registry
([rationale](rationale.md#kinds-are-definitions-named-by-their-hash)).

| Nostr | Ankh | Slot |
| --- | --- | --- |
| `0` | `profile` ([Profile](../kinds/profile.md)): `display_name` or `name` as `name`, `picture` as an `avatar` of at most 128 KiB and `banner` as an image, `about` as `content`, `website` first in `links`, `bot` as the label `bot`; `lud16` and `lud06` go to `payment-methods`, `nip05` to `account` as an `acct:` URI, once its domain has a names file | `""` |
| `lud16`, `lud06`, NIP-A3's `payto:` targets | `payment-methods` ([Payment methods](../kinds/payment-methods.md)): `lightning:` with the address or LNURL, and each scheme's own URI in place of `payto:` | `""` |
| `10011`, `i` tags | `linked-account` ([Linked account](../kinds/linked-account.md)), one for each. The account names the identity in its bio or by a signature, not in a post | made from the account |
| `1` | `post` ([Post](../kinds/post.md)), or `comment` if it has `e` tags ([Comment](../kinds/comment.md)) | random |
| `3` | `follow` ([Follow](../kinds/follow.md)), one for each: `nostr:npub1…`, whose `protocol` is `nostr`, for those not on Ankh. Relay hints and petnames are dropped | made from its subject |
| `5` | `deletion` ([04 §5](../spec/04-versions.md#5-deletion)) | regular |
| `62` | `erasure`, signed by the root ([04 §5.1](../spec/04-versions.md#51-deleting-everything)) | regular |
| `30078` (NIP-78) | a kind per app and purpose, its data in an `encrypted` field ([Private data](../kinds/design.md#private-data)) | the app's choice |
| `6`, `16` | `repost` ([Repost](../kinds/repost.md)); the event isn't copied into it | made from its subject |
| `7`, `17` | `reaction` ([Reaction](../kinds/reaction.md)): all of someone's to one thing in one record; `+` as `❤️`, `-` as `👎` | made from its subject |
| `14` | `message` ([Message](../kinds/message.md)), in a [Room](../kinds/room.md) | random |
| `1111` | `comment` ([Comment](../kinds/comment.md)) | random |
| `1984` | `report` ([Report](../kinds/report.md)), which only its author, those it's to and their relay see. Its type is the `reason`: `nudity` as `sexual`, `profanity` as `hate` or `harassment`, and the rest the same. Public ones aren't carried over: they were to everyone, and what others say of something is a `label` | random |
| `1985` (NIP-32) | `label` ([Label](../kinds/label.md)), one for each target, its `l` tags as `words`. Their namespace is dropped, as the labeler's identity says whose words they are | made from its subject |
| `30000` (NIP-51), as a list of whom an app shows | `standing` ([Standing](../kinds/standing.md)), one for each person, which queries join ([Moderation](moderation.md)) | the identity it's of |
| `10000` | its `p` and `e` tags, each a `mute` ([Mute](../kinds/mute.md)), which only its author and their relays see; its `word` and `t` tags, one encrypted `muted-words` ([Muted words](../kinds/muted-words.md)). Its encrypted items become the same, so a relay then sees whom they mute: ask first | random; `""` |
| `10002`, `10050` | `homes` ([11](../spec/11-homes.md)): at most three relays, each with everything, for both reading and reaching someone. A long list can't be carried over: its owner chooses | `""` |
| `22242`, `27235` | `auth` ([09](../spec/09-authentication.md)) | regular |
| `24242` (Blossom) | `auth`, its `t` as an operation in `kinds`: `file-upload`, `file-list` or `file-delete` ([14 §8](../spec/14-files.md#8-who-may-upload)) | regular |
| `24133`, `23194`, `23195` | `connection-message` ([Connection message](../kinds/connection-message.md)) | regular |
| `10063` (Blossom) | `homes`, with the relays: there's one list for both, as relays store files too, and one of the three may be for files alone ([14 §9](../spec/14-files.md#9-what-clients-do)) | `""` |
| `30023` | `article` ([Article](../kinds/article.md)): Markdown, with its pictures in `media`. HTML in it is shown as text ([Markdown](../kinds/fields.md#markdown)), so convert it, or leave it out; `published_at` as `published`. A `nostr:npub1…` in the text becomes a link to it | its `d` tag, if it has only the characters allowed |
| `30024`, `31234` (NIP-37) | `draft` ([Draft](../kinds/draft.md)), of any kind, encrypted | random |
| `10001`, `10003`, `30000`, `30003`, `30004` (NIP-51) | `list` ([List](../kinds/list.md)), with a `list-item` ([List item](../kinds/list-item.md)) for each of its tags. Encrypted bookmarks are each a `private-bookmark` ([Private bookmark](../kinds/private-bookmark.md)); other encrypted items can't be carried over | a name, `pinned` and `bookmarks` among them; made from the list and the thing |
| `1068`, `1018` (NIP-88) | `poll` ([Poll](../kinds/poll.md)), whose options have places instead of ids, and `poll-vote` ([Poll vote](../kinds/poll-vote.md)) | regular; made from its subject |
| `30315` (NIP-38) | `user-status` ([User status](../kinds/user-status.md)), its `r` or `a` as `quote`. It has to end, so one without an `expiration` gets one, 30 days ahead at most | its `d` tag, with `music` as `listening` |
| `10015` (NIP-51) | `topic-follow` ([Topic follow](../kinds/topic-follow.md)), one for each `t` tag, which only its author and their relays see | random |
| `9802` (NIP-84) | `highlight` ([Highlight](../kinds/highlight.md)): `content` as `passage`, `a`, `e` or `r` as `quote`, `comment` as `content`, and what's around the passage in `context` as `before` and `after` | random |
| `30030` (NIP-30, NIP-51) | `emoji-pack` ([Emoji pack](../kinds/emoji-pack.md)). A bridge fetches each picture, for its hash and size, and splits a set of more than 200 | its `d` tag, if it has only the characters allowed |
| `10030` (NIP-51) | the `list` `emoji-packs`, each `a` tag a `list-item`. Its own `emoji` tags become a pack on it | `emoji-packs` |
| `30009` (NIP-58) | `badge` ([Badge](../kinds/badge.md)), its `thumb` as `icon` | its `d` tag, if it has only the characters allowed |
| `8` (NIP-58) | `badge-award` ([Badge award](../kinds/badge-award.md)), one for each `p` tag, which can be taken back | made from the badge and the recipient |
| `10008`, `30008` (NIP-58) | the `list` `badges`, each pair of `a` and `e` a `list-item` that names the award | `badges` |
| `30311` (NIP-53) | `live-stream` ([Live stream](../kinds/live-stream.md)): `streaming` in `streams`, `starts` as `start`, `ends` as `end`, `current_participants` as `viewers`, `p` as `mentions`. `status` is dropped: `liveUntil` says it, and runs out by itself | random |
| `1311` (NIP-53) | `live-chat-message` ([Live chat message](../kinds/live-chat-message.md)) | random |
| `36787` | `music-track` ([Music track](../kinds/music-track.md)): `artist` in `credits`, `url` as `audio`, once a bridge has fetched it, `explicit` as a label. Its album is a list | random |
| `34139` | `list` of type `playlist`, or `album` if it has that `t` tag, each `a` tag a `list-item` | a name |
| `30054`, `30055` | `podcast-episode` ([Podcast episode](../kinds/podcast-episode.md)), a `30055` with the `type` `trailer`. The podcast itself, which these leave to a profile, is a `podcast` ([Podcast](../kinds/podcast.md)) | random; a name |
| `30040` (NKBIP-01) | `publication` ([Publication](../kinds/publication.md)), once its sections are made a file, or an `article` for each on a `list` | a name |
| `2003` (NIP-35) | `torrent` ([Torrent](../kinds/torrent.md)): `x` in `infoHashes`, `file` as `files`, `tracker` as `trackers`, `i` as `identifiers` where that's a URI | made from its hashes |
| `2004` (NIP-35) | `comment` | random |
| `31985` | `review` ([Review](../kinds/review.md)): `d` as `subject`, `rating` from 0 to 1 as 1 to 10 | made from its subject |
| `10073`, `10074`, `10075` | the `list`s `books-read`, `books-reading` and `books-to-read`, each `i` tag a `list-item` | those names |
| `30402` (NIP-99) | `classified-ad` ([Classified ad](../kinds/classified-ad.md)): `price` as `amount`, `currency` and `per`, `status` `sold` as `state` `closed`, `g` as `geohash` | random |
| `9041` (NIP-75), `33863` | `fundraiser` ([Fundraiser](../kinds/fundraiser.md)): a goal's `amount` in `msat`, or dollars as `USD` in cents; `w` as `methods`, with `bitcoin:` before it; `closed_at` or `deadline` as `end` | a name |
| `31922`, `31923` (NIP-52) | `calendar-event` ([Calendar event](../kinds/calendar-event.md)), one kind for both: a date is midnight UTC, with `allDay`. `start_tzid` as `timezone`, `g` as `geohash`, `p` as `mentions`, without roles, `r` as `links`; `D` is dropped, as `start` is found by range. Of several `location`s, a web page goes to `links` | random |
| `31924` (NIP-52) | `list` of type `events`, each `a` tag a `list-item` | a name |
| `31925` (NIP-52) | `rsvp` ([RSVP](../kinds/rsvp.md)), with the same `status`; `e` as `id` in `refs`; `fb` is dropped | made from its subject |
| `9734`, `9735` (NIP-57) | `tip` ([Tip](../kinds/tip.md)), by whoever paid, by any means, and `tip-receipt` ([Tip receipt](../kinds/tip-receipt.md)), by whoever got it and not their Lightning server | regular; made from its subject |
| `9321` (NIP-61) | `tip`, its `method` `cashu`. The token itself goes to its recipient in private | regular |
| `15128`, `35128` (NIP-5A) | `site` ([Site](../kinds/site.md)): `path` tags go to its manifest, with each file's size and type; the `x` tag is the manifest's CID; `server` as `mirrors`, with `/{sha256}` added; `description` as `summary`, `a` as `copiedFrom`; `A` and `app` are dropped. A `/404.html` needs a rule in `/_redirects`, `/* /404.html 404` ([Redirects](../kinds/site.md#redirects)) | `""`, or its `d` tag |
| `5128` | none: a manifest's CID names a version for good ([Publishing](../kinds/site.md#publishing)) | |
| `32267` (NIP-82) | `app` ([App](../kinds/app.md)): `image` as `media`, `t` as `topics`, `repository` as `source`; `f`, with the types of its assets, as `builds` | a name: its `d` tag has periods |
| `30063`, with its `3063`s (NIP-82) | one `app-release` ([App release](../kinds/app-release.md)): its assets are `files`, `c` is `channel`, with `main` as `stable`, and `f` is `os` and `arches`. `supported_nip` is the app's `opens`; `min_allowed_version` is `state` `withdrawn` on each version before it | made from its app and version |
| `31990` (NIP-89) | the same `app`: `k` tags and URLs are its `opens`. A `url` ends where the URI goes, so one with more after `<bech32>` can't be carried over | a name |
| `31989` (NIP-89) | a `reaction` to the app ([Opening records](../kinds/app.md#opening-records)) | made from its subject |

| `30617` (NIP-34) | `repository` ([Repository](../kinds/repository.md)): `description` as `summary`, `web` as `url`, `r` with `euc` as `firstCommit`, `t` as `topics`. `relays` are the author's homes. `maintainers` hold keys of the repository's author, so a list can't be carried over | a name: a `d` tag may have capitals |
| `30618` | `repository-state` ([Repository state](../kinds/repository-state.md)): `refs/…` tags and `HEAD` go to its manifest, with the packs that have the commits. The event has no packs, so they're made from a clone | the repository's |
| `1617` | `pull-request`, one for a whole series, once its patches are applied to a clone | random |
| `1618`, `1619` | `pull-request` ([Pull request](../kinds/pull-request.md)): `c` as `commit`, `merge-base` as `base`, `subject` as `title`. What's at `clone` goes in packs, and an update is an edit | random |
| `1621` | `issue` ([Issue](../kinds/issue.md)): `subject` as `title`, `t` as `topics` | random |
| `1630`–`1632` | `issue-status` ([Issue status](../kinds/issue-status.md)): `open`, `merged` or `closed`. One by the issue's own author is its `withdrawn` | made from its subject |
| `1633` | `draft` in the pull request | |
| `10317` | none: whoever pushes picks relays for the files, which `mirrors` names | |

- Clients send the definition with every record
  ([07 §2](../spec/07-relays.md#2-publishing-records)), so a new kind works
  on every relay at once. Relays validate and index by it
  ([03 §7](../spec/03-definitions.md#7-indexes)).
- **A kind never changes.** An evolving NIP becomes a series of kinds.
- Ankh replaces NIPs 04, 09, 16, 26, 33, 40, 44 and 62.

## Storage

The definition says whether records can be edited, not a number range
([rationale](rationale.md#regular-and-addressable-records)).

| Nostr | Ankh |
| --- | --- |
| regular | addressable, with a random `slot`; regular, without one, where immutable |
| replaceable | addressable, with the `slot` `""` |
| parameterized replaceable | addressable, with any other `slot` |
| ephemeral | `publish: "pass"`, or short `expires` |

### Last write wins, if you let it

- Latest `updated` wins. A client may say which version it **`replaces`**, and
  a relay where another is current refuses it with `conflict`
  ([07 §2.1](../spec/07-relays.md#21-replacing-a-version)). So two apps don't
  undo each other's edits.
- One follow per address, so nothing gets clobbered. Unfollow = delete it.

### Deletion

`deletion` lists `ids` or `addresses`. It deletes others' records only where their
kind's `deleters` allow it, and never key records ([04 §5](../spec/04-versions.md#5-deletion)). Unlike kind 5, it isn't the only
kind that deletes: any may, by a field with `deletes`, and `meta.deletes`
finds them all.

**Vanishing (NIP-62)** is an `erasure`
([04 §5.1](../spec/04-versions.md#51-deleting-everything)), which only the root
signs, so a stolen signing key can't. It takes wraps to
them along. It is for every relay, like
`ALL_RELAYS`; there is none for one relay. Key records stay.

## Talking to relays

HTTP only ([rationale](rationale.md#http-instead-of-websockets)):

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
→ POST /records
      {"record": {"id": "bafkreibbb2…e4", …},
       "definitions": [{"name": "comment", …}]}
← 201 Created   {"id": "bafkreibbb2…e4"}

→ GET /query?q={"where":
      {"body.topics":"quantum",
       "kind":"<comment>"}}
  Accept: text/event-stream
← event: record  {…}
← event: live    {}
← event: record  {…}
  the client closes the response
```

</div>

| Nostr | Ankh |
| --- | --- |
| `OK` | `201`; `200` `duplicate`; or `error` ([07 §1.6](../spec/07-relays.md#16-errors)) |
| `REQ` | `GET /query`, paged ([08 §1](../spec/08-queries.md#1-a-query)), or SSE ([08 §10](../spec/08-queries.md#10-subscriptions)) |
| `EOSE`, `CLOSED` | `event: live`, `closed` |
| (none) | `event: gone`, when what matched is deleted, or replaced by what doesn't |
| `NOTICE` | none |
| `COUNT` | `GET /count`, with no `hll` ([08 §11](../spec/08-queries.md#11-counts)), of up to 1,000 values at once |
| NIP-77, Negentropy | `/count` with `split`: a fingerprint for each range of time, by plain requests ([07 §6](../spec/07-relays.md#6-syncing)) |
| `AUTH` | `Authorization: Ankh` ([09 §7](../spec/09-authentication.md#7-relays)) |
| NIP-98, on any service | the same; its `u`, `method` and `payload` are `request`, which is optional ([09 §4](../spec/09-authentication.md#4-one-request)). The service is sent the key record once ([09 §3.1](../spec/09-authentication.md#31-key-records)) |
| `pow:` in `OK`, NIP-11's `payments_url` and `fees` | `challenge-required`, with work, or a page to finish, which may ask for a payment, and may be offered before it's needed ([10 §2](../spec/10-policy.md#2-challenges)) |
| `auth-required:` | `401` `auth-required` |
| NIP-11 | `GET /info` ([10 §1](../spec/10-policy.md#1-relay-information)): no list of supported features, as every relay has them all, and rules for which records it takes and how long it keeps them |
| relays or services that hold events until their `created_at` | `POST /scheduled`, on every relay ([07 §7](../spec/07-relays.md#7-scheduled-records)) |
| push servers, the draft NIP-9a | `POST /push` ([13](../spec/13-push.md)), on every relay: it sends Web Push itself, so only phone apps need a server, and that can't read what it passes on |
| `since` on reconnect | `meta.seq`, the order of arrival ([08 §10](../spec/08-queries.md#10-subscriptions)) |
| | `409` `key-missing` |
| | `409` `conflict`, to a request with `replaces` ([07 §2.1](../spec/07-relays.md#21-replacing-a-version)) |

### Filters and queries

One canonical URL form, so CDNs cache shared answers
([08 §1](../spec/08-queries.md#1-a-query)).

| Nostr filter | Ankh |
| --- | --- |
| `ids`, `authors`, `kinds` | `id`, `author`, `kind` with `$in` |
| `#t`, `#p`, `#e` | `body.topics`, `body.mentions`, `body.parent` or `body.ancestors` |
| `#d` | `slot` |
| `since`, `until` | `published` with `$gte`, `$lte`; for what a relay got since, `meta.seq` |
| `search` | `$text`, `meta.score` |
| `pow:` | `meta.work.hashwx` |
| `sort:hot`, `sort:top` and such in `search`, on some relays | `sort` by a field of the relay's own, such as `meta.hot`, which its `/info` lists ([02 §4.8](../spec/02-records.md#48-a-relays-own)) |
| (none) | `meta.bytes`, `accept`, `fields` |
| `distinct:author` in `search`, on some relays | `distinct`, on every relay, also in a count ([08 §5.1](../spec/08-queries.md#51-one-of-each-author)) |
| several filters | `$or` |
| `until` paging | `next` → `after` |
| (none) | `$all`, `$only`, `$nin`, `$ne`, `$not`, `$gt`, `$lt`, `$exists`, `$elemMatch`, `$prefix` |

Every relay supports every operator
([07 §5](../spec/07-relays.md#5-what-every-relay-supports)).

### Joins

A home feed without sending the follow list
([08 §8](../spec/08-queries.md#8-joins)):

```json filter
{ "kind": "<post>",
  "author": {
    "$in":  { "$from": { "kind": "<follow>", "author": "did:key:uoCQVf6g…tppw" }, "$select": "body.subject" },
    "$nin": { "$from": { "kind": "<mute>",   "author": "did:key:uoCQVf6g…tppw" }, "$select": "body.subject" } } }
```

### Includes

A feed with its authors' profiles, in one request
([08 §9](../spec/08-queries.md#9-includes)). `$select` without `$from`
reads the page itself:

```json query
{ "where": { "kind": "<post>" },
  "include": [{ "where": { "kind": "<profile>", "slot": "", "author": { "$in": { "$select": "author" } } } }] }
```

## Keys and identity

The root signs **key records**, for the keys that sign
([01](../spec/01-keys.md)), the key to encrypt to
([06 §1](../spec/06-encryption.md#1-encryption-keys)), and erasures
([04 §5.1](../spec/04-versions.md#51-deleting-everything)).

| Nostr | Ankh |
| --- | --- |
| one secp256k1 key | SLH-DSA root, Falcon signing keys |
| leaked nsec | revoke as `compromised`: relays take nothing more from the key, and another signs again what should last ([01 §8](../spec/01-keys.md#8-what-relays-and-clients-do)) |
| NIP-26 | limited keys, `allow` ([01 §4.1](../spec/01-keys.md#41-limited-keys)) |
| `pubkey` | key record, fetched once ([07 §3](../spec/07-relays.md#3-keys)), or with a page by `include` ([08 §9](../spec/08-queries.md#9-includes)) |
| NIP-05 | `/.well-known/ankh.json` ([Names](../kinds/linked-account.md#names)), the same but for identities in place of keys |
| NIP-39 | `linked-account` ([Linked account](../kinds/linked-account.md)) |

### Signers

The same requests, however the signer is reached ([12](../spec/12-signers.md)):

| Nostr | Ankh |
| --- | --- |
| NIP-07 | `window.ankh.signer({ method, params })` ([12 §5.2](../spec/12-signers.md#52-browsers)) |
| NIP-46 | `ankh+signer:` ([Remote signers](../kinds/connection-message.md#remote-signers)), which the app shows, as with `nostrconnect:`. There's no `bunker:`. What an app asks for isn't in its URI, but on the relay, encrypted ([Connection request](../kinds/connection-request.md)) |
| NIP-55 | Android intents ([12 §5.4](../spec/12-signers.md#54-android)) |
| NIP-5F | Unix sockets ([12 §5.3](../spec/12-signers.md#53-unix-sockets)) |
| `window.nostr` | `nostr-key`, `nostr-sign`, and `nostr-nip44-encrypt`, `nostr-nip44-decrypt`, `nostr-nip04-encrypt` and `nostr-nip04-decrypt` ([12 §3.8](../spec/12-signers.md#38-nostr-key)). `connect` says which of them the signer has. A library that takes a `window.nostr` needs a few lines between |
| `getPublicKey()` | `connect`; every other request names an identity |
| `signEvent` | `sign`, with the kind's definition ([12 §2.3](../spec/12-signers.md#23-definitions)) |
| `nip44.encrypt`, `nip44.decrypt` to yourself | the client encrypts, with the public key; `decrypt` takes a record and is allowed by kind ([12 §3.4](../spec/12-signers.md#34-decrypt)) |
| `nip44.decrypt` twice, to open a gift wrap | `decrypt`, once, allowed by the kind inside ([12 §3.4](../spec/12-signers.md#34-decrypt)) |

**You can keep your nsec.** A signer may have a Nostr key for each identity
([12 §6.3](../spec/12-signers.md#63-the-nostr-key)): one derived for it, or yours if it
lets you set it. Apps can then post to both, and use Blossom servers. It signs
nothing on Ankh, but it can show others that both are you, if you want that
([Linked account](../kinds/linked-account.md#signatures)).

## Encryption

| Nostr | Ankh |
| --- | --- |
| NIP-04, NIP-44 to yourself | `encrypted` fields, with a schema, bound to their author, kind and field ([03 §5.19](../spec/03-definitions.md#519-encrypted), [06 §2.2](../spec/06-encryption.md#22-encrypted-fields)) |
| NIP-04, NIP-44 to others | ML-KEM-768 sealing ([06 §2](../spec/06-encryption.md#2-sealing)) |
| NIP-59 gift wrap (kind 1059) | `wrap` by `did:null:null`, unsigned ([Wrap](../kinds/wrap.md)), or any kind with a `sealed` field ([06 §2.1](../spec/06-encryption.md#21-sealed-fields)) |
| NIP-59 seal (kind 13) | none: sealing needs no sender key, so the wrap is the seal |
| NIP-59 rumor | the record a wrap carries, signed: not deniable ([Wrap](../kinds/wrap.md)) |
| NIP-17: a gift wrap for each message and reader | one `wrap` for each reader starts a [Room](../kinds/room.md), and carries its secret. Each message is then one [Room record](../kinds/room-record.md), whoever reads it |
| NIP-17: a chat is named by the people in it, and others are another chat | the same: a room's slot is made from its `members` ([rationale](rationale.md#the-people-are-the-conversation)) |
| NIP-17's `subject`, changed by anyone | `name`, changed by a room of one's own with the same people ([Changing it](../kinds/room.md#changing-it)) |
| NIP-17 kind 14 | `message` ([Message](../kinds/message.md)), which can be edited, deleted and reacted to |
| NIP-17 kind 15 | a `message` with `media`, its text and files together, each with a `secret` ([06 §3](../spec/06-encryption.md#3-encrypted-files)): `file-type` as `type`, `x` as a `cid`. `encryption-algorithm`, `decryption-key` and `decryption-nonce` are all in `secret`; `ox` is dropped. Files are encrypted in chunks, not whole by AES-GCM, so a bridge decrypts and encrypts them again. Posts can have them too |
| `p` tag on a wrap | `to` |
| `k` tag on a wrap | `kind`, required |
| none: NIP-44 uses the identity's key, which never changes | `key`, the encryption key it's sealed to ([06 §2](../spec/06-encryption.md#2-sealing)) |
| randomized `created_at` | `published` up to 48 hours early |
| recipient deletes a wrap | `deleters` `["body.to"]` ([04 §5](../spec/04-versions.md#5-deletion)) |
| NIP-42 AUTH to read wraps | `readers` ([08 §12](../spec/08-queries.md#12-readers)) |
| kind 10050 inbox relays | the reader's homes ([11 §3](../spec/11-homes.md#3-publishing)) to start a room, then the room's relays |
| Marmot (MLS) | none, on purpose: a [Room](../kinds/room.md) has one secret for all its members' devices ([rationale](rationale.md#a-room-has-one-secret-not-a-ratchet)) |
| Concord, communities | not yet ([to do](todo.md#communities)) |

A wrap is one layer, not two, and carries no key or signature: about 4.7 KB,
against about 12 KB more with a throwaway identity
([rationale](rationale.md#wraps-are-by-nobody)).

## Groups

Relays keep no groups, as NIP-29's do
([rationale](rationale.md#private-groups-are-encrypted)):

| A NIP-29 group that is | Ankh |
| --- | --- |
| private | a [Room](../kinds/room.md), of up to 64 people, which relays can't read |
| open to read, with members who write | a turnstile, whose [Standing](../kinds/standing.md)s say whom an app shows ([Moderation](moderation.md)) |
| large and private | not yet ([to do](todo.md#communities)) |

## Not there yet

- Connecting to a wallet (NIP-47)

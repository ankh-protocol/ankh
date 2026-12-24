# Coming from Nostr

**TL;DR:** Nostr terms and their Ankh equivalents. The identity outlives its
keys, and the wire is plain HTTP. Examples: Nostr first.

## Words

| Nostr | Ankh |
| --- | --- |
| event | record ([rationale](rationale.md#records-not-events)) |
| pubkey, npub | identity, `did:key:uoC…` ([02](../spec/02-identity.md)) |
| nsec | root seed, kept offline ([02 §4](../spec/02-identity.md#4-managing-keys-non-normative)) |
| signing key | per-device key in a key record ([03](../spec/03-keys.md)) |
| kind number | CID of a definition ([04 §3](../spec/04-records.md#3-kinds)) |
| NIP | definition + `kind-info` ([04 §7.1](../spec/04-records.md#71-kind-information)) |
| replaceable event | addressable record ([04 §4](../spec/04-records.md#4-addresses-and-versions)) |
| `a` tag, `naddr` | `ankh:<identity>/<kind>/<slot>` ([01 §8](../spec/01-encoding.md#8-uris)) |
| `note`, `nevent` | record id, `bafkrei…` ([01 §2](../spec/01-encoding.md#2-hashing)) |
| WebSocket relay | HTTP relay ([05](../spec/05-relays.md)) |
| filter | MongoDB-like query ([05 §2.2](../spec/05-relays.md#22-queries)) |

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

Members ([04 §1](../spec/04-records.md#1-format)):

| Nostr | Ankh |
| --- | --- |
| `id`, hash of an array | CID of canonical JSON ([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785)) |
| `pubkey` | `author` + `key` (its signing key's name, [03 §1](../spec/03-keys.md#1-the-key-record)) |
| `created_at` | `published`, `updated` ([01 §7](../spec/01-encoding.md#7-timestamps)) |
| `kind` number | `kind` CID |
| `tags`, `content` | `body` |
| `d` tag | `slot` (random for posts) |
| `expiration` | `expires` ([04 §5](../spec/04-records.md#5-expiration)) |
| | `prev`: versions the author saw |
| `nonce` | `nonce` ([04 §1.3](../spec/04-records.md#13-proof-of-work)) |
| `sig`, 64 B Schnorr | `sig`, 666 B Falcon-512 |

**No other members**: kinds add only to `body`
([rationale](rationale.md#a-closed-envelope)).

## Tags become fields

[08 §2](../spec/08-conventions.md#2-common-fields):

| Nostr tag | Ankh field |
| --- | --- |
| `p` | `mentions`: an identity, or `nostr:npub1…` for one not on Ankh |
| `t` | `topics`, lowercase |
| `e` root / reply, `q` | `ancestors` / `parent`, `quote`: URIs ([04 §4.3](../spec/04-records.md#43-references-to-records)) |
| `E` / `e`, `A` / `a`, `I` / `i` (NIP-22) | `ancestors` / `parent`: an `ankh:` URI, or another, `nostr:` among them ([13 §4](../spec/13-social.md#4-comments)) |
| `e`, `a`, `p` or `r` in kinds about one thing (`6`, `7`, `16`, `17`, `1984`) | `subject`, a URI, from which the slot is made ([08 §4](../spec/08-conventions.md#4-storage-references-and-slots)) |
| `emoji` (NIP-30) | `emojis`, each placed by a facet, or named in `reactions`, by its file's `cid` ([08 §3.1](../spec/08-conventions.md#31-custom-emoji)). Size and dimensions are required, so a bridge fetches the file. A profile has them in its bio, not its name |
| `content-warning` | `labels`: `sensitive`, and any other that fits ([08 §2.1](../spec/08-conventions.md#21-labels)); its reason is dropped |
| `title`, `summary` | same |
| `imeta` | `media`, its `variant` from `m`, `file` for any but an image, video or audio ([08 §3](../spec/08-conventions.md#3-media)): `x` as a `cid`, `dim` as `width` and `height`, `image` as a video's `poster`; `blurhash` is dropped. Size, dimensions and a ThumbHash are required and images are at most 512 KiB, so a bridge fetches the file, and shrinks it or sends it as a `file` |
| `L`, `l` | `languages`, for a language; `labels`, for what a label there means |
| relay hints | `relays`, in `refs` only |

- `refs` gives the version seen (`id`)
  ([04 §4.3](../spec/04-records.md#43-references-to-records)), and a web page's
  preview ([08 §4.1](../spec/08-conventions.md#41-previews)), which on Nostr
  each client fetches.
- A comment lists every URI above it, so one query finds everything under
  any comment. Bridged Nostr comments list only their root and parent.
- **Values have one form everywhere**, so joins compare them directly.
- `nostr:npub1…` and `nostr:nprofile1…` in `content` become `mention`
  facets, `#hashtags` `topic` facets, and URLs `link` facets
  ([08 §8](../spec/08-conventions.md#8-facets)); the text stays.
- An `nprofile1…` or `nevent1…` becomes `npub1…` or `note1…`, its relays in
  `refs` ([04 §4.3](../spec/04-records.md#43-references-to-records)).

## Kinds

Named by their definition's hash: no registry
([rationale](rationale.md#kinds-are-definitions-named-by-their-hash)).

| Nostr | Ankh | Slot |
| --- | --- | --- |
| `0` | `profile` ([13 §1](../spec/13-social.md#1-profiles)): `display_name` or `name` as `name`, `picture` as an `avatar` of at most 128 KiB and `banner` as an image, `about` as `content`, `website` first in `links`, `bot` as the label `bot`; `lud16` and `lud06` go to `payment-methods`, `nip05` nowhere yet | `""` |
| `lud16`, `lud06`, NIP-A3's `payto:` targets | `payment-methods` ([13 §8](../spec/13-social.md#8-payment-methods)): `lightning:` with the address or LNURL, and each scheme's own URI in place of `payto:` | `""` |
| `1` | `post` ([13 §3](../spec/13-social.md#3-posts)), or `comment` if it has `e` tags ([13 §4](../spec/13-social.md#4-comments)) | random |
| `3` | `follow` ([13 §2](../spec/13-social.md#2-follows)), one per identity. Relay hints and petnames are dropped | the identity |
| `5` | `deletion` ([04 §6](../spec/04-records.md#6-deletion)) | regular |
| `62` | `deletion` of its author's identity ([04 §6.1](../spec/04-records.md#61-deleting-everything)) | regular |
| `30078` (NIP-78) | a kind per app and purpose, its data in an `encrypted` field ([08 §9](../spec/08-conventions.md#9-private-data)) | the app's choice |
| `6`, `16` | `repost` ([13 §6](../spec/13-social.md#6-reposts)); the event isn't copied into it | made from its subject |
| `7`, `17` | `reaction` ([13 §5](../spec/13-social.md#5-reactions)): all of someone's to one thing in one record; `+` as `❤️`, `-` as `👎` | made from its subject |
| `14` | `chat` | random |
| `1111` | `comment` ([13 §4](../spec/13-social.md#4-comments)) | random |
| `1984` | `report` | made from its subject |
| `10002`, `10050` | `homes` ([14](../spec/14-homes.md)): at most three relays, each with everything, for both reading and reaching someone. A long list can't be carried over: its owner chooses | `""` |
| `22242`, `27235` | `auth` ([12](../spec/12-http-auth.md)) | regular |
| `24133`, `23194`, `23195` | `channel-message` ([09 §2](../spec/09-channels.md#2-the-channel-message-kind)) | regular |
| `30023` | `article` | its `d` tag |
| `15128`, `35128` (NIP-5A) | `site` ([11](../spec/11-sites.md)): `path` tags go to its manifest, with each file's size and type; the `x` tag is the manifest's CID; `server` as `servers`, `description` as `summary`, `a` as `copiedFrom`; `A` and `app` are dropped. A `/404.html` needs a rule in `/_redirects`, `/* /404.html 404` ([11 §4.1](../spec/11-sites.md#41-redirects)) | `""`, or its `d` tag |
| `5128` | none: a manifest's CID names a version for good ([11 §6](../spec/11-sites.md#6-publishing)) | |

- Clients send the definition with every record
  ([05 §2.1](../spec/05-relays.md#21-publishing-records)), so a new kind works
  on every relay at once. Relays validate and index by it
  ([04 §3.4](../spec/04-records.md#34-indexes)).
- **A kind never changes.** An evolving NIP becomes a series of kinds.
- Ankh replaces NIPs 04, 09, 16, 26, 33, 40, 44 and 62; NIP-29 groups are
  spaces ([10](../spec/10-spaces.md)).

## Storage

The definition sets storage, not a number range
([rationale](rationale.md#regular-and-addressable-records)).

| Nostr | Ankh |
| --- | --- |
| regular | `addressable`, random slot; `regular` where immutable |
| replaceable | `addressable`, slot `""` |
| parameterized replaceable | `addressable` |
| ephemeral | `publish: "pass"`, or short `expires` |

### Last write wins, and says so

- Latest `updated` wins. A version that replaced one its `prev` didn't name
  gets **`overwrote`** ([05 §2.1](../spec/05-relays.md#21-publishing-records)).
- One follow per address, so nothing gets clobbered. Unfollow = delete it.

### Deletion

`deletion` lists `ids` and `addresses`; never others' records or key records
([04 §6](../spec/04-records.md#6-deletion)). Unlike kind 5, it isn't the only
kind that deletes: any may, by a field with `deletes`, and `meta.deletes`
finds them all.

**Vanishing (NIP-62)** is a `deletion` whose `identities` names its author
([04 §6.1](../spec/04-records.md#61-deleting-everything)). It takes wraps to
them along, and reaches into spaces. It is for every relay, like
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
       "definitions": [{"name": "post", …}]}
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
| `OK` | `201`; `200` `duplicate`; or `error` ([05 §1.6](../spec/05-relays.md#16-errors)) |
| `REQ` | `GET /query`, paged ([05 §2.2](../spec/05-relays.md#22-queries)), or SSE ([05 §2.5](../spec/05-relays.md#25-subscriptions)) |
| `EOSE`, `CLOSED` | `event: live`, `closed` |
| `NOTICE` | none |
| `COUNT` | `GET /count`, `hll` ([05 §2.6](../spec/05-relays.md#26-counts)) |
| `AUTH` | `Authorization: Ankh` ([05 §4](../spec/05-relays.md#4-authentication)) |
| NIP-98, on any service | the same; its `u`, `method` and `payload` are `request`, which is optional ([12 §4](../spec/12-http-auth.md#4-one-request)) |
| `pow:` in `OK`, NIP-11's `payments_url` and `fees` | `challenge-required`, with work, or a page to finish, which may ask for a payment, and may be offered before it's needed ([05 §4.1](../spec/05-relays.md#41-challenges)) |
| `auth-required:` | `401` `auth-required` |
| NIP-11 | `GET /info` ([05 §5](../spec/05-relays.md#5-relay-information)): no list of supported features, as every relay has them all, and rules for which records it takes and how long it keeps them |
| `since` on reconnect | `meta.seq`, the order of arrival ([05 §2.5](../spec/05-relays.md#25-subscriptions)) |
| | `409` `key-missing` |

### Filters and queries

One canonical URL form, so CDNs cache shared answers
([05 §2.2](../spec/05-relays.md#22-queries)).

| Nostr filter | Ankh |
| --- | --- |
| `ids`, `authors`, `kinds` | `id`, `author`, `kind` with `$in` |
| `#t`, `#p`, `#e` | `body.topics`, `body.mentions`, `body.parent` or `body.ancestors` |
| `#d` | `slot` |
| `since`, `until` | `published` with `$gte`, `$lte`; for what a relay got since, `meta.seq` |
| `search` | `$text`, `meta.score` |
| `pow:` | `meta.work` |
| (none) | `meta.bytes`, `accept`, `fields` |
| several filters | `$or` |
| `until` paging | `next` → `after` |
| (none) | `$all`, `$nin`, `$ne`, `$not`, `$gt`, `$lt`, `$exists`, `$elemMatch`, `$prefix` |

Every relay supports every operator
([05 §7](../spec/05-relays.md#7-what-every-relay-supports)).

### Joins

A home feed without sending the follow list
([05 §2.3](../spec/05-relays.md#23-joins)):

```json
{ "kind": "<post>",
  "author": {
    "$in":  { "$from": { "kind": "<follow>", "author": "did:key:uoCQVf6g…tppw" }, "$select": "slot" },
    "$nin": { "$from": { "kind": "<mute>",   "author": "did:key:uoCQVf6g…tppw" }, "$select": "slot" } } }
```

### Includes

A feed with its authors' profiles, in one request
([05 §2.9](../spec/05-relays.md#29-includes)). `$select` without `$from`
reads the page itself:

```json
{ "where": { "kind": "<post>" },
  "include": [{ "where": { "kind": "<profile>", "slot": "", "author": { "$in": { "$select": "author" } } } }] }
```

## Keys and identity

The root signs only **key records**
([02](../spec/02-identity.md), [03](../spec/03-keys.md)).

| Nostr | Ankh |
| --- | --- |
| one secp256k1 key | SLH-DSA root, Falcon signing keys |
| leaked nsec | revoke as `compromised`: relays take nothing more from the key, and another signs again what should last ([03 §5](../spec/03-keys.md#5-what-relays-and-clients-do)) |
| NIP-26 | limited keys, `allow` ([03 §1.1](../spec/03-keys.md#11-limited-keys)) |
| `pubkey` | key record, fetched once ([05 §3](../spec/05-relays.md#3-keys)), or with a page by `include` ([05 §2.9](../spec/05-relays.md#29-includes)) |
| NIP-05 | none yet ([to do](todo.md#names)) |

### Signers

One interface, four transports ([07](../spec/07-signers.md)):

| Nostr | Ankh |
| --- | --- |
| NIP-07 | `window.ankh` ([07 §5](../spec/07-signers.md#5-browsers)) |
| NIP-46 | `ankh+signer:`, `ankh+connect:` ([07 §8](../spec/07-signers.md#8-remote-signers)) |
| NIP-55 | Android intents ([07 §7](../spec/07-signers.md#7-android)) |
| NIP-5F | Unix sockets ([07 §6](../spec/07-signers.md#6-unix-sockets)) |
| `window.nostr` | `ankh.signer(identity).nostr`, the same methods, if the signer has a Nostr key for the identity |
| `getPublicKey()` | `connect()`; every call names an identity |
| `signEvent` | `sign` |
| `nip44.encrypt`, `nip44.decrypt` to yourself | the client encrypts, with the public key; `decrypt` takes a record and is allowed by kind ([07 §2.6](../spec/07-signers.md#26-decrypt)) |
| `nip44.decrypt` twice, to open a gift wrap | `decrypt`, once, allowed by the kind inside ([07 §2.6](../spec/07-signers.md#26-decrypt)) |

**You can keep your nsec.** A signer may have a Nostr key for each identity
([07 §2.7](../spec/07-signers.md#27-nostr)): one derived for it, or yours if it
lets you set it. Apps can then post to both, and use Blossom servers. It signs
nothing on Ankh, and nothing yet proves to others that both are you
([to do](todo.md#names)).

## Encryption

| Nostr | Ankh |
| --- | --- |
| NIP-04, NIP-44 to yourself | `encrypted` fields, with a schema, bound to their author, kind and field ([04 §3.3](../spec/04-records.md#33-types), [06 §2.2](../spec/06-encryption.md#22-encrypted-fields)) |
| NIP-04, NIP-44 to others | X-Wing (ML-KEM-768 with X25519) sealing ([06 §2](../spec/06-encryption.md#2-sealing)) |
| NIP-59 gift wrap (kind 1059) | `wrap` by `did:null:null`, unsigned ([06 §3](../spec/06-encryption.md#3-wraps)), or any kind with a `sealed` field ([06 §2.1](../spec/06-encryption.md#21-sealed-fields)) |
| NIP-59 seal (kind 13) | none: sealing needs no sender key, so the wrap is the seal |
| NIP-59 rumor | the record a wrap carries, signed: not deniable ([06 §3](../spec/06-encryption.md#3-wraps)) |
| NIP-17 kind 14 | `message` ([06 §4](../spec/06-encryption.md#4-messages)) |
| NIP-17 kind 15 | a `message` with `media`, its text and files together, each with a `secret` ([06 §5](../spec/06-encryption.md#5-encrypted-files)): `file-type` as `type`, `x` as a `cid`. `encryption-algorithm`, `decryption-key` and `decryption-nonce` are all in `secret`; `ox` is dropped. Files are encrypted in chunks, not whole by AES-GCM, so a bridge decrypts and encrypts them again. Posts can have them too |
| `p` tag on a wrap | `to` |
| `k` tag on a wrap | `kind`, required |
| none: NIP-44 uses the identity's key, which never changes | `key`, the encryption key it's sealed to ([06 §2](../spec/06-encryption.md#2-sealing)) |
| randomized `created_at` | `published` up to 48 hours early |
| recipient deletes a wrap | `deleters` `["body.to"]` ([04 §6](../spec/04-records.md#6-deletion)) |
| NIP-42 AUTH to read wraps | `readers` ([05 §2.8](../spec/05-relays.md#28-readers)) |
| kind 10050 inbox relays | the reader's homes ([14 §3](../spec/14-homes.md#3-publishing)) |
| Marmot | post-quantum MLS, not yet ([to do](todo.md#messages)) |

A wrap is one layer, not two, and carries no key or signature: about 4.7 KB
for a short message, against about 17 KB with a throwaway identity
([rationale](rationale.md#wraps-are-by-nobody)).

## Groups

A space ([10](../spec/10-spaces.md)) is records its owner signs. Any relay can
enforce it; outsiders can't see it exists.

| Nostr | Ankh |
| --- | --- |
| relay + group id | space record ([10 §1](../spec/10-spaces.md#1-the-space-record)) |
| `h` tag | `space` ([10 §2](../spec/10-spaces.md#2-records-in-a-space)) |
| `39001`–`39003` | `member` records ([10 §3](../spec/10-spaces.md#3-members)) |
| none | a moderator's `deletion` of all someone wrote in the space ([10 §4](../spec/10-spaces.md#4-removal)) |
| `9005` | a moderator's `deletion`, or another kind with `deletes` ([10 §4](../spec/10-spaces.md#4-removal)) |
| `9008` | delete the space record ([10 §5](../spec/10-spaces.md#5-deleting-a-space)) |
| NIP-42 reads | `Authorization` ([10 §6.2](../spec/10-spaces.md#62-reading)) |

## Not there yet

- Relay-hint links ([to do](todo.md#links-to-share))
- Media uploads ([to do](todo.md#media-uploads))
- NIP-05 names ([to do](todo.md#names))
- Zaps, wallets

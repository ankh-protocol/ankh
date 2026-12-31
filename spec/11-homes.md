# 11 Homes

An identity names one to three relays as its **homes**. Each holds
everything it publishes in public, and takes what's meant for it. So one relay
that answers is enough to read someone, or reach them. Homes hold its files too.
Which relays an app gets its feeds from is the app's own setting, and isn't published.

```diagram homes
author ── publishes ──▶ first home ── answers ──▶ reader
└── publishes ──▶ second home ── answers ──▶ reader
```

## 1. The `homes` record

One of the protocol's own kinds
([03 §9](03-definitions.md#9-the-protocols-own-kinds)), addressable, with slot
`""`. `relays` are the homes, by their base URLs
([07 §1.1](07-relays.md#11-relay-urls)), the one to try first first:

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<homes>",
  "slot": "",
  "published": "2026-12-01T09:00:00.000Z",
  "updated": "2026-12-01T09:00:00.000Z",
  "body": {
    "relays": ["https://relay.example.com", "https://ankh.example.org"]
  },
  …
}
```

```json definition
{
  "name": "homes",
  "slot": { "type": "string", "max": 0 },
  "expires": "forbidden",
  "body": {
    "type": "object",
    "fields": {
      "relays": { "type": "array", "of": { "type": "url", "max": 512 }, "min": 1, "max": 3, "unique": true }
    },
    "required": ["relays"]
  }
}
```

- **Each home holds every record** its owner publishes (§3). It isn't a list of
  places that might have some of it.
- **Those that store files hold the owner's files** too
  ([14 §9](14-files.md#9-what-clients-do)). Whether one does is in its `/info`
  ([14 §7](14-files.md#7-what-it-says-of-itself)), and not in this record.
- **One may be for files alone** ([07 §5.1](07-relays.md#51-relays-for-files-alone)), for
  whoever wants their files elsewhere. It holds no records, so no rule here on records is
  about it. At least one home SHOULD hold records, and those that do SHOULD come first.
- Clients MUST ignore entries that aren't `https` base URLs.
- **Homes are the person's, not an app's.** A client MUST NOT change them
  unless the user asks it to. It MAY suggest some to a user who has none. It
  MUST NOT add relays only because it reads from them.

## 2. Finding them

The record goes where its author's key records go, so whoever has something by
an author can ask the same relay for their homes:

```json query
{ "where": { "author": "<identity>", "kind": "<homes>", "slot": "" } }
```

- **Clients** that publish a key record to a relay SHOULD publish the current
  `homes` record there too.
- **Relays** take it from any identity whose key records they hold, whatever
  their rules say ([10 §1.1](10-policy.md#11-which-records-it-takes)), and MUST
  keep it as long as those.
- Of several relays' answers, take the current version
  ([04 §1](04-versions.md#1-addresses-and-versions)). An old one still leads on: a home
  that was left has the record that says where its author went (§5).
- With only an identity and no record of theirs, ask the relays you know. So
  whatever names someone SHOULD say more: a link's `relay`
  ([02 §5.3](02-records.md#53-links)), and `relays` in `refs`
  ([References](../kinds/fields.md#references)), SHOULD be homes of the
  record's author.

An identity without the record has no homes. Clients read it from the relays
where they found it, and send there what's meant for it.

## 3. Publishing

Where a record goes depends on what it is:

| Record | Goes to |
| --- | --- |
| Any but those below | Each of its author's homes, and if anyone may read it, any relays the app uses |
| One meant for others too, as its kind says: those it names in `mentions` ([Mentions](../kinds/fields.md#mentions)), or whom it follows ([Follow](../kinds/follow.md)) | Also each of those people's homes |
| Sealed or by nobody, for a reader ([Wrap](../kinds/wrap.md)) | Each of the reader's homes, instead of its author's |
| Of a kind that names its relays, such as a connection's messages ([Connection message](../kinds/connection-message.md)), or that belongs to something which does, such as a [Room](../kinds/room.md) or a log ([Storage and slots](../kinds/design.md#storage-and-slots)) | Those relays |
| One only for those it's to, as its kind says ([Report](../kinds/report.md)) | Where its kind says, and nowhere else |

New versions and deletions go wherever the record went, other people's homes
among them. A scheduled record waits on each relay it's to go to
([07 §7.4](07-relays.md#74-what-clients-do)).

No record goes to a home for files alone. A client that hasn't read a home's `/info`
learns that it's one when it refuses.

**To the author's homes:**

- An edit says what it replaces to each home
  ([07 §2.1](07-relays.md#21-replacing-a-version)), one after another until
  one takes it, then to the rest. If a later one answers `conflict` with an
  edit the first lacks, the client takes that in, and publishes the result to
  all of them.
- A record is published once one home has it. The client SHOULD keep trying
  the others until each does.
- If a home stays unreachable, or refuses something for good, it no longer
  holds everything. The client SHOULD tell the user, and offer to replace it.
  Whoever writes to a home is the first to know that it's gone.

**To other people's homes:**

- It's a courtesy. A client MAY try once, MAY give up if asked to meet a
  challenge ([10 §2](10-policy.md#2-challenges)), and MAY limit how many
  people it does so for.
- The home may refuse what its rules don't take, as any relay may.
- A comment then is found where the thread's author is read, whoever wrote it.

## 4. Reading

**Someone's records:** ask one home. If it fails, is slow, or answers `unsupported`, as
one for files alone does, ask the next.
Clients MUST NOT wait for every home before showing what one sent.
[Several relays](../docs/several-relays.md) says how to ask more than one without
getting everything twice.

**A feed** comes from the few relays the app uses, not from the homes of
everyone in it. Clients SHOULD NOT connect to the homes of all whom a user
follows to show a feed. Homes are for what those relays lack:

- A profile or thread the user opens, and records that others refer to.
- Now and then, in the background, whoever the user follows: what they
  published, and their key records ([01 §8](01-keys.md#8-what-relays-and-clients-do)).
  A relay can leave out both. A client MAY publish what was missing to the
  app's relays, since anyone can.

**What others sent the user** is on the user's homes, so an app reads
notifications ([Feeds and notifications](../kinds/feeds.md)) and private
messages from them. Ask each, as a sender may have reached only one, and show
what comes first. To hear of it while closed, it registers with each for push
notifications ([13](13-push.md)).

**Relays** MAY do the same for their users, and get from the homes of those
they follow what they lack, by syncing ([07 §6](07-relays.md#6-syncing)). They check it as if published to
them ([07 §2](07-relays.md#2-publishing-records)).

## 5. Choosing and changing homes

A relay suits as a home if its rules take the user's records, of any kind, and
keep them `"forever"` ([10 §1.1](10-policy.md#11-which-records-it-takes)), or if it's
for files alone. One that takes only some kinds, such as profiles, doesn't: readers
would take what it lacks for what was never published.

Clients SHOULD check that before they suggest it. They SHOULD suggest a second
home, run by someone else, and SHOULD see that one of the homes stores files.

To move:

1. Copy everything to the new home: key records first, then grants
   ([01 §11](01-keys.md#11-grants)), then every other record,
   from an old home or from the user's own copy
   ([01 §8](01-keys.md#8-what-relays-and-clients-do)). What others signed by a
   grant takes their key records too. It takes nothing signed
   with a compromised key, or by a grant that has ended. If it asks for more work than a record has, the client
   does that and sends the same record: nothing is signed again
   ([02 §7](02-records.md#7-proof-of-work)).
2. Schedule on it what is scheduled on an old one
   ([07 §7](07-relays.md#7-scheduled-records)).
3. If the old home stores files, have those that will store them keep them all
   ([14 §9](14-files.md#9-what-clients-do)).
4. Publish the new `homes` record to the new homes, the old ones, and the
   other relays that have the user's key records.

In that order, no reader finds a home that lacks something. An old home that
doesn't cooperate can't stop it: the record is on other relays, and the user
has a copy.

## 6. Security considerations

- **A home can leave things out,** or go away. Another home, and the relays
  that apps use, are what show it. With one home, only the latter do.
- **A home can be a trap.** Anyone may list any URL, to learn the network
  addresses of those who read them, or to have others send requests to it.
  Clients SHOULD NOT contact the homes of strangers until the user opens
  something of theirs, and relays that fetch from homes MUST NOT connect to
  private or loopback addresses.
- **A stolen signing key** without limits can publish a `homes` record, and so
  can an app allowed to sign them. Another key or app replaces it, or the root undoes
  it ([01 §8.1](01-keys.md#81-undoing-what-a-stolen-key-did)).
- **A home added after a theft** got everything later than `since`, so it undoes all that
  the stolen key signed. The one before has it still. Clients SHOULD say so before
  someone drops that one.
- Homes are public, and tell others which relays someone relies on.

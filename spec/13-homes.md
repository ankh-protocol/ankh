# 13 Homes

An identity names one to three relays as its **homes**. Each holds
everything it publishes in public, and takes what's meant for it. So one relay
that answers is enough to read someone, or reach them. Homes hold its files too.
They SHOULD also get what those they're a home to follow publish, so that a feed is there too
(§4.1). Which other relays an app reads from is its own setting, and isn't published.

```diagram homes
author ── publishes ──▶ first home ── answers ──▶ reader
└── publishes ──▶ second home ── answers ──▶ reader
```

## 1. The `homes` record

One of the protocol's own kinds
([03 §9](03-definitions.md#9-the-protocols-own-kinds)), addressable, with slot
`""`. `relays` are the homes, by their URLs
([07 §1.1](07-relays.md#11-relay-urls)), the one to try first first:

```json record
{
  "author": "did:key:uoCQVf6g…tppw",
  "kind": "<homes>",
  "slot": "",
  "published": "2026-12-01T09:00:00.000Z",
  "updated": "2026-12-01T09:00:00.000Z",
  "body": {
    "relays": ["https://relay.example.com/", "https://ankh.example.org/"]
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
  ([11 §9](11-files.md#9-what-clients-do)). Whether one does is in its information document
  ([11 §7](11-files.md#7-what-it-says-of-itself)), and not in this record.
- **One may be for files alone** ([07 §5.1](07-relays.md#51-relays-for-files-alone)), for
  whoever wants their files elsewhere. It holds no records, so no rule here on records is
  about it. At least one home SHOULD hold records, and those that do SHOULD come first.
- Clients MUST ignore entries that aren't relays' URLs, or aren't `https`.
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

No record goes to a home for files alone. A client learns that it's one from its
information document, or when it refuses.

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

**A feed** comes from the user's own homes, if one of them says that it gets
what those the user follows publish (§4.1), and from a few other relays the
app uses, if it uses any, such as for what's popular. Clients SHOULD NOT connect to the homes of
all whom a user follows to show a feed. Those are for what's still lacking:

- A profile or thread the user opens, and records that others refer to.
- Now and then, in the background, whoever the user follows: what they
  published, and their key records ([01 §8](01-keys.md#8-what-relays-and-clients-do)).
  A relay can leave out both. A client MAY publish what was missing to the
  relays that lack it, since anyone can.

**What others sent the user** is on the user's homes, so an app reads
notifications ([Feeds and notifications](../kinds/feeds.md)) and private
messages from them. Ask each, as a sender may have reached only one, and show
what comes first. To hear of it while closed, it registers with each for push
notifications ([12](12-push.md)).

### 4.1 What a home gets for its users

A relay's **users** are the identities whose current `homes` name it, or those of them it
lets in. For them it SHOULD follow whom they follow: get what those people publish
from their homes, by syncing ([07 §6](07-relays.md#6-syncing)). Its information document
([10 §1](10-policy.md#1-relay-information)) says so in `follows`:

```json info
{
  "path": "",
  "follows": {
    "by": [{ "$from": { "kind": "<follow>" }, "$select": "body.subject" }],
    "max": 2000,
    "keep": 30
  }
}
```

| Member | Meaning | Absent |
| --- | --- | --- |
| `by` | Whom a user follows: the identities that any of these subqueries ([08 §8](08-queries.md#8-joins)) finds, with the user as `author` in its `$from`. At least one. `$from` has no `author`, and is a filter on one record ([03 §5.17](03-definitions.md#517-filter)) | required |
| `max` | The most people it follows for one user, who are those of the latest records that `by` finds | no limit |
| `keep` | Days it keeps what it gets, at least, or `"forever"` | `"forever"` |
| `restricted` | Whether it does so only for users it lets in | `false` |

**What it gets** is every record that they published, that anyone may read, and that
the relay's rules take ([10 §1.1](10-policy.md#11-which-records-it-takes)):

- It goes one step, and no further. Whom those people follow isn't its concern.
- When it starts to follow someone, it SHOULD get what they published in the last
  30 days, or in as many as it keeps, and all with an empty slot, such as a profile,
  however old.
- Someone who has the relay as a home isn't followed: what they publish goes there anyway (§3).
- Where someone's homes are, it finds as anyone does (§2). It SHOULD also ask the
  relays named beside whoever is followed ([References](../kinds/fields.md#references)),
  and the other homes of the user who follows them.

**Each of these records is a copy.** It's checked as if published there
([07 §2](07-relays.md#2-publishing-records)), and is found by queries like any other. But:

- The relay takes it whether or not it lets in the author (`restricted`), and with whatever
  `work` it has. Neither was asked of its author by this relay.
- It's kept as `follows` says, not as the rule for it does. What has an empty slot, or
  deletes others, is kept as long as its author is followed.
- Once nobody there follows its author, the relay SHOULD drop it. It no longer hears
  what they delete.
- If someone publishes it there too, and the rules take it, it's a copy no more.

**How it follows:**

- **Each author at one home**, whoever of its users follows them. It SHOULD choose one of
  their homes at random, not the first, or the largest homes would have to send nearly
  everything. If that one stops answering, it goes on with another.
- **It SHOULD compare with another of their homes** now and then
  ([07 §6.2](07-relays.md#62-comparing)), or it wouldn't notice what the one left out.
- **From where it was.** After a break, it goes on from the last `meta.seq` that it read,
  soon, and waits longer each time that fails. It MUST wait as long as `Retry-After` says.
- **Its users first.** A relay that is short of time does what they ask, then answers
  other relays, and then takes copies. None are lost by waiting.
- It MAY follow people only for users who read there lately, and limit how much it takes of one author.

## 5. Choosing and changing homes

A relay suits as a home if its rules take the user's records, of any kind, and
keep them `"forever"` ([10 §1.1](10-policy.md#11-which-records-it-takes)), or if it's
for files alone. One that takes only some kinds, such as profiles, doesn't: readers
would take what it lacks for what was never published.

Clients SHOULD check that before they suggest it. They SHOULD suggest a second
home, run by someone else, and SHOULD see that one of the homes stores files.

To move:

1. Copy everything to the new home: key records first, then every other record,
   from an old home or from the user's own copy
   ([01 §8](01-keys.md#8-what-relays-and-clients-do)). It takes nothing signed
   with a compromised key. If it asks for more work than a record has, the client
   does that and sends the same record: nothing is signed again
   ([02 §7](02-records.md#7-proof-of-work)).
2. Schedule on it what is scheduled on an old one
   ([07 §7](07-relays.md#7-scheduled-records)).
3. If the old home stores files, have those that will store them keep them all
   ([11 §9](11-files.md#9-what-clients-do)).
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
- **Anyone can name a relay as a home,** and follow thousands of people, to fill its
  disk with what they publish. A relay that anyone can use SHOULD limit for whom it
  follows, how many, and how much it keeps in all.
- **A home that leaves things out of what it gets** shows its user a feed that lacks them,
  as any relay can. The user's other homes have their own copies, from elsewhere.
- **A stolen signing key** without limits can publish a `homes` record, and so
  can an app allowed to sign them. Another key or app replaces it, or the root undoes
  it ([01 §8.1](01-keys.md#81-undoing-what-a-stolen-key-did)).
- **A home added after a theft** got everything later than `since`, so it undoes all that
  the stolen key signed. The one before has it still. Clients SHOULD say so before
  someone drops that one.
- Homes are public, and tell others which relays someone relies on.

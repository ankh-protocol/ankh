# 14 Homes

**TL;DR:** an identity names one to three relays as its **homes**. Each holds
everything it publishes in public, and takes what's meant for it. So one relay
that answers is enough to read someone, or reach them. Which relays an app gets
its feeds from is the app's own setting, and isn't published.

## 1. The `homes` record

Addressable kind `homes`, slot `""`
([04 §7](04-records.md#7-kinds-this-specification-defines)). `relays` lists
the homes' base URLs ([05 §1.1](05-relays.md#11-relay-urls)), the one to try
first first.

```json
{
  "kind": "<homes>",
  "slot": "",
  "body": { "relays": ["https://relay.example.com", "https://ankh.example.org"] },
  …
}
```

```json
{
  "name": "homes",
  "storage": "addressable",
  "slot": { "type": "string", "max": 0 },
  "space": "forbidden",
  "confirm": true,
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

- **Each home holds everything** its owner publishes (§3). It isn't a list of
  places that might have some of it.
- Clients MUST ignore entries that aren't `https` base URLs.
- `confirm`: signers ask every time ([07 §2.3](07-signers.md#23-sign)).
- **Homes are the person's, not an app's.** A client MUST NOT change them
  unless the user asks it to. It MAY suggest some to a user who has none. It
  MUST NOT add relays only because it reads from them.

## 2. Finding them

The record goes where its author's key records go, so whoever has something by
an author can ask the same relay for their homes:

```json
{ "where": { "author": "<identity>", "kind": "<homes>", "slot": "" } }
```

- **Clients** that publish a key record to a relay SHOULD publish the current
  `homes` record there too.
- **Relays** take it from any identity whose key records they hold, whatever
  their rules say ([05 §5.1](05-relays.md#51-which-records-it-takes)), and MUST
  keep it as long as those.
- Of several relays' answers, take the current version
  ([04 §4.1](04-records.md#41-addresses)). An old one still leads on: a home
  that was left has the record that says where its author went (§5).
- With only an identity and no record of theirs, ask the relays you know.
  Links SHOULD say more: in `refs`, `relays`
  ([04 §4.3](04-records.md#43-references-to-records)) SHOULD be homes of the
  record's author.

An identity without the record has no homes. Clients read it from the relays
where they found it, and send there what's meant for it.

## 3. Publishing

Where a record goes depends on what it is:

| Record | Goes to |
| --- | --- |
| Public | Each of its author's homes, and any relays the app uses |
| One that names others in `mentions` ([08 §2](08-conventions.md#2-common-fields)), such as a comment, or in its slot, as a follow does ([13 §2](13-social.md#2-follows)) | Also each of those people's homes |
| Sealed or by nobody, for a reader ([06 §3](06-encryption.md#3-wraps)) | Each of the reader's homes, instead of its author's |
| In a space | The space's `relays` ([10 §1](10-spaces.md#1-the-space-record)), and nowhere else |
| Of a kind that names its relays, such as a channel's messages ([09](09-channels.md)), an `auth` record, or a log ([08 §4](08-conventions.md#4-storage-references-and-slots)) | Those relays |

New versions and deletions go wherever the record went, other people's homes
among them.

**To the author's homes:**

- A record is published once one home has it. The client SHOULD keep trying
  the others until each does.
- If a home stays unreachable, or refuses something for good, it no longer
  holds everything. The client SHOULD tell the user, and offer to replace it.
  Whoever writes to a home is the first to know that it's gone.

**To other people's homes:**

- It's a courtesy. A client MAY try once, MAY give up if asked to meet a
  challenge ([05 §4.1](05-relays.md#41-challenges)), and MAY limit how many
  people it does so for.
- The home may refuse what its rules don't take, as any relay may.
- A comment then is found where the thread's author is read, whoever wrote it.

## 4. Reading

**Someone's records:** ask one home. If it fails or is slow, ask the next.
Clients MUST NOT wait for every home before showing what one sent.

**A feed** comes from the few relays the app uses, not from the homes of
everyone in it. Clients SHOULD NOT connect to the homes of all whom a user
follows to show a feed. Homes are for what those relays lack:

- A profile or thread the user opens, and records that others refer to.
- Now and then, in the background, whoever the user follows: what they
  published, and their key records ([03 §5](03-keys.md#5-what-relays-and-clients-do)).
  A relay can leave out both. A client MAY publish what was missing to the
  app's relays, since anyone can.

**What others sent the user** is on the user's homes, so an app reads
notifications ([13 §7](13-social.md#7-feeds)) and private messages from them.
Ask each, as a sender may have reached only one, and show what comes first.

**Relays** MAY do the same for their users, and get from the homes of those
they follow what they lack, by subscriptions
([05 §2.5](05-relays.md#25-subscriptions)). They check it as if published to
them ([05 §2.1](05-relays.md#21-publishing-records)).

## 5. Choosing and changing homes

A relay suits as a home if its rules take the user's records, of any kind, and
keep them `"forever"` ([05 §5.1](05-relays.md#51-which-records-it-takes)).
Clients SHOULD check that before they suggest it, and SHOULD suggest a second
home, run by someone else.

To move:

1. Copy everything to the new home: key records first, then every other record,
   from an old home or from the user's own copy
   ([03 §5](03-keys.md#5-what-relays-and-clients-do)). It takes nothing signed
   with a compromised key.
2. Publish the new `homes` record to the new homes, the old ones, and the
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
- **A stolen signing key** without limits can publish a `homes` record.
  `confirm` binds signers, not thieves. Another key replaces it
  ([03 §5.1](03-keys.md#51-after-a-compromise-non-normative)).
- Homes are public, and tell others which relays someone relies on.

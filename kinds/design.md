# Designing a kind

Kinds SHOULD name, store and index things alike, so that clients can
show kinds they don't know and one query works across many. Relays enforce none
of it; the kinds defined here follow it. How definitions are written is in
[03](../spec/03-definitions.md).

In short:

1. Look for a kind that does it already ([All kinds](README.md)). Two kinds for one thing
   split its readers.
2. Decide what each author can have only one of. That's the slot
   ([below](#storage-and-slots)).
3. Use the [Shared fields](fields.md) for what they mean, and
   [Media and emoji](media.md) for files.
4. Index what people will ask for, and nothing else ([below](#indexes)).
5. Say what it's for and what its fields mean, on a page with its definition,
   as [Post](post.md) is.

## Names

- **camelCase** ([02 §3](../spec/02-records.md#3-the-body)): `durationMs`.
- Plurals for arrays (`mentions`, `ancestors`), singular otherwise (`parent`).
- **Units in the name** when not obvious: `durationMs`, `distanceM`. `size`
  is bytes. No floats: integers in a unit small enough (msat, cents, ms, m).
- **A kind's `name` says what it is without its page**, as people see it alone: a signer
  asks whether an app may sign one. So it's `podcast-episode`, as an `episode` could be of
  anything. Lowercase, with hyphens.
- **A part of something starts with what it's part of**: `badge-award`, `poll-vote`,
  `app-release`. What everyone calls it stays as it is (`post`, `message`, `rsvp`).
- A union's variants ([03 §5.16](../spec/03-definitions.md#516-union)) are named for
  what they hold (`image`, `poll`, `link`).
- `source` isn't a field for what a record is a copy of, as every record can say that
  itself ([02 §2.10](../spec/02-records.md#210-source)). In a body it's where the source
  code is, as in an [App](app.md).
- Members added to open bodies or objects: names that won't collide
  (`dittoTheme`, not `theme`).

## Storage and slots

- **Make kinds addressable** by default. Regular only when records must
  never change: kinds that delete ([04 §5](../spec/04-versions.md#5-deletion)),
  authentications ([09](../spec/09-authentication.md)), and what others' records
  answer for good, such as a [Poll](poll.md) that people vote in; and for what happens once,
  such as a payment ([Tip](tip.md)).
- **A log**, whose readers must all take the same records in the same order,
  is a regular kind with `expires` `forbidden` and `deleters` `[]`, so none
  goes missing. It names one relay, and is read there by `meta.seq`
  ([02 §4.2](../spec/02-records.md#42-metaseq)), as each relay has its own order.
- A field that refers to something holds its **URI**, as a `url`
  ([02 §5.2](../spec/02-records.md#52-referring-to-things)): a record's `ankh:`
  URI, or a web page's, a Nostr event's, a book's. What else the record knows
  of a URI (the version seen, relay hints, a preview) goes in `refs`
  ([References](fields.md#references)).

  A record's own people (its author, whom it's to) are
  `identity`. The people a body talks about are URIs, in
  `mentions`, so an account elsewhere is named as an Ankh identity is.
  They're told of the record ([Notifications](feeds.md#notifications)), so a kind of which
  nobody should be told has no `mentions`: a [Poll vote](poll-vote.md).
- **A kind about one target** has one record per author and target, and
  deleting it undoes it ([03 §3.2](../spec/03-definitions.md#32-slot)):
  - If the target can only be an identity, it can be the slot itself.
  - If it can be anything with a URI, it's in `subject`, and the slot is a
    `cid` made `from` `["body.subject"]`: reactions, reposts, follows. One kind
    is for people, records and the rest of the web alike. The URI itself may
    not fit a slot.
  - If there's one for each target in each place, it's made `from` both: a [Standing](standing.md).

- **Several things that belong together go in one record**, as what's on a [List](list.md) and
  the emoji of an [Emoji pack](emoji-pack.md) do: it comes whole, in its order, with one signature. Each has a record of its own only if
  they're many without end, or change all the time from several devices, as with a [Follow](follow.md).

| Pattern | Slot | Examples |
| --- | --- | --- |
| One per author | `""` | profiles, settings, homes |
| Named | author's choice; for links, a pattern like `[a-z0-9]+(-[a-z0-9]+)*` | articles, lists, sites, podcasts |
| One per target | the target's identity; or made from `subject`, and what else there's one for each of | standings, reactions, reposts, follows, labels, votes, RSVPs, reviews |
| New each time | random, unique among the author's slots of the kind | posts, comments, messages, events, tracks, ads, mutes, reports, drafts |

**New-each-time slots** SHOULD be 13 random characters from lowercase base32
(`a`–`z`, `2`–`7`; [05 §2](../spec/05-encoding.md#2-hashing)), 65 bits. Their
kinds take any 1 to 128 letters, digits, `-`, `.`, `_` and `~`, which a URI has
as they are, so an id from elsewhere can be one, such as a bridge's.
Reusing one overwrites a record
([04 §1](../spec/04-versions.md#1-addresses-and-versions)).

## Indexes

- `exact`: `mentions`, `topics`, `labels`, and every URI queries follow (`parent`,
  `ancestors`, `quote`, `subject`…). Never `refs`.
- `prefix` + `text`: names, titles. `text`: `content`, `summary`.
- `exact` what people filter by (`topics`, `start`, `amount`); add `sort` for
  what they sort by. Nothing else: indexes cost every relay and can't change
  without a new kind.

## Patterns

Use `pattern` ([03 §5.1](../spec/03-definitions.md#51-string)) for fixed forms: codes,
hashes, slugs, foreign IDs. Never for human text.

## Kinds over time

- Kinds never change. To change one, make a new one, say on the old one's page
  what replaced it, and read both with `{"kind": {"$in": [<old>, <new>]}}`.
- For extensibility without a new kind, leave a body, object or union
  open ([03 §5.13](../spec/03-definitions.md#513-object)). Extras are stored
  but not checked or indexed, and a misspelled field is one. So leave open what
  many apps show in ways of their own, such as a [post](post.md), and keep
  closed what software acts on, such as an [app release](app-release.md).
- **Clients that edit a record MUST keep the fields they don't know.**

## Private data

What an app keeps for its user alone (settings, drafts, notes) goes in a
kind of its own, in an `encrypted` field
([03 §5.19](../spec/03-definitions.md#519-encrypted)):

- **The kind is what people allow apps to decrypt**
  ([12 §4](../spec/12-signers.md#4-permissions)). Name it for the app and what's in it,
  `example-notes` not `data`. What is more sensitive than the rest gets its own
  kind, so allowing settings never allows passwords.
- What several apps share, such as
  [Private bookmark](private-bookmark.md)s and [Draft](draft.md)s, has one kind for
  all of them.
- Give it `readers` `["author"]` ([08 §12](../spec/08-queries.md#12-readers)), so
  nobody but relays learns the record exists. They still see its kind, slot and
  times.
- **Its slot MUST NOT tell what's private.** Deletions are public, and show the
  slot of what they delete ([04 §5](../spec/04-versions.md#5-deletion)). So one that
  is about a person or a thing has a random slot, not one made from its target,
  which anyone could guess and check, as a [Mute](mute.md#writing) and a
  [Private follow](private-follow.md#writing) do.
- What a relay is to use for its user, such as whom to leave out, it has to read.
  That goes in an indexed field, not an `encrypted` one, still with `readers`
  `["author"]`: only the author's own queries can join it.
- Leave `of` open (`open` `true`): the app can add members without a new
  kind, which people would have to allow again.

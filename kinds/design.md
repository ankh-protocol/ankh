# Designing a kind

**TL;DR:** how kinds SHOULD name, store and index things, so that clients can
show kinds they don't know and one query works across many. Relays enforce none
of it; the kinds defined here follow it. How definitions are written is in
[02](../spec/02-definitions.md).

In short:

1. Look for a kind that does it already ([All kinds](README.md)). Two kinds for one thing
   split its readers.
2. Decide what each author can have only one of. That's the slot
   ([below](#storage-and-slots)).
3. Use the [Shared fields](fields.md) for what they mean, and
   [Media and emoji](media.md) for files.
4. Index what people will ask for, and nothing else ([below](#indexes)).
5. Publish a [Kind info](kind-info.md) for it.

## Names

- **camelCase** ([01 §3](../spec/01-records.md#3-the-body)): `durationMs`.
- Plurals for arrays (`mentions`, `ancestors`), singular otherwise (`parent`).
- **Units in the name** when not obvious: `durationMs`, `distanceM`. `size`
  is bytes. No floats: integers in the smallest unit (msat, cents, ms, m).
- Kind `name`s: lowercase, hyphenated, Nostr's name where there is one
  (`post`, `reaction`, `repost`, `article`).
- A tagged union's tag ([02 §5.16](../spec/02-definitions.md#516-union)) is `variant`;
  variants are named for what they hold (`image`, `poll`, `link`).
- Members added to open bodies or objects: names that won't collide
  (`dittoTheme`, not `theme`).

## Storage and slots

- **Make kinds addressable** by default. Regular only when records must
  never change: kinds that delete ([04 §5](../spec/04-versions.md#5-deletion)),
  authentications ([07](../spec/07-authentication.md)).
- **A log**, whose readers must all take the same records in the same order,
  is a regular kind with `expires` `forbidden` and `deleters` `[]`, so none
  goes missing. It names one relay, and is read there by `meta.seq`
  ([01 §4.3](../spec/01-records.md#43-metaseq)), as each relay has its own order.
- A field that refers to something holds its **URI**, as a `url`
  ([01 §5.2](../spec/01-records.md#52-referring-to-things)): a record's `ankh:`
  URI, or a web page's, a Nostr event's, a book's. What else the record knows
  of a URI (the version seen, relay hints, a preview) goes in `refs`
  ([References](fields.md#references)).

  A record's own people (its author, a space's members, the identity a
  follow is of) are `identity`. The people a body talks about are URIs, in
  `mentions`, so an account elsewhere is named as an Ankh identity is.
- **A kind about one target** has one record per author and target, and
  deleting it undoes it ([02 §3.3](../spec/02-definitions.md#33-slot)):
  - If the target can only be an identity, or only a kind, it's the slot: a
    [follow](follow.md), a space's member, `kind-info`.
  - If it can be anything with a URI, it's in `subject`, and the slot is a
    `cid` made `from` `["body.subject"]`: reactions, reposts, reports. One kind
    is for people, records and the rest of the web alike. The URI itself may
    not fit a slot.

| Pattern | Slot | Examples |
| --- | --- | --- |
| One per author | `""` | profiles, settings, homes |
| Named | author's choice; for links, a pattern like `[a-z0-9]+(-[a-z0-9]+)*` | articles, lists |
| One per target | the target's identity; or made from `subject` | follows; reactions, reposts |
| New each time | random, unique among the author's slots of the kind | posts, comments, messages |

**New-each-time slots** SHOULD be 13 random characters from lowercase base32
(`a`–`z`, `2`–`7`; [13 §2](../spec/13-encoding.md#2-hashing)), 65 bits.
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

Use `pattern` ([02 §5.1](../spec/02-definitions.md#51-string)) for fixed forms: codes,
hashes, slugs, foreign IDs. Never for human text.

## Kinds over time

- Publish a `kind-info` for every kind
  ([Kind info](kind-info.md)): `title`, `summary`, field
  meanings, `fallback`.
- Kinds never change. To change one: new definition, `replaces` ↔
  `replacedBy`, then `deprecated`. Read both with
  `{"kind": {"$in": [<old>, <new>]}}`.
- For extensibility without a new kind, leave a body, object or tagged union
  open ([02 §5.13](../spec/02-definitions.md#513-object)). Extras are stored
  but not checked or indexed.

## Private data

What an app keeps for its user alone (settings, drafts, notes) goes in a
kind of its own, in an `encrypted` field
([02 §5.18](../spec/02-definitions.md#518-encrypted)):

- **The kind is what people allow apps to decrypt**
  ([12 §3](../spec/12-signers.md#3-permissions)). Name it for the app and what's in it,
  `example-notes` not `data`. What is more sensitive than the rest gets its own
  kind, so allowing settings never allows passwords.
- What several apps share, such as private bookmarks, has one kind for all of
  them.
- Give it `readers` `["author"]` ([06 §12](../spec/06-queries.md#12-readers)), so
  nobody but relays learns the record exists. They still see its kind, slot and
  times.
- Leave `of` open (`closed` `false`): the app can add members without a new
  kind, which people would have to allow again.

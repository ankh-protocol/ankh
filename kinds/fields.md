# Shared fields

The names, types and indexes that kinds SHOULD use for what many of
them have, so one query (`{"body.mentions": <me>}`) works across kinds.

## All of them

Use these names, types and indexes for these meanings, and not for others:

| Field | Type | Index | Meaning |
| --- | --- | --- | --- |
| `content` | `string` | `text` | Main text. Plain, unless its kind says [Markdown](#markdown). |
| `title` | `string` | `prefix`, `text` | Title of a work. Always plain. |
| `name` | `string` | `prefix`, `text` | Name of a person, group or thing; a file's, with its extension ([Media and emoji](media.md)). |
| `summary` | `string` | `text` | A sentence or two about it. Always plain. |
| `mentions` | `array` of URI, `unique` | `exact` | People named, by URI ([Mentions](#mentions)); clients notify them. |
| `facets` | `array` of facets ([Facets](#facets)) | | Mentions, links, topics, custom emoji and styles in `content`, by code points. |
| `emojis` | `array` of `emoji` ([Custom emoji](media.md#custom-emoji)) | | Custom emoji that `facets` or `reactions` name, or that a pack has. |
| `topics` | `array` of `string`, `unique` | `exact` | Hashtags: lowercase, no `#`; letters, digits, `_`, and the signs some scripts write words with, such as `・` and the zero-width joiners. |
| `parent` | URI ([Storage and slots](design.md#storage-and-slots)) | `exact` | What this directly answers. |
| `ancestors` | `array` of URI, `unique` | `exact` | Everything above it in its thread, first first, `parent` last. |
| `depth` | `integer`, `min` 1 | `exact`, `sort` | How far below the first of its thread: 1 for a reply to it. |
| `quote` | URI | `exact` | What it quotes. |
| `subject` | URI | `exact` | The one thing this is about, from which its slot is made, unless that would tell what is private ([Storage and slots](design.md#storage-and-slots)). |
| `refs` | `array` of refs ([References](#references)) | | What else is known of the URIs it names: the versions seen, where to find them, previews. |
| `languages` | `array` of `string`, `unique` | `exact` | BCP 47 tags ([RFC 5646](https://www.rfc-editor.org/rfc/rfc5646)) of `content`, the main one first: `en`, `pt-BR` ([Languages](#languages)). |
| `labels` | `array` of `string`, `unique` | `exact` | What its author says it is, to hide or mark it by ([Labels](#labels)). |
| `links` | `array` of `{url, title}` | | Related web pages, the main one first, each with what to call it, if not its host. |
| `location` | `string` | | Where a person or thing is, in words: `Lisbon`. |
| `image` | `image` ([Media and emoji](media.md)) | | The one image that stands for it. |
| `media` | `array` of `media` ([Media and emoji](media.md)) | `exact`, on `variant` | Attached files, in order. |
| `start`, `end` | `timestamp` | `exact` | When, in UTC ([05 §7](../spec/05-encoding.md#7-timestamps)). |
| `timezone` | `string` | | IANA zone to show times in: `America/Chicago`. |
| `geohash` | `string`, with a pattern | `exact`, `prefix` | [Geohash](https://en.wikipedia.org/wiki/Geohash); `$prefix` finds what's near. |
| `credits` | `array` of `{name, role, uri}` | `prefix`, `text` on `name`; `exact` on `uri` | Who made a work, or is in it ([Credits](#credits)). |
| `identifiers` | `array` of URI, `unique` | `exact` | What a thing is known by elsewhere ([Identifiers](#identifiers)). |
| `released` | `timestamp` | `exact`, `sort` | When a work first came out, at midnight UTC of its date. `published` is when its record was. |
| `price` | `{amount, currency}` | `exact`, `sort` on `amount`; `exact` on `currency` | What's asked for it ([Money](#money)). |

Typical constraints, `image` being the type in [Media and emoji](media.md):

```json type.fields
{
  "content": { "type": "string", "max": 100000, "index": ["text"] },
  "title": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
  "mentions": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 128, "unique": true, "index": ["exact"] },
  "topics": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}_\u00b7\u05be\u05f3\u05f4\u0f0b\u0f0c\u200c\u200d\u3003\u301c\u309b\u309c\u30a0\u30fb\ua67e\uff5e]+" }, "max": 32, "unique": true, "index": ["exact"] },
  "parent": { "type": "url", "max": 2048, "index": ["exact"] },
  "subject": { "type": "url", "max": 2048, "index": ["exact"] },
  "ancestors": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 32, "unique": true, "index": ["exact"] },
  "refs": {
    "type": "array",
    "of": {
      "type": "object",
      "fields": {
        "uri": { "type": "url", "max": 2048 },
        "id": { "type": "id" },
        "relays": { "type": "array", "of": { "type": "url", "max": 2048 }, "min": 1, "max": 4, "unique": true },
        "protocol": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" },
        "title": { "type": "string", "min": 1, "max": 256 },
        "summary": { "type": "string", "max": 1000 },
        "image": { "type": "ref", "to": "image" }
      },
      "required": ["uri"]
    },
    "max": 64
  },
  "languages": { "type": "array", "of": { "type": "string", "max": 35, "pattern": "[a-z]{2,8}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(-([a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*" }, "max": 8, "unique": true, "index": ["exact"] },
  "labels": { "type": "array", "of": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" }, "max": 16, "unique": true, "index": ["exact"] },
  "links": { "type": "array", "of": { "type": "object", "fields": { "url": { "type": "url", "max": 2048 }, "title": { "type": "string", "min": 1, "max": 128 } }, "required": ["url"] }, "max": 16 },
  "geohash": { "type": "string", "min": 1, "max": 12, "pattern": "[0-9b-hjkmnp-z]+", "index": ["exact", "prefix"] },
  "credits": {
    "type": "array",
    "of": {
      "type": "object",
      "fields": {
        "name": { "type": "string", "min": 1, "max": 256, "index": ["prefix", "text"] },
        "role": { "type": "string", "max": 64, "pattern": "[a-z0-9]+(-[a-z0-9]+)*" },
        "uri": { "type": "url", "max": 2048, "index": ["exact"] }
      },
      "required": ["name"]
    },
    "max": 32
  },
  "identifiers": { "type": "array", "of": { "type": "url", "max": 2048 }, "max": 16, "unique": true, "index": ["exact"] },
  "released": { "type": "timestamp", "index": ["exact", "sort"] }
}
```

## References

What a record knows of a URI besides the URI goes in `refs`, which isn't
indexed:

```json post.body
{ "quote": "ankh:did:key:uoCQ1CJy…dKsw/<article>/why-ankh",
  "refs": [{ "uri": "ankh:did:key:uoCQ1CJy…dKsw/<article>/why-ankh",
             "id": "bafkreiaaa3…a4",
             "relays": ["https://relay.example.com"] }] }
```

| Member | Type | Required | Meaning |
| --- | --- | --- | --- |
| `uri` | `url` | yes | A URI the body names |
| `id` | `id` | no | The version of that record seen |
| `relays` | `array` of `url` | no | ≤ 4 relays to find it on ([07 §1.1](../spec/07-relays.md#11-relay-urls)). SHOULD be homes of the record's author ([11](../spec/11-homes.md)), or for a URI of another protocol, its relays |
| `protocol` | `string` | no | What to get it by, if its URI doesn't tell ([Protocols](#protocols)): `activitypub` for an https one |
| `title`, `summary`, `image` | `string`, `string`, `image` | no | A web page's preview ([below](#previews)) |

- An entry describes its URI wherever the body names it, in any field or facet,
  once.
- One whose `uri` the body doesn't name, or whose `id` isn't of that URI's
  record, says nothing.
- Clients MUST NOT rely on `relays`: they are hints.

## Protocols

`protocol` says what to get a URI's records, posts or page by, since the URI may
not tell. It's a lowercase word with hyphens, in `refs`:

| `protocol` | For |
| --- | --- |
| `ankh` | An Ankh identity's DID, and any `ankh:` URI |
| `nostr` | Any `nostr:` URI |
| `activitypub` | The `id` of an actor or object on the fediverse |
| `atproto` | A Bluesky account's DID, and any `at:` URI |
| `rss` | The URL of a feed, in RSS or Atom |
| `web` | Any other web page |

Others may be used. A client that doesn't know one shows the URI as a link.

## Previews

A web page's **preview** is its `title`, `summary` and `image` in `refs`. Its
author's client fetches the page and writes them, so readers' needn't, and the
page's server doesn't learn who reads about it:

```json post.body
"refs": [
  { "uri": "https://ankh.dev/why", "title": "Why Ankh uses Falcon", "summary": "Signatures, compared.",
    "image": { "url": "https://files.example.com/files/bafkrei….webp", "type": "image/webp", "cid": "bafkrei…", "size": 48120, "width": 1200, "height": 630, "thumbhash": "1QcSHQRnh493V4dIh4eXh1h4kJUI" } }
]
```

- **With a record's text**, a client shows one: of `quote`, if it's a web page,
  or else of the first `link` facet ([Facets](#facets)) whose URI has a `title` in `refs`.
  Without a `title` there is no preview.
- **A page that is a record's `subject` or `parent`** is shown by its preview
  wherever a record would be shown itself.
- To show one of a page that isn't in the text, name the page in `quote`.
- **It's only what the author says of the page.** Clients MUST show the URI's
  host with it, and SHOULD NOT fetch the page to check until the reader opens
  it.
- An Ankh record is shown as itself. A client MUST NOT show an `ankh:` URI's
  `title`, `summary` or `image` as the record's.
- The `image` is a copy, on a server the author chose: not the page's own URL,
  which would tell its server who reads. In a kind whose files are encrypted,
  this one is too.

## Mentions

`mentions` names people by URI, so an account elsewhere is named as an Ankh
identity is. Each account has one form, so equal people are equal strings:

| Account | Its URI |
| --- | --- |
| On Ankh | its DID ([01 §1](../spec/01-keys.md#1-the-identity)) |
| On Nostr | `nostr:npub1…`, with no relays |
| On ActivityPub | the actor's id |
| On Bluesky | its DID |
| A name on a domain | `acct:heidi@heidi.example` ([Which accounts](linked-account.md#which-accounts)) |
| On a blockchain | its address, as a `did:pkh:` ([Which accounts](linked-account.md#which-accounts)) |
| Elsewhere | its profile's URL |

- What answers something, or is about it (`parent`, `subject`), SHOULD name its
  author in `mentions`, so they are told: a URI's author isn't a value of its
  own.
- **Clients also publish a record to the homes** of the Ankh identities it
  mentions ([11 §3](../spec/11-homes.md#3-publishing)), so it's found where they're read.
- Mentions are their author's claim. See [Notifications](feeds.md#notifications).

## Languages

A tag has a language, and if they matter a script, a region and variants, in
that order: `en`, `pt-BR`, `zh-Hant-TW`, `es-419`. Each is in its usual case
([RFC 5646 §2.1.1](https://www.rfc-editor.org/rfc/rfc5646#section-2.1.1)), so
equal tags are equal strings: a language is lowercase, a script capitalized, a
region uppercase, and a variant lowercase. `pt-br` makes a record invalid.

A language with a tag of its own has that: `yue`, not `zh-yue`. Extensions and
private tags, such as `en-u-ca-buddhist`, aren't allowed.

## Facets

**`content` stays plain text; `facets` mark ranges of it**: mentions, links,
topics, custom emoji and styles. A client that knows none shows
the text as it is.

| Member | Type | Meaning |
| --- | --- | --- |
| `start`, `end` | `integer` | Code points of `content`, `start` up to but not `end`: the unit `max` counts ([03 §5.1](../spec/03-definitions.md#51-string)). |
| `styles` | `array` of `string`, `unique` | How it looks: `bold`, `italic`, `strikethrough`, `code`. |
| `feature` | union, open | What the range is. |

A facet has `styles`, a `feature`, or both:

```json post.body
"facets": [
  { "start": 0, "end": 4, "styles": ["bold"] },
  { "start": 5, "end": 13, "styles": ["bold", "italic"], "feature": { "variant": "link", "uri": "https://ankh.dev/why" } }
]
```

| Variant | Members | Means |
| --- | --- | --- |
| `mention` | `uri` | A person, by the URI in `mentions`. |
| `link` | `uri` | A link: a web page, or a record by its `ankh:` URI. |
| `topic` | `topic` | A hashtag, as in `topics`. |
| `emoji` | `cid` | A custom emoji ([Custom emoji](media.md#custom-emoji)), by its `cid` in `emojis`. Its picture is shown in place of the text. |

A kind has the variants whose fields it has: messages, which have no `topics`,
take all but `topic` ([Message](message.md)).

A client goes through the facets in order, and skips one unless:

1. it starts where the last one not skipped ends, or later, so facets are
   sorted and don't overlap; and
2. it ends after it starts, and within `content`.

Of the rest, it leaves out:

- styles it doesn't know;
- a feature it doesn't know, and one whose mention's `uri` isn't in
  `mentions`, topic's `topic` not in `topics`, or emoji's `cid` not in
  `emojis`.

What is left of a facet is shown, and all other text is plain. Relays can't
check these rules, since a definition relates no field to another, so a record
that breaks them is valid.

- **Styles over part of a link** split it in two facets with the same `uri`.
  Clients SHOULD show facets that touch and have the same mention, link or
  topic as one.
- **The text is the author's:** `@ivy`, `Ivy Moss` and `@Ivy@ivy.example` all
  mention her; `#Quantum` is the topic `quantum`; `ankh.dev/why` can link a
  longer URL.
- **Facets only place a URI in the text.** What else is known of it goes in
  its `refs` entry ([References](#references)), as for a URI in any field:
  relay hints for a `nostr:npub1…`, and `protocol` for an https URI that is
  more than a web page, as an ActivityPub actor's id is. Without one, or with
  one a client doesn't know, an https mention is a profile to open.
- **Apps may add features and styles** without a new kind, as those a client
  doesn't know are only text to it. Give them names that won't collide
  ([Names](design.md#names)).

## Markdown

A `content` that its kind calls Markdown is [CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/),
with the four extensions of [GitHub's specification](https://github.github.com/gfm/)
that add to it, and **without HTML**:

| | |
| --- | --- |
| **All of CommonMark but HTML** | Headings, emphasis, lists, quotes, code, rules, links, pictures |
| **[Tables](https://github.github.com/gfm/#tables-extension-)** | |
| **[Task lists](https://github.github.com/gfm/#task-list-items-extension-)** | `- [x] done`. Readers can't check them: the author edits the text |
| **[Strikethrough](https://github.github.com/gfm/#strikethrough-extension-)** | `~so~` or `~~so~~` |
| **[Bare links](https://github.github.com/gfm/#autolinks-extension-)** | `https://ankh.dev/why`, `www.example.com` and `heidi@example.com` |

Clients MUST support all of it, and MUST NOT read anything else as markup, such as
footnotes, alerts, formulas, diagrams, `:emoji:`, `@name`, `#topic` or front matter. Those are
what CommonMark makes of them: mostly text, and a diagram is a block of code.

- **A line break alone is a space.** Two spaces or a `\` before it break the line.
- Clients MAY color code by the language it names.
- There are no facets: Markdown says what they would.

### HTML

**HTML is shown as text, exactly as it's written.** Clients MUST find it as CommonMark
does ([blocks](https://spec.commonmark.org/0.31.2/#html-blocks),
[in a line](https://spec.commonmark.org/0.31.2/#raw-html)), and MUST NOT put it in a page,
or leave any of it out: not tags thought harmless, such as `<br>`, nor comments.

- `a <b>*word*</b>` is the text `a <b>`, the word in italics, and the text `</b>`.
- A block of HTML is a paragraph of text, with its line breaks. Markdown in it isn't read.
- `&amp;` and `<https://ankh.dev/why>` aren't HTML but Markdown, for a character and a link.

### Links

- **A link is to an `https:`, `http:`, `mailto:`, `ankh:`, `did:`, `nostr:` or `acct:` URI.**
  Clients MUST show any other as only its text, such as one to `javascript:`. So too
  one that isn't whole, such as `/about` or `#sizes`: a record isn't at any one
  address that it could start from.
- **A person** is mentioned by a link to their URI in `mentions`: `[Heidi](did:key:…)`.
  A client shows any other link to a person as a link.
- **To compare one** with what's in `mentions` or `media`, a client first undoes Markdown's
  own escapes, and writes it as a `url` is ([03 §5.10](../spec/03-definitions.md#510-url)).
  Of one with relays, it compares the URI alone ([02 §5.3](../spec/02-records.md#53-links)).

### Pictures

Pictures, videos and sounds are written `![what it shows](URL)`. **A client loads
one only if its URL is that of an entry in the record's `media`**, which says its size, type and
hash, and shows it as that entry's `variant` is ([Media and emoji](media.md)). So a text
can't make its readers' clients fetch from a server it doesn't say.

Any other is a link with what it shows as its text, or its URL if that's
empty. It's only that text if it's in a link already, or if its URL can't be a link.
In a kind without `media`, no picture loads.

## Money

Money is one object, whatever its field is called: a [Classified ad](classified-ad.md)'s `price`, a
[Fundraiser](fundraiser.md)'s `goal`, what a [Tip](tip.md) `paid`. Both of its fields are required, as
neither says anything alone:

```json classified-ad.body
"price": { "amount": 18000, "currency": "CHF" }
```

`amount` is a whole number of the unit that `currency` names, so that amounts of one
currency compare as numbers:

| `currency` | Of | `amount` counts |
| --- | --- | --- |
| Three capitals of [ISO 4217](https://www.iso.org/iso-4217-currency-codes.html): `USD`, `EUR`, `JPY` | Money of a country | Its minor unit: cents, or whole yen |
| `msat` | Bitcoin, on the chain, Lightning or elsewhere | Thousandths of a satoshi |
| `piconero` | Monero | 10⁻¹² XMR |
| `gwei` | Ether | 10⁻⁹ ETH |
| `lamport` | SOL | 10⁻⁹ SOL |
| A [CAIP-19](https://chainagnostic.org/CAIPs/caip-19) id: `eip155:1/erc20:0xa0b86991…` | Any other asset on a blockchain | Millionths of one |

Each has only the one unit here, whatever its own software counts in. The largest integer
is 2^53 − 1 ([03 §5.2](../spec/03-definitions.md#52-integer)), which is over 90,000 bitcoin in
`msat`.

## Credits

`credits` says who made a work or is in it, whoever publishes its record: a song's artists, a
podcast's hosts, a book's translator.

```json music-track.body
"credits": [
  { "name": "Ivy Moss", "role": "artist", "uri": "did:key:uoCQ1CJy…dKsw" },
  { "name": "Traditional", "role": "composer" }
]
```

| Member | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | `string` | yes | What they're called there, which may not be what their profile says |
| `role` | `string` | no | What they did, in a lowercase word |
| `uri` | URI | no | Who they are, as in `mentions` ([Mentions](#mentions)) |

- **They're in the order to show them.** Whoever did two things has two entries.
- Roles are `artist`, `composer`, `lyricist`, `producer`; `host`, `guest`, `narrator`;
  `author`, `editor`, `translator`, `illustrator`, `publisher`. Others may be used.
- **One query finds all that someone is in**, of every kind:
  `{"body.credits.uri": <them>}`.
- It's its author's claim, as mentions are. Clients MUST NOT show a work on someone's
  profile as theirs only because it credits them.

## Identifiers

`identifiers` are what the same thing is known by elsewhere, as URIs. With them, records by
people who don't know of each other are found to be about one thing: a
[Review](review.md) of a book, a [Comment](comment.md) on it and the
[Publication](publication.md) itself.

| Of | Its URI |
| --- | --- |
| A book | `urn:isbn:` and its ISBN, of 13 digits without hyphens: `urn:isbn:9783161484100`. One of 10 is written as its 13 |
| A magazine or a series | `urn:issn:` and its ISSN: `urn:issn:0028-0836` |
| A paper | `https://doi.org/` and its DOI, in lowercase |
| A recording | its page on MusicBrainz: `https://musicbrainz.org/recording/…` |
| A podcast | the URL of its RSS feed, and its GUID: `urn:uuid:…` |
| A place | its page on OpenStreetMap: `https://www.openstreetmap.org/node/…` |
| A film, and anything else | its page on Wikidata: `https://www.wikidata.org/wiki/Q…` |

- Each has the one form that [02 §5.2](../spec/02-records.md#52-referring-to-things) asks
  for, so that equal things are equal strings.
- The one to use first goes first. **Whoever refers to a thing by one** (as a `subject`, a
  `parent` or a `quote`) uses the first that this table has for it.
- Anyone can claim any. Clients SHOULD NOT take a record for the thing itself, or its
  author for the thing's, because it names an identifier.

## Labels

`labels` are lowercase words with hyphens. Each is what the author says of
their own record. What others say of it is a [Label](label.md).

| Label | Means | Clients SHOULD |
| --- | --- | --- |
| `spoiler` | Gives away a story | hide `content`, `media` and previews until asked |
| `sensitive` | Is to be hidden for a reason without a label here | the same |
| `graphic-media` | Shows violence or injury | hide `media` and previews until asked, or as the reader set |
| `nudity` | Shows nudity that isn't sexual | the same |
| `sexual` | Is sexual, without being explicit | the same |
| `porn` | Is sexually explicit | the same, and never show it to those who may be minors |
| `explicit` | Has strong language, as a song or an episode may | say so, and leave it out for those who may be minors |
| `ai-generated` | Has text or media made by AI | say so |
| `sponsored` | Its author was paid or rewarded for it | say so |
| `bot` | On a profile: a program writes its records | say so |
| `parody` | On a profile: isn't who it seems to be | say so |

- On a profile, one that hides something means all its author publishes.
- Others may be used. A client ignores those it doesn't know.

## An app's own fields

The bodies of many kinds that people read are open, such as those of a
[Profile](profile.md), a [Post](post.md), a [Message](message.md) and a [Music track](music-track.md):
an app may add fields of its own, such as a theme for a profile.

- Give them names that won't collide ([Names](design.md#names)).
- Relays keep them, but don't check or index them. So clients MUST check one
  before using it, and can't find records by it.
- The record MUST make sense without them, as other apps don't know them.
- Relays take a misspelled field for an app's own, so clients SHOULD check what
  they write for fields that are neither the kind's nor theirs.

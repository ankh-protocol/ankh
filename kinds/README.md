# All kinds

A **kind** is the hash of a definition ([03](../spec/03-definitions.md)), so
anyone can make one, and nobody has to register it. These are the kinds
defined here.

## The protocol's kinds

The protocol's own rules name these, so each is defined in the chapter that
has its rules. Every relay has them
([03 §9](../spec/03-definitions.md#9-the-protocols-own-kinds)).

| Kind | Is | Slot | Defined in |
| --- | --- | --- | --- |
| `key` | A signing key of an identity's | the key's name | [01 §4](../spec/01-keys.md#4-key-records) |
| `encryption-key` | The key to encrypt to for an identity | the key's name | [06 §1](../spec/06-encryption.md#1-encryption-keys) |
| `deletion` | A deletion of records | none: regular | [04 §5](../spec/04-versions.md#5-deletion) |
| `erasure` | A deletion of all an identity published | none: regular | [04 §5.1](../spec/04-versions.md#51-deleting-everything) |
| `auth` | Who a request is from | none: regular | [09 §1](../spec/09-authentication.md#1-the-auth-record) |
| `homes` | The relays that hold all someone publishes | `""` | [11 §1](../spec/11-homes.md#1-the-homes-record) |

## Standard kinds

These build on the protocol, and nothing in it depends on them: relays and
signers treat them as they do anyone's. An app that does what one of them is
for SHOULD use it, so that apps can read what others write.

| Kind | Is | Slot | Defined in |
| --- | --- | --- | --- |
| `profile` | Who an identity is | `""` | [Profile](profile.md) |
| `user-status` | What someone is doing now, until it ends | what sort of thing it is | [User status](user-status.md) |
| `follow` | Whom or what someone follows, on Ankh or elsewhere | made from its subject | [Follow](follow.md) |
| `private-follow` | The same, known only to them and their relays | random | [Private follow](private-follow.md) |
| `topic-follow` | A topic someone wants to read about, known to them and their relays | random | [Topic follow](topic-follow.md) |
| `mute` | A person or thread someone wants to see no more of, known to them and their relays | random | [Mute](mute.md) |
| `muted-words` | Words and topics someone wants to see no more of, encrypted | `""` | [Muted words](muted-words.md) |
| `report` | A request to someone who can act on it to look at a person, a record or anything else, known to them and the relay | random | [Report](report.md) |
| `standing` | What someone is in an app or a community, in a word, as whoever lets people in says | the identity it's of | [Standing](standing.md) |
| `label` | What someone says of a person, a record or anything else, in a word or a few | made from its subject | [Label](label.md) |
| `post` | Something said, starting a thread | random | [Post](post.md) |
| `highlight` | A passage that someone picked out of something | random | [Highlight](highlight.md) |
| `article` | A text with a title, in Markdown | a name | [Article](article.md) |
| `comment` | An answer to anything with a URI | random | [Comment](comment.md) |
| `reaction` | Someone's reactions to one thing | made from its subject | [Reaction](reaction.md) |
| `repost` | Something passed on to followers | made from its subject | [Repost](repost.md) |
| `emoji-pack` | Custom emoji to pick from | a name | [Emoji pack](emoji-pack.md) |
| `quick-reactions` | The reactions someone wants at hand, encrypted | `""` | [Quick reactions](quick-reactions.md) |
| `list` | A list of people, records or anything else: what it's called and is for | a name | [List](list.md) |
| `list-item` | One thing on a list | made from both | [List item](list-item.md) |
| `badge` | Something to award people | a name | [Badge](badge.md) |
| `badge-award` | That someone has earned a badge | made from both | [Badge award](badge-award.md) |
| `private-bookmark` | Something someone wants to find again, encrypted | random | [Private bookmark](private-bookmark.md) |
| `draft` | A record of any kind that isn't finished, encrypted | random | [Draft](draft.md) |
| `poll` | A question with answers to choose from | none: regular | [Poll](poll.md) |
| `poll-vote` | What someone chose in a poll | made from its subject | [Poll vote](poll-vote.md) |
| `calendar-event` | Something that happens at a time | random | [Calendar event](calendar-event.md) |
| `rsvp` | Whether someone is coming to an event | made from its subject | [RSVP](rsvp.md) |
| `live-stream` | Something shown as it happens | random | [Live stream](live-stream.md) |
| `live-chat-message` | Something said in the chat beside a live stream | random | [Live chat message](live-chat-message.md) |
| `music-track` | A song, or another piece of music | random | [Music track](music-track.md) |
| `podcast` | A show with episodes | a name | [Podcast](podcast.md) |
| `podcast-episode` | One episode of a podcast | random | [Podcast episode](podcast-episode.md) |
| `publication` | A book, an issue of a magazine, or another work with pages | a name | [Publication](publication.md) |
| `torrent` | Files that people share by BitTorrent | made from its hashes | [Torrent](torrent.md) |
| `review` | What someone thinks of a thing, with a rating if they like | made from its subject | [Review](review.md) |
| `classified-ad` | Something offered or wanted | random | [Classified ad](classified-ad.md) |
| `fundraiser` | What someone is raising money for | a name | [Fundraiser](fundraiser.md) |
| `linked-account` | An account of its author's elsewhere | made from its subject | [Linked account](linked-account.md) |
| `account-check` | Whether an account is an identity's, as someone found | made from both | [Account check](account-check.md) |
| `known-accounts` | Whose accounts were checked, to tell when they change, encrypted | random | [Known accounts](known-accounts.md) |
| `payment-methods` | How to pay someone | `""` | [Payment methods](payment-methods.md) |
| `tip` | That its author paid someone, by whatever means | none: regular | [Tip](tip.md) |
| `tip-receipt` | That a tip arrived, as whoever it was to says | made from its subject | [Tip receipt](tip-receipt.md) |
| `wrap` | A record sealed to one reader, from nobody | none: regular | [Wrap](wrap.md) |
| `room` | A private conversation, of two people or a group, and the secret that opens it | made from its members | [Room](room.md) |
| `room-record` | What relays see of anything said in a room | none: regular | [Room record](room-record.md) |
| `message` | Something said in a room | random | [Message](message.md) |
| `message-reaction` | Someone's reactions to one message | made from its subject | [Message reaction](message-reaction.md) |
| `connection-message` | A request or answer between two programs | none: regular | [Connection message](connection-message.md) |
| `connection-request` | What an app asks for in a pairing URI | none: regular | [Connection request](connection-request.md) |
| `site` | A static website | `""`, or the site's name | [Site](site.md) |
| `app` | A program people use, and the kinds it opens | the app's name | [App](app.md) |
| `app-release` | One version of an app, with its files | made from its app and version | [App release](app-release.md) |
| `container-image` | What a name and tag of a container's image stand for | made from its name and tag | [Container image](container-image.md) |
| `repository` | A Git repository | the repository's name | [Repository](repository.md) |
| `repository-state` | Where a repository's branches and tags are, and the packs that have its commits | the repository's name | [Repository state](repository-state.md) |
| `issue` | Something to do or discuss about a repository | random | [Issue](issue.md) |
| `pull-request` | Commits for a repository to take | random | [Pull request](pull-request.md) |
| `issue-status` | What became of an issue or a pull request, as its repository's author says | made from its subject | [Issue status](issue-status.md) |

## Social

Profiles, follows, mutes, reports, posts, articles, comments, reactions and reposts
are what a social app is made of. [Feeds and notifications](feeds.md) has the
queries that make feeds and notifications of them.

A [User status](user-status.md) says what someone is doing now. A [Topic follow](topic-follow.md) is
of a topic, whoever writes on it. A [Highlight](highlight.md) passes on a part of
something. Custom emoji come in [Emoji pack](emoji-pack.md)s, and
[Quick reactions](quick-reactions.md) are those someone wants at hand.

A [Standing](standing.md) says who has been let in to an app or a community, so that
it can show only what they write. [Moderation](../docs/moderation.md) says how to
build one that does.

**[List](list.md)s** are of people, bookmarks, pinned posts or anything else, with a
record for each [thing on them](list-item.md). A [Label](label.md) says what someone else
thinks of a person or a record, for those who go by them. A [Poll](poll.md) can't change
once people [vote](poll-vote.md). A [Badge](badge.md) is [awarded](badge-award.md) by whoever made it.

**Events** are [Calendar event](calendar-event.md)s, from a call to a festival, and each
[RSVP](rsvp.md) says whether someone is coming. A calendar is a list of them.

**To hear, watch and read** are [Music track](music-track.md)s, the [episodes](podcast-episode.md) of a
[Podcast](podcast.md), [Live stream](live-stream.md)s with [what's said beside
them](live-chat-message.md), [Publication](publication.md)s and [Torrent](torrent.md)s. Albums,
playlists and magazines are lists of them. A [Review](review.md) says what someone thinks of
one, or of anything else with a URI.

**To trade and to give**: a [Classified ad](classified-ad.md) offers something or looks for it, and a
[Fundraiser](fundraiser.md) says what money is needed for.

**Money** goes by whatever means someone names in their
[Payment methods](payment-methods.md). A [Tip](tip.md) says in public that it was paid, and
its [receipt](tip-receipt.md) that it arrived.

A [Linked account](linked-account.md) links an identity to a name on a domain, or to an
account on GitHub, the fediverse, Nostr or a blockchain. An
[Account check](account-check.md) says what someone else found of one, and
[Known accounts](known-accounts.md) keeps what one found oneself.

**For oneself alone** are whom one [follows in private](private-follow.md), whom one
[mutes](mute.md), one's [bookmarks](private-bookmark.md) and [drafts](draft.md), and the
[words](muted-words.md) one doesn't want to see. What relays needn't use is encrypted.
[Private data](design.md#private-data) says how an app keeps more.

## Private

A [Room](room.md) is a direct message or a group chat. One [Wrap](wrap.md) for
each member starts it, and [Room record](room-record.md)s carry all that is said
from then on: [Message](message.md)s, [reactions](message-reaction.md) and
whatever other kinds are [made for rooms](room.md#kinds-for-rooms).
[Direct messages](../docs/messages.md) says how to add them to an app.

**Between programs**, such as an app and a signer, a connection carries encrypted
requests and answers, each a [Connection message](connection-message.md). An app that shows a
URI to pair with leaves what it asks for in a [Connection request](connection-request.md).

## Development

A [Site](site.md) is a static website, whose files are on relays. An
[App](app.md) says what a program is and which kinds it opens, and each version of it is
an [App release](app-release.md), with its files. A [Container image](container-image.md) is what a
name and tag stand for, with its layers on relays, so it needs no registry.

A [Repository](repository.md) is a Git repository whose commits are on relays,
so it needs no Git server. Its [Repository state](repository-state.md) says where its
branches are, signed, and changes with each push. Anyone can open an
[Issue](issue.md) or a [Pull request](pull-request.md), and the repository's author
says what became of it with an [Issue status](issue-status.md). They're discussed in
[Comment](comment.md)s.

## Making your own

[Designing a kind](design.md) says how, [Shared fields](fields.md) which names
and types to use so that queries and clients work across kinds, and
[Media and emoji](media.md) how to name files.

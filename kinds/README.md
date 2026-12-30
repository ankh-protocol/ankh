# All kinds

A **kind** is the hash of a definition ([03](../spec/03-definitions.md)), so
anyone can make one, and nobody has to register it. These are the kinds
defined here, by what they're for.

Nothing in the protocol depends on them, but for [its own](#the-protocols-kinds): relays and
signers treat them as they do anyone's. An app that does what one of them is
for SHOULD use it, so that apps can read what others write.

## People

Who someone is, whom they follow, and which accounts elsewhere are theirs. Nobody has to say
in public whom or what they follow.

| Kind | Is | Read by |
| --- | --- | --- |
| [`profile`](profile.md) | Who an identity is | everyone |
| [`user-status`](user-status.md) | What someone is doing now, until it ends | everyone |
| [`follow`](follow.md) | Whom or what someone follows, on Ankh or elsewhere | everyone |
| [`private-follow`](private-follow.md) | The same, without others knowing | its author and their relays |
| [`topic-follow`](topic-follow.md) | A topic someone wants to read about | its author and their relays |
| [`linked-account`](linked-account.md) | An account of its author's elsewhere: a name on a domain, or on GitHub, the fediverse, Nostr or a blockchain | everyone |
| [`account-check`](account-check.md) | Whether an account is an identity's, as someone found | everyone |
| [`known-accounts`](known-accounts.md) | Whose accounts one checked, to tell when they change | its author |

## Posts

What a social app is made of. [Feeds and notifications](feeds.md) has the queries that make
those of them.

| Kind | Is | Read by |
| --- | --- | --- |
| [`post`](post.md) | Something said, starting a thread | everyone |
| [`article`](article.md) | A text with a title, in Markdown | everyone |
| [`highlight`](highlight.md) | A passage that someone picked out of something | everyone |
| [`comment`](comment.md) | An answer to anything with a URI | everyone |
| [`reaction`](reaction.md) | Someone's reactions to one thing | everyone |
| [`repost`](repost.md) | Something passed on to followers | everyone |
| [`poll`](poll.md) | A question with answers to choose from | everyone |
| [`poll-vote`](poll-vote.md) | What someone chose in a poll | everyone |
| [`draft`](draft.md) | A record of any kind that isn't finished | its author |
| [`emoji-pack`](emoji-pack.md) | Custom emoji to pick from | everyone |
| [`quick-reactions`](quick-reactions.md) | The reactions someone wants at hand | its author |

## Lists and badges

A list has a record for each thing on it, so two devices can add to it at once. Playlists,
magazines, calendars and shelves are lists too, each by its [type](list.md#fields).

| Kind | Is | Read by |
| --- | --- | --- |
| [`list`](list.md) | A list of people, records or anything else: what it's called and is for | everyone |
| [`list-item`](list-item.md) | One thing on a list | everyone |
| [`private-bookmark`](private-bookmark.md) | Something someone wants to find again | its author |
| [`badge`](badge.md) | Something to award people | everyone |
| [`badge-award`](badge-award.md) | That someone has earned a badge | everyone |

## Moderation

What one doesn't want to see, and what others say of someone or something, for those who go by
them. [Moderation](../docs/moderation.md) says how an app uses these.

| Kind | Is | Read by |
| --- | --- | --- |
| [`mute`](mute.md) | A person or thread someone wants to see no more of | its author and their relays |
| [`muted-words`](muted-words.md) | Words and topics someone wants to see no more of | its author |
| [`report`](report.md) | A request to someone who can act on it to look at a person, a record or anything else | whom it's to, its author and the relay |
| [`label`](label.md) | What someone says of a person, a record or anything else, in a word or a few | everyone |
| [`standing`](standing.md) | What someone is in an app or a community, in a word, as whoever lets people in says | everyone |

## Events and live

What happens at a time, from a call to a festival, and what's shown as it happens.

| Kind | Is | Read by |
| --- | --- | --- |
| [`calendar-event`](calendar-event.md) | Something that happens at a time | everyone |
| [`rsvp`](rsvp.md) | Whether someone is coming to an event | everyone |
| [`live-stream`](live-stream.md) | Something shown as it happens | everyone |
| [`live-chat-message`](live-chat-message.md) | Something said in the chat beside a live stream | everyone |

## Music, podcasts and books

What people listen to, watch and read, and what they think of it. Albums, playlists, magazines
and shelves are [List](list.md)s of these.

| Kind | Is | Read by |
| --- | --- | --- |
| [`music-track`](music-track.md) | A song, or another piece of music | everyone |
| [`podcast`](podcast.md) | A show with episodes | everyone |
| [`podcast-episode`](podcast-episode.md) | One episode of a podcast | everyone |
| [`publication`](publication.md) | A book, an issue of a magazine, or another work with pages | everyone |
| [`torrent`](torrent.md) | Files that people share by BitTorrent | everyone |
| [`review`](review.md) | What someone thinks of a thing, with a rating if they like: one of these, or anything else with a URI | everyone |

## Money and trade

Money goes by whatever means someone names, and never through Ankh. These say how to pay, what
for, and that it was done.

| Kind | Is | Read by |
| --- | --- | --- |
| [`payment-methods`](payment-methods.md) | How to pay someone | everyone |
| [`tip`](tip.md) | That its author paid someone, by whatever means | everyone |
| [`tip-receipt`](tip-receipt.md) | That a tip arrived, as whoever it was to says | everyone |
| [`fundraiser`](fundraiser.md) | What someone is raising money for | everyone |
| [`classified-ad`](classified-ad.md) | Something offered or wanted | everyone |

## Private messages

A direct message and a group chat are both a room. One wrap for each member starts it, and
room records carry all that's said from then on, also of other kinds that are
[made for rooms](room.md#kinds-for-rooms). [Direct messages](../docs/messages.md) says how to
add them to an app.

| Kind | Is | Read by |
| --- | --- | --- |
| [`room`](room.md) | A private conversation, of two people or a group, and the secret that opens it | those in the room |
| [`message`](message.md) | Something said in a room | those in the room |
| [`message-reaction`](message-reaction.md) | Someone's reactions to one message | those in the room |
| [`room-record`](room-record.md) | What relays see of anything said in a room | those in the room, once opened |
| [`wrap`](wrap.md) | A record sealed to one reader, from nobody | whom it's to |

## Apps and websites

Programs and sites, published by whoever makes them, with their files on relays.

| Kind | Is | Read by |
| --- | --- | --- |
| [`app`](app.md) | A program people use, and the kinds it opens | everyone |
| [`app-release`](app-release.md) | One version of an app, with its files | everyone |
| [`site`](site.md) | A static website | everyone |
| [`container-image`](container-image.md) | What a name and tag of a container's image stand for, without a registry | everyone |

## Code

Git repositories whose commits are on relays, so they need no Git server. Issues and pull
requests are discussed in [Comment](comment.md)s.

| Kind | Is | Read by |
| --- | --- | --- |
| [`repository`](repository.md) | A Git repository | everyone |
| [`repository-state`](repository-state.md) | Where a repository's branches and tags are, and the packs that have its commits | everyone |
| [`issue`](issue.md) | Something to do or discuss about a repository | everyone |
| [`pull-request`](pull-request.md) | Commits for a repository to take | everyone |
| [`issue-status`](issue-status.md) | What became of an issue or a pull request, as its repository's author says | everyone |

## Between programs

An encrypted connection, such as that of an app and a signer. People don't see these.

| Kind | Is | Read by |
| --- | --- | --- |
| [`connection-message`](connection-message.md) | A request or answer between two programs | the other program |
| [`connection-request`](connection-request.md) | What an app asks for in a pairing URI | whoever has the URI |

## The protocol's kinds

The protocol's own rules name these, so each is defined in the chapter that
has its rules. Every relay has them
([03 §9](../spec/03-definitions.md#9-the-protocols-own-kinds)).

| Kind | Is | Defined in |
| --- | --- | --- |
| `signing-key` | A signing key of an identity's | [01 §4](../spec/01-keys.md#4-key-records) |
| `encryption-key` | The key to encrypt to for an identity | [06 §1](../spec/06-encryption.md#1-encryption-keys) |
| `deletion` | A deletion of records | [04 §5](../spec/04-versions.md#5-deletion) |
| `erasure` | A deletion of all an identity published | [04 §5.1](../spec/04-versions.md#51-deleting-everything) |
| `auth` | Who a request is from | [09 §1](../spec/09-authentication.md#1-the-auth-record) |
| `homes` | The relays that hold all someone publishes | [11 §1](../spec/11-homes.md#1-the-homes-record) |

## Making your own

[Designing a kind](design.md) says how, [Shared fields](fields.md) which names
and types to use so that queries and clients work across kinds, and
[Media and emoji](media.md) how to name files.

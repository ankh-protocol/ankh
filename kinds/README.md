# All kinds

A **kind** is the hash of a definition ([03](../spec/03-definitions.md)), so
anyone can make one, and nobody has to register it. These are the first ones: what
the protocol itself needs, and what two social apps need to understand each other.

**They're a beginning, and not a list of what's allowed.** But for the protocol's own six, relays and signers treat
them as they do anyone's. Articles, events, music, websites, moderation and all the rest are left
to whoever makes an app for them. [Make a kind](../docs/design.md), and it works on every relay at once, with
nothing changed here and nobody to ask.

An app that does what one of these is for SHOULD use it, so that apps can read what
others write. One that needs something else SHOULD make another.

## Core

What everything else rests on: keys, deletion, signing in, and where to find someone. The
protocol's own rules name these six, so every relay has them
([03 §9](../spec/03-definitions.md#9-the-protocols-own-kinds)). It depends on none of the
others, which relays and signers treat as they do anyone's.

| Kind | Is | Read by |
| --- | --- | --- |
| [`signing-key`](signing-key.md) | A key that signs for an identity, and what it may sign | everyone |
| [`encryption-key`](encryption-key.md) | The key to encrypt to for an identity | everyone |
| [`deletion`](deletion.md) | A deletion of records | everyone |
| [`erasure`](erasure.md) | A deletion of all an identity published | everyone |
| [`auth`](auth.md) | Who a request is from | the service it's sent to |
| [`homes`](homes.md) | The relays that hold all someone publishes | everyone |

## People

Who someone is, and whom they follow.

| Kind | Is | Read by |
| --- | --- | --- |
| [`profile`](profile.md) | Who an identity is | everyone |
| [`follow`](follow.md) | Whom or what someone follows, on Ankh or elsewhere | everyone |

## Posts

What a social app is made of. [Feeds and notifications](../docs/feeds.md) has the queries that make
those of them.

| Kind | Is | Read by |
| --- | --- | --- |
| [`post`](post.md) | Something said, starting a thread | everyone |
| [`comment`](comment.md) | An answer to anything with a URI | everyone |
| [`reaction`](reaction.md) | Someone's reactions to one thing | everyone |
| [`repost`](repost.md) | Something passed on to followers | everyone |

## Moderation

What one doesn't want to see, and what someone should look at. Who is let in to an app or a
community, and who decides that, is for whoever makes one: a kind that says so can be joined in any
query.

| Kind | Is | Read by |
| --- | --- | --- |
| [`mute`](mute.md) | A person or thread someone wants to see no more of | its author and their relays |
| [`report`](report.md) | A request to someone who can act on it to look at a person, a record or anything else | whom it's to, its author and the relay |

## Money

Money never goes through Ankh. These say how to pay, and that it was done. Each way of paying has a
kind of [tip](payment-methods.md#tips), as each is checked in its own way.

| Kind | Is | Read by |
| --- | --- | --- |
| [`payment-methods`](payment-methods.md) | How to pay someone | everyone |
| [`lightning-tip`](lightning-tip.md) | That its author paid someone over Lightning | everyone |
| [`bitcoin-tip`](bitcoin-tip.md) | That its author paid someone in bitcoin | everyone |
| [`monero-tip`](monero-tip.md) | That its author paid someone in Monero | everyone |

## Private messages

A direct message and a group chat are both a room. One wrap for each member starts it, and
room records carry all that's said from then on, also of any kinds that are
[made for rooms](room.md#kinds-for-rooms). [Direct messages](../docs/messages.md) says how to
add them to an app.

| Kind | Is | Read by |
| --- | --- | --- |
| [`room`](room.md) | A private conversation, of two people or a group, and the secret that opens it | those in the room |
| [`message`](message.md) | Something said in a room | those in the room |
| [`room-record`](room-record.md) | What relays see of anything said in a room | those in the room, once opened |
| [`wrap`](wrap.md) | A record sealed to one reader, from nobody | whom it's to |

## Between programs

An encrypted connection, such as that of an app and a signer. People don't see these.

| Kind | Is | Read by |
| --- | --- | --- |
| [`connection-message`](connection-message.md) | A request or answer between two programs | the other program |
| [`connection-request`](connection-request.md) | What an app asks for in a pairing URI | whoever has the URI |

## Making your own

[Designing a kind](../docs/design.md) says how, [Shared fields](fields.md) which names
and types to use so that queries and clients work across kinds, and
[Media and emoji](media.md) how to name files.

**To share one, publish a page with its definition**, wherever you like: that's all these pages are.
Whoever hashes the definition gets the same kind, so it can't be confused with another
of the same name. Several apps using a kind is what makes it a standard, and not a place on a list.

## Kinds by others

Links to kinds that people have made, and to lists of them. Being here says only that a kind exists, and
not being here says nothing. Anyone may add one, or keep a list of their own.

None yet.

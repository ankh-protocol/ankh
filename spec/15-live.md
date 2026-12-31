# 15 Live channels

**This chapter is an experimental draft.** It's here to be tried and reviewed, and any of
it may still change or go, even once the rest of the specification is final, the
[`live-hello`](../kinds/live-hello.md) that it defines too. No cryptographer has reviewed
its keys (§4) yet, and no relay has to have it.

A **live channel** carries what's worth something only now, among a few people: a
game's moves, voice, video. A relay passes it on as it comes, keeps none of it, and
can't read it.

```diagram live
Heidi’s app ── a move, encrypted ──▶ relay ── at once ──▶ Ivy’s app
```

## 1. How it goes

Records are signed one by one, and stored. That's too slow and too large for what
comes fifty times a second, so in a channel **each participant signs one record as
they join**, the `live-hello` (§4.1). With it, each two agree on keys. All that
follows is encrypted bytes, and nothing more is signed.

1. Someone makes a channel: a **secret**, which they give to those they invite (§2).
2. Whoever has it connects to a relay, and joins (§3).
3. They show the others their hello, and agree on keys with each (§4).
4. They send **messages**, to everyone or to some, and the relay passes them on (§5).

That's all the relay does. What the messages mean, who sends which, and who wants
what is up to the app, whose messages say so.

Those in the channel know who sent each message. They can't prove it to anyone else.
What has to be proved, such as who won, is a record, which the participants sign
afterwards.

## 2. Channels

A channel's **secret** is 32 random bytes, in base64url
([05 §3](05-encoding.md#3-binary-values)). Whoever has it can join. From it come:

```notation
locator     = derive(secret, "locator", "", 32)
channel key = derive(secret, "channel", "", 32)

derive(ikm, name, more, n) = HKDF-SHA256(ikm, salt = "", info = UTF-8("ankh/v1/live/" ‖ name) ‖ 0x00 ‖ more, n)
```

- **`locator`** names the channel to its relay.
- **`channel key`** encrypts the hellos. The relay MUST NOT be given it, nor the
  secret.

How the secret gets to people is up to the app: in a message, in a record that lets
anyone join, or in a link. In a link it SHOULD come after the `#`, which browsers
send to nobody. With it goes the relay's URL.

A channel is on one relay, and is there as long as someone is in it.

**A relay that has live channels says so** with `live` in its information document
([10 §1](10-policy.md#1-relay-information)). One that has none answers requests for
`/live` with `unsupported`.

```json info
{
  "path": "",
  "live": {
    "maxPeople": 32,
    "maxBitsPerSecond": 4000000,
    "maxMinutes": 240,
    "webtransport": { "url": "https://relay.example.com:8791/live", "certificates": ["hB1x…"] }
  }
}
```

| Member | Required | Meaning |
| --- | --- | --- |
| `maxPeople` | yes | The most in a channel |
| `maxBitsPerSecond` | yes | The most that each may send |
| `maxMinutes` | yes | How long a channel may last |
| `webtransport` | no | Where to connect with WebTransport, if the relay has it (§6.2) |
| `webtransport.certificates` | no | SHA-256 hashes of the relay's certificates, in base64url, if no authority signed them. Browsers take one by its hash that's good for at most 14 days |

## 3. Joining

An app connects to the relay (§6.2), and its first message says which channel to join.
The relay answers with the participant's **number** in the channel, and those of the
others who are there. It tells them who has come, and later who has gone.

- **Opening** a channel, when nobody is in it, takes authentication
  ([09 §7](09-authentication.md#7-relays)), for the operation `relay-live`
  ([09 §8.1](09-authentication.md#81-a-relays)). The message has what an
  `Authorization` header would. If it's bound to a request, that's `GET /live`.
- **Joining** one takes only its locator, which nobody has without the secret. An app
  SHOULD first try without authentication, so as not to tell the relay who joins. If
  it opens the channel, it's refused with `auth-required`, and tries again with it: as an
  identity made for the relay, not as the user, unless the relay lets in only those it
  knows ([09 §7.1](09-authentication.md#71-as-whom)).
- **A refusal** has the body of an error
  ([07 §1.6](07-relays.md#16-errors)). `rate-limited` says that the channel is full,
  or that the relay has as many as it takes. The app MAY try again over the same
  connection, which the relay ends after a few tries, or if nobody has joined for some
  10 seconds.
- **A number is given once** in a channel. Whoever connects again is someone new.

## 4. Keys

Participants agree on keys by messages of their own, on lane 0 (§5.3), which has
nothing else. The first byte of each, before what's encrypted, says which step it is:

| Step | Sent to | Then |
| --- | --- | --- |
| `1` | Everyone who's there, by who joins; and by each of them, to who has joined | A hello (§4.1) |
| `2` | Whose hello it was | A secret (§4.2) |
| `3` | Each of the others | A sender key (§4.3) |

A participant MUST send their hello as soon as the relay says who's there, or who has
joined, before any other step to the same person.

### 4.1 The hello

A participant's **hello** says who they are, and has an encryption key made for this
session alone:

```json definition
{
  "name": "live-hello",
  "publish": "refuse",
  "expires": "forbidden",
  "scope": ["body.channel"],
  "body": {
    "type": "object",
    "fields": {
      "channel": { "type": "string", "pattern": "[A-Za-z0-9_\\-]{43}" },
      "publicKey": { "type": "key", "role": ["encryption"] }
    },
    "required": ["channel", "publicKey"]
  }
}
```

- `channel`: the channel's `locator` (§2), in base64url.
- `publicKey`: a new ML-KEM-1024 key ([05 §5](05-encoding.md#5-keys)). Its other
  half MUST NOT leave the app, and MUST be forgotten when the session ends. It isn't
  the identity's own encryption key ([06 §1](06-encryption.md#1-encryption-keys)).

It's sent encrypted, so that the relay isn't told who's there:

```notation
box(channel key, "ankh/v1/live/hello", UTF-8(C(hello)))
```

`box` is that of [06 §2](06-encryption.md#2-sealing), and `C` the canonical form
([05 §1](05-encoding.md#1-json-and-canonical-form)).

**Whoever gets one** MUST check that it's a valid record
([02 §8](02-records.md#8-validation)) of this kind, that its key isn't revoked, that
`channel` is this channel's, and that it isn't their own. If not, they ignore
whoever sent it. An app may also refuse someone by their identity. Of each participant
only the first counts.

**A hello proves nothing by itself.** Anyone in the channel can show another's, and
hellos don't expire. Who sent it is known only once they have used its key.

### 4.2 Of each two

Whoever has another's hello makes a secret for the key in it, and sends them `c`:

```notation
(ss, c) = ML-KEM-1024.Encaps(publicKey)
```

With both secrets, both derive the same two keys. `a` is the one whose hello has
the lower `id`, compared as text:

```notation
keys = derive(ss of a ‖ ss of b, "pair", id of a ‖ id of b ‖ SHA-256(c of a ‖ c of b), 64)

pair key from a to b = bytes 0 to 31
pair key from b to a = bytes 32 to 63
```

- `ss of a` and `c of a` are those that `a` made. Each `id` is the bytes of its CID
  ([05 §2](05-encoding.md#2-hashing)).
- **It takes both secrets**, and so the private key of one of the two hellos. With
  one secret alone, whoever showed someone else's hello could pass as them.

### 4.3 Of each sender

What's for several is encrypted once, whoever gets it, under a **sender key**. Each
participant makes 32 random bytes, the secret, and gives it to each of the others in a
message under the pair key to them (§5.1):

```notation
varint(number) ‖ secret

sender key = derive(secret, "sender", id of the sender's hello, 32)
```

- `number`: 1 for the first, and one more for each after it. A key whose number
  isn't higher than the last from the same participant MUST be ignored.
- The hello is in it, so that nobody can give out another's key as their own.

**Whenever someone comes or goes, everyone else MUST make a new sender key**, and
give it to those who are there. So nobody can read what was sent before they came,
or after they left. They MAY wait some milliseconds for others who come or go at the
same time. The key before SHOULD still open messages for a minute, as lanes don't wait
for each other.

**Someone is there** once a sender key of theirs has opened, and they've been given
one. An app MUST NOT show a hello's author as present before that.

## 5. Messages

A participant sends bytes, at most some 1,048,000 at a time, and says of them:

| | |
| --- | --- |
| **Whom to** | Everyone, or up to 255 others by their numbers. The relay sends them to nobody else |
| **Whether they may be lost** | If so, they have a priority from 0 to 7. If not, a lane from 1 to 64 |

### 5.1 Encrypting

What's for one participant alone is under the pair key to them, whose number is 0. All
else is under the sender key:

```notation
sealed = varint(number of the key) ‖ varint(sequence) ‖ ChaCha20-Poly1305.Seal(key, nonce, bytes, aad = "")
nonce  = lane in 4 bytes ‖ sequence in 8 bytes, both big-endian
```

- `lane` is that of the message, or 255 if it may be lost.
- `sequence` starts at 0, and goes up by one with each message of a lane, and of those
  that may be lost. It's counted by itself for each pair key, and for all of someone's
  sender keys together: a new one goes on from the last. **No two messages under
  one key may have the same nonce.**

**Whoever gets one** MUST ignore it if it doesn't open, or if they took it before. In a
lane, `sequence` only goes up. Of those that may be lost, one that comes late MAY be taken
if it's among the last 1,024.

A gap in `sequence` is a message that was lost, that the relay left out, or that was for
others.

A message may come before the key it's under, as the two can go separate ways
(§6.2). A reader MUST keep what's reliable until it does, up to at least 1,048,576 bytes
of each sender's, and SHOULD keep the rest.

### 5.2 Whom it's for

- **Only what's for one participant alone is kept from the others by its encryption.** What's
  for some of them is under the sender key, which all have. It's the relay that doesn't
  send it to the rest.
- So a program that runs a game can join like anyone else, and send each player only what
  they may see. What they send it alone, the other players can't read.
- Whoever wants something, such as someone's camera in its small size, asks its sender
  with a message. The sender then names them. If nobody asks, there's nothing to send.

### 5.3 What may be lost

| | For | When it's lost or late |
| --- | --- | --- |
| **May be lost** | What the next one replaces: a position, 20 ms of voice, a picture of a video | It's skipped, and may come after what was sent later |
| **Reliable** | What has to arrive: a shot, a chat, a file | All in its lane waits for it. Other lanes don't |

- **Lanes** keep things apart that needn't wait for each other, so that a file doesn't hold
  up a chat. Lane 0 is for keys (§4).
- **When someone can't keep up**, the relay leaves out what may be lost, the lowest
  `priority` first. So a voice, with a high one, outlasts a video.
- Reliable is only as long as both are connected.

## 6. On the wire

### 6.1 To and from the relay

Once connected, all is binary **messages** of at most 1,048,576 bytes. The first byte is
the type. Numbers of participants are 2 bytes each, big-endian.

**From a participant:**

| Type | | Then |
| --- | --- | --- |
| `1` | Join (§3) | The `locator`, 32 bytes, and what an `Authorization` header would have, in UTF-8, or nothing |
| `2` | Reliable | The lane in one byte, how many it's to in one byte, their numbers, and `sealed` |
| `3` | May be lost | The priority in one byte, how many it's to in one byte, their numbers, and `sealed` |

To none is to everyone who's there. In lane 0, `sealed` is the step's byte and what's after it
(§4), and the message is at most 16,384 bytes.

**From the relay:**

| Type | | Then |
| --- | --- | --- |
| `1` | You're in | The participant's number, and those of everyone else who's there |
| `2` | Reliable | The lane in one byte, the number of who sent it, and `sealed` |
| `3` | May be lost | The number of who sent it, and `sealed` |
| `4` | Someone has joined | Their number |
| `5` | Someone is gone | Their number |
| `6` | Refused | The error's body, as JSON |

**The relay:**

- MUST say of each message the number of the connection it came by.
- MUST send a message to those it's to and are there, and to nobody else. It MUST NOT
  send it back to its sender, nor keep it.
- MUST tell someone who has joined before it sends them anything of theirs.
- MUST pass on what's reliable in each lane in the order it came. It MAY leave out what may
  be lost, but only for someone who can't keep up (§5.3), or from someone who sends too
  much. It MAY end the connection of someone too far behind.
- MUST end the connection of whoever sends anything else, or too much that's reliable.
  It MUST take what `maxBitsPerSecond` allows, two seconds' worth at once, and at least
  one message of the largest size.

### 6.2 Transports

A relay that has live channels MUST have the WebSocket, at `/live` after its base URL, and MAY
have WebTransport, at the URL in its information document.

| | WebTransport | WebSocket |
| --- | --- | --- |
| May be lost | A datagram each, or if it's too long, a stream of its own, one way | A binary message each, all in one order |
| Reliable, in lanes 1 to 64 | A stream for each lane, one way; from the relay, for each lane of each sender | The same |
| All else, lane 0 too | One stream, both ways, which the participant opens | The same |

- **[WebTransport](https://www.w3.org/TR/webtransport/)** is the better one: a lost
  packet holds up only what it's part of. On streams, each message comes after its
  length, a varint ([05 §2](05-encoding.md#2-hashing)).
  - Whoever sends a message that may be lost as a stream SHOULD give up on it if it hasn't
    gone after a second or so.
  - A lane's stream lasts as long as its sender. If it breaks off before, so
    does the connection.
- **WebSocket** ([RFC 6455](https://www.rfc-editor.org/rfc/rfc6455)) works nearly
  everywhere, but whatever is lost holds up all that follows until it's sent again.

An app SHOULD try WebTransport first if the relay has it, and the WebSocket if that
hasn't connected within some 3 seconds, as some networks let no UDP through. People
in one channel can each be on another.

## 7. Security considerations

**Who can do what:**

| | The relay | A participant | Both together |
| --- | --- | --- | --- |
| Read what's for everyone | no | yes | yes |
| Read what's for some | no | only those | **yes** |
| Read what's for one alone | no | only that one | no |
| Repeat messages, or move them | no | no | no |
| Pass as another, to one alone | no | no | no |
| Pass as another, to several | no | no | **yes**, with three people or more |
| Leave out messages, or hide that someone is there | **yes** | no | yes |

- **A relay and a participant who work together** can make a message to several seem to be
  another's, as all have each sender's key to read with. What must not be faked, such as
  who may do what, goes to each person alone, or is a record.
- **The relay learns** each participant's network address, when they come and go, whom
  each message is to, how large it is and how it's sent. From that it can tell a
  voice from a camera, and when someone speaks. It learns which identity opened the channel,
  and who the others are if they look up each other's keys at that relay, so apps
  SHOULD ask the authors' homes ([11](11-homes.md)).
- **Whoever has the secret can join**, and see who's there. Nobody can be thrown
  out, but the others can move to a new channel. Someone who keeps joining makes everyone
  else make new keys each time.
- **The relay can hide participants** from each other. Those who mind can compare
  whom they see, as by reading out names.
- **Forgotten keys.** What someone recorded can't be read later with the identity's
  keys, stolen or broken: only with the session's own, which are gone. But the
  channel's secret opens the hellos, which say who was there.
- **What someone says may still be false.** The channel says who sent a move, not
  that it follows the game's rules.

# 15 Live channels

A **live channel** carries what's worth something only now, among a few people: a
game's moves, voice, video. A relay passes it on as it comes, keeps none of it, and
can't read it.

**This chapter is a proposal**, and no relay has to have it. It's been tried in a
game with voice and video, but no cryptographer has looked at its key exchange (§4).

## 1. How it goes

Records are signed one by one, and stored. That's too slow and too large for what
comes fifty times a second, so in a channel **each participant signs one record as
they join**, the `live-hello` (§3). With it, each two agree on keys. All that
follows is encrypted bytes, and nothing more is signed.

1. Someone makes a channel: a **secret**, which they give to those they invite (§2).
2. Whoever has it asks a relay for a **ticket**, and connects (§7).
3. They send their hello, get the others', and exchange keys with each (§4).
4. They say which **tracks** they send, such as a voice or a camera, and ask for
   those of others that they want (§6).
5. They send **packets** (§5), which the relay passes on to whoever asked for them.

Those in the channel know who sent each packet. They can't prove it to anyone else.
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

- **`locator`** names the channel to its relay, in base64url.
- **`channel key`** encrypts the hellos. The relay MUST NOT be given it, nor the
  secret.

How the secret gets to people is up to the app: in a message, in a record that lets
anyone join, or in a link. In a link it SHOULD come after the `#`, which browsers
send to nobody. With it goes the relay's URL.

A channel is on one relay, and is there as long as someone is in it.

## 3. The hello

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
      "encryptionKey": { "type": "key", "role": ["encryption"] }
    },
    "required": ["channel", "encryptionKey"]
  }
}
```

- `channel`: the channel's `locator` (§2).
- `encryptionKey`: a new ML-KEM-768 key ([05 §5](05-encoding.md#5-keys)). Its other
  half MUST NOT leave the app, and MUST be forgotten when the session ends. It isn't
  the identity's own encryption key ([06 §1](06-encryption.md#1-encryption-keys)).

It's sent to the others through the relay, encrypted, so that the relay isn't told
who's there:

```notation
box(channel key, "ankh/v1/live/hello", UTF-8(C(hello)))
```

`box` is that of [06 §2](06-encryption.md#2-sealing), and `C` the canonical form
([05 §1](05-encoding.md#1-json-and-canonical-form)).

**Whoever gets one** MUST check that it's a valid record
([02 §8](02-records.md#8-validation)) of this kind, that its key isn't revoked, that
`channel` is this channel's, and that it isn't their own. If not, they ignore
whoever sent it. An app may also refuse someone by their identity.

**A hello proves nothing by itself.** Anyone in the channel can show another's, and
hellos don't expire. Who sent it is known only once they have used its key (§4).

## 4. Keys

### 4.1 Of each two

Once `a` and `b` have each other's hellos, each makes a secret for the key in the
other's, and sends them `c`:

```notation
(ss, c) = ML-KEM-768.Encaps(encryptionKey)
```

With both secrets, both derive the same four keys. `a` is the one whose hello has
the lower `id`, compared as text:

```notation
keys = derive(ss of a ‖ ss of b, "pair", id of a ‖ id of b ‖ SHA-256(c of a ‖ c of b), 128)

box key from a to b = bytes 0 to 31
tag key from a to b = bytes 32 to 63
box key from b to a = bytes 64 to 95
tag key from b to a = bytes 96 to 127
```

- `ss of a` and `c of a` are those that `a` made. Each `id` is the bytes of its CID
  ([05 §2](05-encoding.md#2-hashing)).
- **It takes both secrets**, and so the private key of one of the two hellos. With
  one secret alone, whoever showed someone else's hello could pass as them.

### 4.2 Of each sender

Each participant encrypts what they send once, whoever gets it, under a **sender
key** of their own: 32 random bytes. They give it to each of the others:

```notation
box(box key to them, "ankh/v1/live/key", varint(number) ‖ position ‖ sender key)
```

- `number`: 1 for the first, and one more for each after it. A key whose number
  isn't higher than the last from the same participant MUST be ignored.
- `position`: one byte, which of the tags after each packet is for them, from 0, or
  255 if there are none (§5.2).

**Whenever someone comes or goes, everyone else MUST make a new sender key**, and
give it to those who are there. So nobody can read what was sent before they came,
or after they left. They MAY wait some milliseconds for others who come or go at the
same time. The key before SHOULD still open packets for 2 seconds.

Someone is **there** once a sender key of theirs has opened. An app MUST NOT show a
hello's author as present before that.

## 5. Packets

| Bytes | |
| --- | --- |
| 1 | How it's delivered (§6.1): `3` datagram, `4` group, `5` reliable |
| 1 to 9 | `track`: the track it's of |
| 1 to 9 | `key`: the number of the sender key |
| 1 to 9 | `group`: 0, but for a track of groups |
| 1 to 5 | `sequence`: at most 2^32 − 1 |
| 1 | `tags`: how many there are |
| any | What it carries, encrypted, and 16 bytes of its seal |
| 8 each | The tags (§5.2) |

Numbers are varints ([05 §2](05-encoding.md#2-hashing)). All before the encrypted
part is the **header**, which the relay reads.

### 5.1 Encrypting

```notation
track key = derive(sender key, "track", id of the sender's hello ‖ varint(track), 32)
ChaCha20-Poly1305.Seal(track key, nonce, payload, aad = header)
nonce     = group in 8 bytes ‖ sequence in 4 bytes, both big-endian
```

- **A sender MUST NOT use a `group` and `sequence` twice** on a track under one key.
  `sequence` goes up by one with each packet, and starts at 0 in each new group.
  `group` goes up by one with each.
- **What's in `payload`** is up to the track's format (§6): any bytes, as small as
  an app can make them.

**Opening:** a reader MUST ignore a packet that doesn't open, whose tag for them is
missing or wrong, or that they took before. Of datagrams, one that comes late MAY be
taken if it's among the last 64. On other tracks, `sequence` only goes up. A gap in
it is a packet that was lost, or that the relay left out.

Packets may come before the key they're under, as the two can go separate ways
(§8.2). A reader SHOULD keep some until it does.

### 5.2 Tags

All in a channel have each sender's key, as they need it to read. So any of them
could make a packet that seems to be another's, if the relay passed it on as theirs.

**With 3 to 8 participants, every packet MUST have a tag for each of the others:**

```notation
tag = the first 8 bytes of HMAC-SHA256(tag key to them, header ‖ encrypted ‖ seal)
```

- With 2, there are none: only the other has the key.
- With more than 8, there are none, as they'd be larger than what they're on. Then
  it's the relay that keeps participants apart (§9).

## 6. Tracks

A **track** is one flow of packets from one participant: where a ship is, a voice, a
camera in one of two sizes. Each has a number, which its sender chooses, from 1.

**Track 0 is the list of the others.** It's reliable, and everyone gets it. What its
sender says there last replaces what they said before:

```json live-tracks
{ "tracks": [
  { "track": 1, "kind": "bafkrei…", "delivery": "datagram" },
  { "track": 4, "kind": "bafkrei…", "delivery": "group", "codec": "vp8", "width": 960, "height": 540 },
  { "track": 5, "kind": "bafkrei…", "delivery": "group", "codec": "vp8", "width": 320, "height": 180 }
] }
```

| Member | Meaning |
| --- | --- |
| `track` | Its number |
| `kind` | The format of its packets, named by a [kind](03-definitions.md) |
| `delivery` | `datagram`, `group` or `reliable` (§6.1) |
| any other | What the format says there is |

- A sender MUST say it anew whenever they make a new key (§4.2), and SHOULD list at
  most 64.
- **A format is a kind whose records nobody makes.** Its name in a definition is
  only for people. What matters is its id, which is no other format's. So anyone can
  make a format, and an app passes over those it doesn't know. The format's document
  says what the bytes are.

### 6.1 Delivery

| | For | What's lost |
| --- | --- | --- |
| `datagram` | What the next one replaces: a position, 20 ms of voice | Is skipped |
| `group` | What only makes sense from its start: a key frame, and the pictures that build on it | Ends its group. A reader waits for the next |
| `reliable` | What has to arrive, in order: a shot, a chat | Nothing is |

### 6.2 Asking for tracks

A participant gets only track 0 until they ask for others (§8). So someone may send
a picture in two sizes, and each of the others gets the one that they show.

## 7. Joining

A relay that has live channels says so in `/info`, with a member named by a URL, as
any that isn't in the protocol yet ([10 §1](10-policy.md#1-relay-information)):

```json info
{ "https://ankh.social/live": { "url": "https://relay.example.com/live", "transports": ["webtransport", "websocket"],
  "maxPeople": 32, "maxBitsPerSecond": 4000000, "maxMinutes": 240 } }
```

| Member | Meaning |
| --- | --- |
| `url` | Where to ask for tickets |
| `transports` | The ways to connect that it has (§8.2). `websocket` MUST be one |
| `maxPeople` | The most in a channel |
| `maxBitsPerSecond` | The most that each may send |
| `maxMinutes` | How long a channel may last |

**To open or join a channel**, an app sends `POST` to `url`:

```http live-request
POST /live HTTP/2
Host: relay.example.com
Authorization: Ankh eyJ…
Content-Type: application/json

{ "locator": "W9jhNdgg…" }
```

- **Opening** one, when nobody is in it, takes authentication
  ([09 §7](09-authentication.md#7-relays)), for the operation `relay-live`, or gets
  `auth-required`.
- **Joining** one takes only its locator, which nobody has without the secret. An
  app SHOULD leave out `Authorization`, so as not to tell the relay who joins, but
  it can't know whether it's the first. One that's refused asks again, with it.

The relay answers `201` if that opened it, and else `200`:

```json live-ticket
{ "sender": 3, "expires": "2026-12-30T18:00:30.000Z",
  "websocket": "wss://relay.example.com/live/connect?ticket=kq3v…",
  "webtransport": { "url": "https://relay.example.com:8791/live/connect?ticket=kq3v…",
    "certificates": ["hB1x…"] } }
```

| Member | Meaning |
| --- | --- |
| `sender` | The participant's number in this channel. A relay MUST NOT give one twice |
| `expires` | Until when the ticket is good: some 30 seconds |
| `websocket`, `webtransport` | Where to connect, by either |
| `certificates` | SHA-256 hashes of the relay's certificate, in base64url, if no authority signed it. Browsers take one by its hash that's good for at most 14 days |

- A ticket is good for one connection, by any of the ways it has.
- Over `maxPeople`, or if the relay has as many channels as it takes,
  `rate-limited`. A `locator` that isn't 32 bytes in base64url is `invalid`.

## 8. On the wire

### 8.1 Messages

Once connected, all is binary **messages**, of at most 1,048,576 bytes. A hello has
at most 16,384, and a direct one 4,096. The first byte is the type:

| Type | From a participant | From the relay |
| --- | --- | --- |
| `1` hello | The encrypted hello (§3), once | `sender`, and the same |
| `2` direct | `to`, and a step of the key exchange | `sender`, and that step |
| `3`, `4`, `5` packet | A packet (§5) | Its type, `sender`, and the rest of it |
| `6` want | `sender`, `track` as a varint, and `1` to get it or `0` to stop | |
| `7` left | | `sender`: they're gone |

`sender` and `to` are participants' numbers, 2 bytes each, big-endian. The steps of
the key exchange start with a byte of their own:

| Step | Then |
| --- | --- |
| `1` | `c` (§4.1): 1,088 bytes |
| `2` | A sender key, encrypted (§4.2) |

**The relay:**

- MUST put on each message the number of the connection it came by, whatever the
  message says.
- MUST keep each participant's hello while they're connected, and send it to whoever
  joins later, before anything else of theirs. MUST NOT keep anything else.
- MUST send packets of track 0 to everyone, and of others only to those who asked.
- **When someone can't keep up**, MAY leave out datagrams, and whole groups from
  some packet to their end. MUST NOT leave out what's reliable. It MAY end the
  connection of someone too far behind.
- MUST end the connection of whoever sends anything else, or too much at once.
  Datagrams and groups that are too much it MAY only leave out.

### 8.2 Transports

| | WebTransport | WebSocket |
| --- | --- | --- |
| Datagrams | A datagram each | A binary message each, all in one order |
| Groups | A stream for each group, one way | The same |
| All else | One stream, both ways | The same |

- **[WebTransport](https://www.w3.org/TR/webtransport/)** is the better one: a lost
  packet holds up only what it's part of. On the stream both ways, which the
  participant opens, and on those of groups, each message comes after its length, a
  varint. The participant's first is of no bytes, so that the relay learns of the
  stream.
  - A datagram too long to be one goes on a stream of its own.
  - When a new group of a track starts, a sender SHOULD give up on what still waits
    of the one before.
- **WebSocket** ([RFC 6455](https://www.rfc-editor.org/rfc/rfc6455)) works nearly
  everywhere, but whatever is lost holds up all that follows until it's sent again.

An app SHOULD try WebTransport first if the ticket has it, and the WebSocket if that
hasn't connected within some 3 seconds, as some networks let no UDP through. People
in one channel can each be on another.

## 9. Security considerations

**Who can do what:**

| | The relay | A participant | Both together |
| --- | --- | --- | --- |
| Read packets | no | yes | yes |
| Change or repeat them | no | no | no |
| Pass as another participant, with at most 8 | no | no | no |
| Pass as another participant, with more | no | no | **yes** |
| Leave out packets, or hide that someone is there | **yes** | no | yes |

- **The relay learns** each participant's network address, when they come and go,
  and how many packets of which size and track they send. From that it can tell a
  voice from a camera, and when someone speaks. It learns who opened the channel,
  and who the others are if they look up each other's keys at that relay, so apps
  SHOULD ask the authors' homes ([11](11-homes.md)).
- **Whoever has the secret can join**, and see who's there. Nobody can be thrown
  out, but the others can move to a new channel.
- **The relay can hide participants** from each other. Those who mind can compare
  whom they see, as by reading out names.
- **A tag of 8 bytes** can be guessed once in 2^64 tries, each of which is a packet
  that has to be sent. One that's right fakes one packet.
- **Forgotten keys.** What someone recorded can't be read later with the identity's
  keys, stolen or broken: only with the session's own, which are gone. But the
  channel's secret opens the hellos, which say who was there.
- **What someone says may still be false.** The channel says who sent a move, not
  that it follows the game's rules.

# Star duel

**Star duel**, a game with voice and video over a live channel, through a relay that
passes it all on and can read none of it. The protocol is
[15 Live channels](../spec/15-live.md). The reference relay has them if its config has
`live`, over WebSockets, and what's here adds WebTransport.

## Trying it

```sh
cd ref && npm ci && cd ../relay && npm ci && cd ../live && npm ci
npm start       # the game, at http://127.0.0.1:8790/, and a relay of its own
npm test && npm run check
npm run measure # how long packets take through a relay on this machine
npm run measure:loss # what a bad network does to each transport (Linux, with tc)
```

- Each tab is another person. Open two, or press **Play the computer**, which joins as
  a player with an identity of its own, by the same rules.
- Arrows or WASD to fly, space to shoot; or hold a pointer where you want to go.
- **Look inside** shows a packet as its reader has it, and as the relay does.
- **Test picture** is video without a camera, and `?tone` in the address makes **Voice** a
  tone, without a microphone.
- Browsers give a page the microphone and camera only on this machine or over HTTPS. To
  play with another one, put a proxy with a certificate before both ports, and start it with
  `--relay-url https://…`, the relay's URL behind it.
- It's over WebTransport where it can be, which **Look inside** says. `?websocket` in the address
  is without it, to compare. Most proxies and tunnels don't pass WebTransport on: UDP port 8791
  has to be reached itself, at what `--transport-url https://…:8791` says, with `--host 0.0.0.0`.
  With `--relay-url` alone, it's over WebSockets.
- `npm start -- --relay https://relay.example.com` plays over a relay that's there already, if it has
  live channels, and runs none. Matches, names and results are then records on that relay.

## Over the network

The messages are the same over both, and people in one channel can each have another.

| | WebTransport (QUIC, over UDP) | WebSocket (TCP) |
| --- | --- | --- |
| Datagrams: voice, ships | Each on its own. One that's lost is skipped | In order with all else |
| Groups: video | A stream for each. When the next starts, what still waits of the last is dropped | In order with all else |
| Reliable: shots, keys, the hello | One stream, in order | In order with all else |

So over a WebSocket one lost packet holds up everything after it until it's sent again. Over WebTransport it
holds up only what it's part of. A ticket has a URL for each that the relay offers, and is good for
one connection by either. If WebTransport hasn't connected after 3 seconds, as on networks that let no
UDP through, the app takes the WebSocket. A relay whose certificate no authority signed gives its
hash in the ticket, which browsers accept for one that's good for 14 days at most.

## Finding people

Channels aren't listed anywhere. The demo's open matches are records of a kind of its
own, `game-lobby`, which has the secret in it, expires within minutes and is renewed while the match goes on.
Its invitations have the secret after the `#` of a link, which browsers don't send.

## What it costs

On one laptop, relay and people included, with each sending 50 packets a second to all the
others, as voice does:

| People | Until all have joined | Half of packets within | 99 in 100 within | The relay's share of a core |
| --- | --- | --- | --- | --- |
| 2 | 0.1 s | 0.7 ms | 2.2 ms | 5% |
| 8 | 0.5 s | 0.5 ms | 1.6 ms | 10% |
| 16 | 1.5 s | 0.4 ms | 3.3 ms | 14% |
| 32 | 4.9 s | 0.8 ms | 13 ms | 22% |
| 50 | 13 s | 19 ms | 52 ms | 26% |

All the people are in one process, which does the work of 50 at the end. So the times for many are
of that process more than of the relay, and joining is mostly key exchanges, which
grow as the square of the people. The network's own delay comes on top.

### On a bad network

Voice, and video of some 1 Mbit/s, from one person to another for 30 seconds, through a relay 25 ms from each,
where some of the network's packets are lost on each way. Times are beyond those 50 ms, and late is more than 100 ms:

| Lost, each way | Over | Voice: half within | 99 in 100 within | Late or lost | Video: frames late or lost |
| --- | --- | --- | --- | --- | --- |
| 0% | WebSocket | 1 ms | 2 ms | 0% | 0.1% |
| | WebTransport | 1 ms | 3 ms | 0% | 0% |
| 1% | WebSocket | 1 ms | 210 ms | 4.9% | 7.1% |
| | WebTransport | 2 ms | 19 ms | 1.7% | 9.2% |
| 3% | WebSocket | 197 ms | 1,251 ms | 66% | 73% |
| | WebTransport | 4 ms | 25 ms | 5.3% | 23% |
| 5% | WebSocket | 973 ms | 2,487 ms | 89% | 94% |
| | WebTransport | 5 ms | 30 ms | 9.4% | 54% |

Over WebTransport, voice loses what the network loses on its two ways, and nothing else. The loss here
is random and made by Linux. A real network's comes in bursts, and these are Node's clients, not browsers.

### On the wire

Between two people, a packet has some 23 bytes that aren't the app's. With 3 to 8 it has 8 more
for each of the others.

## What isn't settled

- **The key exchange needs a cryptographer** ([To do](../docs/todo.md#live-channels)).
- **WebTransport in relays.** Node has no server for it. The one here is a library that brings
  Google's QUIC, compiled, with it, so the reference relay leaves it to `live/`. Its own
  certificate lasts 13 days, and it doesn't make another.
- **How much to send.** Nothing adapts to the network yet: video keeps its rate however much is
  lost, and it's the video that suffers. A sender should go down to what gets through.
- **Many people.** Every two exchange keys, and every arrival makes everyone's key new. That's fine for
  some 30. For hundreds, MLS (RFC 9420) does it in a logarithm of that.
- **Broadcasts**, of one to thousands, want relays that pass on to relays, as Media over
  QUIC has.
- **Who's in it.** The relay can hide someone from others, and nobody would know. Those there could
  compare their lists.
- **Letting people in.** Whoever has the secret can join. `admit` lets an app
  refuse someone by their identity, but each decides it for themselves. There's no throwing anyone out, but
  moving to a new channel.
- **Coming back** after a lost connection is joining anew, as someone new.
- **Cheating.** The channel says who sent something, not that it's true. In the demo each player
  says where their own ship is and when it's hit.
- **What relays ask for it**, such as payment or a limit for each identity. This one limits
  people, bits and minutes for each channel, and channels in all.

## The code

| | |
| --- | --- |
| [`ref/src/live/packet.ts`](../ref/src/live/packet.ts) | What's on the wire |
| [`ref/src/live/keys.ts`](../ref/src/live/keys.ts) | The hello, the keys, and sealing packets |
| [`ref/src/live/session.ts`](../ref/src/live/session.ts) | `LiveSession`: one participant, which is what an app uses |
| [`ref/src/live/socket.ts`](../ref/src/live/socket.ts) | Joining, over WebTransport or a WebSocket |
| [`ref/src/live/streams.ts`](../ref/src/live/streams.ts) | Which stream or datagram each message goes by, for both ends |
| [`relay/src/live.ts`](../relay/src/live.ts) | The relay's side |
| [`src/webtransport.ts`](src/webtransport.ts) | WebTransport for the relay |
| [`src/`](src/) | The demo's formats and rules |
| [`demo/`](demo/) | Its page, and the server for it: browsers get the same TypeScript with its types taken out |

```ts
const { carrier } = await joinChannel(relay, secret, { auth });
const session = new LiveSession({
  secret, carrier, sign, keyRecords,
  ontracks: (peer) => peer.tracks.forEach((t) => session.want(peer, t.track)),
  ondata: (peer, track, { payload }) => console.log(peer.identity, payload),
});
session.publish([{ track: 1, kind: MY_FORMAT, delivery: 'datagram' }]);
await session.start();
session.send(1, bytes);
```

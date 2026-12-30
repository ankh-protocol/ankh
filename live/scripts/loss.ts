// What a bad network does to voice and video over each transport. It makes a
// network of its own that delays and loses packets, for which Linux needs no
// more rights than `unshare` gives, and `tc`.
//   node scripts/loss.ts [percent lost…]

import { fork, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { WebTransport } from '@fails-components/webtransport';
import { createSigningKey, signer } from '../../ref/src/algs.ts';
import { authHeader, createAuth } from '../../ref/src/auth.ts';
import { RelayClient } from '../../ref/src/client.ts';
import { timestamp } from '../../ref/src/codec.ts';
import { standardKinds } from '../../ref/src/kinds.ts';
import { createKeyRecord, createRecord, type Body } from '../../ref/src/record.ts';
import { createChannelSecret } from '../../ref/src/live/keys.ts';
import { LiveSession, type Arrived, type Track } from '../../ref/src/live/session.ts';
import { joinChannel, type Transport, type TransportConstructor } from '../../ref/src/live/socket.ts';
import { createRelay } from '../../relay/src/server.ts';
import { FORMAT } from '../src/formats.ts';
import { serveTransport } from '../src/webtransport.ts';

const PORT = 8799;
const url = `http://127.0.0.1:${PORT}`;
/** Each way, to the relay and from it. */
const DELAY_MS = 25;
const SECONDS = 30;
/** What someone still hears as talking with someone, beyond the network's own delay. */
const LATE_MS = 100;
const wait = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

if (process.argv[2] === 'relay') {
  const relay = createRelay({ port: PORT, url, database: ':memory:', publish: [{ where: {} }], auth: { work: { hashwx: 0 } }, live: {} });
  await relay.listen();
  await serveTransport(relay.live!, { port: PORT, host: '127.0.0.1' });
  process.send!('ready');
} else if (process.env.LOSS_WITHIN !== '1') {
  const rates = process.argv.slice(2).map(Number);
  console.log(`${DELAY_MS * 2} ms from one to the other, through the relay. Late is over ${LATE_MS} ms more than that.\n`);
  console.log('lost by the network  over          voice: half within  99 in 100  worst    late or lost  video: frames late or lost');
  for (const loss of rates.length > 0 ? rates : [0, 1, 3, 5]) {
    const network = `ip link set lo up mtu 1500 && tc qdisc add dev lo root netem delay ${DELAY_MS}ms loss ${loss}% limit 10000 && exec "$0" "$@"`;
    const { status } = spawnSync('unshare', ['-rn', 'sh', '-c', network, process.execPath, import.meta.filename, String(loss)], { stdio: 'inherit', env: { ...process.env, LOSS_WITHIN: '1' } });
    if (status !== 0) process.exit(status ?? 1);
  }
} else {
  const child = fork(import.meta.filename, ['relay'], { env: { ...process.env, LOSS_WITHIN: undefined } });
  await once(child, 'message');
  const relay = new RelayClient(url);
  const root = signer('slh128s');
  const own = signer('falcon512', createSigningKey());
  const keyRecord = createKeyRecord({ root, key: own.key, updated: timestamp(Date.now()) });
  await relay.publish(keyRecord, standardKinds);
  const auth = authHeader(createAuth({ author: root.identity, signer: own, url, now: Date.now() }));
  const TRACKS: Track[] = [
    { track: 1, kind: FORMAT.audio, delivery: 'datagram' },
    { track: 2, kind: FORMAT.video, delivery: 'group' },
  ];

  for (const transport of ['websocket', 'webtransport'] as Transport[]) {
    const secret = createChannelSecret();
    const took = new Map<number, number[]>([[1, []], [2, []]]);
    // As a screen does: a frame is shown only after all of its group before it.
    const shown = { group: -1, next: 0 };
    const enter = async () => {
      const { carrier } = await joinChannel(url, secret, { auth, transports: [transport], WebTransport: WebTransport as unknown as TransportConstructor });
      const s: LiveSession = new LiveSession({
        secret,
        carrier,
        sign: (o) => createRecord({ author: root.identity, signer: own, kind: o.kind, published: timestamp(Date.now()), body: o.body as Body }),
        keyRecords: async () => [keyRecord],
        ontracks: (p) => p.tracks.forEach((t) => s.want(p, t.track)),
        ondata: (_, t, a) => arrived(t, a),
      });
      s.publish(TRACKS);
      await s.start();
      return s;
    };
    const arrived = (t: Track, { payload, header }: Arrived) => {
      if (t.track === 2) {
        if (header.group < shown.group) return;
        if (header.sequence === 0) Object.assign(shown, { group: header.group, next: 0 });
        if (header.group !== shown.group || header.sequence !== shown.next) return;
        shown.next++;
      }
      took.get(t.track)!.push(performance.now() - new DataView(payload.buffer, payload.byteOffset).getFloat64(0) - DELAY_MS * 2);
    };
    const [a, b] = [await enter(), await enter()];
    const began = performance.now();
    while ([a, b].some((s) => s.peers[0]?.tracks.length !== 2)) {
      if (performance.now() - began > 20_000) throw new Error('they never met');
      await wait(5);
    }
    await wait(1_000);
    const send = async (track: number, every: number, size: (i: number) => number, group = Infinity) => {
      const at = performance.now();
      const n = Math.round((SECONDS * 1_000) / every);
      for (let i = 0; i < n; i++) {
        await wait(at + i * every - performance.now());
        const payload = new Uint8Array(size(i));
        new DataView(payload.buffer).setFloat64(0, performance.now());
        a.send(track, payload, { start: i % group === 0 });
      }
      return n;
    };
    // Voice, and the large picture of the demo: some 1 Mbit/s, with a key frame every 2 seconds.
    const [voice, video] = await Promise.all([send(1, 20, () => 84), send(2, 1000 / 24, (i) => (i % 48 === 0 ? 25_000 : 5_000), 48)]);
    await wait(3_000);
    const sorted = took.get(1)!.sort((x, y) => x - y);
    const ms = (q: number) => `${Math.max(0, sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? NaN).toFixed(0)} ms`;
    const bad = (track: number, of: number) => `${((1 - took.get(track)!.filter((x) => x <= LATE_MS).length / of) * 100).toFixed(1)}%`;
    console.log(`${process.argv[2]}%`.padEnd(21) + (transport === 'websocket' ? 'WebSocket' : 'WebTransport').padEnd(14) + ms(0.5).padEnd(20) + ms(0.99).padEnd(11) + ms(1).padEnd(9) + bad(1, voice).padEnd(14) + bad(2, video));
    a.close();
    b.close();
    await wait(300);
  }
  child.kill();
  process.exit(0);
}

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
import { LiveChannel } from '../../ref/src/live/channel.ts';
import { connectLive, type Transport, type TransportConstructor } from '../../ref/src/live/socket.ts';
import { createRelay } from '../../relay/src/server.ts';
import { decodeSaid, encodeSaid, type Said } from '../src/formats.ts';
import { Frames } from '../src/frames.ts';
import { serveTransport } from '../src/webtransport.ts';

const PORT = 8799;
const url = `http://127.0.0.1:${PORT}/`;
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
  console.log('lost by the network  over          voice: half within  99 in 100  worst    late or lost  video: frames late or lost  whole ones sent');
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
  for (const transport of ['websocket', 'webtransport'] as Transport[]) {
    const secret = createChannelSecret();
    const took = { sound: [] as number[], picture: [] as number[] };
    const sent = { picture: 0, whole: 0 };
    let whole = true;
    const since = (data: Uint8Array) => performance.now() - new DataView(data.buffer, data.byteOffset).getFloat64(0) - DELAY_MS * 2;
    const enter = async (take: (said: Said) => void) => {
      const c = new LiveChannel({
        secret,
        connect: () => connectLive(url, { transports: [transport], WebTransport: WebTransport as unknown as TransportConstructor }),
        token: () => auth,
        sign: (o) => createRecord({ author: root.identity, signer: own, kind: o.kind, published: timestamp(Date.now()), body: o.body as Body }),
        keyRecords: async () => [keyRecord],
        ondata: (_, data) => take(decodeSaid(data)!),
      });
      await c.join();
      return c;
    };
    // As the demo's screen does: after a gap nothing is shown until the next whole picture, which it asks for.
    const frames = new Frames((p) => took.picture.push(since(p.data)), () => b.send(encodeSaid({ type: 'want', size: 2 }), { reliable: true }));
    const [a, b] = [await enter((s) => (whole ||= s.type === 'want')), await enter((s) => (s.type === 'sound' ? took.sound.push(since(s.data)) : s.type === 'picture' && frames.take(s)))];
    const began = performance.now();
    while ([a, b].some((s) => s.people.length !== 1)) {
      if (performance.now() - began > 20_000) throw new Error('they never met');
      await wait(5);
    }
    await wait(1_000);
    const send = async (every: number, one: (now: (size: number) => Uint8Array) => void) => {
      const at = performance.now();
      const n = Math.round((SECONDS * 1_000) / every);
      for (let i = 0; i < n; i++) {
        await wait(at + i * every - performance.now());
        one((size) => {
          const data = new Uint8Array(size);
          new DataView(data.buffer).setFloat64(0, performance.now());
          return data;
        });
      }
      return n;
    };
    // Voice, and the large picture of the demo: some 1 Mbit/s, with a whole one whenever it's asked for.
    let number = 0;
    const [voice, video] = await Promise.all([
      send(20, (now) => a.send(encodeSaid({ type: 'sound', number: number++, data: now(84) }), { priority: 7 })),
      send(1000 / 24, (now) => {
        const key = whole;
        whole = false;
        if (key) sent.whole++;
        a.send(encodeSaid({ type: 'picture', size: 2, key, number: sent.picture++, data: now(key ? 25_000 : 5_000) }), { priority: 1 });
      }),
    ]);
    await wait(3_000);
    const sorted = took.sound.sort((x, y) => x - y);
    const ms = (q: number) => `${Math.max(0, sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? NaN).toFixed(0)} ms`;
    const bad = (what: 'sound' | 'picture', of: number) => `${((1 - took[what].filter((x) => x <= LATE_MS).length / of) * 100).toFixed(1)}%`;
    console.log(`${process.argv[2]}%`.padEnd(21) + (transport === 'websocket' ? 'WebSocket' : 'WebTransport').padEnd(14) + ms(0.5).padEnd(20) + ms(0.99).padEnd(11) + ms(1).padEnd(9) + bad('sound', voice).padEnd(14) + bad('picture', video).padEnd(29) + String(sent.whole));
    a.leave();
    b.leave();
    await wait(300);
  }
  child.kill();
  process.exit(0);
}

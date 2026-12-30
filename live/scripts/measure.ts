// How long packets take through a relay on this machine, and what they cost it:
// people who each send 50 a second, as voice does, to all the others.
//   node scripts/measure.ts [people…]

import { fork } from 'node:child_process';
import { once } from 'node:events';
import { createSigningKey, signer } from '../../ref/src/algs.ts';
import { authHeader, createAuth } from '../../ref/src/auth.ts';
import { RelayClient } from '../../ref/src/client.ts';
import { timestamp } from '../../ref/src/codec.ts';
import { SIGNING_KEY_KIND, standardKinds } from '../../ref/src/kinds.ts';
import { createKeyRecord, createRecord, type Body } from '../../ref/src/record.ts';
import { createChannelSecret } from '../../ref/src/live/keys.ts';
import { LiveSession } from '../../ref/src/live/session.ts';
import { joinChannel } from '../../ref/src/live/socket.ts';
import { FORMAT } from '../src/formats.ts';
import { createRelay } from '../../relay/src/server.ts';

const PORT = 8799;
const url = `http://127.0.0.1:${PORT}`;
const SECONDS = 5;
const EVERY = 20;
/** What a packet of voice holds. */
const PAYLOAD = 84;

if (process.argv[2] === 'relay') {
  const relay = createRelay({ port: PORT, url, database: ':memory:', publish: [{ where: {} }], auth: { work: { hashwx: 0 } }, live: { maxPeople: 200 } });
  await relay.listen();
  process.send!('ready');
  process.on('message', () => process.send!({ cpu: process.cpuUsage(), ...relay.live!.stats }));
} else {
  const child = fork(import.meta.filename, ['relay']);
  await once(child, 'message');
  const usage = async () => {
    child.send('usage');
    return ((await once(child, 'message')) as [{ cpu: NodeJS.CpuUsage; passed: number; dropped: number }])[0];
  };
  const relay = new RelayClient(url);
  // One identity is enough: each session has keys of its own.
  const root = signer('slh128s');
  const own = signer('falcon512', createSigningKey());
  await relay.publish(createKeyRecord({ root, key: own.key, updated: timestamp(Date.now()) }), standardKinds);
  const auth = authHeader(createAuth({ author: root.identity, signer: own, url, now: Date.now() }));

  console.log('people  all joined  half of packets  99 in 100  relay\'s CPU  missed');
  const sizes = process.argv.slice(2).map(Number);
  for (const n of sizes.length > 0 ? sizes : [2, 8, 16, 32]) {
    const secret = createChannelSecret();
    const took: number[] = [];
    const began = performance.now();
    const sessions = await Promise.all(
      Array.from({ length: n }, async () => {
        const { carrier } = await joinChannel(url, secret, { auth });
        const s: LiveSession = new LiveSession({
          secret,
          carrier,
          sign: (o) => createRecord({ author: root.identity, signer: own, kind: o.kind, published: timestamp(Date.now()), body: o.body as Body }),
          keyRecords: (author, key) => relay.query({ where: { kind: SIGNING_KEY_KIND, author, slot: key } }),
          ontracks: (p) => s.want(p, 1),
          ondata: (_, __, a) => took.push(performance.now() - new DataView(a.payload.buffer, a.payload.byteOffset).getFloat64(0)),
        });
        s.publish([{ track: 1, kind: FORMAT.audio, delivery: 'datagram' }]);
        await s.start();
        return s;
      }),
    );
    while (sessions.some((s) => s.peers.length < n - 1 || s.peers.some((p) => p.tracks.length === 0))) await new Promise((r) => setTimeout(r, 5));
    const joined = performance.now() - began;
    await new Promise((r) => setTimeout(r, 500));
    took.length = 0;
    const [from, at] = [await usage(), performance.now()];
    let sent = 0;
    // Spread over the time between two, as people aren't in step.
    await Promise.all(
      sessions.map(async (s, i) => {
        for (let k = 0; k < (SECONDS * 1000) / EVERY; k++) {
          const due = at + k * EVERY + (i * EVERY) / n;
          await new Promise((r) => setTimeout(r, Math.max(0, due - performance.now())));
          const payload = new Uint8Array(PAYLOAD);
          new DataView(payload.buffer).setFloat64(0, performance.now());
          s.send(1, payload);
          sent++;
        }
      }),
    );
    await new Promise((r) => setTimeout(r, 300));
    const to = await usage();
    const cpu = (to.cpu.user + to.cpu.system - from.cpu.user - from.cpu.system) / 1000 / (performance.now() - at);
    took.sort((a, b) => a - b);
    const ms = (q: number) => `${(took[Math.floor(took.length * q)] ?? NaN).toFixed(1)} ms`;
    console.log([String(n).padEnd(6), `${joined.toFixed(0)} ms`.padEnd(10), ms(0.5).padEnd(15), ms(0.99).padEnd(9), `${(cpu * 100).toFixed(0)}%`.padEnd(11), String(sent * (n - 1) - took.length)].join('  '));
    for (const s of sessions) s.close();
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill();
}

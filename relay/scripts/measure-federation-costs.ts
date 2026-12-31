// Measures what following many authors costs the relay that's followed, and the one that follows (07 §6):
//   node scripts/measure-federation-costs.ts [records] [authors]
//
// What measure-federation.ts in ref/ takes its times and sizes from.

import { rmSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import * as zlib from 'node:zlib';
import { b64u } from '../../ref/src/codec.ts';
import { cidOf, definitionBytes, kindOf, POST_DEFINITION, rawCid, Store, timestamp, type AnkhRecord } from '../../ref/src/index.ts';
import { K, makeIdentity, record, seed, T0, text } from '../../ref/test/helpers.ts';
import { SqliteBackend } from '../src/sqlite.ts';

const N = Number(process.argv[2] ?? 200_000);
const AUTHORS = Number(process.argv[3] ?? 20_000);
/** Authors in one query, as many as every relay takes (10 §1.2). */
const LIST = 1_000;
const DAY = 86_400_000;
const path = '/tmp/opencode/ankh-federation.db';
for (const s of ['', '-wal', '-shm']) rmSync(path + s, { force: true });

const backend = new SqliteBackend(path);
let now = T0;
const store = new Store(() => now, { backend, maxRead: { page: 5_000, set: 50_000 } });
store.accepts = () => true;
store.publish(makeIdentity('bench/owner').issue(0));
const POST = kindOf(POST_DEFINITION);
const added = store.addDefinition(POST, definitionBytes(POST_DEFINITION));
if (!added.ok) throw new Error(JSON.stringify(added));

let state = 1;
const random = () => {
  state = (state + 0x6d2b79f5) | 0;
  let x = Math.imul(state ^ (state >>> 15), 1 | state);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
const authors = Array.from({ length: AUTHORS }, (_, i) => `did:key:uoC${b64u.encode(seed(`a${i}`, 33))}`);
const WORDS =
  'the of and to in is you that it he was for on are as with his they at be this have from or one had by word but not what all were we when your can said there use an each which she do how their if will up other about out many then them these so some her would make like'.split(' ');
const KEY = rawCid(new Uint8Array(0));
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
let made = 0;
/** A post with random bytes for its signature, which nothing here checks. */
const post = (author: string): AnkhRecord => {
  const f = {
    author,
    key: KEY,
    kind: POST,
    slot: Array.from({ length: 13 }, () => LETTERS[Math.floor(random() * 26)]).join(''),
    published: timestamp(now),
    updated: timestamp(now),
    body: { content: Array.from({ length: 10 + Math.floor(random() * 40) }, () => WORDS[Math.floor(random() * WORDS.length)]).join(' ') },
  };
  return { id: cidOf(f as never), ...f, sig: b64u.encode(seed(`s${made++}`, 666)) } as unknown as AnkhRecord;
};
const pick = () => authors[Math.floor(random() * AUTHORS)]!;

// Ten days of posts.
for (let i = 0; i < N; i += 5_000)
  backend.transaction(() => {
    for (let j = 0; j < 5_000; j++) {
      now += Math.round((10 * DAY) / N);
      const r = store.put(post(pick()));
      if (!r.ok) throw new Error(r.message);
    }
  });

const say = (ms: number, what: string) => console.log(`${ms.toFixed(3).padStart(10)} ms  ${what}`);
const list = (i: number) => Array.from({ length: LIST }, (_, j) => authors[(i * 37 + j * 7) % AUTHORS]!);
function time(what: string, runs: number, f: (i: number) => unknown) {
  const t0 = performance.now();
  for (let i = 0; i < runs; i++) f(i);
  say((performance.now() - t0) / runs, what);
}

// What each record costs the relay that's followed, by what the streams are of.
const QUERIES: Record<string, (i: number) => object> = {
  '1,000 authors': (i) => ({ where: { author: { $in: list(i) } } }),
  'an author each': (i) => ({ where: { author: authors[i]! } }),
  everything: () => ({ where: {} }),
};
for (const [name, query] of Object.entries(QUERIES)) {
  const streams = Array.from({ length: 1_000 }, (_, i) => store.live(query(i)));
  // As the relay does, only those that name the author, or none, are looked at.
  const by = new Map<string, typeof streams>();
  for (const x of streams) for (const a of x.authors ?? ['']) by.set(a, [...(by.get(a) ?? []), x]);
  let sent = 0;
  let ms = 0;
  for (let i = 0; i < 60; i++) {
    now += 1;
    const e = post(authors[(i * 7) % AUTHORS]!);
    store.put(e);
    const t0 = performance.now();
    for (const s of [...(by.get('') ?? []), ...(by.get(e.author) ?? [])]) {
      if (s.stale) s.refresh();
      sent += s.arrive(e).length;
      s.gone();
    }
    if (i >= 10) ms += performance.now() - t0;
  }
  say(ms / 50, `a record to 1,000 streams of ${name}, sent to ${Math.round(sent / 60)}`);
}

// Sending: one record on one stream, compressed and flushed by itself.
{
  const z = zlib.createZstdCompress();
  let out = 0;
  z.on('data', (b: Buffer) => (out += b.length));
  const posts = Array.from({ length: 1_500 }, () => post(pick()));
  const t0 = performance.now();
  for (const e of posts) {
    z.write(`event: record\ndata: ${JSON.stringify(e)}\n\n`);
    await new Promise<void>((done) => z.flush(done as never));
  }
  say((performance.now() - t0) / posts.length, `a record written to one stream: ${Math.round(out / posts.length)} bytes`);
}

// Resuming from the last meta.seq.
for (const [what, ago, listed] of [['a moment', 0, true], ['a minute', 60_000, true], ['ten minutes', 600_000, true], ['an hour', DAY / 24, true], ['a day', DAY, true], ['three days', 3 * DAY, true], ['ten minutes', 600_000, false], ['an hour', DAY / 24, false], ['a day', DAY, false]] as const) {
  let n = 0;
  time(`resuming ${listed ? '1,000 authors' : 'everything'} after ${what}`, 5, (i) => {
    const where = listed ? { author: { $in: list(i + 100) } } : {};
    let seq = (now - ago) * 1_000;
    n = 0;
    for (;;) {
      const got = store.page({ where: { ...where, 'meta.seq': { $gt: seq } }, sort: { 'meta.seq': 1 }, limit: 500, fields: { 'meta.seq': 1 } }).records as unknown as { meta: { seq: number } }[];
      n += got.length;
      if (got.length < 500) break;
      seq = got.at(-1)!.meta.seq;
    }
  });
  console.log(`               ${n} records`);
}

// Comparing.
const lastDay = { $and: [{ updated: { $gte: timestamp(now - DAY) } }] };
time('splitting all by 1,000 authors', 5, (i) => store.split({ where: { author: { $in: list(i + 200) } }, split: 16 }));
time('splitting the last day of 1,000 authors', 5, (i) => store.split({ where: { author: { $in: list(i + 300) }, ...lastDay }, split: 16 }));
time('splitting the last day of everything, at first', 1, () => store.split({ where: lastDay, split: 16 }));
time('splitting the last day of everything, again', 5, () => store.split({ where: lastDay, split: 16 }));

// Taking records: what each costs the relay that follows.
const taker = new Store(() => now, { backend: new SqliteBackend(':memory:') });
taker.addDefinition(POST, definitionBytes(POST_DEFINITION));
const people = Array.from({ length: 6 }, (_, i) => makeIdentity(`federation/${i}`));
const keys = people.map((w) => w.issue(0));
const take = (r: AnkhRecord) => {
  const stored = taker.publish(r);
  if (!stored.ok) throw new Error(stored.message);
};
const signed = Array.from({ length: 60 }, (_, i) =>
  record(people[i % 6]!, { kind: K.post, slot: `zzzzzzzzzz${LETTERS[i % 26]}${LETTERS[Math.floor(i / 26)]}a`, at: now - T0 - 1_000, body: text(`hello ${i}`) }));
time('checking and storing a key record', keys.length, (i) => take(keys[i]!));
time('checking and storing a post', signed.length, (i) => take(signed[i]!));
console.log(`               a key record is ${zlib.zstdCompressSync(JSON.stringify(keys[0])).length} bytes`);

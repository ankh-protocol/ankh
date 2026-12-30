// Time what a relay does most, on a database of synthetic records:
//   node scripts/bench.ts [records] [database]
//
// Records are stored with Store.put, which takes them as already validated, so
// their signatures are placeholders: this measures storing and reading, not
// checking signatures, which a relay does once per record.

import { rmSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import {
  createKeyRecord,
  definitionBytes,
  DELETION_KIND,
  rawCid,
  cidOf,
  kindOf,
  mine,
  POST_DEFINITION,
  FOLLOW_DEFINITION,
  REACTION_DEFINITION,
  slotFrom,
  Store,
  timestamp,
  uriOf,
  type AnkhRecord,
  type Definition,
} from '../../ref/src/index.ts';
import { makeIdentity, T0 } from '../../ref/test/helpers.ts';
import { SqliteBackend } from '../src/sqlite.ts';

const N = Number(process.argv[2] ?? 100_000);
const path = process.argv[3] ?? '/tmp/opencode/ankh-bench.db';
for (const suffix of ['', '-wal', '-shm']) rmSync(path + suffix, { force: true });

const statement: Definition = (({ slot: _, ...post }) => ({ ...post, name: 'statement' }) as Definition)(POST_DEFINITION);
const KIND = { statement: kindOf(statement), reaction: kindOf(REACTION_DEFINITION), follow: kindOf(FOLLOW_DEFINITION), post: kindOf(POST_DEFINITION) };

const backend = new SqliteBackend(path);
const store = new Store(() => T0 + 1e12, { backend, maxRead: { page: 5_000, set: 50_000 } });
// Nothing here has a real key record, by which a store tells what signed a record, so every record passes `accept` (08 §7).
store.accepts = () => true;
const owner = makeIdentity('bench/owner');
store.publish(owner.issue(0));
for (const d of [statement, REACTION_DEFINITION, FOLLOW_DEFINITION]) {
  const r = store.addDefinition(kindOf(d), definitionBytes(d));
  if (!r.ok) throw new Error(`definition refused: ${JSON.stringify(r)}`);
}

// Identities: real did:keys aren't needed to store, only distinct strings in their form.
const AUTHORS = 2_000;
const authors = Array.from({ length: AUTHORS }, (_, i) => `did:key:uoC${String(i).padStart(44, 'x')}`);
const KEY = rawCid(new Uint8Array(0));
const SIG = 'A'.repeat(888);
const WORDS = 'ankh nostr relay quantum lattice falcon signature chess go music film garden coffee rust typescript sqlite index query feed home'.split(' ');
// mulberry32: deterministic, and even enough.
let rng = 1;
const random = () => {
  rng = (rng + 0x6d2b79f5) | 0;
  let x = Math.imul(rng ^ (rng >>> 15), 1 | rng);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
const rand = (n: number) => Math.floor(random() * n);
// Some authors post far more than others, as people do.
const author = () => authors[Math.floor(AUTHORS * random() ** 3)]!;

const following = (subject: string) => {
  const body = { subject };
  return { slot: slotFrom(FOLLOW_DEFINITION, { author: '', body })!, body };
};

let made = 0;
let mining = 0;
function make(fields: Omit<AnkhRecord, 'id' | 'sig' | 'key'>): AnkhRecord {
  const f = { ...fields, key: KEY } as Record<string, unknown>;
  const id = cidOf(f);
  // Few do work. The time it takes them isn't the relay's.
  const bits = made % 4_000 === 0 ? 12 : made % 64 === 0 ? 6 : 0;
  made++;
  if (bits > 0) {
    const t0 = performance.now();
    f.work = { hashwx: mine('hashwx', id, bits).proof };
    mining += performance.now() - t0;
  }
  return { id, ...f, sig: SIG } as unknown as AnkhRecord;
}

let t = T0;
const posts: AnkhRecord[] = [];
const reactions = new Map<AnkhRecord, number>();
const start = performance.now();
backend.transaction(() => {
  for (let i = 0; i < N; i++) {
    t += 1_000;
    const r = rand(100);
    if (r < 70 || posts.length < 10) {
      const words = Array.from({ length: 12 }, () => WORDS[rand(WORDS.length)]!);
      const e = make({ author: author(), kind: KIND.statement, published: timestamp(t), body: { content: words.join(' '), topics: [...new Set(words.slice(0, 2))] } } as never);
      posts.push(e);
      store.put(e);
    } else if (r < 95) {
      const target = posts[posts.length - 1 - Math.floor(Math.min(posts.length, 500) * random() ** 4)]!;
      reactions.set(target, (reactions.get(target) ?? 0) + 1);
      const body = { subject: uriOf(target), reactions: ['❤️'] };
      store.put(make({ author: author(), kind: KIND.reaction, published: timestamp(t), updated: timestamp(t), slot: slotFrom(REACTION_DEFINITION, { author: '', body })!, body } as never));
    } else {
      store.put(make({ author: author(), kind: KIND.follow, published: timestamp(t), updated: timestamp(t), ...following(authors[rand(AUTHORS)]!) } as never));
    }
  }
});
const loaded = performance.now() - start - mining;
console.log(`stored ${N} records in ${(loaded / 1000).toFixed(1)} s: ${Math.round(N / (loaded / 1000))} a second`);

// The heaviest poster, and someone who follows a few hundred people.
const me = authors[0]!;
backend.transaction(() => {
  for (let i = 0; i < 300; i++) {
    t += 1;
    store.put(make({ author: me, kind: KIND.follow, published: timestamp(t), updated: timestamp(t), ...following(authors[(i * 7) % AUTHORS]!) } as never));
  }
});
const popular = [...reactions].sort((a, b) => b[1] - a[1])[0]![0];

function time(name: string, f: () => unknown, runs = 20) {
  f();
  const t0 = performance.now();
  let out: unknown;
  for (let i = 0; i < runs; i++) out = f();
  const ms = (performance.now() - t0) / runs;
  const o = out as { records?: unknown[]; count?: number };
  const n = o.records ? `${o.records.length} records` : `a count of ${o.count}`;
  console.log(`${ms.toFixed(2).padStart(8)} ms  ${name} → ${n}`);
}

const follows = { $from: { kind: KIND.follow, author: me }, $select: 'body.subject' };
time('a record by id', () => store.page({ where: { id: posts[1234]!.id }, versions: 'all' }));
time('an author\'s statements, 20', () => store.page({ where: { author: authors[5]!, kind: KIND.statement }, limit: 20 }));
time('the latest statements, 50', () => store.page({ where: { kind: KIND.statement }, limit: 50 }));
time('a topic, 50', () => store.page({ where: { kind: KIND.statement, 'body.topics': 'quantum' }, limit: 50 }));
time('two topics at once, 50', () => store.page({ where: { kind: KIND.statement, 'body.topics': { $all: ['quantum', 'chess'] } }, limit: 50 }));
time('a home feed: a join on 300 follows, 50', () => store.page({ where: { kind: KIND.statement, author: { $in: follows } }, limit: 50 }));
time('the reactions to a post', () => store.page({ where: { kind: KIND.reaction, 'body.subject': uriOf(popular) } }));
time('count the reactions to a post', () => ({ count: store.count({ where: { kind: KIND.reaction, 'body.subject': uriOf(popular) } }) }));
// `time` runs each once before timing it, so these counts are kept by then. A new store keeps none.
const anew = () => new Store(store.now, { backend });
time('count an author\'s statements', () => ({ count: anew().count({ where: { kind: KIND.statement, author: authors[1]! } }) }), 5);
time('count all statements', () => ({ count: anew().count({ where: { kind: KIND.statement } }) }), 5);
time('count all statements again', () => ({ count: store.count({ where: { kind: KIND.statement } }) }));
time('count who wrote statements', () => ({ count: store.count({ where: { kind: KIND.statement }, distinct: 'author' }) }), 5);
const lately = { kind: KIND.statement, updated: { $gte: timestamp(t - (N / 30) * 1_000) } };
time('count the last thirtieth of statements', () => ({ count: anew().count({ where: lately }) }), 5);
time('count who wrote them', () => ({ count: store.count({ where: lately, distinct: 'author' }) }), 5);
time('count who reacted to a post or its author\'s others', () => ({ count: store.count({ where: { kind: KIND.reaction, 'body.subject': { $in: { $from: { kind: KIND.statement, author: popular.author }, $select: 'meta.uri' } } }, distinct: 'author' }) }), 5);
time('full text, 20', () => store.page({ where: { $text: 'lattice falcon' }, limit: 20 }), 5);
time('full text, best first, 20', () => store.page({ where: { kind: KIND.statement, $text: 'lattice falcon coffee' }, sort: { 'meta.score': -1 }, limit: 20 }), 5);
time('statements without a topic: read in order, checked one by one, 50', () => store.page({ where: { kind: KIND.statement, 'body.topics': { $nin: ['ankh', 'nostr', 'relay'] } }, limit: 50 }));
time('statements with 12 bits of work, 50', () => store.page({ where: { kind: KIND.statement, 'meta.work.hashwx': { $gte: 12 } }, limit: 50 }));
time('statements with 6 bits of work, 50', () => store.page({ where: { kind: KIND.statement, 'meta.work.hashwx': { $gte: 6 } }, limit: 50 }));
time('records with more than 1,250 bytes, 50', () => store.page({ where: { kind: KIND.statement, 'meta.bytes': { $gt: 1_250 } }, limit: 50 }));
time('statements since halfway, in the order they arrived, 100', () => store.page({ where: { kind: KIND.statement, 'meta.seq': { $gt: (T0 + 1e12) * 1_000 + N / 2 } }, sort: { 'meta.seq': 1 }, limit: 100 }));
time('everything, split in 16 ranges', () => anew().split({ where: {}, split: 16 }), 3);
time('everything, split again', () => store.split({ where: {}, split: 16 }));
time('all statements, split in 16 ranges', () => anew().split({ where: { kind: KIND.statement }, split: 16 }), 3);
time('all statements, split again', () => store.split({ where: { kind: KIND.statement }, split: 16 }));
time('a sixteenth of the statements, by time, split again', () => store.split({ where: { kind: KIND.statement, updated: { $gte: timestamp(t - (N / 16) * 1_000) } }, split: 16 }), 5);
time('an author\'s records, split in 16 ranges', () => store.split({ where: { author: authors[1]! }, split: 16 }), 5);
let after: string | undefined;
time('the next page of the latest statements, 100 deep', () => {
  const p = store.page({ where: { kind: KIND.statement }, limit: 100 }, after ? { after } : {});
  after = p.next;
  return p;
});

time('statements without topics, of which there are none: it stops at maxRead', () => store.page({ where: { kind: KIND.statement, 'body.topics': { $not: { $exists: true } } }, limit: 20 }), 5);
// One of each author (08 §5.1): a page looks up whether each new author on it had one before.
const oneEach = (name: string, where: object) => {
  const q = { where, distinct: 'author' as const, limit: 20 };
  time(name + ', one of each author, 20', () => store.page(q));
  const ms: number[] = [];
  const short: number[] = [];
  let sent = 0;
  for (let next: string | undefined, i = 0; i === 0 || next !== undefined; i++) {
    const t0 = performance.now();
    const p = store.page(q, next === undefined ? {} : { after: next });
    ms.push(performance.now() - t0);
    sent += p.records.length;
    if (p.records.length < 20) short.push(p.records.length);
    next = p.next;
  }
  const total = ms.reduce((a, b) => a + b, 0);
  console.log(`${(total / ms.length).toFixed(2).padStart(8)} ms  each of all ${ms.length} pages of it, at most ${Math.max(...ms).toFixed(1)} ms, ${short.length} short → ${sent} records`);
};
oneEach('the latest statements', { kind: KIND.statement });
oneEach('a home feed', { kind: KIND.statement, author: { $in: follows } });
oneEach('statements without a topic', { kind: KIND.statement, 'body.topics': { $nin: ['ankh', 'nostr', 'relay'] } });
// Someone who wrote the latest 20,000, before whoever else.
const flood = authors[7]!;
backend.transaction(() => {
  for (let i = 0; i < 20_000; i++) store.put(make({ author: flood, kind: KIND.statement, published: timestamp((t += 1)), body: { content: `flood ${i}` } } as never));
});
oneEach('statements after 20,000 by one author', { kind: KIND.statement });

// Streams: what each record that arrives costs, with many open at once.
const STREAMS = 1_000;
const RECORDS = 10;
function arrive(name: string, query: (i: number) => object, next: (i: number) => AnkhRecord) {
  const streams = Array.from({ length: STREAMS }, (_, i) => store.live(query(i)));
  let ms = 0;
  let sent = 0;
  for (let i = 0; i < RECORDS; i++) {
    const e = next(i);
    store.put(e);
    const t0 = performance.now();
    for (const s of streams) {
      if (s.stale) s.refresh();
      sent += s.arrive(e).length;
    }
    ms += performance.now() - t0;
  }
  console.log((ms / RECORDS).toFixed(2).padStart(8) + ' ms  a record to ' + STREAMS + ' streams, ' + name + ' → sent to ' + sent / RECORDS);
}
const statementBy = (author: string) => make({ author, kind: KIND.statement, published: timestamp((t += 1_000)), body: { content: 'hello' } } as never);
const followBy = (author: string, whom: string) => make({ author, kind: KIND.follow, published: timestamp((t += 1_000)), updated: timestamp(t), ...following(whom) } as never);
const some = (i: number) => Array.from({ length: 300 }, (_, j) => authors[(i + j * 7) % AUTHORS]!);
const feed = (who: string) => ({ where: { kind: KIND.statement, author: { $in: { $from: { kind: KIND.follow, author: who }, $select: 'body.subject' } } } });
arrive('of an author each', (i) => ({ where: { kind: KIND.statement, author: authors[i]! } }), (i) => statementBy(authors[i]!));
arrive('of 300 authors each', (i) => ({ where: { kind: KIND.statement, author: { $in: some(i) } } }), (i) => statementBy(authors[i]!));
arrive('each the feed of the same 300 follows', () => feed(me), (i) => statementBy(authors[i * 7]!));
arrive('each the feed of the same 300 follows, which each record adds to', () => feed(me), (i) => followBy(me, authors[1_999 - i]!));
arrive('each a feed of its own, a follow by one of them', (i) => feed(authors[i]!), (i) => followBy(authors[i]!, authors[1_900 - i]!));
arrive('each a feed of its own, a follow by someone else', (i) => feed(authors[i]!), (i) => followBy(authors[1_500 + i]!, me));

// Undoing what a stolen key did (01 §8.1): it deleted 50,000 posts, edited a page 10,000 times, and posted 40,000 times.
const victim = makeIdentity('bench/victim');
let clock = T0 + 1e12 + 1_000;
const robbed = new Store(() => clock, { backend, rollback: { batch: 100 } });
robbed.accepts = () => true;
robbed.publish(victim.issue(0));
const stolen = (fields: object) => ({ ...make({ author: victim.identity, ...fields } as never), key: victim.issue(0).slot! }) as AnkhRecord;
const byThem = (i: number, content: string) => stolen({ kind: KIND.statement, published: timestamp(t + i), body: { content: `${content} ${i}` } });
const page = (i: number) => stolen({ kind: KIND.follow, published: timestamp(t), updated: timestamp(t + i), slot: slotFrom(FOLLOW_DEFINITION, { author: '', body: { subject: me } })!, body: { subject: me, ...(i ? { petname: String(i) } : {}) } });
const lost = Array.from({ length: 50_000 }, (_, i) => byThem(i, 'mine'));
backend.transaction(() => [...lost, page(0)].forEach((e) => robbed.put(e)));
const theft = timestamp(clock);
clock += 1_000;
const took = performance.now();
backend.transaction(() => {
  for (let i = 0; i < lost.length; i += 250) robbed.put(stolen({ kind: DELETION_KIND, published: timestamp(t + i), body: { ids: lost.slice(i, i + 250).map((e) => e.id) } }));
});
console.log(`${((performance.now() - took) / lost.length).toFixed(3).padStart(8)} ms  each of 50,000 records deleted, 250 at a time`);
backend.transaction(() => {
  for (let i = 1; i <= 10_000; i++) robbed.put(page(i));
  for (let i = 0; i < 40_000; i++) robbed.put(byThem(i, 'scam'));
});
clock += 1_000;
const slices: number[] = [];
const slice = (f: () => unknown) => {
  const t0 = performance.now();
  f();
  slices.push(performance.now() - t0);
};
const revocation = createKeyRecord({ root: victim.root, key: victim.signing(0).key, published: victim.issue(0).published, updated: timestamp(clock), revoked: 'compromised', since: theft });
slice(() => robbed.put(revocation));
while (!robbed.settled) slice(() => robbed.rollBack());
const inAll = slices.reduce((a, b) => a + b, 0);
slices.sort((a, b) => a - b);
console.log(`${(inAll / 1000).toFixed(1).padStart(8)} s   to undo it all, in ${slices.length} turns: half took under ${slices[slices.length >> 1]!.toFixed(0)} ms, 99% under ${slices[Math.floor(slices.length * 0.99)]!.toFixed(0)} ms, and the longest ${slices.at(-1)!.toFixed(0)} ms`);
const left = robbed.count({ where: { author: victim.identity, kind: { $in: [KIND.statement, KIND.follow, DELETION_KIND].sort() } } });
if (left !== lost.length + 1) throw new Error(`${left} records are left, not ${lost.length + 1}`);
time('the latest statements, 50, after it', () => robbed.page({ where: { kind: KIND.statement }, limit: 50 }));
backend.close();

// The SQLite backend answers every query as the reference's memory backend
// does: the same records, in the same order, page by page.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createNobodyRecord, currentOf, DELETION_KIND, ERASURE_KIND, formatAddress, kindOf, SIGNING_KEY_KIND, MemoryBackend, rawCid, Store, utf8, timestamp, STANDARD_DEFINITIONS, WRAP_KIND, type AnkhRecord, type Definition } from '../../ref/src/index.ts';
import { at, DEFINITIONS, teach, following, K, makeIdentity, record, T0, text, type TestIdentity, reacting } from '../../ref/test/helpers.ts';
import { SqliteBackend } from '../src/sqlite.ts';

const people = ['a', 'b', 'c', 'd'].map((n) => makeIdentity(`sqlite/${n}`));
const NOW = T0 + 100_000_000;
const APPS = ['lantern', 'torch'].map((slot) => formatAddress(people[0]!.identity, K.essay, slot));
const TOPICS = ['ankh', 'nostr', 'quantum', 'chess', 'go'];

/** What `world` publishes, in order, once it was made. */
const made: AnkhRecord[] = [];

/** The same records, published to a store on each backend in the same order. */
function world(): { mem: Store; sql: Store; records: AnkhRecord[] } {
  const mem = new Store(() => NOW, { backend: new MemoryBackend() });
  const sql = new Store(() => NOW, { backend: new SqliteBackend(':memory:'), maxRead: { page: 25, set: 100_000 } });
  const records: AnkhRecord[] = [];
  const publish = (e: AnkhRecord) => {
    const a = mem.publish(e);
    const b = sql.publish(e);
    assert.deepEqual(b, a, JSON.stringify(e.body));
    records.push(e);
  };
  for (const p of people) publish(p.issue(0));
  for (const d of [...Object.values(STANDARD_DEFINITIONS), ...Object.values(DEFINITIONS)]) assert.deepEqual(teach(sql, d), teach(mem, d));
  if (made.length) {
    for (const e of made.slice(records.length)) publish(e);
    return { mem, sql, records };
  }
  let ms = 0;
  // Times repeat, so that ties are broken by id.
  const at = () => 1_000 * Math.floor((ms += 700) / 1_000);
  const pick = <T>(xs: T[], i: number) => xs[i % xs.length]!;
  for (let i = 0; i < 60; i++) {
    const who = pick(people, i * 7);
    publish(record(who, { at: at(), client: i % 3 === 0 ? pick(APPS, i / 3) : undefined, source: i % 4 === 0 ? `https://example.com/${i % 8}` : undefined, body: text(`statement ${i} about ${pick(TOPICS, i)} and ${pick(TOPICS, i * 3)}`, { topics: [...new Set([pick(TOPICS, i), pick(TOPICS, i * 3)])] }) }));
  }
  const articles: AnkhRecord[] = [];
  for (let i = 0; i < 12; i++) {
    const who = pick(people, i);
    const t1 = at();
    const v1 = record(who, { slot: `essay-${i}`, at: t1, body: { title: `Title ${i} on ${pick(TOPICS, i)}`, topics: [pick(TOPICS, i)], content: `Body ${i}`, image: { url: `https://example.com/${i}.png`, width: 100 * i } } });
    publish(v1);
    articles.push(v1);
    if (i % 3 === 0) publish(record(who, { slot: `essay-${i}`, at: at(), edits: v1, body: { title: `Title ${i}, edited`, topics: [pick(TOPICS, i + 1)] } }));
    if (i % 4 === 0) publish(record(who, { slot: `essay-${i}`, at: at(), edits: v1, body: { title: `Title ${i}, edited elsewhere` } }));
    // An edit that arrives last but is dated before the others: an old version as soon as it's stored.
    if (i % 6 === 0) publish(record(who, { slot: `essay-${i}`, at: t1 + 1, edits: v1, body: { title: `Title ${i}, edited on a slow clock` } }));
    // An edit by a client that didn't look.
    if (i % 5 === 0) publish(record(who, { slot: `essay-${i}`, at: at(), published: t1, body: { title: `Title ${i}, edited blind` } }));
  }
  // Listings, priced with ties, some without a price.
  for (let i = 0; i < 40; i++) {
    const who = pick(people, i * 3);
    publish(record(who, { kind: K.offer, slot: `offer-${i}`, at: at(), body: { title: `Offer ${i}`, ...(i % 9 === 0 ? {} : { price: (i % 7) * 100 }) } }));
  }
  for (let i = 0; i < 30; i++) {
    const who = pick(people, i * 5 + 1);
    const target = pick(articles, i * 7);
    publish(record(who, { ...reacting(formatAddress(target.author, K.essay, target.slot!), pick(['👍', '👎', '🔥'], i)), at: at() }));
  }
  for (let i = 0; i < 6; i++) publish(record(people[0]!, { ...following(pick(people, i + 1).identity), at: at() }));
  for (let i = 0; i < 6; i++) publish(record(people[0]!, { kind: K.nickname, slot: pick(people, i + 1).identity, at: at(), body: { name: `n` } }));
  // Delete some statements and an essay.
  const own = records.filter((e) => e.kind === K.statement && e.author === people[1]!.identity).slice(0, 3);
  publish(record(people[1]!, { kind: DELETION_KIND, at: at(), body: { ids: own.map((e) => e.id) } }));
  const art = articles.find((e) => e.author === people[2]!.identity)!;
  publish(record(people[2]!, { kind: DELETION_KIND, at: at(), body: { addresses: [formatAddress(art.author, K.essay, art.slot!)] } }));
  made.push(...records);
  return { mem, sql, records };
}

const QUERIES: unknown[] = [
  { where: {} },
  { where: { kind: K.statement } },
  { where: { kind: K.statement }, sort: { published: 1 } },
  { where: { kind: { $in: [K.statement, K.essay] } }, sort: { updated: -1 } },
  { where: { author: people[0]!.identity, kind: K.statement } },
  { where: { author: { $in: [people[0]!.identity, people[2]!.identity] }, kind: { $in: [K.statement, K.reaction] } } },
  // What an app made (02 §2.9), by itself and with other conditions, and what names none.
  { where: { client: APPS[0]! } },
  { where: { client: { $in: APPS }, author: people[0]!.identity }, sort: { published: 1 } },
  { where: { client: { $exists: true }, 'body.topics': 'go' } },
  { where: { kind: K.statement, client: { $exists: false } } },
  { where: { kind: K.statement, client: { $ne: APPS[1]! } } },
  // What is a copy of something (02 §2.10), and what isn't.
  { where: { source: 'https://example.com/4' } },
  { where: { source: { $in: ['https://example.com/0', 'https://example.com/4'] }, author: people[0]!.identity }, sort: { published: 1 } },
  { where: { source: { $exists: true }, 'body.topics': 'go' } },
  { where: { kind: K.statement, source: { $exists: false } } },
  // In the order they arrived, each numbered one more than the last, as the clock stands still.
  { where: {}, sort: { 'meta.seq': 1 } },
  { where: {}, sort: { 'meta.seq': -1 }, versions: 'all' },
  { where: { kind: K.essay }, sort: { 'meta.seq': 1 } },
  { where: { author: { $in: [people[0]!.identity, people[2]!.identity] } }, sort: { 'meta.seq': -1 } },
  { where: { 'body.topics': { $in: ['chess', 'go'] } }, sort: { 'meta.seq': 1 } },
  { where: { 'body.topics': 'go', 'meta.seq': { $gt: NOW * 1_000 + 30 } }, sort: { 'meta.seq': 1 } },
  { where: { kind: K.statement, 'meta.seq': { $gte: NOW * 1_000 + 20, $lt: NOW * 1_000 + 50 } }, sort: { 'meta.seq': -1 } },
  { where: { 'meta.seq': { $gt: NOW * 1_000 + 20, $lte: NOW * 1_000 + 50 } } },
  { where: { 'meta.seq': { $gt: NOW * 1_000 + 1_000 } }, sort: { 'meta.seq': 1 } },
  // By the clock, which is no order: checked one by one.
  { where: { kind: K.statement, 'meta.received': { $gte: timestamp(NOW) } } },
  { where: { 'meta.received': { $gt: timestamp(NOW) } } },
  { where: { 'meta.seq': NOW * 1_000 + 20 } },
  { where: { 'body.topics': 'quantum' } },
  { where: { 'body.topics': { $in: ['chess', 'go'] } } },
  { where: { 'body.topics': { $all: ['ankh', 'quantum'] } } },
  { where: { 'body.topics': { $only: ['ankh', 'quantum'] } } },
  { where: { 'body.topics': { $not: { $only: ['ankh', 'quantum'] } } } },
  { where: { 'body.topics': { $only: [] } } },
  { where: { 'body.topics': { $nin: ['ankh'] }, kind: K.statement } },
  { where: { kind: K.essay, 'body.image.width': { $gte: 300, $lt: 900 } } },
  { where: { 'body.topics': { $gt: 'b', $lt: 'p' } } },
  { where: { $and: [{ 'body.topics': { $gt: 'b' } }, { 'body.topics': { $lt: 'p' } }] } },
  { where: { kind: K.essay, 'body.image.width': { $exists: false } } },
  { where: { kind: K.essay }, versions: 'all' },
  { where: { kind: K.essay }, versions: 'all', sort: { updated: 1 } },
  { where: { kind: K.offer }, sort: { 'body.price': 1 } },
  // Nothing to look up: read in the order of the sorted path.
  { where: {}, sort: { 'body.price': 1 } },
  { where: { 'meta.bytes': { $lte: 100_000 } }, sort: { 'body.price': -1 } },
  { where: {}, sort: { 'body.price': -1 }, versions: 'all' },
  { where: { kind: { $in: [K.offer, K.essay] } }, sort: { 'body.price': -1 } },
  { where: { kind: K.offer, 'body.price': { $gte: 200, $lte: 400 } }, sort: { 'body.price': -1 } },
  { where: { author: people[0]!.identity, kind: K.offer }, sort: { 'body.price': 1 } },
  { where: { author: people[0]!.identity }, sort: { 'body.image.width': -1 } },
  { where: { kind: K.essay, 'body.title': { $prefix: 'tit' } } },
  { where: { kind: K.essay, 'body.title': { $prefix: 'the tit' } } },
  { where: { 'body.topics': { $exists: true } } },
  { where: { 'body.topics': { $exists: false } } },
  { where: { $text: 'statement quantum' } },
  { where: { $text: 'statement -chess' }, sort: { 'meta.score': -1 } },
  { where: { $text: '"about ankh"' } },
  { where: { kind: K.reaction, 'body.subject': formatAddress(people[0]!.identity, K.essay, 'essay-0') } },
  { where: { kind: K.reaction, 'body.reactions': '🔥' } },
  { where: { 'meta.uri': { $in: { $from: { kind: K.reaction, author: people[1]!.identity }, $select: 'body.subject' } } } },
  { where: { kind: K.statement, author: { $in: { $from: { kind: K.follow, author: people[0]!.identity }, $select: 'body.subject' } } } },
  { where: { kind: K.statement, author: { $in: { $from: { kind: K.follow, author: people[0]!.identity, 'body.subject': { $gte: 'did:key:', $lt: 'did:key;' } }, $select: 'body.subject' } } } },
  // By how a URI begins (kinds/follow.md), and ranges that SQL alone counts: by one value for all bounds, of their type.
  { where: { kind: K.follow, author: people[0]!.identity, 'body.subject': { $gte: 'did:key:', $lt: 'did:key;' } } },
  { where: { kind: K.follow, author: people[0]!.identity, 'body.subject': { $gte: 'nostr:', $lt: 'nostr;' } } },
  { where: { kind: K.statement, 'body.topics': { $gt: 'b', $lt: 'p' } } },
  { where: { kind: K.statement, $and: [{ 'body.topics': { $gt: 'b' } }, { 'body.topics': { $lt: 'p' } }] } },
  { where: { kind: K.statement, 'body.topics': { $gt: 1 } } },
  { where: { kind: K.essay, 'body.image.width': { $lt: 'a' } } },
  { where: { kind: K.essay, 'body.image.width': { $gt: 1, $lt: 'a' } } },
  { where: { kind: K.statement, $or: [{ author: people[3]!.identity }, { 'body.topics': 'go' }] } },
  { where: { $or: [{ kind: { $ne: K.statement }, author: people[0]!.identity }, { kind: { $nin: [K.statement, K.reaction] } }] } },
  { where: { kind: K.statement, published: { $gte: new Date(T0 + 10_000).toISOString(), $lt: new Date(T0 + 30_000).toISOString() } } },
  { where: { kind: K.statement, 'meta.bytes': { $lte: 2_000 } } },
  { where: { slot: { $exists: true }, kind: { $ne: K.reaction } } },
  { where: { 'meta.uri': { $in: { $from: { author: people[1]!.identity }, $select: 'meta.uri' } } } },
  { where: { kind: K.essay, 'meta.uri': { $in: { $from: { kind: K.reaction }, $select: 'body.subject' } } }, versions: 'all' },
  // Naming kinds, so SQL alone counts them: regular and addressable records' URIs, and none.
  { where: { kind: { $in: [K.statement, K.essay] }, 'meta.uri': { $in: { $from: { author: people[1]!.identity }, $select: 'meta.uri' } } } },
  { where: { kind: K.statement, 'meta.uri': { $in: [] } } },
];

test('every query: the same records in the same order, and the same pages', () => {
  const { mem, sql, records } = world();
  const statement = records.find((e) => e.kind === K.statement && e.author === people[0]!.identity)!;
  const uri = (author: string) => ({ where: { kind: K.statement, 'meta.uri': `ankh:${author}/${statement.id}` } });
  assert.equal(sql.count(uri(people[0]!.identity)), 1);
  assert.equal(sql.count(uri(people[1]!.identity)), 0);
  for (const q of [...QUERIES, uri(people[0]!.identity), uri(people[1]!.identity)]) {
    const name = JSON.stringify(q);
    const expected = mem.query(q).map((e) => e.id);
    for (const limit of [undefined, 1, 7]) {
      const seen: string[] = [];
      let after: string | undefined;
      for (let i = 0; i < 500; i++) {
        const page = sql.page(limit === undefined ? q : { ...(q as object), limit }, after === undefined ? {} : { after });
        seen.push(...page.records.map((e) => e.id));
        if (!page.next) break;
        after = page.next;
      }
      // How well a record matches a search is each relay's judgment (08 §3): SQLite ranks by BM25, so best-first orders may differ.
      const ranked = name.includes('meta.score');
      assert.deepEqual(ranked ? [...seen].sort() : seen, ranked ? [...expected].sort() : expected, `${name}, pages of ${limit ?? 'any size'}`);
    }
    if (!('sort' in (q as object)) && !(JSON.stringify(q).includes('$text'))) {
      const cq = { where: (q as { where: unknown }).where, ...((q as { versions?: string }).versions ? { versions: (q as { versions: string }).versions } : {}) };
      assert.equal(sql.count(cq), mem.count(cq), `count ${name}`);
      assert.deepEqual(sql.split({ ...cq, split: 16 }), mem.split({ ...cq, split: 16 }), `split ${name}`);
    }
  }
});

test('a big log is read in order of arrival from any point, past what a small set would hold', () => {
  const sql = new Store(() => NOW, { backend: new SqliteBackend(':memory:'), maxRead: { page: 100, set: 100 } });
  teach(sql, DEFINITIONS.statement);
  const key = people[0]!.issue(0);
  sql.put(key);
  const took = [key.id];
  for (let i = 0; i < 2_500; i++) {
    // Its signature is a stand-in, as put takes records as already validated.
    const e = record(people[0]!, { at: 5_000 - i, body: text(`${i}`, { topics: ['log'] }), signer: { ...people[0]!.signing(0), sign: () => 'AA' } });
    assert.deepEqual(sql.put(e), { ok: true });
    took.push(e.id);
  }
  for (const where of [{ kind: K.statement, 'body.topics': 'log' }, {}]) {
    for (const [dir, from] of [[1, '$gt'], [-1, '$lt']] as const) {
      const q = { where: { ...where, 'meta.seq': { [from]: NOW * 1_000 + 1_200 } }, sort: { 'meta.seq': dir }, limit: 60 };
      const seen: string[] = [];
      for (let after: string | undefined; ; ) {
        const page = sql.page(q, after === undefined ? {} : { after });
        seen.push(...page.records.map((e) => e.id));
        if (!page.next) break;
        after = page.next;
      }
      const expected = dir === 1 ? took.slice(1_201) : took.slice(0, 1_200).reverse();
      assert.deepEqual(seen, 'kind' in where ? expected.filter((id) => id !== key.id) : expected);
    }
  }
});

test('a database keeps the last meta.seq it gave, though its record is gone and the clock is behind (02 §4.2)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ankh-sqlite-'));
  try {
    const path = join(dir, 'relay.db');
    const first = new SqliteBackend(path);
    const a = record(people[0]!, { at: 1, body: text('first') });
    new Store(() => NOW, { backend: first }).put(a);
    first.delete(a.id);
    first.close();
    const again = new SqliteBackend(path);
    const b = record(people[0]!, { at: 2, body: text('second') });
    new Store(() => NOW - 5_000, { backend: again }).put(b);
    assert.deepEqual({ ...again.arrival(b.id) }, { seq: NOW * 1_000 + 1, received: timestamp(NOW - 5_000) });
    again.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('includes find the same records, in the same order (08 §9)', () => {
  const { mem, sql } = world();
  const include = [
    { where: { 'meta.uri': { $in: { $select: 'body.subject' } } } },
    { where: { 'meta.uri': { $in: { $select: 'body.subject' } } }, versions: 'all' },
    { where: { kind: K.reaction, author: people[2]!.identity, 'body.subject': { $in: { $select: 'body.subject' } } } },
    { where: { kind: K.follow, author: people[0]!.identity, 'body.subject': { $in: { $select: 'author' } } } },
    { where: { kind: K.nickname, author: people[0]!.identity, slot: { $in: { $select: 'author' } } } },
    { where: { kind: SIGNING_KEY_KIND, slot: { $in: { $select: 'key' } } } },
  ];
  for (const x of [include, include.toReversed(), include.slice(1)]) {
    const q = { where: { kind: K.reaction }, include: x };
    const [a, b] = [mem.page(q), sql.page(q, { limit: 1_000 })];
    assert.ok(a.included!.length > 10);
    assert.deepEqual(b.included, mem.page({ ...q, limit: b.records.length }).included);
  }
});

test('a page that reads its limit of records without finding enough ends short, with a cursor', () => {
  const { sql, mem } = world();
  // The rarest topic among statements: few match, and reading by time finds them slowly.
  const q = { where: { kind: K.statement, $or: [{ author: people[3]!.identity, 'body.topics': 'go' }] }, limit: 50 };
  const first = sql.page(q);
  assert.ok(first.next !== undefined, 'more to read');
  const all: string[] = [...first.records.map((e) => e.id)];
  for (let after: string | undefined = first.next; after; ) {
    const p = sql.page(q, { after });
    all.push(...p.records.map((e) => e.id));
    after = p.next;
  }
  assert.deepEqual(all, mem.query(q).map((e) => e.id));
});

test('a cursor can\'t be read, is good for its query alone, and outlives a restart (08 §5)', () => {
  const ann = people[0]!;
  const dir = mkdtempSync(join(tmpdir(), 'ankh-cursor-'));
  try {
    const open = () => {
      const backend = new SqliteBackend(join(dir, 'relay.db'));
      return { backend, store: new Store(() => NOW, { backend }) };
    };
    const { backend, store } = open();
    teach(store, DEFINITIONS.statement);
    const said = Array.from({ length: 8 }, (_, i) => record(ann, { at: 1 + i, body: text(`${i}`) })).reverse();
    for (const e of [ann.issue(0), ...said]) assert.ok(store.put(e).ok);
    const q = { where: { published: { $gte: said.at(-1)!.published } }, versions: 'all', limit: 3 };
    const { records, next } = store.page(q);
    assert.deepEqual(records.map((e) => e.id), said.slice(0, 3).map((e) => e.id));
    assert.equal(store.page(q).next, next, 'the same each time');
    const bytes = Buffer.from(next!, 'base64url').toString('latin1');
    for (const x of [said[2]!.id, said[2]!.published]) assert.ok(!bytes.includes(x));
    const changed = `${next!.slice(0, 100)}${next![100] === 'A' ? 'B' : 'A'}${next!.slice(101)}`;
    for (const other of [{ where: { author: ann.identity } }, { sort: { published: 1 } }, { versions: 'current' }, { distinct: 'author' }, { accept: { cid: [] } }]) {
      assert.throws(() => store.page({ ...q, ...other }, { after: next }), { code: 'invalid', message: /for this query/ }, JSON.stringify(other));
    }
    for (const same of [{ limit: 1 }, { fields: { id: 1 } }]) assert.equal(store.page({ ...q, ...same }, { after: next }).records[0]!.id, said[3]!.id);
    const readable = Buffer.from(JSON.stringify([said[2]!.published, said[2]!.id])).toString('base64url');
    for (const after of [changed, readable]) assert.throws(() => store.page(q, { after }), { code: 'invalid' });
    backend.close();

    const again = open();
    assert.deepEqual(again.store.page(q, { after: next }).records.map((e) => e.id), said.slice(3, 6).map((e) => e.id));
    again.backend.close();
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('how well a record matches a search doesn\'t depend on records that whoever asks may not find (08 §12)', () => {
  const [ann, ben] = [people[0]!, people[1]!];
  const open = Array.from({ length: 6 }, (_, i) => record(ann, { at: i, body: text(i === 1 ? 'the rare word, and more of it' : 'a common word') }));
  // Of a kind with readers, whose text is indexed.
  const definition = { ...DEFINITIONS.statement, name: 'example-letter', readers: ['author'] };
  const letters = Array.from({ length: 30 }, (_, i) => record(ben, { kind: kindOf(definition), at: 100 + i, body: text('rare rare rare') }));
  const [without, among] = [[], letters].map((more) => {
    const store = new Store(() => NOW, { backend: new SqliteBackend(':memory:') });
    for (const d of [DEFINITIONS.statement, definition]) assert.deepEqual(teach(store, d), { ok: true });
    for (const e of [ann.issue(0), ben.issue(0), ...more, ...open]) assert.ok(store.put(e).ok);
    return store;
  }) as [Store, Store];
  const q = { where: { $text: 'word rare' }, sort: { 'meta.score': -1 }, fields: { id: 1, 'meta.score': 1 } };
  const sent = without.page(q).records;
  assert.equal(sent.length, 1);
  assert.deepEqual(among.page(q).records, sent);
  assert.equal(among.page({ where: { kind: kindOf(definition), $text: 'rare' }, limit: 50 }, { viewer: ben.identity }).records.length, 30);
});

test('naming hidden kinds costs no more than the query says, and the rest is still found by what is rarest (08 §12)', () => {
  const [ann, ben] = [people[0]!, people[1]!];
  const body = { type: 'object', fields: { at: { type: 'string', max: 100, index: ['exact'] }, price: { type: 'integer', index: ['sort'] }, title: { type: 'string', max: 100, index: ['text'] } }, required: ['at'] } as const;
  const drops = Array.from({ length: 20 }, (_, i) => ({ name: `example-drop-${i}`, slot: { type: 'string' }, unlisted: 'body.at', body }) as unknown as Definition);
  const [open, memo] = [{ name: 'example-open', slot: { type: 'string' }, body }, { name: 'example-memo', slot: { type: 'string' }, readers: ['author'], body }] as unknown as [Definition, Definition];
  const backend = new SqliteBackend(':memory:');
  let ran = 0;
  const prepare = backend.db.prepare.bind(backend.db);
  backend.db.prepare = (sql: string) => {
    const st = prepare(sql);
    for (const how of ['all', 'get', 'iterate'] as const) {
      const f = st[how].bind(st) as (...x: unknown[]) => never;
      st[how] = (...x: unknown[]) => (ran++, f(...x));
    }
    return st;
  };
  const store = new Store(() => NOW, { backend, maxRead: { page: 50, set: 100 } });
  for (const d of [open, memo, ...drops]) assert.deepEqual(teach(store, d), { ok: true });
  for (const e of [ann.issue(0), ben.issue(0)]) assert.ok(store.put(e).ok);
  const made = (kind: string, slot: string, title = 'common', who = ann) => record(who, { kind, slot, at: Number(slot), published: Number(slot), body: { at: 'here', price: Number(slot), title } });
  backend.transaction(() => {
    // Enough to be past what a plan counts up to.
    const one = made(kindOf(open), '0');
    for (let i = 0; i < 1_500; i++) assert.ok(store.put({ ...one, id: rawCid(utf8(`${i}`)), slot: `${i}`, published: at(i), updated: at(i), body: { ...one.body, price: i } }).ok);
  });
  const [rare, mine] = [made(kindOf(open), '2000', 'rare'), made(kindOf(memo), '2001', 'rare')];
  const older = made(kindOf(memo), '1', 'rare', ann);
  for (const e of [rare, mine, older]) assert.ok(store.put(e).ok);

  const kinds = drops.map(kindOf);
  const cost = (q: unknown) => {
    ran = 0;
    assert.deepEqual(store.page(q), { records: [] });
    return ran;
  };
  const places = Array.from({ length: 200 }, (_, i) => `place ${i}`);
  for (const sort of [{ published: -1 }, { 'body.price': 1 }]) {
    const few = cost({ where: { kind: { $in: kinds.slice(0, 1) }, 'body.at': { $in: places } }, sort });
    assert.ok(cost({ where: { kind: { $in: kinds }, 'body.at': { $in: places } }, sort }) < few + 100, 'not a lookup for each kind and value');
  }
  cost({ where: { kind: { $in: kinds }, 'body.at': { $in: places }, id: rare.id } });

  // At once, not after pages of what doesn't match, in every order.
  for (const [sort, ids] of [[{ published: -1 }, [mine, rare, older]], [{ published: 1 }, [older, rare, mine]], [{ 'body.price': 1 }, [older, rare, mine]], [{ 'body.price': -1 }, [mine, rare, older]], [{ 'meta.seq': 1 }, [rare, mine, older]]] as const) {
    const q = { where: { kind: { $in: [open, memo].map(kindOf) }, $text: 'rare' }, sort };
    assert.deepEqual(store.page(q, { viewer: ann.identity }).records.map((e) => e.id), ids.map((e) => e.id), JSON.stringify(sort));
    const first = store.page({ ...q, limit: 1 }, { viewer: ann.identity });
    assert.deepEqual(store.page(q, { viewer: ann.identity, after: first.next }).records.map((e) => e.id), ids.slice(1).map((e) => e.id), JSON.stringify(sort));
  }
  backend.close();
});

test('a deleted address can\'t come back, and the current version is kept as versions arrive and go', () => {
  const { sql, mem } = world();
  for (const s of [mem, sql]) {
    const current = s.query({ where: { kind: K.essay, slot: 'essay-0' } });
    const all = s.query({ where: { kind: K.essay, slot: 'essay-0' }, versions: 'all' });
    assert.equal(all.length, 5);
    // The blind edit and the one from elsewhere are dated alike, so the one with the lower id is current (04 §3).
    assert.deepEqual(current.map((e) => e.id), [currentOf(all, undefined)!.id], 'the latest updated, though another arrived after it');
    assert.ok(['Title 0, edited blind', 'Title 0, edited elsewhere'].includes(current[0]!.body.title as string));
  }
  // A version dated before the current one, arriving last, doesn't become current.
  const who0: TestIdentity = people[0]!;
  const late = record(who0, { slot: 'order', at: 40_000_002, body: { title: 'late' } });
  const early = record(who0, { slot: 'order', at: 40_000_001, published: 40_000_000, body: { title: 'early' } });
  for (const s of [mem, sql]) {
    assert.deepEqual(s.publish(late), { ok: true });
    assert.deepEqual(s.publish(early), { ok: true, current: late.id });
    assert.deepEqual(s.query({ where: { slot: 'order' } }).map((e) => e.body.title), ['late']);
  }
  const who: TestIdentity = people[0]!;
  const v1 = record(who, { slot: 'later', at: 50_000_000, body: { title: 'x' } });
  const v2 = record(who, { slot: 'later', at: 50_000_001, edits: v1, body: { title: 'y' } });
  for (const s of [mem, sql]) {
    s.publish(v1);
    s.publish(v2);
    assert.deepEqual(s.query({ where: { slot: 'later' } }).map((e) => e.id), [v2.id]);
    assert.deepEqual(s.query({ where: { slot: 'later' }, versions: 'all' }).map((e) => e.id), [v2.id, v1.id]);
  }
});

test('an erasure deletes all of an identity\'s records, however many, and those they may delete, as the memory backend does (04 §5.1)', () => {
  const { mem, sql, records } = world();
  const who = people[0]!;
  const extra: AnkhRecord[] = [];
  // More than the backend reads at a time, many published at the same moment.
  for (let i = 0; i < 300; i++) extra.push(record(who, { at: 60_000_000 + (i % 3), body: text(`one of many, ${i}`) }));
  const wrap = createNobodyRecord({ kind: WRAP_KIND, published: at(60_000_000), body: { to: who.identity, kind: K.statement, key: who.issue(0).slot!, ciphertext: 'AAAA' } });
  const vanish = record(who, { signer: who.root, kind: ERASURE_KIND, at: 60_000_002, body: { identity: who.identity } });
  for (const s of [mem, sql]) {
    // Stored without checking the signatures of each, which publish does elsewhere.
    for (const e of [...extra, wrap]) assert.deepEqual(s.put(e), { ok: true });
    assert.deepEqual(s.publish(vanish), { ok: true });
    for (const e of [...extra, wrap, ...records.filter((x) => x.author === who.identity && x.kind !== SIGNING_KEY_KIND)]) assert.equal(s.get(e.id), undefined);
    const again = s.put(extra[0]!);
    assert.ok(!again.ok && again.code === 'deleted');
    assert.deepEqual(s.query({ where: { author: who.identity } }).map((e) => e.id).sort(), [who.issue(0).id, vanish.id].sort());
    assert.deepEqual(s.query({ where: { 'meta.deletes': who.identity } }).map((e) => e.id), [vanish.id]);
    for (const e of records.filter((x) => x.kind === SIGNING_KEY_KIND)) assert.ok(s.get(e.id));
  }
  const left = (s: Store) => records.filter((e) => s.get(e.id) !== undefined).map((e) => e.id);
  assert.deepEqual(left(sql), left(mem));
  assert.ok(left(sql).length > people.length);
  assert.equal(sql.count({ where: {} }), mem.count({ where: {} }));
});

test('a split count reads no record, however many there are, and only ids and times from its index', () => {
  const backend = new SqliteBackend(':memory:');
  const { records } = world();
  const small = new Store(() => NOW, { backend, maxRead: { page: 1, set: 1 } });
  for (const d of Object.values(DEFINITIONS)) teach(small, d);
  for (const e of records) small.put(e);
  for (const where of [{}, { kind: K.statement }, { kind: K.statement, updated: { $gte: new Date(T0 + 10_000).toISOString() } }, { author: people[0]!.identity }]) {
    const { count, ranges } = small.split({ where, split: 4 });
    assert.ok(count > 4 && ranges.length > 1);
    assert.equal(ranges.reduce((n, r) => n + r.count, 0), count);
  }
  const plan = backend.db.prepare("EXPLAIN QUERY PLAN SELECT r.tie AS id, r.updated FROM records r INDEXED BY records_updated WHERE 1 AND r.hidden = 0 AND (r.expires IS NULL OR r.expires > ?) AND r.current = 1 AND r.kind IN (?) AND r.updated >= ? ORDER BY r.updated, r.tie").all('', '', '') as { detail: string }[];
  assert.deepEqual(plan.map((p) => p.detail), ['SEARCH r USING COVERING INDEX records_updated (updated>?)']);
});

test('a page starts where the last one ended, without reading what came before again', () => {
  const backend = new SqliteBackend(':memory:');
  const asked = new Set<string>();
  const { db } = backend;
  const prepare = db.prepare.bind(db);
  db.prepare = (sql: string) => {
    asked.add(sql);
    return prepare(sql);
  };
  const position = { value: 'x', published: 'z', id: 'y' };
  const wheres = [{}, { kind: K.statement }, { kind: { $in: [K.statement, K.essay] } }];
  for (const where of wheres) for (const sort of ['published', 'updated']) for (const dir of [1, -1] as const) [...backend.scan({ where, versions: 'current', sort, dir, after: position, now: '', opens: [] }).rows];
  for (const dir of [1, -1] as const) [...backend.scan({ where: {}, versions: 'current', sort: 'body.price', dir, after: position, now: '', opens: [] }).rows];
  const pages = [...asked].filter((sql) => sql.includes('AS sv'));
  assert.ok(pages.length >= 10 && pages.some((sql) => sql.includes('t.value AS sv')));
  for (const sql of pages) {
    const plan = (prepare('EXPLAIN QUERY PLAN ' + sql).all(...Array.from({ length: sql.split('?').length - 1 }, () => 1)) as { detail: string }[]).map((x) => x.detail);
    assert.match(plan[0]!, /\((published|updated|value,published),tie\)[<>]\((\?,)?\?,\?\)/, sql);
    assert.ok(!plan.some((d) => d.includes('TEMP B-TREE')), sql);
  }
  backend.close();
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { AnkhError } from '../src/codec.ts';
import { addressOf, type AnkhRecord } from '../src/record.ts';
import { DELETION_KIND, KEY_KIND } from '../src/kinds.ts';
import { checkQuery, DEFAULT_LIMITS } from '../src/query.ts';
import { at, record, K, makeIdentity, on, storeWith, T0, text, uri, type TestIdentity } from './helpers.ts';

const ana = makeIdentity('q/ana');
const ben = makeIdentity('q/ben');
const cat = makeIdentity('q/cat');
const dan = makeIdentity('q/dan');
const people = [ana, ben, cat, dan];

let clock = 0;
function post(who: TestIdentity, o: Omit<Parameters<typeof record>[1], 'at'>): AnkhRecord {
  return record(who, { ...o, at: (clock += 1_000) });
}

/** A store with all four people's keys, and the test kinds, defined by Ana. */
function world() {
  return storeWith(T0 + 10_000_000, people);
}

const put = (s: ReturnType<typeof world>, ...es: AnkhRecord[]) => es.forEach((e) => assert.deepEqual(s.publish(e), { ok: true }, JSON.stringify(e.body)));
const ids = (es: AnkhRecord[]) => es.map((e) => e.id).sort();
const err = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as AnkhError).message;
  }
  return 'no error';
};
/** Neither key records nor definitions. */
const notCore = { $nin: [KEY_KIND] };

test('several authors and kinds: $in is OR within a field, members are ANDed', () => {
  const s = world();
  const a = post(ana, { body: text('hi') });
  const b = post(ben, { kind: K.repost, slot: formatAddress(ana.identity, K.article, 'elsewhere') });
  const c = post(cat, { body: text('meow') });
  put(s, a, b, c);
  assert.deepEqual(ids(s.query({ where: { author: { $in: [ana.identity, ben.identity] }, kind: { $in: [K.statement, K.repost] } } })), ids([a, b]));
  assert.deepEqual(ids(s.query({ where: { kind: notCore, $or: [{ author: ana.identity }, { kind: K.repost }] } })), ids([a, b]));
  assert.deepEqual(ids(s.query({ where: { author: { $nin: [ana.identity] }, kind: notCore } })), ids([b, c]));
  assert.deepEqual(ids(s.query({ where: { $nor: [{ author: ana.identity }, { kind: KEY_KIND }] } })), ids([b, c]));
  // A regular record has no slot or updated, so conditions on them don't match it.
  assert.deepEqual(ids(s.query({ where: { kind: notCore, slot: { $exists: true } } })), ids([b]));
  // ...except updated, which in a regular record is its published (05 §2.2).
  assert.deepEqual(ids(s.query({ where: { kind: notCore, updated: { $exists: false } } })), []);
  assert.deepEqual(ids(s.query({ where: { kind: notCore, updated: c.published } })), ids([c]));
  assert.deepEqual(ids(s.query({ where: { kind: notCore, updated: { $gte: b.published } } })), ids([b, c]));
  const all = s.query({ where: { kind: notCore }, versions: 'all' });
  assert.deepEqual(all.map((e) => e.id), [c, b, a].map((e) => e.id), 'sorted by updated, which is published in a regular record');
  assert.deepEqual(s.query({ where: { kind: notCore }, sort: { updated: 1 } }).map((e) => e.id), [a, b, c].map((e) => e.id));
});

test('body values: arrays match any element, $all needs every one', () => {
  const s = world();
  const both = post(ana, { body: text('a', { topics: ['quantum', 'nostr'] }) });
  const one = post(ana, { body: text('b', { topics: ['quantum'] }) });
  put(s, both, one);
  assert.deepEqual(ids(s.query({ where: { 'body.topics': 'quantum' } })), ids([both, one]));
  assert.deepEqual(ids(s.query({ where: { 'body.topics': { $all: ['quantum', 'nostr'] } } })), ids([both]));
  assert.deepEqual(ids(s.query({ where: { 'body.topics': { $in: ['nostr', 'other'] } } })), ids([both]));
  assert.deepEqual(ids(s.query({ where: { 'body.topics': { $nin: ['nostr'] }, kind: K.statement } })), ids([one]));
  assert.deepEqual(ids(s.query({ where: { $and: [{ 'body.topics': 'quantum' }, { 'body.topics': 'nostr' }] } })), ids([both]));
});

test('ranges, nested paths, $exists and $not', () => {
  const s = world();
  const wide = post(ana, { slot: 'wide', body: text('w', { image: { url: 'https://w.example/a.jpg', width: 1600 } }) });
  const narrow = post(ana, { slot: 'narrow', body: text('n', { image: { url: 'https://n.example/a.jpg', width: 600 } }) });
  const plain = post(ana, { slot: 'plain', body: text('p', { contentWarning: 'spoilers' }) });
  put(s, wide, narrow, plain);
  assert.deepEqual(ids(s.query({ where: { kind: K.article, 'body.image.width': { $gte: 1200 } } })), ids([wide]));
  assert.deepEqual(ids(s.query({ where: { kind: K.article, 'body.image.width': { $gt: 500, $lt: 1000 } } })), ids([narrow]));
  assert.deepEqual(ids(s.query({ where: { kind: K.article, 'body.image.width': { $exists: false } } })), ids([plain]));
  // image itself holds an object, which can't be indexed, so a condition on it is never decided.
  assert.deepEqual(s.query({ where: { kind: K.article, 'body.image': { $exists: false } } }), []);
  assert.deepEqual(ids(s.query({ where: { kind: K.article, 'body.contentWarning': { $exists: false } } })), ids([wide, narrow]));
  assert.deepEqual(ids(s.query({ where: { kind: K.article, 'body.image.width': { $not: { $gte: 1200 } } } })), ids([narrow, plain]));
  // A range never matches another type: a string is not greater than a number.
  assert.deepEqual(s.query({ where: { 'body.image.url': { $gt: 0 } } }), []);
  // Timestamps compare as strings.
  assert.deepEqual(ids(s.query({ where: { kind: K.article, published: { $gt: wide.published } } })), ids([narrow, plain]));
});

test('comments: a thread by its first URI, replies by their parent, and what is under any comment by its URI in ancestors (04 §7.3)', () => {
  const s = world();
  const page = 'https://example.com/why-ankh';
  const hello = post(ana, { kind: K.post, slot: 'ujjpzt4egdc3m', body: text('hello') });
  const onPost = post(ben, { kind: K.comment, slot: 'nrj5kcgxzshxo', body: text('hi', on(hello)) });
  const onComment = post(cat, { kind: K.comment, slot: 'g2jnmbbqjvxvf', body: text('hi both', on(onPost, [hello])) });
  const deeper = post(dan, { kind: K.comment, slot: 'xu2zqwoq5ybkc', body: text('hi all', on(onComment, [hello, onPost])) });
  const onPage = post(dan, { kind: K.comment, slot: 'e7mpwr5y4kbdy', body: text('good read', on(page)) });
  const underPage = post(ana, { kind: K.comment, slot: 'i2a4w6dsqtyjc', body: text('agreed', on(onPage, [page])) });
  put(s, hello, onPost, onComment, deeper, onPage, underPage);
  assert.deepEqual(ids(s.query({ where: { 'body.ancestors': uri(hello) } })), ids([onPost, onComment, deeper]), 'a thread under a post');
  assert.deepEqual(ids(s.query({ where: { 'body.parent': uri(hello) } })), ids([onPost]), 'its direct replies');
  assert.deepEqual(ids(s.query({ where: { 'body.ancestors': uri(onPost) } })), ids([onComment, deeper]), 'everything under a comment, however deep');
  assert.deepEqual(ids(s.query({ where: { 'body.ancestors': page } })), ids([onPage, underPage]), 'a thread under a web page');
  assert.deepEqual(ids(s.query({ where: { 'body.parent': { $in: [page, 'https://example.com/other'] } } })), ids([onPage]));
  // Comments on Ana's posts: their parents joined with her posts' addresses, which are their URIs.
  assert.deepEqual(ids(s.query({ where: { 'body.parent': { $in: { $from: { kind: K.post, author: ana.identity }, $select: 'meta.address' } } } })), ids([onPost]));
  assert.equal(s.count({ where: { 'body.ancestors': page } }), 2);
  // To a depth: two levels under the post, or one under the first comment, whose depth is 1; and a level at a time.
  assert.deepEqual(ids(s.query({ where: { 'body.ancestors': uri(hello), 'body.depth': { $lte: 2 } } })), ids([onPost, onComment]));
  assert.deepEqual(ids(s.query({ where: { 'body.ancestors': uri(onPost), 'body.depth': { $lte: 1 + 1 } } })), ids([onComment]));
  assert.deepEqual(s.query({ where: { 'body.ancestors': uri(hello) }, sort: { 'body.depth': 1 } }).map((e) => e.id), [onPost, onComment, deeper].map((e) => e.id));
  assert.deepEqual(s.query({ where: { 'body.ancestors': uri(hello) }, sort: { 'body.depth': 1 }, limit: 2 }).map((e) => e.id), [onPost, onComment].map((e) => e.id), 'the top of a thread first');
});

test('$elemMatch keeps conditions on the same element', () => {
  const s = world();
  const split = post(ana, { kind: K['zap-goal'], body: { zap: [{ to: ben.identity, weight: 1 }, { to: cat.identity, weight: 3 }] } });
  put(s, split);
  // Pooled across elements, this matches; within one element, it doesn't.
  assert.equal(s.query({ where: { 'body.zap.to': ben.identity, 'body.zap.weight': 3 } }).length, 1);
  assert.equal(s.query({ where: { 'body.zap': { $elemMatch: { to: ben.identity, weight: 3 } } } }).length, 0);
  assert.equal(s.query({ where: { 'body.zap': { $elemMatch: { to: cat.identity, weight: { $gte: 3 } } } } }).length, 1);
  const scores = post(ana, { kind: K.scores, body: { scores: [3, 9] } });
  put(s, scores);
  assert.equal(s.query({ where: { 'body.scores': { $elemMatch: { $gt: 5, $lt: 10 } } } }).length, 1);
  assert.equal(s.query({ where: { 'body.scores': { $elemMatch: { $gt: 3, $lt: 9 } } } }).length, 0);
  // A range's bounds in one condition are met by the same value, without $elemMatch (05 §2.2)...
  assert.equal(s.query({ where: { 'body.scores': { $gt: 3, $lt: 9 } } }).length, 0);
  assert.equal(s.query({ where: { 'body.scores': { $gt: 3, $lt: 10 } } }).length, 1);
  // ...while separate conditions each find their own element.
  assert.equal(s.query({ where: { $and: [{ 'body.scores': { $gt: 3 } }, { 'body.scores': { $lt: 9 } }] } }).length, 1);
  // The same filters on a record whose kind doesn't index the paths are never decided.
  put(s, post(ben, { kind: K.tally, body: { scores: [3, 9] } }));
  assert.equal(s.query({ where: { 'body.scores': { $elemMatch: { $gt: 5, $lt: 10 } } } }).length, 1);
  assert.equal(s.query({ where: { kind: { $in: [K.scores, K.tally] }, 'body.scores': { $not: { $elemMatch: { $gt: 3, $lt: 9 } } } } }).length, 1);
});

test('$prefix on a path, and $text over every text path of a record\'s kind', () => {
  const s = world();
  const art = post(ana, { slot: 'pq', body: text('Post-quantum signatures are big.', { title: 'Why Ankh' }) });
  const prof = post(ben, { kind: K.profile, slot: '', body: { name: 'Alexandra', content: '' } });
  // The same words, in a kind that indexes nothing: never found by them.
  const quiet = post(cat, { kind: K.note, body: text('Post-quantum signatures are big. Why Ankh') });
  put(s, art, prof, quiet);
  assert.deepEqual(ids(s.query({ where: { $text: 'quantum SIGNATURES' } })), ids([art]));
  assert.deepEqual(ids(s.query({ where: { $text: 'ankh signatures' } })), ids([art]), 'the title and the content are searched together');
  assert.deepEqual(s.query({ where: { $text: 'quantum lattices' } }), []);
  assert.deepEqual(ids(s.query({ where: { kind: K.profile, 'body.name': { $prefix: 'ale' } } })), ids([prof]));
  assert.deepEqual(ids(s.query({ where: { 'body.title': { $prefix: 'ank' } } })), ids([art]));
  // content is indexed text, not prefix, so $prefix on it is never decided.
  assert.deepEqual(s.query({ where: { 'body.content': { $prefix: 'sig' } } }), []);
});

test('$text: quoted phrases, and words and phrases excluded with -', () => {
  const s = world();
  const sigs = post(ana, { slot: 's', body: text('Post-quantum signatures are big.', { title: 'Signatures' }) });
  const keys = post(ben, { slot: 'k', body: text('Signatures from quantum computers? Big keys.', { title: 'Keys' }) });
  put(s, sigs, keys);
  const found = (q: string) => ids(s.query({ where: { $text: q } }));
  assert.deepEqual(found('quantum signatures').sort(), ids([sigs, keys]).sort(), 'words may be anywhere');
  assert.deepEqual(found('"quantum signatures"'), ids([sigs]), 'a phrase: together and in order');
  assert.deepEqual(found('"signatures quantum"'), []);
  assert.deepEqual(found('"keys signatures"'), [], 'a phrase stays within one text: not from the title into the content');
  assert.deepEqual(found('signatures -keys'), ids([sigs]));
  assert.deepEqual(found('signatures -"big keys"'), ids([sigs]));
  assert.deepEqual(found('signatures -"keys big"').sort(), ids([sigs, keys]).sort(), 'an excluded phrase only excludes it in order');
  assert.deepEqual(found('big-keys'), ids([keys]), 'a hyphen inside a term separates words, each needed, not a phrase');
  assert.deepEqual(found('signatures !!! -'), found('signatures'), 'terms without words are ignored');

  const bad = (q: string) => assert.throws(() => s.query({ where: { $text: q } }), /invalid: \$text/, q);
  bad('"unclosed phrase');
  bad('-signatures');
  bad('!!!');
});

test('sorting by score puts the best matches first', () => {
  const s = world();
  const once = post(ana, { slot: 'a', body: text('Ankh is a protocol.', { title: 'Protocols', topics: ['nostr'] }) });
  const thrice = post(ben, { slot: 'b', body: text('Why Ankh? Ankh survives.', { title: 'Ankh', topics: ['nostr'] }) });
  const other = post(cat, { slot: 'c', body: text('Ankh, elsewhere.', { title: 'Elsewhere', topics: ['other'] }) });
  put(s, once, thrice, other);
  const found = s.query({ where: { kind: K.article, 'body.topics': 'nostr', $text: 'ankh' }, sort: { 'meta.score': -1 } });
  assert.deepEqual(found.map((e) => e.id), [thrice.id, once.id]);
  const scored = s.answer({ where: { kind: K.article, 'body.topics': 'nostr', $text: 'ankh' }, sort: { 'meta.score': -1 }, fields: { id: 1, 'meta.score': 1 } });
  assert.deepEqual(scored, [{ id: thrice.id, meta: { score: 3 } }, { id: once.id, meta: { score: 1 } }]);
});

test('a body path is found only in records whose kinds index it, even by negations', () => {
  const s = world();
  const indexed = post(ana, { body: text('a', { topics: ['nostr'] }) });
  const unindexed = post(ben, { kind: K.note, body: text('b', { topics: ['nostr'] }) });
  put(s, indexed, unindexed);
  const kind = { $in: [K.statement, K.note] };
  assert.deepEqual(ids(s.query({ where: { 'body.topics': 'nostr' } })), ids([indexed]));
  assert.deepEqual(s.query({ where: { kind, 'body.topics': { $ne: 'nostr' } } }), []);
  assert.deepEqual(s.query({ where: { kind, 'body.topics': { $nin: ['nostr'] } } }), []);
  assert.deepEqual(s.query({ where: { kind, 'body.topics': { $exists: false } } }), []);
  assert.deepEqual(s.query({ where: { kind, $nor: [{ 'body.topics': 'nostr' }] } }), []);
  assert.deepEqual(s.query({ where: { kind, 'body.topics': { $not: { $eq: 'quantum' } } } }).map((e) => e.id), [indexed.id]);
  // $or is true if any part is true, so a header condition can carry a record.
  assert.deepEqual(ids(s.query({ where: { kind, $or: [{ 'body.topics': 'nostr' }, { author: ben.identity }] } })), ids([indexed, unindexed]));
  // A sort on a body path is only on one its kinds index sort.
  assert.equal(s.query({ where: { kind }, sort: { 'body.topics': 1 } }).length, 0);
});

test('sorting on a body path its kind indexes sort: records without a value there, or of kinds that don\'t, are left out', () => {
  const s = world();
  const listing = (who: typeof ana, slot: string, price?: number) => post(who, { kind: K.listing, slot, body: { title: slot, ...(price === undefined ? {} : { price }) } });
  const cheap = listing(ana, 'cheap', 300);
  const dear = listing(ben, 'dear', 1200);
  const middle = listing(cat, 'middle', 800);
  const tied = listing(ana, 'tied', 800);
  const unpriced = listing(ben, 'unpriced');
  // An article is in the answer to the same filter, but its kind doesn't index price.
  put(s, cheap, dear, middle, tied, unpriced, post(cat, { slot: 'x', body: text('x') }));
  const where = { kind: { $in: [K.listing, K.article] } };
  const byPrice = (dir: 1 | -1) => s.query({ where, sort: { 'body.price': dir } }).map((e) => e.id);
  const mid = [middle.id, tied.id].sort();
  assert.deepEqual(byPrice(1), [cheap.id, ...mid, dear.id]);
  assert.deepEqual(byPrice(-1), [dear.id, ...[...mid].reverse(), cheap.id]);
  // Pages go on where the last ended, through the tie.
  const seen: string[] = [];
  let after: string | undefined;
  do {
    const page = s.page({ where, sort: { 'body.price': 1 }, limit: 1 }, after === undefined ? {} : { after });
    seen.push(...page.records.map((e) => e.id));
    after = page.next;
  } while (after);
  assert.deepEqual(seen, byPrice(1));
});

test('joins: a home feed from follow slots, minus mutes', () => {
  const s = world();
  // Ana follows Ben and Cat, and mutes Cat.
  put(s, post(ana, { kind: K.follow, slot: ben.identity }), post(ana, { kind: K.follow, slot: cat.identity }), post(ana, { kind: K.mute, slot: cat.identity }));
  const fromBen = post(ben, { body: text('from Ben') });
  const fromCat = post(cat, { body: text('from Cat') });
  const fromDan = post(dan, { body: text('from Dan') });
  put(s, fromBen, fromCat, fromDan);

  const follows = { $from: { kind: K.follow, author: ana.identity }, $select: 'slot' };
  const mutes = { $from: { kind: K.mute, author: ana.identity }, $select: 'slot' };
  assert.deepEqual(ids(s.query({ where: { kind: K.statement, author: { $in: follows } } })), ids([fromBen, fromCat]));
  assert.deepEqual(ids(s.query({ where: { kind: K.statement, author: { $in: follows, $nin: mutes } } })), ids([fromBen]));

  // Unfollowing (a deletion of the follow's address) takes Ben out of the feed.
  put(s, post(ana, { kind: DELETION_KIND, body: { addresses: [formatAddress(ana.identity, K.follow, ben.identity)] } }));
  assert.deepEqual(ids(s.query({ where: { kind: K.statement, author: { $in: follows } } })), ids([fromCat]));
});

test('joins: selecting an author, an id, an address, a body field, and nesting', () => {
  const s = world();
  const hello = post(ana, { kind: K.post, slot: 'u5j4prqazvigh', body: text('hello') });
  put(s, hello);
  const r1 = post(ben, { kind: K.reaction, slot: addressOf(hello), body: { content: '+' } });
  const r2 = post(cat, { kind: K.reaction, slot: addressOf(hello), body: { content: '🔥' } });
  const benProfile = post(ben, { kind: K.profile, slot: '', body: { name: 'Ben' } });
  const danProfile = post(dan, { kind: K.profile, slot: '', body: { name: 'Dan' } });
  put(s, r1, r2, benProfile, danProfile);
  // Profiles of everyone who reacted to Ana's post.
  assert.deepEqual(
    ids(s.query({ where: { kind: K.profile, author: { $in: { $from: { kind: K.reaction, slot: addressOf(hello) }, $select: 'author' } } } })),
    ids([benProfile]),
  );
  // The posts Ben reacted to: their address is the reactions' slots.
  assert.deepEqual(ids(s.query({ where: { 'meta.address': { $in: { $from: { kind: K.reaction, author: ben.identity }, $select: 'slot' } } } })), ids([hello]));
  // ...and the reactions to the posts Ana wrote, by selecting their addresses.
  assert.deepEqual(ids(s.query({ where: { kind: K.reaction, slot: { $in: { $from: { kind: K.post, author: ana.identity }, $select: 'meta.address' } } } })), ids([r1, r2]));
  // Replies to Ana: one condition on whom they mention. Replies to her posts, by selecting their URIs.
  const reply = post(dan, { body: text('hi Ana', { parent: uri(hello), mentions: [ana.identity] }) });
  put(s, reply);
  assert.deepEqual(ids(s.query({ where: { 'body.mentions': ana.identity } })), ids([reply]));
  assert.deepEqual(ids(s.query({ where: { 'body.parent': { $in: { $from: { kind: K.post, author: ana.identity }, $select: 'meta.uri' } } } })), ids([reply]));
  // The posts Dan replied to, by the URIs his replies name. A regular record has a URI, not an address.
  assert.deepEqual(ids(s.query({ where: { 'meta.uri': { $in: { $from: { author: dan.identity }, $select: 'body.parent' } } } })), ids([hello]));
  assert.deepEqual(ids(s.query({ where: { kind: K.statement, 'meta.address': { $exists: true } } })), []);
  assert.deepEqual(ids(s.query({ where: { kind: K.statement, 'meta.uri': uri(reply) } })), ids([reply]));
  // Web of trust: posts by people followed by people Dan follows.
  put(s, post(dan, { kind: K.follow, slot: ben.identity }), post(ben, { kind: K.follow, slot: ana.identity }));
  const wot = { $in: { $from: { kind: K.follow, author: { $in: { $from: { kind: K.follow, author: dan.identity }, $select: 'slot' } } }, $select: 'slot' } };
  assert.deepEqual(ids(s.query({ where: { kind: K.post, author: wot } })), ids([hello]));
});

test('subquery limits: depth, count and values, refused rather than truncated', () => {
  const s = world();
  for (const p of [ben, cat, dan]) put(s, post(ana, { kind: K.follow, slot: p.identity }));
  const follows = { $from: { kind: K.follow, author: ana.identity }, $select: 'slot' };
  const small = { ...DEFAULT_LIMITS, maxSubqueryValues: 2 };
  assert.match(err(() => s.query({ where: { author: { $in: follows } } }, small)), /^unsupported: subqueries produce more than 2/);
  const deep = { $from: { author: { $in: { $from: { author: { $in: follows } }, $select: 'slot' } } }, $select: 'slot' };
  assert.match(err(() => s.query({ where: { author: { $in: deep } } })), /^unsupported: subqueries nested more than 2/);
  assert.match(err(() => s.query({ where: { $or: [1, 2, 3, 4, 5].map(() => ({ author: { $in: follows } })) } })), /^unsupported: more than 4 subqueries/);
});

test('invalid queries', () => {
  const bad = (q: unknown) => err(() => checkQuery(q));
  assert.match(bad({}), /a filter is an object/);
  assert.match(bad({ where: {}, filter: {} }), /unknown query member filter/);
  assert.match(bad({ where: { authors: ['x'] } }), /unknown field authors/);
  assert.match(bad({ where: { index: 'x' } }), /unknown field index/);
  assert.match(bad({ where: { 'body.Title': 'x' } }), /unknown field/);
  assert.match(bad({ where: { 'body.reply_version': 'x' } }), /unknown field/);
  assert.match(bad({ where: { 'body.reply-version': 'x' } }), /unknown field/);
  assert.equal(bad({ where: { 'body.replyVersion': 'x' } }), 'no error');
  assert.match(bad({ where: { kind: { $regex: 'n.*' } } }), /unknown operator \$regex/);
  assert.match(bad({ where: { author: { $all: ['a', 'b'] } } }), /could never match/);
  assert.match(bad({ where: { published: { $gt: 1765065600000 } } }), /compare it with a timestamp/);
  assert.match(bad({ where: { published: { $gt: '2026-12-01' } } }), /compare it with a timestamp/);
  assert.match(bad({ where: { 'body.topics': ['a', 'b'] } }), /string, integer or boolean/);
  assert.match(bad({ where: { 'body.image': { url: 'x' } } }), /whole object/);
  assert.match(bad({ where: { 'body.n': { $gt: true } } }), /compares strings or integers/);
  assert.match(bad({ where: { author: { $in: { $from: {}, $select: 'slot', $limit: 1 } } } }), /\$from and \$select/);
  assert.match(bad({ where: {}, sort: { published: -1, updated: 1 } }), /one field/);
  assert.match(bad({ where: {}, versions: 'some' }), /versions/);
  assert.match(bad({ where: { 'body.content': { $text: 'x' } } }), /top level of where/);
  assert.match(bad({ where: { $or: [{ $text: 'x' }] } }), /top level of where/);
  assert.match(bad({ where: { author: { $in: { $from: { $text: 'x' }, $select: 'author' } } } }), /top level of where/);
  assert.match(bad({ where: { $text: '  !! ' } }), /at least one word/);
  assert.match(bad({ where: {}, sort: { 'meta.score': -1 } }), /needs \$text/);
  assert.match(bad({ where: { $text: 'x' }, sort: { 'meta.score': 1 } }), /best matches first/);
  assert.equal(bad({ where: { kind: K.statement, $text: 'x' }, sort: { 'meta.score': -1 } }), 'no error');
  assert.match(bad({ where: { $text: 'x' }, sort: { score: -1 } }), /sort is by published, updated, a body path/);
  for (const field of ['author', 'kind', 'slot', 'expires', 'id', 'meta.bytes']) assert.match(bad({ where: {}, sort: { [field]: 1 } }), /sort is by/, field);
  assert.match(bad({ where: { address: 'x' } }), /unknown field address/);
  assert.equal(bad({ where: { published: { $gte: at(0) } }, sort: { 'body.start': 1 }, limit: 10, versions: 'all' }), 'no error');
});

test('pages: a cursor goes on where the last page ended, ties included', () => {
  const s = world();
  const es = [post(ana, { body: text('one') }), post(ben, { body: text('two') }), post(cat, { body: text('three') })];
  // Three records at the same time, which go by their ids.
  const tied = [ana, ben, cat].map((who, i) => record(who, { at: 9_000_000, body: text(`tied ${i}`) }));
  put(s, ...es, ...tied);
  const where = { kind: K.statement };
  const all = s.query({ where }).map((e) => e.id);
  assert.equal(all.length, 6);
  assert.deepEqual(all.slice(0, 3), tied.map((e) => e.id).sort().reverse(), 'ties go by id, the greatest first in a descending sort');
  const seen: string[] = [];
  let after: string | undefined;
  for (let i = 0; i < 10; i++) {
    const page = s.page({ where, limit: 2 }, after === undefined ? {} : { after });
    seen.push(...page.records.map((e) => e.id));
    if (!page.next) break;
    after = page.next;
  }
  assert.deepEqual(seen, all, 'pages of two give every record once, in order');
  assert.throws(() => s.page({ where, limit: 2 }, { after: 'nonsense' }), /invalid/);
  // A store that may read only five records for an answer: one that reads in order sends a short page with a
  // cursor; one that has to read everything to sort it (as the reference does) refuses.
  const small = storeWith(T0 + 10_000_000, people, { maxRead: { page: 5, set: 5 } });
  put(small, ...es, ...tied);
  let short;
  try {
    short = small.page({ where });
  } catch (e) {
    assert.match((e as Error).message, /unsupported/);
  }
  if (short) assert.ok(short.next !== undefined && short.records.length < all.length);
});

test('keys: a page brings every version of the key record of each key that signed a record on it, each key once, and needs whole records (05 §3)', () => {
  const s = world();
  // Ben's key is renewed, so its key record has two versions, both sent.
  const benRenewed = ben.issue(0, { at: 500, prev: ben.issue(0), name: 'Ben\'s phone' });
  put(s, benRenewed);
  // Ana signs with a second key too.
  const anaSecond = ana.issue(1, { at: 600 });
  put(s, anaSecond);
  const es = [post(ana, { body: text('a') }), post(ana, { body: text('b') }), post(ben, { body: text('c') }), post(ana, { n: 1, body: text('d') })];
  put(s, ...es);
  const where = { kind: K.statement, author: { $in: [ana.identity, ben.identity] } };
  const page = s.page({ where, keys: true });
  assert.deepEqual(page.records.map((e) => e.id), s.query({ where }).map((e) => e.id), 'the same records as without keys');
  const expected = [
    { author: ana.identity, versions: [ana.issue(0)] },
    { author: ana.identity, versions: [anaSecond] },
    { author: ben.identity, versions: [ben.issue(0), benRenewed] },
  ].sort((a, b) => (a.author < b.author ? -1 : a.author > b.author ? 1 : a.versions[0]!.slot! < b.versions[0]!.slot! ? -1 : 1));
  assert.deepEqual(page.keys!.map((k) => k.id), expected.flatMap((x) => x.versions.map((v) => v.id)), 'by author, then slot, then oldest version first');
  assert.equal(s.page({ where }).keys, undefined, 'none unless asked');
  assert.equal(s.page({ where, keys: false }).keys, undefined);
  // Each page carries the keys of its own records, though an earlier one sent them.
  const first = s.page({ where, keys: true, limit: 1 });
  const second = s.page({ where, keys: true, limit: 1 }, { after: first.next! });
  for (const p of [first, second]) {
    const used = new Set((p.records as unknown as AnkhRecord[]).map((e) => formatAddress(e.author, KEY_KIND, e.key!)));
    assert.deepEqual(new Set(p.keys!.map((k) => addressOf(k))), used);
  }
  // Key records are signed by the root, so they bring none.
  assert.deepEqual(s.page({ where: { kind: KEY_KIND, author: ana.identity }, keys: true }).keys, []);
  // A page with nothing on it has none.
  assert.deepEqual(s.page({ where: { kind: K.statement, author: cat.identity }, keys: true }).keys, []);
  // keys is a boolean, sends key records to check whole records, and isn't for counts.
  assert.match(err(() => checkQuery({ where: {}, keys: 1 })), /invalid: keys is true or false/);
  assert.match(err(() => checkQuery({ where: {}, keys: true, fields: { sig: 0 } })), /invalid: keys .* not with fields/);
  assert.equal(err(() => checkQuery({ where: {}, keys: false, fields: { sig: 0 } })), 'no error');
  assert.match(err(() => s.count({ where: {}, keys: true })), /invalid: a count has no keys/);
});

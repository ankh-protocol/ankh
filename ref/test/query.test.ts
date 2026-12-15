import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AnkhError } from '../src/codec.ts';
import { formatAddress, type Event } from '../src/event.ts';
import { checkQuery, DEFAULT_LIMITS } from '../src/query.ts';
import { Store } from '../src/store.ts';
import { at, event, makeIdentity, T0, text, type TestIdentity } from './helpers.ts';

const ana = makeIdentity('q/ana');
const ben = makeIdentity('q/ben');
const cat = makeIdentity('q/cat');
const dan = makeIdentity('q/dan');
const people = [ana, ben, cat, dan];

let clock = 0;
function post(who: TestIdentity, o: Omit<Parameters<typeof event>[1], 'at'>): Event {
  return event(who, { ...o, at: (clock += 1_000) });
}

/** A store with all four people's keys. */
function world() {
  const s = new Store(() => T0 + 10_000_000);
  for (const p of people) assert.equal(s.publish(p.issue(0)).ok, true);
  return s;
}

const put = (s: Store, ...es: Event[]) => es.forEach((e) => assert.deepEqual(s.publish(e), { ok: true }, JSON.stringify(e.body)));
const ids = (es: Event[]) => es.map((e) => e.id).sort();
const err = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as AnkhError).message;
  }
  return 'no error';
};

test('several authors and kinds: $in is OR within a field, members are ANDed', () => {
  const s = world();
  const a = post(ana, { slot: 'a1', body: text('hi') });
  const b = post(ben, { kind: 'repost', slot: a.id });
  const c = post(cat, { slot: 'c1', body: text('meow') });
  put(s, a, b, c);
  assert.deepEqual(ids(s.query({ where: { author: { $in: [ana.identity, ben.identity] }, kind: { $in: ['post', 'repost'] } } })), ids([a, b]));
  assert.deepEqual(ids(s.query({ where: { kind: { $ne: 'key' }, $or: [{ author: ana.identity }, { kind: 'repost' }] } })), ids([a, b]));
  assert.deepEqual(ids(s.query({ where: { author: { $nin: [ana.identity] }, kind: { $ne: 'key' } } })), ids([b, c]));
  assert.deepEqual(ids(s.query({ where: { $nor: [{ author: ana.identity }, { kind: 'key' }] } })), ids([b, c]));
});

const postIndex = { content: 'text', topics: 'exact' };

test('body values: arrays match any element, $all needs every one', () => {
  const s = world();
  const both = post(ana, { slot: 'x1', body: text('a', { topics: ['quantum', 'nostr'] }), index: postIndex });
  const one = post(ana, { slot: 'x2', body: text('b', { topics: ['quantum'] }), index: postIndex });
  put(s, both, one);
  assert.deepEqual(ids(s.query({ where: { 'body.topics': 'quantum' } })), ids([both, one]));
  assert.deepEqual(ids(s.query({ where: { 'body.topics': { $all: ['quantum', 'nostr'] } } })), ids([both]));
  assert.deepEqual(ids(s.query({ where: { 'body.topics': { $in: ['nostr', 'other'] } } })), ids([both]));
  assert.deepEqual(ids(s.query({ where: { 'body.topics': { $nin: ['nostr'] }, kind: 'post' } })), ids([one]));
  assert.deepEqual(ids(s.query({ where: { $and: [{ 'body.topics': 'quantum' }, { 'body.topics': 'nostr' }] } })), ids([both]));
});

test('ranges, nested paths, $exists and $not', () => {
  const s = world();
  const index = { 'image.url': 'exact', 'image.width': 'exact', 'content-warning': 'exact' };
  const wide = post(ana, { kind: 'article', slot: 'wide', body: text('w', { image: { url: 'https://w', width: 1600 } }), index });
  const narrow = post(ana, { kind: 'article', slot: 'narrow', body: text('n', { image: { url: 'https://n', width: 600 } }), index });
  const plain = post(ana, { kind: 'article', slot: 'plain', body: text('p', { 'content-warning': 'spoilers' }), index });
  put(s, wide, narrow, plain);
  assert.deepEqual(ids(s.query({ where: { kind: 'article', 'body.image.width': { $gte: 1200 } } })), ids([wide]));
  assert.deepEqual(ids(s.query({ where: { kind: 'article', 'body.image.width': { $gt: 500, $lt: 1000 } } })), ids([narrow]));
  assert.deepEqual(ids(s.query({ where: { kind: 'article', 'body.image.width': { $exists: false } } })), ids([plain]));
  // image itself holds an object, which can't be indexed, so a condition on it is never decided.
  assert.deepEqual(s.query({ where: { kind: 'article', 'body.image': { $exists: false } } }), []);
  assert.deepEqual(ids(s.query({ where: { kind: 'article', 'body.content-warning': { $exists: false } } })), ids([wide, narrow]));
  assert.deepEqual(ids(s.query({ where: { kind: 'article', 'body.image.width': { $not: { $gte: 1200 } } } })), ids([narrow, plain]));
  // A range never matches another type: a string is not greater than a number.
  assert.deepEqual(s.query({ where: { 'body.image.url': { $gt: 0 } } }), []);
  // Timestamps compare as strings.
  assert.deepEqual(ids(s.query({ where: { kind: 'article', published: { $gt: wide.published } } })), ids([narrow, plain]));
});

test('$elemMatch keeps conditions on the same element', () => {
  const s = world();
  const split = post(ana, {
    kind: 'zap-goal',
    slot: 'z',
    body: { zap: [{ to: ben.identity, weight: 1 }, { to: cat.identity, weight: 3 }] },
    index: { 'zap.to': 'exact', 'zap.weight': 'exact' },
  });
  put(s, split);
  // Pooled across elements, this matches; within one element, it doesn't.
  assert.equal(s.query({ where: { 'body.zap.to': ben.identity, 'body.zap.weight': 3 } }).length, 1);
  assert.equal(s.query({ where: { 'body.zap': { $elemMatch: { to: ben.identity, weight: 3 } } } }).length, 0);
  assert.equal(s.query({ where: { 'body.zap': { $elemMatch: { to: cat.identity, weight: { $gte: 3 } } } } }).length, 1);
  const scores = post(ana, { kind: 'scores', slot: 's', body: { scores: [3, 9] }, index: { scores: 'exact' } });
  put(s, scores);
  assert.equal(s.query({ where: { 'body.scores': { $elemMatch: { $gt: 5, $lt: 10 } } } }).length, 1);
  assert.equal(s.query({ where: { 'body.scores': { $elemMatch: { $gt: 3, $lt: 9 } } } }).length, 0);
  // Without $elemMatch, each condition finds its own element (05 §2.2).
  assert.equal(s.query({ where: { 'body.scores': { $gt: 3, $lt: 9 } } }).length, 1);
  // The same filters on an event that doesn't index the paths are never decided.
  put(s, post(ben, { kind: 'scores', slot: 's', body: { scores: [3, 9] } }));
  assert.equal(s.query({ where: { 'body.scores': { $elemMatch: { $gt: 5, $lt: 10 } } } }).length, 1);
  assert.equal(s.query({ where: { kind: 'scores', 'body.scores': { $not: { $elemMatch: { $gt: 3, $lt: 9 } } } } }).length, 1);
});

test('$prefix on a path, and $text over every text path of an event', () => {
  const s = world();
  const articleIndex = { title: ['prefix', 'text'], content: 'text' };
  const art = post(ana, { kind: 'article', slot: 'pq', body: text('Post-quantum signatures are big.', { title: 'Why Ankh' }), index: articleIndex });
  const prof = post(ben, { kind: 'profile', slot: '', body: { name: 'Alexandra', content: '' }, index: { name: ['prefix', 'text'], content: 'text' } });
  // The same words, but nothing indexed: never found by them.
  const quiet = post(cat, { kind: 'article', slot: 'pq', body: text('Post-quantum signatures are big.', { title: 'Why Ankh' }) });
  put(s, art, prof, quiet);
  assert.deepEqual(ids(s.query({ where: { $text: 'quantum SIGNATURES' } })), ids([art]));
  assert.deepEqual(ids(s.query({ where: { $text: 'ankh signatures' } })), ids([art]), 'the title and the content are searched together');
  assert.deepEqual(s.query({ where: { $text: 'quantum lattices' } }), []);
  assert.deepEqual(ids(s.query({ where: { kind: 'profile', 'body.name': { $prefix: 'ale' } } })), ids([prof]));
  assert.deepEqual(ids(s.query({ where: { 'body.title': { $prefix: 'ank' } } })), ids([art]));
  // content is indexed text, not prefix, so $prefix on it is never decided.
  assert.deepEqual(s.query({ where: { 'body.content': { $prefix: 'sig' } } }), []);
});

test('$text: quoted phrases, and words and phrases excluded with -', () => {
  const s = world();
  const index = { title: 'text', content: 'text' };
  const sigs = post(ana, { kind: 'article', slot: 's', body: text('Post-quantum signatures are big.', { title: 'Signatures' }), index });
  const keys = post(ben, { kind: 'article', slot: 'k', body: text('Signatures from quantum computers? Big keys.', { title: 'Keys' }), index });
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
  const index = { title: ['prefix', 'text'], content: 'text', topics: 'exact' };
  const once = post(ana, { kind: 'article', slot: 'a', body: text('Ankh is a protocol.', { title: 'Protocols', topics: ['nostr'] }), index });
  const thrice = post(ben, { kind: 'article', slot: 'b', body: text('Why Ankh? Ankh survives.', { title: 'Ankh', topics: ['nostr'] }), index });
  const other = post(cat, { kind: 'article', slot: 'c', body: text('Ankh, elsewhere.', { title: 'Elsewhere', topics: ['other'] }), index });
  put(s, once, thrice, other);
  const found = s.query({ where: { kind: 'article', 'body.topics': 'nostr', $text: 'ankh' }, sort: { score: -1 } });
  assert.deepEqual(found.map((e) => e.id), [thrice.id, once.id]);
});

test('a body path is found only in events that index it, even by negations', () => {
  const s = world();
  const indexed = post(ana, { slot: 'i', body: text('a', { topics: ['nostr'] }), index: postIndex });
  const unindexed = post(ben, { slot: 'u', body: text('b', { topics: ['nostr'] }) });
  put(s, indexed, unindexed);
  assert.deepEqual(ids(s.query({ where: { 'body.topics': 'nostr' } })), ids([indexed]));
  assert.deepEqual(s.query({ where: { kind: 'post', 'body.topics': { $ne: 'nostr' } } }), []);
  assert.deepEqual(s.query({ where: { kind: 'post', 'body.topics': { $nin: ['nostr'] } } }), []);
  assert.deepEqual(s.query({ where: { kind: 'post', 'body.topics': { $exists: false } } }), []);
  assert.deepEqual(s.query({ where: { kind: 'post', $nor: [{ 'body.topics': 'nostr' }] } }), []);
  assert.deepEqual(s.query({ where: { kind: 'post', 'body.topics': { $not: { $eq: 'quantum' } } } }).map((e) => e.id), [indexed.id]);
  // $or is true if any part is true, so a header condition can carry an event.
  assert.deepEqual(ids(s.query({ where: { kind: 'post', $or: [{ 'body.topics': 'nostr' }, { author: ben.identity }] } })), ids([indexed, unindexed]));
  // Sorting on a body path keeps only events that index it.
  assert.deepEqual(s.query({ where: { kind: 'post' }, sort: { 'body.topics': 1 } }).map((e) => e.id), [indexed.id]);
});

test('joins: a home feed from follow slots, minus mutes', () => {
  const s = world();
  // Ana follows Ben and Cat, and mutes Cat.
  put(s, post(ana, { kind: 'follow', slot: ben.identity }), post(ana, { kind: 'follow', slot: cat.identity }), post(ana, { kind: 'mute', slot: cat.identity }));
  const fromBen = post(ben, { slot: 'b', body: text('from Ben') });
  const fromCat = post(cat, { slot: 'c', body: text('from Cat') });
  const fromDan = post(dan, { slot: 'd', body: text('from Dan') });
  put(s, fromBen, fromCat, fromDan);

  const follows = { $from: { kind: 'follow', author: ana.identity }, $select: 'slot' };
  const mutes = { $from: { kind: 'mute', author: ana.identity }, $select: 'slot' };
  assert.deepEqual(ids(s.query({ where: { kind: 'post', author: { $in: follows } } })), ids([fromBen, fromCat]));
  assert.deepEqual(ids(s.query({ where: { kind: 'post', author: { $in: follows, $nin: mutes } } })), ids([fromBen]));

  // Unfollowing (a deletion of the follow) takes Ben out of the feed.
  put(s, post(ana, { kind: 'deletion', slot: 'unfollow', body: { delete: [formatAddress(ana.identity, 'follow', ben.identity)] } }));
  assert.deepEqual(ids(s.query({ where: { kind: 'post', author: { $in: follows } } })), ids([fromCat]));
});

test('joins: selecting an author, an id, a body field, and nesting', () => {
  const s = world();
  const hello = post(ana, { slot: 'n', body: text('hello') });
  put(s, hello);
  const address = formatAddress(ana.identity, 'post', 'n');
  const r1 = post(ben, { kind: 'reaction', slot: address, body: { content: '+' } });
  const r2 = post(cat, { kind: 'reaction', slot: address, body: { content: '🔥' } });
  const benProfile = post(ben, { kind: 'profile', slot: '', body: { name: 'Ben' } });
  const danProfile = post(dan, { kind: 'profile', slot: '', body: { name: 'Dan' } });
  put(s, r1, r2, benProfile, danProfile);
  // Profiles of everyone who reacted to Ana's post.
  assert.deepEqual(
    ids(s.query({ where: { kind: 'profile', author: { $in: { $from: { kind: 'reaction', slot: address }, $select: 'author' } } } })),
    ids([benProfile]),
  );
  // Replies to Ana's posts, by selecting their ids.
  const reply = post(dan, { slot: 'r', body: text('hi Ana', { reply_version: hello.id }), index: { reply_version: 'exact' } });
  put(s, reply);
  assert.deepEqual(
    ids(s.query({ where: { 'body.reply_version': { $in: { $from: { kind: 'post', author: ana.identity }, $select: 'id' } } } })),
    ids([reply]),
  );
  // Web of trust: posts by people followed by people Dan follows.
  put(s, post(dan, { kind: 'follow', slot: ben.identity }), post(ben, { kind: 'follow', slot: ana.identity }));
  const wot = { $in: { $from: { kind: 'follow', author: { $in: { $from: { kind: 'follow', author: dan.identity }, $select: 'slot' } } }, $select: 'slot' } };
  assert.deepEqual(ids(s.query({ where: { kind: 'post', author: wot } })), ids([hello]));
});

test('subquery limits: depth, count and values, refused rather than truncated', () => {
  const s = world();
  for (const p of [ben, cat, dan]) put(s, post(ana, { kind: 'follow', slot: p.identity }));
  const follows = { $from: { kind: 'follow', author: ana.identity }, $select: 'slot' };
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
  assert.match(bad({ where: { 'body.Title': 'x' } }), /unknown field/);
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
  assert.match(bad({ where: {}, sort: { score: -1 } }), /needs \$text/);
  assert.match(bad({ where: { $text: 'x' }, sort: { score: 1 } }), /best matches first/);
  assert.equal(bad({ where: { kind: 'post', $text: 'x' }, sort: { score: -1 } }), 'no error');
  assert.equal(bad({ where: { published: { $gte: at(0) } }, sort: { 'body.start': 1 }, limit: 10, versions: 'all' }), 'no error');
});

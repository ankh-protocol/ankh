import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { AnkhError } from '../src/codec.ts';
import { addressOf, type AnkhRecord } from '../src/record.ts';
import { DELETION_KIND, SIGNING_KEY_KIND, POST_KIND, PROFILE_KIND } from '../src/kinds.ts';
import { checkQuery, checkRecordFilter, DEFAULT_LIMITS } from '../src/query.ts';
import { at, record, K, makeIdentity, on, storeWith, T0, text, uri, type TestIdentity, following, reacting, subjectSlot } from './helpers.ts';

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
const notCore = { $nin: [SIGNING_KEY_KIND] };

test('several authors and kinds: $in is OR within a field, members are ANDed', () => {
  const s = world();
  const a = post(ana, { body: text('hi') });
  const b = post(ben, { kind: K.bookmark, slot: formatAddress(ana.identity, K.essay, 'elsewhere') });
  const c = post(cat, { body: text('meow') });
  put(s, a, b, c);
  assert.deepEqual(ids(s.query({ where: { author: { $in: [ana.identity, ben.identity] }, kind: { $in: [K.statement, K.bookmark] } } })), ids([a, b]));
  assert.deepEqual(ids(s.query({ where: { kind: notCore, $or: [{ author: ana.identity }, { kind: K.bookmark }] } })), ids([a, b]));
  assert.deepEqual(ids(s.query({ where: { author: { $nin: [ana.identity] }, kind: notCore } })), ids([b, c]));
  assert.deepEqual(ids(s.query({ where: { author: { $ne: ana.identity }, kind: { $ne: SIGNING_KEY_KIND } } })), ids([b, c]));
  // A regular record has no slot or updated, so conditions on them don't match it.
  assert.deepEqual(ids(s.query({ where: { kind: notCore, slot: { $exists: true } } })), ids([b]));
  // ...except updated, which in a regular record is its published (08 §1).
  assert.deepEqual(ids(s.query({ where: { kind: notCore, updated: { $exists: false } } })), []);
  assert.deepEqual(ids(s.query({ where: { kind: notCore, updated: c.published } })), ids([c]));
  assert.deepEqual(ids(s.query({ where: { kind: notCore, updated: { $gte: b.published } } })), ids([b, c]));
  const all = s.query({ where: { kind: notCore }, versions: 'all' });
  assert.deepEqual(all.map((e) => e.id), [c, b, a].map((e) => e.id), 'sorted by updated, which is published in a regular record');
  assert.deepEqual(s.query({ where: { kind: notCore }, sort: { updated: 1 } }).map((e) => e.id), [a, b, c].map((e) => e.id));
});

test('$only: there are values, and all are among these (08 §2)', () => {
  const s = world();
  const both = post(ana, { body: text('a', { topics: ['quantum', 'nostr'] }) });
  const one = post(ana, { body: text('b', { topics: ['quantum'] }) });
  const other = post(ana, { body: text('c', { topics: ['quantum', 'go'] }) });
  const empty = post(ana, { body: text('d', { topics: [] }) });
  const none = post(ana, { body: text('e') });
  put(s, both, one, other, empty, none, post(ana, { kind: K.note, body: { content: 'unindexed', topics: ['quantum'] } }));
  const found = (topics: unknown) => ids(s.query({ where: { author: ana.identity, kind: { $in: [K.statement, K.note] }, 'body.topics': topics } }));
  assert.deepEqual(found({ $only: ['quantum', 'nostr'] }), ids([both, one]));
  assert.deepEqual(found({ $all: ['quantum'], $only: ['quantum'] }), ids([one]));
  assert.deepEqual(found({ $all: ['quantum', 'nostr'], $only: ['quantum', 'nostr'] }), ids([both]));
  assert.deepEqual(found({ $not: { $only: ['quantum', 'nostr'] } }), ids([other, empty, none]), 'also those with none, but not of a kind that doesn\'t index it');
  // No values: nothing is any of them, has them all, or is only of them.
  for (const op of ['$in', '$all', '$only']) assert.deepEqual(found({ [op]: [] }), [], op);
  assert.deepEqual(found({ $nin: [] }), ids([both, one, other, empty, none]));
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
  const plain = post(ana, { slot: 'plain', body: text('p', { labels: ['spoiler'] }) });
  put(s, wide, narrow, plain);
  assert.deepEqual(ids(s.query({ where: { kind: K.essay, 'body.image.width': { $gte: 1200 } } })), ids([wide]));
  assert.deepEqual(ids(s.query({ where: { kind: K.essay, 'body.image.width': { $gt: 500, $lt: 1000 } } })), ids([narrow]));
  assert.deepEqual(ids(s.query({ where: { kind: K.essay, 'body.image.width': { $exists: false } } })), ids([plain]));
  // image itself holds an object, which can't be indexed, so a condition on it is never decided.
  assert.deepEqual(s.query({ where: { author: ana.identity, 'body.image': { $exists: false } } }), []);
  assert.deepEqual(ids(s.query({ where: { kind: K.essay, 'body.labels': { $exists: false } } })), ids([wide, narrow]));
  assert.deepEqual(ids(s.query({ where: { kind: K.essay, 'body.image.width': { $not: { $gte: 1200 } } } })), ids([narrow, plain]));
  // A range never matches another type: a string is not greater than a number.
  assert.deepEqual(s.query({ where: { 'body.image.url': { $gt: 0 } } }), []);
  // Timestamps compare as strings.
  assert.deepEqual(ids(s.query({ where: { kind: K.essay, published: { $gt: wide.published } } })), ids([narrow, plain]));
});

test('comments: a thread by its first URI, replies by their parent, and what is under any comment by its URI in ancestors (kinds/comment.md)', () => {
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
  // Comments on Ana's posts: their parents joined with her posts' URIs.
  assert.deepEqual(ids(s.query({ where: { 'body.parent': { $in: { $from: { kind: K.post, author: ana.identity }, $select: 'meta.uri' } } } })), ids([onPost]));
  assert.equal(s.count({ where: { 'body.ancestors': page } }), 2);
  // To a depth: two levels under the post, or one under the first comment, whose depth is 1; and a level at a time.
  assert.deepEqual(ids(s.query({ where: { 'body.ancestors': uri(hello), 'body.depth': { $lte: 2 } } })), ids([onPost, onComment]));
  assert.deepEqual(ids(s.query({ where: { 'body.ancestors': uri(onPost), 'body.depth': { $lte: 1 + 1 } } })), ids([onComment]));
  assert.deepEqual(s.query({ where: { 'body.ancestors': uri(hello) }, sort: { 'body.depth': 1 } }).map((e) => e.id), [onPost, onComment, deeper].map((e) => e.id));
  assert.deepEqual(s.query({ where: { 'body.ancestors': uri(hello) }, sort: { 'body.depth': 1 }, limit: 2 }).map((e) => e.id), [onPost, onComment].map((e) => e.id), 'the top of a thread first');
});

test('$elemMatch keeps conditions on the same element', () => {
  const s = world();
  const split = post(ana, { kind: K['split-goal'], body: { shares: [{ to: ben.identity, weight: 1 }, { to: cat.identity, weight: 3 }] } });
  put(s, split);
  // Pooled across elements, this matches; within one element, it doesn't.
  assert.equal(s.query({ where: { 'body.shares.to': ben.identity, 'body.shares.weight': 3 } }).length, 1);
  assert.equal(s.query({ where: { 'body.shares': { $elemMatch: { to: ben.identity, weight: 3 } } } }).length, 0);
  assert.equal(s.query({ where: { 'body.shares': { $elemMatch: { to: cat.identity, weight: { $gte: 3 } } } } }).length, 1);
  const scores = post(ana, { kind: K.scores, body: { scores: [3, 9] } });
  put(s, scores);
  assert.equal(s.query({ where: { 'body.scores': { $elemMatch: { $gt: 5, $lt: 10 } } } }).length, 1);
  assert.equal(s.query({ where: { 'body.scores': { $elemMatch: { $gt: 3, $lt: 9 } } } }).length, 0);
  // A range's bounds in one condition are met by the same value, without $elemMatch (08 §2)...
  assert.equal(s.query({ where: { 'body.scores': { $gt: 3, $lt: 9 } } }).length, 0);
  assert.equal(s.query({ where: { 'body.scores': { $gt: 3, $lt: 10 } } }).length, 1);
  // ...while separate conditions each find their own element.
  assert.equal(s.query({ where: { $and: [{ 'body.scores': { $gt: 3 } }, { 'body.scores': { $lt: 9 } }] } }).length, 1);
  // The same filters on a record whose kind doesn't index the paths are never decided.
  put(s, post(ben, { kind: K.tally, body: { scores: [3, 9] } }));
  assert.equal(s.query({ where: { 'body.scores': { $elemMatch: { $gt: 5, $lt: 10 } } } }).length, 1);
  assert.equal(s.query({ where: { kind: { $in: [K.scores, K.tally] }, 'body.scores': { $not: { $elemMatch: { $gt: 3, $lt: 9 } } } } }).length, 1);
});

test('$autocomplete finds words in a row, the last of which may be only started (08 §2.2)', () => {
  const s = world();
  const names = ['The Haute Route', 'post-quantum', 'acme/tools', 'Route haute', ''];
  put(s, ...names.map((title, i) => post(ana, { slot: `p${i}`, body: text('x', { title }) })));
  const found = (p: string) => s.query({ where: { 'body.title': { $autocomplete: p } } }).map((e) => (e.body as { title: string }).title).sort();
  for (const [p, want] of [
    ['hau', ['Route haute', 'The Haute Route']], ['Haute rou', ['The Haute Route']], ['the haute', ['The Haute Route']], ['haut rou', []],
    ['the rou', []], ['post-quan', ['post-quantum']], ['quantum', ['post-quantum']], ['acme/to', ['acme/tools']], ['route the', []],
  ] as const) assert.deepEqual(found(p), want, p);
});

test('an empty array is as if it were absent (08 §2.2)', () => {
  const s = world();
  const some = post(ana, { body: text('a', { topics: ['x'] }) });
  const empty = post(ana, { body: text('b', { topics: [] }) });
  const none = post(ana, { body: text('c') });
  put(s, some, empty, none);
  const found = (v: boolean) => ids(s.query({ where: { kind: K.statement, 'body.topics': { $exists: v } } }));
  assert.deepEqual([found(true), found(false)], [ids([some]), ids([empty, none])]);
});

test('$autocomplete on a path, and $text over every text path of a record\'s kind', () => {
  const s = world();
  const art = post(ana, { slot: 'pq', body: text('Post-quantum signatures are big.', { title: 'Why Ankh' }) });
  const prof = post(ben, { kind: K.profile, slot: '', body: { name: 'Alexandra', content: '' } });
  // The same words, in a kind that indexes nothing: never found by them.
  const quiet = post(cat, { kind: K.note, body: text('Post-quantum signatures are big. Why Ankh') });
  put(s, art, prof, quiet);
  assert.deepEqual(ids(s.query({ where: { $text: 'quantum SIGNATURES' } })), ids([art]));
  assert.deepEqual(ids(s.query({ where: { $text: 'ankh signatures' } })), ids([art]), 'the title and the content are searched together');
  assert.deepEqual(s.query({ where: { $text: 'quantum lattices' } }), []);
  assert.deepEqual(ids(s.query({ where: { kind: K.profile, 'body.name': { $autocomplete: 'ale' } } })), ids([prof]));
  assert.deepEqual(ids(s.query({ where: { 'body.title': { $autocomplete: 'ank' } } })), ids([art]));
  // content is indexed text, not autocomplete, so $autocomplete on it is never decided.
  assert.deepEqual(s.query({ where: { 'body.content': { $autocomplete: 'sig' } } }), []);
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
  const found = s.query({ where: { kind: K.essay, 'body.topics': 'nostr', $text: 'ankh' }, sort: { 'meta.score': -1 } });
  assert.deepEqual(found.map((e) => e.id), [thrice.id, once.id]);
  const scored = s.answer({ where: { kind: K.essay, 'body.topics': 'nostr', $text: 'ankh' }, sort: { 'meta.score': -1 }, fields: { id: 1, 'meta.score': 1 } });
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
  assert.deepEqual(s.query({ where: { kind, 'body.topics': { $not: { $eq: 'nostr' } } } }), []);
  assert.deepEqual(s.query({ where: { kind, 'body.topics': { $not: { $eq: 'quantum' } } } }).map((e) => e.id), [indexed.id]);
  // $or is true if any part is true, so a header condition can carry a record.
  assert.deepEqual(ids(s.query({ where: { kind, $or: [{ 'body.topics': 'nostr' }, { author: ben.identity }] } })), ids([indexed, unindexed]));
  // A sort on a body path is only on one its kinds index sort.
  assert.equal(s.query({ where: {}, sort: { 'body.topics': 1 } }).length, 0);
});

test('a query is refused if what it asks of the kinds it names is what none of them indexes (08 §2.1)', () => {
  const s = world();
  const refused = (q: object, path: string) => {
    for (const ask of [() => s.page(q), () => s.live(q), ...('sort' in q ? [] : [() => s.count(q)])]) assert.match(err(ask), new RegExp(`^invalid: no kind it names indexes ${path.replaceAll('.', '\\.')},`), JSON.stringify(q));
  };
  refused({ where: { kind: K.statement, 'body.topic': 'x' } }, 'body.topic exact');
  refused({ where: { kind: { $in: [K.statement, K.note] }, 'body.topics': { $autocomplete: 'x' } } }, 'body.topics autocomplete');
  refused({ where: { kind: K.statement, $or: [{ $and: [{ 'body.topic': { $not: { $exists: true } } }] }, { author: ana.identity }] } }, 'body.topic exact');
  refused({ where: { kind: K.essay, 'body.image': { $elemMatch: { with: 5 } } } }, 'body.image.with exact');
  refused({ where: { kind: K.statement }, sort: { 'body.topics': 1 } }, 'body.topics sort');
  refused({ where: { author: { $in: { $from: { kind: K.statement, 'body.topic': 'x' }, $select: 'author' } } } }, 'body.topic exact');
  // Not if one of them does, if it names none, or if one isn't known here.
  const unknown = K.statement.replace(/.$/, K.statement.endsWith('a') ? 'i' : 'a');
  for (const where of [{ kind: { $in: [K.statement, K.note] }, 'body.topics': 'x' }, { 'body.topic': 'x' }, { kind: { $ne: K.note }, 'body.topic': 'x' }, { kind: { $in: [K.statement, unknown] }, 'body.topic': 'x' }]) {
    assert.deepEqual(s.query({ where }), [], JSON.stringify(where));
  }
});

test('sorting on a body path its kind indexes sort: records without a value there, or of kinds that don\'t, are left out', () => {
  const s = world();
  const offer = (who: typeof ana, slot: string, price?: number) => post(who, { kind: K.offer, slot, body: { title: slot, ...(price === undefined ? {} : { price }) } });
  const cheap = offer(ana, 'cheap', 300);
  const dear = offer(ben, 'dear', 1200);
  const middle = offer(cat, 'middle', 800);
  const tied = offer(ana, 'tied', 800);
  const unpriced = offer(ben, 'unpriced');
  // An essay is in the answer to the same filter, but its kind doesn't index price.
  put(s, cheap, dear, middle, tied, unpriced, post(cat, { slot: 'x', body: text('x') }));
  const where = { kind: { $in: [K.offer, K.essay] } };
  const byPrice = (dir: 1 | -1) => s.query({ where, sort: { 'body.price': dir } }).map((e) => e.id);
  const mid = [middle.id, tied.id];
  // Those of one price go by when they were published, whatever their ids.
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

test('joins: a home feed from follows, minus mutes, which only their author can join (kinds/mute.md)', () => {
  const s = world();
  // Ana follows Ben and Cat, and mutes Cat.
  put(s, post(ana, following(ben.identity)), post(ana, following(cat.identity)), ...['m1', 'm2'].map((slot) => post(ana, { kind: K.mute, slot, body: { subject: cat.identity } })));
  const fromBen = post(ben, { body: text('from Ben') });
  const fromCat = post(cat, { body: text('from Cat') });
  const fromDan = post(dan, { body: text('from Dan') });
  put(s, fromBen, fromCat, fromDan);

  const follows = { $from: { kind: K.follow, author: ana.identity }, $select: 'body.subject' };
  const mutes = { $from: { kind: K.mute, author: ana.identity }, $select: 'body.subject' };
  assert.deepEqual(ids(s.query({ where: { kind: K.statement, author: { $in: follows } } })), ids([fromBen, fromCat]));
  const feed = { where: { kind: K.statement, author: { $in: follows, $nin: mutes } } };
  assert.deepEqual(ids(s.query(feed, undefined, ana.identity)), ids([fromBen]));
  // Nobody else learns whom she mutes, by what is missing.
  assert.match(err(() => s.query(feed)), /^auth-required/);
  assert.deepEqual(ids(s.query(feed, undefined, cat.identity)), ids([fromBen, fromCat]));
  // Unmuting deletes both of her mutes of Cat, at slots that say nothing of him.
  put(s, post(ana, { kind: DELETION_KIND, body: { addresses: ['m1', 'm2'].map((slot) => formatAddress(ana.identity, K.mute, slot)) } }));
  assert.deepEqual(ids(s.query(feed, undefined, ana.identity)), ids([fromBen, fromCat]));

  // Unfollowing (a deletion of the follow's address) takes Ben out of the feed.
  put(s, post(ana, { kind: DELETION_KIND, body: { addresses: [formatAddress(ana.identity, K.follow, subjectSlot(ben.identity))] } }));
  assert.deepEqual(ids(s.query({ where: { kind: K.statement, author: { $in: follows } } })), ids([fromCat]));
});

test('joins: a live query goes stale when a record its subqueries found expires (08 §8 rule 5)', () => {
  let now = T0 + 10_000_000;
  const s = storeWith(() => now, people);
  const muted = { $nin: { $from: { kind: K.mute, author: ana.identity }, $select: 'body.subject' } };
  put(s, record(ana, { kind: K.mute, slot: 'm1', at: 1_000, expires: 20_000_000, body: { subject: cat.identity } }));
  const live = s.live({ where: { kind: K.statement, author: muted } }, undefined, ana.identity);
  const fromCat = record(cat, { at: 2_000, body: text('from Cat') });
  put(s, fromCat);
  assert.deepEqual([live.stale, live.matches(fromCat)], [false, false]);
  now = T0 + 20_000_000;
  assert.equal(live.stale, true);
  live.refresh();
  assert.deepEqual([live.stale, live.matches(fromCat)], [false, true]);
});

test('joins: selecting an author, an id, an address, a body field, and nesting', () => {
  const s = world();
  const hello = post(ana, { kind: K.post, slot: 'u5j4prqazvigh', body: text('hello') });
  put(s, hello);
  const r1 = post(ben, reacting(uri(hello), '👍'));
  const r2 = post(cat, reacting(uri(hello), '👍', '🔥'));
  const benProfile = post(ben, { kind: K.profile, slot: '', body: { name: 'Ben' } });
  const danProfile = post(dan, { kind: K.profile, slot: '', body: { name: 'Dan' } });
  put(s, r1, r2, benProfile, danProfile);
  // Profiles of everyone who reacted to Ana's post.
  assert.deepEqual(
    ids(s.query({ where: { kind: K.profile, author: { $in: { $from: { kind: K.reaction, 'body.subject': uri(hello) }, $select: 'author' } } } })),
    ids([benProfile]),
  );
  // The posts Ben reacted to: their URI is the reactions' subject.
  assert.deepEqual(ids(s.query({ where: { 'meta.uri': { $in: { $from: { kind: K.reaction, author: ben.identity }, $select: 'body.subject' } } } })), ids([hello]));
  // ...and the reactions to the posts Ana wrote, by selecting their URIs.
  assert.deepEqual(ids(s.query({ where: { kind: K.reaction, 'body.subject': { $in: { $from: { kind: K.post, author: ana.identity }, $select: 'meta.uri' } } } })), ids([r1, r2]));
  // Replies to Ana: one condition on whom they mention. Replies to her posts, by selecting their URIs.
  const reply = post(dan, { body: text('hi Ana', { parent: uri(hello), mentions: [ana.identity] }) });
  put(s, reply);
  assert.deepEqual(ids(s.query({ where: { 'body.mentions': ana.identity } })), ids([reply]));
  assert.deepEqual(ids(s.query({ where: { 'body.parent': { $in: { $from: { kind: K.post, author: ana.identity }, $select: 'meta.uri' } } } })), ids([reply]));
  // The posts Dan replied to, by the URIs his replies name.
  assert.deepEqual(ids(s.query({ where: { 'meta.uri': { $in: { $from: { author: dan.identity }, $select: 'body.parent' } } } })), ids([hello]));
  assert.deepEqual(ids(s.query({ where: { kind: K.statement, 'meta.uri': uri(reply) } })), ids([reply]));
  // Web of trust: posts by people followed by people Dan follows.
  put(s, post(dan, following(ben.identity)), post(ben, following(ana.identity)));
  const wot = { $in: { $from: { kind: K.follow, author: { $in: { $from: { kind: K.follow, author: dan.identity }, $select: 'body.subject' } } }, $select: 'body.subject' } };
  assert.deepEqual(ids(s.query({ where: { kind: K.post, author: wot } })), ids([hello]));
});

test('subquery limits: count, however nested, and values, refused rather than truncated', () => {
  const s = world();
  for (const p of [ben, cat, dan]) put(s, post(ana, following(p.identity)));
  const follows = { $from: { kind: K.follow, author: ana.identity }, $select: 'body.subject' };
  const small = { ...DEFAULT_LIMITS, maxSubqueryValues: 2 };
  assert.match(err(() => s.query({ where: { author: { $in: follows } } }, small)), /^unsupported: subqueries produce more than 2/);
  const nested = (n: number): object => (n === 1 ? follows : { $from: { kind: K.follow, author: { $in: nested(n - 1) } }, $select: 'body.subject' });
  assert.doesNotThrow(() => s.query({ where: { author: { $in: nested(4) } } }));
  assert.match(err(() => s.query({ where: { author: { $in: nested(5) } } })), /^unsupported: more than 4 subqueries/);
  assert.match(err(() => s.query({ where: { $or: [1, 2, 3, 4, 5].map((n) => ({ author: { $in: { ...follows, $from: { ...follows.$from, slot: String(n) } } } })) } })), /^unsupported: more than 4 subqueries/);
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
  for (const op of ['$all', '$only']) assert.match(bad({ where: { author: { [op]: ['a', 'b'] } } }), /has one value/);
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
  assert.match(bad({ where: { $text: 'x' }, sort: { score: -1 } }), /sort is by published, updated, meta.seq, a body path/);
  for (const field of ['author', 'kind', 'slot', 'expires', 'id', 'meta.bytes']) assert.match(bad({ where: {}, sort: { [field]: 1 } }), /sort is by/, field);
  assert.match(bad({ where: { address: 'x' } }), /unknown field address/);
  assert.equal(bad({ where: { published: { $gte: at(0) } }, sort: { 'body.start': 1 }, limit: 10, versions: 'all' }), 'no error');
});

test('names that a later version may define are unsupported in a query, and any others invalid (08 §1)', () => {
  const code = (q: unknown) => /^(\w+):/.exec(err(() => checkQuery(q)))?.[1];
  const later: unknown[] = [
    { where: {}, group: 'author' },
    { where: { license: 'x' } },
    { where: { 'license.name': 'x' } },
    { where: { $nor: [] } },
    { where: { 'body.n': { $regex: 'x' } } },
    { where: { $or: [{ 'body.n': { $not: { $near: 1 } } }] } },
    { where: { 'body.n': { $elemMatch: { $size: 1 } } } },
    { where: { author: { $in: { $from: {}, $select: 'slot', $limit: 1 } } } },
    { where: { author: { $in: { $from: { license: 'x' }, $select: 'author' } } } },
    { where: { author: { $in: { $from: {}, $select: 'license' } } } },
    { where: {}, sort: { license: 1 } },
    { where: {}, fields: { license: 1 } },
    { where: {}, include: [{ where: { id: { $in: { $select: 'body.quote' } } }, group: 1 }] },
    { where: {}, include: [{ where: { id: { $in: { $select: 'body.quote', $limit: 1 } } } }] },
  ];
  for (const q of later) assert.equal(code(q), 'unsupported', JSON.stringify(q));
  const never: unknown[] = [
    { where: {}, Group: 1 },
    { where: {}, $where: 1 },
    { where: { License: 'x' } },
    { where: { sig: 'x' } },
    { where: { 'author.x': 'x' } },
    { where: { 'body.n': { $and: [] } } },
    { where: { 'body.n': { $Regex: 1 } } },
    { where: { $eq: 1 } },
    { where: {}, sort: { author: 1 } },
    { where: {}, sort: { 'meta.bytes': 1 } },
    { where: {}, split: 4 },
    { where: { author: { $in: { $from: {}, $select: 'slot', limit: 1 } } } },
    { where: {}, fields: { 'author.x': 1 } },
    { where: {}, include: [{ where: { id: { $in: { $select: 'body.quote' } } }, limit: 1 }] },
    { where: {}, include: [{ where: { id: { $in: { $select: 'body.quote' } } }, split: 4 }] },
    { where: {}, include: [{ where: { id: { $in: { $select: 'body.quote' } } }, by: 'author' }] },
    { where: {}, include: [{ where: { id: { $in: { $select: 'body.quote', limit: 1 } } } }] },
    { where: {}, include: [{ where: { id: { $in: { $select: 'body.quote', $eq: 1 } } } }] },
  ];
  for (const q of never) assert.equal(code(q), 'invalid', JSON.stringify(q));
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

test('the key records of a page\'s records are found by slot alone, whoever wrote them (07 §3)', () => {
  const s = world();
  const benRenewed = ben.issue(0, { at: 500, edits: ben.issue(0) });
  const anaSecond = ana.issue(1, { at: 600 });
  put(s, benRenewed, anaSecond);
  put(s, post(ana, { body: text('a') }), post(ben, { body: text('b') }), post(ana, { n: 1, body: text('c') }));
  const page = s.query({ where: { kind: K.statement, author: { $in: [ana.identity, ben.identity] } } });
  const found = s.query({ where: { kind: SIGNING_KEY_KIND, slot: { $in: [...new Set(page.map((e) => e.key!))] } } });
  assert.deepEqual(new Set(found.map((k) => k.id)), new Set([ana.issue(0), anaSecond, benRenewed].map((k) => k.id)));
});

/** Each post's quote, the profile of every author, and then the keys of it all (08 §9). */
const QUOTES = { where: { 'meta.uri': { $in: { $select: 'body.quote' } } } };
const PROFILES = { where: { kind: PROFILE_KIND, slot: '', author: { $in: { $select: 'author' } } } };
const KEYS = { where: { kind: SIGNING_KEY_KIND, slot: { $in: { $select: 'key' } } } };
const profile = (who: TestIdentity, name: string, edits?: AnkhRecord) => post(who, { kind: PROFILE_KIND, slot: '', edits, body: { name } });
const quoting = (who: TestIdentity, slot: string, quote?: AnkhRecord) => post(who, { kind: POST_KIND, slot, body: { content: slot, ...(quote ? { quote: uri(quote) } : {}) } });

test('include: records found by values in the page, and in what the includes before found, each once (08 §9)', () => {
  const s = world();
  const regular = post(cat, { body: text('quoted, and regular') });
  const quoted = quoting(ben, 'quoted');
  const anas = [quoting(ana, 'one', quoted), quoting(ana, 'two', regular), quoting(ana, 'three')];
  const four = quoting(ana, 'four', anas[0]);
  const profiles = [ana, ben, cat, dan].map((p) => profile(p, 'someone'));
  const renewed = ben.issue(0, { at: 500, edits: ben.issue(0) });
  put(s, regular, quoted, ...anas, four, ...profiles, renewed);
  const where = { kind: POST_KIND, author: ana.identity };
  const page = s.page({ where, include: [QUOTES, PROFILES, KEYS] });
  assert.deepEqual(page.records.map((e) => e.id), [four, ...anas.toReversed()].map((e) => e.id), 'the same records as without it');
  const got = page.included!.map((e) => e.id);
  assert.deepEqual(got.slice(0, 2), [quoted.id, regular.id], 'what the first found first, newest first, without what is in the page');
  assert.deepEqual(got.slice(2, 5), profiles.slice(0, 3).toReversed().map((e) => e.id), 'the profiles of quoted authors too, but nobody else\'s');
  assert.deepEqual(new Set(got.slice(5)), new Set([ana.issue(0), renewed, cat.issue(0)].map((e) => e.id)), 'the keys of all of it, one record each');
  assert.equal(page.incomplete, undefined);
  // In another order, a page's authors only.
  assert.deepEqual(s.page({ where, include: [PROFILES, QUOTES] }).included!.map((e) => e.id), [profiles[0], quoted, regular].map((e) => e!.id));
  // What each sends is its own; what is selected is from whole records.
  const names = s.page({ where, fields: { published: 1 }, include: [{ ...PROFILES, fields: { 'body.name': 1 } }] });
  assert.deepEqual(names.included, [{ id: profiles[0]!.id, body: { name: 'someone' } }]);
  // Nothing found is an empty list, and none without include.
  assert.deepEqual(s.page({ where: { kind: K.repost }, include: [KEYS] }).included, []);
  assert.equal(s.page({ where }).included, undefined);
  // Whether someone reacted to each: a field the slot is made from, with one author.
  const like = post(dan, reacting(uri(anas[1]!), '❤️'));
  put(s, post(ben, reacting(uri(anas[1]!), '❤️')));
  put(s, like);
  const mine = { where: { kind: K.reaction, author: dan.identity, 'body.subject': { $in: { $select: 'meta.uri' } } } };
  assert.deepEqual(s.page({ where, include: [mine] }).included!.map((e) => e.id), [like.id]);
  // Other conditions apply, those beside $in too, and accept.
  const others = { where: { ...KEYS.where, slot: { $in: { $select: 'key' }, $nin: [ana.issue(0).slot] } } };
  assert.deepEqual(s.page({ where, include: [others] }).included, []);
  assert.deepEqual(s.page({ where: { kind: SIGNING_KEY_KIND, author: ana.identity }, include: [PROFILES], accept: { signing: [] } }).included, []);
  // Key records are signed by a root, which has none.
  assert.deepEqual(s.page({ where: { kind: SIGNING_KEY_KIND }, include: [KEYS] }).included, []);
});

test('an include is a lookup: each value finds one address or record (08 §9)', () => {
  const s = world();
  const bad = (x: unknown, why: RegExp) => assert.match(err(() => s.page({ where: {}, include: [x] })), why, JSON.stringify(x));
  const page = { $in: { $select: 'author' } };
  bad({ where: { kind: PROFILE_KIND, author: page } }, /names one slot/);
  bad({ where: { slot: '', author: page } }, /names one kind/);
  bad({ where: { kind: { $in: [PROFILE_KIND] }, slot: '', author: page } }, /names one kind/);
  bad({ where: { kind: K.reaction, 'body.subject': page } }, /names one author/);
  bad({ where: { author: ana.identity, 'body.subject': page } }, /names one kind/);
  bad({ where: { kind: POST_KIND, author: ana.identity, 'body.quote': page } }, /post's aren't made so from body.quote/);
  bad({ where: { kind: K.reaction, author: ana.identity, 'body.mentions': page } }, /reaction's aren't made so from body.mentions/);
  bad({ where: { kind: K.role, author: ana.identity, 'body.subject': page } }, /role's aren't made so from body.subject/);
  bad({ where: { kind: K.role, author: ana.identity, 'body.place': { $in: [ana.identity] }, 'body.subject': page } }, /role's aren't made so from body.subject/);
  assert.deepEqual(s.page({ where: {}, include: [{ where: { kind: K.role, author: ana.identity, 'body.place': ana.identity, 'body.subject': page } }] }).included, []);
  bad({ where: { kind: SIGNING_KEY_KIND, author: ana.identity, 'body.publicKey': page } }, /no kind it names indexes body.publicKey exact/);
  bad({ where: { kind: POST_KIND, 'meta.bytes': page } }, /not meta.bytes/);
  bad({ where: { kind: K.nickname, slot: page } }, /names one author/);
  bad({ where: { kind: PROFILE_KIND } }, /has one condition/);
  bad({ where: { author: page, slot: page, kind: PROFILE_KIND } }, /has one condition/);
  bad({ where: { $and: [{ id: { $in: { $select: 'body.quote' } } }] } }, /has one condition/);
  bad({ where: { id: { $in: { $select: 'sig' } } } }, /unknown field sig/);
  bad({ where: { id: { $in: { $select: 'author', $limit: 1 } } } }, /^unsupported: an include has nothing beside \$select, not \$limit/);
  bad({ where: { id: { $in: { $select: 'author' } }, $text: 'x' } }, /\$text goes at the top level/);
  bad({ where: { id: { $in: { $select: 'author' } } }, limit: 3 }, /unknown member of an include limit/);
  bad({}, /has a where/);
  assert.match(err(() => checkQuery({ where: {}, include: [] })), /at least one/);
  assert.match(err(() => checkQuery({ where: {}, include: new Array(9).fill(PROFILES) })), /^unsupported: more than 8 includes/);
  assert.match(err(() => checkQuery({ where: { author: page } })), /takes an array or a subquery/, 'only in an include');
  assert.match(err(() => s.count({ where: {}, include: [PROFILES] })), /a count has no include/);
  // A kind the store doesn't know has no records to find.
  const unknown = { where: { kind: K.statement.replace(/.$/, K.statement.endsWith('a') ? 'i' : 'a'), slot: page } };
  assert.deepEqual(s.page({ where: {}, include: [unknown] }).included, []);
});

test('an include that finds too much makes the page shorter, or for one record, incomplete (08 §9)', () => {
  const s = world();
  const quotes = [1, 2, 3, 4].map((n) => post(ben, { body: text(String(n)) }));
  const posts = quotes.map((q, n) => quoting(ana, 'p' + n, q));
  put(s, ...quotes, ...posts);
  const q = { where: { kind: POST_KIND }, include: [QUOTES] };
  const limits = { ...DEFAULT_LIMITS, maxIncluded: 2 };
  const first = s.page(q, { limits });
  assert.deepEqual([first.records.length, first.included!.length, first.incomplete], [2, 2, undefined]);
  const second = s.page(q, { limits, after: first.next });
  assert.deepEqual([...first.records, ...second.records].map((e) => e.id), posts.toReversed().map((e) => e.id));
  assert.equal(second.next, undefined);
  assert.equal(s.page(q, { limits: { ...DEFAULT_LIMITS, maxQueryValues: 1 } }).records.length, 1, 'values count too');
  const one = s.page({ ...q, limit: 1 }, { limits: { ...DEFAULT_LIMITS, maxIncluded: 0 } });
  assert.deepEqual([one.records.length, one.included, one.incomplete], [1, [], true]);
  assert.ok(one.next !== undefined);
  assert.throws(() => s.page({ ...q, limit: 0 }), /at least 1/);
});

test('a filter on one record has no limit of values: every verifier must decide it (03 §5.17)', () => {
  const ids = Array.from({ length: DEFAULT_LIMITS.maxQueryValues + 1 }, (_, i) => `v${i}`);
  assert.doesNotThrow(() => checkRecordFilter({ slot: { $in: ids } }));
  assert.throws(() => checkQuery({ where: { slot: { $in: ids } } }), /unsupported/);
});

test('the same subquery counts once towards the limits, wherever it is in a query (10 §1.2)', () => {
  const s = world();
  const mine = post(ana, { body: text('hello') });
  put(s, mine, ...[ben, cat, dan].map((x) => post(ana, following(x.identity))));
  const follows = { $from: { kind: K.follow, author: ana.identity }, $select: 'body.subject' };
  const same = { $select: 'body.subject', $from: { author: ana.identity, kind: K.follow } };
  const where = { kind: K.statement, author: { $nin: follows }, $or: [{ client: { $nin: same } }, { slot: { $in: follows } }] };
  const q = { where, include: [{ where: { kind: K.profile, slot: '', author: { $in: { $select: 'author' }, $nin: same } } }] };
  const limits = { ...DEFAULT_LIMITS, maxSubqueries: 1, maxSubqueryValues: 3 };
  assert.deepEqual(s.page(q, { limits }).records.map((e) => e.id), [mine.id]);
  assert.throws(() => s.page(q, { limits: { ...limits, maxSubqueryValues: 2 } }), /more than 2 values/);
  assert.throws(() => s.page({ where: { ...where, slot: { $nin: { ...follows, $select: 'author' } } } }, { limits }), /more than 1 subqueries/);
});

test('live queries say what is gone: deleted, or replaced by what doesn\'t match (08 §10.1)', () => {
  const s = world();
  const first = post(ana, { body: text('a', { topics: ['x'] }) });
  const other = post(ana, { body: text('b', { topics: ['y'] }) });
  const essay = (topic: string) => post(ben, { slot: 'e', body: text(topic, { topics: [topic] }) });
  const one = essay('x');
  put(s, first, other, one);
  const where = { 'body.topics': 'x' };
  const live = s.live({ where });
  const all = s.live({ where, versions: 'all' });
  const later = s.live({ where: { ...where, 'meta.seq': { $gt: 0 } } });
  const after = (e: AnkhRecord) => {
    put(s, e);
    return [live, all, later].map((l) => l.gone().map((m) => m.data.id));
  };
  assert.deepEqual(after(post(cat, { body: text('c') })), [[], [], []]);
  // A version that matches takes its place: it's sent, and nothing else is.
  const two = record(ben, { slot: 'e', edits: one, at: (clock += 1_000), body: text('again', { topics: ['x', 'z'] }) });
  assert.deepEqual(after(two), [[], [], []]);
  const three = record(ben, { slot: 'e', edits: one, at: (clock += 1_000), body: text('no more', { topics: ['z'] }) });
  assert.deepEqual(after(three), [[two.id], [], [two.id]]);
  // A deletion of what didn't match, or was no longer current, is nobody's concern but history's.
  assert.deepEqual(after(post(ana, { kind: DELETION_KIND, body: { ids: [other.id] } })), [[], [], []]);
  const [now, history] = after(post(ben, { kind: DELETION_KIND, body: { addresses: [addressOf(three)] } }));
  assert.deepEqual([now, [...history!].sort()], [[], ids([one, two])]);
  assert.deepEqual(after(post(ana, { kind: DELETION_KIND, body: { ids: [first.id] } })), [[first.id], [first.id], [first.id]]);
  assert.deepEqual(after(post(cat, { body: text('d') })), [[], [], []], 'said once');
});

test('live queries send what is included before the record it is for, once, and what comes later (08 §10)', () => {
  const s = world();
  const quoted = post(cat, { body: text('quoted') });
  const first = quoting(ana, 'first');
  const anas = profile(ana, 'Ana');
  put(s, quoted, first, anas);
  const live = s.live({ where: { kind: POST_KIND }, include: [QUOTES, PROFILES, KEYS] });
  const sent = (ms: { event: string; data: { id: string } }[]) => ms.map((m) => [m.event, m.data.id]);
  assert.deepEqual(sent(live.stored(10)), [['included', anas.id], ['included', ana.issue(0).id], ['record', first.id]]);
  const arrive = (e: AnkhRecord) => {
    put(s, e);
    return sent(live.arrive(e));
  };
  const second = quoting(ana, 'second', quoted);
  assert.deepEqual(arrive(second), [['included', quoted.id], ['included', cat.issue(0).id], ['record', second.id]], 'only what it had not sent');
  const cats = profile(cat, 'Cat');
  assert.deepEqual(arrive(cats), [['included', cats.id]], 'a profile that arrives after the record it is for');
  const renamed = post(ana, { n: 1, kind: PROFILE_KIND, slot: '', edits: anas, body: { name: 'Ana B' } });
  put(s, ana.issue(1, { at: 600 }));
  assert.deepEqual(arrive(renamed), [['included', ana.issue(1, { at: 600 }).id], ['included', renamed.id]], 'a new version, with the key it needs');
  const revoked = cat.issue(0, { at: clock += 1_000, edits: cat.issue(0), revoked: 'compromised' });
  assert.deepEqual(arrive(revoked), [['included', revoked.id]], 'a revocation');
  assert.deepEqual(arrive(profile(dan, 'Dan')), [], 'nobody asked');
  const tight = s.live({ where: { kind: POST_KIND, slot: 'second' }, include: [QUOTES] }, { ...DEFAULT_LIMITS, maxIncluded: 0 });
  assert.deepEqual(sent(tight.stored(1)), [['incomplete', second.id], ['record', second.id]]);
});

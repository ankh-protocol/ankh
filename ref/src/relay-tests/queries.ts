// Queries, joins, counts and subscriptions (08).

import { formatAddress, formatRecordUri } from '../address.ts';
import { isObject, timestamp } from '../codec.ts';
import { DELETION_KIND, SIGNING_KEY_KIND, slotFrom } from '../kinds.ts';
import type { Filter } from '../query.ts';
import type { AnkhRecord, Body } from '../record.ts';
import { splitEntries, type SplitCount } from '../sync.ts';
import { queries } from './basics.ts';
import type { Test } from './index.ts';
import { K, MARK } from './kinds.ts';
import { equal, header, must, refused, Skip, status, Stream, wrong, type Answer, type Person, type Tester } from './tester.ts';

interface Notes {
  ann: Person;
  ben: Person;
  /** What all the queries are of: these two's notes. */
  all: Filter;
  haute: AnkhRecord;
  tools: AnkhRecord;
  zebra: AnkhRecord;
  plain: AnkhRecord;
  empty: AnkhRecord;
  quote: AnkhRecord;
  /** Ben's page, in two versions. */
  page: AnkhRecord;
  edited: AnkhRecord;
}

const uriOf = (e: AnkhRecord) => (e.slot === undefined ? formatRecordUri(e.author, e.id) : formatAddress(e.author, e.kind, e.slot));

/** Six notes, and some records that name them and their authors. */
const notes = (t: Tester): Promise<Notes> => {
  queries(t);
  return t.once('publishing the records that queries are asked of', async () => {
    const { ann, ben } = await t.people();
    const add = async (who: Person, label: string, body: Body, kind = K.note, slot?: string) => {
      const e = t.record(who, kind, body, { slot });
      await t.taken(e, {}, label);
      return e;
    };
    const haute = await add(ann, 'haute', {
      content: 'The Haute Route goes from Chamonix to Zermatt',
      title: 'The Haute Route',
      topics: ['ski', 'alps'],
      count: 5,
      levels: [5, 25],
      subject: 'https://example.com/a',
      parts: [{ name: 'bolt', size: 3 }, { name: 'nut', size: 5 }],
      aside: 'unindexed',
    });
    const tools = await add(ben, 'tools', { content: 'Large signatures after quantum computers', title: 'acme/tools', topics: ['crypto', 'alps'], count: 10, levels: [15], parts: [{ name: 'bolt', size: 5 }] });
    const zebra = await add(ann, 'zebra', { content: 'quantum computers cross here', title: 'Zebra crossing', topics: ['alps', 'ski', 'sun'], count: 1 });
    const plain = await add(ben, 'plain', { content: 'nothing else' });
    const empty = await add(ann, 'empty', { content: 'computers of quantum size', count: 5, topics: [], levels: [], subject: 'https://example.com/b' });
    const quote = await add(ben, 'quote', { content: 'look at this', subject: uriOf(haute), count: 7 });
    await add(ann, 'a follow', {}, K.follow, ben.identity);
    for (const e of [tools, plain]) {
      const body = { subject: uriOf(e) };
      await add(ann, 'a mark', body, K.mark, slotFrom(MARK, { author: ann.identity, body }));
    }
    const page = t.record(ben, K.page, { title: 'Ben, once' }, { slot: 'queried' });
    const edited = t.record(ben, K.page, { title: 'Ben, now' }, { slot: 'queried', edits: page });
    await t.taken(page, {}, 'the old page');
    await t.taken(edited, {}, 'the page');
    const all = { kind: K.note, author: { $in: [ann.identity, ben.identity] } };
    return { ann, ben, all, haute, tools, zebra, plain, empty, quote, page, edited };
  });
};

/** Fails unless each condition, on the notes, finds what it should. */
async function finds(t: Tester, ...conditions: Filter[]): Promise<Notes> {
  const n = await notes(t);
  await t.same(...conditions.map((c) => ({ where: { ...n.all, ...c } })));
  return n;
}

async function findsNothing(t: Tester, why: string, ...conditions: Filter[]): Promise<void> {
  const { all } = await notes(t);
  await Promise.all(conditions.map(async (c) => equal(await t.ids({ ...all, ...c }), [], `What ${JSON.stringify(c)} finds, ${why},`)));
}

const metaOf = (e: Record<string, unknown> | undefined) => (isObject(e?.meta) ? e.meta : {});

export const querying: Test[] = [
  ['08 §2', 'Compares with a value, $eq, $ne, $in and $nin', async (t) => {
    const n = await notes(t);
    await finds(t, {}, { author: n.ann.identity }, { 'body.count': 5 }, { 'body.count': { $eq: 5 } }, { 'body.title': 'acme/tools' }, { 'body.count': { $ne: 5 } }, { 'body.title': { $in: ['acme/tools', 'Zebra crossing', 'x'] } }, { 'body.title': { $nin: ['acme/tools'] } }, { 'body.topics': 'ski' }, { 'body.topics': { $ne: 'ski' } });
    await findsNothing(t, 'as nothing has that value', { 'body.count': 6 }, { 'body.title': 'acme' });
  }],
  ['08 §2', 'Compares with $gt, $gte, $lt and $lte: numbers by value, and times as strings', async (t) => {
    const { zebra, tools } = await notes(t);
    await finds(t, { 'body.count': { $gt: 5 } }, { 'body.count': { $gte: 5 } }, { 'body.count': { $lt: 5 } }, { 'body.count': { $lte: 5 } }, { 'body.count': { $gt: 1, $lt: 7 } }, { published: { $gte: zebra.published } }, { published: { $lt: zebra.published } }, { updated: { $gt: tools.published, $lte: zebra.published } }, { 'body.title': { $gte: 'Zebra crossing' } });
  }],
  ['08 §2', 'Takes the bounds of a range in one condition to be on one value of an array', async (t) => {
    await finds(t, { 'body.levels': { $gte: 10, $lte: 20 } }, { $and: [{ 'body.levels': { $gte: 10 } }, { 'body.levels': { $lte: 20 } }] });
  }],
  ['08 §2', 'Matches arrays with $all, $only and $elemMatch', async (t) => {
    await finds(t, { 'body.topics': { $all: ['ski', 'alps'] } }, { 'body.topics': { $only: ['ski', 'alps'] } }, { 'body.topics': { $only: ['ski', 'alps', 'crypto'] } }, { 'body.parts': { $elemMatch: { name: 'bolt', size: 5 } } }, { 'body.parts.name': 'bolt', 'body.parts.size': 5 }, { 'body.levels': { $elemMatch: { $gte: 20 } } });
  }],
  ['08 §2', 'Combines conditions with $and, $or and $not', async (t) => {
    await finds(t, { $or: [{ 'body.count': 10 }, { 'body.topics': 'sun' }] }, { $and: [{ 'body.topics': 'alps' }, { $or: [{ 'body.count': 5 }, { 'body.count': 10 }] }] }, { 'body.count': { $not: { $gte: 5 } } }, { 'body.title': { $not: { $in: ['acme/tools'] } } });
  }],
  ['08 §2.2', 'Takes what has no value, and an empty array, as absent', async (t) => {
    await finds(t, { 'body.title': { $exists: true } }, { 'body.title': { $exists: false } }, { 'body.topics': { $exists: false } }, { 'body.topics': { $nin: [] } }, { expires: { $exists: true } });
    await findsNothing(t, 'as nothing is in an empty array', { 'body.topics': { $in: [] } }, { 'body.topics': { $all: [] } }, { 'body.topics': { $only: [] } });
  }],
  ['08 §2.2', 'Finds words by how they start, with $autocomplete', async (t) => {
    const n = await notes(t);
    await finds(t, { 'body.title': { $autocomplete: 'haute rou' } }, { 'body.title': { $autocomplete: 'acme/to' } }, { 'body.title': { $autocomplete: 'ZEBRA' } });
    equal(await t.ids({ ...n.all, 'body.title': { $autocomplete: 'haut route' } }), [], 'What “haut route” finds, of which only the last word may be cut short,');
  }],
  ['08 §2.1', 'Leaves unknown what a kind doesn’t index, and says so if nothing could match', async (t) => {
    const n = await notes(t);
    const both = { kind: { $in: [K.note, K.follow].sort() }, author: n.ann.identity };
    // A follow has no title that's indexed, so nothing is known of it, not even that it isn't this.
    await t.same({ where: { ...both, 'body.title': 'Zebra crossing' } }, { where: { ...both, 'body.title': { $ne: 'Zebra crossing' } } }, { where: { ...both, 'body.title': { $exists: false } } }, { where: { ...both, $or: [{ 'body.count': 5 }, { slot: n.ben.identity }] } });
    await t.refusesQueries('/query', ['invalid'], { where: { ...n.all, 'body.aside': 'unindexed' } }, { where: { ...n.all, 'body.titel': 'x' } }, { where: n.all, sort: { 'body.title': 1 } }, { where: { ...n.all, 'body.content': 'nothing else' } });
  }],
  ['08 §2.2', 'Refuses filters that aren’t of the form they should be', async (t) => {
    const { all } = await notes(t);
    await t.refusesQueries(
      '/query',
      ['invalid'],
      ...[{ published: 'yesterday' }, { published: { $gt: 5 } }, { author: { $all: ['x'] } }, { kind: { $only: [K.note] } }, { 'body.count': [5] }, { 'body.count': { value: 5 } }, { 'body.topics': { $in: 'ski' } }, { $or: {} }, { 'author.name': 1 }].map((c) => ({ where: { ...all, ...c } })),
      {},
      { where: all, limit: -1 },
      { where: all, limit: 'x' },
      { where: all, versions: 'old' },
      { where: all, sort: { author: 1 } },
      { where: all, sort: { published: 2 } },
      { where: all, sort: { published: 1, updated: 1 } },
      { where: all, sort: { 'meta.score': -1 } },
    );
  }],
  ['08 §1', 'Says unsupported of names it doesn’t know, as they may be of a later version', async (t) => {
    const { all } = await notes(t);
    const queries = [
      { where: all, unheardOf: 1 },
      { where: { ...all, unheardOf: 1 } },
      { where: { ...all, $unheardOf: 1 } },
      { where: { ...all, 'body.title': { $unheardOf: 'x' } } },
      { where: { ...all, author: { $in: { $from: { unheardOf: 1 }, $select: 'author' } } } },
    ];
    await t.refusesQueries('/query', ['unsupported'], ...queries);
    await t.refusesQueries('/count', ['unsupported'], ...queries);
  }],
  ['08 §3', 'Finds words and phrases with $text, and leaves out what has others', async (t) => {
    const n = await finds(t, { $text: 'quantum' }, { $text: 'computers quantum' }, { $text: '"quantum computers"' }, { $text: 'quantum -signatures' }, { $text: 'QUANTUM -"quantum computers"' });
    const scored = await t.ids({ ...n.all, $text: 'quantum' }, { sort: { 'meta.score': -1 } });
    equal(scored.sort(), [n.tools.id, n.zebra.id, n.empty.id].sort(), 'What “quantum” finds, the best first,');
    await t.refusesQueries('/query', ['invalid'], ...['-quantum', '"quantum', '', '…'].map((x) => ({ where: { ...n.all, $text: x } })), { where: { ...n.all, $or: [{ $text: 'quantum' }] } });
  }],
  ['08 §1', 'Sorts by any time or sortable field, those that tie by published and id', async (t) => {
    const { all } = await notes(t);
    const sorts: Record<string, 1 | -1>[] = [{ published: 1 }, { published: -1 }, { updated: 1 }, { 'body.count': 1 }, { 'body.count': -1 }, { 'meta.seq': 1 }, { 'meta.seq': -1 }];
    await t.same(...sorts.map((sort) => ({ where: all, sort })));
  }],
  ['08 §5', 'Gives the pages of an answer without missing or repeating any, whatever it’s sorted by', async (t) => {
    const { all } = await notes(t);
    for (const sort of [{ published: -1 }, { 'body.count': 1 }, { 'body.count': -1 }, { 'meta.seq': -1 }]) {
      const expected = t.model.query({ where: all, sort }).map((e) => e.id);
      const got: string[] = [];
      let after: string | undefined;
      for (let pages = 0; pages < 20; pages++) {
        const a = status(await t.ask('/query', { where: all, sort, limit: 2 }, { after }), 200);
        got.push(...(a.json!.records as { id: string }[]).map((e) => e.id));
        after = a.json!.next as string | undefined;
        if (after === undefined) break;
      }
      must(JSON.stringify(got) === JSON.stringify(expected), `In pages of 2, sorted by ${Object.keys(sort)[0]}, it gave ${t.name(got)}, not ${t.name(expected)}.`);
    }
    const a = await t.ask('/query', { where: all }, { after: 'nonsense' });
    refused(a, 'invalid');
  }],
  ['08 §1', 'Sends 20 records without a limit, and no more than maxLimit with a large one', async (t) => {
    const { all } = await notes(t);
    const most = t.info!.limits.maxLimit;
    for (const limit of [undefined, 1, 1_000_000]) {
      const a = status(await t.ask('/query', { where: limit === undefined ? { kind: { $in: [K.entry, K.note].sort() } } : all, ...(limit ? { limit } : {}) }), 200);
      const n = (a.json!.records as unknown[]).length;
      must(n <= Math.min(limit ?? 20, most), `${a.line} was answered with ${n} records.`);
    }
    refused(await t.ask('/query', { where: all, limit: 0 }), 'invalid');
  }],
  ['08 §5.1', 'Sends the first match of each author alone, with distinct', async (t) => {
    const { all } = await notes(t);
    await t.same({ where: all, distinct: 'author' }, { where: all, distinct: 'author', sort: { published: 1 } }, { where: { ...all, 'body.topics': 'alps' }, distinct: 'author', sort: { 'body.count': 1 } });
    await t.refusesQueries('/query', ['invalid'], { where: all, distinct: 'kind' }, { where: { ...all, $text: 'quantum' }, sort: { 'meta.score': -1 }, distinct: 'author' });
  }],
  ['08 §4', 'Finds only current versions, unless all are asked for', async (t) => {
    const { ben, page, edited } = await notes(t);
    const where = { kind: K.page, author: ben.identity, slot: 'queried' };
    equal(await t.ids(where), [edited.id], 'What’s at an address');
    equal(await t.ids({ ...where, 'body.title': 'Ben, once' }), [], 'What only the old version matches');
    const all = await t.ids(where, { versions: 'all' });
    must(all[0] === edited.id && all.every((id) => id === edited.id || id === page.id), `All versions at an address are ${t.name(all)}, not the current one first.`);
    equal(await t.ids({ 'meta.uri': uriOf(edited) }), [edited.id], 'What an address finds by meta.uri');
  }],
  ['08 §6', 'Sends only the fields asked for, or all but some', async (t) => {
    const { all, haute } = await notes(t);
    const where = { id: haute.id };
    for (const fields of [{ published: 1, 'body.title': 1, 'body.parts.name': 1 }, { body: 0, sig: 0, work: 0 }, { 'body.content': 0, 'body.topics': 0, work: 0 }, { id: 1 }, { 'body.aside': 1 }]) {
      const [got] = (await t.pages({ where, fields })).records;
      equal(got, t.model.answer({ where, fields })[0], `What it sends with the fields ${JSON.stringify(fields)}`);
    }
    const [whole] = (await t.pages({ where })).records;
    must(whole && !('meta' in whole), 'It sends meta, though nobody asked for it.');
    await t.refusesQueries('/query', ['invalid'], ...[{ published: 1, body: 0 }, { body: 1, 'body.title': 1 }, { id: 0 }, { 'meta.uri': 0 }, { published: 2 }].map((fields) => ({ where: all, fields })));
  }],
  ['02 §4', 'Knows of each record its address, size, when it arrived, and in what order', async (t) => {
    const { all, haute, zebra } = await notes(t);
    const fields = { 'meta.uri': 1, 'meta.bytes': 1, 'meta.received': 1, 'meta.seq': 1 };
    const { records } = await t.pages({ where: all, fields, sort: { published: 1 } });
    const [first, last] = [haute, zebra].map((e) => metaOf(records.find((x) => x.id === e.id)));
    equal(first!.uri, uriOf(haute), 'meta.uri');
    equal(first!.bytes, metaOf(t.model.answer({ where: { id: haute.id }, fields: { 'meta.bytes': 1 } })[0]).bytes, 'meta.bytes');
    must(typeof first!.received === 'string' && Math.abs(Date.parse(first!.received) - t.now()) < 600_000, `meta.received of a record it was just sent is ${JSON.stringify(first!.received)}.`);
    must(Number.isSafeInteger(first!.seq) && (first!.seq as number) < (last!.seq as number), `meta.seq of two records, one after the other, is ${JSON.stringify(first!.seq)} and ${JSON.stringify(last!.seq)}.`);
    equal(await t.ids({ ...all, 'meta.seq': { $gt: last!.seq as number } }), t.model.query({ where: { ...all, published: { $gt: zebra.published } } }).map((e) => e.id), 'What arrived after a record');
    equal(await t.ids({ ...all, 'meta.bytes': { $gte: first!.bytes as number } }), t.model.query({ where: { ...all, 'meta.bytes': { $gte: first!.bytes as number } } }).map((e) => e.id), 'What’s at least as large as a record');
  }],
  ['08 §7', 'Leaves out records in forms that the client can’t check', async (t) => {
    const n = await notes(t);
    const key = { kind: SIGNING_KEY_KIND, author: n.ann.identity, slot: n.ann.record.slot! };
    for (const [accept, where] of [[{ did: ['web'] }, n.all], [{ root: ['later-pub'] }, n.all], [{ signing: [] }, n.all], [{ cid: ['raw/later'] }, n.all], [{ root: [] }, key]] as const) equal(await t.ids(where, { accept }), [], `What it sends to a client that takes only ${JSON.stringify(accept)}`);
    // What the root signed is exempt from the types of signing keys.
    equal(await t.ids(key, { accept: { signing: [] } }), [n.ann.record.id], 'The key record that it sends to a client that takes no signing keys');
    await t.same({ where: n.all, accept: { did: ['key', 'later'], unheardOf: ['x'] } });
    await t.refusesQueries('/query', ['invalid'], { where: n.all, accept: { did: 'key' } });
  }],
  ['10 §1.2', 'Answers a query with 1,000 values, and one with 100 conditions', async (t) => {
    const n = await notes(t);
    const values = Array.from({ length: 1_000 }, (_, i) => `x${i}`);
    values[500] = 'acme/tools';
    const $or = Array.from({ length: 96 }, (_, i) => ({ 'body.count': i + 7 }));
    await finds(t, { 'body.title': { $in: values } }, { author: n.ben.identity, $or });
  }],
  ['08 §13', 'Refuses a query over its limits as unsupported', async (t) => {
    const { all } = await notes(t);
    const { maxQueryValues, maxConditions } = t.info!.limits;
    if (Math.max(maxQueryValues, maxConditions) > 100_000) throw new Skip('Its limits are high, and going over them would send much.');
    const many = (n: number) => Array.from({ length: n }, (_, i) => `x${i}`);
    await t.refusesQueries('/query', ['unsupported'], { where: { ...all, 'body.title': { $in: many(maxQueryValues + 1) } } }, { where: { ...all, $or: many(maxConditions + 1).map((x) => ({ 'body.title': x })) } });
  }],
];

const included = async (t: Tester, q: Parameters<Tester['pages']>[0]) => {
  const got = (await t.pages(q)).included.map((e) => String(e.id));
  const expected = (t.model.page(q).included ?? []).map((e) => e.id);
  must(expected.length > 0, 'This test is wrong: nothing is included.');
  must(JSON.stringify(got) === JSON.stringify(expected), `${JSON.stringify(q.include).slice(0, 200)} included ${t.name(got)}, not ${t.name(expected)}.`);
};

export const joining: Test[] = [
  ['08 §8', 'Joins records of different kinds: what those someone follows wrote, or everyone else', async (t) => {
    const n = await notes(t);
    const follows = { $from: { kind: K.follow, author: n.ann.identity }, $select: 'slot' };
    await t.same({ where: { kind: K.note, author: { $in: follows } } }, { where: { ...n.all, author: { $nin: follows, $in: [n.ann.identity, n.ben.identity] } } });
  }],
  ['08 §8', 'Joins by what records refer to, in subqueries of subqueries too', async (t) => {
    const n = await notes(t);
    const marks = { $from: { kind: K.mark, author: n.ann.identity }, $select: 'body.subject' };
    await t.same(
      { where: { ...n.all, 'meta.uri': { $in: marks } } },
      { where: { ...n.all, 'meta.uri': { $in: { $from: { ...n.all, 'body.count': 7 }, $select: 'body.subject' } } } },
      { where: { kind: K.page, author: { $in: { $from: { kind: K.note, 'meta.uri': { $in: marks } }, $select: 'author' } } } },
    );
  }],
  ['08 §8', 'Refuses subqueries that aren’t of the form they should be', async (t) => {
    const { all } = await notes(t);
    const from = { kind: K.follow };
    await t.refusesQueries('/query', ['invalid'], ...[{ $from: from }, { $from: from, $select: 'slot', limit: 1 }, { $from: { ...from, $text: 'x' }, $select: 'slot' }, { $from: from, $select: 5 }].map(($in) => ({ where: { ...all, author: { $in } } })));
  }],
  ['08 §9', 'Includes what a page leads to: what it refers to, keys, and what someone published about it', async (t) => {
    const n = await notes(t);
    const where = { ...n.all, 'body.count': { $gte: 7 } };
    const subjects = { where: { 'meta.uri': { $in: { $select: 'body.subject' } } } };
    const keys = { where: { kind: SIGNING_KEY_KIND, slot: { $in: { $select: 'key' } } } };
    for (const include of [
      [subjects],
      // The keys of what the first found, too.
      [subjects, keys],
      [{ where: { kind: K.mark, author: n.ann.identity, 'body.subject': { $in: { $select: 'meta.uri' } } } }],
      [{ where: { kind: K.follow, author: n.ann.identity, slot: { $in: { $select: 'author' } } } }],
      [{ where: { kind: K.page, slot: 'queried', author: { $in: { $select: 'author' } } }, fields: { 'body.title': 1 } }],
    ]) await included(t, { where, include });
  }],
  ['08 §9', 'Says of a page with includes that nothing was found, and has none without them', async (t) => {
    const { all } = await notes(t);
    const where = { ...all, 'body.count': 5 };
    const a = status(await t.ask('/query', { where, include: [{ where: { id: { $in: { $select: 'body.title' } } } }] }), 200);
    equal(a.json!.included, [], `${a.line}: included`);
    must(!('included' in status(await t.ask('/query', { where }), 200).json!), 'A page has included, though the query has no include.');
  }],
  ['08 §9', 'Refuses an include that isn’t a lookup', async (t) => {
    const { all } = await notes(t);
    const by = { $in: { $select: 'author' } };
    await t.refusesQueries(
      '/query',
      ['invalid'],
      ...[[{ where: { author: by } }], [{ where: { kind: K.note, author: by } }], [{ where: { kind: K.page, slot: '' } }], [{ where: { id: { $in: { $select: 'id' } }, author: by } }], [{ where: { kind: K.note, 'body.topics': { $in: { $select: 'body.topics' } } } }], [], {}, [{ where: { id: { $in: { $select: 'id' } } }, limit: 5 }]].map((include) => ({ where: all, include })),
    );
  }],
];

const countOf = async (t: Tester, q: unknown) => status(await t.ask('/count', q), 200);

export const counting: Test[] = [
  ['08 §11', 'Counts what a query matches, and the authors of it with distinct', async (t) => {
    const n = await notes(t);
    const page = { kind: K.page, author: n.ben.identity, slot: 'queried' };
    for (const q of [{ where: n.all }, { where: { ...n.all, 'body.topics': 'alps' } }, { where: n.all, distinct: 'author' }, { where: { ...n.all, $text: 'quantum' } }, { where: page }, { where: { ...n.all, 'body.count': 1_000 } }]) {
      const a = await countOf(t, q);
      // An estimate is good for nothing here, but a relay may give one.
      if (a.json!.approximate !== true) equal(a.json!.count, t.model.count(q), `${a.line}: count`);
      must(Number.isSafeInteger(a.json!.count), `${a.line}: count isn’t a whole number.`);
    }
  }],
  ['08 §11', 'Refuses a count with what only a query has', async (t) => {
    const { all } = await notes(t);
    await t.refusesQueries('/count', ['invalid'], ...[{ sort: { published: 1 } }, { limit: 5 }, { fields: { id: 1 } }, { include: [{ where: { id: { $in: { $select: 'id' } } } }] }].map((x) => ({ where: all, ...x })));
    await t.refusesQueries('/query', ['invalid'], { where: all, split: 4 }, { where: all, by: 'author' });
  }],
  ['08 §11.2', 'Counts for each of several values with by', async (t) => {
    const n = await notes(t);
    for (const q of [{ where: { ...n.all, 'body.topics': { $in: ['alps', 'sun', 'moon', 'ski'] } }, by: 'body.topics' }, { where: n.all, by: 'author' }, { where: { ...n.all, 'body.topics': { $in: ['ski', 'alps'] } }, by: 'body.topics', distinct: 'author' }]) {
      const a = await countOf(t, q);
      const expected = t.model.countBy(q);
      if (a.json!.approximate !== true) equal({ count: a.json!.count, by: a.json!.by }, { count: expected.count, by: expected.by }, `The answer to ${JSON.stringify({ by: q.by })}`);
    }
    await t.refusesQueries('/count', ['invalid'], { where: n.all, by: 'body.topics' }, { where: n.all, by: 'author', split: 4 }, { where: n.all, by: 5 });
  }],
  ['08 §11.1', 'Splits a count by time, with the fingerprints that any relay gives', async (t) => {
    const { all } = await notes(t);
    const entries = t.model.query({ where: all }).map((e) => ({ id: e.id, updated: e.updated ?? e.published }));
    entries.sort((a, b) => (a.updated < b.updated ? -1 : 1));
    for (const split of [2, 4, 256]) {
      const a = await countOf(t, { where: all, split });
      equal(a.json as unknown as SplitCount, splitEntries(entries, split), `A count split in ${split}`);
    }
    equal((await countOf(t, { where: { ...all, 'body.count': 1_000 }, split: 4 })).json, { count: 0, ranges: [] }, 'A count of nothing, split,');
    await t.refusesQueries('/count', ['invalid'], ...[1, 257, 2.5, '4'].map((split) => ({ where: all, split })), { where: all, split: 4, distinct: 'author' });
  }],
];

/** A record that a stream is to send, once it's live. */
const passing = (e: AnkhRecord) => (s: Stream) => s.ids().includes(e.id);

/** A stream on which nothing happens: opened early, as it takes half a minute. */
export const idle = (t: Tester) =>
  t.once('opening a stream', async () => {
    const { ann } = await t.people();
    const s = await t.subscribe({ where: { kind: K.odd, slot: 'never', author: ann.identity }, limit: 0 });
    if (!(s instanceof Stream)) return wrong(s, 'a stream');
    await s.live();
    return { s, from: Date.now() };
  });

export const streaming: Test[] = [
  ['08 §10', 'Streams the answer to a query: what’s stored, then live', async (t) => {
    const { all } = await notes(t);
    const s = await t.streaming({ where: all, limit: 4 }, async (s) => s);
    equal(s.events.map((e) => e.event), ['record', 'record', 'record', 'record', 'live'], 'The events of a stream');
    must(JSON.stringify(s.ids()) === JSON.stringify(t.model.query({ where: all, limit: 4 }).map((e) => e.id)), `A stream sent ${t.name(s.ids())}, not the first four of the notes.`);
    must(!s.lines.has('id'), 'The stream has id lines.');
    header(s, 'content-type', /^text\/event-stream/);
    header(s, 'cache-control', /no-store/);
    header(s, 'vary', /(^|,)\s*(accept|\*)\s*(,|$)/i);
  }],
  ['08 §10', 'Tells proxies not to hold a stream back, with X-Accel-Buffering', async (t) => {
    const { all } = await notes(t);
    header(await t.streaming({ where: all, limit: 0 }, async (s) => s), 'x-accel-buffering', 'no');
  }, 'should'],
  ['08 §10', 'Goes by Accept for whether to stream, and refuses in JSON', async (t) => {
    const { all } = await notes(t);
    for (const Accept of ['*/*', 'text/event-stream;q=0, */*', 'application/json']) {
      const a = status(await t.ask('/query', { where: all, limit: 1 }, { headers: { Accept } }), 200);
      must(a.json, `With Accept: ${Accept}, a query wasn’t answered in JSON.`);
    }
    for (const q of [{ where: { 'author.name': 1 } }, { where: all, distinct: 'author' }]) {
      const s = await t.subscribe(q);
      if (s instanceof Stream) {
        s.close();
        must(false, `${s.line} was opened, though the query is invalid.`);
      }
      refused(s as Answer, 'invalid');
    }
  }],
  ['08 §10', 'Sends what’s published while a stream is open, if the query matches it', async (t) => {
    queries(t);
    const { ann, ben } = await t.people();
    await t.streaming({ where: { kind: K.entry, author: ann.identity, 'body.topics': 'live' }, limit: 0 }, async (s) => {
      equal(s.ids(), [], 'What was sent before live, with a limit of 0,');
      const other = [t.entry(ben, 'by someone else', { topics: ['live'] }), t.entry(ann, 'on something else')];
      const e = t.entry(ann, 'live', { topics: ['live'] });
      for (const x of [...other, e]) await t.taken(x);
      await s.until(passing(e), 'a new record that matches');
      equal(s.ids(), [e.id], 'What was sent');
      equal(s.events.find((x) => x.data.id === e.id)!.data, JSON.parse(JSON.stringify({ ...e, ...('work' in s.events.at(-1)!.data ? { work: s.events.at(-1)!.data.work } : {}) })), 'The record sent');
    });
  }],
  ['08 §10.1', 'Says when what matched is gone: deleted, or replaced by a version that doesn’t match', async (t) => {
    queries(t);
    const { ann } = await t.people();
    await t.streaming({ where: { author: ann.identity, kind: { $in: [K.entry, K.page].sort() }, $or: [{ slot: 'going' }, { 'body.topics': 'going' }], 'body.title': 'here' }, limit: 0 }, async (s) => {
      const e = t.entry(ann, 'going', { title: 'here', topics: ['going'] });
      const v1 = t.record(ann, K.page, { title: 'here' }, { slot: 'going' });
      const v2 = t.record(ann, K.page, { title: 'there' }, { slot: 'going', edits: v1 });
      for (const x of [e, v1]) await t.taken(x);
      await s.until((s) => passing(e)(s) && passing(v1)(s), 'two records that match');
      await t.taken(t.record(ann, DELETION_KIND, { ids: [e.id] }, { expires: null }), {}, 'a deletion');
      await t.taken(v2);
      await s.until((s) => s.ids('gone').includes(e.id) && s.ids('gone').includes(v1.id), 'gone, for a record that was deleted and a version that was replaced');
    });
  }, 'should'],
  ['04 §4', 'Passes on a record of a kind that isn’t kept, and doesn’t keep it', async (t) => {
    queries(t);
    const { ann } = await t.people();
    const signal = () => t.record(ann, K.signal, { topic: 'x' }, { at: timestamp(t.now()), expires: timestamp(t.now() + 60_000) });
    // The relay has to know the kind before anyone can name it with a field.
    status(await t.publish(signal()), 202);
    await t.streaming({ where: { kind: K.signal, author: ann.identity } }, async (s) => {
      equal(s.ids(), [], 'What was stored of a kind that isn’t kept');
      const e = signal();
      const a = status(await t.publish(e), 202);
      equal(a.json!.id, e.id, `${a.line}: id`);
      must(!a.headers.has('location'), `${a.line}: it has a Location, though nothing is there.`);
      await s.until(passing(e), 'a record of a kind that’s only passed on');
      equal(await t.ids({ id: e.id }), [], 'What the id of a record that isn’t kept finds');
    });
  }],
  ['08 §8', 'Keeps up with subqueries: someone newly followed comes into a stream', async (t) => {
    queries(t);
    const { ann, ben } = await t.people();
    await t.taken(t.record(ben, K.follow, {}, { slot: ben.identity }), {}, 'a follow');
    const follows = { $from: { kind: K.follow, author: ben.identity }, $select: 'slot' };
    await t.streaming({ where: { kind: K.entry, author: { $in: follows }, 'body.topics': 'joined' }, limit: 0 }, async (s) => {
      const [before, after] = ['before', 'after'].map((x) => t.entry(ann, `${x} the follow`, { topics: ['joined'] }));
      await t.taken(before!);
      await t.taken(t.record(ben, K.follow, {}, { slot: ann.identity }), {}, 'a new follow');
      await t.taken(after!);
      await s.until(passing(after!), 'what someone newly followed wrote');
      equal(s.ids(), [after!.id], 'What was sent of someone followed only later');
    });
  }],
  ['08 §9', 'Includes in a stream what a record leads to, before it, and new versions of that later', async (t) => {
    queries(t);
    const { ann } = await t.people();
    const page = t.record(ann, K.page, { title: 'one' }, { slot: 'streamed' });
    await t.taken(page, {}, 'a page');
    const query = { where: { kind: K.entry, author: ann.identity, 'body.topics': 'included' }, include: [{ where: { kind: K.page, slot: 'streamed', author: { $in: { $select: 'author' } } } }] };
    await t.streaming(query, async (s) => {
      const e = t.entry(ann, 'with a page', { topics: ['included'] });
      await t.taken(e);
      await s.until(passing(e), 'a new record');
      const events = s.events.filter((x) => x.event !== 'live').map((x) => [x.event, x.data.id]);
      equal(events, [['included', page.id], ['record', e.id]], 'What was sent for one record');
      const edited = t.record(ann, K.page, { title: 'two' }, { slot: 'streamed', edits: page });
      await t.taken(edited, {}, 'the page, edited');
      await s.until((s) => s.ids('included').includes(edited.id), 'a new version of what was included');
    });
  }],
  ['08 §10', 'Goes on from a meta.seq, so that nothing is missed', async (t) => {
    const n = await notes(t);
    const [first] = (await t.pages({ where: { id: n.haute.id }, fields: { 'meta.seq': 1 } })).records;
    const seq = metaOf(first).seq as number;
    const s = await t.streaming({ where: { ...n.all, 'meta.seq': { $gt: seq } }, sort: { 'meta.seq': 1 }, limit: 100, fields: { 'meta.seq': 1 } }, async (s) => s);
    must(JSON.stringify(s.ids()) === JSON.stringify([n.tools, n.zebra, n.plain, n.empty, n.quote].map((e) => e.id)), `It went on with ${t.name(s.ids())}, not all that arrived after the first note, in order.`);
    const seqs = s.events.filter((e) => e.event === 'record').map((e) => metaOf(e.data).seq as number);
    must(seqs.every((x, i) => x > (seqs[i - 1] ?? seq)), `meta.seq doesn’t go up: ${seqs.join(', ')}.`);
  }],
  ['08 §10', 'Sends a comment on a stream where nothing happens for 30 seconds', async (t) => {
    queries(t);
    const { s, from } = await idle(t);
    // Some seconds more, as it has to get here.
    await s.until((s) => s.comments.length > 0, 'a comment, on a stream where nothing happens', Math.max(1, from + 36_000 - Date.now()));
    s.close();
  }],
];

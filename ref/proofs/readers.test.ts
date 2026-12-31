// 08 §12: what a store finds and counts for each who asks, against the model.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isObject } from '../src/codec.ts';
import { kindOf, type Definition, type Type } from '../src/kinds.ts';
import type { Filter } from '../src/query.ts';
import type { AnkhRecord } from '../src/record.ts';
import { K, makeIdentity, record, storeWith, T0, teach, text } from '../test/helpers.ts';
import { labels, list, prove, random, u64 } from './prove.ts';

const [ann, ben, cat] = ['ann', 'ben', 'cat'].map((x) => makeIdentity(`proofs-${x}`)) as [ReturnType<typeof makeIdentity>, ReturnType<typeof makeIdentity>, ReturnType<typeof makeIdentity>];
const string: Type = { type: 'string', index: ['exact'] };
const MEMO: Definition = { name: 'memo', readers: ['author', 'body.to'], body: { type: 'object', fields: { to: { type: 'array', of: { type: 'identity' }, min: 1, index: ['exact'] }, content: string }, required: ['to'] } };
const SLIP: Definition = { name: 'slip', unlisted: 'body.at', body: { type: 'object', fields: { at: string, content: string }, required: ['at'] } };
const [MEMO_KIND, SLIP_KIND] = [kindOf(MEMO), kindOf(SLIP)];

/** The strings that a condition names: one, or those of `$eq` or `$in`. */
const named = (x: unknown): string[] => (typeof x === 'string' ? [x] : !isObject(x) ? [] : '$eq' in x ? [x.$eq as string] : ((x.$in as string[] | undefined) ?? []));

test('a store finds and counts what the model shows, for each who asks', () => {
  const contents = ['x', 'y'];
  const { below, shuffled } = random(9);
  const all = Array.from({ length: 24 }, (_, i): AnkhRecord => {
    const author = [ann, ben][below(2)]!;
    const content = contents[below(2)]!;
    return [
      () => record(author, { at: 1 + i, body: text(content) }),
      () => record(author, { at: 1 + i, kind: MEMO_KIND, body: { to: [[ben, cat][below(2)]!.identity], content } }),
      () => record(author, { at: 1 + i, kind: SLIP_KIND, body: { at: `place ${below(3)}`, content } }),
    ][i % 3]!();
  });
  const kinds = [undefined, K.statement, MEMO_KIND, SLIP_KIND, { $eq: MEMO_KIND }, { $in: [K.statement, MEMO_KIND, SLIP_KIND] }, { $in: [K.statement, SLIP_KIND] }];
  const places = [undefined, 'place 0', { $in: ['place 1', 'place 2'] }, { $gte: 'place 0' }];
  const label = labels();

  const examples: string[] = [];
  let hidden = 0;
  for (let i = 0; i < 4; i++) {
    const store = storeWith(T0 + 1_000, [ann, ben]);
    for (const d of [MEMO, SLIP]) assert.ok(teach(store, d).ok);
    const held = shuffled(all).slice(0, 8);
    for (const e of held) assert.ok(store.put(e).ok);
    for (const kind of kinds) {
      const at = kind === undefined || named(kind).includes(SLIP_KIND) ? places[below(places.length)] : undefined;
      const author = [undefined, ann.identity][below(2)];
      // The key records there are older.
      const where = { published: { $gte: all[0]!.published }, ...(kind === undefined ? {} : { kind }), ...(at === undefined ? {} : { 'body.at': at }), ...(author === undefined ? {} : { author }) } as Filter;
      const matches = (e: AnkhRecord) =>
        (kind === undefined || named(kind).includes(e.kind)) &&
        (author === undefined || e.author === author) &&
        (at === undefined || (e.kind === SLIP_KIND && (isObject(at) && '$gte' in at ? (e.body.at as string) >= at.$gte! : named(at).includes(e.body.at as string))));
      const records = list('Store.Empty', held, (before, e) => {
        const readers = e.kind === MEMO_KIND ? [e.author, ...(e.body.to as string[])] : [];
        return `Store.And(${before}, ${label(e.id)}, ${label(e.kind)}, ${e.kind === MEMO_KIND}, ${list('Names.None', readers, (b, who) => `Names.And(${b}, ${label(who)})`)}, ${e.kind === SLIP_KIND}, ${label(String(e.body.at ?? ''))}, ${matches(e)})`;
      });
      for (const who of [undefined, ann, ben, cat]) {
        const asks = `${who ? label(who.identity) : '0u64'}, kinds, values`;
        if (!who && named(kind).includes(MEMO_KIND)) {
          assert.throws(() => store.query({ where }), { code: 'auth-required' });
          continue;
        }
        const found = new Set(store.query({ where }, undefined, who?.identity).map((e) => e.id));
        hidden += held.filter((e) => matches(e) && !found.has(e.id)).length;
        const names = (of: unknown) => list('Names.None', named(of), (b, x) => `Names.And(${b}, ${label(x)})`);
        const each = held.map((e) => `finds(store, ${asks}, ${label(e.id)}) == ${found.has(e.id)}`);
        examples.push(`  val store = ${records}\n  val kinds = ${names(kind)}\n  val values = ${names(at)}\n  count(store, ${asks}) == ${u64(store.count({ where }, undefined, who?.identity))} && ${each.join(' &&\n  ')}`);
      }
    }
  }
  assert.ok(hidden > 0);
  prove(new URL('./readers.clvr', import.meta.url), examples);
});

// 08 §5: the pages a store sends, against the model.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comparePositions, type Position } from '../src/backend.ts';
import { rawCid, utf8 } from '../src/codec.ts';
import { decodeCursor } from '../src/cursor.ts';
import type { Query } from '../src/query.ts';
import type { AnkhRecord } from '../src/record.ts';
import { at, K, makeIdentity, record, storeWith, T0 } from '../test/helpers.ts';
import { list, places, prove, random, u128, u64 } from './prove.ts';

const ann = makeIdentity('proofs-ann');
const ben = makeIdentity('proofs-ben');

test('positions are in the order of the model', () => {
  const { below } = random(7);
  const ids = Array.from({ length: 6 }, (_, i) => rawCid(utf8(`${i}`))).sort();
  const some = () => ({ value: below(3), ms: below(3), id: below(ids.length) });
  const position = (p: ReturnType<typeof some>): Position => ({ value: p.value, published: at(p.ms), id: ids[p.id]! });
  prove(new URL('./paging.clvr', import.meta.url), Array.from({ length: 60 }, () => {
    const [a, b, down] = [some(), some(), below(2) === 1];
    const place = (p: ReturnType<typeof some>) => `place(${p.value}u32, ${p.ms}u32, ${u64(p.id)}, ${down})`;
    return `  (${place(a)} < ${place(b)}) == ${comparePositions(position(a), position(b), down ? -1 : 1) < 0}`;
  }));
});

test('a store sends what the model says on each page, though records come in between', () => {
  const { below, shuffled } = random(8);
  // Of few prices and times, so that many tie.
  const offers = Array.from({ length: 12 }, (_, i) => record(ann, { kind: K.offer, slot: `${i}`, at: below(3), body: { price: below(3) } }));
  // Ben's alone to read, so a page may end at one that isn't sent.
  const hidden = Array.from({ length: 8 }, (_, i) => record(ben, { kind: K.notes, slot: '', at: i % 3, published: i % 3, expires: 10_000 + i }));
  const all = [...offers, ...hidden];
  prove(new URL('./paging.clvr', import.meta.url), Array.from({ length: 10 }, () => {
    const dir = below(2) === 0 ? 1 : -1;
    const [query, position]: [Query, (e: AnkhRecord) => Position] = [
      [{ where: { kind: K.offer }, sort: { 'body.price': dir } } as Query, (e: AnkhRecord): Position => ({ value: e.body.price as number, published: e.published, id: e.id })],
      [{ where: { author: { $in: [ann.identity, ben.identity] }, kind: { $in: [K.offer, K.notes] } }, versions: 'all', sort: { published: dir } } as Query, (e: AnkhRecord): Position => ({ value: e.published, id: e.id })],
    ][below(2)] as [Query, (e: AnkhRecord) => Position];
    const key = (p: Position) => JSON.stringify([p.value, p.published, p.id]);
    const place = places((query.versions ? all : offers).map(position).sort((a, b) => comparePositions(a, b, dir)).map(key));

    const store = storeWith(T0 + 1_000, [ann, ben], { maxRead: { page: 4, set: 1_000 } });
    for (const e of hidden) assert.ok(store.put(e).ok);
    const coming = shuffled(offers);
    const held: AnkhRecord[] = [];
    const arrive = (n: number) => {
      for (const e of coming.splice(0, n)) {
        assert.ok(store.publish(e).ok);
        held.push(e);
      }
    };
    arrive(6);
    let read = 'Read.Nothing';
    let from = '0u128';
    let after: string | undefined;
    const checks: string[] = [];
    const sent = new Map<string, number>();
    do {
      const page = store.page({ ...query, limit: 1 + below(4) }, { after, viewer: ann.identity });
      const matches = list('Matches.None', held, (before, e) => `Matches.And(${before}, ${u128(place(key(position(e))))})`);
      const end = page.next === undefined ? 'END' : u128(place(key(decodeCursor(store.backend.cursorKey(), query, page.next))));
      const ids = new Set(page.records.map((e) => e.id));
      for (const e of offers) {
        checks.push(`sends(${matches}, ${from}, ${end}, ${u128(place(key(position(e))))}) == ${ids.has(e.id!)}`);
        if (ids.has(e.id!)) sent.set(e.id!, (sent.get(e.id!) ?? 0) + 1);
      }
      read = `Read.Page(${read}, ${matches}, ${end})`;
      from = end;
      after = page.next;
      arrive(below(3));
    } while (after !== undefined);
    const times = offers.map((e) => `times(read, ${u128(place(key(position(e))))}) == ${u64(sent.get(e.id) ?? 0)}`);
    return `  val read = ${read}\n  forward(read) && ${[...checks, ...times].join(' &&\n  ')}`;
  }));
});

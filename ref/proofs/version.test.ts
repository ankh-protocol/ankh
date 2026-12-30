// 04 §1: which version the code finds current, against the model.
import { test } from 'node:test';
import { currentOf, isAhead } from '../src/backend.ts';
import { rawCid, utf8 } from '../src/codec.ts';
import { checkDefinition, stepOf, type Definition } from '../src/kinds.ts';
import type { Body } from '../src/record.ts';
import { at } from '../test/helpers.ts';
import { list, places, prove, random, u64 } from './prove.ts';

const values = ['placed', 'shipped', 'delivered'];
const ORDER: Definition = { name: 'order', slot: { type: 'string' }, body: { type: 'object', fields: { status: { type: 'string', values, ratchet: true } } } };

test('the current version is what the model says, whatever order they come in', () => {
  checkDefinition(ORDER);
  const { below, shuffled } = random(1);
  const all = Array.from({ length: 24 }, (_, i): { id: string; published: string; updated: string; body: Body } => {
    const status = values[below(4)];
    return { id: rawCid(utf8(`${i}`)), published: at(0), updated: at(below(5)), body: status === undefined ? {} : { status } };
  });
  const place = places(all.map((v) => v.id).sort());
  const rank = (v: (typeof all)[number]) => `rank(${stepOf(ORDER, v.body)}u8, ${u64(Date.parse(v.updated))}, ${u64(place(v.id))})`;
  const examples = Array.from({ length: 40 }, () => {
    const order = shuffled(all).slice(0, 1 + below(7));
    const current = currentOf(order, ORDER)!;
    const versions = list('Versions.None', order, (before, v) => `Versions.Then(${before}, ${rank(v)})`);
    const [a, b] = [order[0]!, order.at(-1)!];
    return `  current(${versions}) == ${rank(current)} && (${rank(a)} > ${rank(b)}) == ${isAhead(a, b, ORDER) && a !== b}`;
  });
  prove(new URL('./version.clvr', import.meta.url), examples);
});

// 07 §2.1: requests with and without `replaces`, sent to a store, against the
// model.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { uriOf, type AnkhRecord } from '../src/record.ts';
import { makeIdentity, record, storeWith, T0 } from '../test/helpers.ts';
import { places, prove, random, u128 } from './prove.ts';

const ann = makeIdentity('proofs-ann');

test('a store answers requests as the model does', () => {
  const first = record(ann, { slot: 'a', at: 1 });
  const versions = [first, ...[2, 3, 3, 4, 5].map((at, i) => record(ann, { slot: 'a', at, edits: first, body: { title: `${i}` } }))];
  // The later is current, and of one time, the one with the lower id.
  const place = places(versions.toSorted((a, b) => (a.updated! < b.updated! || (a.updated === b.updated && a.id > b.id) ? -1 : 1)).map((e) => e.id));
  const { below, shuffled } = random(3);
  const pick = (): AnkhRecord => versions[below(versions.length)]!;
  prove(new URL('./replace.clvr', import.meta.url), Array.from({ length: 30 }, () => {
    const store = storeWith(T0 + 1_000, [ann]);
    let held = 'Versions.None';
    const checks = [...shuffled(versions), pick(), pick()].map((e) => {
      const replaces = [undefined, null, store.current(uriOf(e))?.id ?? null, pick().id][below(4)];
      const r = store.publish(e, ann.identity, { replaces });
      assert.ok(r.ok || r.code === 'conflict', JSON.stringify(r));
      const duplicate = r.ok && 'duplicate' in r && r.duplicate === true;
      const said = `${u128(place(e.id))}, ${replaces !== undefined}, ${u128(typeof replaces === 'string' ? place(replaces) : 0)}`;
      const answer = `answer(${held}, ${said}) == ${r.ok ? (duplicate ? 'DUPLICATE' : 'TAKEN') : 'CONFLICT'}`;
      if (r.ok && !duplicate) held = `Versions.Then(${held}, ${u128(place(e.id))})`;
      const current = store.current(uriOf(e));
      return `${answer} && current(${held}) == ${u128(current ? place(current.id) : 0)}`;
    });
    return `  ${checks.join(' &&\n  ')}`;
  }));
});

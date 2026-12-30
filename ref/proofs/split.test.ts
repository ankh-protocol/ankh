// 08 §11.1: where the code ends ranges and pieces, against the model.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rawCid, utf8 } from '../src/codec.ts';
import { splitRuns } from '../src/splits.ts';
import { compareEntries, endsPiece, fingerprint, hashIds, splitEntries, type Entry } from '../src/sync.ts';
import { at, T0 } from '../test/helpers.ts';
import { list, prove, random, u64 } from './prove.ts';

const { below } = random(5);
/** Records of few times, of which about one in three ends a piece. */
const entries = (n: number, times: number): Entry[] =>
  Array.from({ length: n }, (_, i) => ({ id: rawCid(utf8(`${i} ${below(1_000)}`)).slice(0, -2) + (below(3) === 0 ? 'aa' : 'by'), updated: at(1 + below(times)) })).sort(compareEntries);
const time = (e: Entry) => u64(Date.parse(e.updated) - T0);
const records = (all: readonly Entry[]) => list('Records.None', all, (before, e) => `Records.Then(${before}, ${time(e)})`);

test('ranges and pieces are where the model has them, read whole or from what is kept of each piece', () => {
  const examples = Array.from({ length: 10 }, () => {
    const all = entries(below(14), 1 + below(12));
    const split = 2 + below(5);
    const { ranges } = splitEntries(all, split);

    // The pieces of all of them, of which only those that a range ends in are read again.
    const cuts = all.flatMap((e, i) => (endsPiece(e.id) ? [i + 1] : []));
    const kept = [0, ...cuts].map((from, i) => all.slice(from, cuts[i])).filter((p) => p.length > 0);
    const runs = kept.map((p) => ({ count: p.length, first: p[0]!.updated, last: p.at(-1)!.updated, hash: hashIds(p), entries: () => p }));
    assert.deepEqual(splitRuns(runs, split).ranges, ranges);
    if (all.length > 0) assert.equal(fingerprint(all), hashIds(kept.map(hashIds)));

    const size = Math.ceil(all.length / split);
    const starts = new Set(ranges.map((_, i) => ranges.slice(0, i).reduce((n, r) => n + r.count, 0)));
    const each = all.map((e, i) => `starts(held(${records(all.slice(0, i))}, ${u64(size)}), last(${records(all.slice(0, i))}), ${u64(size)}, ${time(e)}) == ${starts.has(i)}`);
    const last = ranges.at(-1)?.count ?? 0;
    const cut = `cut(${list('Ids.None', all, (before, e) => `Ids.Then(${before}, ${endsPiece(e.id)})`)}) == ${u64(cuts.at(-1) ?? 0)}`;
    return `  val all = ${records(all)}
  roomy(all, ${u64(size)}, ${u64(split)}) && allRoomy(all, ${u64(size)}, ${u64(split)}) && inOrder(all) && held(all, ${u64(size)}) == ${u64(last)} && done(all, ${u64(size)}) == ${u64(all.length - last)} &&
  ended(all, ${u64(size)}) == ${u64(Math.max(0, ranges.length - 1))} && ${[cut, ...each].join(' &&\n  ')}`;
  });
  prove(new URL('./split.clvr', import.meta.url), examples);
});

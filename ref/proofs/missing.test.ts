// 07 §6.2: what comparing with a relay asks for and finds, against the model.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rawCid, utf8 } from '../src/codec.ts';
import { compareEntries, findMissing, splitEntries, type Entry, type Scope, type Source, type SplitRange } from '../src/sync.ts';
import { at, T0 } from '../test/helpers.ts';
import { labels, list, prove, random, u64 } from './prove.ts';

interface Span {
  from: string;
  to: string;
}
const [FIRST, END] = [at(0), at(1_000)];

/** The times that a request is for. */
function spanOf(q: Scope): Span {
  const { $gte, $lt } = ((q.where.$and as { updated: { $gte?: string; $lt?: string } }[] | undefined)?.[0]?.updated ?? {});
  return { from: $gte ?? FIRST, to: $lt ?? END };
}

test('comparing finds what the model says, by what it asked', async () => {
  const { below } = random(6);
  const label = labels();
  const time = (t: string) => u64(Date.parse(t) - T0);
  const examples: string[] = [];
  for (let i = 0; i < 14; i++) {
    const all: Entry[] = Array.from({ length: 1 + below(18) }, (_, j) => ({ id: rawCid(utf8(`${i} ${j}`)), updated: at(1 + below(12)) })).sort(compareEntries);
    const rare = 2 + below(12);
    const theirs = all.filter(() => below(rare) > 0);
    const ours = all.filter(() => below(rare) > 0);

    const splits = new Map<string, SplitRange[]>();
    const listed: Span[] = [];
    const within = ({ from, to }: Span) => theirs.filter((e) => e.updated >= from && e.updated < to);
    const source: Source = {
      split(q) {
        const span = spanOf(q);
        const answer = splitEntries(within(span), q.split);
        splits.set(`${span.from} ${span.to}`, answer.ranges);
        return answer;
      },
      page(q, after) {
        if (after === undefined) listed.push(spanOf(q));
        const rest = within(spanOf(q)).filter((e) => after === undefined || compareEntries(theirs.find((x) => x.id === after)!, e) < 0);
        const records = rest.slice(0, q.limit);
        return { records, ...(rest.length > records.length ? { next: records.at(-1)!.id } : {}) };
      },
    };
    const found = new Set(await findMissing(source, ours, { where: {} }, { split: 2 + below(3), list: 1 + below(4) }));

    /** What was asked for the ranges of one split, each up to where the next starts. */
    const compared = (span: Span, top = false): string => {
      const ranges = splits.get(`${span.from} ${span.to}`)!;
      const parts = ranges.map((r, j) => {
        const part = { from: j === 0 ? span.from : r.from, to: ranges[j + 1]?.from ?? span.to };
        if (listed.some((l) => l.from <= part.from && part.to <= l.to)) return { at: part.to, how: `Compared.Listed(${u64(r.count)})` };
        if (ranges.length > 1 && splits.has(`${part.from} ${part.to}`)) return { at: part.to, how: compared(part) };
        return { at: part.to, how: `Compared.Same(${u64(r.count)})` };
      });
      assert.ok(parts.length > 0 || top);
      return parts.length === 0 ? '' : parts.slice(0, -1).reduceRight((rest, p) => `Compared.Split(${time(p.at)}, ${p.how}, ${rest})`, parts.at(-1)!.how);
    };
    const how = compared({ from: FIRST, to: END }, true);
    if (how === '') {
      assert.equal(found.size, 0, 'nothing is found where there is nothing');
      continue;
    }
    const records = (es: Entry[]) => list('Records.None', es, (before, e) => `Records.And(${before}, ${label(e.id)}, ${time(e.updated)})`);
    const each = all.map((e) => `honest(how, theirs, ours, ${label(e.id)}, ${time(e.updated)}) && found(how, theirs, ours, ${label(e.id)}, ${time(e.updated)}) == ${found.has(e.id)}`);
    examples.push(`  val how = ${how}\n  val theirs = ${records(theirs)}\n  val ours = ${records(ours)}\n  filled(how) && count(how) == ${u64(theirs.length)} && ${each.join(' &&\n  ')}`);
  }
  assert.ok(examples.some((e) => e.includes('Listed') && e.includes('Same') && e.includes('Split')));
  prove(new URL('./missing.clvr', import.meta.url), examples);
});

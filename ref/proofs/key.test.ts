// 01 §§6-8: what key records say of a key, and what is taken from it, against
// the model.
import { test } from 'node:test';
import { SIGNING_KEY_DEFINITION, stepOf } from '../src/kinds.ts';
import { acceptsRecord, keyRecordIsValid, resolveKey } from '../src/keys.ts';
import { untilOf, type AnkhRecord } from '../src/record.ts';
import { at, makeIdentity, T0 } from '../test/helpers.ts';
import { list, places, prove, random, u64 } from './prove.ts';

const ann = makeIdentity('proofs-ann');
const ben = makeIdentity('proofs-ben');

test('a key is what the model says, whatever order its records come in', () => {
  const issued = ann.issue(0, { until: 30 });
  const mine = [
    issued,
    ann.issue(0, { at: 20, edits: issued, until: 20 }),
    ann.issue(0, { at: 22, edits: issued, until: 60 }),
    ann.issue(0, { at: 23, edits: issued }),
    ann.issue(0, { at: 21, edits: issued, revoked: 'compromised' }),
  ];
  // Another key of hers, one of someone else, and one that isn't signed.
  const all: AnkhRecord[] = [...mine, ann.issue(1), ben.issue(0), { ...mine[3]!, sig: issued.sig }];
  const key = ann.signing(0).id;
  const place = places([...new Set(all.map((e) => e.id))].sort());
  const time = (t: string) => u64(Date.parse(t) - T0 + 1);
  const rank = (e: AnkhRecord) => `((${stepOf(SIGNING_KEY_DEFINITION, e.body)}u128 << 120) | (${Date.parse(e.updated!)}u128 << 64) | ${(1n << 64n) - 1n - BigInt(place(e.id))}u128)`;
  const answers = { ok: 'TAKEN', 'key-revoked': 'REVOKED', 'key-expired': 'EXPIRED' };

  const { below, shuffled } = random(2);
  const orders = [[], [mine[4]!], [all[5]!, all[6]!, all[7]!], ...Array.from({ length: 24 }, () => shuffled(all).slice(0, below(all.length)))];
  prove(new URL('./key.clvr', import.meta.url), orders.map((order) => {
    const records = list('Records.None', order, (before, e) => {
      const until = untilOf(e);
      return `Records.Then(${before}, ${keyRecordIsValid(e) && e.author === ann.identity && e.slot === key}, ${rank(e)}, ${until === undefined ? 'NEVER' : time(until)})`;
    });
    const state = resolveKey(ann.identity, key, order);
    const taken = [0, 20, 21, 30, 31, 60, 61].map((ms) => {
      const r = state && acceptsRecord(state, { published: at(ms) });
      return `takes(records, ${time(at(ms))}) == ${r === undefined ? 'MISSING' : answers[r.ok ? 'ok' : r.code]}`;
    });
    return `  val records = ${records}\n  ${taken.join(' && ')}`;
  }));
});

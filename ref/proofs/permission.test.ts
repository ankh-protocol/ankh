// 12 §4: when a signer asks the user before it signs, against the model. The
// signer here keeps only what the user allowed, so none of its rules refuse.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kindOf, type Definition, type Type } from '../src/kinds.ts';
import { AnkhSigner, type Permission } from '../src/signer.ts';
import { at, makeIdentity, T0 } from '../test/helpers.ts';
import { labels, list, prove, random } from './prove.ts';

const ann = makeIdentity('proofs-ann');
const string: Type = { type: 'string' };
const kind = (name: string): Definition => ({ name, slot: string, scope: ['slot', 'body.place', 'body.what'], body: { type: 'object', fields: { place: string, what: string, more: string } } });
const kinds = [kind('note'), kind('sign')];

test('a signer asks unless a permission covers the record, as in the model', async () => {
  const { below } = random(10);
  const label = labels();
  /** Values for some of the scope. */
  const values = (rare: number) => Object.fromEntries(['slot', 'place', 'what'].filter(() => below(rare) > 0).map((f) => [f, `${below(2)}`]));
  const split = ({ slot, ...body }: Record<string, string>) => ({ ...(slot === undefined ? {} : { slot }), body });
  const model = (v: Record<string, string>) => list('Values.None', Object.entries(v), (rest, [f, x]) => `Values.And(${label(f)}, ${label(x)}, ${rest})`);
  const examples: string[] = [];
  for (let i = 0; i < 20; i++) {
    const rules = Array.from({ length: below(5) }, () => ({ of: kinds[below(2)]!, values: values(2) }));
    let asked = 0;
    const signer = new AnkhSigner([{ identity: ann.identity, signer: ann.signing(0), keyRecords: [ann.issue(0)] }], {
      connect: async ({ permissions }) => ({ identity: ann.identity, permissions }),
      allow: async () => {
        asked++;
        return true;
      },
    }, () => T0 + 1_000);
    const permissions: Permission[] = rules.map((r) => ({ method: 'sign', kind: kindOf(r.of), ...split(r.values) }));
    const ask = async (method: string, params: object) => assert.ok('result' in (await signer.answer({ name: 'app' }, { method, params })), method);
    await ask('connect', { permissions, definitions: kinds.filter((d) => rules.some((r) => r.of === d)) });
    for (let j = 0; j < 6; j++) {
      const d = kinds[below(2)]!;
      const has = { slot: `${below(2)}`, ...values(4) };
      const { slot, body } = split(has);
      const before = asked;
      await ask('sign', { identity: ann.identity, record: { kind: kindOf(d), slot, published: at(1), updated: at(1), body: { ...body, more: 'any' } }, definitions: [d] });
      const weighed = list('Rules.None', rules, (all, r) => `Rules.And(${all}, ${r.of === d} && covers(${model(r.values)}, record), ${Object.keys(r.values).length}u8, false)`);
      examples.push(`  val record = ${model({ ...has, more: 'any' })}\n  answer(strongest(${weighed})) == ${asked > before ? 'ASK' : 'ALLOW'}`);
    }
  }
  prove(new URL('./permission.clvr', import.meta.url), examples);
});

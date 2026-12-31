// 04 §5: a store sent the same records in many orders, against the model.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DELETION_KIND, ERASURE_KIND, kindOf, type Definition } from '../src/kinds.ts';
import { deletedTargets, uriOf, type AnkhRecord } from '../src/record.ts';
import { K, makeIdentity, record, storeWith, T0, teach, text } from '../test/helpers.ts';
import { labels, list, prove, random, u64 } from './prove.ts';

const ann = makeIdentity('proofs-ann');
const ben = makeIdentity('proofs-ben');
/** Whom it's to may delete it too. */
const LETTER: Definition = { name: 'letter', deleters: ['author', 'body.to'], body: { type: 'object', fields: { to: { type: 'identity' } }, required: ['to'] } };

test('what a store has left is what the model says, in any order', () => {
  const said = [5, 20].map((at) => record(ann, { at, body: text(`At ${at}.`) }));
  const letter = record(ann, { at: 12, kind: kindOf(LETTER), body: { to: ben.identity } });
  const first = record(ann, { slot: 'a', at: 8 });
  const versions = [first, record(ann, { slot: 'a', at: 30, edits: first }), record(ann, { slot: 'a', at: 18 })];
  const plain = [...said, letter, ...versions];
  const deletion = (who: typeof ann, at: number, body: Record<string, string[]>) => record(who, { kind: DELETION_KIND, at, body });
  const erasures = [ann, ben].map((who, i) => record(who, { signer: who.root, kind: ERASURE_KIND, at: 15 - i, body: { identity: who.identity } }));
  const deletions = [
    deletion(ann, 10, { ids: said.map((e) => e.id), addresses: [uriOf(first)] }),
    deletion(ann, 25, { ids: [said[1]!.id, versions[2]!.id] }),
    deletion(ben, 13, { ids: [letter.id, said[0]!.id] }),
    deletion(ben, 11, { ids: [letter.id] }),
    ...erasures,
  ];
  const deleters = (e: AnkhRecord) => (e === letter ? [ann, ben] : [ann]).map((who) => who.identity);
  const label = labels();
  const item = (e: AnkhRecord) => label(e.slot === undefined ? e.id : uriOf(e));
  const time = (e: AnkhRecord) => u64(Date.parse(e.published) - T0);

  const { below, shuffled } = random(4);
  const examples = Array.from({ length: 30 }, () => {
    const store = storeWith(T0 + 1_000, [ann, ben]);
    assert.ok(teach(store, LETTER).ok);
    const some = shuffled([...plain, ...deletions]).slice(below(5));
    const order = [...some, ...shuffled(some).slice(0, 3)];
    const sent = list('Sent.Nothing', order, (before, e) => {
      const r = store.publish(e, e.author);
      assert.ok(r.ok || r.code === 'deleted', JSON.stringify(r));
      if (plain.includes(e)) return `Sent.Plain(${before}, ${label(e.id)})`;
      const d = deletedTargets(e, store.definition(e.kind)!);
      const items = list('Items.Nil', [...d.ids, ...d.addresses], (rest, x) => `Items.More(${label(x)}, ${rest})`);
      return `Sent.Deletion(${before}, ${label(e.id)}, ${label(e.author)}, ${time(e)}, ${erasures.includes(e)}, ${items}, ${r.ok})`;
    });
    const left = plain.map((e) => `(${deleters(e).map((who) => `holds(sent, ${label(e.id)}, ${label(who)}, ${item(e)}, ${time(e)})`).join(' && ')}) == ${store.get(e.id) !== undefined}`);
    // Nor is one refused that isn't deleted, or taken that is.
    const refused = plain.map((e) => {
      const r = store.publish(e, e.author);
      return `(${deleters(e).map((who) => `deleted(sent, ${label(who)}, ${item(e)}, ${time(e)}, true)`).join(' || ')}) == ${!r.ok && r.code === 'deleted'}`;
    });
    return `  val sent = ${sent}\n  byTheRules(sent) && ${[...left, ...refused].join(' &&\n  ')}`;
  });
  prove(new URL('./deletion.clvr', import.meta.url), examples);
});

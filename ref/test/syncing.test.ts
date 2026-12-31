// docs/syncing.md: the guide's own queries, run against stores, keep an app's copy and another relay in step.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { kindOf, STANDARD_DEFINITIONS } from '../src/kinds.ts';
import type { CountQuery, Query } from '../src/query.ts';
import { timeOf, type AnkhRecord } from '../src/record.ts';
import type { Store } from '../src/store.ts';
import { findMissing, fingerprint, type Entry } from '../src/sync.ts';
import { following, K, makeIdentity, record, storeWith, T0, text, type TestIdentity } from './helpers.ts';

const me = makeIdentity('several/me');
const ivy = makeIdentity('several/ivy');
const NOW = T0 + 1_000_000;

const GUIDE = readFileSync(new URL('../../docs/syncing.md', import.meta.url), 'utf8');
/** The guide's blocks of a sort under a heading, with the identities, kinds and ids they stand for. */
function guide<T>(sort: string, heading: string, stands: Record<string, string> = {}): T[] {
  const from = GUIDE.indexOf(heading + '\n');
  assert.ok(from >= 0, heading);
  const end = GUIDE.slice(from + heading.length).search(/\n##/);
  const section = GUIDE.slice(from, end < 0 ? undefined : from + heading.length + end);
  return [...section.matchAll(/```json ([\w.-]+)\n([\s\S]*?)```/g)].filter((m) => m[1] === sort).map((m) => {
    let json = m[2]!.replace(/did:key:uoCQ1CJy…dKsw/g, ivy.identity).replace(/<([a-z-]+)>/g, (_, n: string) => (n === 'me' ? me.identity : kindOf(STANDARD_DEFINITIONS[n]!)));
    for (const [name, value] of Object.entries(stands)) json = json.replaceAll(name, value);
    return JSON.parse(json) as T;
  });
}

const post = (who: TestIdentity, slot: string, ms: number) => record(who, { kind: K.post, slot, at: ms, body: text(`${who.name} says ${slot}`) });
const follow = record(me, { ...following(ivy.identity), at: 0 });
const relay = (...records: AnkhRecord[]): Store => {
  const s = storeWith(NOW, [me, ivy]);
  for (const r of [follow, ...records]) assert.deepEqual(s.publish(r, r.author), { ok: true });
  return s;
};
const ids = (records: { id: string }[]) => records.map((r) => r.id);
const entry = (r: AnkhRecord): Entry => ({ id: r.id, updated: timeOf(r) });

test('an app goes on from the last meta.seq, and compares its copy both ways', async () => {
  const mine = [post(me, 'a', 1), post(me, 'b', 2), post(me, 'c', 3)];
  const s = relay(mine[0]!, mine[1]!);
  const all = [me.issue(0), follow, ...mine];
  const [since] = guide<Query>('query', '### When the app opens', { '1797271800000000': '0' });
  const read = s.answer(since!);
  assert.deepEqual(ids(read), ids(all.slice(0, 4)));
  const last = read[2]!.meta!.seq as number;
  const [later] = guide<Query>('query', '### When the app opens', { '1797271800000000': String(last) });
  assert.deepEqual(ids(s.answer(later!)), [mine[1]!.id]);

  const [compare] = guide<CountQuery & { split: number }>('count-query', '### Compare now and then');
  const scope = { where: compare!.where };
  const source = { split: (q: CountQuery & { split: number }) => s.split(q), page: (q: Query, after?: string) => s.page(q, { after }) };
  assert.equal(s.split({ ...compare!, split: 2 }).ranges[1]!.fingerprint, fingerprint(s.query({ ...scope, sort: { updated: 1 } }).slice(2).map(entry)));
  // The app lacks its second post, and the relay the third.
  const held = all.filter((r) => r !== mine[1]);
  assert.deepEqual(await findMissing(source, held.map(entry), scope), [mine[1]!.id]);
  assert.deepEqual(held.filter((r) => !ids(s.query({ ...scope, limit: 100 })).includes(r.id)), [mine[2]]);
});

test('a relay copies another whole, each key before what it signed', () => {
  const s = relay(post(ivy, 'a', 1), post(me, 'b', 2));
  const [q] = guide<Query>('query', '### Starting from nothing');
  const copy = storeWith(NOW, []);
  for (const { meta: _, ...r } of s.answer(q!)) assert.deepEqual(copy.publish(r as unknown as AnkhRecord), { ok: true });
  assert.deepEqual(copy.split({ where: {}, split: 2 }), s.split({ where: {}, split: 2 }));
});

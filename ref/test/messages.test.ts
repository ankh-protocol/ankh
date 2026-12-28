// docs/messages.md: the guide's own queries, run against a store, find the
// wraps, keys and room records it says they do, for whom it says.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { keySlot } from '../src/algs.ts';
import { ENCRYPTION_KEY_KIND, kindOf, kinds, MESSAGE_KIND, ROOM_KIND, STANDARD_DEFINITIONS } from '../src/kinds.ts';
import type { Query } from '../src/query.ts';
import { checkRoom, createRoomRecord, createRoomSecret, isDirect, openRoomRecord, roomLocator } from '../src/rooms.ts';
import { createWrap } from '../src/sealed.ts';
import type { AnkhRecord } from '../src/record.ts';
import { kem, makeIdentity, record, storeWith, T0, at, type TestIdentity } from './helpers.ts';

const heidi = makeIdentity('heidi');
const ivy = makeIdentity('ivy');
const eve = makeIdentity('eve');
const NOW = T0 + 1_000_000;
const lookup = kinds();

const GUIDE = readFileSync(new URL('../../docs/messages.md', import.meta.url), 'utf8');
/** The guide's blocks of a sort under a heading, with the identities, kinds and locators they stand for. */
function guide<T>(sort: string, heading: string, me: TestIdentity, locators: string[] = ['', '']): T[] {
  const from = GUIDE.indexOf(heading + '\n');
  assert.ok(from >= 0, heading);
  const end = GUIDE.slice(from + heading.length).search(/\n## /);
  const section = GUIDE.slice(from, end < 0 ? undefined : from + heading.length + end);
  return [...section.matchAll(/```json ([\w.-]+)\n([\s\S]*?)```/g)].filter((m) => m[1] === sort).map((m) => {
    const json = m[2]!
      .replace(/did:key:uoCQVf6g…tppw/g, heidi.identity)
      .replace(/did:key:uoCQ1CJy…dKsw/g, ivy.identity)
      .replace('Zk1x…', locators[0]!)
      .replace('p0Qa…', locators[1]!)
      .replace(/<([a-z-]+)>/g, (_, n: string) => (n === 'me' ? me.identity : n === 'encryption-key' ? ENCRYPTION_KEY_KIND : kindOf(STANDARD_DEFINITIONS[n]!)));
    return JSON.parse(json) as T;
  });
}

const room = (by: TestIdentity, other: TestIdentity, ms = 1) =>
  record(by, { kind: ROOM_KIND, slot: other.identity, at: ms, body: { secret: createRoomSecret(), members: [by.identity, other.identity], relays: ['https://relay.example.com'] } });
const locatorOf = (r: AnkhRecord) => roomLocator(r.body.secret as string);
const say = (by: TestIdentity, r: AnkhRecord, content: string, ms: number) =>
  createRoomRecord(record(by, { kind: MESSAGE_KIND, slot: `s${ms}`, at: ms, body: { locator: locatorOf(r), content } }), r);

test('the guide finds wraps of rooms to the reader, for them alone, and goes on from the last', () => {
  const s = storeWith(NOW, [heidi, ivy, eve]);
  const wraps = [heidi, ivy].map((who) => createWrap(room(heidi, ivy), who.identity, kem(`messages/${who.name}`).key, at(0)));
  for (const w of wraps) assert.deepEqual(s.publish(w, eve.identity), { ok: true });
  const [q] = guide<Query>('query', '## 2. Find the conversations', ivy);
  const found = s.answer(q!, undefined, ivy.identity);
  assert.deepEqual(found.map((w) => w.id), [wraps[1]!.id]);
  assert.deepEqual(s.query(q!, undefined, eve.identity), []);

  const last = found[0]!.meta!.seq as number;
  const later = { ...q!, where: { ...q!.where, 'meta.seq': { $gt: last } } } as Query;
  assert.deepEqual(s.query(later, undefined, ivy.identity), []);
  // One that says it's older than the last is still found.
  const next = createWrap(room(eve, ivy), ivy.identity, kem('messages/ivy').key, at(-100_000));
  assert.deepEqual(s.publish(next, heidi.identity), { ok: true });
  assert.deepEqual(s.query(later, undefined, ivy.identity).map((w) => w.id), [next.id]);
});

test('the guide reads several rooms at once, or the latest of one, as nobody', () => {
  const s = storeWith(NOW, [heidi, ivy, eve]);
  const [one, two, other] = [room(heidi, ivy), room(eve, heidi), room(eve, ivy)] as const;
  for (const r of [one, two, other]) {
    checkRoom(r);
    assert.ok(isDirect(r));
  }
  const said = [say(heidi, one, 'Lunch?', 10), say(eve, two, 'Hi', 20), say(ivy, one, 'Yes!', 30), say(eve, other, 'Psst', 40)];
  for (const e of said) assert.deepEqual(s.publish(e, eve.identity), { ok: true });
  const [all, latest] = guide<Query>('query', '## 3. Read the messages', heidi, [locatorOf(one), locatorOf(two)]);
  assert.deepEqual(s.query(all!).map((e) => e.id), said.slice(0, 3).map((e) => e.id));
  assert.deepEqual(s.query(latest!).map((e) => openRoomRecord(e, one, lookup).body.content), ['Yes!', 'Lunch?']);
  const [, push] = guide<Record<string, Query>>('push-queries', '## 6. Notify', heidi, [locatorOf(one), locatorOf(two)]);
  const live = s.live(push!.rooms!);
  assert.deepEqual(said.map((e) => live.matches(e)), [true, true, true, false]);
});

test('the guide finds the latest encryption key of whom to write to, revoked or not', () => {
  const s = storeWith(NOW, [heidi, ivy]);
  const keyRecord = (label: string, ms: number, more = {}) => {
    const publicKey = kem(label).key;
    return record(ivy, { signer: ivy.root, kind: ENCRYPTION_KEY_KIND, slot: keySlot(ivy.identity, publicKey), at: ms, body: { publicKey, ...more } });
  };
  const [old, latest] = [keyRecord('messages/ivy', 1), keyRecord('messages/ivy/2', 2, { revoked: 'compromised' })];
  for (const k of [latest, old]) assert.deepEqual(s.publish(k, ivy.identity), { ok: true });
  const [q] = guide<Query>('query', '## 4. Start a conversation', heidi);
  assert.deepEqual(s.query(q!).map((k) => k.id), [latest.id]);
});

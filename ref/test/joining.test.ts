// kinds/join-request.md, kinds/invitation.md, kinds/tip.md and kinds/list-item.md:
// the pages' own queries and the limited key's `allow`, run against a store.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatAddress, formatLink, parseLink } from '../src/address.ts';
import {
  DELETION_KIND,
  INVITATION_KIND,
  JOIN_REQUEST_KIND,
  kindOf,
  LIST_ITEM_DEFINITION,
  LIST_ITEM_KIND,
  LIST_KIND,
  MEMBER_KIND,
  ALL_DEFINITIONS,
  SPACE_KIND,
  slotFrom,
  TIP_KIND,
  TIP_RECEIPT_KIND,
  type Definition,
} from '../src/kinds.ts';
import { matchesRecord, type Filter, type Query } from '../src/query.ts';
import { uriOf, type AnkhRecord, type Body } from '../src/record.ts';
import { K, makeIdentity, record, storeWith, subjectSlot, T0, text } from './helpers.ts';

const club = makeIdentity('joining/club');
const mod = makeIdentity('joining/mod');
const ana = makeIdentity('joining/ana');
const ben = makeIdentity('joining/ben');
const everyone = [club, mod, ana, ben];
const SLOT = '01m98r3w0f9y2q8m5d1h6t4bzk';
const SPACE = formatAddress(club.identity, SPACE_KIND, SLOT);
const CODE = 'Uv3xK9aQ0wZr7TnB2cLs1g';

/** A page's blocks of a sort, with the identities and kinds they stand for. */
function blocks<T>(page: string, sort: string, people: Record<string, string>): T[] {
  const file = readFileSync(new URL(`../../kinds/${page}.md`, import.meta.url), 'utf8');
  return [...file.matchAll(/```json ([\w.-]+)\n([\s\S]*?)```/g)].filter((m) => m[1] === sort).map((m) => {
    let json = m[2]!.replace(/<([a-z-]+)>/g, (_, n: string) => people[n] ?? kindOf(ALL_DEFINITIONS[n]!));
    for (const [name, did] of Object.entries(people)) json = json.replaceAll(name, did);
    return JSON.parse(json) as T;
  });
}

const inClub = (who: typeof club, kind: string, slot: string | undefined, at: number, body: Body, more = {}) => record(who, { kind, slot, space: SPACE, at, body, ...more });

function clubStore() {
  const s = storeWith(T0 + 1_000_000, everyone);
  const first = [inClub(club, SPACE_KIND, SLOT, 0, { relays: ['https://relay.example.com'] }), inClub(club, MEMBER_KIND, mod.identity, 0, { role: 'moderator' })];
  for (const e of first) assert.deepEqual(s.publish(e, club.identity), { ok: true });
  return s;
}

test('someone joins a space with an invitation\'s link: asks, is let in by the owner\'s side, and finds out (kinds/join-request.md)', () => {
  const s = clubStore();
  const invitation = inClub(mod, INVITATION_KIND, 't6nqw3zkcy5hd', 1, { to: club.identity, code: CODE, role: 'writer', once: true });
  assert.deepEqual(s.publish(invitation, mod.identity), { ok: true });

  const opened = parseLink(formatLink(SPACE, ['https://relay.example.com'], { invite: CODE }))!;
  assert.deepEqual(opened, { uri: SPACE, relays: ['https://relay.example.com'], parameters: { invite: CODE } });
  const [asked] = blocks<Query>('join-request', 'query', { me: ana.identity, 'did:key:uoCQQb8w…k2lQ': club.identity });
  assert.deepEqual(s.query(asked!, undefined, ana.identity), [], 'not in yet');

  const request = record(ana, { kind: JOIN_REQUEST_KIND, at: 2, expires: 86_400_000, body: { to: club.identity, subject: opened.uri, code: opened.parameters.invite! } });
  assert.deepEqual(s.publish(request, ana.identity), { ok: true }, 'outside the space, by someone with no role in it');
  const requests = { where: { kind: JOIN_REQUEST_KIND, 'body.subject': SPACE } };
  assert.deepEqual(s.query(requests, undefined, club.identity).map((e) => e.id), [request.id]);
  for (const other of [mod, ben]) assert.deepEqual(s.query(requests, undefined, other.identity), [], 'nobody else reads it');

  // The owner finds the invitation by its code, and other members don't.
  const byCode = { where: { kind: INVITATION_KIND, space: SPACE, 'body.code': CODE } };
  assert.deepEqual(s.query(byCode, undefined, club.identity).map((e) => e.id), [invitation.id]);
  const membership = inClub(club, MEMBER_KIND, ana.identity, 3, { role: 'writer' });
  const used = record(club, { kind: DELETION_KIND, space: SPACE, at: 4, body: { addresses: [uriOf(invitation)] } });
  const answered = record(club, { kind: DELETION_KIND, at: 5, body: { ids: [request.id] } });
  for (const e of [membership, used, answered]) assert.deepEqual(s.publish(e, club.identity), { ok: true });
  assert.deepEqual(s.query(byCode, undefined, ana.identity), []);
  assert.deepEqual(s.query(byCode, undefined, club.identity), [], 'it was good for one');
  assert.equal(s.get(request.id), undefined, 'whom a request is to may delete it');
  assert.deepEqual(s.query(asked!, undefined, ana.identity).map((e) => e.id), [membership.id]);
  assert.deepEqual(s.publish(inClub(ana, K.post, 'hello', 6, text('Hello.')), ana.identity), { ok: true });
});

test('the key of a program that lets people in does that, and can\'t change the space, delete it or write in it (kinds/join-request.md)', () => {
  const [allow] = blocks<Filter[]>('join-request', 'key.body.allow', { 'did:key:uoCQQb8w…k2lQ': club.identity });
  const allowed = (e: AnkhRecord, d: Definition) => allow!.some((f) => matchesRecord(e, f, d));
  const is = (name: string) => ALL_DEFINITIONS[name]!;
  assert.equal(allowed(inClub(club, MEMBER_KIND, ana.identity, 1, { role: 'writer' }), is('member')), true);
  const del = (body: Body, space: string | undefined = SPACE) => allowed(record(club, { kind: DELETION_KIND, space, body }), is('deletion'));
  assert.equal(del({ addresses: [formatAddress(mod.identity, INVITATION_KIND, 'x', SPACE)] }), true);
  assert.equal(del({ addresses: [SPACE] }), false, 'the space');
  assert.equal(del({ identities: [club.identity] }), false, 'the space, by naming its owner');
  assert.equal(allowed(record(club, { kind: DELETION_KIND, body: { addresses: [formatAddress(club.identity, K.post, 'x')] } }), is('deletion')), false, 'outside the space');
  assert.equal(allowed(inClub(club, SPACE_KIND, SLOT, 1, { relays: ['https://evil.example'] }), is('space')), false);
  assert.equal(allowed(inClub(club, K.post, 'x', 1, text('hi')), is('post')), false);
});

test('confirmed tips are those whose recipient has a receipt for them, the largest first (kinds/tip.md)', () => {
  const s = storeWith(T0 + 1_000_000, everyone);
  const [confirmed] = blocks<Query>('tip', 'query', { them: ana.identity, 'did:key:uoCQ1CJy…dKsw': ana.identity });
  const article = (confirmed!.where as Record<string, string>)['body.subject']!;
  const tip = (at: number, amount: number) => record(ben, { kind: TIP_KIND, at, body: { subject: article, recipient: ana.identity, amount, currency: 'msat', method: 'lightning' } });
  const receipt = (who: typeof ana, of: AnkhRecord, at: number) => record(who, { kind: TIP_RECEIPT_KIND, slot: subjectSlot(uriOf(of)), at, body: { subject: uriOf(of) } });
  const [small, large, claimed] = [tip(1, 1_000), tip(2, 9_000), tip(3, 50_000)];
  for (const e of [small, large, claimed, receipt(ana, small, 4), receipt(ana, large, 5), receipt(ben, claimed, 6)]) assert.deepEqual(s.publish(e, e.author), { ok: true });
  assert.deepEqual(s.query(confirmed!).map((e) => e.id), [large.id, small.id], 'not the one that only its author confirms');
});

test('a feed of the people on a list, with only what its author put there (kinds/list-item.md)', () => {
  const s = storeWith(T0 + 1_000_000, everyone);
  const [feed] = blocks<Query>('list-item', 'query', { them: club.identity, 'did:key:uoCQVf6g…tppw': club.identity });
  const list = formatAddress(club.identity, LIST_KIND, 'cryptographers');
  const item = (by: typeof ana, who: typeof ana, at: number) => {
    const body = { list, subject: who.identity };
    return record(by, { kind: LIST_ITEM_KIND, slot: slotFrom(LIST_ITEM_DEFINITION, { author: by.identity, body })!, at, body });
  };
  const posts = [ana, ben].map((who, i) => record(who, { kind: K.post, slot: 'p', at: i, body: text('hi') }));
  const on = item(club, ana, 3);
  for (const e of [...posts, on, item(ben, ben, 4)]) assert.deepEqual(s.publish(e, e.author), { ok: true });
  assert.deepEqual(s.query(feed!).map((e) => e.id), [posts[0]!.id]);
  assert.deepEqual(s.publish(record(club, { kind: DELETION_KIND, at: 5, body: { addresses: [uriOf(on)] } })), { ok: true });
  assert.deepEqual(s.query(feed!), []);
});

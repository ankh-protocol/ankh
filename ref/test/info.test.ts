// 10 §1: a relay's information document, its rules for records, and its limits.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { byteLength, isObject } from '../src/codec.ts';
import { publishResponse } from '../src/http.ts';
import { DEFAULT_RULES, isForFilesAlone, LIMIT_FLOORS, MAX_RECORD_BYTES, readInfo, ruleFor } from '../src/info.ts';
import { DELETION_KIND, HOMES_KIND, SIGNING_KEY_KIND, kindOf, type Definition } from '../src/kinds.ts';
import { publishRequest } from '../src/publish.ts';
import { checkQuery, DEFAULT_LIMITS } from '../src/query.ts';
import type { AnkhRecord } from '../src/record.ts';
import type { PutResult } from '../src/store.ts';
import { K, makeIdentity, record, storeWith, T0, testKinds, text } from './helpers.ts';

const ann = makeIdentity('info/ann');
const ben = makeIdentity('info/ben');
const NOW = T0 + 1_000_000;
const DAY = 24 * 60 * 60 * 1000;
const code = (r: PutResult) => (r.ok ? 'ok' : r.code);
const SPEC = readFileSync(new URL('../../spec/10-policy.md', import.meta.url), 'utf8');

test('a document with only a path is a relay that takes everything, with the limits at their floors', () => {
  const info = readInfo({ path: '' });
  assert.deepEqual(info.limits, LIMIT_FLOORS);
  assert.deepEqual(info.publish, DEFAULT_RULES);
  assert.deepEqual(info.auth, {});
  for (const e of [record(ann, { body: text('hi') }), ann.issue(0)]) assert.ok(ruleFor(info.publish, e, testKinds(e.kind)!), e.kind);
  // A rule with something this version doesn't know may be the one a record goes by, so no later one is taken for it (10 §1.1).
  const e = ann.issue(0);
  const rules = [{ where: { kind: 'x', $unheardOf: 1 } }, { where: { $unheardOf: 1 } }, { where: {} }];
  assert.equal(ruleFor(rules, e, testKinds(e.kind)!), undefined);
  assert.equal(ruleFor([rules[0]!, rules[2]!], e, testKinds(e.kind)!), rules[2]);
});

test('what a document doesn\'t define is ignored, at any depth; what it defines has its type, and limits their floors', () => {
  assert.doesNotThrow(() => readInfo({ path: '/ankh', motd: 'hi', limits: { maxWishes: 3 }, auth: { mood: 1 }, publish: [{ where: {}, tea: true }], accept: { signing: ['x'], hue: 1 }, 'https://example.com/push': { maxTargets: 5 } }));
  const bad: unknown[] = [
    null, [], { limits: [] }, { limits: { maxLimit: 99 } }, { limits: { maxQueryValues: 1e3 + 0.5 } },
    { auth: { read: 'yes' } }, { auth: { restricted: [ann.identity] } }, { auth: { work: { hashwx: -1 } } }, { auth: { work: 8 } }, { auth: { work: {} } }, { auth: { work: { 'no name': 8 } } },
    { publish: {} }, { publish: [{}] }, { publish: [{ where: { 'author.x': 1 } }] }, { publish: [{ where: { $eq: 'x' } }] },
    { publish: [{ where: {}, restricted: 'yes' }] }, { publish: [{ where: {}, keep: 0 }] }, { publish: [{ where: {}, history: 'always' }] }, { accept: [] }, { accept: { signing: 'x' } }, { nostr: true }, { nostr: 'wss://relay.example.com' },
    { meta: [] }, { meta: { hot: 'integer' } }, { meta: { hot: { type: 'float' } } }, { meta: { hot: { type: 'integer', sort: -1 } } }, { meta: { pinned: { type: 'boolean', sort: true } } },
  ];
  for (const x of bad) assert.throws(() => readInfo(isObject(x) ? { path: '', ...x } : x), { code: 'invalid' }, JSON.stringify(x));
});

test('whom a relay follows for its users is found by subqueries, whose author is each of them (13 §4.1)', () => {
  const by = [{ $from: { kind: K.follow }, $select: 'body.subject' }];
  const follows = (x: unknown) => () => readInfo({ path: '', follows: x });
  for (const good of [{ by }, { by, max: 1, keep: 30, restricted: true }, { by: [...by, ...by], keep: 'forever', soon: 1 }]) assert.deepEqual(follows(good)().follows, good);
  const $from = { kind: K.follow };
  for (const bad of [
    true, {}, { by: [] }, { by: by[0] }, { by: [{ $from }] }, { by: [{ $select: 'body.subject' }] }, { by: [{ ...by[0], more: 1 }] },
    { by: [{ $from: { ...$from, author: ann.identity }, $select: 'body.subject' }] }, { by: [{ $from: { kind: {} }, $select: 'body.subject' }] },
    { by, max: 0 }, { by, keep: 0 }, { by, keep: 'always' }, { by, restricted: 1 },
  ])
    assert.throws(follows(bad), /invalid:/, JSON.stringify(bad));
});

test('a path is empty, or of segments that no URL resolves, so what\'s after it stays at the relay\'s host (07 §1.2)', () => {
  for (const path of ['', '/ankh', '/a/b-c_d.e~f', '/.x', '/...']) assert.equal(readInfo({ path }).path, path);
  for (const path of [undefined, null, '/', '/ankh/', 'ankh', '//evil.example', '.evil.example', '@evil.example', ':8443', '/..', '/a/../b', '/.', '/a b', '/%2e', '/a?b', '/a#b', '/a\\b', 'https://evil.example', '/a\n']) assert.throws(() => readInfo({ path }), { code: 'invalid' }, String(path));
});

test('the spec\'s example is a document, and its table has these limits and floors (10 §1, §1.2)', () => {
  const example = /^## 1\. Relay information[\s\S]*?```json info\n([\s\S]*?)```/m.exec(SPEC)![1]!;
  const info = readInfo(JSON.parse(example));
  assert.ok(info.publish.length >= 3);
  assert.equal(info.meta!.hot!.sort, true);
  const table = SPEC.slice(SPEC.indexOf('### 1.2'), SPEC.indexOf('## 2. '));
  const floors = Object.fromEntries([...table.matchAll(/^\| `(\w+)` \| .* \| ([\d,]+) \|$/gm)].map((m) => [m[1], Number(m[2]!.replaceAll(',', ''))]));
  assert.deepEqual(floors, { ...LIMIT_FLOORS });
  for (const [name, n] of Object.entries(DEFAULT_LIMITS)) assert.equal(n, LIMIT_FLOORS[name as keyof typeof LIMIT_FLOORS], name);
});

test('a record goes by the first rule that matches it, and is refused if none does', () => {
  const s = storeWith(NOW, [], { rules: [
    { where: { kind: SIGNING_KEY_KIND } },
    { where: { kind: K.statement, 'body.topics': 'art' }, maxBytes: 2_000 },
    { where: { kind: K.statement }, authors: [ann.identity] },
  ] });
  for (const p of [ann, ben]) assert.equal(code(s.publish(p.issue(0))), 'ok');
  assert.equal(code(s.publish(record(ben, { at: 1, body: text('mine', { topics: ['art'] }) }))), 'ok', 'the first, which lets in anyone');
  assert.equal(code(s.publish(record(ann, { at: 2, body: text('long '.repeat(500), { topics: ['art'] }) }))), 'too-large', 'and only the first, though the next would take it');
  assert.equal(code(s.publish(record(ann, { at: 3, body: text('long '.repeat(500)) }))), 'ok');
  assert.equal(code(s.publish(record(ben, { at: 4, body: text('hi') }))), 'restricted');
  const essay = record(ann, { slot: 'a', at: 5 });
  const refused = s.publish(essay);
  assert.deepEqual(publishResponse(essay.id, refused), { status: 403, body: { error: { code: 'refused', message: 'none of this relay\'s rules takes this record' } } });
});

test('a record is at most 65,536 bytes, unless its rule says more or less, or it is taken whatever the rules say (10 §1.1)', () => {
  const s = storeWith(NOW, [ann], { rules: [{ where: { kind: K.statement, 'body.topics': 'long' }, maxBytes: 100_000 }, { where: { kind: { $in: [SIGNING_KEY_KIND, K.statement] } } }, { where: { kind: DELETION_KIND }, maxBytes: 100 }] });
  const sized = (at: number, bytes: number, topics?: string[]) => {
    const make = (n: number) => record(ann, { at, body: text('x'.repeat(n), topics ? { topics } : {}) });
    return make(1_000 + bytes - byteLength(make(1_000)));
  };
  assert.equal(code(s.publish(sized(1, MAX_RECORD_BYTES))), 'ok');
  assert.equal(code(s.publish(sized(2, MAX_RECORD_BYTES + 1))), 'too-large');
  assert.equal(code(s.publish(sized(3, 100_000, ['long']))), 'ok');
  assert.equal(code(s.publish(sized(4, 100_001, ['long']))), 'too-large');
  assert.equal(code(s.publish(record(ann, { kind: DELETION_KIND, at: 5, body: { ids: [sized(1, MAX_RECORD_BYTES).id] } }))), 'ok', 'whatever its rule says');
});

test('deletions, and revocations, are taken whatever the rules say, from identities the relay knows', () => {
  const s = storeWith(NOW, [], { rules: [{ where: { kind: SIGNING_KEY_KIND, author: ann.identity } }, { where: { kind: K.statement } }], auth: {} });
  assert.equal(code(s.publish(ann.issue(0))), 'ok');
  const e = record(ann, { at: 1, body: text('hi') });
  assert.equal(code(s.publish(e)), 'ok');
  assert.equal(code(s.publish(record(ann, { kind: DELETION_KIND, at: 2, body: { ids: [e.id] } }))), 'ok');
  assert.equal(s.get(e.id), undefined);
  assert.equal(code(s.publish(ann.issue(0, { at: 3, edits: ann.issue(0), revoked: 'compromised' }))), 'ok');
  assert.equal(code(s.publish(ben.issue(0))), 'refused');
  assert.equal(code(s.publish(ben.issue(0, { at: 3, edits: ben.issue(0), revoked: 'compromised' }))), 'refused', 'it has no key of ben\'s to revoke');
});

test('a relay for files alone stores them, and takes only key records (07 §5.1)', () => {
  const only = [{ where: { kind: SIGNING_KEY_KIND }, restricted: true }, { where: { kind: { $in: [SIGNING_KEY_KIND] } } }];
  assert.ok(isForFilesAlone(readInfo({ path: '', files: {}, publish: only })));
  assert.ok(!isForFilesAlone(readInfo({ path: '', publish: only })), 'it stores none');
  for (const publish of [undefined, [], [...only, { where: {} }], [{ where: { kind: { $in: [SIGNING_KEY_KIND, HOMES_KIND] } } }], [{ where: { kind: { $in: [] } } }]]) {
    assert.ok(!isForFilesAlone(readInfo({ path: '', files: {}, ...(publish ? { publish } : {}) })), JSON.stringify(publish));
  }
});

test('homes are taken whatever the rules say, from identities the relay knows, and kept however old (13 §2)', () => {
  let now = NOW;
  const homes = (who: typeof ann, ms: number, ...relays: string[]) => record(who, { kind: HOMES_KIND, slot: '', at: ms, body: { relays } });
  const s = storeWith(() => now, [], { rules: [{ where: { kind: SIGNING_KEY_KIND, author: ann.identity } }, { where: { kind: K.statement }, keep: 1 }, { where: {}, authors: [], keep: 1 }] });
  assert.equal(code(s.publish(ann.issue(0))), 'ok');
  const mine = homes(ann, 1, 'https://relay.example.com/', 'https://ankh.example.org/');
  assert.equal(code(s.publish(mine)), 'ok');
  assert.equal(code(s.publish(homes(ben, 1, 'https://relay.example.com/'))), 'restricted');
  now += 30 * DAY;
  assert.deepEqual(s.dropOld(), []);
  assert.deepEqual(s.query({ where: { author: ann.identity, kind: HOMES_KIND, slot: '' } }).map((e) => e.id), [mine.id]);
});

test('a definition isn\'t learned with a record the rules refuse', () => {
  const widget: Definition = { name: 'widget', body: { type: 'object', fields: { content: { type: 'string' } } } };
  const s = storeWith(NOW, [ann], { rules: [{ where: { kind: { $in: [SIGNING_KEY_KIND, K.statement] } } }] });
  assert.equal(code(s.receive({ record: record(ann, { kind: kindOf(widget), body: { content: 'x' } }), definitions: [widget] })), 'refused');
  assert.equal(s.definition(kindOf(widget)), undefined);
  assert.equal(code(s.receive(publishRequest(record(ann, { body: text('hi') }), testKinds))), 'ok');
});

test('a relay drops what it has kept as long as its rule says: an address with all its versions, from when the last arrived; never keys or deletions', () => {
  let now = NOW;
  const s = storeWith(() => now, [ann], { rules: [{ where: { kind: K.statement, 'body.topics': 'keep' }, keep: 'forever' }, { where: {}, keep: 30 }] });
  const put = (e: AnkhRecord) => {
    assert.equal(code(s.publish(e, ann.identity)), 'ok');
    return e;
  };
  const old = put(record(ann, { at: 1, body: text('old') }));
  const kept = put(record(ann, { at: 2, body: text('kept', { topics: ['keep'] }) }));
  const deletion = put(record(ann, { kind: DELETION_KIND, at: 3, body: { ids: [record(ann, { at: 9, body: text('gone') }).id] } }));
  const first = put(record(ann, { slot: 'edited', at: 4 }));
  now += 20 * DAY;
  const second = put(record(ann, { slot: 'edited', at: 7, edits: first }));
  assert.deepEqual(s.dropOld(), []);
  now += 11 * DAY;
  assert.deepEqual(s.dropOld(), [old.id]);
  for (const e of [kept, deletion, first, second, ann.issue(0)]) assert.ok(s.get(e.id), e.id);
  now += 20 * DAY;
  assert.deepEqual(new Set(s.dropOld()), new Set([first.id, second.id]));
  assert.deepEqual(s.dropOld(), []);
  // It isn't deleted: anyone may publish it again.
  put(old);
});

test('a query\'s conditions are counted, one for each operator, wherever they are (10 §1.2)', () => {
  const limits = { ...DEFAULT_LIMITS, maxConditions: 5 };
  const check = (q: unknown) => checkQuery(q, limits);
  assert.doesNotThrow(() => check({ where: { kind: 'a', 'body.n': { $gt: 1, $lt: 5 }, $or: [{ author: 'x' }, {}] } }));
  const over = [
    { where: { kind: 'a', 'body.n': { $gt: 1, $lt: 5 }, $or: [{ author: 'x' }, { author: 'y' }] } },
    { where: { kind: 'a', author: { $in: { $from: { kind: 'b', author: 'c', slot: { $exists: true } }, $select: 'slot' } }, $text: 'x' } },
    { where: { kind: 'a' }, include: [{ where: { kind: 'b', slot: '', author: { $in: { $select: 'author' } } } }, { where: { id: { $in: { $select: 'body.quote' } }, key: 'k' } }] },
    { where: { 'body.a': { $elemMatch: { x: 1, y: 1, z: 1, w: 1, v: 1 } } } },
  ];
  for (const q of over) assert.throws(() => check(q), { code: 'unsupported' }, JSON.stringify(q));
  // However deep, it's refused, not run out of stack for.
  let deep: unknown = { $eq: 1 };
  for (let i = 0; i < 100_000; i++) deep = { $not: deep };
  assert.throws(() => check({ where: { 'body.n': deep } }), { code: 'unsupported' });
});

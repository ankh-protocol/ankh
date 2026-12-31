// Publishing (07 §2, §3), versions (04 §1, 07 §2.1), and deleting (04 §4, §5).

import { formatAddress } from '../address.ts';
import { CONTEXT, type Signer } from '../algs.ts';
import { canonical, timestamp } from '../codec.ts';
import { queryTarget } from '../http.ts';
import { AUTH_KIND, DELETION_KIND, ERASURE_KIND, SIGNING_KEY_KIND, type Definition } from '../kinds.ts';
import { createAuth } from '../auth.ts';
import { createNobodyRecord, createRecord, idOf, keySlot, sizeOf, type AnkhRecord, type Body } from '../record.ts';
import { MAX_RECORD_BYTES, ruleFor } from '../info.ts';
import { withWork, workOf } from '../work.ts';
import { queries } from './basics.ts';
import type { Test } from './index.ts';
import { ENTRY, K, ODD, PAGE } from './kinds.ts';
import { DAY, equal, must, pause, refused, Skip, status, wrong, type Person, type Tester } from './tester.ts';

/** A record with something in it changed, and with the id and signature that then go with it. */
function remade(e: AnkhRecord, changes: Record<string, unknown>, by: Signer): AnkhRecord {
  const { sig: _, id: __, work: ___, ...rest } = { ...e, ...changes } as AnkhRecord;
  const id = idOf(rest);
  return { id, ...rest, sig: by.sign(id, CONTEXT.record) } as AnkhRecord;
}

/** A key of Ann's that may sign only entries on chess, and sign in, whose record the relay has. */
export const limitedKey = (t: Tester) =>
  t.once('publishing the record of a limited key', async () => {
    const { ann } = await t.people();
    const allow = { $or: [{ kind: K.entry, 'body.topics': { $all: ['chess'], $only: ['chess', 'go'] } }, { kind: AUTH_KIND, 'body.url': t.url }] };
    const key = t.limited(t.keys.key('limited'), allow);
    await t.taken(t.keyRecord(ann, key, { allow }), {}, 'a limited key');
    return key;
  });

/** One whose time is over. */
const oldKey = (t: Tester) =>
  t.once('publishing the record of a key with an until', async () => {
    const { ann } = await t.people();
    const key = t.keys.key('old');
    const until = t.tick();
    const record = t.keyRecord(ann, key, { until, updated: timestamp(t.start) });
    await t.taken(record, {}, 'a key with an until');
    return { key, record, until };
  });

const outOfTime = (t: Tester) =>
  t.once('trying a key with an until', async () => {
    const { ann } = await t.people();
    const { key, until } = await oldKey(t);
    refused(await t.publish(t.entry(ann, 'made too late', {}, { signer: key })), 'key-expired');
    await t.taken(t.entry(ann, 'made in time', {}, { signer: key, at: until }));
  });

export const publishing: Test[] = [
  ['07 §3.1', 'Takes key records from someone new, without a token', async (t) => {
    await t.people();
  }],
  ['07 §3', 'Says key-missing of a key it doesn’t know, and which', async (t) => {
    await t.people();
    const who = t.stranger();
    const e = t.entry(who, 'by nobody it knows');
    const a = refused(await t.publish(e), 'key-missing');
    equal((a.json!.error as { key?: string }).key, e.key, `${a.line}: key in the error`);
  }],
  ['07 §2', 'Takes a record: 201, its id, and a Location that finds it', async (t) => {
    const { ann } = await t.people();
    const e = t.entry(ann, 'hello');
    const a = await t.taken(e);
    const target = queryTarget('/query', { versions: 'all', where: { id: e.id } });
    equal(a.headers.get('location'), t.base + target, `${a.line}: Location`);
    const { records } = await t.pages({ versions: 'all', where: { id: e.id } });
    equal(records[0] && withoutWork(records[0]), withoutWork(e), 'The record at its Location');
  }],
  ['07 §2', 'Says that it has a record already: 200, and duplicate', async (t) => {
    const { ann } = await t.people();
    const e = t.entry(ann, 'sent twice');
    await t.taken(e);
    const a = status(await t.publish(e), 200);
    equal(a.json, { id: e.id, duplicate: true }, `${a.line}: the answer`);
  }],
  ['07 §2', 'Refuses a request without the definition of the record’s kind, though it has it; or with another, or anything else', async (t) => {
    const { ann } = await t.people();
    await t.taken(t.entry(ann, 'so that the relay knows the kind'));
    const e = t.entry(ann, 'without its definition');
    for (const definition of [null, PAGE, [ENTRY], K.entry]) refused(await t.publish(e, { definition }), 'invalid');
    for (const json of [e, { record: e, definition: ENTRY, extra: 1 }, { record: e }, { definition: ENTRY }, [], null]) refused(await t.call('POST', '/records', { json }), 'invalid');
  }],
  ['03 §8.2', 'Refuses a definition that isn’t valid', async (t) => {
    const { ann } = await t.people();
    const bad: Record<string, unknown>[] = [
      { ...ENTRY, name: 'Not A Name' },
      { ...ENTRY, unheardOf: true },
      { ...ENTRY, expires: 'optional' },
      { name: 'relay-test-bad', body: { type: 'string' } },
      { name: 'relay-test-bad', body: { type: 'object', fields: { content: { type: 'words' } } } },
    ];
    for (const d of bad) refused(await t.publish(t.record(ann, kindOfAny(d), { content: 'of a bad kind' }), { definition: d }), 'invalid');
  }],
  ['02 §8', 'Refuses a record whose id or signature is wrong, or that was changed', async (t) => {
    const { ann, ben } = await t.people();
    const e = t.entry(ann, 'as it was signed');
    const other = t.entry(ann, 'another');
    for (const bad of [
      { ...e, sig: other.sig },
      { ...e, id: other.id },
      { ...e, body: { content: 'as it was changed' } },
      { ...e, published: other.published },
      // Signed by a key that isn't its author's.
      remade(e, {}, ben.key),
    ]) refused(await t.publish(bad as AnkhRecord), 'invalid');
  }],
  ['03 §8.1', 'Refuses a record that doesn’t follow its kind', async (t) => {
    const { ann } = await t.people();
    const e = t.entry(ann, 'x');
    for (const changes of [
      { body: {} },
      { body: { content: 1 } },
      { body: { content: 'x', unheardOf: 'y' } },
      { body: { content: 'x', topics: ['twice', 'twice'] } },
      { body: { content: 'x'.repeat(2_001) } },
      { body: { content: 'x', subject: 'HTTPS://Example.com:443/' } },
      { slot: 'x', updated: e.published },
      { expires: e.published },
      { published: '2026-01-01T00:00:00Z' },
    ]) refused(await t.publish(remade(e, changes, ann.key), { definition: ENTRY }), 'invalid');
  }],
  ['02 §2.13', 'Says unsupported of what a later version may have added: a member, a DID method; and invalid of meta', async (t) => {
    const { ann } = await t.people();
    const e = t.entry(ann, 'from later');
    refused(await t.publish(remade(e, { novelty: 'x' }, ann.key), { definition: ENTRY }), 'unsupported');
    refused(await t.publish(remade(e, { author: 'did:web:example.com' }, ann.key), { definition: ENTRY }), 'unsupported');
    refused(await t.publish({ ...e, meta: { seq: 1 } } as AnkhRecord, { definition: ENTRY }), 'invalid');
  }],
  ['07 §2', 'Refuses a record dated over 10 minutes ahead as future', async (t) => {
    const { ann } = await t.people();
    const at = timestamp(t.now() + 900_000);
    refused(await t.publish(t.entry(ann, 'from the future', {}, { at, expires: timestamp(t.now() + DAY) })), 'future');
  }],
  ['03 §3.9', 'Refuses a kind that’s only for use elsewhere, such as auth', async (t) => {
    const { ann } = await t.people();
    refused(await t.publish(createAuth({ author: ann.identity, signer: ann.key, url: 'https://example.com/', now: t.now() })), 'invalid');
  }],
  ['01 §5', 'Refuses a key record that its author’s root didn’t sign', async (t) => {
    const { ann, ben } = await t.people();
    const key = t.keys.key('forged').key;
    const slot = keySlot(ann.identity, key);
    const e = remade(ann.record, { slot, body: { publicKey: key } }, ben.key);
    refused(await t.publish(e), 'invalid');
  }],
  ['01 §4.1', 'Takes from a limited key what it may sign, and nothing else', async (t) => {
    const { ann } = await t.people();
    const key = await limitedKey(t);
    await t.taken(t.entry(ann, 'on chess', { topics: ['chess', 'go'] }, { signer: key }));
    for (const topics of [['go'], ['chess', 'checkers']]) refused(await t.publish(t.entry(ann, 'on something else', { topics }, { signer: key })), 'invalid');
  }],
  ['03 §5.17', 'Says unsupported of what a key limited by an operator it doesn’t know signs, if that decides it', async (t) => {
    const { ann } = await t.people();
    const allow = { $or: [{ kind: K.entry, 'body.topics': 'chess' }, { kind: K.entry, 'body.topics': { $unheardOf: 'go' } }] };
    const key = t.limited(t.keys.key('limited by what is to come'), allow);
    await t.taken(t.keyRecord(ann, key, { allow }), {}, 'a key limited by an operator that nobody knows');
    await t.taken(t.entry(ann, 'on chess', { topics: ['chess'] }, { signer: key }));
    refused(await t.publish(t.entry(ann, 'on go', { topics: ['go'] }, { signer: key })), 'unsupported');
    refused(await t.publish(t.record(ann, K.follow, {}, { slot: ann.identity, signer: key })), 'invalid');
  }],
  ['01 §8', 'Takes nothing made after a key’s until, and what was made before it', async (t) => {
    await outOfTime(t);
  }],
  ['01 §7', 'Takes nothing from a compromised key, and doesn’t let a later version bring it back', async (t) => {
    const { ann } = await t.people();
    const { key, record, until } = await oldKey(t);
    // What it may sign is tried first, as after this it's nothing.
    await outOfTime(t).catch(() => {});
    const revoked = t.keyRecord(ann, key, { published: record.published, until, revoked: 'compromised' });
    await t.taken(revoked, {}, 'the key, revoked');
    const e = () => t.entry(ann, 'by a stolen key', {}, { signer: key, at: until });
    refused(await t.publish(e()), 'key-revoked');
    const back = t.keyRecord(ann, key, { published: record.published });
    const a = await t.taken(back, {}, 'the key, as if it weren’t revoked');
    equal(a.json!.current, revoked.id, `${a.line}: current, which is still the version that revokes it,`);
    refused(await t.publish(e()), 'key-revoked');
  }],
  ['07 §3', 'Gives key records by their slots, whoever’s they are', async (t) => {
    queries(t);
    const { ann, ben } = await t.people();
    const found = await t.ids({ kind: SIGNING_KEY_KIND, slot: { $in: [ann.record.slot!, ben.record.slot!].sort() } });
    equal(found.sort(), [ann.record.id, ben.record.id].sort(), 'What the slots of two keys find');
  }],
  ['07 §2', 'Takes records by nobody, from whoever says who they are', async (t) => {
    const { ann, ben } = await t.people();
    const e = nobodys(t, ben);
    const a = await t.taken(e, { as: ann }, 'a record by nobody');
    must(a.json!.current === undefined, `${a.line}: it has no versions, but the answer has current.`);
    must((await t.ids({ kind: K.drop, 'body.to': ben.identity })).includes(e.id), 'The relay took a record by nobody, and doesn’t find it.');
  }],
  ['07 §2', 'Asks who sends a record by nobody', async (t) => {
    const { ben } = await t.people();
    const a = refused(await t.publish(nobodys(t, ben)), 'auth-required');
    must(/^ankh\b/i.test(a.headers.get('www-authenticate') ?? ''), `${a.line}: no WWW-Authenticate: Ankh.`);
  }, 'should'],
  ['08 §13', 'Takes a kind with an index mode it doesn’t know, and says that it skips it', async (t) => {
    const { ann } = await t.people();
    if (t.info!.accept?.indexModes?.includes('zigzag')) throw new Skip('It knows the mode that was made up for this.');
    const a = await t.taken(t.record(ann, K.odd, { title: 'oddly indexed' }), { definition: ODD });
    equal(a.json!.unindexed, { 'body.title': ['zigzag'] }, `${a.line}: unindexed`);
  }],
  ['10 §1.1', 'Takes records as large as its rule says, and refuses a larger one as too-large', async (t) => {
    const { ann } = await t.people();
    const sized = (n: number) => t.entry(ann, 'large', { aside: 'x'.repeat(n) });
    const rule = ruleFor(t.info!.publish, sized(1), ENTRY);
    const most = rule?.maxBytes ?? MAX_RECORD_BYTES;
    if (most > 2_000_000) throw new Skip(`Its rule for this kind takes records of ${most} bytes, which is much to send for a test.`);
    const rest = sizeOf(sized(1)) - 1;
    refused(await t.publish(sized(most - rest + 1)), 'too-large');
    await t.taken(sized(most - rest), {}, 'the largest record');
  }],
  ['10 §1.2', 'Refuses a definition over maxDefinitionBytes as too-large', async (t) => {
    const { ann } = await t.people();
    const most = t.info!.limits.maxDefinitionBytes;
    if (most > 1_000_000) throw new Skip(`It takes definitions of ${most} bytes, which is much to send for a test.`);
    const values = Array.from({ length: 64 }, (_, i) => String(i).padEnd(256, 'x'));
    const fields = Object.fromEntries(Array.from({ length: Math.ceil(most / 16_000) }, (_, i) => [`field${i}`, { type: 'string' as const, values }]));
    const d: Definition = { name: 'relay-test-long', body: { type: 'object', fields } };
    refused(await t.publish(t.record(ann, kindOfAny(d as never), {}), { definition: d }), 'too-large');
  }],
  ['02 §7', 'Keeps the most work that a record comes with, and says of it how much', async (t) => {
    const { ann } = await t.people();
    const e = t.entry(ann, 'worked on');
    await t.taken(e);
    const of = async () => {
      const { records } = await t.pages({ where: { id: e.id }, fields: { 'meta.work.hashwx': 1 } });
      return ((records[0]?.meta as { work?: Record<string, number> } | undefined)?.work ?? {}).hashwx;
    };
    const before = await of();
    must(typeof before === 'number', `meta.work.hashwx of a record is ${before}, not a number.`);
    const more = withWork(e, { hashwx: before + 1 });
    status(await t.publish(more), 200);
    equal(await of(), workOf(more, 'hashwx'), 'meta.work.hashwx, once the same record came with more work,');
  }],
  ['02 §7', 'Ignores proofs by algorithms that it doesn’t know, and leaves them out of what it sends', async (t) => {
    const { ann } = await t.people();
    const e = t.entry(ann, 'worked on in some other way');
    const a = await t.publish({ ...withWork(e, { hashwx: 1 }), work: { ...withWork(e, { hashwx: 1 }).work, laterProof: 'x' } });
    if (a.status !== 201) wrong(a, '201');
    const [found] = (await t.pages({ where: { id: e.id } })).records;
    must(found && !('laterProof' in ((found.work as object | undefined) ?? {})), 'It sends a proof by an algorithm made up for this test, which it can’t have checked.');
  }],
];

const kindOfAny = (d: Record<string, unknown>) => idOf(d);
const withoutWork = ({ work: _, ...rest }: Record<string, unknown> | AnkhRecord) => JSON.parse(canonical(rest)) as unknown;
const nobodys = (t: Tester, to: Person) => createNobodyRecord({ kind: K.drop, published: t.tick(), expires: timestamp(t.start + DAY), body: { to: to.identity } });

/** What's at an address now, or nothing. */
const currentAt = async (t: Tester, who: Person, slot: string) => (await t.ids({ author: who.identity, kind: K.page, slot }))[0];

export const versions: Test[] = [
  ['04 §1', 'Has the version updated last as the current one, in whatever order they come', async (t) => {
    const { ann } = await t.people();
    const [v1, v3, v2] = threeVersions(t, ann, 'order');
    await t.taken(v1, {}, 'v1');
    must((await t.taken(v3, {}, 'v3')).json!.current === undefined, 'The answer to the latest version says that another is current.');
    const late = await t.taken(v2, {}, 'v2');
    equal(late.json!.current, v3.id, `${late.line}: current, which is the one that was made later,`);
    equal(await currentAt(t, ann, 'order'), v3.id, 'The current version');
    // Older versions aren't put in its place (08 §4).
    equal(await t.ids({ author: ann.identity, kind: K.page, slot: 'order', 'body.title': 'first' }), [], 'What a version that was replaced finds');
    must((await t.ids({ author: ann.identity, kind: K.page, slot: 'order' }, { versions: 'all' })).includes(v3.id), 'The current version isn’t among all of them.');
  }],
  ['04 §1', 'Of versions made at one time, has the one with the lowest id as current', async (t) => {
    const { ann } = await t.people();
    const at = t.tick();
    const tied = ['one', 'two', 'three'].map((title) => t.record(ann, K.page, { title }, { slot: 'tie', at }));
    for (const e of tied) await t.taken(e);
    equal(await currentAt(t, ann, 'tie'), tied.map((e) => e.id).sort()[0], 'The current version');
  }],
  ['03 §6.1', 'Doesn’t let a ratchet go back', async (t) => {
    const { ann } = await t.people();
    const done = t.record(ann, K.page, { state: 'done' }, { slot: 'ratchet' });
    await t.taken(done, {}, 'done');
    for (const body of [{ state: 'draft' }, { title: 'no state' }] as Body[]) equal((await t.taken(t.record(ann, K.page, body, { slot: 'ratchet', edits: done }), {}, 'a later draft')).json!.current, done.id, 'The current version, after one made later that’s less far along,');
    equal(await currentAt(t, ann, 'ratchet'), done.id, 'The current version');
  }],
  ['07 §2.1', 'With replaces null, takes a record only if nothing is at its address', async (t) => {
    const { ann } = await t.people();
    const [v1, v2] = threeVersions(t, ann, 'null');
    await t.taken(v1, { replaces: null }, 'v1');
    conflicts(await t.publish(v2, { replaces: null }), v1.id);
    equal(await currentAt(t, ann, 'null'), v1.id, 'The current version, after a request that was refused,');
  }],
  ['07 §2.1', 'With replaces an id, takes an edit only of the current version, and otherwise says which that is', async (t) => {
    const { ann } = await t.people();
    const [v1, v3, v2] = threeVersions(t, ann, 'edit');
    await t.taken(v1, {}, 'v1');
    await t.taken(v2, { replaces: v1.id }, 'v2');
    conflicts(await t.publish(v3, { replaces: v1.id }), v2.id);
    await t.taken(v3, { replaces: v2.id }, 'v3');
    // One it has already is a duplicate, so that a request can be sent again.
    equal(status(await t.publish(v3, { replaces: v2.id }), 200).json!.duplicate, true, 'duplicate, for the same request again,');
  }],
  ['07 §2.1', 'Of two edits of one version sent at once, takes one', async (t) => {
    const { ann } = await t.people();
    const v1 = t.record(ann, K.page, { title: 'first' }, { slot: 'race' });
    await t.taken(v1, {}, 'v1');
    const edits = ['phone', 'laptop'].map((title) => t.label(t.record(ann, K.page, { title }, { slot: 'race', edits: v1 }), title));
    const answers = await Promise.all(edits.map((e) => t.publish(e, { replaces: v1.id })));
    const won = answers.findIndex((a) => a.status === 201);
    if (won < 0) wrong(answers[0]!, '201 for one of two');
    conflicts(answers[1 - won]!, edits[won]!.id);
  }],
  ['07 §2.1', 'Refuses replaces with a regular record, or that isn’t an id or null', async (t) => {
    const { ann } = await t.people();
    const e = t.entry(ann, 'regular');
    for (const replaces of [null, e.id]) refused(await t.publish(e, { replaces }), 'invalid');
    refused(await t.publish(t.record(ann, K.page, {}, { slot: 'bad' }), { replaces: 'nonsense' }), 'invalid');
  }],
];

function threeVersions(t: Tester, who: Person, slot: string): [AnkhRecord, AnkhRecord, AnkhRecord] {
  const v1 = t.record(who, K.page, { title: 'first' }, { slot });
  const v2 = t.record(who, K.page, { title: 'second' }, { slot, edits: v1 });
  const v3 = t.record(who, K.page, { title: 'third' }, { slot, edits: v2 });
  t.label(v1, 'v1');
  t.label(v2, 'v2');
  t.label(v3, 'v3');
  return [v1, v3, v2];
}

function conflicts(a: Parameters<typeof refused>[0], current: string): void {
  refused(a, 'conflict');
  equal((a.json!.error as { current?: string }).current, current, `${a.line}: current in the error`);
}

const deletion = (t: Tester, who: Person, body: { ids?: string[]; addresses?: string[] }, at?: string) => t.label(t.record(who, DELETION_KIND, body, { expires: null, at }), 'a deletion');
const addressOf = (who: Person, slot: string) => formatAddress(who.identity, K.page, slot);

/** How long a record has left when it's published, to see that it goes: over a minute, as relays may keep no others (04 §4). */
const LASTS_MS = 65_000;
/** One that's published early, and looked for at the end. */
export const fleeting = (t: Tester) =>
  t.once('publishing a record that expires in a minute', async () => {
    const { ann } = await t.people();
    const until = t.now() + LASTS_MS;
    const e = t.entry(ann, 'gone in a minute', {}, { expires: timestamp(until) });
    const v1 = t.record(ann, K.page, { title: 'before' }, { slot: 'brief' });
    const v2 = t.record(ann, K.page, { title: 'for a minute' }, { slot: 'brief', edits: v1, expires: timestamp(until) });
    for (const x of [e, v1, v2]) await t.taken(x);
    return { e, v1, until };
  });

export const deleting: Test[] = [
  ['04 §5', 'Deletes a record by its id, and doesn’t take it again', async (t) => {
    const { ann } = await t.people();
    await fleeting(t);
    const e = t.entry(ann, 'to be deleted');
    await t.taken(e);
    const d = deletion(t, ann, { ids: [e.id] });
    await t.taken(d);
    equal(await t.ids({ id: e.id }, { versions: 'all' }), [], 'What the id of a deleted record finds');
    refused(await t.publish(e), 'deleted');
    equal(await t.ids({ 'meta.deletes': e.id }), [d.id], 'What was found to have deleted it');
  }],
  ['04 §5', 'Deletes every version at an address, and starts it over with what’s published later', async (t) => {
    const { ann } = await t.people();
    const [v1, v3, v2] = threeVersions(t, ann, 'deleted');
    for (const e of [v1, v2]) await t.taken(e);
    await t.taken(deletion(t, ann, { addresses: [addressOf(ann, 'deleted')] }));
    equal(await t.ids({ author: ann.identity, kind: K.page, slot: 'deleted' }, { versions: 'all' }), [], 'What a deleted address finds');
    // An edit made later is of what was deleted, as it keeps published.
    for (const e of [v1, v3]) refused(await t.publish(e), 'deleted');
    const again = t.record(ann, K.page, { title: 'anew' }, { slot: 'deleted' });
    await t.taken(again);
    equal(await currentAt(t, ann, 'deleted'), again.id, 'The current version, once the address was used again,');
  }],
  ['04 §5', 'Doesn’t let anyone delete what isn’t theirs', async (t) => {
    const { ann, ben } = await t.people();
    const e = t.entry(ann, 'Ann’s own');
    const page = t.record(ann, K.page, { title: 'Ann’s page' }, { slot: 'own' });
    await t.taken(e);
    await t.taken(page);
    await t.taken(deletion(t, ben, { ids: [e.id], addresses: [addressOf(ann, 'own')] }));
    equal(await t.ids({ id: { $in: [e.id, page.id].sort() } }), [page.id, e.id], 'What’s left of what someone else tried to delete');
    // Nor before it's there.
    const next = t.record(ann, K.page, { title: 'Ann’s next page' }, { slot: 'next' });
    await t.taken(deletion(t, ben, { addresses: [addressOf(ann, 'next')] }));
    await t.taken(next, {}, 'a page whose address someone else’s deletion names');
  }],
  ['04 §5', 'Keeps a deletion that comes before what it deletes', async (t) => {
    const { ann } = await t.people();
    const e = t.entry(ann, 'deleted before it came');
    const page = t.record(ann, K.page, { title: 'deleted before it came' }, { slot: 'early' });
    await t.taken(deletion(t, ann, { ids: [e.id], addresses: [addressOf(ann, 'early')] }));
    for (const x of [e, page]) refused(await t.publish(x), 'deleted');
  }, 'should'],
  ['07 §3.1', 'Doesn’t delete key records', async (t) => {
    const { ann } = await t.people();
    await t.taken(deletion(t, ann, { ids: [ann.record.id], addresses: [formatAddress(ann.identity, SIGNING_KEY_KIND, ann.record.slot!)] }));
    equal(await t.ids({ id: ann.record.id }), [ann.record.id], 'What the id of a key record finds, after a deletion that names it,');
  }],
  ['01 §8.1', 'Undoes what it received from a stolen key after since: what it deleted and edited is back, and what it wrote is gone', async (t) => {
    queries(t);
    const { ann } = await t.people();
    const key = t.keys.key('stolen');
    const record = t.keyRecord(ann, key);
    await t.taken(record, {}, 'the key');
    const said = t.entry(ann, 'said before the theft', {}, { signer: key });
    const v1 = t.record(ann, K.page, { title: 'before' }, { slot: 'stolen', signer: key });
    const regretted = t.entry(ann, 'deleted before the theft', {}, { signer: key });
    const own = t.label(t.record(ann, DELETION_KIND, { ids: [regretted.id] }, { expires: null, signer: key }), 'a deletion');
    for (const e of [said, v1, regretted, own]) await t.taken(e);
    const received = async (id: string) => {
      const { records } = await t.pages({ where: { id }, fields: { 'meta.received': 1 } });
      return ((records[0]?.meta as { received?: string } | undefined) ?? {}).received;
    };
    const since = await received(own.id);
    must(since !== undefined, 'It doesn’t say when it received a record, by meta.received.');
    await t.sleep(20);
    const theirs = [
      t.label(t.record(ann, DELETION_KIND, { ids: [said.id] }, { expires: null, signer: key }), 'the thief’s deletion'),
      t.record(ann, K.page, { title: 'after' }, { slot: 'stolen', signer: key, edits: v1 }),
      t.entry(ann, 'by the thief, with an old date', {}, { signer: key, at: timestamp(t.start) }),
    ];
    for (const e of theirs) await t.taken(e);
    await t.taken(t.keyRecord(ann, key, { published: record.published, revoked: 'compromised', since }), {}, 'the key, revoked');
    const all = [said, v1, regretted, own, ...theirs].map((e) => e.id).sort();
    const left = () => t.ids({ id: { $in: all } }).then((ids) => ids.sort());
    const expected = [said.id, v1.id, own.id].sort();
    // It may take its time, but not to take nothing more from the key.
    for (let i = 0; i < 10 && canonical(await left()) !== canonical(expected); i++) await t.sleep(500);
    equal(await left(), expected, 'What’s left of what the key did');
    equal(await currentAt(t, ann, 'stolen'), v1.id, 'The current version of what the thief edited');
    refused(await t.publish(theirs[2]!), 'key-revoked');
  }],
  ['04 §4', 'Refuses a record that has expired', async (t) => {
    const { ann } = await t.people();
    refused(await t.publish(t.entry(ann, 'long gone', {}, { expires: timestamp(t.now() - 60_000) })), 'expired');
  }],
];

/** Last of all, as nothing of theirs is left. It's how the tests clear up, too. */
export const erase = (t: Tester) =>
  t.once('erasing all that the tests published', async () => {
    const { ann, ben } = await t.people();
    await t.taken(erasure(t, ann), {}, 'Ann’s erasure');
    return { ann, ben };
  });

export const erasure = (t: Tester, who: Person) =>
  createRecord({ author: who.identity, signer: who.root, kind: ERASURE_KIND, published: timestamp(t.now()), body: { identity: who.identity } });

export const leaving: Test[] = [
  ['04 §4', 'Gives a record to nobody once it has expired', async (t) => {
    const { e, until } = await fleeting(t);
    if (until > t.now()) await t.sleep(until - t.now() + 1_500);
    equal(await t.ids({ id: e.id }), [], 'What the id of a record that expired a second ago finds');
    refused(await t.publish(e), 'expired');
  }],
  ['04 §4', 'Doesn’t bring back what an expired version replaced', async (t) => {
    const { ann } = await t.people();
    const { v1, until } = await fleeting(t);
    if (until > t.now()) await t.sleep(until - t.now() + 1_500);
    equal(await t.ids({ author: ann.identity, kind: K.page, slot: 'brief' }), [], 'What an address finds whose current version expired');
    refused(await t.publish(v1), 'expired');
  }],
  ['04 §5.1', 'Takes an erasure from the root alone', async (t) => {
    const { ann } = await t.people();
    refused(await t.publish(t.record(ann, ERASURE_KIND, { identity: ann.identity }, { expires: null })), 'invalid');
  }],
  ['04 §5.1', 'Deletes all that someone published once they erase it, and what others wrote that is theirs to delete', async (t) => {
    const { ann, ben } = await t.people();
    const kept = t.entry(ben, 'Ben’s own');
    await t.taken(kept);
    const e = t.entry(ann, 'erased');
    await t.taken(e);
    const drop = nobodys(t, ann);
    await t.taken(drop, { as: ben }, 'a record to Ann, by nobody');
    // Nothing is dated later than this.
    if (t.now() < Date.parse(kept.published)) await pause(50);
    await erase(t);
    const left = (await t.pages({ where: { author: ann.identity }, versions: 'all' })).records.filter((x) => x.kind !== SIGNING_KEY_KIND && x.kind !== ERASURE_KIND);
    equal(left.map((x) => x.id), [], 'What’s left of what someone erased');
    equal(await t.ids({ kind: K.drop, 'body.to': ann.identity }), [], 'What’s left of what others sent them');
    must((await t.ids({ id: kept.id })).length === 1, 'What someone else wrote is gone too.');
    refused(await t.publish(e), 'deleted');
  }],
  ['04 §5.1', 'Keeps the key records of someone who erased all, and takes what they publish later', async (t) => {
    const { ann } = await erase(t);
    must((await t.ids({ kind: SIGNING_KEY_KIND, author: ann.identity })).includes(ann.record.id), 'The key record is gone.');
    const e = t.entry(ann, 'a new start', {}, { at: timestamp(t.now() + 1) });
    await t.taken(e);
    status(await t.publish(deletion(t, ann, { ids: [e.id] }, timestamp(t.now() + 2))), 201);
  }],
];

/** Deletes what's left (04 §5.1), as far as the relay lets it. */
export async function clearUp(t: Tester): Promise<void> {
  const { ben } = await t.people();
  await erase(t).catch(() => {});
  if (t.model.get(ben.record.id)) await t.publish(erasure(t, ben)).catch(() => {});
}

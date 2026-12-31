// Who may do what: tokens (09), readers (08 §12), scheduled records (07 §7),
// registrations for push notifications (13), files (14), and live channels (15).

import { bindRequest, operationKind, RELAY_OPERATIONS } from '../auth.ts';
import { b64u, isObject, rawCid, timestamp, utf8 } from '../codec.ts';
import { SIGNING_KEY_KIND } from '../kinds.ts';
import { channelOf, createChannelSecret } from '../live/keys.ts';
import { encodeJoin, encodeJoined, encodeLeft, encodePassed, encodeSend, readFromRelay, type FromRelay } from '../live/messages.ts';
import { connect } from '../live/socket.ts';
import { publishRequest } from '../publish.ts';
import { createPushTarget, registrationId } from '../push.ts';
import type { AnkhRecord } from '../record.ts';
import { FILE_OPERATIONS, MIN_FILE_LIMIT } from '../uploads.ts';
import { fileHeaders, queries } from './basics.ts';
import type { Test } from './index.ts';
import { K } from './kinds.ts';
import { limitedKey } from './records.ts';
import { DAY, equal, header, jsonBytes, must, random, refused, Skip, status, Stream, type Answer, type Person, type Tester } from './tester.ts';

/** Asks for the scheduled records of someone, the least that needs a token. */
const mine = (t: Tester, auth?: string) => t.call('GET', '/scheduled', { auth });

/** A letter to Ben, which he alone may read, and a query for it. */
const letter = (t: Tester) =>
  t.once('publishing a record with readers', async () => {
    const { ann, ben } = await t.people();
    const e = t.record(ann, K.letter, { to: ben.identity, content: 'for Ben' });
    await t.taken(e, { as: ann }, 'a letter');
    return { ann, ben, e, where: { kind: K.letter, 'body.to': ben.identity } };
  });

const secret = (t: Tester) =>
  t.once('publishing an unlisted record', async () => {
    const { ann } = await t.people();
    const locator = random();
    const e = t.record(ann, K.secret, { locator });
    await t.taken(e, {}, 'an unlisted record');
    return { ann, e, locator };
  });

/** Ann, by a key that is limited. */
const guest = async (t: Tester): Promise<Person> => ({ ...(await t.people()).ann, key: await limitedKey(t) });

export const tokens: Test[] = [
  ['09 §7', 'Takes a token, and asks for one where it needs it', async (t) => {
    queries(t);
    const { ann } = await t.people();
    status(await t.call('GET', '/scheduled', { as: ann }), 200);
    const a = refused(await mine(t), 'auth-required');
    header(a, 'www-authenticate', /^ankh\b/i);
  }],
  ['09 §3', 'Refuses a token for another service, one that’s over, one dated ahead, and what isn’t one', async (t) => {
    queries(t);
    const { ann, ben } = await t.people();
    const more = [{ url: 'https://example.com' }, { url: `${t.url}/` }, { now: t.now() - 1_200_000 }, { now: t.now() + 1_200_000 }];
    for (const m of more) refused(await mine(t, t.token(ann, m)), 'auth-required');
    // Another kind of record, and one that someone else signed.
    const other = t.entry(ann, 'no token');
    const forged = t.token({ ...ann, key: ben.key }, {});
    refused(await mine(t, `Ankh ${btoa(JSON.stringify(other)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`), 'auth-required');
    refused(await mine(t, forged), 'auth-required', 'key-missing');
    for (const h of ['Ankh nonsense', 'Bearer x']) refused(await mine(t, h), 'auth-required');
  }],
  ['09 §7', 'Says key-missing of a token by a key it doesn’t know', async (t) => {
    queries(t);
    await t.people();
    refused(await mine(t, t.token(t.stranger(), {})), 'key-missing');
  }],
  ['09 §8', 'Lets a token for some operations do those, and no others', async (t) => {
    queries(t);
    const { ann } = await t.people();
    status(await mine(t, t.token(ann, { kinds: [RELAY_OPERATIONS.schedule] })), 200);
    for (const kinds of [[RELAY_OPERATIONS.query], [operationKind('relay-test-unheard-of')]]) refused(await mine(t, t.token(ann, { kinds })), 'restricted');
    const json = { where: { kind: SIGNING_KEY_KIND, author: ann.identity } };
    status(await t.call('POST', '/query', { json, auth: t.token(ann, { kinds: [RELAY_OPERATIONS.query] }) }), 200);
    for (const path of ['/query', '/count']) refused(await t.call('POST', path, { json, auth: t.token(ann, { kinds: [RELAY_OPERATIONS.push] }) }), 'restricted');
  }],
  ['09 §4', 'Takes a token bound to a request for that request, and for no other', async (t) => {
    queries(t);
    const { ann } = await t.people();
    status(await mine(t, t.token(ann, { request: bindRequest('GET', '/scheduled') })), 200);
    for (const [method, target] of [['GET', '/push'], ['DELETE', '/scheduled']] as const) refused(await mine(t, t.token(ann, { request: bindRequest(method, target) })), 'auth-required');
    const [body, other] = [5, 6].map((limit) => jsonBytes({ where: { kind: K.entry }, limit }));
    const send = (signed: Uint8Array) => t.call('POST', '/query', { body, headers: { 'Content-Type': 'application/json' }, auth: t.token(ann, { request: bindRequest('POST', '/query', signed) }) });
    status(await send(body!), 200);
    refused(await send(other!), 'auth-required');
  }],
  ['08 §12', 'Gives a record with readers to them alone', async (t) => {
    queries(t);
    const { ann, ben, e, where } = await letter(t);
    equal(await t.ids(where, { as: ben }), [e.id], 'What its reader finds');
    equal(await t.ids(where, { as: ann }), [], 'What someone else finds, though they wrote it,');
    equal(status(await t.ask('/count', { where }, { as: ann }), 200).json!.count, 0, 'What someone else counts');
    equal(status(await t.ask('/count', { where }, { as: ben }), 200).json!.count, 1, 'What its reader counts');
  }],
  ['08 §12', 'Asks for a token to look for records with readers', async (t) => {
    queries(t);
    const { where } = await letter(t);
    for (const path of ['/query', '/count']) refused(await t.call('POST', path, { json: { where } }), 'auth-required');
    const s = await t.subscribe({ where }, { anonymous: true });
    if (s instanceof Stream) {
      s.close();
      must(false, `${s.line} was opened without a token.`);
    }
    refused(s as Answer, 'auth-required');
  }],
  ['08 §12', 'Doesn’t find records with readers unless a filter names their kind, even for them', async (t) => {
    queries(t);
    const { ben, e } = await letter(t);
    equal(await t.ids({ id: e.id }, { as: ben }), [], 'What its reader finds by its id alone');
    refused(await t.ask('/query', { where: { $and: [{ kind: K.letter }] } }, { as: ben }), 'invalid');
  }],
  ['08 §12', 'Streams a new record with readers to them alone', async (t) => {
    queries(t);
    const { ann, ben, where } = await letter(t);
    await t.streaming({ where, limit: 0 }, async (his) => {
      await t.streaming({ where, limit: 0 }, async (hers) => {
        const e = t.record(ann, K.letter, { to: ben.identity, content: 'live' });
        await t.taken(e, { as: ann }, 'another letter');
        await his.until((s) => s.ids().includes(e.id), 'a record its reader may read');
        equal(hers.ids(), [], 'What a stream sent to someone who isn’t its reader');
      }, { as: ann });
    }, { as: ben });
  }],
  ['08 §12.1', 'Finds an unlisted record by its value alone, and tells nobody else that it’s there', async (t) => {
    queries(t);
    const { ann, e, locator } = await secret(t);
    const kind = K.secret;
    for (const x of [locator, { $eq: locator }, { $in: [locator, 'x'].sort() }]) equal(await t.ids({ kind, 'body.locator': x }), [e.id], 'What its value finds');
    for (const where of [{ kind, author: ann.identity }, { id: e.id }, { kind, id: e.id }, { kind, author: ann.identity, 'body.locator': { $exists: true } }, { kind, author: ann.identity, 'body.locator': { $gte: '' } }, { kind, author: ann.identity, $and: [{ 'body.locator': locator }] }]) {
      equal(await t.ids(where), [], `What ${Object.keys(where).join(' and ')} finds of an unlisted kind`);
      equal(status(await t.ask('/count', { where }), 200).json!.count, 0, 'What a count tells of unlisted records');
    }
  }],
];

/** Schedules a record. */
const schedule = (t: Tester, who: Person, e: AnkhRecord, more: Record<string, unknown> = {}, auth?: string) =>
  t.publish(e, { as: who, auth, path: '/scheduled', ...more });

/** One for some time from now. */
const later = (t: Tester, who: Person, ms: number, kind = K.entry) => {
  const at = timestamp(t.now() + ms);
  return t.label(t.record(who, kind, { content: 'scheduled' }, { at, expires: timestamp(t.now() + ms + DAY) }), 'a scheduled record');
};

const noStore = (a: Answer) => header(a, 'cache-control', /no-store/);

export const scheduling: Test[] = [
  ['07 §7.1', 'Schedules a record, lists it, gives it as it was sent, and cancels it', async (t) => {
    queries(t);
    const { ann, ben } = await t.people();
    const e = later(t, ann, DAY);
    const a = status(await schedule(t, ann, e), 201);
    equal(a.json, { id: e.id }, `${a.line}: the answer`);
    const at = `/scheduled/${e.id}`;
    equal(a.headers.get('location'), t.url + at, `${a.line}: Location`);
    noStore(a);
    equal(status(await schedule(t, ann, e), 200).json!.duplicate, true, 'duplicate, for one that was scheduled before,');
    const list = status(await t.call('GET', '/scheduled', { as: ann }), 200);
    noStore(list);
    must(Array.isArray(list.json!.scheduled), `${list.line}: no array of what’s scheduled.`);
    equal(list.json!.scheduled.find((x) => x.id === e.id), { id: e.id, kind: e.kind, time: e.published }, 'What the list has of it');
    const one = status(await t.call('GET', at, { as: ann }), 200);
    equal(one.json!.definitions, publishRequest(e, t.kinds).definitions, `${one.line}: definitions`);
    equal((one.json!.record as AnkhRecord | undefined)?.sig, e.sig, `${one.line}: the record’s signature`);
    // Nobody else can tell that it's there.
    refused(await t.call('GET', at, { as: ben }), 'not-found');
    equal(await t.ids({ id: e.id }), [], 'What the id of a scheduled record finds');
    status(await t.call('DELETE', at, { as: ann }), 204);
    for (const method of ['GET', 'DELETE']) refused(await t.call(method, at, { as: ann }), 'not-found');
  }],
  ['07 §7.1', 'Refuses to schedule what’s someone else’s, for the past, or too far ahead', async (t) => {
    queries(t);
    const { ann, ben } = await t.people();
    refused(await t.publish(later(t, ann, DAY), { path: '/scheduled' }), 'auth-required');
    refused(await schedule(t, ben, later(t, ann, DAY)), 'restricted');
    refused(await schedule(t, ann, t.entry(ann, 'an hour ago')), 'invalid');
    refused(await schedule(t, ann, later(t, ann, (t.info!.limits.maxScheduleDays + 2) * DAY)), 'future');
    refused(await schedule(t, ann, later(t, ann, DAY), { definitions: [] }), 'invalid');
  }],
  ['07 §7.2', 'Publishes a scheduled record when its time comes, and not before', async (t) => {
    queries(t);
    const { ann } = await t.people();
    const e = later(t, ann, 4_000);
    status(await schedule(t, ann, e), 201);
    await t.streaming({ where: { id: e.id } }, async (s) => {
      equal(s.ids(), [], 'What was published before its time');
      await t.sleep(Date.parse(e.published) - t.now());
      // By the relay's clock, which may be a little off this one.
      await s.until((s) => s.ids().includes(e.id), 'a scheduled record whose time has come', 20_000);
      t.learn(publishRequest(e, t.kinds));
    });
    refused(await t.call('GET', `/scheduled/${e.id}`, { as: ann }), 'not-found');
  }],
  ['07 §7', 'Shows a limited key only what it scheduled itself', async (t) => {
    queries(t);
    const { ann } = await t.people();
    const e = later(t, ann, DAY);
    status(await schedule(t, ann, e), 201);
    const who = await guest(t);
    const auth = () => t.token(who, {});
    const list = status(await mine(t, auth()), 200);
    equal(list.json!.scheduled, [], 'What a limited key sees of what another key scheduled');
    refused(await t.call('DELETE', `/scheduled/${e.id}`, { auth: auth() }), 'not-found');
    status(await t.call('DELETE', `/scheduled/${e.id}`, { as: ann }), 204);
  }],
];

export const push: Test[] = [
  ['13 §1', 'Registers an app, lists it without its secrets, and removes it', async (t) => {
    queries(t);
    const { ann, ben } = await t.people();
    // Nothing is ever sent there: what the query is for, nobody writes.
    const url = `https://push.example.com/relay-test/${random()}`;
    const { target } = createPushTarget(url);
    const registration = { name: 'Relay test', target, queries: { none: { where: { kind: K.entry, 'body.topics': random() } } } };
    const register = (json: unknown) => t.call('POST', '/push', { as: ann, json });
    const id = registrationId(url);
    const a = status(await register(registration), 200);
    noStore(a);
    equal(a.json!.id, id, `${a.line}: id`);
    must(typeof a.json!.expires === 'string' && Date.parse(a.json!.expires) - t.now() > 30 * DAY - 600_000, `${a.line}: expires is ${JSON.stringify(a.json!.expires)}, which isn’t 30 days away.`);
    try {
      status(await register({ ...registration, name: 'Relay test, again' }), 200);
      const list = status(await t.call('GET', '/push', { as: ann }), 200);
      noStore(list);
      const listed = (list.json!.registrations as Record<string, unknown>[]).filter((x) => x.id === id);
      equal(listed.length, 1, 'How often one that registered twice is listed');
      const { created, expires, ...rest } = listed[0]!;
      equal(rest, { id, name: 'Relay test, again', host: 'push.example.com', key: t.entry(ann, 'x').key, queries: registration.queries }, 'What the list has of it');
      must(typeof created === 'string' && typeof expires === 'string', `${list.line}: created or expires is missing.`);
      for (const s of [target.auth, target.vapid, url]) must(!JSON.stringify(list.json).includes(s), 'The list gives away where or how to push to an app.');
      refused(await t.call('DELETE', `/push/${id}`, { as: ben }), 'not-found');
      equal(status(await t.call('GET', '/push', { auth: t.token(await guest(t), {}) }), 200).json!.registrations, [], 'What a limited key sees of what another key registered');
    } finally {
      const gone = await t.call('DELETE', `/push/${id}`, { as: ann });
      status(gone, 204);
    }
    refused(await t.call('DELETE', `/push/${id}`, { as: ann }), 'not-found');
  }],
  ['13 §1.1', 'Refuses registrations that aren’t of the form they should be, or without a token', async (t) => {
    queries(t);
    const { ann } = await t.people();
    const { target } = createPushTarget('https://push.example.com/relay-test');
    const good = { name: 'Relay test', target, queries: { a: { where: { kind: K.entry } } } };
    refused(await t.call('POST', '/push', { json: good }), 'auth-required');
    refused(await t.call('GET', '/push'), 'auth-required');
    for (const more of [
      { name: '' },
      { name: 'x'.repeat(101) },
      { queries: {} },
      { queries: { 'not a name': { where: {} } } },
      { queries: { a: { where: {}, limit: 5 } } },
      { queries: { a: { where: { unheardOf: 1 } } } },
      { target: { ...target, url: 'http://push.example.com/x' } },
      { target: { ...target, auth: 'AAAA' } },
      { target: { ...target, more: 1 } },
      { more: 1 },
    ]) refused(await t.call('POST', '/push', { as: ann, json: { ...good, ...more } }), 'invalid');
  }],
];

/** Skips at a relay that keeps none, or none of these. */
function storesFiles(t: Tester): void {
  const f = t.info!.files;
  if (!f) throw new Skip('The relay doesn’t store files. It should, but needn’t.');
  if (f.restricted) throw new Skip('The relay lets only those it knows upload.');
  if (f.types && !f.types.some((x) => ['image/*', 'image/png'].includes(x))) throw new Skip('The relay takes no pictures, which is what this is tested with.');
}

/** A picture of its own: what a PNG begins with, and something nobody else has. */
const picture = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...utf8(random())]);
const PNG = { 'Content-Type': 'image/png' };

export const files: Test[] = [
  ['14 §1', 'Stores files as well as records', async (t) => {
    must(t.info!.files, 'It stores no files, so people need another place for those.');
  }, 'should'],
  ['07 §4.1', 'Says unsupported of requests about files, if it stores none', async (t) => {
    if (t.info!.files) throw new Skip('It stores files.');
    const { ann } = await t.people();
    const file = picture();
    for (const [method, path] of [['PUT', `/files/${rawCid(file)}`], ['GET', '/files'], ['DELETE', `/files/${rawCid(file)}`]] as const) refused(await t.call(method, path, { as: ann, ...(method === 'PUT' ? { body: file, headers: PNG } : {}) }), 'unsupported');
  }],
  ['14 §3', 'Keeps a file, gives it to anyone, lists it, and deletes it', async (t) => {
    storesFiles(t);
    const { ann, ben } = await t.people();
    const file = picture();
    const cid = rawCid(file);
    const at = `/files/${cid}`;
    const put = () => t.call('PUT', at, { as: ann, body: file, headers: PNG });
    refused(await t.call('GET', at), 'not-found');
    const a = status(await put(), 201);
    try {
      equal(a.headers.get('location'), t.url + at, `${a.line}: Location`);
      equal({ cid: a.json!.cid, size: a.json!.size }, { cid, size: file.length }, `${a.line}: the answer`);
      status(await put(), 200);
      for (const [extension, type] of [['', String(a.json!.type)], ['.webp', 'image/webp'], ['.mp3', 'audio/mpeg']] as const) {
        const got = status(await t.call('GET', at + extension), 200);
        must(rawCid(got.bytes) === cid, `${got.line}: these aren’t the bytes that were uploaded.`);
        fileHeaders(got, cid, type);
      }
      const part = status(await t.call('GET', at, { headers: { Range: 'bytes=1-3' } }), 206);
      equal(new TextDecoder().decode(part.bytes), 'PNG', `${part.line}, bytes 1 to 3:`);
      const list = status(await t.call('GET', '/files', { as: ann }), 200);
      noStore(list);
      const listed = (list.json!.files as Record<string, unknown>[]).find((x) => x.cid === cid);
      equal(listed, a.json, 'What the list has of it');
      must(Number.isSafeInteger(list.json!.used) && (list.json!.used as number) >= file.length, `${list.line}: used is ${JSON.stringify(list.json!.used)}.`);
      must(!((status(await t.call('GET', '/files', { as: ben }), 200).json!.files as Record<string, unknown>[]) ?? []).some((x) => x.cid === cid), 'Someone else’s list has it.');
      refused(await t.call('DELETE', at, { as: ben }), 'not-found');
    } finally {
      await t.call('DELETE', at, { as: ann }).then((x) => status(x, 204));
    }
    refused(await t.call('DELETE', at, { as: ann }), 'not-found');
  }],
  ['14 §2', 'Tells what type a file is by its bytes', async (t) => {
    storesFiles(t);
    await withFile(t, async (a) => equal(a.json!.type, 'image/png', `${a.line}: type`));
  }, 'should'],
  ['14 §3', 'Refuses a file that isn’t the one it’s sent as, and one without a token', async (t) => {
    storesFiles(t);
    const { ann } = await t.people();
    const file = picture();
    const at = `/files/${rawCid(file)}`;
    refused(await t.call('PUT', at, { as: ann, body: picture(), headers: PNG }), 'invalid');
    refused(await t.call('PUT', at, { body: file, headers: PNG }), 'auth-required');
    refused(await t.call('GET', '/files'), 'auth-required');
    refused(await t.call('PUT', at, { auth: t.token(ann, { kinds: [FILE_OPERATIONS.list] }), body: file, headers: PNG }), 'restricted');
    refused(await t.call('PUT', '/files/nonsense', { as: ann, body: file, headers: PNG }), 'invalid');
    status(await t.call('PUT', at, { as: ann, body: file, headers: { ...PNG, 'Content-Encoding': 'gzip' } }), 415);
    refused(await t.call('GET', at), 'not-found');
  }],
  ['14 §4', 'Keeps a file it has for someone who only names it, and says which it lacks', async (t) => {
    storesFiles(t);
    const { ben } = await t.people();
    await withFile(t, async (_, file) => {
      const [cid, other] = [file, picture()].map((x) => rawCid(x));
      const keep = (files: unknown) => t.call('POST', '/files', { as: ben, json: { files } });
      const a = status(await keep([{ cid, size: file.length }, { cid: other, size: 50 }]), 200);
      equal(a.json, { files: [{ cid, state: 'kept' }, { cid: other, state: 'missing' }] }, `${a.line}: the answer`);
      const wrongSize = status(await keep([{ cid, size: 5 }]), 200);
      const [f] = wrongSize.json!.files as Record<string, unknown>[];
      must(f?.state === 'refused' && isObject(f.error) && f.error.code === 'invalid', `A file named with the wrong size is ${JSON.stringify(f)}, not refused as invalid.`);
      status(await t.call('DELETE', `/files/${cid}`, { as: ben }), 204);
      // Ann keeps it still.
      status(await t.call('GET', `/files/${cid}`), 200);
      for (const bad of [[], [{ cid }], [{ cid, size: 5 }, { cid, size: 5 }]]) refused(await keep(bad), 'invalid');
    });
  }],
  ['14 §7', 'Has no limit under 16 MiB for a file', async (t) => {
    if (!t.info!.files) throw new Skip('The relay doesn’t store files.');
    const { maxBytes = MIN_FILE_LIMIT } = t.info!.files;
    must(maxBytes >= MIN_FILE_LIMIT, `files.maxBytes is ${maxBytes}, not at least ${MIN_FILE_LIMIT}.`);
  }],
  ['07 §5.1', 'Says unsupported of queries, if it’s for files alone', async (t) => {
    if (!t.filesAlone) throw new Skip('It’s for records too.');
    const { ann } = await t.people();
    for (const path of ['/query', '/count']) refused(await t.call('POST', path, { as: ann, json: { where: {} } }), 'unsupported');
    for (const path of ['/scheduled', '/push']) refused(await t.call('GET', path, { as: ann }), 'unsupported');
  }],
];

/** Uploads a file of Ann's, and deletes it once it's been used. */
async function withFile(t: Tester, use: (a: Answer, file: Uint8Array) => Promise<void>): Promise<void> {
  const { ann } = await t.people();
  const file = picture();
  const at = `/files/${rawCid(file)}`;
  const a = status(await t.call('PUT', at, { as: ann, body: file, headers: PNG }), 201);
  try {
    await use(a, file);
  } finally {
    await t.call('DELETE', at, { as: ann });
  }
}

/** Skips at a relay that has none. */
function hasLive(t: Tester): void {
  if (!t.info!.live) throw new Skip('The relay has no live channels, which it needn’t.');
}

/** What comes by a connection, in order. */
async function connected(t: Tester) {
  const carrier = await connect(t.url);
  const got: Uint8Array[] = [];
  let wake = () => {};
  carrier.onmessage = (m) => {
    got.push(m);
    wake();
  };
  carrier.onclose = () => wake();
  const any = async (what: string) => {
    if (got.length === 0) {
      await new Promise<void>((resolve) => {
        const late = setTimeout(resolve, 10_000);
        wake = () => (clearTimeout(late), resolve());
      });
    }
    must(got.length > 0, `Over the WebSocket, ${what} didn’t come.`);
    return got.shift()!;
  };
  /** The next message is this one. */
  const next = async (message: Uint8Array, what: string) => equal(b64u.encode(await any(what)), b64u.encode(message), `Over the WebSocket, in place of ${what}:`);
  /** Says which channel to join, and gives what the relay says to that. */
  const join = async (locator: string, token?: string) => {
    carrier.send(encodeJoin(locator, token));
    const said = await any('an answer to whoever joins');
    const read = readFromRelay(said);
    must(read?.type === 'welcome' || read?.type === 'refused', `Over the WebSocket, the answer to whoever joins has type ${said[0]}.`);
    return read as Extract<FromRelay, { type: 'welcome' | 'refused' }>;
  };
  return { carrier, next, join };
}

/** Opens a channel, as Ann. */
async function opened(t: Tester, locator: string) {
  const { ann } = await t.people();
  const c = await connected(t);
  const said = await c.join(locator, t.token(ann));
  must(said.type === 'welcome', `The relay refused to open a live channel for who signed in: ${JSON.stringify(said)}.`);
  return { ...c, number: (said as { you: number }).you };
}

export const live: Test[] = [
  ['15 §2', 'Says unsupported at /live, if it has no live channels', async (t) => {
    if (t.info!.live) throw new Skip('It has live channels.');
    refused(await t.call('GET', '/live'), 'unsupported');
  }],
  ['15 §3', 'Opens a live channel for who signs in, and lets in whoever knows where it is', async (t) => {
    hasLive(t);
    const { locator } = channelOf(createChannelSecret());
    const stranger = await connected(t);
    const all = [stranger.carrier];
    try {
      const said = await stranger.join(locator);
      equal(said.type === 'refused' ? (said.body as { error?: { code?: string } }).error?.code : said.type, 'auth-required', 'The answer to whoever opens a channel without signing in');
      const first = await opened(t, locator);
      all.push(first.carrier);
      const again = await stranger.join(locator);
      must(again.type === 'welcome' && again.you !== first.number, `Whoever joins a channel that’s open got ${JSON.stringify(again)}.`);
      equal((again as { others: number[] }).others, [first.number], 'Those who are there, as told to whoever joins:');
      await first.next(encodeJoined((again as { you: number }).you), 'word that someone joined');
    } finally {
      for (const c of all) c.close();
    }
  }],
  ['15 §6.1', 'Passes on a live channel’s messages, saying who each is from, and only to those it’s for', async (t) => {
    hasLive(t);
    const { locator } = channelOf(createChannelSecret());
    const one = await opened(t, locator);
    const [two, three] = [await connected(t), await connected(t)];
    try {
      const [b, c] = [await two.join(locator), await three.join(locator)].map((w) => (w as { you: number }).you) as [number, number];
      await one.next(encodeJoined(b), 'word that someone joined');
      await one.next(encodeJoined(c), 'word that someone joined');
      await two.next(encodeJoined(c), 'word that someone joined');
      const [all, some] = [utf8('to all'), utf8('to one')];
      one.carrier.send(encodeSend({ reliable: true, lane: 2, to: [c], sealed: some }));
      one.carrier.send(encodeSend({ reliable: true, lane: 1, to: [], sealed: all }));
      one.carrier.send(encodeSend({ reliable: false, priority: 7, to: [], sealed: all }));
      const passed = (lane: number | undefined, sealed: Uint8Array) => encodePassed({ from: one.number, ...(lane === undefined ? {} : { lane }), sealed });
      await three.next(passed(2, some), 'a message for one');
      for (const who of [two, three]) {
        await who.next(passed(1, all), 'a message for everyone');
        await who.next(passed(undefined, all), 'a message for everyone that may be lost');
      }
      one.carrier.close();
      await two.next(encodeLeft(one.number), 'word that someone left');
    } finally {
      for (const x of [one, two, three]) x.carrier.close();
    }
  }],
];

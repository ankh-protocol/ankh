// The guides' code for the npm package, as it's written: its types are checked as an app's are,
// and it's run against a relay, a signer and a service.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AnkhSigner, AUTH_DEFINITION, AUTH_KIND, browserProvider, kindOf, MESSAGE_KIND, POST_KIND, PROFILE_KIND, RelayClient, ROOM_KIND, ROOM_RECORD_KIND, SIGNING_KEY_DEFINITION, SIGNING_KEY_KIND, standardKinds, timestamp, validateRecord, withWork, workFor, WRAP_KIND, type AnkhRecord, type CallSigner, type Definition, type Filter, type KindLookup } from '../../ref/src/index.ts';
import { kem, makeIdentity, record, type TestIdentity } from '../../ref/test/helpers.ts';
import { createRelay } from '../src/server.ts';

const NAME = '@ankh-protocol/ankh';
const heidi = makeIdentity('guides/heidi');
const ivy = makeIdentity('guides/ivy');

const GUIDES = {
  typescript: readFileSync(new URL('../../docs/typescript.md', import.meta.url), 'utf8'),
  'sign-in': readFileSync(new URL('../../docs/sign-in.md', import.meta.url), 'utf8'),
  feeds: readFileSync(new URL('../../docs/feeds.md', import.meta.url), 'utf8'),
  messages: readFileSync(new URL('../../docs/messages.md', import.meta.url), 'utf8'),
  syncing: readFileSync(new URL('../../docs/syncing.md', import.meta.url), 'utf8'),
  readme: readFileSync(new URL('../../ref/README.md', import.meta.url), 'utf8').split('## Make an identity')[0]!,
};
type Guide = keyof typeof GUIDES;

const blocks = (guide: Guide) => [...GUIDES[guide].matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1]!);
/** The code of a guide that's for the package, as one program. Code that goes on from a block doesn't import it again. */
const codeOf = (guide: Guide) => {
  const all = blocks(guide);
  return all.slice(all.findIndex((b) => b.includes(`'${NAME}'`))).join('\n');
};

// An app with the package, whose sources are ref/'s own.
const app = mkdtempSync(join(tmpdir(), 'ankh-guides-'));
after(() => rmSync(app, { recursive: true, force: true }));
const installed = join(app, 'node_modules', NAME);
mkdirSync(installed, { recursive: true });
symlinkSync(fileURLToPath(new URL('../../ref/src', import.meta.url)), join(installed, 'src'));
writeFileSync(join(installed, 'package.json'), JSON.stringify({ name: NAME, type: 'module', exports: { '.': './src/index.ts', './*': './src/*.ts' } }));
writeFileSync(join(app, 'package.json'), '{ "type": "module" }');

/** Runs a guide's code, and gives what it exports, and the names in `more` that it declares. */
async function run<T>(guide: Guide, { more = [], relay }: { more?: string[]; relay?: string } = {}): Promise<T> {
  const file = join(app, `${guide}-run.ts`);
  const code = codeOf(guide);
  writeFileSync(file, `${relay ? code.replaceAll('https://relay.ditto.pub/', relay) : code}\nexport { ${more.join(', ')} };\n`);
  return (await import(pathToFileURL(file).href)) as T;
}

/** A relay that asks a little work of every record, holding what it's given. */
async function start(t: { after: (f: () => Promise<void>) => void }, records: AnkhRecord[] = []): Promise<RelayClient> {
  const port = await new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
  const url = `http://127.0.0.1:${port}/`;
  const relay = createRelay({ port, url, database: join(app, `${port}.db`), publish: [{ where: {}, work: { hashwx: 4 } }], auth: { work: { hashwx: 0 } } });
  await relay.listen();
  t.after(() => relay.close());
  const client = new RelayClient(url);
  for (const r of records) await client.publish(withWork(r, await workFor(r, [client], standardKinds)), standardKinds);
  return client;
}

const post = (who: TestIdentity, slot: string, ms: number) => record(who, { kind: POST_KIND, slot, at: ms, body: { content: slot } });
const ids = (records: { id: string }[]) => records.map((r) => r.id);

const signerOf = (who: TestIdentity): CallSigner =>
  browserProvider(
    new AnkhSigner([{ identity: who.identity, signer: who.signing(0), keyRecords: [who.issue(0)] }], {
      connect: async ({ permissions }) => ({ identity: who.identity, permissions }),
      allow: async () => assert.fail('it was allowed when it connected'),
    }),
    'https://app.example.com',
  ).signer;

test('no guide\'s code has type errors in an app', () => {
  const files = (Object.keys(GUIDES) as Guide[]).map((guide) => {
    writeFileSync(join(app, `${guide}.ts`), `${codeOf(guide)}\nexport {};\n`);
    return `${guide}.ts`;
  });
  const compilerOptions = { target: 'es2024', lib: ['es2024', 'dom', 'dom.iterable'], module: 'esnext', moduleResolution: 'bundler', strict: true, noUncheckedIndexedAccess: true, noEmit: true, allowImportingTsExtensions: true, skipLibCheck: true, types: ['node'], typeRoots: [fileURLToPath(new URL('../node_modules/@types', import.meta.url))] };
  writeFileSync(join(app, 'tsconfig.json'), JSON.stringify({ compilerOptions, files }));
  try {
    execFileSync(process.execPath, [fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url)), '-p', '.'], { cwd: app, encoding: 'utf8' });
  } catch (e) {
    assert.fail((e as { stdout: string }).stdout);
  }
});

test('Build with TypeScript reads posts, signs one, publishes it with its key, and shows it', async (t) => {
  // By Ivy, whose key the relay has. Heidi, who uses the app, is new to it.
  const before = post(ivy, 'before', 1);
  const relay = await start(t, [ivy.issue(0), before]);
  const logged = t.mock.method(console, 'log', () => {});
  const global = globalThis as unknown as { window?: object };
  global.window = { ankh: { signer: signerOf(heidi) } };
  t.after(async () => void delete global.window);

  const guide = await run<{
    posts: AnkhRecord[];
    post: (content: string) => Promise<AnkhRecord>;
    watch: (show: (post: AnkhRecord) => void, signal: AbortSignal) => Promise<void>;
    RECIPE_DEFINITION: Definition;
    RECIPE_KIND: string;
    myKinds: KindLookup;
  }>('typescript', { relay: relay.url, more: ['posts', 'post', 'watch', 'RECIPE_DEFINITION', 'RECIPE_KIND', 'myKinds'] });
  assert.deepEqual(ids(guide.posts), [before.id]);
  assert.deepEqual(logged.mock.calls[0]!.arguments, [ivy.identity, 'before']);

  const [mine] = await relay.query({ where: { author: heidi.identity, kind: POST_KIND } });
  assert.equal(mine!.body.content, 'Hello from TypeScript');
  assert.deepEqual(ids(await relay.query({ where: { author: heidi.identity, kind: SIGNING_KEY_KIND } })), [heidi.issue(0).id]);

  const stop = new AbortController();
  const shown: unknown[] = [];
  let next: Promise<AnkhRecord> | undefined;
  const watching = guide.watch((p) => {
    shown.push(p.body.content);
    if (shown.length === 2) next = guide.post('And another');
    if (shown.length === 3) stop.abort();
  }, stop.signal);
  await assert.rejects(watching, { name: 'AbortError' });
  await next;
  assert.deepEqual(shown, ['Hello from TypeScript', 'before', 'And another']);

  assert.equal(guide.RECIPE_KIND, kindOf(guide.RECIPE_DEFINITION));
  const recipe = record(ivy, { kind: guide.RECIPE_KIND, slot: 'soup', at: 1, body: { title: 'Soup', steps: ['Boil it'] } });
  await relay.publish(withWork(recipe, await workFor(recipe, [relay], guide.myKinds)), guide.myKinds);
  const [found] = await relay.query({ where: { kind: guide.RECIPE_KIND, $text: 'soup' } });
  assert.equal(validateRecord(found, [ivy.issue(0)], guide.myKinds).valid, true);
});

test('the package\'s README reads posts', async (t) => {
  const relay = await start(t, [ivy.issue(0), post(ivy, 'one', 1)]);
  t.mock.method(console, 'log', () => {});
  const { newestPosts } = await run<{ newestPosts: (url: string) => Promise<AnkhRecord[]> }>('readme', { relay: relay.url });
  assert.deepEqual((await newestPosts(relay.url)).map((p) => p.body.content), ['one']);
});

test('Sign in with Ankh: its page signs in to its service, which takes each token once', async () => {
  const { handle } = await run<{ handle: (request: Request) => Promise<Response> }>('sign-in');
  const page = blocks('sign-in')[0]!;
  const requests: string[] = [];
  let last: Request | undefined;
  const fetch = (to: string, init: RequestInit) => {
    const request = new Request(to, init);
    requests.push(new URL(to).pathname);
    last = request.clone();
    return handle(request);
  };
  const signIn = new (Object.getPrototypeOf(async () => {}).constructor)('window', 'fetch', 'AUTH', 'authDefinition', 'signingKeyDefinition', `${page}\nreturn answer`) as (...given: unknown[]) => Promise<Response>;
  for (const expected of [['/session', '/ankh/records', '/session'], ['/session']]) {
    requests.length = 0;
    const answer = await signIn({ ankh: { signer: signerOf(ivy) } }, fetch, AUTH_KIND, AUTH_DEFINITION, SIGNING_KEY_DEFINITION);
    assert.equal(await answer.text(), ivy.identity);
    assert.deepEqual(requests, expected);
  }
  assert.equal((await handle(last!)).status, 401, 'the same token again');
  assert.equal((await handle(new Request('https://example.com/session', { method: 'POST' }))).status, 401);
  assert.equal((await handle(new Request('https://example.com/ankh/records', { method: 'POST', body: '{' }))).status, 400);
});

test('Feeds: the newest posts of several relays are merged, though one is down', async (t) => {
  const [a, b, c] = [post(ivy, 'a', 1), post(heidi, 'b', 2), post(ivy, 'c', 3)];
  const issued = [ivy.issue(0), heidi.issue(0)];
  const relays = [await start(t, [...issued, a, b]), await start(t, [...issued, b, c]), new RelayClient('http://127.0.0.1:1/')];
  const { newestPosts } = await run<{ newestPosts: (relays: RelayClient[], where: Filter) => Promise<AnkhRecord[]> }>('feeds');
  assert.deepEqual(ids(await newestPosts(relays, { kind: POST_KIND })), ids([c, b, a]));
});

test('Direct messages: a room is made, wrapped, read and written in', async () => {
  const guide = await run<{
    newRoom: (me: string, others: string[], relays: string[]) => { slot: string; body: AnkhRecord['body'] };
    wrapFor: (member: string, key: string, room: AnkhRecord) => AnkhRecord;
    isRoom: (room: AnkhRecord, keys: AnkhRecord[]) => boolean;
    messagesIn: (room: AnkhRecord) => Filter;
    encryptMessage: (message: AnkhRecord, room: AnkhRecord) => AnkhRecord;
    decryptMessage: (record: AnkhRecord, room: AnkhRecord, keys: AnkhRecord[]) => AnkhRecord | undefined;
  }>('messages');
  const room = record(heidi, { kind: ROOM_KIND, at: 1, ...guide.newRoom(heidi.identity, [ivy.identity], ['https://relay.example.com/']) });
  assert.equal(guide.isRoom(room, [heidi.issue(0)]), true);
  assert.equal(guide.isRoom(room, [ivy.issue(0)]), false, 'by someone whose key it has not');
  assert.equal(guide.isRoom(post(heidi, 'a', 1), [heidi.issue(0)]), false);

  const { key: encryptionKey, secretKey } = kem('guides/ivy');
  const wrap = guide.wrapFor(ivy.identity, encryptionKey, room);
  assert.equal(wrap.kind, WRAP_KIND);
  assert.ok(wrap.published <= timestamp(Date.now()) && wrap.published > timestamp(Date.now() - 49 * 3_600_000));
  const opened = await new AnkhSigner([{ identity: ivy.identity, signer: ivy.signing(0), keyRecords: [ivy.issue(0)], secrets: (k) => (k === wrap.body.key ? secretKey : undefined) }], {
    connect: async () => assert.fail('it has'),
    allow: async () => true,
  }, Date.now, new Map([['app', new Map([[ivy.identity, { permissions: [] }]])]])).answer({ name: 'app' }, { method: 'decrypt', params: { identity: ivy.identity, record: wrap, definitions: [standardKinds(WRAP_KIND), standardKinds(ROOM_KIND)] } });
  assert.deepEqual((opened as { result: { fields: { ciphertext: AnkhRecord } } }).result.fields.ciphertext, room);

  const where = guide.messagesIn(room);
  const message = record(ivy, { kind: MESSAGE_KIND, slot: 'm', at: 2, body: { locator: where['body.locator'] as string, content: 'Lunch?' } });
  const sent = guide.encryptMessage(message, room);
  assert.equal(sent.kind, ROOM_RECORD_KIND);
  assert.deepEqual(guide.decryptMessage(sent, room, [ivy.issue(0)]), message);
  assert.equal(guide.decryptMessage(sent, room, []), undefined, 'without the key record');
  assert.equal(guide.decryptMessage(post(ivy, 'a', 1), room, [ivy.issue(0)]), undefined);
});

test('Syncing: what the app lacks is found and got', async (t) => {
  const all = Array.from({ length: 5 }, (_, i) => post(ivy, `s${i}`, i));
  const relay = await start(t, [ivy.issue(0), ...all]);
  const { catchUp } = await run<{ catchUp: (relay: RelayClient, where: Filter, held: AnkhRecord[]) => Promise<AnkhRecord[]> }>('syncing');
  const where = { author: ivy.identity, kind: POST_KIND };
  assert.deepEqual(ids(await catchUp(relay, where, [all[0]!, all[3]!])).sort(), ids([all[1]!, all[2]!, all[4]!]).sort());
  assert.deepEqual(await catchUp(relay, where, all), []);
});

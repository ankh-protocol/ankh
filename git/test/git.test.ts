// Git itself, with the helper, against the relay, the file server and a signer on
// its socket: cloning, pushing, two people pushing at once, and pull requests.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttp, request, type RequestListener } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  AnkhSigner, createKeyRecord, createRecord, formatAddress, formatLink, HOMES_KIND, ISSUE_STATUS_KIND, KEY_KIND, parseRepositoryManifest, publishRequest, REPOSITORY_KIND, REPOSITORY_STATE_KIND, SocketSigner, standardKinds, timestamp,
  workOf, type AnkhRecord, type Gatekeeper, type GitFile,
} from '../../ref/src/index.ts';
import { makeIdentity } from '../../ref/test/helpers.ts';
import { createFileServer } from '../../files/src/server.ts';
import { createRelay } from '../../relay/src/index.ts';
import { resolve } from '../src/repository.ts';

const dir = mkdtempSync(join(tmpdir(), 'ankh-git-'));
const closing: (() => unknown)[] = [];
after(async () => {
  for (const close of closing.reverse()) await close();
  rmSync(dir, { recursive: true, force: true });
});

const heidi = makeIdentity('git-helper/heidi');
const ivy = makeIdentity('git-helper/ivy');

/** Everything on Ankh is over https, so a proxy with a certificate of its own is in front of each server. */
async function https(to: () => number): Promise<string> {
  const s = createHttps({ key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) }, (req, res) => {
    const up = request({ host: '127.0.0.1', port: to(), path: req.url, method: req.method, headers: req.headers }, (answer) => {
      res.writeHead(answer.statusCode!, answer.headers);
      answer.pipe(res);
    });
    up.on('error', () => res.destroy());
    req.pipe(up);
  });
  await new Promise<void>((done) => s.listen(0, '127.0.0.1', done));
  closing.push(() => { s.closeAllConnections(); s.close(); });
  return `https://localhost:${(s.address() as AddressInfo).port}`;
}

let relays: string[];
let files: string[];
/** What a relay has, asked without the proxy. */
let relayPorts: number[];
const down = new Set<number>();
const gates: Gatekeeper[] = [];
/** How many files were asked of the file servers. */
let downloads = 0;

const environment = (who: string) => ({
  PATH: `${join(dir, 'bin')}:${process.env.PATH}`, HOME: join(dir, who), XDG_DATA_HOME: join(dir, who, 'data'), ANKH_SIGNER_SOCKET: join(dir, `${who}.sock`),
  NODE_EXTRA_CA_CERTS: join(dir, 'cert.pem'), GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0',
});

/** Runs a command as someone, in a folder of theirs. Rejects with what it wrote if it fails. */
const run = (who: string, folder: string, command: string, ...args: string[]): Promise<{ out: string; err: string }> =>
  new Promise((done, failed) => execFile(command, args, { cwd: join(dir, who, folder), env: environment(who), maxBuffer: 1 << 26 }, (e, out, err) => (e ? failed(new Error(`${command} ${args.join(' ')}\n${out}${err}`)) : done({ out: out.trim(), err }))));
const git = async (who: string, folder: string, ...args: string[]) => (await run(who, folder, 'git', ...args)).out;
const commit = async (who: string, folder: string, name: string, text: string) => {
  writeFileSync(join(dir, who, folder, name), text);
  await git(who, folder, 'add', '.');
  await git(who, folder, 'commit', '-qm', `Write ${name}`);
  return git(who, folder, 'rev-parse', 'HEAD');
};

const send = async (port: number, record: AnkhRecord) => {
  const res = await fetch(`http://127.0.0.1:${port}/records`, { method: 'POST', body: JSON.stringify(publishRequest(record, standardKinds)), headers: { 'Content-Type': 'application/json' } });
  assert.ok(res.ok, await res.text());
};
const stored = async (kind: string, slot: string, port = relayPorts[0]!): Promise<AnkhRecord[]> => {
  const res = await fetch(`http://127.0.0.1:${port}/query`, { method: 'POST', body: JSON.stringify({ where: { kind, ...(slot ? { slot } : {}) } }), headers: { 'Content-Type': 'application/json' } });
  return ((await res.json()) as { records: AnkhRecord[] }).records;
};
const manifestOf = async (state: AnkhRecord) => {
  const file = state.body.manifest as unknown as GitFile;
  const res = await fetch(`http://127.0.0.1:${filePorts[0]}/files/${file.cid}`);
  return parseRepositoryManifest(new Uint8Array(await res.arrayBuffer()), file);
};
let filePorts: number[];

/** A signer for the identity given, whose user allows everything. */
async function signer(who: string, identity: typeof heidi): Promise<void> {
  const held = { identity: identity.identity, signer: identity.signing(0), keyRecords: [identity.issue(0)] };
  const host = new SocketSigner(new AnkhSigner([held], { connect: async ({ permissions }) => ({ identity: identity.identity, permissions }), allow: async () => true }), 'Test');
  const s = createServer((c) => c.on('data', host.accept(who, (line) => c.write(line), () => c.destroy())).on('error', () => {}));
  await new Promise<void>((done) => s.listen(join(dir, `${who}.sock`), done));
  closing.push(() => s.close());
}

before(async () => {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
  mkdirSync(join(dir, 'bin'));
  for (const [name, file] of [['git-remote-ankh', 'remote.ts'], ['git-ankh', 'main.ts']] as const) {
    writeFileSync(join(dir, 'bin', name), `#!/bin/sh\nexec ${process.execPath} ${fileURLToPath(new URL(`../src/${file}`, import.meta.url))} "$@"\n`);
    chmodSync(join(dir, 'bin', name), 0o755);
  }

  relayPorts = [0, 0];
  relays = [];
  for (const i of [0, 1]) {
    const url = await https(() => (down.has(i) ? 1 : relayPorts[i]!));
    const relay = createRelay({ url, port: 0, host: '127.0.0.1', database: ':memory:' });
    gates.push(relay.gate);
    // As in relay.test.ts: a test signs for longer than idle connections are kept.
    relay.server.keepAliveTimeout = 0;
    await relay.listen();
    relayPorts[i] = relay.address().port;
    closing.push(() => relay.close());
    relays.push(url);
  }
  filePorts = [0, 0];
  files = [];
  for (const i of [0, 1]) {
    const url = await https(() => filePorts[i]!);
    // The proxy's own port isn't the server's, so it's made with one that's free.
    const free = createHttp(((_, res) => res.end()) as RequestListener);
    await new Promise<void>((done) => free.listen(0, '127.0.0.1', done));
    const { port } = free.address() as AddressInfo;
    await new Promise((done) => free.close(done));
    const server = createFileServer({ url, port, host: '127.0.0.1', dir: join(dir, `files${i}`), maxBytes: 16_777_216 });
    await server.listen();
    filePorts[i] = port;
    closing.push(() => server.close());
    files.push(url);
  }

  for (const [who, identity] of [['heidi', heidi], ['ivy', ivy]] as const) {
    mkdirSync(join(dir, who));
    await signer(who, identity);
    for (const [k, v] of [['user.name', who], ['user.email', `${who}@example.com`], ['init.defaultBranch', 'main'], ['ankh.relay', relays[1]!], ['advice.detachedHead', 'false'], ['gc.auto', '0']] as const) execFileSync('git', ['config', '--global', k, v], { env: environment(who) });
    const now = timestamp(Date.now());
    const homes = createRecord({ author: identity.identity, signer: identity.signing(0), kind: HOMES_KIND, slot: '', published: now, updated: now, body: { relays, files } });
    const keyRecord = createKeyRecord({ root: identity.root, key: identity.signing(0).key, updated: now, work: 8 });
    for (const port of relayPorts) {
      await send(port, keyRecord);
      await send(port, homes);
    }
  }
});

const addressOf = (slot: string) => formatAddress(heidi.identity, REPOSITORY_KIND, slot);
const remoteOf = (slot: string) => `ankh::${addressOf(slot)}`;

/** A repository of Heidi's with a commit in it, pushed, and a clone of it at `heidi/<slot>-2`, and Ivy's. */
async function repository(slot: string): Promise<void> {
  mkdirSync(join(dir, 'heidi', slot));
  await git('heidi', slot, 'init', '-q');
  await commit('heidi', slot, 'README.md', '# Lantern\n'.repeat(200));
  await git('heidi', slot, 'remote', 'add', 'origin', remoteOf(slot));
  await git('heidi', slot, 'push', '-q', '-u', 'origin', 'main');
  await git('heidi', '.', 'clone', '-q', remoteOf(slot), `${slot}-2`);
  await git('ivy', '.', 'clone', '-q', remoteOf(slot), slot);
}

test('what is pushed is what others clone, by records and files alone', async () => {
  await repository('lantern');
  const [about] = await stored(REPOSITORY_KIND, 'lantern');
  const first = await git('heidi', 'lantern', 'rev-parse', 'HEAD');
  assert.deepEqual(about!.body, { name: 'lantern', firstCommit: first });
  const [state] = await stored(REPOSITORY_STATE_KIND, 'lantern');
  assert.equal(state!.body.commit, first);
  assert.deepEqual(state!.body.mirrors, files.map((f) => `${f}/files/{cid}`));
  assert.deepEqual((await stored(REPOSITORY_STATE_KIND, 'lantern', relayPorts[1])).map((r) => r.id), [state!.id], 'both homes have it');

  assert.equal(await git('ivy', 'lantern', 'rev-parse', 'HEAD'), first);
  assert.equal(await git('ivy', 'lantern', 'branch', '--show-current'), 'main');

  // Branches, tags, deletions.
  await git('heidi', 'lantern', 'switch', '-qc', 'feature/größer');
  const feature = await commit('heidi', 'lantern', 'more.txt', 'more');
  await git('heidi', 'lantern', 'tag', '-a', 'v1.0.0', '-m', 'The first');
  await git('heidi', 'lantern', 'push', '-q', 'origin', 'feature/größer', 'v1.0.0');
  await git('ivy', 'lantern', 'fetch', '-q', '--tags');
  assert.equal(await git('ivy', 'lantern', 'rev-parse', 'origin/feature/größer'), feature);
  assert.equal(await git('ivy', 'lantern', 'rev-parse', 'v1.0.0^{commit}'), feature);
  await git('heidi', 'lantern', 'push', '-q', 'origin', ':feature/größer');
  await git('ivy', 'lantern', 'fetch', '-q', '--prune');
  assert.equal(await git('ivy', 'lantern', 'branch', '-r', '--list', 'origin/feature/*'), '');
  await assert.rejects(git('heidi', 'lantern', 'push', 'origin', ':main'), /main branch/);
  await git('ivy', 'lantern', 'fsck', '--strict');

  // With a link, by someone who knows no relay.
  mkdirSync(join(dir, 'nobody'));
  await assert.rejects(git('nobody', '.', 'clone', remoteOf('lantern'), 'unknown'), /no relay is known/);
  await git('nobody', '.', 'clone', '-q', `ankh::${formatLink(addressOf('lantern'), [relays[1]!])}`, 'lantern');
  assert.equal(await git('nobody', 'lantern', 'rev-parse', 'HEAD'), first);

  // Nobody else can push: Ivy's signer has another identity.
  await commit('ivy', 'lantern', 'hers.txt', 'hers');
  await assert.rejects(git('ivy', 'lantern', 'push', 'origin', 'main'), /signer/);
});

test('of two who push at once, the second is told to fetch, and loses nothing', async () => {
  await repository('race');
  const hers = await commit('heidi', 'race', 'a.txt', 'a');
  const theirs = await commit('heidi', 'race-2', 'b.txt', 'b');
  await git('heidi', 'race', 'push', '-q', 'origin', 'main');
  await assert.rejects(git('heidi', 'race-2', 'push', 'origin', 'main'), /fetch first|non-fast-forward/);
  await git('heidi', 'race-2', 'pull', '-q', '--rebase');
  await git('heidi', 'race-2', 'push', '-q', 'origin', 'main');
  assert.notEqual(theirs, await git('heidi', 'race-2', 'rev-parse', 'HEAD'));
  await git('heidi', 'race', 'pull', '-q');
  assert.equal(await git('heidi', 'race', 'merge-base', hers, 'HEAD'), hers);

  // At the very same time, on branches of their own: both get there, whoever is first.
  const branches = ['one', 'two', 'three'];
  for (const [i, b] of branches.entries()) {
    const folder = i % 2 ? 'race-2' : 'race';
    await git('heidi', folder, 'switch', '-qc', b, 'origin/main');
    await commit('heidi', folder, `${b}.txt`, b);
  }
  await Promise.all(branches.map((b, i) => git('heidi', i % 2 ? 'race-2' : 'race', 'push', '-q', 'origin', b)));
  const refs = Object.keys((await manifestOf((await stored(REPOSITORY_STATE_KIND, 'race'))[0]!)).refs).sort();
  assert.deepEqual(refs, ['main', ...branches].map((b) => `refs/heads/${b}`).sort());
  await git('ivy', 'race', 'fetch', '-q');
  for (const b of branches) await git('ivy', 'race', 'cat-file', '-e', `origin/${b}^{tree}`);

  // The same branch, at the same time: one of them, and the other is refused.
  await git('heidi', 'race', 'switch', '-qC', 'same', 'origin/main');
  await git('heidi', 'race-2', 'switch', '-qC', 'same', 'origin/main');
  await commit('heidi', 'race', 'same.txt', '1');
  await commit('heidi', 'race-2', 'same.txt', '2');
  const both = await Promise.allSettled(['race', 'race-2'].map((f) => git('heidi', f, 'push', '--force', 'origin', 'same')));
  assert.ok(both.some((b) => b.status === 'fulfilled'));
});

test('many pushes are merged into few packs, and whoever is behind fetches only what is new', { timeout: 600_000 }, async () => {
  await repository('many');
  for (let i = 0; i < 103; i++) {
    await commit('heidi', 'many', 'log.txt', `${i}\n`);
    await git('heidi', 'many', 'push', '-q', 'origin', 'main');
  }
  const [state] = await stored(REPOSITORY_STATE_KIND, 'many');
  const { packs } = await manifestOf(state!);
  assert.ok(packs.length > 50 && packs.length < 60, `${packs.length} packs`);
  await git('heidi', '.', 'clone', '-q', remoteOf('many'), 'many-3');
  assert.equal(await git('heidi', 'many-3', 'rev-list', '--count', 'HEAD'), '104');
  await git('heidi', 'many-3', 'fsck', '--strict');

  await commit('heidi', 'many', 'log.txt', 'the last\n');
  await git('heidi', 'many', 'push', '-q', 'origin', 'main');
  const { err } = await run('heidi', 'many-3', 'git', 'pull');
  assert.match(err, /Fetching a pack,/);
  // One who was away since before the merge has all of it too.
  await git('ivy', 'many', 'pull', '-q');
  assert.equal(await git('ivy', 'many', 'rev-parse', 'HEAD'), await git('heidi', 'many', 'rev-parse', 'HEAD'));
  await git('ivy', 'many', 'fsck', '--strict');
});

test('it does the work that a relay says it asks, and more if one refuses it for that', async () => {
  await repository('work');
  const works = async () => (await Promise.all(relayPorts.map((port) => stored(REPOSITORY_STATE_KIND, 'work', port)))).map(([state]) => workOf(state!.id));
  for (const work of await works()) assert.ok(work >= 8);
  // More than /info says, as under load.
  gates[0]!.options.extra = () => 4;
  try {
    await commit('heidi', 'work', 'more.txt', 'more');
    await git('heidi', 'work', 'push', '-q', 'origin', 'main');
    for (const work of await works()) assert.ok(work >= 12, 'every home has the same');
    await run('ivy', 'work', 'git', 'ankh', 'issue', 'It takes work');
  } finally {
    delete gates[0]!.options.extra;
  }
});

test('what a clone has seen is never taken back, and a file that was changed is refused', async () => {
  await repository('back');
  const [old] = await stored(REPOSITORY_STATE_KIND, 'back');
  await commit('heidi', 'back', 'fix.txt', 'a fix');
  await git('heidi', 'back', 'push', '-q', 'origin', 'main');
  await git('ivy', 'back', 'fetch', '-q');

  // A relay that shows only the old state, as the only home.
  const fake = createRelay({ url: 'https://localhost', port: 0, host: '127.0.0.1', database: ':memory:' });
  await fake.listen();
  closing.push(() => fake.close());
  const { port } = fake.address();
  const [keyRecord] = await stored(KEY_KIND, heidi.issue(0).slot!);
  for (const r of [keyRecord!, old!]) await send(port, r);
  const [real] = relayPorts;
  const other = relayPorts[1];
  relayPorts.splice(0, 2, port, port);
  try {
    await assert.rejects(git('ivy', 'back', 'fetch'), /seen already/);
  } finally {
    relayPorts.splice(0, 2, real!, other!);
  }

  // A home that's down doesn't stop anyone from reading, but does from pushing.
  down.add(0);
  try {
    await git('ivy', 'back', 'fetch', '-q');
    await commit('heidi', 'back', 'more.txt', 'more');
    await assert.rejects(git('heidi', 'back', 'push', 'origin', 'main'));
  } finally {
    down.delete(0);
  }
  await git('heidi', 'back', 'push', '-q', 'origin', 'main');

  const { packs } = await manifestOf((await stored(REPOSITORY_STATE_KIND, 'back'))[0]!);
  const at = filePorts.slice();
  const liar = createHttp((_, res) => { downloads++; res.end(Buffer.alloc(packs.at(-1)!.size)); });
  await new Promise<void>((done) => liar.listen(0, '127.0.0.1', done));
  closing.push(() => liar.close());
  filePorts.fill((liar.address() as AddressInfo).port);
  try {
    await assert.rejects(git('ivy', 'back', 'fetch'), /not the bytes/);
    assert.ok(downloads > 0);
  } finally {
    filePorts.splice(0, 2, ...at);
  }
});

test('large pushes go in several packs, under what the file servers take', async () => {
  await repository('large');
  for (const name of ['a', 'b', 'c']) {
    // Bytes that don't compress.
    writeFileSync(join(dir, 'heidi/large', name), randomBytes(9_000_000));
  }
  await git('heidi', 'large', 'add', '.');
  await git('heidi', 'large', 'commit', '-qm', 'Large files');
  await git('heidi', 'large', 'push', '-q', 'origin', 'main');
  const { packs } = await manifestOf((await stored(REPOSITORY_STATE_KIND, 'large'))[0]!);
  assert.ok(packs.length >= 3);
  assert.ok(packs.every((p) => p.size < 16_777_216));
  await git('ivy', 'large', 'pull', '-q');
  await git('ivy', 'large', 'fsck', '--strict');
});

test('a name stands for whoever has it, and then for the address that was found', async () => {
  await git('heidi', '.', 'init', '-q', 'named');
  const url = 'ankh://heidi@heidi.example/lantern';
  const says = (identity: string) => async (asked: string) => {
    assert.equal(asked, 'https://heidi.example/.well-known/ankh.json?name=heidi');
    return { names: { heidi: identity }, relays: { [heidi.identity]: ['https://relay.example.com'] } };
  };
  const was = { dir: process.env.GIT_DIR };
  process.env.GIT_DIR = join(dir, 'heidi/named/.git');
  try {
    const found = { address: addressOf('lantern'), hints: ['https://relay.example.com'] };
    assert.deepEqual(await resolve(url, says(heidi.identity)), found);
    assert.deepEqual(await resolve(url, says(ivy.identity)), found, 'though the domain gave the name to someone else');
    assert.deepEqual(await resolve(url, () => Promise.reject(new Error('gone'))), { ...found, hints: [] });
    await assert.rejects(resolve('ankh://ivy@heidi.example/lantern', async () => ({ names: {} })), /nobody by the name/);
    await assert.rejects(resolve('ankh://heidi.example', says(heidi.identity)), /neither/);
  } finally {
    if (was.dir === undefined) delete process.env.GIT_DIR;
    else process.env.GIT_DIR = was.dir;
  }
});

test('a pull request comes in packs of its author\'s, is changed by editing it, and is merged', async () => {
  await repository('pulls');
  const ankh = async (who: string, ...args: string[]) => (await run(who, 'pulls', 'git', 'ankh', ...args)).out;
  await git('ivy', 'pulls', 'switch', '-qc', 'small');
  await commit('ivy', 'pulls', 'small.txt', 'small');
  const made = await ankh('ivy', 'request', 'Draw it small', '-m', 'As it says.');
  const id = made.split('/').at(-1)!;
  assert.equal(await ankh('heidi', 'list'), `${id}\tpull request\topen\tDraw it small`);

  // Heidi's repository gets the commits from Ivy's pack, without having heard of them.
  await ankh('heidi', 'fetch', id);
  assert.equal(await git('heidi', 'pulls', 'rev-parse', `refs/ankh/${id}`), await git('ivy', 'pulls', 'rev-parse', 'HEAD'));

  const changed = await commit('ivy', 'pulls', 'small.txt', 'smaller');
  assert.equal(await ankh('ivy', 'request', '--update', id), made, 'its address stays');
  await ankh('heidi', 'fetch', id);
  assert.equal(await git('heidi', 'pulls', 'rev-parse', `refs/ankh/${id}`), changed);

  // Its commits written anew.
  await git('ivy', 'pulls', 'reset', '-q', '--hard', 'origin/main');
  const anew = await commit('ivy', 'pulls', 'small.txt', 'smallest');
  await ankh('ivy', 'request', '--update', id);
  await ankh('heidi', 'fetch', id);
  assert.equal(await git('heidi', 'pulls', 'rev-parse', `refs/ankh/${id}`), anew);

  await git('heidi', 'pulls', 'merge', '-q', '--no-ff', '-m', 'Merge', `refs/ankh/${id}`);
  await git('heidi', 'pulls', 'push', '-q', 'origin', 'main');
  await assert.rejects(ankh('ivy', 'merged', id), /signer/, 'only the repository\'s author says so');
  await ankh('heidi', 'merged', id);
  const [status] = await stored(ISSUE_STATUS_KIND, '');
  assert.deepEqual([status!.body.status, status!.body.commit], ['merged', await git('heidi', 'pulls', 'rev-parse', 'HEAD')]);
  await git('ivy', 'pulls', 'fetch', '-q');
  assert.equal(await git('ivy', 'pulls', 'merge-base', anew, 'origin/main'), anew);

  const issue = (await ankh('ivy', 'issue', 'It is dark')).split('/').at(-1)!;
  assert.equal(await ankh('heidi', 'list'), `${issue}\tissue\topen\tIt is dark`);
  await ankh('heidi', 'close', issue);
  assert.equal(await ankh('ivy', 'list'), '');
  await ankh('heidi', 'reopen', issue);
  assert.equal(await ankh('ivy', 'list'), `${issue}\tissue\topen\tIt is dark`);
});

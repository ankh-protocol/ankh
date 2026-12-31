// Git itself, with the helper, against relays and a signer on its socket: what each file of
// tests here has one of, so that they run at the same time.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  createKeyRecord, createRecord, formatAddress, HOMES_KIND, parseRepositoryManifest, publishRequest, REPOSITORY_KIND, standardKinds, timestamp,
  type AnkhRecord, type Gatekeeper, type GitFile,
} from '../../ref/src/index.ts';
import { makeIdentity } from '../../ref/test/helpers.ts';
import { Servers } from './servers.ts';

export const dir = mkdtempSync(join(tmpdir(), 'ankh-git-'));
export const servers = new Servers(dir);
after(async () => {
  await servers.close();
  rmSync(dir, { recursive: true, force: true });
});

export const heidi = makeIdentity('git-helper/heidi');
export const ivy = makeIdentity('git-helper/ivy');

export let relays: string[];
export let files: string[];
/** What a relay has, asked without the proxy. */
export let relayPorts: number[];
export const down = new Set<number>();
export const gates: Gatekeeper[] = [];
/** What a test may change: where files are, and how many packs are merged, sooner than after the hundred that it takes. */
export const now = { filePort: 0, mostPacks: '' };
const environment = (who: string) => ({
  ANKH_TEST_MOST_PACKS: now.mostPacks, NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE,
  PATH: `${join(dir, 'bin')}:${process.env.PATH}`, HOME: join(dir, who), XDG_DATA_HOME: join(dir, who, 'data'), ANKH_SIGNER_SOCKET: join(dir, `${who}.sock`),
  NODE_EXTRA_CA_CERTS: join(dir, 'cert.pem'), GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0',
});

/** Runs a command as someone, in a folder of theirs. Rejects with what it wrote if it fails. */
export const run = (who: string, folder: string, command: string, ...args: string[]): Promise<{ out: string; err: string }> =>
  new Promise((done, failed) => execFile(command, args, { cwd: join(dir, who, folder), env: environment(who), maxBuffer: 1 << 26 }, (e, out, err) => (e ? failed(new Error(`${command} ${args.join(' ')}\n${out}${err}`)) : done({ out: out.trim(), err }))));
export const git = async (who: string, folder: string, ...args: string[]) => (await run(who, folder, 'git', ...args)).out;
export const commit = async (who: string, folder: string, name: string, text: string) => {
  writeFileSync(join(dir, who, folder, name), text);
  await git(who, folder, 'add', '.');
  await git(who, folder, 'commit', '-qm', `Write ${name}`);
  return git(who, folder, 'rev-parse', 'HEAD');
};

export const send = async (port: number, record: AnkhRecord) => {
  const res = await fetch(`http://127.0.0.1:${port}/records`, { method: 'POST', body: JSON.stringify(publishRequest(record, standardKinds)), headers: { 'Content-Type': 'application/json' } });
  assert.ok(res.ok, await res.text());
};
export const stored = async (kind: string, slot: string, port = relayPorts[0]!): Promise<AnkhRecord[]> => {
  const res = await fetch(`http://127.0.0.1:${port}/query`, { method: 'POST', body: JSON.stringify({ where: { kind, ...(slot ? { slot } : {}) } }), headers: { 'Content-Type': 'application/json' } });
  return ((await res.json()) as { records: AnkhRecord[] }).records;
};
export const manifestOf = async (state: AnkhRecord) => {
  const file = state.body.manifest as unknown as GitFile;
  const res = await fetch(`http://127.0.0.1:${now.filePort}/files/${file.cid}`);
  return parseRepositoryManifest(new Uint8Array(await res.arrayBuffer()), file);
};

before(async () => {
  mkdirSync(join(dir, 'bin'));
  for (const [name, file] of [['git-remote-ankh', 'remote.ts'], ['git-ankh', 'main.ts']] as const) {
    writeFileSync(join(dir, 'bin', name), `#!/bin/sh\nexec ${process.execPath} ${fileURLToPath(new URL(`../src/${file}`, import.meta.url))} "$@"\n`);
    chmodSync(join(dir, 'bin', name), 0o755);
  }

  relayPorts = [0, 0];
  relays = [];
  for (const i of [0, 1]) {
    const { url, relay } = await servers.relay(() => (down.has(i) ? 1 : relayPorts[i]!));
    gates.push(relay.gate);
    relayPorts[i] = relay.address().port;
    relays.push(url);
  }
  const { url, port } = await servers.files(() => now.filePort, { dir: join(dir, 'files'), maxBytes: 16_777_216 });
  now.filePort = port;
  files = [url];

  for (const [who, identity] of [['heidi', heidi], ['ivy', ivy]] as const) {
    mkdirSync(join(dir, who));
    await servers.signer(who, identity);
    for (const [k, v] of [['user.name', who], ['user.email', `${who}@example.com`], ['init.defaultBranch', 'main'], ['ankh.relay', relays[1]!], ['advice.detachedHead', 'false'], ['gc.auto', '0']] as const) execFileSync('git', ['config', '--global', k, v], { env: environment(who) });
    const time = timestamp(Date.now());
    const homes = createRecord({ author: identity.identity, signer: identity.signing(0), kind: HOMES_KIND, slot: '', published: time, updated: time, body: { relays: [...files, ...relays] } });
    const keyRecord = createKeyRecord({ root: identity.root, key: identity.signing(0).key, updated: time, bits: { hashwx: 8 } });
    for (const port of relayPorts) {
      await send(port, keyRecord);
      await send(port, homes);
    }
  }
});

export const addressOf = (slot: string) => formatAddress(heidi.identity, REPOSITORY_KIND, slot);
export const remoteOf = (slot: string) => `ankh::${addressOf(slot)}`;

/** A repository of Heidi's with a commit in it, pushed, and a clone of Ivy's. */
export async function repository(slot: string): Promise<void> {
  mkdirSync(join(dir, 'heidi', slot));
  await git('heidi', slot, 'init', '-q');
  await commit('heidi', slot, 'README.md', '# Lantern\n'.repeat(200));
  await git('heidi', slot, 'remote', 'add', 'origin', remoteOf(slot));
  await git('heidi', slot, 'push', '-q', '-u', 'origin', 'main');
  await git('ivy', '.', 'clone', '-q', remoteOf(slot), slot);
}

// Cloning, pushing, and two people pushing at once.

import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { formatLink, REPOSITORY_KIND, REPOSITORY_STATE_KIND } from '../../ref/src/index.ts';
import { resolve } from '../src/repository.ts';
import { addressOf, commit, dir, files, git, heidi, ivy, manifestOf, relayPorts, relays, remoteOf, repository, stored } from './world.ts';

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
  await git('heidi', '.', 'clone', '-q', remoteOf('race'), 'race-2');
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

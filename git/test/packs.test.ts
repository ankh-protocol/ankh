// How what is pushed is packed, and the work that relays ask for it.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPOSITORY_STATE_KIND, workOf } from '../../ref/src/index.ts';
import { commit, dir, gates, git, manifestOf, now, relayPorts, remoteOf, repository, run, stored } from './world.ts';

test('many pushes are merged into few packs, and whoever is behind fetches only what is new', async (t) => {
  now.mostPacks = '6';
  t.after(() => (now.mostPacks = ''));
  await repository('many');
  for (let i = 0; i < 7; i++) {
    await commit('heidi', 'many', 'log.txt', `${i}\n`);
    await git('heidi', 'many', 'push', '-q', 'origin', 'main');
  }
  const [state] = await stored(REPOSITORY_STATE_KIND, 'many');
  const { packs } = await manifestOf(state!);
  assert.equal(packs.length, 5, 'the first four of eight are one');
  await git('heidi', '.', 'clone', '-q', remoteOf('many'), 'many-3');
  assert.equal(await git('heidi', 'many-3', 'rev-list', '--count', 'HEAD'), '8');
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
  const works = async () => (await Promise.all(relayPorts.map((port) => stored(REPOSITORY_STATE_KIND, 'work', port)))).map(([state]) => workOf(state!, 'hashwx'));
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

test('large pushes go in several packs, under what the relays take', async () => {
  await repository('large');
  for (const name of ['a', 'b']) {
    // Bytes that don't compress.
    writeFileSync(join(dir, 'heidi/large', name), randomBytes(9_000_000));
  }
  await git('heidi', 'large', 'add', '.');
  await git('heidi', 'large', 'commit', '-qm', 'Large files');
  await git('heidi', 'large', 'push', '-q', 'origin', 'main');
  const { packs } = await manifestOf((await stored(REPOSITORY_STATE_KIND, 'large'))[0]!);
  assert.ok(packs.length >= 2);
  assert.ok(packs.every((p) => p.size < 16_777_216));
  await git('ivy', 'large', 'pull', '-q');
  await git('ivy', 'large', 'fsck', '--strict');
});

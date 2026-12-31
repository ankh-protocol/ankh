// Pull requests and issues, and what a relay can't do to those who have cloned.

import assert from 'node:assert/strict';
import { createServer as createHttp } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { ISSUE_STATUS_KIND, REPOSITORY_STATE_KIND, SIGNING_KEY_KIND } from '../../ref/src/index.ts';
import { createRelay } from '../../relay/src/index.ts';
import { commit, down, git, heidi, manifestOf, now, relayPorts, repository, run, send, servers, stored } from './world.ts';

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

test('what a clone has seen is never taken back, and a file that was changed is refused', async () => {
  await repository('back');
  const [old] = await stored(REPOSITORY_STATE_KIND, 'back');
  await commit('heidi', 'back', 'fix.txt', 'a fix');
  await git('heidi', 'back', 'push', '-q', 'origin', 'main');
  await git('ivy', 'back', 'fetch', '-q');

  // A relay that shows only the old state, as the only home.
  const fake = createRelay({ url: 'https://localhost', port: 0, host: '127.0.0.1', database: ':memory:' });
  await fake.listen();
  servers.closing.push(() => fake.close());
  const { port } = fake.address();
  const [keyRecord] = await stored(SIGNING_KEY_KIND, heidi.issue(0).slot!);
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
  const at = now.filePort;
  let downloads = 0;
  const liar = createHttp((_, res) => { downloads++; res.end(Buffer.alloc(packs.at(-1)!.size)); });
  await new Promise<void>((done) => liar.listen(0, '127.0.0.1', done));
  servers.closing.push(() => liar.close());
  now.filePort = (liar.address() as AddressInfo).port;
  try {
    await assert.rejects(git('ivy', 'back', 'fetch'), /not the bytes/);
    assert.ok(downloads > 0);
  } finally {
    now.filePort = at;
  }
});

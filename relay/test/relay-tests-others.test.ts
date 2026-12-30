// The tests of any relay, on relays that differ from others as they may.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SIGNING_KEY_KIND } from '../../ref/src/index.ts';
import { run, titleOf, told } from './tested.ts';

test('a relay for files alone passes those that are about it', async () => {
  const { results } = await run({ publish: [{ where: { kind: SIGNING_KEY_KIND } }] });
  assert.deepEqual(told(results, 'fail', 'warn'), []);
  const passed = results.filter((r) => r.state === 'pass').map(titleOf);
  for (const title of ['Says unsupported of queries, if it’s for files alone', 'Keeps a file, gives it to anyone, lists it, and deletes it', 'Has the protocol’s own kinds, and serves their exact bytes']) assert.ok(passed.includes(title), title);
});

test('one that asks everyone for a token and for work, and stores no files, passes too', async () => {
  const { results } = await run({ files: false, auth: { read: true, work: { hashwx: 4 } }, publish: [{ where: {}, work: { hashwx: 4 } }] });
  assert.deepEqual(told(results, 'fail'), []);
  assert.deepEqual(told(results, 'warn').map((s) => s.replace(/:.*/s, '')), ['Stores files as well as records']);
});

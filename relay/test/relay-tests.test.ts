// The tests of any relay, from outside (../../ref/src/relay-tests/): this one passes them.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { relayUrlFrom } from '../../ref/src/address.ts';
import { RELAY_TESTS, testRelay } from '../../ref/src/relay-tests/index.ts';
import { run, told } from './tested.ts';

test('this relay passes them all, and nothing is left of what they published', async () => {
  const { results, tester, left } = await run();
  assert.deepEqual(told(results, 'fail', 'warn'), []);
  assert.deepEqual(told(results, 'skip').map((s) => s.replace(/:.*/s, '')), ['Is at an https URL', 'Says unsupported of requests about files, if it stores none', 'Says unsupported of queries, if it’s for files alone', 'Says unsupported at /live, if it has no live channels']);
  assert.equal(results.length, RELAY_TESTS.flatMap((g) => g.tests).length);
  assert.deepEqual(tester.idle, [], 'a query that finds nothing would pass at a relay that never finds anything');
  // Two erasures, and the deletion of what was published after one.
  assert.equal(left, 3);
});

test('what isn’t a relay is told at once', async () => {
  await assert.rejects(testRelay('http://127.0.0.1:9/'), /got no answer/);
});

test('a relay’s URL, from what someone types', () => {
  for (const [typed, url] of [['relay.example.com', 'https://relay.example.com/'], [' https://Relay.example.com/ ', 'https://relay.example.com/'], ['localhost:8080', 'http://localhost:8080/'], ['http://127.0.0.1:1', 'http://127.0.0.1:1/'], ['relay7example.onion', 'http://relay7example.onion/'], ['https://relay7example.onion', 'https://relay7example.onion/']]) assert.equal(relayUrlFrom(typed!), url);
  for (const bad of ['', 'http://relay.example.com', 'wss://relay.example.com', 'https://relay.example.com/?x', 'https://relay.example.com/ankh', 'https://a@relay.example.com', 'http://localhost.example.com', 'http://onion.example.com', 'http://relay.onion.example.com']) assert.throws(() => relayUrlFrom(bad), bad);
});

test('each test is about a section that there is', () => {
  const dir = new URL('../../spec/', import.meta.url);
  const sections = new Set(
    readdirSync(dir).flatMap((f) => [...readFileSync(new URL(f, dir), 'utf8').matchAll(/^#{2,3} (\d+(\.\d+)?)\.? /gm)].map((m) => `${f.slice(0, 2)} §${m[1]}`)),
  );
  for (const [section, title] of RELAY_TESTS.flatMap((g) => g.tests)) assert.ok(sections.has(section), `${section}: ${title}`);
  const titles = RELAY_TESTS.flatMap((g) => g.tests.map(([, title]) => title));
  assert.equal(new Set(titles).size, titles.length);
});

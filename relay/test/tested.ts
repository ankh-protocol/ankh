// Runs the tests of any relay (../../ref/src/relay-tests/) on one of its own.

import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SIGNING_KEY_KIND } from '../../ref/src/index.ts';
import { RELAY_TESTS, testRelay, type TestRelayOptions, type TestResult } from '../../ref/src/relay-tests/index.ts';
import { key, root, T0 } from '../../ref/test/helpers.ts';
import type { Tester } from '../../ref/src/relay-tests/tester.ts';
import { createRelay } from '../src/server.ts';

export const titleOf = (r: TestResult) => RELAY_TESTS[r.group]!.tests[r.test]![1];
export const told = (results: TestResult[], ...states: string[]) => results.filter((r) => states.includes(r.state)).map((r) => `${titleOf(r)}: ${r.why}`);

/** Runs the tests on a relay of its own, whose clock they can set forward. */
export async function run(config: Parameters<typeof createRelay>[0] = {}, o: TestRelayOptions = {}): Promise<{ results: TestResult[]; tester: Tester; left: number }> {
  const dir = mkdtempSync(join(tmpdir(), 'ankh-relay-tests-'));
  const port = await new Promise<number>((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as AddressInfo).port;
      s.close(() => done(p));
    });
  });
  let ahead = 0;
  // From the same time in every run, until the tests start: so their key records are the same ones, already signed.
  let from: number | undefined;
  const now = () => T0 + ahead + (from === undefined ? 0 : Date.now() - from);
  const keys = { root: (name: string) => root(`relay-tests/${name}`), key: (name: string) => key(`relay-tests/${name}`) };
  const url = `http://127.0.0.1:${port}/`;
  const relay = createRelay({ port, url, path: '/ankh', database: join(dir, 'relay.db'), heartbeat: 1, live: {}, ...config, auth: { work: { hashwx: 0 }, ...config.auth } }, now);
  relay.server.keepAliveTimeout = 0;
  await relay.listen();
  let tester: Tester | undefined;
  try {
    const sleep = async (ms: number) => {
      ahead += Math.max(0, ms);
      relay.schedule.run();
    };
    const results = await testRelay(url, { now, sleep, keys, onTester: (t) => ((tester = t), (from = Date.now())), ...o });
    const { ann, ben } = await tester!.people();
    const left = tester!.filesAlone ? 0 : (await tester!.pages({ where: { author: { $in: [ann.identity, ben.identity].sort() }, kind: { $ne: SIGNING_KEY_KIND } }, versions: 'all' })).records.length;
    return { results, tester: tester!, left };
  } finally {
    await relay.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

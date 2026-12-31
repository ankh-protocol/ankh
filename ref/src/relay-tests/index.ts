// Tests of any relay, from outside, for whether it does as the specification
// says. Whoever runs them needs nothing of the relay but its URL.
//
// They publish as people made for the tests, records of kinds made for them,
// which expire within a day, and delete them at the end.

import { files, live, push, scheduling, tokens } from './access.ts';
import { about, always, definitions, http } from './basics.ts';
import { counting, joining, querying, streaming, idle } from './queries.ts';
import { clearUp, deleting, fleeting, leaving, publishing, versions } from './records.ts';
import { Fail, Skip, Tester, type TesterOptions } from './tester.ts';

/** A test: the section of the specification it's about, what a relay does, and how to see that. One of what it only SHOULD do is marked so. */
export type Test = [section: string, title: string, run: (t: Tester) => Promise<void>, level?: 'should'];

export interface TestGroup {
  title: string;
  tests: Test[];
}

/** In the order they're shown. Those of the first group run first, and those of the last two last. */
export const RELAY_TESTS: readonly TestGroup[] = [
  { title: 'What it says of itself', tests: about },
  { title: 'HTTP', tests: http },
  { title: 'Kinds', tests: definitions },
  { title: 'Publishing', tests: publishing },
  { title: 'Versions', tests: versions },
  { title: 'Queries', tests: querying },
  { title: 'Joins and includes', tests: joining },
  { title: 'Counts', tests: counting },
  { title: 'Subscriptions', tests: streaming },
  { title: 'Signing in and readers', tests: tokens },
  { title: 'Scheduled records', tests: scheduling },
  { title: 'Push notifications', tests: push },
  { title: 'Files', tests: files },
  { title: 'Live channels', tests: live },
  { title: 'Deletion', tests: deleting },
  { title: 'Expiry and erasure', tests: leaving },
  { title: 'All its answers', tests: always },
];

/** `warn`: it doesn't do what a relay only SHOULD. `skip`: it can't be told. */
export type TestState = 'pass' | 'fail' | 'warn' | 'skip';

export interface TestResult {
  /** Its group's place, and its own in that. */
  group: number;
  test: number;
  state: TestState;
  /** What's wrong, or why it can't be told. */
  why?: string;
}

export interface TestRelayOptions extends TesterOptions {
  onResult?: (r: TestResult) => void;
  /** Once nothing is left to test, but what was published still is to be deleted. */
  onClearing?: () => void;
  /** For the tests of the tests. */
  onTester?: (t: Tester) => void;
}

/** How many tests run at once: each mostly waits for answers. */
const AT_ONCE = 5;

/**
 * Tests the relay at a base URL (07 §1.1). Once `signal` is aborted no other
 * test starts, and it only clears up. Throws `Fail` if nothing there answers
 * as a relay does.
 */
export async function testRelay(url: string, o: TestRelayOptions = {}): Promise<TestResult[]> {
  const t = new Tester(url, o);
  o.onTester?.(t);
  const results: TestResult[] = [];
  const stopped = () => o.signal?.aborted ?? false;

  const run = async (group: number, test: number) => {
    const [, , body, level] = RELAY_TESTS[group]!.tests[test]!;
    let r: TestResult = { group, test, state: 'pass' };
    try {
      await body(t);
    } catch (e) {
      const why = (e as Error).message;
      if (e instanceof Skip) r = { group, test, state: 'skip', why };
      else r = { group, test, state: level === 'should' ? 'warn' : 'fail', why: e instanceof Fail ? why : `Its answer couldn’t be read: ${why}` };
    }
    // What failed because it was stopped says nothing of the relay.
    if (stopped()) return;
    results.push(r);
    o.onResult?.(r);
  };
  const inTurn = async (group: number) => {
    for (let test = 0; test < RELAY_TESTS[group]!.tests.length && !stopped(); test++) await run(group, test);
  };

  await inTurn(0);
  // Not a relay, or none that can be reached: a hundred more failures would say nothing.
  const first = results[0];
  if (first?.state === 'fail') throw new Fail(first.why!);
  try {
    const last = RELAY_TESTS.length - 2;
    if (!t.filesAlone && !stopped()) for (const slow of [fleeting, idle]) void slow(t).catch(() => {});
    const waiting = RELAY_TESTS.flatMap((g, group) => (group > 0 && group < last ? g.tests.map((_, test) => [group, test] as const) : []));
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let next; !stopped() && (next = waiting.shift()); ) await run(...next);
      }),
    );
    await inTurn(last);
    await inTurn(last + 1);
  } finally {
    o.onClearing?.();
    t.finish();
    await clearUp(t).catch(() => {});
  }
  return results;
}

/** A relay's base URL in its one form (07 §1.1), from what someone typed. Throws if it can't be one. */
export function relayUrlFrom(typed: string): string {
  const s = typed.trim();
  const local = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])(?=[:/]|$)/i;
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `${local.test(s) ? 'http' : 'https'}://${s}`);
  } catch {
    throw new Error('That isn’t a URL. A relay’s is like https://relay.example.com.');
  }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local.test(u.host))) throw new Error('A relay is at an https URL.');
  if (u.username || u.password || u.search || u.hash) throw new Error('A relay’s URL has no user, query or fragment.');
  return u.href.replace(/\/+$/, '');
}

export { Fail as RelayTestError } from './tester.ts';

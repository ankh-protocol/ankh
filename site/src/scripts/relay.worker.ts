// Tests a relay (ref/src/relay-tests/), in a worker of its own: it signs a lot, and goes on to clear up when its page is left.

import { relayUrlFrom } from '../../../ref/src/address.ts';
import { testRelay, type TestResult } from '../../../ref/src/relay-tests/index.ts';

/** What it's told: a URL to test the relay at, and later perhaps to stop. */
export type Asked = { test: string } | { stop: true };
/** What it tells: which relay it is, each result, that it's clearing up, and that it's done, or why it couldn't. */
export type Told = { url: string } | { result: TestResult } | { clearing: true } | { done: true } | { error: string };

const tell = (x: Told) => postMessage(x);
const stop = new AbortController();

addEventListener('message', async ({ data }: MessageEvent<Asked>) => {
  if ('stop' in data) return stop.abort();
  try {
    const url = relayUrlFrom(data.test);
    tell({ url });
    await testRelay(url, { signal: stop.signal, onResult: (result) => tell({ result }), onClearing: () => tell({ clearing: true }) });
    tell({ done: true });
  } catch (e) {
    tell({ error: (e as Error).message });
  }
});

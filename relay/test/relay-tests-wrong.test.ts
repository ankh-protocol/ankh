// The tests of any relay fail one that does wrong.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INFO_PATH, isObject } from '../../ref/src/index.ts';
import { run, titleOf } from './tested.ts';

/** Changes what a relay answers, before it's seen. */
const answering =
  (change: (path: string, body: Record<string, unknown>, headers: Headers, status: number) => number | void): typeof fetch =>
  async (input, init) => {
    const res = await fetch(input, init);
    const type = res.headers.get('content-type') ?? '';
    if (!type.includes('json') || init?.method === 'HEAD' || res.status === 304) return res;
    const text = await res.text();
    const headers = new Headers(res.headers);
    const body: unknown = JSON.parse(text);
    if (!isObject(body)) return new Response(text, { status: res.status, headers });
    const before = JSON.stringify(body);
    const status = change(String(input), body, headers, res.status) ?? res.status;
    return new Response(JSON.stringify(body) === before ? text : JSON.stringify(body), { status, headers });
  };

test('a relay that does wrong fails', async () => {
  let gone: unknown;
  const { results } = await run({}, {
    fetch: answering((url, body, headers, status) => {
      headers.delete('access-control-expose-headers');
      if (Array.isArray(body.records)) {
        body.records.reverse();
        gone ??= body.records.pop();
      }
      if (typeof body.count === 'number') body.count++;
      if (body.duplicate) delete body.duplicate;
      if (isObject(body.error) && body.error.code === 'conflict') delete body.error.current;
      if (isObject(body.error) && body.error.code === 'too-large') return 500;
      if (url.endsWith(INFO_PATH)) body.limits = { maxLimit: 5 };
      return status;
    }),
  });
  const failed = results.filter((r) => r.state === 'fail').map(titleOf);
  for (const title of [
    'What it says there is in the form it should be, and no limit is under the least',
    'Says that it has a record already: 200, and duplicate',
    'With replaces null, takes a record only if nothing is at its address',
    'Refuses a definition over maxDefinitionBytes as too-large',
    'Sorts by any time or sortable field, those that tie by published and id',
    'Counts what a query matches, and the authors of it with distinct',
    'Every answer had the headers that let web pages read it, errors too',
    'It never failed',
  ]) assert.ok(failed.includes(title), `passed, or was skipped: ${title}`);
});

test('tests that are stopped end, and clear up', async () => {
  const stop = new AbortController();
  const { results, left } = await run({}, { signal: stop.signal, onResult: (r) => r.group > 2 && stop.abort() });
  assert.ok(results.length < 40, String(results.length));
  assert.equal(left, 2);
});

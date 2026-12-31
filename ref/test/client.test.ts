// 07 §1.2: a client finds a relay's endpoints by its information document.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RelayClient } from '../src/client.ts';
import { INFO_PATH } from '../src/info.ts';

const RELAY = 'https://example.com/';

/** A client of a relay that answers as `answers` says, by path, and what it asked. */
function clientOf(answers: Record<string, () => Response>) {
  const asked: string[] = [];
  const client = new RelayClient(RELAY, async (url, init) => {
    const { origin, pathname } = new URL(String(url));
    assert.equal(`${origin}/`, RELAY);
    assert.equal(init?.redirect, pathname === INFO_PATH ? 'error' : undefined);
    asked.push(pathname);
    return answers[pathname]?.() ?? new Response('<h1>Not found</h1>', { status: 404 });
  });
  return { client, asked };
}

const page = () => Response.json({ records: [] });
const query = { where: {} };

test('the document is fetched first, and once, and all else is after its path', async () => {
  const { client, asked } = clientOf({ [INFO_PATH]: () => Response.json({ path: '/ankh' }), '/ankh/query': page });
  await Promise.all([client.query(query), client.query(query)]);
  await client.query(query);
  assert.deepEqual(asked, [INFO_PATH, '/ankh/query', '/ankh/query', '/ankh/query']);
  assert.equal(await client.base(), `${RELAY}ankh`);
});

test('where there is no valid document, nothing else is asked, and it is asked for again', async () => {
  let document: unknown = {};
  const { client, asked } = clientOf({ [INFO_PATH]: () => Response.json(document), '/query': page });
  await assert.rejects(client.query(query), /path/);
  assert.deepEqual(asked, [INFO_PATH]);
  document = { path: '' };
  await client.query(query);
  assert.deepEqual(asked, [INFO_PATH, INFO_PATH, '/query']);
});

test('a 404 that is not the relay\'s own means that its path may have changed', async () => {
  let path = '/old';
  let missing = false;
  const { client, asked } = clientOf({
    [INFO_PATH]: () => Response.json({ path }),
    '/new/query': () => (missing ? Response.json({ error: { code: 'not-found' } }, { status: 404 }) : page()),
  });
  await assert.rejects(client.query(query));
  path = '/new';
  await client.query(query);
  missing = true;
  await assert.rejects(client.query(query), { code: 'not-found' });
  missing = false;
  await client.query(query);
  assert.deepEqual(asked, [INFO_PATH, '/old/query', INFO_PATH, '/new/query', '/new/query', '/new/query']);
});

test('one that stops waiting does not stop it for others', async () => {
  const { client } = clientOf({ [INFO_PATH]: () => Response.json({ path: '' }), '/query': page });
  const off = new AbortController();
  const [a, b] = [client.query(query, { signal: off.signal }), client.query(query)];
  off.abort();
  await assert.rejects(a, { name: 'AbortError' });
  await b;
});

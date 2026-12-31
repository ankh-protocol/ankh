// docs/sign-in.md: the page's code, run as it's written against this implementation's signer
// and a service, signs someone in, also when the service lacks their key record.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { authenticateHeader, checkToken, ServiceKeys } from '../src/auth.ts';
import { AUTH_DEFINITION, AUTH_KIND, SIGNING_KEY_DEFINITION } from '../src/kinds.ts';
import { AnkhSigner, type Permission } from '../src/signer.ts';
import { makeIdentity } from './helpers.ts';

const ivy = makeIdentity('several/ivy');
const GUIDE = readFileSync(new URL('../../docs/sign-in.md', import.meta.url), 'utf8');
const CODE = GUIDE.match(/```ts\n([\s\S]*?)```/)![1]!;
const run = new (Object.getPrototypeOf(async () => {}).constructor)('window', 'fetch', 'AUTH', 'authDefinition', 'signingKeyDefinition', `${CODE}\nreturn answer`) as (...given: unknown[]) => Promise<Response>;

test('the page\'s code signs someone in, and sends their key record only if it\'s lacking', async () => {
  const url = 'https://example.com/';
  const permissions: Permission[][] = [];
  const signer = new AnkhSigner([{ identity: ivy.identity, signer: ivy.signing(0), keyRecords: [ivy.issue(0)] }], {
    connect: async (asked) => (permissions.push(asked.permissions), { identity: ivy.identity, permissions: asked.permissions }),
    allow: async () => assert.fail('it was allowed when it connected'),
  });
  const window = {
    ankh: {
      signer: async (request: object) => {
        const answer = await signer.answer({ name: 'https://example.com' }, request);
        if ('error' in answer) throw Object.assign(new Error(answer.error.message), answer.error);
        return answer.result;
      },
    },
  };

  const keys = new ServiceKeys();
  const requests: string[] = [];
  const fetch = async (to: string, o: { method: string; headers: Record<string, string>; body?: string }) => {
    const target = new URL(to).pathname;
    requests.push(target);
    if (target === '/ankh/records') return new Response(null, { status: keys.receive(JSON.parse(o.body!)).result.ok ? 201 : 400 });
    const r = checkToken(o.headers.Authorization, { url, now: Date.now(), request: { method: o.method, target }, keyRecords: keys.keyRecords })!;
    if (r.ok) return new Response(r.author);
    const missing = r.code === 'key-missing' ? { error: r.code, key: r.key } : {};
    return new Response(r.message, { status: 401, headers: { 'WWW-Authenticate': authenticateHeader({ url, keys: `${url}ankh`, ...missing }) } });
  };

  for (const expected of [['/session', '/ankh/records', '/session'], ['/session']]) {
    requests.length = 0;
    const answer = await run(window, fetch, AUTH_KIND, AUTH_DEFINITION, SIGNING_KEY_DEFINITION);
    assert.equal(await answer.text(), ivy.identity);
    assert.deepEqual(requests, expected);
  }
  assert.deepEqual(permissions[0], [{ method: 'sign', kind: AUTH_KIND, body: { url } }]);
});

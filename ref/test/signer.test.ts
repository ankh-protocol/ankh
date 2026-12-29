// A signer (13), asked the same things over each transport by the same client,
// and what each transport does of its own.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect as openSocket, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { keySlot } from '../src/algs.ts';
import { b64u } from '../src/codec.ts';
import { createAuth } from '../src/auth.ts';
import { deriveSecret } from '../src/derive.ts';
import { encryptRecord } from '../src/encrypted.ts';
import { ALL_DEFINITIONS, AUTH_DEFINITION, AUTH_KIND, DELETION_DEFINITION, DELETION_KIND, KEY_DEFINITION, KEY_KIND, kindOf, POST_DEFINITION, POST_KIND, SPACE_KIND, WRAP_DEFINITION, WRAP_KIND, type Definition } from '../src/kinds.ts';
import { formatAddress } from '../src/address.ts';
import { AnkhSigner, MAX_MESSAGE_BYTES, readPermissions, type Permission, type Question, type User } from '../src/signer.ts';
import { browserProvider, SignerError, SocketSigner, socketClient, type CallSigner } from '../src/transports.ts';
import { validateRecord } from '../src/validate.ts';
import { at, DEFINITIONS, kem, makeIdentity, seed, T0 } from './helpers.ts';

const heidi = makeIdentity('heidi');
const NOTES = DEFINITIONS.notes as Definition;
const MLKEM = kem('signer/heidi');
const DERIVATION = seed('signer/derivation', 32);
const signerOf = heidi.signing(0);
const KEY = keySlot(heidi.identity, signerOf.key);
const REVOKED = heidi.issue(1, { revoked: 'compromised' });
const ORIGIN = 'https://app.example.com';

/** A user who allows what's asked, and what they were asked. */
function someone() {
  const asked: Question[] = [];
  const user = {
    asked,
    answers: true,
    connect: async ({ permissions }: { permissions: Permission[] }) => (user.answers ? { identity: heidi.identity, permissions } : undefined),
    allow: async (q: Question) => {
      asked.push(q);
      return user.answers;
    },
  };
  return user satisfies User;
}

const signerFor = (user: User) =>
  new AnkhSigner(
    [{ identity: heidi.identity, signer: signerOf, keyRecords: [heidi.issue(0), REVOKED], derivationKey: DERIVATION, secrets: (k) => (k === keySlot(heidi.identity, MLKEM.key) ? MLKEM.secretKey : undefined) }],
    user,
    () => T0 + 1000,
  );

const dir = mkdtempSync(join(tmpdir(), 'ankh-signer-'));
const closing: (() => void)[] = [];
after(() => {
  for (const close of closing) close();
  rmSync(dir, { recursive: true });
});

/** A signer on a real socket, and what connects to it. */
async function onSocket(signer: AnkhSigner, users: string[] = ['heidi']) {
  const path = join(dir, `${closing.length}.sock`);
  const host = new SocketSigner(signer, 'Example Signer');
  let n = 0;
  const server = createServer((s) => {
    const take = host.accept(users[Math.min(n++, users.length - 1)]!, (line) => s.write(line), () => s.destroy());
    s.on('data', take).on('error', () => {});
  });
  await new Promise<void>((done) => server.listen(path, done));
  closing.push(() => server.close());
  const raw = async () => {
    const s = openSocket(path);
    s.on('error', () => {});
    closing.push(() => s.destroy());
    await new Promise<void>((done) => s.once('connect', done));
    return s;
  };
  const client = async (secret?: string) => {
    const s = await raw();
    const c = socketClient((line) => s.write(line), secret);
    s.on('data', c.data).on('close', c.closed);
    return c;
  };
  return { raw, client };
}

const TRANSPORTS: Record<string, (user: User) => Promise<CallSigner>> = {
  'in a browser': async (user) => browserProvider(signerFor(user), ORIGIN).signer,
  'over a Unix socket': async (user) => (await (await onSocket(signerFor(user))).client()).signer,
};

const post = (content = 'Hello') => ({ kind: POST_KIND, slot: 'p6yqcueapkm3x', published: at(500), updated: at(500), client: formatAddress(heidi.identity, POST_KIND, 'lantern'), body: { content } });
const claims = { name: 'Example', url: `${ORIGIN}/about` };
const identity = heidi.identity;
/** What a request fails with. */
const failure = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    assert.ok(e instanceof SignerError && e instanceof Error, String(e));
    return { code: e.code, ...(e.key === undefined ? {} : { key: e.key }) };
  }
  return assert.fail('it was answered');
};

for (const [name, open] of Object.entries(TRANSPORTS)) {
  test(`${name}, an app connects, signs, and lets go`, async () => {
    const user = someone();
    const signer = await open(user);
    const sign = () => signer({ method: 'sign', params: { identity, record: post(), definitions: [POST_DEFINITION] } });
    assert.deepEqual(await failure(sign()), { code: 'not-found' });
    assert.deepEqual(await signer({ method: 'connect', params: { client: claims } }), { identity, keyRecord: heidi.issue(0), methods: [] });
    const record = (await sign()) as Record<string, unknown>;
    assert.deepEqual(validateRecord(record, [heidi.issue(0)]), { valid: true, signer: KEY });
    assert.deepEqual({ ...post(), author: identity, key: KEY }, (({ id: _, sig: __, ...r }) => r)(record as { id: string; sig: string }));
    assert.deepEqual(user.asked.map((q) => [q.method, q.kinds, q.deletes]), [['sign', ['post'], 0]]);
    assert.equal(await signer({ method: 'disconnect', params: { identity } }), true);
    assert.deepEqual(await failure(sign()), { code: 'not-found' });
  });

  test(`${name}, requests fail with the same errors`, async () => {
    const user = someone();
    const signer = await open(user);
    await signer({ method: 'connect', params: {} });
    const sign = (record: object, definitions: unknown = [POST_DEFINITION], more = {}) => failure(signer({ method: 'sign', params: { identity, record, definitions, ...more } }));
    const invalid = { code: 'invalid' };
    assert.deepEqual(await sign(post(), []), invalid, 'without its definition');
    assert.deepEqual(await sign(post(), [POST_DEFINITION, NOTES]), invalid, 'with another');
    assert.deepEqual(await sign(post(), [POST_DEFINITION, POST_DEFINITION]), invalid, 'with it twice');
    assert.deepEqual(await sign({ ...post(), id: KEY }), invalid);
    assert.deepEqual(await sign({ ...post(), sig: '' }), invalid);
    assert.deepEqual(await sign({ ...post(), meta: {} }), invalid);
    assert.deepEqual(await sign({ ...post(), later: 1 }), { code: 'unsupported' }, 'a member of a later version');
    assert.deepEqual(await sign({ ...post(), author: makeIdentity('ivy').identity }), invalid);
    assert.deepEqual(await sign({ ...post(), body: {} }), invalid, 'a post without content');
    assert.deepEqual(await sign({ kind: KEY_KIND, slot: KEY, published: at(1), updated: at(1), body: { publicKey: signerOf.key } }, [KEY_DEFINITION]), invalid, 'what the root signs');
    assert.deepEqual(await sign({ ...post(), key: REVOKED.slot }), { code: 'key-changed', key: KEY });
    assert.deepEqual(await failure(signer({ method: 'issue', params: { identity, publicKey: signerOf.key } })), { code: 'unsupported' });
    assert.deepEqual(await failure(signer({ method: 'toString', params: { identity } })), { code: 'unsupported' });
    assert.deepEqual(await failure(signer({ method: 'sign', params: [] })), invalid);
    assert.deepEqual(await failure(signer({ method: 'disconnect', params: {} })), invalid);
    assert.equal(user.asked.length, 0, 'and the user isn\'t asked');
    user.answers = false;
    assert.deepEqual(await sign(post()), { code: 'not-allowed' });
    assert.deepEqual(await failure(signer({ method: 'connect', params: {} })), { code: 'not-allowed' });
  });

  test(`${name}, it decrypts and derives`, async () => {
    const user = someone();
    const signer = await open(user);
    const NOTES_KIND = kindOf(NOTES);
    await signer({ method: 'connect', params: { client: claims, permissions: [{ method: 'decrypt', kind: NOTES_KIND }, { method: 'derive', info: 'settings' }], definitions: [NOTES] } });
    const fields = { notes: { text: 'Buy milk' } };
    const record = { author: identity, ...encryptRecord({ kind: NOTES_KIND, published: at(1), updated: at(1), slot: '', body: {} }, fields, NOTES, identity, MLKEM.key) };
    assert.deepEqual(await signer({ method: 'decrypt', params: { identity, record, definitions: [NOTES] } }), { fields });
    // The same app, reached by its origin or claiming it, has the same secrets.
    assert.equal(await signer({ method: 'derive', params: { identity, info: 'settings' } }), b64u.encode(deriveSecret(DERIVATION, ORIGIN, 'settings')));
    assert.equal(user.asked.length, 0);
    await signer({ method: 'derive', params: { identity, info: 'other' } });
    assert.deepEqual(user.asked.map((q) => q.info), ['other']);
    assert.deepEqual(await failure(signer({ method: 'derive', params: { identity, info: '' } })), { code: 'invalid' });
  });

  test(`${name}, permissions are narrowed by scope, and never cover deleting everything in a space`, async () => {
    const user = someone();
    const signer = await open(user);
    const url = 'https://relay.example.com';
    await signer({
      method: 'connect',
      params: { permissions: [{ method: 'sign', kind: POST_KIND }, { method: 'sign', kind: AUTH_KIND, body: { url } }, { method: 'sign', kind: DELETION_KIND }, { method: 'sign', kind: DELETION_KIND, space: true }], definitions: [POST_DEFINITION, AUTH_DEFINITION, DELETION_DEFINITION] },
    });
    const auth = (to: string) => {
      const { id: _, sig: __, ...template } = createAuth({ author: identity, signer: signerOf, url: to, now: T0 });
      return signer({ method: 'sign', params: { identity, record: template, definitions: [AUTH_DEFINITION] } });
    };
    await auth(url);
    await signer({ method: 'sign', params: { identity, record: post(), definitions: [POST_DEFINITION] } });
    const erase = (body: object, definitions: Definition[], space?: string) => signer({ method: 'sign', params: { identity, record: { kind: DELETION_KIND, published: at(1), ...(space ? { space } : {}), body }, definitions } });
    await erase({ addresses: [formatAddress(identity, POST_KIND, 'x')] }, [DELETION_DEFINITION, POST_DEFINITION]);
    assert.equal(user.asked.length, 0);
    await auth('https://other.example');
    assert.deepEqual(user.asked.at(-1)!.scope, { 'body.url': 'https://other.example' });
    const club = formatAddress(identity, SPACE_KIND, 'club');
    await erase({ addresses: [formatAddress(identity, POST_KIND, 'x', club)] }, [DELETION_DEFINITION, POST_DEFINITION], club);
    assert.equal(user.asked.length, 1);
    await erase({ identities: [identity] }, [DELETION_DEFINITION], club);
    assert.equal(user.asked.at(-1)!.deletes, 'everything');
    assert.equal(user.asked.length, 2);
  });
}

test('permissions that mean nothing, or too much, are dropped (13 §4)', () => {
  const lookup = (kind: string) => [...Object.values(ALL_DEFINITIONS), NOTES].find((d) => kindOf(d) === kind);
  const read = (...p: unknown[]) => readPermissions(p, lookup);
  const sign = { method: 'sign', kind: POST_KIND };
  assert.deepEqual(read(sign, sign, { ...sign, other: 1 }), [sign]);
  assert.deepEqual(read({ ...sign, space: true }), [{ ...sign, space: true }]);
  for (const p of [null, 'sign', { method: 'sign' }, { method: 'issue' }, { method: 'connect' }, { ...sign, space: 'x' }, { ...sign, space: false }, { ...sign, slot: 'x' }, { ...sign, body: { content: 'x' } }, { method: 'sign', kind: KEY_KIND }, { method: 'sign', kind: AUTH_KIND }, { method: 'sign', kind: AUTH_KIND, body: { url: 1 } }, { method: 'decrypt' }, { method: 'decrypt', kind: POST_KIND }, { method: 'decrypt', kind: WRAP_KIND }])
    assert.deepEqual(read(p), [], JSON.stringify(p));
  assert.equal(kindOf(WRAP_DEFINITION), WRAP_KIND);
  assert.deepEqual(read(...Array.from({ length: 100 }, () => null), sign), []);
});

test('in a browser, only JSON crosses, and `signer` works alone (13 §5.2)', async () => {
  const user = someone();
  const { signer } = browserProvider(signerFor(user), ORIGIN);
  const cycle: Record<string, unknown> = {};
  cycle.cycle = cycle;
  assert.deepEqual(await failure(signer({ method: 'connect', params: cycle })), { code: 'invalid' });
  assert.deepEqual(await failure(signer({ method: 'connect', params: { long: 'x'.repeat(MAX_MESSAGE_BYTES) } })), { code: 'invalid' });
  await signer({ method: 'connect', params: {} });
});

test('each origin is a client of its own', async () => {
  const signer = signerFor(someone());
  await browserProvider(signer, ORIGIN).signer({ method: 'connect', params: {} });
  assert.deepEqual(await failure(browserProvider(signer, 'https://other.example').signer({ method: 'disconnect', params: { identity } })), { code: 'not-found' });
});

test('on a Unix socket, a client is known by its secret, and only as the user it was given to (13 §5.3)', async () => {
  const signer = signerFor(someone());
  const { client } = await onSocket(signer, ['heidi', 'heidi', 'ivy', 'heidi']);
  const sign = (c: { signer: CallSigner }) => c.signer({ method: 'sign', params: { identity, record: post(), definitions: [POST_DEFINITION] } });
  const first = await client();
  assert.equal(first.secret, undefined);
  // Two at once, on a connection that has no secret yet: one client.
  await Promise.all([first.signer({ method: 'connect', params: {} }), sign(first)]);
  assert.equal(b64u.decode(first.secret!, 'secret').length, 32);
  assert.ok(await sign(await client(first.secret)));
  assert.deepEqual(await failure(sign(await client(first.secret))), { code: 'not-found' }, 'another user\'s');
  assert.deepEqual(await failure(sign(await client('m5Kq'))), { code: 'not-found' }, 'an unknown one');
});

test('on a Unix socket, bad lines are invalid, and too long a one closes it (13 §5.3)', async () => {
  const { raw } = await onSocket(signerFor(someone()));
  const s = await raw();
  let got = '';
  const until = (n: number) =>
    new Promise<unknown[]>((done) => {
      const look = () => got.split('\n').length > n && (s.off('data', look), done(got.trim().split('\n').map((l) => JSON.parse(l))));
      s.on('data', look);
      look();
    });
  s.on('data', (d) => (got += d));
  s.write('nonsense\n{"id":"1"}\n{"method":"connect","params":{}}\n{"id":"2","method":"nothing","params":{"a":"é"}}\n');
  const answers = (await until(5)) as { signer?: string; id?: string | null; error?: { code: string } }[];
  assert.deepEqual(answers.map((a) => a.signer ?? [a.id, a.error!.code]), ['Example Signer', [null, 'invalid'], ['1', 'invalid'], [null, 'invalid'], ['2', 'unsupported']]);
  const closed = new Promise((done) => s.once('close', done));
  s.write('x'.repeat(MAX_MESSAGE_BYTES + 1));
  await closed;
});

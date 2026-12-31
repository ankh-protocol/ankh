// What the worker does with accounts: makes them, signs with them, reaches the
// signers of those that aren't here, and is a signer itself, for apps
// elsewhere. Pages ask for it by `ref` (scripts/ref.ts).

import { createSigningKey, KEM_SEED_LENGTH, kemKeyPair, keySlot, type RootSigner, signer } from '../../../../ref/src/algs.ts';
import { CONNECTION_MESSAGE_MS, createEncryptionKeyRecord } from '../../../../ref/src/connections.ts';
import { isRelayUrl, MAX_LINK_RELAYS } from '../../../../ref/src/address.ts';
import { type AnkhKey, formatAnkhKey, openAnkhKey, type OpenedKey, parseAnkhKey } from '../../../../ref/src/ankh-key.ts';
import { authHeader, RELAY_OPERATIONS } from '../../../../ref/src/auth.ts';
import { RelayClient, RelayError, workFor } from '../../../../ref/src/client.ts';
import { b64u, timestamp } from '../../../../ref/src/codec.ts';
import { derivationKey, keySeeds } from '../../../../ref/src/derive.ts';
import { ALL_DEFINITIONS, AUTH_KIND, ENCRYPTION_KEY_KIND, PROFILE_KIND, SIGNING_KEY_KIND, standardKinds } from '../../../../ref/src/kinds.ts';
import { type AnkhRecord, createKeyRecord } from '../../../../ref/src/record.ts';
import { type Connected, RemoteSigner, SignerHost } from '../../../../ref/src/remote.ts';
import { formatSecret, newSeed, parseSecret } from '../../../../ref/src/seed.ts';
import { AnkhSigner, type Grants, type Held, type Permission, type Question, type SignerAnswer, type SignerRequest } from '../../../../ref/src/signer.ts';
import { validateRecord } from '../../../../ref/src/validate.ts';
import { type Bits, leastWork, mostWork } from '../../../../ref/src/work.ts';
import type { NotFound, Pixels } from '../../../../ref/src/picture/index.ts';
import { type Draft, draft, type DraftOf, encryptedFields } from '../../draft';
import * as db from './db';
import { createRecord } from './connection';
import { withWork } from './work';

const now = () => Date.now();
const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
/** The most work done for a relay, in bits by algorithm: some seconds of it. */
const MAX_WORK: Bits = { hashwx: 20 };

// ---------------------------------------------------------------------------
// Accounts whose keys are here

/** How many of an identity's encryption keys are tried, to find those that it has had (01 §10). */
const ENCRYPTION_KEYS = 16;

/** How long a relay has to take a record, in milliseconds, while the user waits. */
const PATIENCE = 10_000;

/**
 * Has relays take an account's key records, and gives the account with those as they
 * were taken: with more work, if any asks more than it said. A relay that won't take
 * them is tried again when something is published.
 */
async function introduce(account: db.Account, relays: string[]): Promise<db.Account> {
  const { keys } = account;
  let records = [account.keyRecord, ...(keys?.encryptionKeyRecord ? [keys.encryptionKeyRecord] : [])];
  const publish = async (url: string) => {
    for (const record of records) await new RelayClient(url).publish(record, standardKinds, { signal: AbortSignal.timeout(PATIENCE) });
  };
  const failed: string[] = [];
  const asked: Bits[] = [];
  await Promise.all(
    relays.map(async (url) => {
      try {
        await publish(url);
      } catch (e) {
        const work = e instanceof RelayError ? e.work(MAX_WORK) : undefined;
        if (!work) return;
        failed.push(url);
        asked.push(work);
      }
    }),
  );
  if (failed.length > 0) {
    // The most that any asks does for all of them, and for those added later.
    records = await Promise.all(records.map((r) => withWork(r, mostWork(asked))));
    await Promise.allSettled(failed.map(publish));
  }
  const [keyRecord, encryptionKeyRecord] = records;
  return { ...account, keyRecord: keyRecord!, ...(keys ? { keys: { ...keys, encryptionKeyRecord } } : {}) };
}

const rootOf = (seed: Uint8Array): RootSigner => signer('slh128s', keySeeds.root(seed));

/**
 * An account from its seed (01 §10), with a signing key of this browser's own, its
 * records with the work that the relays say they ask.
 */
async function fromSeed(seed: Uint8Array, relays: string[], fresh = false): Promise<db.Account> {
  const root = rootOf(seed);
  const { identity } = root;
  const signing = createSigningKey();
  const key = signer('falcon512', signing).key;
  const updated = timestamp(now());
  // Its encryption keys, if it has some on a relay. The current one is the first (06 §1).
  const published = (await Promise.allSettled((fresh ? [] : relays).map((url) => new RelayClient(url).query({ where: { author: identity, kind: ENCRYPTION_KEY_KIND }, limit: 20 }))))
    .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    .filter((e) => e.author === identity && e.kind === ENCRYPTION_KEY_KIND && validateRecord(e).valid)
    .sort((a, b) => (a.published > b.published ? -1 : 1));
  const own = Array.from({ length: published.length > 0 ? ENCRYPTION_KEYS : 1 }, (_, n) => keySeeds.encryption(seed, n)).map((s) => {
    const { key: k } = kemKeyPair(s);
    return { key: keySlot(identity, k), publicKey: k, seed: b64u.encode(s) };
  });
  const had = [...new Set(published.map((e) => e.slot!))].flatMap((slot) => own.filter((k) => k.key === slot));
  const current = published.find((e) => e.body.revoked === undefined && own.some((k) => k.key === e.slot));
  // One that was revoked is never used again, so the next is, though only a seed that made others has one.
  const first = had.find((k) => k.key === current?.slot) ?? own.find((k) => !had.includes(k))!;
  const encryption = [first, ...had.filter((k) => k !== first)].map(({ key: k, seed: s }) => ({ key: k, seed: s }));
  const clients = relays.map((url) => new RelayClient(url));
  const worked = async (record: AnkhRecord) => withWork(record, await workFor(record, clients, standardKinds, { most: MAX_WORK }));
  const [keyRecord, encryptionKeyRecord] = await Promise.all([
    worked(createKeyRecord({ root, key, updated })),
    current ?? worked(createEncryptionKeyRecord(root, first.publicKey, updated)),
  ]);
  return {
    identity,
    name: '',
    added: updated,
    via: 'here',
    secret: formatSecret(seed),
    keyRecord,
    keys: { signing: b64u.encode(signing), derivation: b64u.encode(derivationKey(seed)), encryption, encryptionKeyRecord },
  };
}

const held = new Map<string, Held>();

function hold(account: db.Account): Held {
  const id = account.keyRecord.id;
  if (!held.has(id)) {
    const { signing, derivation, encryption } = account.keys!;
    const seeds = new Map(encryption.map((e) => [e.key, e.seed]));
    held.set(id, {
      identity: account.identity,
      signer: signer('falcon512', b64u.decode(signing)),
      keyRecords: [account.keyRecord],
      derivationKey: derivation === undefined ? undefined : b64u.decode(derivation),
      secrets: (key) => {
        const seed = seeds.get(key);
        return seed === undefined ? undefined : kemKeyPair(b64u.decode(seed)).secretKey;
      },
    });
  }
  return held.get(id)!;
}

/** Those that can sign here now, for the signers below: an array of its own, kept up to date. */
const here: Held[] = [];
async function refresh(): Promise<void> {
  const accounts = (await db.all('accounts')).filter((a) => a.keys);
  here.splice(0, here.length, ...accounts.map(hold));
}

/** Signs for this page, whose user has just pressed the button for it, so it asks nothing. */
async function signHere(identity: string, request: SignerRequest): Promise<SignerAnswer> {
  await refresh();
  const grants: Grants = new Map([['here', new Map([[identity, { permissions: [] }]])]]);
  return new AnkhSigner(here, { connect: async () => ({ identity, permissions: [] }), allow: async () => true }, now, grants).answer({ name: 'here' }, request);
}

/** Whether a key has ended. */
const isPast = ({ body: { until } }: AnkhRecord) => typeof until === 'string' && until < timestamp(now());

/** What valid records any of these relays has. */
async function find(relays: string[], where: object): Promise<AnkhRecord[]> {
  const found = await Promise.allSettled(relays.map((url) => new RelayClient(url).query({ where, limit: 50 }, { signal: AbortSignal.timeout(PATIENCE) })));
  return found.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])).filter((e) => validateRecord(e).valid);
}

/** The key in what the user typed. Nothing is kept of a secret typed in its place (01 §11). */
function keyIn(typed: string): AnkhKey {
  let isSecret = true;
  try {
    parseSecret(typed);
  } catch {
    isSecret = /^\s*ankh-secret:/.test(typed);
  }
  if (isSecret) throw new Error('That’s your secret code, which is your whole account, and not a key. Never paste it where you’re asked for a key.');
  try {
    return parseAnkhKey(typed);
  } catch {
    throw new Error('That isn’t a key. Check that it’s all there: it’s long, and starts with ankh-key.');
  }
}

/** The root of an account whose secret is here. */
function rootHere(account: db.Account | undefined): RootSigner {
  if (account?.secret === undefined) throw new Error('This takes your secret ankh, which isn’t in this browser.');
  return rootOf(parseSecret(account.secret));
}

/** The seed in what the user typed. */
function seedIn(typed: string): Uint8Array {
  if (/^\s*ankh-key:/.test(typed)) throw new Error('That’s a key made for one app, and not your secret code.');
  try {
    return parseSecret(typed);
  } catch {
    throw new Error('That isn’t a secret code. Check that it’s all there, and as it was.');
  }
}

/** What draws and reads secret ankhs, which few visits need. */
const picture = () => import('../../../../ref/src/picture/index.ts');

const UNREAD: Record<NotFound['why'], string> = {
  'no-suns': 'There’s no secret ankh in that picture.',
  'too-little': 'Too much of the ankh is cut off. About two thirds of its signs must be there.',
  unreadable: 'That ankh is too unclear to read. Try the picture you saved, not a copy that was sent or edited.',
};

/** A new account, until it's kept. */
let made: db.Account | undefined;

async function isNew(identity: string): Promise<void> {
  if (await db.get('accounts', identity)) throw new Error('You’re logged in to this account already.');
}

async function add(account: db.Account): Promise<string> {
  await isNew(account.identity);
  await db.put('accounts', account);
  return account.identity;
}

/** What an account is called: what the user says, or a name that none here has. */
async function nameOr(name = ''): Promise<string> {
  const said = name.trim().slice(0, 64);
  if (said) return said;
  const taken = (await db.all('accounts')).map((a) => a.name);
  let n = 1;
  while (taken.includes(n === 1 ? 'My account' : `My account ${n}`)) n++;
  return n === 1 ? 'My account' : `My account ${n}`;
}

// ---------------------------------------------------------------------------
// Accounts whose signer is elsewhere

const CLIENT = () => ({ client: { name: 'Ankh', url: self.location.origin } });

const remotes = new Map<string, RemoteSigner>();
let invitation: { remote: RemoteSigner; connected: Promise<Connected> } | undefined;

/** What keeps a connection's state, once it's an account's. */
function keeper() {
  let identity: string | undefined;
  return {
    save: (connection: RemoteSigner['state']) => (identity === undefined ? undefined : db.change('accounts', identity, { connection: structuredClone(connection) }, true)),
    is: (x: string) => (identity = x),
  };
}

async function addRemote(remote: RemoteSigner, { identity, keyRecord }: Connected, keep: ReturnType<typeof keeper>): Promise<string> {
  try {
    await add({ identity, name: await nameOr(), added: timestamp(now()), via: 'remote', keyRecord, connection: structuredClone(remote.state) });
  } catch (e) {
    void remote.end();
    throw e;
  }
  keep.is(identity);
  remotes.set(identity, remote);
  return identity;
}

async function askRemote(identity: string, request: SignerRequest): Promise<unknown> {
  const known = remotes.get(identity);
  if (known?.state.sent?.heard) return known.signer(request);
  // The first message must be one tab's, and the others go on from it.
  return navigator.locks.request(`ankh-connection-${identity}`, async () => {
    const account = await db.get('accounts', identity);
    if (!account?.connection) throw new Error('This account is gone.');
    const keep = keeper();
    keep.is(identity);
    const remote = new RemoteSigner(account.connection, { save: keep.save });
    remotes.set(identity, remote);
    return remote.signer(request);
  });
}

// ---------------------------------------------------------------------------
// Being a signer for apps elsewhere (12 §5.5)

/** What a page asks the user for an app, and what they may say. */
export type Asking =
  | { id: string; is: 'connect'; claims: { name?: string; url?: string }; permissions: (Permission & { name?: string; deletes?: boolean; encrypted?: boolean })[]; accounts: { identity: string; name: string }[] }
  | { id: string; is: 'allow'; claims: { name?: string; url?: string }; account: string; question: Question; always: boolean };
export type Answer = { identity: string; permissions: Permission[] } | 'once' | 'always' | 'no';
export type AskMessage = { ask: Asking } | { answer: Answer; id: string } | { done: string } | { pending: true };

const ASKS = 'ankh-asks';
const asks = new BroadcastChannel(ASKS);
const waiting = new Map<string, { ask: Asking; answer: (a: Answer) => void }>();
asks.addEventListener('message', ({ data }: MessageEvent<AskMessage>) => {
  if ('pending' in data) for (const { ask } of waiting.values()) asks.postMessage({ ask } satisfies AskMessage);
  if (!('answer' in data)) return;
  waiting.get(data.id)?.answer(data.answer);
  if (waiting.delete(data.id)) asks.postMessage({ done: data.id } satisfies AskMessage);
});

function askUser(ask: Asking): Promise<Answer> {
  return new Promise((answer) => {
    waiting.set(ask.id, { ask, answer });
    // The app has given up by then.
    setTimeout(() => {
      if (!waiting.delete(ask.id)) return;
      asks.postMessage({ done: ask.id } satisfies AskMessage);
      answer('no');
    }, CONNECTION_MESSAGE_MS);
    asks.postMessage({ ask } satisfies AskMessage);
  });
}

const grants: Grants = new Map();
const claims = new Map<string, { name?: string; url?: string }>();
const running = new Map<string, SignerHost>();
const text = (x: unknown) => (typeof x === 'string' && x !== '' ? x.slice(0, 200) : undefined);

/** What an app may do from now on without asking, if the user says always: this kind, and for signing in, this service (12 §4). */
function alwaysFor({ method, record }: Question): Permission | undefined {
  if (method !== 'sign' || !record) return undefined;
  const { url, kinds } = record.body;
  return {
    method: 'sign',
    kind: record.kind,
    ...(record.kind === AUTH_KIND ? { body: { url, ...(kinds === undefined ? {} : { kinds }) } } : {}),
  };
}

const forApps = new AnkhSigner(
  here,
  {
    async connect({ client, claims: said, permissions }) {
      const is = { name: text(said.name), url: text(said.url) };
      const accounts = (await db.all('accounts')).filter((a) => a.keys).map(({ identity, name }) => ({ identity, name }));
      const named = permissions.map((p) => {
        const d = p.kind === undefined ? undefined : standardKinds(p.kind);
        return { ...p, name: d?.name, deletes: d && Object.values(d.body.fields).some((t) => (t.type === 'array' ? t.of! : t).deletes === true), encrypted: d && encryptedFields(d).length > 0 };
      });
      const answer = await askUser({ id: crypto.randomUUID(), is: 'connect', claims: is, permissions: named, accounts });
      // The link that brought it is used, whatever the answer.
      db.announce();
      if (typeof answer !== 'object') return undefined;
      claims.set(client, is);
      const allowed = answer.permissions.map((p) => JSON.stringify(p));
      return { identity: answer.identity, permissions: permissions.filter((p) => allowed.includes(JSON.stringify(p))) };
    },
    async allow(question) {
      const { client, identity } = question;
      const account = (await db.get('accounts', identity))?.name ?? identity;
      const always = alwaysFor(question);
      const answer = await askUser({ id: crypto.randomUUID(), is: 'allow', claims: claims.get(client) ?? {}, account, question, always: always !== undefined });
      if (answer === 'always' && always) grants.get(client)?.get(identity)?.permissions.push(always);
      return answer === 'once' || answer === 'always';
    },
  },
  now,
  grants,
);

/** Keeps an app's connection. One that holds no account any more, or never got one, is let go. */
async function keepHost(host: SignerHost | undefined, state: SignerHost['state']): Promise<void> {
  const id = SignerHost.nameOf(state);
  const holds = [...(grants.get(id) ?? [])];
  if (holds.length === 0) {
    if (state.answered && host) await endHost(id);
    return;
  }
  const before = await db.get('hosts', id);
  if (!before) await own(id);
  const next: db.Host = structuredClone({ id, added: before?.added ?? timestamp(now()), state, claims: claims.get(id) ?? {}, grants: holds });
  if (before && JSON.stringify([before.claims, before.grants]) === JSON.stringify([next.claims, next.grants])) await db.change('hosts', id, next, true);
  else await db.put('hosts', next);
  stored.add(id);
}

async function endHost(id: string): Promise<void> {
  const host = running.get(id);
  running.delete(id);
  stored.delete(id);
  grants.delete(id);
  const kept = await db.get('hosts', id);
  await db.remove('hosts', id);
  // Answered here, or if another tab has it, that one stops as it hears that it's gone.
  if (host) await host.end();
  else if (kept) await new SignerHost(kept.state, forApps).end();
}

/** The apps that this tab answers, or will once the tab that does is closed. */
const asked = new Set<string>();
/** Those answered here that are in the database, unless another tab removed them. */
const stored = new Set<string>();

/** Has this tab, and no other, answer an app: at once, or when the one that does is closed. */
function own(id: string): Promise<void> {
  asked.add(id);
  return new Promise((mine) => void navigator.locks.request(`ankh-host-${id}`, () => {
    mine();
    return new Promise(() => {}); // For as long as this tab is open.
  }));
}

async function serve(): Promise<void> {
  await refresh();
  const hosts = await db.all('hosts');
  for (const [id, host] of running) {
    if (stored.has(id) && !hosts.some((h) => h.id === id)) {
      host.stop();
      stored.delete(id);
      running.delete(id);
      grants.delete(id);
    }
  }
  for (const { id } of hosts) {
    if (asked.has(id)) continue;
    void own(id).then(async () => {
      const kept = await db.get('hosts', id);
      if (!kept || running.has(id)) return;
      await refresh();
      grants.set(id, new Map(kept.grants));
      claims.set(id, kept.claims);
      const host: SignerHost = new SignerHost(kept.state, forApps, { save: (s) => keepHost(host, s) });
      stored.add(id);
      running.set(id, host);
      host.start();
    });
  }
}
db.onChange(() => void serve());

// ---------------------------------------------------------------------------
// Publishing

/** What a relay said to a record. */
export interface Published {
  relay: string;
  ok: boolean;
  message: string;
  /** A page to finish first (10 §2). */
  page?: string;
  /** Work it wants of the record (10 §2). */
  work?: Bits;
  /** It takes this only from its author, signed in (09). */
  signIn?: true;
}

async function publishTo(url: string, record: AnkhRecord, account: db.Account | undefined, auth: string | undefined): Promise<Published> {
  const relay = new RelayClient(url);
  const to = { relay: url };
  try {
    try {
      const { duplicate } = await relay.publish(record, standardKinds, { auth });
      return { ...to, ok: true, message: duplicate ? 'It had this already.' : 'It has it.' };
    } catch (e) {
      if (!(e instanceof RelayError) || e.code !== 'key-missing' || !account) throw e;
    }
    // Whoever publishes brings the key's record (07 §3.1).
    try {
      await relay.publish(account.keyRecord, standardKinds);
      if (account.keys?.encryptionKeyRecord) await relay.publish(account.keys.encryptionKeyRecord, standardKinds);
    } catch (e) {
      if (!(e instanceof RelayError) || !e.work(MAX_WORK) || e.page) throw e;
      const { keyRecord, keys } = await introduce(account, [url]);
      await db.change('accounts', account.identity, { keyRecord, keys });
    }
    await relay.publish(record, standardKinds, { auth });
    return { ...to, ok: true, message: 'It has it, and the record of your key.' };
  } catch (e) {
    const signIn = e instanceof RelayError && auth === undefined && e.code === 'auth-required' ? true : undefined;
    if (e instanceof RelayError) return { ...to, ok: false, message: e.message, signIn, page: e.page, work: e.challenges.some((c) => c.type === 'work' && c.id === record.id) ? e.work(MAX_WORK) : undefined };
    return { ...to, ok: false, message: (e as Error).message };
  }
}

/** Any encryption key: whether a draft is valid doesn't depend on which. */
let anyKey: string | undefined;

async function encryptionKeyOf(account: db.Account, relays: string[]): Promise<string> {
  if (account.keys?.encryptionKeyRecord) return account.keys.encryptionKeyRecord.body.publicKey as string;
  for (const url of relays) {
    const [e] = await new RelayClient(url).query({ where: { author: account.identity, kind: ENCRYPTION_KEY_KIND }, limit: 1 }).catch(() => []);
    if (e && e.author === account.identity && e.kind === ENCRYPTION_KEY_KIND && e.body.revoked === undefined && validateRecord(e).valid) return e.body.publicKey as string;
  }
  throw new Error('Part of this is encrypted to you, and none of your relays has your encryption key. Your signer publishes it.');
}

// ---------------------------------------------------------------------------

export const accountOps = {
  /** Makes an account, and gives its identity. It isn't kept until `keepMade`. */
  async create(relays: string[]): Promise<string> {
    made = await fromSeed(newSeed(), relays, true);
    return made.identity;
  },
  async keepMade(name: string, relays: string[]): Promise<string> {
    if (!made) throw new Error('That didn’t work. Try again.');
    const identity = await add({ ...(await introduce(made, relays)), name: await nameOr(name) });
    made = undefined;
    return identity;
  },
  async restore(typed: string, relays: string[]): Promise<string> {
    const account = await fromSeed(seedIn(typed), relays);
    await isNew(account.identity);
    return add({ ...(await introduce(account, relays)), name: await nameOr(), saved: true });
  },
  /** Logs in with a key made for this site (01 §11.2), found on its relays or these. Gives them too, for a browser that has none. */
  async takeKey(typed: string, relays: string[]): Promise<{ identity: string; relays: string[] }> {
    const key = keyIn(typed);
    const among = [...new Set([...key.relays, ...relays])];
    const records = await find(among, { kind: SIGNING_KEY_KIND, slot: key.name });
    if (records.length === 0) throw new Error('No relay that this browser can reach has that key. Check that you’re online, or make another.');
    let opened: OpenedKey;
    try {
      opened = openAnkhKey(key, records);
    } catch {
      throw new Error('That key was changed, or isn’t all there. Copy it again.');
    }
    const { identity, keyRecord } = opened;
    if (keyRecord.body.revoked !== undefined) throw new Error('That key was revoked. Make another.');
    if (isPast(keyRecord)) throw new Error('That key has ended. Make another.');
    await isNew(identity);
    // Those that the account has no record of aren't its own.
    const published = opened.encryption.length === 0 ? [] : (await find(among, { author: identity, kind: ENCRYPTION_KEY_KIND })).sort((a, b) => (a.published > b.published ? -1 : 1));
    const encryption = opened.encryption.filter((k) => published.some((e) => e.slot === k.name));
    const revoked = new Set(published.filter((e) => e.body.revoked !== undefined).map((e) => e.slot));
    const [current] = published;
    const mine = current && !revoked.has(current.slot) && encryption.some((k) => k.name === current.slot);
    await add({
      identity,
      name: await nameOr(),
      added: timestamp(now()),
      via: 'key',
      keyRecord,
      keys: {
        signing: b64u.encode(key.signing),
        encryption: encryption.map(({ name, seed }) => ({ key: name, seed: b64u.encode(seed) })),
        ...(mine ? { encryptionKeyRecord: current } : {}),
      },
    });
    return { identity, relays: key.relays };
  },
  /** Makes a key for another app (01 §11.1), and gives it as text. The text isn't kept. */
  async makeKey(identity: string, { label, days, encryption }: { label: string; days: number; encryption: boolean }, relays: string[]): Promise<{ text: string; until: string }> {
    const account = await db.get('accounts', identity);
    const root = rootHere(account);
    const signing = createSigningKey();
    const until = timestamp(now() + days * 86_400_000);
    const issued = createKeyRecord({ root, key: signer('falcon512', signing).key, updated: timestamp(now()), until });
    const worked = await withWork(issued, await workFor(issued, relays.map((url) => new RelayClient(url)), standardKinds, { most: MAX_WORK }));
    const { keyRecord } = await introduce({ ...account!, keyRecord: worked }, relays);
    const name = keyRecord.slot!;
    const has = await Promise.all(relays.map(async (url) => (await find([url], { kind: SIGNING_KEY_KIND, slot: name })).length > 0));
    const taken = relays.filter((_, i) => has[i]);
    if (taken.length === 0) throw new Error('None of your relays took the key, so no app could use it. Check that you’re online, and your relays.');
    const made = (await db.get('accounts', identity))?.made ?? [];
    await db.change('accounts', identity, { made: [...made.filter((m) => !isPast(m.keyRecord)), { label: label.trim().slice(0, 64), keyRecord, reads: encryption, relays: taken }] });
    const seeds = encryption ? account!.keys!.encryption.map((e) => b64u.decode(e.seed)) : [];
    return { text: formatAnkhKey({ name, signing, encryption: seeds, relays: taken.filter((url) => url.startsWith('https:')).slice(0, MAX_LINK_RELAYS) }), until };
  },
  /** Revokes a key made for another app, by its name, on every relay that may have it. */
  async revokeKey(identity: string, name: string, relays: string[]): Promise<void> {
    const account = await db.get('accounts', identity);
    const root = rootHere(account);
    const key = account!.made?.find((m) => m.keyRecord.slot === name);
    if (!key) return;
    const { publicKey, until } = key.keyRecord.body as { publicKey: string; until?: string };
    const among = [...new Set([...key.relays, ...relays])];
    const revoked = createKeyRecord({ root, key: publicKey, published: key.keyRecord.published, updated: timestamp(now()), until, revoked: 'compromised' });
    const worked = await withWork(revoked, await workFor(revoked, among.map((url) => new RelayClient(url)), standardKinds, { most: MAX_WORK }));
    await introduce({ ...account!, keyRecord: worked }, among);
    const heard = await Promise.all(among.map(async (url) => (await find([url], { kind: SIGNING_KEY_KIND, slot: name })).some((e) => e.body.revoked !== undefined)));
    const missed = among.filter((_, i) => !heard[i]);
    if (missed.length > 0) throw new Error(`${missed.map((url) => new URL(url).host).join(' and ')} couldn’t be told, so the key may still work there. Try again later.`);
    const made = (await db.get('accounts', identity))?.made ?? [];
    await db.change('accounts', identity, { made: made.filter((m) => m.keyRecord.slot !== name) });
  },
  /** What an account's profile calls it, if a relay has that. */
  async profileName(identity: string, relays: string[]): Promise<string | undefined> {
    const found = await Promise.allSettled(relays.map((url) => new RelayClient(url).query({ where: { author: identity, kind: PROFILE_KIND }, limit: 1 }, { signal: AbortSignal.timeout(PATIENCE) })));
    const [profile] = found
      .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
      .filter((p) => p.author === identity && p.kind === PROFILE_KIND && typeof p.body.name === 'string')
      .sort((a, b) => (a.updated! > b.updated! ? -1 : 1));
    return (profile?.body.name as string | undefined)?.trim().slice(0, 64) || undefined;
  },
  /** Keeps the secret of an account that's here without it. */
  async keepSecret(identity: string, typed: string): Promise<void> {
    const seed = seedIn(typed);
    if (rootOf(seed).identity !== identity) throw new Error('That’s the secret of another account.');
    await db.change('accounts', identity, { secret: formatSecret(seed), saved: true });
  },
  /** A secret as a picture: an SVG. */
  async drawSecret(secret: string): Promise<string> {
    return (await picture()).drawSecret(parseSecret(secret));
  },
  /** The secret in a picture of one. */
  async readSecret(pixels: Pixels): Promise<string> {
    const found = (await picture()).readPicture(pixels);
    if (!found.ok) throw new Error(UNREAD[found.why]);
    return formatSecret(found.seed);
  },
  /** Makes an `ankh+signer:` link for a signer to take. `invited` settles once one has. */
  async invite(relays: string[]): Promise<{ uri: string; expires: string }> {
    invitation?.remote.close();
    const keep = keeper();
    const { uri, expires, remote, connected } = await RemoteSigner.invite(relays, CLIENT(), { save: keep.save, createRecord });
    connected.catch(() => {});
    invitation = { remote, connected };
    keepers.set(remote, keep);
    return { uri, expires };
  },
  async invited(): Promise<boolean> {
    const mine = invitation;
    await mine?.connected;
    return mine !== undefined && mine === invitation;
  },
  /** Keeps the account that whoever took it gave. */
  async takeInvited(): Promise<string> {
    if (!invitation) throw new Error('The link is gone');
    const { remote, connected } = invitation;
    invitation = undefined;
    return addRemote(remote, await connected, keepers.get(remote)!);
  },
  /** Stops waiting for a signer to take the link. */
  uninvite(): void {
    invitation?.remote.close();
    invitation = undefined;
  },
  /** Has an account's signer do something, for one that isn't an extension's. Errors have the signer's code (12 §2.2). */
  async ask(identity: string, request: SignerRequest): Promise<SignerAnswer> {
    const account = await db.get('accounts', identity);
    if (account?.keys && isPast(account.keyRecord)) return { error: { code: 'unavailable', message: 'The key that you logged in with has ended. Log out, and in again with a new one.' } };
    if (account?.via !== 'remote') return signHere(identity, request);
    try {
      return { result: await askRemote(identity, request) };
    } catch (e) {
      const { code = 'unavailable', message, key } = e as Error & { code?: string; key?: string };
      return { error: { code, message, ...(key === undefined ? {} : { key }) } };
    }
  },
  async forget(identity: string): Promise<void> {
    const account = await db.get('accounts', identity);
    await db.remove('accounts', identity);
    if (account?.connection) {
      const remote = remotes.get(identity) ?? new RemoteSigner(account.connection);
      remotes.delete(identity);
      // Its signer forgets this site, if it's there to hear.
      void remote.signer({ method: 'disconnect', params: { identity } }).catch(() => {});
      setTimeout(() => void remote.end(), 5_000);
    }
    // Apps lose it too.
    for (const { id, grants: kept } of await db.all('hosts')) {
      if (!kept.some(([x]) => x === identity)) continue;
      const rest = kept.filter(([x]) => x !== identity);
      grants.get(id)?.delete(identity);
      if (rest.length === 0) await endHost(id);
      else await db.change('hosts', id, { grants: rest });
    }
  },

  /** Answers the apps that sign with accounts here. */
  serve,
  /** Takes an app's `ankh+signer:` link. False if the user declined. */
  async accept(uri: string): Promise<boolean> {
    await refresh();
    const host = await SignerHost.accept(uri, forApps, { save: (s) => keepHost(running.get(SignerHost.nameOf(s)), s), createRecord });
    if (!host) return false;
    running.set(host.name, host);
    await keepHost(host, host.state);
    return true;
  },
  endHost,

  /** What a signer would be asked to sign, or an error that says what's wrong with it. */
  draft(of: Omit<DraftOf, 'now' | 'encryptionKey'>): Pick<Draft, 'bytes' | 'deletes'> & { slot?: string } {
    anyKey ??= kemKeyPair(random(KEM_SEED_LENGTH)).key;
    const { bytes, deletes, template } = draft({ ...of, now: now(), encryptionKey: anyKey });
    return { bytes, deletes, slot: template.slot };
  },
  /** The same, to sign: its encrypted fields are sealed to their author. */
  async prepare(of: Omit<DraftOf, 'now' | 'encryptionKey'>, relays: string[]): Promise<Draft> {
    const d = ALL_DEFINITIONS[of.kind];
    const account = await db.get('accounts', of.author);
    if (!d || !account) throw new Error('This account is gone.');
    return draft({ ...of, now: now(), encryptionKey: encryptedFields(d).length > 0 ? await encryptionKeyOf(account, relays) : undefined });
  },
  /** A record with the work that these relays say they ask (02 §7). */
  async readied(record: AnkhRecord, relays: string[]): Promise<AnkhRecord> {
    return withWork(record, await workFor(record, relays.map((url) => new RelayClient(url)), standardKinds, { most: MAX_WORK }));
  },
  /** Publishes a record to a relay, with its author's key record if it lacks that. With a signed `auth` record, as its author. */
  async publish(record: AnkhRecord, relay: string, auth?: AnkhRecord): Promise<Published> {
    return publishTo(relay, record, await db.get('accounts', record.author), auth && authHeader(auth));
  },
  /** What signs an account in to a relay, to publish (09 §1), and the work it says it asks of that once it's signed. */
  async signIn(author: string, relay: string): Promise<Draft & { work: Bits }> {
    const made = draft({ author, kind: 'auth', body: { url: relay, kinds: [RELAY_OPERATIONS.publish] }, now: now() });
    const { work = {} } = await new RelayClient(relay).info({ signal: AbortSignal.timeout(PATIENCE) }).then((info) => info.auth, () => ({}) as { work?: Bits });
    return { ...made, work: leastWork(work, MAX_WORK) ?? {} };
  },
  /** A record with at least this much work (02 §7). */
  worked: (record: AnkhRecord, bits: Bits): Promise<AnkhRecord> => withWork(record, bits),
  /** Whether a key record is one, for an extension's account. */
  isKeyOf(identity: string, keyRecord: AnkhRecord): boolean {
    return keyRecord.author === identity && validateRecord(keyRecord).valid;
  },
  /** The relays in what the user typed, one to a line. */
  relayList(typed: string): string[] {
    const urls = [...new Set(typed.split(/\s+/).filter(Boolean).map((u) => (/^[a-z]+:/.test(u) ? u : `https://${u}`).replace(/\/+$/, '')))];
    for (const u of urls) if (!isRelayUrl(u)) throw new Error(`${u} isn’t the address of a relay. One is like https://relay.example.com.`);
    return urls;
  },
};

const keepers = new WeakMap<RemoteSigner, ReturnType<typeof keeper>>();

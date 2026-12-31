// What this browser keeps of the user's accounts, and of the apps that sign
// with them: in IndexedDB, for pages and their worker alike. It knows nothing
// of the protocol, so a page can say who's signed in without loading it.

import type { ConnectionState } from '../../../../ref/src/connections.ts';
import type { AnkhRecord } from '../../../../ref/src/record.ts';
import type { HostState } from '../../../../ref/src/remote.ts';
import type { Permission } from '../../../../ref/src/signer.ts';

/** A signing key made for another app. The key itself isn't kept. */
export interface MadeKey {
  /** What the user says it's for. */
  label: string;
  keyRecord: AnkhRecord;
  /** Whether the account's encryption keys went with it. */
  reads: boolean;
  /** The relays that have its record. */
  relays: string[];
}

/** An identity that the user made or signed in with, and what signs for it. */
export interface Account {
  identity: string;
  /** What the user calls it, here alone. */
  name: string;
  added: string;
  /** Its keys are in this browser, a key made for this site is (01 §11), or its signer is an extension or elsewhere. */
  via: 'here' | 'key' | 'extension' | 'remote';
  /** The record of the key that signs for it (14 §3.1). */
  keyRecord: AnkhRecord;
  /** The seed of one that's here, as text (01 §10.1), which its root is made from too, unless the user took it off this browser. */
  secret?: string;
  /** Whether the user says that they have it elsewhere. */
  saved?: boolean;
  /** The keys of one that's here, in base64url. With a key made for this site, those that came with it. */
  keys?: { signing: string; derivation?: string; encryption: { key: string; seed: string }[]; encryptionKeyRecord?: AnkhRecord };
  /** The keys that the user made here for other apps, as nobody else knows what each is for (01 §4). */
  made?: MadeKey[];
  /** The connection to a remote signer. */
  connection?: ConnectionState;
}

/** The keys made for other apps that still sign. */
export const working = (a: Account): MadeKey[] => (a.made ?? []).filter((m) => (m.keyRecord.body.until as string) > new Date().toISOString());

/** An app that signs with accounts here, over a connection. */
export interface Host {
  /** What the signer knows it by (14 §5.1). */
  id: string;
  added: string;
  state: HostState;
  /** What it says it is. */
  claims: { name?: string; url?: string };
  /** What it holds, and may do without asking, by identity. */
  grants: [string, { permissions: Permission[]; url?: string }][];
}

interface Stores {
  accounts: Account;
  hosts: Host;
}

let opening: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('ankh', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('accounts', { keyPath: 'identity' });
      request.result.createObjectStore('hosts', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opening = undefined;
      reject(new Error('This browser won’t let the site keep anything, so it can’t keep accounts.'));
    };
  });
  return opening;
}

/** Runs one transaction, whose result is there once it's written. */
async function run<T>(store: keyof Stores, mode: IDBTransactionMode, f: (s: IDBObjectStore, give: (x: T) => void) => void): Promise<T> {
  const t = (await open()).transaction(store, mode);
  return new Promise((resolve, reject) => {
    let out: T;
    t.oncomplete = () => resolve(out);
    t.onabort = () => reject(t.error ?? new Error('This browser couldn’t keep that.'));
    f(t.objectStore(store), (x) => (out = x));
  });
}

const CHANGES = 'ankh-accounts';

/** Tells every page and worker of the site, this one too, that something changed. */
export function announce(): void {
  const channel = new BroadcastChannel(CHANGES);
  channel.postMessage(null);
  channel.close();
}

/** Calls `f` whenever something here changes, wherever that was, until `signal`. */
export function onChange(f: () => void, signal?: AbortSignal): void {
  const channel = new BroadcastChannel(CHANGES);
  channel.addEventListener('message', f);
  signal?.addEventListener('abort', () => channel.close());
}

/** All there is, the oldest first. */
export const all = async <K extends keyof Stores>(store: K): Promise<Stores[K][]> =>
  (await run<Stores[K][]>(store, 'readonly', (s, give) => (s.getAll().onsuccess = (e) => give((e.target as IDBRequest).result)))).sort((a, b) => (a.added < b.added ? -1 : 1));

export const get = <K extends keyof Stores>(store: K, id: string): Promise<Stores[K] | undefined> =>
  run(store, 'readonly', (s, give) => (s.get(id).onsuccess = (e) => give((e.target as IDBRequest).result)));

export async function put<K extends keyof Stores>(store: K, x: Stores[K]): Promise<void> {
  await run<void>(store, 'readwrite', (s) => s.put(x));
  announce();
}

/** Changes one, if it's still there. What only a connection needs changes with each message, and is told to no one. */
export async function change<K extends keyof Stores>(store: K, id: string, to: Partial<Stores[K]>, quietly = false): Promise<void> {
  await run<void>(store, 'readwrite', (s) => {
    s.get(id).onsuccess = (e) => {
      const was = (e.target as IDBRequest).result as Stores[K] | undefined;
      if (was) s.put({ ...was, ...to });
    };
  });
  if (!quietly) announce();
}

export async function remove(store: keyof Stores, id: string): Promise<void> {
  await run<void>(store, 'readwrite', (s) => s.delete(id));
  announce();
}

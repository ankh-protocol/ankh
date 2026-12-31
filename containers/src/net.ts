// Relays, as a client has them: of records (07, 08) and of files (14). Everything they
// answer is checked: records by their signatures, files by their CIDs.

import {
  currentOf, HOMES_KIND, identitiesOf, FILE_OPERATIONS, fileUrl, GRANT_KIND, isForFilesAlone, isObject, SIGNING_KEY_KIND, MIN_FILE_LIMIT, mostWork, RelayClient, RelayError, relaysOf, standardKinds, timestamp, validateRecord, withWork, workFor,
  type Account, type AnkhRecord, type Bits, type FilesInfo, type KeepState, type Query, type RelayInfo,
} from '../../ref/src/index.ts';
import type { Signs, Work } from './signer.ts';

/** How long a relay may take to answer, or to send some more of a file. */
const PATIENCE_MS = 30_000;
/** The most bytes read of a relay's answer: a page of 100 records of 64 KiB, and as many of their keys. */
const MAX_ANSWER = 16_777_216;
/** How long one token is used: less than the 10 minutes that it's good for (09 §1). */
const TOKEN_MS = 8 * 60_000;

export type Say = (line: string) => void;

/** Is this the base URL of a relay (07 §1.1)? */
export const isHttps = (x: unknown): x is string => typeof x === 'string' && x.startsWith('https://') && URL.canParse(x) && !/[?#]|\/$/.test(x);

/** When an edit of a record is made: now, but after what it replaces. */
export const later = (than?: AnkhRecord) => timestamp(Math.max(Date.now(), than ? Date.parse(than.updated!) + 1 : 0));

export function bytes(n: number): string {
  return n < 1024 ? `${n} bytes` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KiB` : `${(n / 1024 ** 2).toFixed(1)} MiB`;
}

/** Reads a body, and no more of it than `limit`. */
export async function read(body: AsyncIterable<Uint8Array>, limit: number): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let length = 0;
  for await (const part of body) {
    parts.push(part);
    length += part.length;
    if (length > limit) throw new Error(`it sent more than ${limit} bytes`);
  }
  return Buffer.concat(parts);
}

/** `fetch`, with an end to how long it takes and how much it reads. */
const bounded: typeof fetch = async (url, init) => {
  const res = await fetch(url, { ...init, signal: init?.signal === undefined ? AbortSignal.timeout(PATIENCE_MS) : init.signal });
  return new Response((await read(res.body ?? new Blob().stream(), MAX_ANSWER)) as BodyInit, { status: res.status, headers: res.headers });
};

async function ask(url: string, init: RequestInit = {}): Promise<unknown> {
  const res = await bounded(url, init);
  const body: unknown = await res.json().catch(() => undefined);
  if (res.ok) return body;
  throw RelayError.from(url, body, `it answered ${res.status}`);
}

/** What went wrong, in words. `fetch` says only that it failed, and has why in its cause. */
export const reasonOf = (e: unknown): string => {
  const { message, cause } = e as Error;
  if (e instanceof RelayError) return `${new URL(e.relay).host}: ${message}`;
  return cause instanceof Error && cause.message ? cause.message : message;
};

const infos = new Map<string, ReturnType<RelayClient['info']>>();

/** What a relay says of itself (10 §1), asked once. */
function infoOf(url: string): ReturnType<RelayClient['info']> {
  const info = infos.get(url) ?? new RelayClient(url, bounded).info();
  infos.set(url, info);
  info.catch(() => infos.delete(url));
  return info;
}

const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Key records that were fetched, by their slots. */
const keys = new Map<string, AnkhRecord>();

/** The key of a grant's: from whom, and to whom. */
const between = (author: string, to: string) => `${author} ${to}`;

export class Relay {
  private readonly client: RelayClient;
  /** The grants it has, by `between` (01 §11). */
  private readonly grants = new Map<string, AnkhRecord[]>();
  constructor(url: string) {
    this.client = new RelayClient(url, bounded);
  }

  /** All records that match, however many pages they take, as they are: whoever uses them validates them. */
  private async all(where: Query['where']): Promise<AnkhRecord[]> {
    const found = new Map<string, AnkhRecord>();
    let after: string | undefined;
    do {
      const { records, next } = await this.client.page({ where, limit: 100 }, after === undefined ? {} : { after });
      const before = found.size;
      for (const r of records) if (isObject(r)) found.set(r.id, r);
      // A relay that goes on without giving any more is broken.
      after = found.size > before ? next : undefined;
    } while (after !== undefined);
    return [...found.values()];
  }

  /** The records that match, the page's and those included with it, but for any that aren't valid. */
  async query(query: Query): Promise<AnkhRecord[]> {
    const { records, included } = await this.client.page(query);
    const all = [...records, ...included].filter((r) => isObject(r));
    await this.gather(all);
    return all.filter((r) => validateRecord(r, this.evidence(r)).valid);
  }

  /** Gets the records of these records' keys, and of those that someone else than the author signed, the grants (01 §11.2). */
  private async gather(records: readonly AnkhRecord[]): Promise<void> {
    const lacking = [...new Set(records.map((r) => r.key).filter((k): k is string => typeof k === 'string' && !keys.has(k)))];
    for (let i = 0; i < lacking.length; i += 100) {
      const found = await this.client.query({ where: { kind: SIGNING_KEY_KIND, slot: { $in: lacking.slice(i, i + 100) } }, limit: 100 });
      for (const k of found) if (isObject(k) && typeof k.slot === 'string' && lacking.includes(k.slot)) keys.set(k.slot, k);
    }
    const pairs = records.flatMap((r) => {
      const by = keys.get(r.key!)?.author;
      return by === undefined || by === r.author || this.grants.has(between(r.author, by)) ? [] : [[r.author, by] as const];
    });
    if (pairs.length === 0) return;
    const more: AnkhRecord[] = [];
    for (const [author, to] of new Map(pairs.map((p) => [between(...p), p])).values()) {
      const found = (await this.all({ kind: GRANT_KIND, author, 'body.to': to })).filter((g) => g.kind === GRANT_KIND && g.author === author && isObject(g.body) && g.body.to === to);
      this.grants.set(between(author, to), found);
      more.push(...found);
    }
    await this.gather(more);
  }

  /** What was gathered that says whether a record's signer may sign it, each once. */
  private evidence(r: AnkhRecord): AnkhRecord[] {
    const found = new Set<AnkhRecord>();
    const signer = (x: AnkhRecord): string | undefined => {
      const key = typeof x.key === 'string' ? keys.get(x.key) : undefined;
      if (key) found.add(key);
      return key?.author;
    };
    const to = signer(r);
    if (to === undefined || to === r.author) return [...found];
    for (const g of this.grants.get(between(r.author, to)) ?? []) {
      found.add(g);
      const by = signer(g);
      // Whoever made a grant was let by the author's own key, so it goes no further than that.
      if (by !== undefined && by !== r.author) for (const h of this.grants.get(between(r.author, by)) ?? []) if (signer(h) === r.author) found.add(h);
    }
    return [...found];
  }

  /** The current version at an address. */
  async at(author: string, kind: string, slot: string): Promise<AnkhRecord | undefined> {
    const found = await this.query({ where: { author, kind, slot }, limit: 1 });
    return currentOf(found.filter((r) => r.author === author && r.kind === kind && r.slot === slot), standardKinds(kind));
  }

  /** Publishes a record, and first its key's if the relay lacks that. Throws a `RelayError`. */
  async publish(record: AnkhRecord, keyRecord: AnkhRecord, replaces?: string | null): Promise<void> {
    try {
      await this.client.publish(record, standardKinds, { replaces });
    } catch (e) {
      if (!(e instanceof RelayError) || e.code !== 'key-missing') throw e;
      await this.publishKey(keyRecord);
      await this.client.publish(record, standardKinds, { replaces });
    }
  }

  /** Publishes a key record, with more work if it's refused for that. */
  async publishKey(keyRecord: AnkhRecord): Promise<void> {
    await this.client.publish(keyRecord, standardKinds).catch((why) => {
      const more = withMore([why], keyRecord);
      if (!more) throw why;
      return this.client.publish(more, standardKinds);
    });
  }

  /** The work that some relays say they ask of a record. */
  static work(urls: readonly string[]): Work {
    return (record) => workFor(record, urls.map((url) => new RelayClient(url, bounded)), standardKinds);
  }
}

/** The record with more work, if that's what any relay refused it for (10 §4), or undefined. */
function withMore(refusals: readonly unknown[], record: AnkhRecord): AnkhRecord | undefined {
  const bits = mostWork(refusals.map((e) => (e instanceof RelayError ? e.work() : undefined)));
  return Object.keys(bits).length === 0 ? undefined : withWork(record, bits);
}

/** The first of `from` that gives something. Throws only if all fail. */
export async function firstOf<T, R>(from: readonly T[], get: (x: T) => Promise<R | undefined>): Promise<R | undefined> {
  const failed: unknown[] = [];
  for (const x of from) {
    try {
      const got = await get(x);
      if (got !== undefined) return got;
    } catch (e) {
      failed.push(e);
    }
  }
  if (from.length > 0 && failed.length === from.length) throw failed[0];
  return undefined;
}

/** Someone's homes (11 §2), as these relays have them, in order: records, files or both are on each. Whoever has none is read where they were found. */
export async function findHomes(identity: string, relays: readonly string[]): Promise<string[]> {
  const asked = [...new Set(relays)];
  const found = await firstOf(asked, (url) => new Relay(url).at(identity, HOMES_KIND, ''));
  const homes = Array.isArray(found?.body.relays) ? found.body.relays.filter(isHttps) : [];
  return homes.length ? homes : asked;
}

/** Those of someone's homes that their records go to: all but any for files alone (07 §5.1). One that doesn't answer is among them, so that whoever publishes hears of it. */
export async function forRecords(homes: readonly string[]): Promise<string[]> {
  const alone = await Promise.all(homes.map((url) => infoOf(url).then(isForFilesAlone, () => false)));
  const take = homes.filter((_, i) => !alone[i]);
  if (take.length === 0) throw new Error(`no relay to publish to: ${homes.map((url) => new URL(url).host).join(', ')} is for files alone`);
  return take;
}

/** Those of someone's homes that their files go to (14 §9): all that store files. Throws if there are none, and one didn't answer. */
export async function forFiles(homes: readonly string[]): Promise<string[]> {
  const said = await Promise.allSettled(homes.map(infoOf));
  const store = homes.filter((_, i) => (said[i] as PromiseFulfilledResult<RelayInfo>).value?.files !== undefined);
  const failed = said.find((x) => x.status === 'rejected');
  if (store.length === 0 && failed) throw failed.reason;
  return store;
}

type NameAccount = Extract<Account, { type: 'name' }>;

/** Where a domain says whose its names are (kinds/linked-account.md#names). */
export const namesUrl = ({ local, domain }: NameAccount) => `https://${domain}/.well-known/ankh.json?name=${local}`;

/** Who has a name, by what its domain says, and relays to look on. */
export function whoIs(account: NameAccount, names: unknown): { identity: string; hints: string[] } {
  const [identity] = identitiesOf(account, names) ?? [];
  if (!identity) throw new Error(`${account.domain} has nobody by the name ${account.local}`);
  return { identity, hints: relaysOf(names, identity) };
}

/**
 * Publishes a record in place of the version `replaces`, or `null` if there's none: to the first of its author's
 * homes that takes records, and if that takes it, to the rest. Gives it as it was taken, or undefined if another version came first.
 */
export async function publishToHomes(homes: readonly string[], record: AnkhRecord, signer: Signs, replaces: string | null, say: Say): Promise<AnkhRecord | undefined> {
  const key = await signer.keyRecord();
  const [first, ...rest] = (await forRecords(homes)).map((url) => new Relay(url));
  for (let tries = 0; ; tries++) {
    try {
      await first!.publish(record, key, replaces);
      break;
    } catch (e) {
      if (e instanceof RelayError && e.code === 'conflict') return undefined;
      const more = tries < 3 ? withMore([e], record) : undefined;
      if (!more) throw e;
      record = more;
    }
  }
  // The first has decided which comes next, whatever these have.
  await Promise.all(rest.map((r) => r.publish(record, key).catch((e) => say(`warning: not on every home: ${reasonOf(e)}`))));
  return record;
}

/** A relay to upload files to. */
export class FileRelay {
  /** Its base URL. */
  readonly url: string;
  private readonly signer: Signs;
  private token?: { header: string; until: number };
  /** The work it asks of a token. */
  private bits: Bits = {};
  private info?: Promise<FilesInfo>;

  constructor(url: string, signer: Signs) {
    this.url = url;
    this.signer = signer;
  }

  /** The largest file it takes. */
  async maxBytes(): Promise<number> {
    this.info ??= infoOf(this.url).then(({ files }) => {
      if (!files) throw new Error(`${new URL(this.url).host} stores no files`);
      return files;
    });
    return (await this.info).maxBytes ?? MIN_FILE_LIMIT;
  }

  /** A request with a token to upload, and the key's record if the relay lacks that. */
  private async signed(path: string, init: RequestInit): Promise<unknown> {
    for (let tries = 0; ; tries++) {
      if (!this.token || this.token.until < Date.now()) this.token = { header: await this.signer.token(this.url, [FILE_OPERATIONS.upload], this.bits), until: Date.now() + TOKEN_MS };
      try {
        return await ask(this.url + path, { ...init, headers: { ...init.headers, Authorization: this.token.header } });
      } catch (e) {
        if (!(e instanceof RelayError) || tries === 3) throw e;
        const bits = e.work();
        if (e.code === 'key-missing') await new Relay(this.url).publishKey(await this.signer.keyRecord());
        else if (e.code === 'challenge-required' && bits) [this.bits, this.token] = [bits, undefined];
        else throw e;
      }
    }
  }

  /** Has it keep files, and says which of them it has to be sent (14 §4). */
  async keep(files: { cid: string; size: number }[]): Promise<Set<string>> {
    const answer = await this.signed('/files', json({ files }));
    const states = (isObject(answer) && Array.isArray(answer.files) ? answer.files : []) as KeepState[];
    const refused = states.find((s) => s.state === 'refused');
    if (refused?.state === 'refused') throw new Error(`${new URL(this.url).host} won't take ${refused.cid}: ${refused.error.code}`);
    const kept = new Set(states.filter((s) => s.state === 'kept').map((s) => s.cid));
    return new Set(files.map((f) => f.cid).filter((cid) => !kept.has(cid)));
  }

  async put(cid: string, bytes: Uint8Array | Blob, type: string): Promise<void> {
    // However long it takes: the connection says when it's gone.
    await this.signed(`/files/${cid}`, { method: 'PUT', body: bytes as BodyInit, headers: { 'Content-Type': type }, signal: null });
  }
}

/** What `take` makes of a file, from the first mirror that sends one it doesn't throw at. */
export async function fromMirrors<T>(mirrors: readonly string[], cid: string, take: (body: AsyncIterable<Uint8Array>) => Promise<T>): Promise<T> {
  const failed: string[] = [];
  for (const mirror of mirrors) {
    const url = fileUrl(mirror, cid);
    const stop = new AbortController();
    let timer = setTimeout(() => stop.abort(new Error('nothing came')), PATIENCE_MS);
    try {
      const res = await fetch(url, { signal: stop.signal });
      if (!res.ok) throw new Error(`it answered ${res.status}`);
      return await take(
        (async function* () {
          for await (const part of res.body ?? []) {
            clearTimeout(timer);
            timer = setTimeout(() => stop.abort(new Error('nothing more came')), PATIENCE_MS);
            yield part;
          }
        })(),
      );
    } catch (e) {
      failed.push(`${new URL(url).host}: ${reasonOf(e)}`);
    } finally {
      clearTimeout(timer);
      stop.abort();
    }
  }
  throw new Error(`no mirror has ${cid} (${failed.join('; ')})`);
}

/** A small JSON file at a URL that mustn't redirect, such as a domain's names (kinds/linked-account.md#names). */
export async function document(url: string): Promise<unknown> {
  return ask(url, { redirect: 'error' });
}

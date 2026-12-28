// Relays (07, 08) and file servers (15), as a client has them. Everything they
// answer is checked: records by their signatures, files by their CIDs.

import {
  checkFilesInfo, currentOf, FILE_OPERATIONS, fileUrl, isObject, KEY_KIND, MAX_WORK, MIN_FILE_LIMIT, openGitFile, publishRequest, RelayClient, RelayError, sentSize, standardKinds, validateRecord, workFor,
  type AnkhRecord, type FilesInfo, type GitFile, type KeepState, type Query,
} from '../../ref/src/index.ts';
import type { Signs, Work } from './signer.ts';

/** How long a relay may take to answer, and a file server to send some more of a file. */
const PATIENCE_MS = 30_000;
/** The most bytes read of a relay's answer: a page of 100 records of 64 KiB, and as many of their keys. */
const MAX_ANSWER = 16_777_216;
/** How long one token is used: less than the 10 minutes that it's good for (09 §1). */
const TOKEN_MS = 8 * 60_000;

/** Reads a body, and no more of it than `limit`. `came` is told whenever some does. */
async function read(res: Response, limit: number, came: () => void = () => {}): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let length = 0;
  for await (const part of res.body ?? []) {
    came();
    parts.push(part);
    length += part.length;
    if (length > limit) throw new Error(`${new URL(res.url).host} sent more than ${limit} bytes`);
  }
  return Buffer.concat(parts);
}

/** `fetch`, with an end to how long it takes and how much it reads. */
const bounded: typeof fetch = async (url, init) => {
  const res = await fetch(url, { ...init, signal: init?.signal === undefined ? AbortSignal.timeout(PATIENCE_MS) : init.signal });
  return new Response((await read(res, MAX_ANSWER)) as BodyInit, { status: res.status, headers: res.headers });
};

async function ask(url: string, init: RequestInit = {}): Promise<unknown> {
  const res = await bounded(url, init);
  const body: unknown = await res.json().catch(() => undefined);
  if (res.ok) return body;
  throw new RelayError(url, isObject(body) && typeof body.error === 'string' ? (body as { error: string }) : { error: 'error', message: `it answered ${res.status}` });
}

/** What went wrong, in words. `fetch` says only that it failed, and has why in its cause. */
export const reasonOf = (e: unknown): string => {
  const { message, cause } = e as Error;
  if (e instanceof RelayError) return `${new URL(e.relay).host}: ${message}`;
  return cause instanceof Error && cause.message ? cause.message : message;
};

const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Key records that were fetched, by their slots. */
const keys = new Map<string, AnkhRecord>();

export class Relay {
  private readonly client: RelayClient;
  constructor(url: string) {
    this.client = new RelayClient(url, bounded);
  }

  /** The records that match, the page's and those included with it, but for any that aren't valid. */
  async query(query: Query): Promise<AnkhRecord[]> {
    const { records, included } = await this.client.page(query);
    const all = [...records, ...included].filter((r) => isObject(r));
    const lacking = [...new Set(all.map((r) => r.key).filter((k): k is string => typeof k === 'string' && !keys.has(k)))];
    if (lacking.length) {
      const found = await this.client.query({ where: { kind: KEY_KIND, slot: { $in: lacking } }, limit: 100 });
      for (const k of found) if (isObject(k) && typeof k.slot === 'string' && lacking.includes(k.slot)) keys.set(k.slot, k);
    }
    return all.filter((r) => {
      const key = typeof r.key === 'string' ? keys.get(r.key) : undefined;
      return validateRecord(r, key ? [key] : []).valid;
    });
  }

  /** The current version at an address outside spaces. */
  async at(author: string, kind: string, slot: string): Promise<AnkhRecord | undefined> {
    const found = await this.query({ where: { author, kind, slot }, limit: 1 });
    return currentOf(found.filter((r) => r.author === author && r.kind === kind && r.slot === slot && r.space === undefined), standardKinds(kind));
  }

  /** Publishes a record, and first its key's if the relay lacks that. Throws a `RelayError`. */
  async publish(record: AnkhRecord, keyRecord: AnkhRecord, replaces?: string | null): Promise<void> {
    try {
      await this.client.publish(record, standardKinds, { replaces });
    } catch (e) {
      if (!(e instanceof RelayError) || e.code !== 'key-missing') throw e;
      await this.client.publish(keyRecord, standardKinds).catch((why) => {
        // Only the root can sign it again with work done, and that's the signer's to ask for.
        throw why instanceof RelayError && why.work !== undefined ? new Error(`${new URL(why.relay).host} asks for work on your key's record, which only your signer can do: have it publish that there`) : why;
      });
      await this.client.publish(record, standardKinds, { replaces });
    }
  }

  /** The work that some relays say they ask of a record. */
  static work(urls: readonly string[]): Work {
    return (fields) => workFor(fields, urls.map((url) => new RelayClient(url, bounded)), standardKinds);
  }
}

/** The record again with more work, if that's what any relay refused it for (10 §4), or undefined. */
export async function withMore(refusals: readonly unknown[], { id: _, sig: __, nonce: ___, author: ____, key: _____, ...template }: AnkhRecord, signer: Signs): Promise<AnkhRecord | undefined> {
  const bits = Math.max(0, ...refusals.flatMap((e) => (e instanceof RelayError && e.work !== undefined && e.work <= MAX_WORK ? [e.work] : [])));
  return bits === 0 ? undefined : signer.sign(template, () => bits);
}

export class FileServer {
  /** Its base URL. */
  readonly url: string;
  private readonly signer: Signs;
  private token?: { header: string; until: number };
  private info?: Promise<FilesInfo>;

  constructor(url: string, signer: Signs) {
    this.url = url;
    this.signer = signer;
  }

  /** The largest file it takes. */
  async maxBytes(): Promise<number> {
    this.info ??= ask(`${this.url}/info`).then((x) => checkFilesInfo(isObject(x) ? x.files : undefined));
    return (await this.info).maxBytes ?? MIN_FILE_LIMIT;
  }

  /** A request with a token to upload, and the key's record if the server lacks that. */
  private async signed(path: string, init: RequestInit): Promise<unknown> {
    if (!this.token || this.token.until < Date.now()) this.token = { header: await this.signer.token(this.url, [FILE_OPERATIONS.upload]), until: Date.now() + TOKEN_MS };
    const send = () => ask(this.url + path, { ...init, headers: { ...init.headers, Authorization: this.token!.header } });
    try {
      return await send();
    } catch (e) {
      if (!(e instanceof RelayError) || e.code !== 'key-missing') throw e;
      await ask(`${this.url}/records`, json(publishRequest(await this.signer.keyRecord(), standardKinds)));
      return send();
    }
  }

  /** Has it keep files, and says which of them it has to be sent (15 §4). */
  async keep(files: { cid: string; size: number }[]): Promise<Set<string>> {
    const answer = await this.signed('/files', json({ files }));
    const states = (isObject(answer) && Array.isArray(answer.files) ? answer.files : []) as KeepState[];
    const refused = states.find((s) => s.state === 'refused');
    if (refused?.state === 'refused') throw new Error(`${new URL(this.url).host} won't take ${refused.cid}: ${refused.error}`);
    const kept = new Set(states.filter((s) => s.state === 'kept').map((s) => s.cid));
    return new Set(files.map((f) => f.cid).filter((cid) => !kept.has(cid)));
  }

  async put(cid: string, bytes: Uint8Array, type: string): Promise<void> {
    // However long it takes: the connection says when it's gone.
    await this.signed(`/files/${cid}`, { method: 'PUT', body: bytes as BodyInit, headers: { 'Content-Type': type }, signal: null });
  }
}

/** A file from whichever mirror has it, opened, as it was before it was encrypted. */
export async function download(mirrors: readonly string[], file: GitFile): Promise<Uint8Array> {
  const failed: string[] = [];
  for (const mirror of mirrors) {
    const url = fileUrl(mirror, file.cid);
    const stop = new AbortController();
    let timer = setTimeout(() => stop.abort(new Error('nothing came')), PATIENCE_MS);
    try {
      const res = await fetch(url, { signal: stop.signal });
      if (!res.ok) throw new Error(`it answered ${res.status}`);
      const bytes = await read(res, sentSize(file), () => {
        clearTimeout(timer);
        timer = setTimeout(() => stop.abort(new Error('nothing more came')), PATIENCE_MS);
      });
      return openGitFile(bytes, file);
    } catch (e) {
      failed.push(`${new URL(url).host}: ${reasonOf(e)}`);
    } finally {
      clearTimeout(timer);
      stop.abort();
    }
  }
  throw new Error(`no mirror has ${file.cid} (${failed.join('; ')})`);
}

/** A small JSON file at a URL that mustn't redirect, such as a domain's names (kinds/account.md#names). */
export async function document(url: string): Promise<unknown> {
  return ask(url, { redirect: 'error' });
}

// A repository on Ankh (kinds/repository.md, kinds/repository-state.md): finding
// it, fetching what's lacking of its packs, and pushing.

import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createFileSecret, encodeGitFile, encodeRepositoryManifest, formatAddress, HOMES_KIND, identitiesOf, packsToMerge, parseAccount, parseAddress, parseLink, parseRepositoryManifest, RelayError, relaysOf, REPOSITORY_KIND, REPOSITORY_STATE_KIND, sentSize, timestamp,
  type AnkhRecord, type Body, type GitFile, type GitPack, type RepositoryManifest,
} from '../../ref/src/index.ts';
import { git, gitLines, gitSays, gitText, isWhole, objectsIn, present, setting, unpack } from './git.ts';
import { document, download, FileServer, reasonOf, Relay, withMore } from './net.ts';
import type { Signs } from './signer.ts';

const PACK_TYPE = 'application/x-git-packed-objects';
/** How many packs are fetched ahead of the one being unpacked. */
const AHEAD = 6;
/** How often a push starts again because someone else's came first. */
const MAX_TRIES = 5;

export type Say = (line: string) => void;

/** What the repository is at. */
export interface State {
  record: AnkhRecord;
  manifest: RepositoryManifest;
  mirrors: string[];
}

/** What a push does to one ref: `to` is undefined if it's to be deleted. */
export interface Change {
  ref: string;
  to: string | undefined;
  force: boolean;
}

const isHttps = (x: unknown): x is string => typeof x === 'string' && x.startsWith('https://') && URL.canParse(x) && !/[?#]|\/$/.test(x);
const later = (than?: AnkhRecord) => timestamp(Math.max(Date.now(), than ? Date.parse(than.updated!) + 1 : 0));

/** The relays the user knows, where to look for someone's homes. */
async function knownRelays(): Promise<string[]> {
  const urls = await setting('ankh.relay');
  for (const url of urls) if (!isHttps(url)) throw new Error(`ankh.relay: ${url} isn't an https URL without a / at its end`);
  return urls;
}

/** The file servers to upload to: those that are set, or these. */
export async function fileServers(otherwise: string[]): Promise<string[]> {
  const urls = await setting('ankh.files');
  for (const url of urls) if (!isHttps(url)) throw new Error(`ankh.files: ${url} isn't an https URL without a / at its end`);
  return urls.length ? urls : otherwise;
}

/** The first of `from` that gives something. Throws only if all fail. */
async function firstOf<T, R>(from: readonly T[], get: (x: T) => Promise<R | undefined>): Promise<R | undefined> {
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

/** Someone's homes (11 §2), as the relays have them that are known or were hinted at. */
export async function homesOf(identity: string, hints: readonly string[] = []): Promise<{ relays: string[]; files: string[] }> {
  const relays = [...new Set([...hints, ...(await knownRelays())])];
  if (relays.length === 0) throw new Error('no relay is known to look on: git config --global --add ankh.relay https://relay.example.com');
  const found = await firstOf(relays, (url) => new Relay(url).at(identity, HOMES_KIND, ''));
  const list = (x: unknown) => (Array.isArray(x) ? x.filter(isHttps) : []);
  const homes = list(found?.body.relays);
  // Whoever has no homes is read where they were found.
  return { relays: homes.length ? homes : relays, files: list(found?.body.files) };
}

/** The address a URL stands for (kinds/repository.md#cloning), and relays to look on. */
export async function resolve(url: string, get: (url: string) => Promise<unknown> = document): Promise<{ address: string; hints: string[] }> {
  const link = parseLink(url);
  if (link && parseAddress(link.uri)) return { address: link.uri, hints: link.relays };
  const named = /^ankh:\/\/(?:([^@/]+)@)?([^@/]+)\/([^/]+)\/?$/.exec(url);
  const account = named && parseAccount(`acct:${named[1] ?? '_'}@${named[2]}`);
  if (account?.type !== 'name') throw new Error(`${url} is neither ankh:: and an address or a link, nor ankh://name@domain/repository`);
  // Kept once found, as the domain may give the name to someone else (kinds/repository.md#cloning).
  const [kept] = process.env.GIT_DIR ? await setting(`ankh.${url}.address`) : [];
  const names = get(`https://${account.domain}/.well-known/ankh.json?name=${account.local}`);
  if (kept !== undefined && parseAddress(kept)) {
    // The domain is then only good for hints, if it still says something of them.
    const hints = await names.then((x) => relaysOf(x, parseAddress(kept)!.author), () => []);
    return { address: kept, hints };
  }
  const x = await names;
  const [identity] = identitiesOf(account, x) ?? [];
  if (!identity) throw new Error(`${account.domain} has nobody by the name ${account.local}`);
  const address = formatAddress(identity, REPOSITORY_KIND, named![3]!);
  if (process.env.GIT_DIR) await git(['config', `ankh.${url}.address`, address]);
  return { address, hints: relaysOf(x, identity) };
}

export class Repository {
  readonly address: string;
  readonly author: string;
  readonly slot: string;
  /** Its author's homes, the one that pushes go to first, first. */
  readonly relays: string[];
  /** Its author's file servers. */
  readonly files: string[];
  private readonly say: Say;

  private constructor(address: string, homes: { relays: string[]; files: string[] }, say: Say) {
    const { author, slot } = parseAddress(address)!;
    this.address = address;
    this.author = author;
    this.slot = slot;
    this.relays = homes.relays;
    this.files = homes.files;
    this.say = say;
  }

  static async open(url: string, say: Say = () => {}): Promise<Repository> {
    const { address, hints } = await resolve(url);
    const { author, kind, space } = parseAddress(address)!;
    if (kind !== REPOSITORY_KIND) throw new Error('that address isn\'t of a repository');
    if (space !== undefined) throw new Error('repositories in spaces aren\'t supported yet');
    return new Repository(address, await homesOf(author, hints), say);
  }

  /** Its `repository` record. */
  about(): Promise<AnkhRecord | undefined> {
    return firstOf(this.relays, (url) => new Relay(url).at(this.author, REPOSITORY_KIND, this.slot));
  }

  // -------------------------------------------------------------------------
  // What it's at

  /** Where the last state seen is noted, so that no relay can take this repository back to one before it. */
  private get seenFile(): string | undefined {
    const dir = process.env.GIT_DIR;
    return dir === undefined ? undefined : join(dir, 'ankh', createHash('sha256').update(this.address).digest('hex'));
  }

  private seen(): string | undefined {
    try {
      return this.seenFile && (JSON.parse(readFileSync(this.seenFile, 'utf8')) as { updated: string }).updated;
    } catch {
      return undefined;
    }
  }

  private see({ id, updated }: AnkhRecord): void {
    const file = this.seenFile;
    if (file === undefined) return;
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, JSON.stringify({ id, updated }));
  }

  /** Its state now, or undefined if nothing was pushed yet. To push, the first of its homes says, as pushes go there first. */
  async state(toPush = false): Promise<State | undefined> {
    const seen = this.seen();
    let old = false;
    const at = async (url: string) => {
      const r = await new Relay(url).at(this.author, REPOSITORY_STATE_KIND, this.slot);
      if (seen === undefined || (r && r.updated! >= seen)) return r;
      old = true;
      return undefined;
    };
    // To push, the first has to answer, though one that's new may not have it yet.
    const record = toPush ? ((await at(this.relays[0]!)) ?? (await firstOf(this.relays.slice(1), at))) : await firstOf(this.relays, at);
    if (!record) {
      if (old) throw new Error(`the relays have a state of this repository from before ${seen}, which was seen already. If its author did take it back, delete ${this.seenFile}`);
      return undefined;
    }
    const { manifest: file, mirrors } = record.body as unknown as { manifest: GitFile; mirrors: string[] };
    const manifest = parseRepositoryManifest(await download(mirrors, file), file);
    this.see(record);
    return { record, manifest, mirrors };
  }

  // -------------------------------------------------------------------------
  // Fetching (kinds/repository-state.md#fetching)

  /** Gets the packs that are lacking of these, and unpacks each once those before it are. */
  private async take(packs: readonly GitPack[], mirrors: readonly string[]): Promise<void> {
    const total = packs.reduce((n, p) => n + p.size, 0);
    if (packs.length) this.say(`Fetching ${packs.length === 1 ? 'a pack' : `${packs.length} packs`}, ${bytes(total)}`);
    const coming: Promise<Uint8Array>[] = [];
    const ask = (i: number) => {
      const pack = packs[i];
      if (!pack || coming[i]) return;
      coming[i] = download(mirrors, pack);
      // Whoever waits for it hears of it: until then it isn't unheard.
      coming[i].catch(() => {});
    };
    for (let i = 0; i < packs.length; i++) {
      for (let j = i; j < i + AHEAD; j++) ask(j);
      await unpack(await coming[i]!);
      delete coming[i];
    }
  }

  /** Has the local repository hold these objects of a state, and all that they lead to. */
  async fetch({ manifest, mirrors }: State, objects: readonly string[]): Promise<void> {
    if (await isWhole(objects)) return;
    const { packs } = manifest;
    const have = await present(packs.flatMap((p) => p.tips));
    const skipped = new Set<GitPack>();
    // Having an object isn't having all it leads to: a fetch may have broken off.
    const likely = packs.filter((p) => p.tips.every((t) => have.has(t)));
    if (await isWhole(likely.flatMap((p) => p.tips))) for (const p of likely) skipped.add(p);
    else for (const p of likely) if (await isWhole(p.tips)) skipped.add(p);
    await this.take(packs.filter((p) => !skipped.has(p)), mirrors);
    if (await isWhole(objects)) return;
    await this.take(packs.filter((p) => skipped.has(p)), mirrors);
    if (!(await isWhole(objects))) throw new Error('the repository is broken: its packs lack some of what its branches lead to');
  }

  // -------------------------------------------------------------------------
  // Pushing (kinds/repository-state.md#pushing)

  /**
   * Makes changes to its refs, and says of each what's wrong with it, or undefined if it's done.
   * `listed` is what the user saw each at: one that has changed since isn't overwritten, even by force.
   */
  async push(changes: readonly Change[], listed: ReadonlyMap<string, string>, signer: Signs, o: { atomic?: boolean; dryRun?: boolean } = {}): Promise<Map<string, string | undefined>> {
    if ((await gitText(['rev-parse', '--is-shallow-repository'])) === 'true') throw new Error('this is a shallow clone, which lacks some of what it would push: git fetch --unshallow');
    for (let i = 0; i < MAX_TRIES; i++) {
      const state = await this.state(true);
      const wrong = new Map<string, string | undefined>();
      for (const c of changes) wrong.set(c.ref, await this.whyNot(c, state, listed));
      const some = [...wrong.values()].some((w) => w !== undefined);
      if (some && o.atomic) for (const [ref, w] of wrong) wrong.set(ref, w ?? 'atomic push failed');
      const good = changes.filter((c) => wrong.get(c.ref) === undefined);
      if (good.length === 0 || o.dryRun || (await this.tryPush(good, state, signer))) return wrong;
      this.say('Someone else pushed in the meantime: trying again');
    }
    throw new Error('others keep pushing first: try again later');
  }

  private async whyNot({ ref, to, force }: Change, state: State | undefined, listed: ReadonlyMap<string, string>): Promise<string | undefined> {
    const now = state?.manifest.refs[ref];
    if (now !== listed.get(ref)) return 'fetch first';
    if (to === undefined) return ref === state?.manifest.head ? 'it\'s the main branch' : now === undefined ? 'there\'s no such ref' : undefined;
    if (force || now === undefined || now === to) return undefined;
    if (!ref.startsWith('refs/heads/')) return 'already exists';
    if (!(await present([now])).has(now)) return 'fetch first';
    return (await gitSays(['merge-base', '--is-ancestor', now, to])) ? undefined : 'non-fast-forward';
  }

  /** One try: false if someone else's push came first. */
  private async tryPush(changes: readonly Change[], state: State | undefined, signer: Signs): Promise<boolean> {
    const refs: Record<string, string> = { ...state?.manifest.refs };
    for (const { ref, to } of changes) {
      if (to === undefined) delete refs[ref];
      else refs[ref] = to;
    }
    const head = state?.manifest.head ?? (await mainOf(changes));
    const hidden = state?.manifest !== undefined && (state.record.body.manifest as GitFile).secret !== undefined;

    const { servers, mirrors } = await this.servers(state, signer);
    const limit = Math.min(...(await Promise.all(servers.map((s) => s.maxBytes()))));
    const made = new Map<string, Uint8Array>();
    const pack = async (want: string[], not: string[]): Promise<GitPack[]> =>
      (await makePacks(want, not, limit)).map((plain) => {
        const { bytes, file } = encodeGitFile(plain, hidden ? createFileSecret() : undefined);
        made.set(file.cid, bytes);
        return { ...file, tips: want };
      });

    const before = state?.manifest.packs ?? [];
    const there = new Set([...Object.values(state?.manifest.refs ?? {}), ...before.flatMap((p) => p.tips)]);
    const want = [...new Set(changes.map((c) => c.to).filter((x): x is string => x !== undefined && !there.has(x)))];
    let packs = [...before, ...(want.length ? await pack(want, [...(await present(there))]) : [])];

    const merge = packsToMerge(packs);
    if (merge) {
      try {
        const old = packs.slice(merge.start, merge.end);
        const first = packs.slice(0, merge.start);
        this.say(`Merging ${old.length} packs into one`);
        const tips = await independent(old.flatMap((p) => p.tips));
        // What some of them have may be on no branch any more, and so not here.
        const known = old.filter((p) => !made.has(p.cid));
        if (state) await this.fetch({ ...state, manifest: { ...state.manifest, packs: before } }, known.flatMap((p) => p.tips));
        packs = [...first, ...(await pack(tips, [...(await present(first.flatMap((p) => p.tips)))])), ...packs.slice(merge.end)];
      } catch (e) {
        // It's only to save fetches: another push will do it.
        this.say(`Not merged: ${reasonOf(e)}`);
      }
    }

    const manifest: RepositoryManifest = { ...(state?.manifest as object | undefined), ...(head === undefined ? {} : { head }), refs, packs };
    const encoded = encodeRepositoryManifest(manifest, hidden ? createFileSecret() : undefined);
    made.set(encoded.manifest.cid, encoded.bytes);
    await this.upload(servers, manifest, encoded.manifest, made, state?.mirrors ?? []);

    if (!state) await this.announce(refs, head, signer);
    const now = later(state?.record);
    const commit = head === undefined ? undefined : refs[head];
    const { commit: _, ...rest } = state?.record.body ?? {};
    const body: Body = { ...rest, manifest: { ...encoded.manifest }, mirrors, ...(commit === undefined ? {} : { commit }) };
    const record = await signer.sign({ kind: REPOSITORY_STATE_KIND, slot: this.slot, published: state?.record.published ?? now, updated: now, body }, Relay.work(this.relays));
    return this.publish(record, signer, state?.record.id ?? null);
  }

  /** The file servers to upload to, and the mirrors that the state names. */
  private async servers(state: State | undefined, signer: Signs): Promise<{ servers: FileServer[]; mirrors: string[] }> {
    const known = (state?.mirrors ?? []).map((m) => /^(.*)\/files\/\{cid\}$/.exec(m)?.[1]).filter((x) => x !== undefined);
    const urls = await fileServers(known.length ? known : this.files);
    if (urls.length === 0) throw new Error('no file server is known to upload to: git config ankh.files https://files.example.com');
    // Those that nothing can be uploaded to here, such as an IPFS gateway, wouldn't have what's new.
    return { servers: urls.map((u) => new FileServer(u, signer)), mirrors: urls.map((u) => `${u}/files/{cid}`) };
  }

  /** Has each server keep every file of the state, and sends those it lacks. One that has them all is enough. */
  private async upload(servers: readonly FileServer[], manifest: RepositoryManifest, file: GitFile, made: ReadonlyMap<string, Uint8Array>, from: readonly string[]): Promise<void> {
    const files: GitFile[] = [...manifest.packs, file];
    const hidden = file.secret !== undefined;
    const failed: string[] = [];
    for (const server of servers) {
      try {
        const lacking = await server.keep(files.map((f) => ({ cid: f.cid, size: sentSize(f) })));
        const send = files.filter((f) => lacking.has(f.cid));
        if (send.length > 0) this.say(`Uploading ${bytes(send.reduce((n, f) => n + f.size, 0))} to ${new URL(server.url).host}`);
        // The manifest last, so that whoever has it finds the rest.
        for (const f of send) {
          const body = made.get(f.cid) ?? encodeAgain(f, await download(from, f));
          await server.put(f.cid, body, hidden ? 'application/octet-stream' : f === file ? 'application/json' : PACK_TYPE);
        }
      } catch (e) {
        failed.push(reasonOf(e));
      }
    }
    if (failed.length === servers.length) throw new Error(failed.join('; '));
    for (const f of failed) this.say(`warning: not on every file server, until another push: ${f}`);
  }

  /** The `repository` record, at the first push, if there's none yet. */
  private async announce(refs: Readonly<Record<string, string>>, head: string | undefined, signer: Signs): Promise<void> {
    if (await this.about()) return;
    const main = head === undefined ? undefined : refs[head];
    const first = main === undefined ? undefined : (await gitLines(['rev-list', '--max-parents=0', main])).at(-1);
    const now = later();
    const record = await signer.sign({ kind: REPOSITORY_KIND, slot: this.slot, published: now, updated: now, body: { name: this.slot, ...(first === undefined ? {} : { firstCommit: first }) } }, Relay.work(this.relays));
    await this.publish(record, signer, null);
  }

  /** Publishes to the first home, and if it takes the record, to the rest. False if another version came first. */
  async publish(record: AnkhRecord, signer: Signs, replaces: string | null): Promise<boolean> {
    const key = await signer.keyRecord();
    const [first, ...rest] = this.relays.map((url) => new Relay(url));
    for (let tries = 0; ; tries++) {
      try {
        await first!.publish(record, key, replaces);
        break;
      } catch (e) {
        if (e instanceof RelayError && e.code === 'conflict') return false;
        const more = tries < 3 ? await withMore([e], record, signer) : undefined;
        if (!more) throw e;
        record = more;
      }
    }
    if (record.kind === REPOSITORY_STATE_KIND) this.see(record);
    // The first has decided which comes next, whatever these have.
    await Promise.all(rest.map((r) => r.publish(record, key).catch((e) => this.say(`warning: not on every home: ${reasonOf(e)}`))));
    return true;
  }
}

/** The main branch of a repository that has none: the one checked out here, if it's pushed, or the first that is. */
async function mainOf(changes: readonly Change[]): Promise<string | undefined> {
  const pushed = changes.filter((c) => c.to !== undefined && c.ref.startsWith('refs/heads/')).map((c) => c.ref);
  const here = await gitText(['symbolic-ref', '-q', 'HEAD']).catch(() => '');
  return pushed.includes(here) ? here : pushed[0];
}

/** Of some objects, without the commits that others of them lead to. */
async function independent(objects: readonly string[]): Promise<string[]> {
  const all = [...new Set(objects)];
  const types = await gitLines(['cat-file', '--batch-check=%(objectname) %(objecttype)'], all.join('\n') + '\n');
  const commits = types.filter((l) => l.endsWith(' commit')).map((l) => l.split(' ')[0]!);
  const others = all.filter((o) => !commits.includes(o));
  return [...(commits.length > 1 ? await gitLines(['merge-base', '--independent', ...commits]) : commits), ...others];
}

/** Packs of what `want` leads to and `not` doesn't: one that may need what `not` has, or if it's over `limit`, several that need nothing. None if there's nothing. */
export async function makePacks(want: readonly string[], not: readonly string[], limit: number): Promise<Uint8Array[]> {
  const revs = [...want, ...not.map((o) => `^${o}`)].join('\n') + '\n';
  const pack = await git(['pack-objects', '--revs', '--thin', '--stdout', '--delta-base-offset', '-q'], revs);
  if (objectsIn(pack) === 0) return [];
  // An encrypted file is a little larger (06 §3).
  const most = Math.floor(limit * 0.95);
  if (pack.length <= most) return [pack];
  const dir = mkdtempSync(join(tmpdir(), 'git-ankh-'));
  try {
    await git(['pack-objects', '--revs', '--delta-base-offset', '-q', `--max-pack-size=${most}`, join(dir, 'pack')], revs);
    return readdirSync(dir).filter((f) => f.endsWith('.pack')).sort().map((f) => readFileSync(join(dir, f)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The bytes a server has of a file that was opened: the same again, as its secret makes only one. */
const encodeAgain = (f: GitFile, plain: Uint8Array) => encodeGitFile(plain, f.secret).bytes;

export function bytes(n: number): string {
  return n < 1024 ? `${n} bytes` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KiB` : `${(n / 1024 ** 2).toFixed(1)} MiB`;
}

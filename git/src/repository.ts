// A repository on Ankh (kinds/repository.md, kinds/repository-state.md): finding
// it, fetching what's lacking of its packs, and pushing.

import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  encodeRepositoryManifest, formatAddress, gitFile, MAX_PACKS, packsToMerge, parseAccount, parseAddress, parseLink, parseRepositoryManifest, relaysOf, REPOSITORY_KIND, REPOSITORY_STATE_KIND,
  type AnkhRecord, type Body, type GitFile, type GitPack, type RepositoryManifest,
} from '../../ref/src/index.ts';
import { git, gitLines, gitSays, gitText, isWhole, objectsIn, present, setting, unpack } from './git.ts';
import { bytes, document, download, FileRelay, findHomes, firstOf, forFiles, forRecords, isHttps, later, namesUrl, publishToHomes, reasonOf, Relay, whoIs, type Say } from './net.ts';
import type { Signs } from './signer.ts';

const PACK_TYPE = 'application/x-git-packed-objects';
/** How many packs are fetched ahead of the one being unpacked. */
const AHEAD = 6;
/** The most packs before some are merged. A test sets it lower, as each push takes seconds. */
const MOST_PACKS = Number(process.env.ANKH_TEST_MOST_PACKS) || MAX_PACKS;
/** How often a push starts again because someone else's came first. */
const MAX_TRIES = 5;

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

/** The relays the user knows, where to look for someone's homes. */
async function knownRelays(): Promise<string[]> {
  const urls = await setting('ankh.relay');
  for (const url of urls) if (!isHttps(url)) throw new Error(`ankh.relay: ${url} isn't an https URL without a / at its end`);
  return urls;
}

/** The relays to upload to: those that are set, or these, or else where someone's files go. */
export async function fileRelays(homes: readonly string[], otherwise: string[] = []): Promise<string[]> {
  const urls = await setting('ankh.files');
  for (const url of urls) if (!isHttps(url)) throw new Error(`ankh.files: ${url} isn't an https URL without a / at its end`);
  if (urls.length) return urls;
  return otherwise.length ? otherwise : forFiles(homes);
}

/** Someone's homes, as the relays have them that are known or were hinted at. */
export async function homesOf(identity: string, hints: readonly string[] = []): Promise<string[]> {
  const relays = [...hints, ...(await knownRelays())];
  if (relays.length === 0) throw new Error('no relay is known to look on: git config --global --add ankh.relay https://relay.example.com');
  return findHomes(identity, relays);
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
  const names = get(namesUrl(account));
  if (kept !== undefined && parseAddress(kept)) {
    // The domain is then only good for hints, if it still says something of them.
    const hints = await names.then((x) => relaysOf(x, parseAddress(kept)!.author), () => []);
    return { address: kept, hints };
  }
  const { identity, hints } = whoIs(account, await names);
  const address = formatAddress(identity, REPOSITORY_KIND, named![3]!);
  if (process.env.GIT_DIR) await git(['config', `ankh.${url}.address`, address]);
  return { address, hints };
}

export class Repository {
  readonly address: string;
  readonly author: string;
  readonly slot: string;
  /** Its author's homes, in order. */
  readonly homes: readonly string[];
  private readonly say: Say;

  private constructor(address: string, homes: readonly string[], say: Say) {
    const { author, slot } = parseAddress(address)!;
    this.address = address;
    this.author = author;
    this.slot = slot;
    this.homes = homes;
    this.say = say;
  }

  static async open(url: string, say: Say = () => {}): Promise<Repository> {
    const { address, hints } = await resolve(url);
    const { author, kind } = parseAddress(address)!;
    if (kind !== REPOSITORY_KIND) throw new Error('that address isn\'t of a repository');
    return new Repository(address, await homesOf(author, hints), say);
  }

  /** Its `repository` record. */
  about(): Promise<AnkhRecord | undefined> {
    return firstOf(this.homes, (url) => new Relay(url).at(this.author, REPOSITORY_KIND, this.slot));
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
    const [first, ...rest] = toPush ? await forRecords(this.homes) : this.homes;
    const record = toPush ? ((await at(first!)) ?? (await firstOf(rest, at))) : await firstOf(this.homes, at);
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

    const { uploads, mirrors } = await this.uploads(state, signer);
    const limit = Math.min(...(await Promise.all(uploads.map((u) => u.maxBytes()))));
    const made = new Map<string, Uint8Array>();
    const pack = async (want: string[], not: string[]): Promise<GitPack[]> =>
      (await makePacks(want, not, limit)).map((bytes) => {
        const file = gitFile(bytes);
        made.set(file.cid, bytes);
        return { ...file, tips: want };
      });

    const before = state?.manifest.packs ?? [];
    const there = new Set([...Object.values(state?.manifest.refs ?? {}), ...before.flatMap((p) => p.tips)]);
    const want = [...new Set(changes.map((c) => c.to).filter((x): x is string => x !== undefined && !there.has(x)))];
    let packs = [...before, ...(want.length ? await pack(want, [...(await present(there))]) : [])];

    const merge = packsToMerge(packs, MOST_PACKS, MOST_PACKS / 2);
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
    const encoded = encodeRepositoryManifest(manifest);
    made.set(encoded.manifest.cid, encoded.bytes);
    await this.upload(uploads, manifest, encoded.manifest, made, state?.mirrors ?? []);

    if (!state) await this.announce(refs, head, signer);
    const now = later(state?.record);
    const commit = head === undefined ? undefined : refs[head];
    const { commit: _, ...rest } = state?.record.body ?? {};
    const body: Body = { ...rest, manifest: { ...encoded.manifest }, mirrors, ...(commit === undefined ? {} : { commit }) };
    const record = await signer.sign({ kind: REPOSITORY_STATE_KIND, slot: this.slot, published: state?.record.published ?? now, updated: now, body }, Relay.work(this.homes));
    return this.publish(record, signer, state?.record.id ?? null);
  }

  /** The relays to upload to, and the mirrors that the state names. */
  private async uploads(state: State | undefined, signer: Signs): Promise<{ uploads: FileRelay[]; mirrors: string[] }> {
    const known = (state?.mirrors ?? []).map((m) => /^(.*)\/files\/\{cid\}$/.exec(m)?.[1]).filter((x) => x !== undefined);
    const urls = await fileRelays(this.homes, known);
    if (urls.length === 0) throw new Error('no relay is known to upload files to: git config ankh.files https://files.example.com');
    // Those that nothing can be uploaded to here, such as an IPFS gateway, wouldn't have what's new.
    return { uploads: urls.map((u) => new FileRelay(u, signer)), mirrors: urls.map((u) => `${u}/files/{cid}`) };
  }

  /** Has each relay keep every file of the state, and sends those it lacks. One that has them all is enough. */
  private async upload(relays: readonly FileRelay[], manifest: RepositoryManifest, file: GitFile, made: ReadonlyMap<string, Uint8Array>, from: readonly string[]): Promise<void> {
    const files: GitFile[] = [...manifest.packs, file];
    const failed: string[] = [];
    for (const relay of relays) {
      try {
        const lacking = await relay.keep(files.map((f) => ({ cid: f.cid, size: f.size })));
        const send = files.filter((f) => lacking.has(f.cid));
        if (send.length > 0) this.say(`Uploading ${bytes(send.reduce((n, f) => n + f.size, 0))} to ${new URL(relay.url).host}`);
        // The manifest last, so that whoever has it finds the rest.
        for (const f of send) {
          const body = made.get(f.cid) ?? await download(from, f);
          await relay.put(f.cid, body, f === file ? 'application/json' : PACK_TYPE);
        }
      } catch (e) {
        failed.push(reasonOf(e));
      }
    }
    if (failed.length === relays.length) throw new Error(failed.join('; '));
    for (const f of failed) this.say(`warning: not on every relay that files go to, until another push: ${f}`);
  }

  /** The `repository` record, at the first push, if there's none yet. */
  private async announce(refs: Readonly<Record<string, string>>, head: string | undefined, signer: Signs): Promise<void> {
    if (await this.about()) return;
    const main = head === undefined ? undefined : refs[head];
    const first = main === undefined ? undefined : (await gitLines(['rev-list', '--max-parents=0', main])).at(-1);
    const now = later();
    const record = await signer.sign({ kind: REPOSITORY_KIND, slot: this.slot, published: now, updated: now, body: { name: this.slot, ...(first === undefined ? {} : { firstCommit: first }) } }, Relay.work(this.homes));
    await this.publish(record, signer, null);
  }

  /** Publishes to the first home, and if it takes the record, to the rest. False if another version came first. */
  async publish(record: AnkhRecord, signer: Signs, replaces: string | null): Promise<boolean> {
    const taken = await publishToHomes(this.homes, record, signer, replaces, this.say);
    if (taken?.kind === REPOSITORY_STATE_KIND) this.see(taken);
    return taken !== undefined;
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
  if (pack.length <= limit) return [pack];
  const dir = mkdtempSync(join(tmpdir(), 'git-ankh-'));
  try {
    await git(['pack-objects', '--revs', '--delta-base-offset', '-q', `--max-pack-size=${limit}`, join(dir, 'pack')], revs);
    return readdirSync(dir).filter((f) => f.endsWith('.pack')).sort().map((f) => readFileSync(join(dir, f)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

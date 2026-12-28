// kinds/repository-state.md: Git repositories. A repository's state names a manifest, which
// lists its branches and tags, and the packs that have what they lead to. Relays can't check
// one, so whoever fetches from a repository does. Running Git is the caller's (../../git/).

import { parseAddress } from './address.ts';
import { canonical, fail, isObject, isWellFormedCid, rawCid, utf8 } from './codec.ts';
import { decryptFile, encryptedFileSize, encryptFile } from './files.ts';
import { compilePattern } from './iregexp.ts';
import { checkValue, GIT_OBJECT_PATTERN, ISSUE_KIND, ISSUE_STATUS_KIND, PULL_REQUEST_KIND } from './kinds.ts';
import { uriOf, type AnkhRecord } from './record.ts';
import { isFile, manifestJson } from './sites.ts';

/** A file as a repository's records name it: its `cid` is of its bytes on a server, and its `size` before it's encrypted, if it has a `secret` (06 §3). */
export type GitFile = {
  cid: string;
  size: number;
  secret?: string;
};

/** A pack of a repository, and the objects that whoever has them all, with what they lead to, needs none of it (kinds/repository-state.md#packs). */
export interface GitPack extends GitFile {
  tips: string[];
}

/** kinds/repository-state.md#the-manifest */
export interface RepositoryManifest {
  /** The branch that a clone checks out. */
  head?: string;
  /** The object that each branch and tag names. */
  refs: Record<string, string>;
  /** Each may need objects of those before it. */
  packs: GitPack[];
}

/** kinds/repository-state.md#merging-packs: how many packs a repository has at most before some are merged, and how many of the last stay as they are. */
export const MAX_PACKS = 100;
export const RECENT_PACKS = 50;

const OBJECT = compilePattern(GIT_OBJECT_PATTERN);

/** Is this the full name of a branch, a tag or another ref, as Git allows them (kinds/repository-state.md#the-manifest)? */
export function isRefName(x: unknown): x is string {
  if (typeof x !== 'string' || !x.isWellFormed() || !x.startsWith('refs/') || x.endsWith('.')) return false;
  if (/[\u0000-\u0020\u007f~^:?*[\\]|\.\.|@\{/.test(x)) return false;
  return x.split('/').every((s) => s !== '' && !s.startsWith('.') && !s.endsWith('.lock'));
}

function checkFile(x: unknown, at: string): asserts x is GitFile {
  if (!isObject(x)) fail('invalid', `${at}: must be an object`);
  if (!isWellFormedCid(x.cid)) fail('invalid', `${at}.cid: must be a CID`);
  if (!Number.isSafeInteger(x.size) || (x.size as number) < 1) fail('invalid', `${at}.size: must be an integer from 1`);
  if (x.secret !== undefined) checkValue({ type: 'key', role: ['file'] }, x.secret, `${at}.secret`, {});
}

/** Checks a manifest against kinds/repository-state.md#the-manifest. Members it doesn't name are ignored. */
export function checkRepositoryManifest(x: unknown): asserts x is RepositoryManifest {
  if (!isObject(x)) fail('invalid', 'manifest: must be an object');
  if (!isObject(x.refs)) fail('invalid', 'manifest.refs: must be an object');
  if (!Array.isArray(x.packs)) fail('invalid', 'manifest.packs: must be an array');
  if (x.head !== undefined && !(isRefName(x.head) && x.head.startsWith('refs/heads/'))) fail('invalid', 'manifest.head: must be the full name of a branch');
  let length: number | undefined;
  const checkObject = (o: unknown, at: string) => {
    if (typeof o !== 'string' || !OBJECT.matches(o)) fail('invalid', `${at}: must be the name of an object, in 40 or 64 hex digits`);
    // SHA-1's and SHA-256's: a repository has one or the other.
    if (o.length !== (length ??= o.length)) fail('invalid', `${at}: isn't as long as the others`);
  };
  for (const [name, object] of Object.entries(x.refs)) {
    const at = `manifest.refs[${JSON.stringify(name)}]`;
    if (!isRefName(name)) fail('invalid', `${at}: not the full name of a ref`);
    checkObject(object, at);
  }
  const seen = new Set<string>();
  for (const [i, pack] of x.packs.entries()) {
    const at = `manifest.packs[${i}]`;
    checkFile(pack, at);
    if (seen.has(pack.cid)) fail('invalid', `${at}.cid: is there twice`);
    seen.add(pack.cid);
    const { tips } = pack as unknown as Record<string, unknown>;
    if (!Array.isArray(tips) || tips.length === 0) fail('invalid', `${at}.tips: must be an array with at least one object`);
    for (const [j, o] of tips.entries()) checkObject(o, `${at}.tips[${j}]`);
  }
  if (Object.keys(x.refs).length > 0 && x.packs.length === 0) fail('invalid', 'manifest.packs: has none, though there are refs');
}

/** The bytes to upload of a file of a repository's, encrypted if it's given a secret, and what names it. */
export function encodeGitFile(plain: Uint8Array, secret?: string): { bytes: Uint8Array; file: GitFile } {
  const bytes = secret === undefined ? plain : encryptFile(secret, plain);
  return { bytes, file: { cid: rawCid(bytes), size: plain.length, ...(secret === undefined ? {} : { secret }) } };
}

/** How many bytes a server sends of a file: a reader stops there. */
export const sentSize = (file: GitFile): number => (file.secret === undefined ? file.size : encryptedFileSize(file.size));

/** What's in a file, from the bytes a server sent of it. Throws unless they are the ones named. */
export function openGitFile(bytes: Uint8Array, file: GitFile): Uint8Array {
  if (!isFile(bytes, { cid: file.cid, size: sentSize(file) })) fail('invalid', `not the bytes of ${file.cid}`);
  return file.secret === undefined ? bytes : decryptFile(file.secret, file.size, bytes);
}

/** The bytes of a manifest to upload, encrypted if it's given a secret, and what a repository's state says of them. */
export function encodeRepositoryManifest(manifest: RepositoryManifest, secret?: string): { bytes: Uint8Array; manifest: GitFile } {
  checkRepositoryManifest(manifest);
  const { bytes, file } = encodeGitFile(utf8(canonical(manifest)), secret);
  return { bytes, manifest: file };
}

/** The manifest these bytes are, checked against what a repository's state says of it (kinds/repository-state.md#the-manifest). */
export function parseRepositoryManifest(bytes: Uint8Array, ref: GitFile): RepositoryManifest {
  const x = manifestJson(openGitFile(bytes, ref));
  checkRepositoryManifest(x);
  return x;
}

/**
 * Which packs to make into one, from the one at `start` to before `end`, or undefined if there are few enough
 * (kinds/repository-state.md#merging-packs): of all but the last, those from the first that isn't larger than all
 * after it together, so that what's large is seldom sent again.
 */
export function packsToMerge(packs: readonly Pick<GitPack, 'size'>[]): { start: number; end: number } | undefined {
  if (packs.length <= MAX_PACKS) return undefined;
  const end = packs.length - RECENT_PACKS;
  // One alone would only be itself again.
  let start = end - 2;
  // All the way back, as one that's a little larger than the next mustn't keep many small ones apart.
  for (let i = end - 1, after = 0; i >= 0; after += packs[i--]!.size) if (packs[i]!.size <= after) start = Math.min(start, i);
  return { start, end };
}

export type IssueState = 'open' | 'closed' | 'merged' | 'withdrawn';

/**
 * What became of an issue or a pull request (kinds/issue-status.md#whose-word-counts), by the records of kind
 * `issue-status` that someone found, whoever wrote them: only its repository's author's counts.
 */
export function issueState(issue: AnkhRecord, statuses: readonly AnkhRecord[]): IssueState {
  if (issue.kind !== ISSUE_KIND && issue.kind !== PULL_REQUEST_KIND) fail('invalid', 'neither an issue nor a pull request');
  const { repository, withdrawn } = issue.body;
  const owner = parseAddress(repository)?.author;
  const own = statuses.find((s) => s.kind === ISSUE_STATUS_KIND && s.author === owner && s.space === issue.space && s.body.repository === repository && s.body.subject === uriOf(issue));
  const status = own?.body.status as IssueState | undefined;
  return status !== undefined && status !== 'open' ? status : withdrawn === true ? 'withdrawn' : 'open';
}

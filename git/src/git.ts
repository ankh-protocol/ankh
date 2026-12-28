// Running Git itself. What it's given that came from elsewhere goes in on its
// input, or has been checked to be the name of an object or a ref, so nothing
// of it can be taken for an option.

import { spawn } from 'node:child_process';

export class GitError extends Error {
  readonly code: number | null;
  constructor(args: readonly string[], code: number | null, stderr: string) {
    super(`git ${args[0]}: ${stderr.trim() || `failed (${code})`}`);
    this.code = code;
  }
}

/** Runs Git, in the repository that `GIT_DIR` or the folder says, and gives what it writes. Throws a `GitError` if it fails. */
export function git(args: readonly string[], input: Uint8Array | string = ''): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const p = spawn('git', args, { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, LC_ALL: 'C' } });
    const out: Buffer[] = [];
    let err = '';
    p.stdout.on('data', (b: Buffer) => out.push(b));
    p.stderr.on('data', (b: Buffer) => (err = (err + b).slice(-4_000)));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new GitError(args, code, err))));
    // It may end before it has read everything: what it exits with says why.
    p.stdin.on('error', () => {});
    p.stdin.end(input);
  });
}

export const gitText = async (args: readonly string[], input?: string): Promise<string> => (await git(args, input)).toString().trim();
export const gitLines = async (args: readonly string[], input?: string): Promise<string[]> => (await gitText(args, input)).split('\n').filter(Boolean);

/** Whether it says yes, by how it exits: 0 or 1. */
export async function gitSays(args: readonly string[], input?: string): Promise<boolean> {
  try {
    await git(args, input);
    return true;
  } catch (e) {
    if (e instanceof GitError && e.code === 1) return false;
    throw e;
  }
}

/** The values of a setting, those of the repository last. */
export async function setting(name: string): Promise<string[]> {
  try {
    return await gitLines(['config', '--get-all', name]);
  } catch (e) {
    if (e instanceof GitError) return [];
    throw e;
  }
}

/** Which of these objects the repository has. */
export async function present(objects: Iterable<string>): Promise<Set<string>> {
  const asked = [...new Set(objects)];
  if (asked.length === 0) return new Set();
  const lines = await gitLines(['cat-file', '--batch-check=%(objectname) %(objecttype)'], asked.join('\n') + '\n');
  return new Set(lines.filter((l) => !l.endsWith(' missing')).map((l) => l.split(' ')[0]!));
}

/** Whether it has these objects and all they lead to. What its own refs lead to, it has. */
export async function isWhole(objects: readonly string[]): Promise<boolean> {
  if (objects.length === 0) return true;
  try {
    await git(['rev-list', '--objects', '--quiet', '--stdin', '--not', '--all'], objects.join('\n') + '\n');
    return true;
  } catch (e) {
    if (e instanceof GitError) return false;
    throw e;
  }
}

/** How many objects a pack says it has. */
export function objectsIn(pack: Uint8Array): number {
  if (pack.length < 12 || Buffer.from(pack.subarray(0, 4)).toString() !== 'PACK') throw new Error('not a packfile');
  return new DataView(pack.buffer, pack.byteOffset).getUint32(8);
}

/** Fewer objects than this are kept each by itself, as Git does, so that small packs don't pile up. */
const UNPACK_LIMIT = 100;

/** Puts what's in a pack in the repository. It may need objects that are there already. */
export async function unpack(pack: Uint8Array): Promise<void> {
  const check = (await setting('fetch.fsckObjects')).at(-1) ?? (await setting('transfer.fsckObjects')).at(-1);
  const strict = check === 'true' ? ['--strict'] : [];
  if (objectsIn(pack) < UNPACK_LIMIT) await git(['unpack-objects', '-q', ...strict], pack);
  else await git(['index-pack', '--stdin', '--fix-thin', ...strict], pack);
}

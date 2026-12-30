// Runs every check, but for those that passed before with the same files: `npm test`.
//
// A test file's key is the hash of all it's made of: itself, what it imports, what
// that imports, the files and folders they name by a relative path, and the locked
// versions of packages. A key that passed is kept in Git's own folder, which all
// worktrees share, so what passed on a branch needn't run again once it's merged.
//
//   npm test               what changed, in all packages
//   npm test push relay    only checks whose names have one of these in them
//   npm test -- --all      also what passed before
//   npm test -- --list     what would run, without running it

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism, homedir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
process.chdir(ROOT);
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });

const PACKAGES = ['ref', 'relay', 'push', 'containers', 'live', 'site'];
const GIT_DIR = git('rev-parse', '--path-format=absolute', '--git-common-dir').trim();
const PASSED = join(GIT_DIR, 'ankh-passed');
/** The keys and signatures that ref/test/helpers.ts keeps, and the code that Node has compiled. */
const KEPT = join(GIT_DIR, 'ankh-kept');
const KEEPS = { ANKH_KEPT: join(KEPT, 'keys'), NODE_COMPILE_CACHE: join(KEPT, 'compiled') };
const KEPT_MS = 30 * 86_400_000;
/** Changes whenever what a key stands for does. */
const VERSION = `1 ${process.version}`;

/** CleverLang, which checks the proofs, if it's here. */
const clever = [process.env.CLEVER, 'clever', join(homedir(), '.clever/bin/clever')].flatMap((command) => {
  if (!command) return [];
  const { status, stdout } = spawnSync(command, ['--version'], { encoding: 'utf8' });
  return status === 0 ? [{ command, version: stdout.trim() }] : [];
})[0];

const args = process.argv.slice(2);
const all = args.includes('--all');
const list = args.includes('--list');
const wanted = args.filter((a) => !a.startsWith('--'));

// ---------------------------------------------------------------------------
// What files there are, and what each of them needs.

const files = [...new Set(git('ls-files', '-co', '--exclude-standard', '-z').split('\0'))].filter((f) => f && existsSync(f) && statSync(f).isFile()).sort();
const isFile = new Set(files);
const under = (dir: string) => files.filter((f) => dir === '' || f.startsWith(`${dir}/`));

const memo = <T>(f: (x: string) => T) => {
  const known = new Map<string, T>();
  return (x: string): T => {
    if (!known.has(x)) known.set(x, f(x));
    return known.get(x)!;
  };
};
const hash = (...parts: (string | Uint8Array)[]) => {
  const h = createHash('sha256');
  for (const p of parts) h.update(p).update('\0');
  return h.digest('hex');
};
const text = memo((f) => readFileSync(f, 'utf8'));
const beside = (file: string, path: string) => posix.normalize(posix.join(posix.dirname(file), path)).replace(/\/$/, '').replace(/^\.$/, '');

const IMPORT = /^(?:import|export)\s+(type\s)?(?:([^'";]*?)\s*from\s*)?'(\.[^']+)'/gm;
/** What starts as a relative path. Of one that is put together, what comes before its first part that isn't known. */
const PATH = /(['"`])(\.\.?\/[^'"`$\n]*)(\$\{)?/g;

interface Import {
  from: string;
  type: boolean;
  /** What it takes from it by name, or undefined for all of it. */
  names?: string[];
}

/** The imports of a file, and the other files and folders it names. */
const needs = memo((file): { imports: Import[]; paths: string[] } => {
  if (!/\.(ts|mts|js|mjs|astro)$/.test(file)) return { imports: [], paths: [] };
  const imports: Import[] = [];
  const rest = text(file).replace(IMPORT, (_, type, what: string | undefined, path: string) => {
    const at = beside(file, path);
    const from = [at, `${at}.ts`, `${at}/index.ts`].find((f) => isFile.has(f)) ?? at;
    const braces = /^\{([\s\S]*)\}$/.exec(what ?? '');
    const named = braces?.[1]!.split(',').map((n) => n.trim()).filter(Boolean);
    const values = named?.filter((n) => !n.startsWith('type '));
    imports.push({ from, type: !!type || (!!named?.length && !values!.length), names: values?.map((n) => n.split(/\s+as\s+/)[0]!) });
    return '';
  });
  const paths = [...rest.matchAll(PATH)].flatMap(([, , path, open]) => {
    const at = beside(file, open ? path!.slice(0, path!.lastIndexOf('/') + 1) : path!);
    return at.startsWith('..') ? [] : isFile.has(at) ? [at] : under(at);
  });
  return { imports, paths };
});

/** What a module exports itself, by name, and the modules whose exports it passes on. */
const exportsOf = memo((file) => {
  const t = text(file);
  const own = new Set([...t.matchAll(/^export (?:declare |abstract |async )*(?:const|let|function\*?|class|enum|interface|type) (\w+)/gm)].map((m) => m[1]!));
  return { own, from: [...t.matchAll(/^export \* from '(\.[^']+)'/gm)].map((m) => beside(file, m[1]!)) };
});

/** The module that a name is really from, through any that pass it on. */
function origin(file: string, name: string): string | undefined {
  if (!isFile.has(file)) return undefined;
  const { own, from } = exportsOf(file);
  if (own.has(name)) return file;
  for (const f of from) {
    const found = origin(f, name);
    if (found) return found;
  }
  return undefined;
}

/**
 * Everything some files need, with all that needs. Types are only for those that
 * check them. A name taken from a module that gathers others needs the one it's
 * from, or a change to any would be one to all.
 */
function closure(start: string[], types: boolean): string[] {
  const seen = new Set<string>();
  const next = [...start];
  for (let f = next.pop(); f !== undefined; f = next.pop()) {
    if (seen.has(f) || !isFile.has(f)) continue;
    seen.add(f);
    const { imports, paths } = needs(f);
    if (!types) next.push(...paths);
    for (const i of imports) {
      if (i.type && !types) continue;
      if (types || !i.names || !isFile.has(i.from) || !exportsOf(i.from).from.length) next.push(i.from);
      else next.push(...i.names.map((n) => origin(i.from, n) ?? i.from));
    }
  }
  return [...seen].sort();
}

// ---------------------------------------------------------------------------
// The checks.

interface Check {
  name: string;
  dir: string;
  run: string[][];
  env?: Record<string, string>;
  /** The version of a program it needs that isn't among the packages. */
  tool?: string;
  inputs: () => string[];
}

const checks: Check[] = [];
for (const dir of PACKAGES) {
  const own = under(dir);
  for (const test of own.filter((f) => (clever ? /^\w+\/(test|proofs)\/[^/]+\.test\.ts$/ : /^\w+\/test\/[^/]+\.test\.ts$/).test(f))) {
    const run = [[process.execPath, test.slice(dir.length + 1)]];
    const proof = clever && test.includes('/proofs/') ? { env: { CLEVER: clever.command }, tool: clever.version } : {};
    checks.push({ name: test, dir, run, ...proof, inputs: () => closure([test], false) });
    // The tests of the store are also those of the relay's (relay/README.md).
    const backend = 'relay/src/sqlite.ts';
    if (dir === 'ref' && /\b(newStore|storeWith)\b/.test(text(test))) checks.push({ name: `${test} on SQLite`, dir, run, ...proof, env: { ...proof.env, ANKH_BACKEND: join(ROOT, backend) }, inputs: () => closure([test, backend], false) });
  }
  if (dir === 'site') {
    // It has pages of all that's written, and links to files anywhere.
    const inputs = () => files.filter((f) => !/^\w+\/test\//.test(f));
    checks.push({ name: 'site build', dir, run: [['npm', 'run', 'build']], inputs }, { name: 'site types', dir, run: [['npm', 'run', 'check', '--', '--noSync']], inputs });
  } else {
    checks.push({ name: `${dir} types`, dir, run: [['npm', 'run', 'check']], inputs: () => closure([...own.filter((f) => f.endsWith('.ts')), `${dir}/tsconfig.json`, ...(dir === 'ref' ? under('scripts') : [])], true) });
  }
}

function keyOf(c: Check): string {
  const inputs = c.inputs();
  const locks = PACKAGES.filter((p) => p === c.dir || inputs.some((f) => f.startsWith(`${p}/`))).map((p) => `${p}/package-lock.json`);
  return hash(VERSION, c.name, JSON.stringify(c.run.map((r) => r.slice(1))), ...(c.tool === undefined ? [] : [c.tool]), ...[...new Set([...inputs, ...locks, `${c.dir}/package.json`])].flatMap((f) => [f, readFileSync(f)]));
}

/** Installs a package's dependencies, if they aren't those its lock file has. */
function install(dir: string): Promise<void> {
  const stamp = `${dir}/node_modules/.ankh-lock`;
  const lock = hash(readFileSync(`${dir}/package-lock.json`));
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === lock) return Promise.resolve();
  console.log(`installing ${dir}`);
  return start(['npm', 'ci'], dir).then(({ code, out }) => {
    if (code !== 0) throw new Error(`npm ci in ${dir}:\n${out}`);
    writeFileSync(stamp, lock);
  });
}

/** Has Astro write the types of the site's collections, if what they're made from changed. It takes as long as checking all types does. */
async function sync(): Promise<void> {
  const stamp = 'site/.astro/.ankh-synced';
  const from = hash(...['site/package-lock.json', 'site/astro.config.mjs', 'site/src/content.config.ts'].map((f) => readFileSync(f)));
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === from) return;
  const { code, out } = await start(['npx', 'astro', 'sync'], 'site');
  if (code !== 0) throw new Error(`astro sync:\n${out}`);
  writeFileSync(stamp, from);
}

function start([command, ...rest]: string[], dir: string, env: Record<string, string> = {}): Promise<{ code: number; out: string }> {
  return new Promise((done) => {
    const child = spawn(command!, rest, { cwd: dir, env: { ...process.env, ...KEEPS, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.setEncoding('utf8').on('data', (s) => (out += s));
    child.stderr.setEncoding('utf8').on('data', (s) => (out += s));
    child.on('error', (e) => done({ code: 1, out: String(e) }));
    child.on('close', (code) => done({ code: code ?? 1, out }));
  });
}

mkdirSync(join(PASSED, 'times'), { recursive: true });
for (const f of readdirSync(PASSED)) if (f !== 'times' && Date.now() - statSync(join(PASSED, f)).mtimeMs > KEPT_MS) unlinkSync(join(PASSED, f));
mkdirSync(KEEPS.ANKH_KEPT, { recursive: true });
for (const f of readdirSync(KEPT, { recursive: true, withFileTypes: true })) {
  const path = join(f.parentPath, f.name);
  if (f.isFile() && Date.now() - statSync(path).mtimeMs > KEPT_MS) rmSync(path, { force: true });
}

const timeFile = (c: Check) => join(PASSED, 'times', c.name.replace(/\W+/g, '-'));
/** How long it took last: the longest go first, so that none is left to run alone. */
const lastTook = (c: Check) => (existsSync(timeFile(c)) ? Number(readFileSync(timeFile(c), 'utf8')) : Infinity);
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

if (!clever) console.log('The proofs in ref/proofs aren\'t checked: CleverLang isn\'t installed (CONTRIBUTING.md)');
const chosen = checks.filter((c) => !wanted.length || wanted.some((w) => c.name.includes(w)));
if (!chosen.length) {
  console.error(`No check has ${wanted.join(' or ')} in its name.`);
  process.exit(1);
}
const keyed = chosen.map((c) => ({ c, key: keyOf(c), took: lastTook(c) }));
const todo = keyed.filter(({ key }) => all || !existsSync(join(PASSED, key))).sort((a, b) => b.took - a.took);
console.log(`${todo.length} of ${chosen.length} checks to run${todo.length < chosen.length ? '; the others passed with the same files' : ''}`);
if (list) {
  for (const { c } of todo) console.log(`  ${c.name}`);
  process.exit(0);
}

const began = Date.now();
const failed: string[] = [];
if (todo.length) {
  // All of them import from ref.
  await Promise.all([...new Set(['ref', ...todo.map(({ c }) => c.dir)])].map(install));
  if (todo.some(({ c }) => c.name === 'site types')) await sync();
  const work = async () => {
    for (let next = todo.shift(); next; next = todo.shift()) {
      const { c, key } = next;
      const from = Date.now();
      let result = { code: 0, out: '' };
      for (const command of c.run) if (result.code === 0) result = await start(command, c.dir, c.env);
      const took = Date.now() - from;
      console.log(`${result.code === 0 ? '✔' : '✖'} ${c.name} (${seconds(took)})`);
      if (result.code !== 0) {
        failed.push(c.name);
        // A test's own summary has only what failed.
        const at = result.out.indexOf('✖ failing tests:');
        console.log(result.out.slice(at < 0 ? -6_000 : at).slice(0, 12_000));
        continue;
      }
      writeFileSync(timeFile(c), String(took));
      // What was changed while it ran may not be what it ran with.
      if (keyOf(c) === key) writeFileSync(join(PASSED, key), c.name);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Number(process.env.ANKH_JOBS) || availableParallelism()) }, work));
}
console.log(failed.length ? `\n${failed.length} failed: ${failed.join(', ')}` : `All passed (${seconds(Date.now() - began)})`);
process.exit(failed.length ? 1 : 0);

#!/usr/bin/env node
// What Git runs for a remote whose URL starts with ankh:: or ankh://
// (https://git-scm.com/docs/gitremote-helpers): git-remote-ankh <remote> <url>

import { createInterface } from 'node:readline';
import { reasonOf } from './net.ts';
import { gitText } from './git.ts';
import { fileServers, Repository, type Change, type State } from './repository.ts';
import { GIT, SocketIdentity, Wire } from './signer.ts';

const url = process.argv[3] ?? process.argv[2] ?? '';
const write = (line = '') => process.stdout.write(line + '\n');
let quiet = false;
const say = (line: string) => {
  if (!quiet || line.startsWith('warning')) process.stderr.write(`ankh: ${line}\n`);
};

let opened: Promise<Repository> | undefined;
const repository = () => (opened ??= Repository.open(url, say));
let state: State | undefined;
/** What each ref was at when Git was told, which is what it decided by. */
let listed = new Map<string, string>();
const wire = async () => {
  const { files } = await repository();
  return new Wire(GIT, await fileServers(files));
};

const options = { atomic: false, dryRun: false };
function option(name: string, value: string): string {
  switch (name) {
    case 'verbosity':
      quiet = Number(value) < 1;
      return 'ok';
    case 'progress':
    case 'cloning':
    case 'followtags':
    case 'force':
    // A ref that has changed since it was listed is never overwritten, which is all that a lease asks.
    case 'cas':
      return 'ok';
    case 'object-format':
      return 'ok';
    case 'atomic':
      options.atomic = value === 'true';
      return 'ok';
    case 'dry-run':
      options.dryRun = value === 'true';
      return 'ok';
    default:
      return 'unsupported';
  }
}

async function list(toPush: boolean): Promise<void> {
  const r = await repository();
  state = await r.state(toPush);
  if (!state && !toPush) {
    const about = await r.about();
    if (!about) throw new Error(`there's no repository ${r.slot} by ${r.author}`);
    const { clone } = about.body as { clone?: string[] };
    if (clone) throw new Error(`the repository is only on a Git server: git clone ${clone[0]}`);
  }
  const { refs = {}, head } = state?.manifest ?? {};
  listed = new Map(Object.entries(refs));
  const some = Object.values(refs)[0];
  write(`:object-format ${some === undefined ? await gitText(['rev-parse', '--show-object-format']) : some.length === 64 ? 'sha256' : 'sha1'}`);
  for (const [name, object] of listed) write(`${object} ${name}`);
  if (head !== undefined && (listed.has(head) || !toPush)) write(`@${head} HEAD`);
  write();
}

async function fetchAll(objects: string[]): Promise<void> {
  const r = await repository();
  state ??= await r.state();
  if (!state) throw new Error('there\'s nothing to fetch');
  await r.fetch(state, objects);
  write();
}

async function push(specs: string[]): Promise<void> {
  const changes: Change[] = [];
  for (const spec of specs) {
    const force = spec.startsWith('+');
    const [from, ref] = spec.slice(force ? 1 : 0).split(':') as [string, string];
    changes.push({ ref, force, to: from === '' ? undefined : await gitText(['rev-parse', '--verify', '--end-of-options', from]) });
  }
  const r = await repository();
  const w = await wire();
  try {
    const done = await r.push(changes, listed, new SocketIdentity(w, r.author), options);
    for (const [ref, wrong] of done) write(wrong === undefined ? `ok ${ref}` : `error ${ref} ${wrong}`);
    write();
  } finally {
    w.close();
  }
}

/** Lines of one command are gathered until an empty one. */
let batch: { command: string; args: string[] } | undefined;

async function take(line: string): Promise<void> {
  if (line === '') {
    const { command, args } = batch ?? {};
    batch = undefined;
    if (command === 'fetch') await fetchAll(args!.map((a) => a.split(' ')[0]!));
    else if (command === 'push') await push(args!);
    return;
  }
  const space = line.indexOf(' ');
  const [command, rest] = space < 0 ? [line, ''] : [line.slice(0, space), line.slice(space + 1)];
  if (command === 'capabilities') for (const c of ['fetch', 'push', 'option', 'object-format', '']) write(c);
  else if (command === 'option') {
    const [name = '', ...value] = rest.split(' ');
    write(option(name, value.join(' ')));
  } else if (command === 'list') await list(rest === 'for-push');
  else if (command === 'fetch' || command === 'push') (batch ??= { command, args: [] }).args.push(rest);
  else throw new Error(`Git asked for ${command}, which isn't known here`);
}

try {
  for await (const line of createInterface({ input: process.stdin })) await take(line);
} catch (e) {
  process.stderr.write(`ankh: ${reasonOf(e)}\n`);
  process.exit(1);
}

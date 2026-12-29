#!/usr/bin/env node
// `git ankh`: issues and pull requests of a repository on Ankh, from the command
// line (kinds/issue.md, kinds/pull-request.md, kinds/issue-status.md).

import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import {
  gitFile, ISSUE_KIND, ISSUE_STATUS_KIND, issueState, parseAddress, PULL_REQUEST_KIND, slotFrom, standardKinds, timestamp, uriOf,
  type AnkhRecord, type Body, type GitFile, type GitPack, type Query,
} from '../../ref/src/index.ts';
import { git, gitSays, gitText, isWhole, present, unpack } from './git.ts';
import { download, FileRelay, forRecords, reasonOf, Relay, withMore } from './net.ts';
import { fileRelays, homesOf, makePacks, Repository } from './repository.ts';
import { GIT, SocketIdentity, Wire, type Signs } from './signer.ts';

const USAGE = `git ankh <command> [--remote origin]

  list [--all]                       Of the latest 100 issues and pull requests, those open, or all
  issue <title> [-m <text>]          Open an issue
  request <title> [-m <text>]        Ask for the commits checked out here to be taken
          [--into main] [--draft] [--update <id>]
  fetch <id>                         Get a pull request, as refs/ankh/<id>
  close | reopen | merged <id>       Say what became of one, as the repository's author

An <id> is the last part of an address, as list shows it.`;

const say = (line: string) => process.stderr.write(`ankh: ${line}\n`);

/** A random slot (kinds/design.md#storage-and-slots). */
const randomSlot = () => [...randomBytes(13)].map((b) => 'abcdefghijklmnopqrstuvwxyz234567'[b & 31]).join('');

/** The repository's issues and pull requests with their statuses, by the query of kinds/issue.md. */
async function find(r: Repository, slot?: string): Promise<{ record: AnkhRecord; state: string }[]> {
  const query: Query = {
    where: { kind: { $in: [ISSUE_KIND, PULL_REQUEST_KIND] }, 'body.repository': r.address, ...(slot === undefined ? {} : { slot }) },
    include: [{ where: { kind: ISSUE_STATUS_KIND, author: r.author, 'body.subject': { $in: { $select: 'meta.uri' } } } }],
    limit: 100,
  };
  const [first] = await forRecords(r.homes);
  const found = await new Relay(first!).query(query);
  const things = found.filter((x) => (x.kind === ISSUE_KIND || x.kind === PULL_REQUEST_KIND) && x.body.repository === r.address);
  return things.map((record) => ({ record, state: issueState(record, found) }));
}

async function one(r: Repository, slot: string | undefined): Promise<{ record: AnkhRecord; state: string }> {
  if (slot === undefined) throw new Error('which one? Give its id');
  const found = await find(r, slot);
  if (found.length === 0) throw new Error(`there's no ${slot} here`);
  // Slots are each author's own: two people could have chosen one.
  if (found.length > 1) throw new Error(`more than one has the id ${slot}: ${found.map((f) => uriOf(f.record)).join(', ')}`);
  return found[0]!;
}

/** Publishes what's the user's own: to their homes, and to those of the repository's author (11 §3). */
async function publish(record: AnkhRecord, signer: Signs, r: Repository, homes: readonly string[], replaces?: string): Promise<void> {
  const key = await signer.keyRecord();
  const theirs = await forRecords(r.homes);
  const own = (await forRecords(homes)).filter((url) => !theirs.includes(url));
  // Its readers look on the repository's: if none of those takes it, it's not been sent.
  const send = () => Promise.allSettled(theirs.map((url) => new Relay(url).publish(record, key, replaces)));
  let sent = await send();
  for (let tries = 0; tries < 3 && sent.every((s) => s.status === 'rejected'); tries++) {
    const more = withMore(sent.map((s) => (s as PromiseRejectedResult).reason), record);
    if (!more) break;
    record = more;
    sent = await send();
  }
  if (sent.every((s) => s.status === 'rejected')) throw (sent[0] as PromiseRejectedResult).reason;
  for (const s of [...sent, ...(await Promise.allSettled(own.map((url) => new Relay(url).publish(record, key, replaces))))]) if (s.status === 'rejected') say(`warning: ${reasonOf(s.reason)}`);
  console.log(uriOf(record));
}

const template = (kind: string, slot: string, body: Body, edits?: AnkhRecord) => {
  const now = timestamp(Math.max(Date.now(), edits ? Date.parse(edits.updated!) + 1 : 0));
  return { kind, slot, published: edits?.published ?? now, updated: now, body };
};

/** A commit's objects that aren't in `not`, put on the relays that the user's files go to. */
async function uploadPacks(commit: string, not: string[], signer: Signs, relays: readonly string[]): Promise<GitFile[]> {
  const [first, ...others] = relays.map((url) => new FileRelay(url, signer));
  const packs = (await makePacks([commit], not, await first!.maxBytes())).map((bytes) => ({ bytes, file: gitFile(bytes) }));
  if (packs.length === 0) return [];
  const send = async (relay: FileRelay) => {
    const lacking = await relay.keep(packs.map((p) => p.file));
    for (const p of packs) if (lacking.has(p.file.cid)) await relay.put(p.file.cid, p.bytes, 'application/x-git-packed-objects');
  };
  await send(first!);
  for (const s of await Promise.allSettled(others.map(send))) if (s.status === 'rejected') say(`warning: ${reasonOf(s.reason)}`);
  return packs.map((p) => p.file);
}

interface Options {
  message?: string;
  into?: string;
  draft?: boolean;
  update?: string;
  all?: boolean;
}

async function request(r: Repository, signer: Signs, homes: readonly string[], uploads: string[], title: string | undefined, o: Options): Promise<void> {
  const old = o.update === undefined ? undefined : (await one(r, o.update)).record;
  if (old && (old.author !== signer.identity || old.kind !== PULL_REQUEST_KIND)) throw new Error(`${o.update} isn't a pull request of yours`);
  const state = await r.state();
  const branch = o.into ?? (old?.body.branch as string | undefined) ?? state?.manifest.head?.replace('refs/heads/', '');
  const target = branch === undefined ? undefined : state?.manifest.refs[`refs/heads/${branch}`];
  if (!state || branch === undefined || target === undefined) throw new Error(`the repository has no branch ${branch ?? 'yet'}`);
  title ??= old?.body.title as string | undefined;
  if (!title) throw new Error('it needs a title');
  await r.fetch(state, [target]);

  const commit = await gitText(['rev-parse', 'HEAD^{commit}']);
  const base = await gitText(['merge-base', target, commit]).catch(() => '');
  if (base === '') throw new Error(`these commits have none in common with ${branch}`);
  if (base === commit) throw new Error(`${branch} has these commits already`);
  if (uploads.length === 0) throw new Error('no relay is known to upload files to: git config ankh.files https://files.example.com');
  const mirrors = uploads.map((url) => `${url}/files/{cid}`);

  // What's new goes after the packs there are, if the old commits are still among these, and on the same relays.
  const was = old?.body as { base: string; commit: string; packs?: GitFile[]; mirrors?: string[] } | undefined;
  const goesOn =
    was !== undefined && was.base === base && was.packs !== undefined && was.packs.length < 64 && String(was.mirrors) === String(mirrors) &&
    (await present([was.commit])).has(was.commit) && (await gitSays(['merge-base', '--is-ancestor', was.commit, commit]));
  const packs = goesOn ? [...was!.packs!, ...(await uploadPacks(commit, [base, was!.commit], signer, uploads))] : await uploadPacks(commit, [base], signer, uploads);

  const { packs: _, mirrors: __, draft: ___, ...kept } = old?.body ?? {};
  const body: Body = {
    ...kept,
    repository: r.address, title, content: o.message ?? (old?.body.content as string | undefined) ?? '', branch, base, commit,
    ...(packs.length ? { packs: packs.map((p) => ({ ...p })), mirrors } : {}),
    ...(o.draft ? { draft: true } : {}),
    ...(r.author === signer.identity ? {} : { mentions: [r.author] }),
  };
  const record = await signer.sign(template(PULL_REQUEST_KIND, old?.slot ?? randomSlot(), body, old), Relay.work([...r.homes, ...homes]));
  await publish(record, signer, r, homes, old?.id);
}

/** Puts a pull request's commits in the repository, once it's sure that they're all there (kinds/pull-request.md#taking-one). */
async function fetchRequest(r: Repository, slot: string | undefined): Promise<void> {
  const { record } = await one(r, slot);
  if (record.kind !== PULL_REQUEST_KIND) throw new Error(`${slot} is an issue`);
  const { base, commit, packs = [], mirrors = [] } = record.body as unknown as { base: string; commit: string; packs?: GitPack[]; mirrors?: string[] };
  const state = await r.state();
  if (!state) throw new Error('nothing was pushed to the repository yet');
  // Its base is on the branch it's for, unless that was forced elsewhere.
  if (!(await isWhole([base]))) await r.fetch(state, Object.values(state.manifest.refs));
  if (!(await isWhole([commit]))) for (const p of packs) await unpack(await download(mirrors, p));
  if (!(await isWhole([commit]))) throw new Error('the pull request is broken: its packs lack some of its commits');
  await git(['update-ref', `refs/ankh/${record.slot}`, commit]);
  console.log(`refs/ankh/${record.slot}`);
  say(`${commit} by ${record.author}: git log -p ${base.slice(0, 12)}..refs/ankh/${record.slot}`);
}

async function status(r: Repository, signer: Signs, slot: string | undefined, word: 'open' | 'closed' | 'merged'): Promise<void> {
  const { record } = await one(r, slot);
  if (word === 'merged' && record.kind !== PULL_REQUEST_KIND) throw new Error(`${slot} is an issue: close it`);
  const subject = uriOf(record);
  const at = slotFrom(standardKinds(ISSUE_STATUS_KIND)!, { author: r.author, body: { subject } })!;
  const [first] = await forRecords(r.homes);
  const old = await new Relay(first!).at(r.author, ISSUE_STATUS_KIND, at);
  const { commit: _, ...kept } = old?.body ?? {};
  const main = word === 'merged' ? (await r.state())?.record.body.commit : undefined;
  const body: Body = { ...kept, subject, repository: r.address, status: word, ...(typeof main === 'string' ? { commit: main } : {}), ...(record.author === r.author ? {} : { mentions: [record.author] }) };
  const signed = await signer.sign(template(ISSUE_STATUS_KIND, at, body, old), Relay.work(r.homes));
  if (!(await r.publish(signed, signer, old?.id ?? null))) throw new Error('someone else said what became of it in the meantime: look again');
  console.log(`${slot} is ${word}`);
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      remote: { type: 'string', default: 'origin' }, message: { type: 'string', short: 'm' }, into: { type: 'string' }, update: { type: 'string' },
      draft: { type: 'boolean' }, all: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    },
  });
  const [command, argument] = positionals;
  if (values.help || command === undefined) return console.log(USAGE);
  process.env.GIT_DIR = await gitText(['rev-parse', '--absolute-git-dir']);
  const url = await gitText(['remote', 'get-url', values.remote]);
  const r = await Repository.open(url.replace(/^ankh::/, ''), say);

  if (command === 'list') {
    for (const { record: x, state } of await find(r)) {
      if (state !== 'open' && !values.all) continue;
      const what = x.kind === PULL_REQUEST_KIND ? (x.body.draft ? 'draft' : 'pull request') : 'issue';
      // Someone else's words: nothing in them may move the terminal's cursor.
      console.log([x.slot, what, state, String(x.body.title).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')].join('\t'));
    }
    return;
  }
  if (command === 'fetch') return fetchRequest(r, argument);

  const wire = new Wire(GIT, await fileRelays(r.homes));
  try {
    const word = ({ close: 'closed', reopen: 'open', merged: 'merged' } as const)[command as 'close'];
    if (word) return await status(r, new SocketIdentity(wire, r.author), argument, word);
    if (command !== 'issue' && command !== 'request') throw new Error(`there's no command ${command}: git ankh --help`);
    const signer = await wire.own();
    const homes = await homesOf(signer.identity, r.homes);
    if (command === 'request') return await request(r, signer, homes, await fileRelays(homes), argument, values);
    if (!argument) throw new Error('it needs a title');
    const body: Body = { repository: r.address, title: argument, content: values.message ?? '', ...(r.author === signer.identity ? {} : { mentions: [r.author] }) };
    await publish(await signer.sign(template(ISSUE_KIND, randomSlot(), body), Relay.work([...r.homes, ...homes])), signer, r, homes);
  } finally {
    wire.close();
  }
}

try {
  await main();
} catch (e) {
  say(reasonOf(e));
  process.exitCode = 1;
}

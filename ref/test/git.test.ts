// kinds/repository.md and those with it: manifests of repositories, what the pages' own
// queries find, what the key they give may sign, and the vectors.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatAddress } from '../src/address.ts';
import { b64u, canonical, rawCid, utf8 } from '../src/codec.ts';
import { encodeGitFile, encodeRepositoryManifest, isRefName, issueState, MAX_PACKS, openGitFile, packsToMerge, parseRepositoryManifest, RECENT_PACKS, sentSize, type RepositoryManifest } from '../src/git.ts';
import { AUTH_KIND, ISSUE_KIND, ISSUE_STATUS_KIND, kindOf, PULL_REQUEST_KIND, REPOSITORY_KIND, REPOSITORY_STATE_KIND, STANDARD_DEFINITIONS, type Definition } from '../src/kinds.ts';
import { operationKind } from '../src/auth.ts';
import { createKeyRecord, createRecord, limitedSigner, type AnkhRecord, type Body } from '../src/record.ts';
import type { Filter, Query } from '../src/query.ts';
import { formatKey } from '../src/algs.ts';
import { validateRecord } from '../src/validate.ts';
import { at, key, makeIdentity, record, seed, storeWith, subjectSlot, T0, uri, type TestIdentity } from './helpers.ts';

const COMMIT = 'b2b4e840bee180905ea2b64f2be46f91e47ba6e9';
const pack = (name: string, size = 10) => ({ ...encodeGitFile(utf8(name.padEnd(size))).file, tips: [COMMIT] });
const manifest = (packs = [pack('a')]): RepositoryManifest => ({ head: 'refs/heads/main', refs: { 'refs/heads/main': COMMIT }, packs });
const secret = formatKey('chacha20poly1305', seed('git/secret', 32));

test('a manifest comes back as it was, plain or encrypted, and only from its own bytes', () => {
  for (const s of [undefined, secret]) {
    const { bytes, manifest: ref } = encodeRepositoryManifest(manifest(), s);
    assert.equal(ref.cid, rawCid(bytes));
    assert.equal(ref.size, utf8(canonical(manifest())).length, 'its size is of what is in it');
    assert.equal(sentSize(ref), bytes.length);
    assert.deepEqual(parseRepositoryManifest(bytes, ref), manifest());
    assert.throws(() => parseRepositoryManifest(Uint8Array.from(bytes, (b, i) => (i === 5 ? b ^ 1 : b)), ref), /not the bytes/);
    // An encrypted file is padded, so its bytes don't show a size that's one off, but what's in it does.
    assert.throws(() => parseRepositoryManifest(bytes, { ...ref, size: ref.size + 1 }), s ? /not UTF-8 JSON/ : /not the bytes/);
  }
  const { bytes, file } = encodeGitFile(utf8('PACK'), secret);
  assert.deepEqual(openGitFile(bytes, file), utf8('PACK'));
  assert.throws(() => encodeRepositoryManifest({ refs: { main: COMMIT }, packs: [pack('a')] }), /not the full name of a ref/);
});

test('packs are merged only over the most there may be, and never the recent ones', () => {
  let packs: { size: number }[] = [];
  let last = 0;
  for (let i = 0; i < 1000; i++) {
    packs.push({ size: i === 0 ? 1_000_000 : 100 + (i % 7) });
    const merge = packsToMerge(packs);
    if (!merge) continue;
    assert.equal(packs.length, MAX_PACKS + 1);
    assert.equal(merge.end, packs.length - RECENT_PACKS);
    assert.ok(merge.start < merge.end - 1, 'at least two become one');
    assert.ok(merge.start > 0, 'the large first one is never sent again');
    const size = packs.slice(merge.start, merge.end).reduce((n, p) => n + p.size, 0);
    packs = [...packs.slice(0, merge.start), { size }, ...packs.slice(merge.end)];
    last = i;
  }
  assert.ok(last > 900);
});

// ---------------------------------------------------------------------------
// The pages' own examples

const heidi = makeIdentity('git/heidi');
const ivy = makeIdentity('git/ivy');
const olivia = makeIdentity('git/olivia');
const everyone = [heidi, ivy, olivia];

const OWN: Record<string, string> = { auth: AUTH_KIND, 'file-upload': operationKind('file-upload') };
function blocks<T>(page: string, sort: string): T[] {
  const text = readFileSync(new URL(`../../kinds/${page}.md`, import.meta.url), 'utf8');
  return [...text.matchAll(/```json ([\w.-]+)\n([\s\S]*?)```/g)].filter((m) => m[1] === sort).map((m) =>
    JSON.parse(m[2]!.replaceAll('did:key:uoCQVf6g…tppw', heidi.identity).replaceAll('did:key:uoCQ1CJy…dKsw', ivy.identity).replace(/<([a-z-]+)>/g, (_, n: string) => OWN[n] ?? kindOf(STANDARD_DEFINITIONS[n]!))) as T,
  );
}

const repository = formatAddress(heidi.identity, REPOSITORY_KIND, 'lantern');
const issue = (slot: string, when: number, body: Body = {}) => record(ivy, { kind: ISSUE_KIND, slot, at: when, body: { repository, title: slot, content: '', ...body } });
const status = (by: TestIdentity, of: AnkhRecord, word: string, when: number, edits?: AnkhRecord) =>
  record(by, { kind: ISSUE_STATUS_KIND, slot: subjectSlot(uri(of)), at: when, body: { subject: uri(of), repository, status: word }, ...(edits ? { edits } : {}) });

test('what is open is found by the queries of kinds/issue.md, by the word of the repository\'s author alone', () => {
  const s = storeWith(T0 + 1_000_000, everyone);
  const publish = (...records: AnkhRecord[]) => {
    for (const r of records) assert.deepEqual(s.publish(r, r.author), { ok: true });
  };
  const [a, b, c] = [issue('aaa', 1), issue('bbb', 2), issue('ccc', 3, { withdrawn: true })];
  const pull = record(ivy, { kind: PULL_REQUEST_KIND, slot: 'ddd', at: 4, body: { repository, title: 'd', content: '', branch: 'main', base: COMMIT, commit: COMMIT } });
  publish(a, b, c, pull, issue('eee', 5, { repository: formatAddress(olivia.identity, REPOSITORY_KIND, 'lantern') }));
  const [open, page] = blocks<Query>('issue', 'query');
  const found = () => s.query(open!).map((r) => r.id);
  assert.deepEqual(found(), [b.id, a.id]);

  const closed = status(heidi, a, 'closed', 6);
  const others = status(olivia, b, 'closed', 7);
  const merged = status(heidi, pull, 'merged', 8);
  publish(closed, others, merged);
  assert.deepEqual(found(), [b.id]);
  const all = [closed, others, merged];
  assert.deepEqual([a, b, c, pull].map((i) => issueState(i, all)), ['closed', 'open', 'withdrawn', 'merged']);
  assert.deepEqual(s.page(page!).included!.map((r) => r.id as string).sort(), [closed.id, merged.id].sort(), 'only the author\'s come with a page');

  const again = status(heidi, a, 'open', 9, closed);
  publish(again);
  assert.deepEqual(found(), [b.id, a.id]);
  assert.equal(issueState(a, [again]), 'open');
  assert.throws(() => issueState(closed, []), /neither/);
});

test('the key that kinds/repository.md gives pushes to its repository, says what became of its issues, uploads, and does no more', () => {
  const [allow] = blocks<Filter[]>('repository', 'key.body.allow');
  const pusher = limitedSigner(key('git/pusher'), allow!);
  const keyRecord = createKeyRecord({ root: heidi.root, key: pusher.key, updated: at(0), allow });
  const ok = (kind: string, slot: string | undefined, body: Body, more: { expires?: string } = {}) => {
    const r = createRecord({ author: heidi.identity, signer: pusher, kind, published: at(10), ...(slot === undefined ? {} : { slot, updated: at(10) }), body, ...more });
    return validateRecord(r, [keyRecord]).valid;
  };
  const { manifest: ref } = encodeRepositoryManifest(manifest());
  const state = { manifest: ref, mirrors: ['https://files.example.com/files/{cid}'] };
  assert.equal(ok(REPOSITORY_STATE_KIND, 'lantern', state), true);
  assert.equal(ok(REPOSITORY_STATE_KIND, 'other', state), false);
  assert.equal(ok(REPOSITORY_KIND, 'lantern', { name: 'Mine now' }), false);
  const a = issue('aaa', 1);
  const closed = (of: string) => ({ subject: uri(a), repository: of, status: 'closed' });
  assert.equal(ok(ISSUE_STATUS_KIND, subjectSlot(uri(a)), closed(repository)), true);
  assert.equal(ok(ISSUE_STATUS_KIND, subjectSlot(uri(a)), closed(`${repository}-2`)), false);
  const token = (url: string, ...kinds: string[]) => ok(AUTH_KIND, undefined, { url, ...(kinds.length ? { kinds: kinds.map(operationKind) } : {}) }, { expires: at(60_000) });
  assert.equal(token('https://files.example.com', 'file-upload'), true);
  assert.equal(token('https://files.example.com', 'file-upload', 'file-delete'), false);
  assert.equal(token('https://files.example.com'), false);
  assert.equal(token('https://relay.example.com', 'file-upload'), false);
});

test('git vectors verify (kinds/repository-state.md, kinds/issue-status.md)', () => {
  const read = (name: string) => JSON.parse(readFileSync(new URL(`../vectors/${name}.json`, import.meta.url), 'utf8'));
  const v = read('git');
  for (const c of v.manifests) {
    const bytes = c.bytes === undefined ? utf8(c.text) : b64u.decode(c.bytes);
    assert.equal(rawCid(bytes), c.manifest.cid, c.name);
    if (c.valid) assert.doesNotThrow(() => parseRepositoryManifest(bytes, c.manifest), c.name);
    else assert.throws(() => parseRepositoryManifest(bytes, c.manifest), (e: Error) => e.message.replace(/^invalid: /, '') === c.reason, c.name);
  }
  for (const n of v.refNames) assert.equal(isRefName(n.name), n.valid, n.name);
  for (const m of v.merges) assert.deepEqual(packsToMerge(m.sizes.map((size: number) => ({ size }))) ?? null, m.merge, m.name);
  const byId = new Map<string, AnkhRecord>(read('records').cases.map((c: { record: AnkhRecord }) => [c.record.id, c.record]));
  for (const s of v.states) assert.equal(issueState(byId.get(s.issue)!, s.statuses.map((id: string) => byId.get(id)!)), s.expected, s.name);
  const definitions = read('kinds').valid as { definition: Definition }[];
  for (const n of ['repository', 'repository-state', 'issue', 'pull-request', 'issue-status']) assert.ok(definitions.some((d) => d.definition.name === n), n);
});

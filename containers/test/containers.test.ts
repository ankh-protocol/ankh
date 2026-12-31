// The command itself, against relays and a signer on its socket:
// pushing, pulling, and what is refused. Images are made here, so it needs no Podman.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttp } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CONTAINER_IMAGE_DEFINITION, CONTAINER_IMAGE_KIND, createKeyRecord, createRecord, digestOf, formatAddress, formatLink, GRANT_DEFINITION, GRANT_KIND, HOMES_KIND, IMAGE_INDEX_TYPES, IMAGE_MANIFEST_TYPES, publishRequest, rawCid, roleOf, slotFrom, standardKinds, timestamp,
  type AnkhRecord, type ImageRef, type Signer,
} from '../../ref/src/index.ts';
import { makeIdentity } from '../../ref/test/helpers.ts';
import { Servers } from './servers.ts';
import { find, parsePlatform } from '../src/image.ts';

const dir = mkdtempSync(join(tmpdir(), 'ankh-containers-'));
const servers = new Servers(dir);
after(async () => {
  await servers.close();
  rmSync(dir, { recursive: true, force: true });
});

const heidi = makeIdentity('containers/heidi');
let relay: string;
let relayPort = 0;
const files: string[] = [];
const filePorts = [0, 0];
const MAX_BYTES = 16_777_216;

const run = (...args: string[]): Promise<{ out: string; err: string }> =>
  new Promise((done, failed) =>
    execFile(process.execPath, [fileURLToPath(new URL('../src/main.ts', import.meta.url)), ...args], {
      cwd: dir,
      env: { NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE, PATH: process.env.PATH, HOME: dir, XDG_DATA_HOME: join(dir, 'data'), ANKH_SIGNER_SOCKET: join(dir, 'heidi.sock'), NODE_EXTRA_CA_CERTS: join(dir, 'cert.pem'), ANKH_RELAYS: relay },
    }, (e, out, err) => (e ? failed(new Error(`${args.join(' ')}\n${out}${err}`)) : done({ out: out.trim(), err }))));

const send = async (port: number, record: AnkhRecord) => {
  const res = await fetch(`http://127.0.0.1:${port}/records`, { method: 'POST', body: JSON.stringify(publishRequest(record, standardKinds)), headers: { 'Content-Type': 'application/json' } });
  assert.ok(res.ok, await res.text());
};
const stored = async (tag: string): Promise<AnkhRecord> => {
  const res = await fetch(`http://127.0.0.1:${relayPort}/query`, { method: 'POST', body: JSON.stringify({ where: { kind: CONTAINER_IMAGE_KIND, 'body.tag': tag } }), headers: { 'Content-Type': 'application/json' } });
  return ((await res.json()) as { records: AnkhRecord[] }).records[0]!;
};

/** Writes a layout, and gives what is in it by digest. */
class Maker {
  readonly folder: string;
  constructor(name: string) {
    this.folder = join(dir, name);
    mkdirSync(join(this.folder, 'blobs/sha256'), { recursive: true });
    writeFileSync(join(this.folder, 'oci-layout'), '{"imageLayoutVersion":"1.0.0"}');
  }

  blob(bytes: Uint8Array, mediaType: string) {
    const digest = digestOf(rawCid(bytes));
    writeFileSync(join(this.folder, 'blobs', digest.replace(':', '/')), bytes);
    return { mediaType, digest, size: bytes.length };
  }

  json(x: object, mediaType: string) {
    return this.blob(Buffer.from(JSON.stringify(x, null, 1)), mediaType);
  }

  image(architecture: string, ...layers: Uint8Array[]) {
    const config = this.json({ architecture, os: 'linux', rootfs: { type: 'layers', diff_ids: [] } }, 'application/vnd.oci.image.config.v1+json');
    const manifest = { schemaVersion: 2, mediaType: IMAGE_MANIFEST_TYPES[0]!, config, layers: layers.map((l) => this.blob(l, 'application/vnd.oci.image.layer.v1.tar+gzip')) };
    return { ...this.json(manifest, IMAGE_MANIFEST_TYPES[0]!), platform: { os: 'linux', architecture } };
  }

  names(...manifests: { digest: string }[]): void {
    writeFileSync(join(this.folder, 'index.json'), JSON.stringify({ schemaVersion: 2, manifests }));
  }
}

const blobs = (folder: string) => readdirSync(join(dir, folder, 'blobs/sha256')).sort();
const same = (a: string, b: string, names = blobs(a)) => {
  for (const f of names) assert.deepEqual(readFileSync(join(dir, b, 'blobs/sha256', f)), readFileSync(join(dir, a, 'blobs/sha256', f)));
};
const hexOf = (x: { digest: string }) => x.digest.slice('sha256:'.length);

const base = randomBytes(3_000_000);
const one = new Maker('one');
const amd64 = one.image('amd64', base, randomBytes(40_000), new Uint8Array());
one.names(amd64);
const both = new Maker('both');
const pair = [both.image('amd64', base, randomBytes(50_000)), both.image('arm64', randomBytes(60_000))] as const;
const attested = { ...both.image('unknown', randomBytes(10)), platform: { os: 'unknown', architecture: 'unknown' } };
const list = both.json({ schemaVersion: 2, mediaType: IMAGE_INDEX_TYPES[0], manifests: [attested, ...pair] }, IMAGE_INDEX_TYPES[0]!);
both.names(list);

before(async () => {
  const r = await servers.relay(() => relayPort);
  relay = r.url;
  relayPort = r.relay.address().port;
  for (const i of [0, 1]) {
    const { url, port } = await servers.files(() => filePorts[i]!, { dir: join(dir, `files${i}`), maxBytes: MAX_BYTES });
    filePorts[i] = port;
    files.push(url);
  }
  await servers.signer('heidi', heidi);
  const now = timestamp(Date.now());
  await send(relayPort, createKeyRecord({ root: heidi.root, key: heidi.signing(0).key, updated: now, bits: { hashwx: 8 } }));
  await send(relayPort, createRecord({ author: heidi.identity, signer: heidi.signing(0), kind: HOMES_KIND, slot: '', published: now, updated: now, body: { relays: [relay, ...files] } }));
});

let address: string;

test('what is pushed is what is pulled, byte for byte', async () => {
  const { out } = await run('push', 'one', 'lantern:1.0', '--summary', 'A light', '--source', 'https://git.example/lantern');
  let digest: string;
  [address, digest] = out.split('\n') as [string, string];
  assert.equal(digest, amd64.digest);
  const record = await stored('1.0');
  const { cid, size, type } = record.body.manifest as ImageRef;
  assert.deepEqual([digestOf(cid), size, type], [amd64.digest, amd64.size, amd64.mediaType]);
  assert.deepEqual({ ...record.body, manifest: 0 }, { name: 'lantern', tag: '1.0', manifest: 0, mirrors: files.map((f) => `${f}/files/{cid}`), summary: 'A light', source: 'https://git.example/lantern' });

  const pulled = await run('pull', address, 'pulled');
  assert.equal(pulled.out, amd64.digest);
  assert.deepEqual(blobs('pulled'), blobs('one'));
  same('one', 'pulled');
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'pulled/index.json'), 'utf8')).manifests, [
    { mediaType: amd64.mediaType, digest: amd64.digest, size: amd64.size, annotations: { 'org.opencontainers.image.ref.name': 'localhost/lantern:1.0' } },
  ]);
  assert.doesNotMatch((await run('pull', address, 'pulled')).err, /Fetching/, 'it has it all');
});

test('an image that someone else signed is pulled if its author lets them (01 §11)', async () => {
  const ivy = makeIdentity('containers/ivy');
  const now = timestamp(Date.now());
  const by = (o: { by?: string; signer: Signer; kind: string; body: AnkhRecord['body'] }, d: typeof GRANT_DEFINITION) =>
    createRecord({ author: heidi.identity, published: now, updated: now, slot: slotFrom(d, { author: heidi.identity, body: o.body })!, bits: { hashwx: 8 }, ...o });
  const allow = [{ kind: CONTAINER_IMAGE_KIND, 'body.tag': 'nightly' }];
  await send(relayPort, createKeyRecord({ root: ivy.root, key: ivy.signing(0).key, updated: now, bits: { hashwx: 8 } }));
  await send(relayPort, by({ signer: heidi.signing(0), kind: GRANT_KIND, body: { to: ivy.identity, role: roleOf(allow), allow } }, GRANT_DEFINITION));
  const image = by({ by: ivy.identity, signer: ivy.signing(0), kind: CONTAINER_IMAGE_KIND, body: { ...(await stored('1.0')).body, name: 'candle', tag: 'nightly' } }, CONTAINER_IMAGE_DEFINITION);
  await send(relayPort, image);
  assert.equal((await run('pull', formatAddress(heidi.identity, CONTAINER_IMAGE_KIND, image.slot!), 'nightly')).out, amd64.digest);
});

test('a tag moves to another image, of which only what is new is sent and fetched', async () => {
  const before = await stored('1.0');
  const { err } = await run('push', 'both', 'lantern:1.0');
  assert.match(err, /Uploading 1\d\d\.\d KiB of 3\.0 MiB/);
  const now = await stored('1.0');
  assert.equal(now.published, before.published);
  assert.ok(now.updated! > before.updated!);
  assert.equal(now.body.summary, 'A light', 'what the push doesn\'t say stays');

  // For one platform, and what the folder has of the old image isn't fetched again.
  const { out, err: fetched } = await run('pull', address, 'pulled', '--platform', 'linux/amd64');
  assert.equal(out, pair[0].digest);
  assert.match(fetched, /Fetching 4\d\.\d KiB/);
  assert.ok(!existsSync(join(dir, 'pulled/blobs/sha256', hexOf(pair[1]))));
  assert.equal(JSON.parse(readFileSync(join(dir, 'pulled/index.json'), 'utf8')).manifests.length, 1);

  assert.equal((await run('pull', address, 'arm', '--platform', 'linux/arm64')).out, pair[1].digest);
  await assert.rejects(run('pull', address, 'none', '--platform', 'linux/s390x'), /isn't made for linux\/s390x/);
  assert.equal((await run('pull', address, 'all', '--all')).out, list.digest);
  assert.deepEqual(blobs('all'), blobs('both'));
  // What was pulled can be pushed.
  assert.equal((await run('push', 'all', 'again')).out.split('\n')[1], list.digest);
  assert.equal((await stored('latest')).body.name, 'again');
});

test('a name finds the image, and a digest what the tag no longer names', async () => {
  const names = async (url: string) => {
    assert.equal(url, 'https://heidi.example/.well-known/ankh.json?name=heidi');
    return { names: { heidi: heidi.identity }, relays: { [heidi.identity]: [relay] } };
  };
  // In this process, which doesn't trust the certificate.
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => real(String(url).replace(relay, `http://127.0.0.1:${relayPort}`), init);
  try {
    const found = await find(`ankh://heidi@heidi.example/lantern@${amd64.digest}`, [], names);
    assert.deepEqual([digestOf(found.manifest.cid), found.manifest.type, found.mirrors], [amd64.digest, undefined, files.map((f) => `${f}/files/{cid}`)]);
    const exact = await find(`ankh://heidi@heidi.example/lantern:0.9@${list.digest}`, [], names);
    assert.equal(exact.manifest.type, IMAGE_INDEX_TYPES[0]);
    await assert.rejects(find(`ankh://heidi@heidi.example/torch@${list.digest}`, [], names), /no image/);
    await assert.rejects(find('ankh://heidi@heidi.example/lantern:2.0', [], names), /no image/);
    await assert.rejects(find('lantern:1.0', [], names), /neither/);
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(parsePlatform('linux/arm/v7'), { os: 'linux', architecture: 'arm', variant: 'v7' });
  for (const x of ['linux', 'linux/', 'a/b/c/d']) assert.throws(() => parsePlatform(x), x);
});

test('a relay can\'t take a tag back to a version from before one that was seen', async () => {
  const old = await stored('1.0');
  await run('push', 'one', 'lantern:1.0');
  await run('pull', address, 'pulled');
  const { url, relay: fake } = await servers.relay(() => fakePort);
  const fakePort = fake.address().port;
  await send(fakePort, createKeyRecord({ root: heidi.root, key: heidi.signing(0).key, updated: timestamp(Date.now()), bits: { hashwx: 8 } }));
  await send(fakePort, old);
  const real = relayPort;
  relayPort = fakePort;
  try {
    await assert.rejects(run('pull', formatLink(address, [url]), 'pulled'), /seen already/);
  } finally {
    relayPort = real;
  }
});

test('a file that was changed is refused, and got from the next mirror', async () => {
  const liar = createHttp((_, res) => void res.end(Buffer.alloc(amd64.size)));
  await new Promise<void>((done) => liar.listen(0, '127.0.0.1', done));
  servers.closing.push(() => liar.close());
  const [first, second] = filePorts as [number, number];
  const { port } = liar.address() as AddressInfo;
  filePorts[0] = port;
  try {
    await run('pull', address, 'second');
    same('one', 'second');
    filePorts[1] = port;
    await assert.rejects(run('pull', address, 'third'), /not the bytes/);
    assert.deepEqual(blobs('third'), []);
  } finally {
    filePorts.splice(0, 2, first, second);
  }
  // Layers that come changed, when the manifest is right.
  cpSync(join(dir, 'second'), join(dir, 'fourth'), { recursive: true });
  const layer = JSON.parse(readFileSync(join(dir, 'one/blobs/sha256', hexOf(amd64)), 'utf8')).layers[0] as { digest: string };
  writeFileSync(join(dir, 'fourth/blobs/sha256', hexOf(layer)), Buffer.alloc(base.length));
  await assert.rejects(run('push', 'fourth', 'lantern:bad'), /has other bytes there/);
  await run('pull', address, 'fourth');
  same('one', 'fourth');
});

test('what can\'t be pushed whole isn\'t pushed', async () => {
  const large = new Maker('large');
  large.names(large.image('amd64', randomBytes(MAX_BYTES + 1)));
  await assert.rejects(run('push', 'large', 'large'), /takes files of 16\.0 MiB at most/);

  // A list of which the folder has only some.
  cpSync(join(dir, 'both'), join(dir, 'some'), { recursive: true });
  rmSync(join(dir, 'some/blobs/sha256', hexOf(pair[1])));
  await assert.rejects(run('push', 'some', 'some'), /lacks sha256:/);

  const several = new Maker('several');
  const named = (name: string, x: { digest: string }) => ({ ...x, annotations: { 'org.opencontainers.image.ref.name': name } });
  const x = several.image('amd64', randomBytes(10));
  several.names(named('a', x), named('b', several.image('arm64', randomBytes(10))));
  await assert.rejects(run('push', 'several', 'several'), /several images: say which with --ref, of a, b/);
  assert.equal((await run('push', 'several', 'several', '--ref', 'a')).out.split('\n')[1], x.digest);

  await assert.rejects(run('push', 'one', 'Lantern'), /isn't a name and tag/);
  await assert.rejects(run('push', 'data', 'x'), /isn't in OCI's image layout/);
  await assert.rejects(run('pull', address, 'data'), /something else in it/);
});

test('a home may store records and files both', async () => {
  let port = 0;
  const { url, relay: stores } = await servers.relay(() => port, { files: { dir: join(dir, 'files-both') } });
  port = stores.address().port;
  const now = timestamp(Date.now());
  const homes = createRecord({ author: heidi.identity, signer: heidi.signing(0), kind: HOMES_KIND, slot: '', published: now, updated: now, body: { relays: [relay, url] } });
  await send(relayPort, homes);
  // It has no key of hers yet, and asks for work, of tokens too.
  await run('push', 'one', 'lantern:both');
  assert.deepEqual((await stored('both')).body.mirrors, [`${url}/files/{cid}`]);
  await run('pull', formatLink(formatAddress(heidi.identity, CONTAINER_IMAGE_KIND, (await stored('both')).slot!), [relay]), 'from-both');
  same('one', 'from-both');
});

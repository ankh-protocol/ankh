import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { rawCid, utf8, type AnkhError } from '../src/codec.ts';
import { cidOfDigest, digestOf, IMAGE_INDEX_TYPES, IMAGE_MANIFEST_TYPES, isImageManifest, parseImageManifest, parseImageName, parseImageTag } from '../src/containers.ts';

test('a digest and a CID are the same hash (kinds/container-image.md#digests-and-cids)', () => {
  const cid = rawCid(utf8('hi'));
  assert.equal(digestOf(cid), 'sha256:8f434346648f6b96df89dda901c5176b10a6d83961dd3c1ac88b59b2dc327aa4');
  assert.equal(cidOfDigest(digestOf(cid)), cid);
  for (const x of [undefined, 5, '', 'sha256:', `sha256:${'0'.repeat(63)}g`]) assert.throws(() => cidOfDigest(x), (e: AnkhError) => e.code === 'invalid', String(x));
});

test('a manifest is read by its digest alone, and by what it says it is (kinds/container-image.md#pulling)', () => {
  const file = { mediaType: 'application/octet-stream', digest: digestOf(rawCid(utf8('x'))), size: 1 };
  const read = (x: object) => parseImageManifest(utf8(JSON.stringify(x)), { cid: rawCid(utf8(JSON.stringify(x))) });
  assert.equal(read({ schemaVersion: 2, manifests: [] }).type, IMAGE_INDEX_TYPES[0]);
  assert.equal(read({ schemaVersion: 2, config: file, layers: [file] }).type, IMAGE_MANIFEST_TYPES[0]);
  assert.equal(read({ schemaVersion: 2, mediaType: IMAGE_MANIFEST_TYPES[1], config: file, layers: [] }).type, IMAGE_MANIFEST_TYPES[1]);
  assert.throws(() => read({ schemaVersion: 2, mediaType: IMAGE_MANIFEST_TYPES[0], manifests: [] }), /config/);
  assert.ok(isImageManifest({ type: IMAGE_INDEX_TYPES[1]! }) && !isImageManifest({ type: file.mediaType }));
});

test('names and tags are as registries have them (kinds/container-image.md#naming-an-image)', () => {
  for (const t of ['a', 'a/b/c', 'a__b', 'a--b', 'a.b:_x', `a:${'x'.repeat(128)}`, 'a'.repeat(128)]) assert.ok(parseImageTag(t), t);
  for (const t of ['', 'A', 'a//b', 'a___b', 'a..b', '-a', 'a-', '/a', 'a:', 'a:.x', 'a:x/y', `a:${'x'.repeat(129)}`, 'a'.repeat(129)]) assert.equal(parseImageTag(t), undefined, t);
  assert.deepEqual(parseImageTag('lantern'), { name: 'lantern', tag: 'latest' });
});

test('container image vectors verify (kinds/container-image.md)', () => {
  const v = JSON.parse(readFileSync(new URL('../vectors/containers.json', import.meta.url), 'utf8'));
  for (const d of v.digests) {
    if (d.cid === undefined) assert.throws(() => cidOfDigest(d.digest), (e: AnkhError) => e.code === d.error, d.digest);
    else assert.deepEqual([cidOfDigest(d.digest), digestOf(d.cid)], [d.cid, d.digest]);
  }
  for (const m of v.manifests) {
    const read = () => parseImageManifest(utf8(m.text), m.manifest);
    if (m.expected) assert.deepEqual(read(), m.expected, m.name);
    else assert.throws(read, (e: Error) => e.message === `${m.error}: ${m.reason}`, m.name);
  }
  for (const n of v.names) assert.deepEqual(parseImageName(n.text) ?? null, n.names, n.text);
  assert.ok(v.manifests.some((m: { expected?: object }) => m.expected) && v.names.some((n: { names: object | null }) => n.names));
});

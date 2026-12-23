import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { rawCid, utf8 } from '../src/codec.ts';
import { kindOf, SITE_DEFINITION, SITE_KIND, STANDARD_DEFINITIONS } from '../src/kinds.ts';
import { checkManifest, encodeManifest, isFile, isSitePath, parseManifest, resolveSitePath, type Manifest } from '../src/sites.ts';
import { validateRecord } from '../src/validate.ts';
import type { Body } from '../src/record.ts';
import { makeIdentity, record, testKinds } from './helpers.ts';

const dan = makeIdentity('test/sites/dan');
const file = (text: string, type = 'text/html') => ({ cid: rawCid(utf8(text)), size: utf8(text).length, type });
const refOfBytes = (bytes: Uint8Array) => ({ cid: rawCid(bytes), size: bytes.length });
const parse = (text: string) => parseManifest(utf8(text), refOfBytes(utf8(text)));

const check = (slot: string, body: unknown) => validateRecord(record(dan, { kind: SITE_KIND, slot, body: body as Body }), [dan.issue(0)], testKinds).valid;

test('a site record names its manifest and servers, at "" or a name of any length (11 §1)', () => {
  assert.equal(kindOf(SITE_DEFINITION), SITE_KIND);
  assert.equal(STANDARD_DEFINITIONS.site, SITE_DEFINITION);
  const body = { manifest: encodeManifest({ files: { '/index.html': file('hi') } }).manifest, servers: ['https://blossom.example'] };
  for (const slot of ['', 'blog', 'my-game-2', 'a'.repeat(200)]) assert.equal(check(slot, body), true, slot);
  for (const slot of ['Blog', '-blog', 'blog-', 'my--game', 'my game', 'blog/2']) assert.equal(check(slot, body), false, slot);
  assert.equal(check('blog', { manifest: body.manifest }), false, 'no servers');
  assert.equal(check('blog', { ...body, servers: [] }), false, 'empty servers');
  assert.equal(check('blog', { ...body, manifest: { cid: body.manifest.cid } }), false, 'no size');
  assert.equal(check('blog', { ...body, manifest: body.manifest.cid }), false, 'only a CID');
});

test('the same files have the same manifest, in whatever order they are listed (11 §2)', () => {
  const a = encodeManifest({ files: { '/a.html': file('a'), '/b.html': file('b') } });
  const b = encodeManifest({ files: { '/b.html': file('b'), '/a.html': file('a') } });
  assert.deepEqual(a, b);
  assert.deepEqual(parseManifest(a.bytes, a.manifest), { files: { '/a.html': file('a'), '/b.html': file('b') } });
});

test('a manifest may list more files than fit in a record (11 §2)', () => {
  const files = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`/docs/${i}.html`, file(String(i))]));
  const { bytes, manifest } = encodeManifest({ files });
  assert.ok(bytes.length > 65_536);
  assert.equal(Object.keys(parseManifest(bytes, manifest).files).length, 5000);
  assert.equal(check('docs', { manifest, servers: ['https://blossom.example'] }), true);
});

test('paths are absolute, with no empty, . or .. segments, written as they read (11 §2)', () => {
  for (const p of ['/index.html', '/about', '/a/b/c.js', '/über uns.html', '/.well-known/x', '/100%.html', '/what?.html', '/...']) assert.equal(isSitePath(p), true, p);
  for (const p of ['', '/', 'index.html', '/a/', '//a', '/a//b', '/./a', '/a/..', '/a\\b', '/a\nb', '/a\u007f', '/\ud800', 5]) assert.equal(isSitePath(p), false, String(p));
});

test('bytes that aren\'t the ones named, or aren\'t canonical JSON, are refused (11 §2, §3)', () => {
  const { bytes, manifest } = encodeManifest({ files: { '/index.html': file('hi') } });
  assert.throws(() => parseManifest(bytes, { ...manifest, size: manifest.size + 1 }), /not the bytes/);
  assert.throws(() => parseManifest(bytes, { ...manifest, cid: rawCid(utf8('x')) }), /not the bytes/);
  assert.equal(isFile(utf8('hi'), file('hi')), true);
  assert.equal(isFile(utf8('ho'), file('hi')), false);
  const text = new TextDecoder().decode(bytes);
  assert.throws(() => parse(` ${text}`), /canonical/);
  assert.throws(() => parse(`\ufeff${text}`), /not UTF-8 JSON/);
  assert.throws(() => parse('{'), /not UTF-8 JSON/);
  const f = JSON.stringify(file('hi'));
  assert.throws(() => parse(`{"files":{"/a":${f},"/a":${f}}}`), /canonical/, 'a path twice');
  const bad = new Uint8Array([0x22, 0xff, 0x22]);
  assert.throws(() => parseManifest(bad, refOfBytes(bad)), /not UTF-8 JSON/);
});

test('a manifest\'s fallback is one of its files, and members it doesn\'t name are ignored (11 §2)', () => {
  const files = { '/index.html': file('hi') };
  assert.doesNotThrow(() => checkManifest({ files, fallback: '/index.html' }));
  assert.throws(() => checkManifest({ files, fallback: '/app.html' }), /fallback/);
  assert.throws(() => checkManifest({ files, fallback: 'toString' }), /fallback/);
  assert.doesNotThrow(() => checkManifest({ files: { '/index.html': { ...file('hi'), later: true } }, later: [1] }));
});

test('a path finds a file, an index, a redirect to one, the fallback, or 404.html, in that order (11 §4)', () => {
  const site: Manifest = { files: { '/index.html': file('home'), '/about': file('about'), '/blog/index.html': file('blog'), '/über uns.html': file('us') } };
  assert.deepEqual(resolveSitePath(site, '/'), { status: 200, path: '/index.html' });
  assert.deepEqual(resolveSitePath(site, '/about?x=1#y'), { status: 200, path: '/about' });
  assert.deepEqual(resolveSitePath(site, '/%C3%BCber%20uns.html'), { status: 200, path: '/über uns.html' });
  assert.deepEqual(resolveSitePath(site, '/blog?page=2'), { status: 308, location: '/blog/?page=2' });
  assert.deepEqual(resolveSitePath(site, '/blog/'), { status: 200, path: '/blog/index.html' });
  assert.deepEqual(resolveSitePath(site, '/none'), { status: 404 });
  assert.deepEqual(resolveSitePath(site, '/toString'), { status: 404 });
  const with404 = { files: { ...site.files, '/404.html': file('none') } };
  assert.deepEqual(resolveSitePath(with404, '/none'), { status: 404, path: '/404.html' });
  const app = { ...with404, fallback: '/index.html' };
  assert.deepEqual(resolveSitePath(app, '/none'), { status: 200, path: '/index.html' });
  assert.deepEqual(resolveSitePath(app, '/%ff'), { status: 404 }, 'not UTF-8: no file, not even the fallback');
});

test('site vectors verify (11)', () => {
  const v = JSON.parse(readFileSync(new URL('../vectors/sites.json', import.meta.url), 'utf8'));
  for (const c of v.manifests) {
    const bytes = utf8(c.text);
    assert.deepEqual(refOfBytes(bytes), c.manifest, c.name);
    if (c.valid) assert.doesNotThrow(() => parseManifest(bytes, c.manifest), c.name);
    else assert.throws(() => parseManifest(bytes, c.manifest), (e: Error) => e.message === `invalid: ${c.reason}`, c.name);
  }
  for (const s of v.paths) for (const r of s.requests) assert.deepEqual(resolveSitePath(s.manifest, r.target), r.expected, `${s.name}: ${r.target}`);
});

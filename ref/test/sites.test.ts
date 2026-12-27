import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { rawCid, utf8 } from '../src/codec.ts';
import { kindOf, SITE_DEFINITION, SITE_KIND, ALL_DEFINITIONS } from '../src/kinds.ts';
import { checkManifest, encodeManifest, fileUrl, isFile, isSitePath, MAX_REDIRECTS_BYTES, parseManifest, parseRedirects, REDIRECTS_PATH, resolveSitePath, type Manifest } from '../src/sites.ts';
import { validateRecord } from '../src/validate.ts';
import type { Body } from '../src/record.ts';
import { makeIdentity, record, testKinds } from './helpers.ts';

const dan = makeIdentity('test/sites/dan');
const file = (text: string, type = 'text/html') => ({ cid: rawCid(utf8(text)), size: utf8(text).length, type });
const refOfBytes = (bytes: Uint8Array) => ({ cid: rawCid(bytes), size: bytes.length });
const parse = (text: string) => parseManifest(utf8(text), refOfBytes(utf8(text)));

const check = (slot: string, body: unknown) => validateRecord(record(dan, { kind: SITE_KIND, slot, body: body as Body }), [dan.issue(0)], testKinds).valid;

test('a site record names its manifest and file servers, at "" or a name of up to 64 characters (kinds/site.md)', () => {
  assert.equal(kindOf(SITE_DEFINITION), SITE_KIND);
  assert.equal(ALL_DEFINITIONS.site, SITE_DEFINITION);
  const body = { manifest: encodeManifest({ files: { '/index.html': file('hi') } }).manifest, fileServers: ['https://blossom.example/{sha256}'] };
  for (const slot of ['', 'blog', 'my-game-2', 'a'.repeat(64)]) assert.equal(check(slot, body), true, slot);
  for (const slot of ['Blog', '-blog', 'blog-', 'my--game', 'my game', 'blog/2', 'a'.repeat(65)]) assert.equal(check(slot, body), false, slot);
  assert.equal(check('blog', { manifest: body.manifest }), false, 'no file servers');
  assert.equal(check('blog', { ...body, fileServers: [] }), false, 'empty file servers');
  assert.equal(check('blog', { ...body, manifest: { cid: body.manifest.cid } }), false, 'no size');
  assert.equal(check('blog', { ...body, manifest: body.manifest.cid }), false, 'only a CID');
});

test('a file server is an https URL with one {sha256} or {cid} after its host (kinds/site.md#file-servers)', () => {
  const { manifest } = encodeManifest({ files: { '/index.html': file('hi') } });
  const { cid } = file('hi');
  const sha256 = createHash('sha256').update('hi').digest('hex');
  for (const [server, url] of [
    ['https://blossom.example/{sha256}', `https://blossom.example/${sha256}`],
    ['https://blossom.example:8443/files/{sha256}.bin', `https://blossom.example:8443/files/${sha256}.bin`],
    ['https://ipfs.example/ipfs/{cid}', `https://ipfs.example/ipfs/${cid}`],
    ['https://files.example/get?hash={cid}&raw=1', `https://files.example/get?hash=${cid}&raw=1`],
  ] as const) {
    assert.equal(check('blog', { manifest, fileServers: [server] }), true, server);
    assert.equal(fileUrl(server, cid), url);
    assert.equal(new URL(url).href, url);
  }
  for (const server of [
    'https://blossom.example', 'https://blossom.example/', 'http://blossom.example/{sha256}', 'https://{cid}.ipfs.example/', 'https://blossom.example{sha256}',
    'https://a.example/{sha256}/{cid}', 'https://a.example/{cid}{cid}', 'https://a.example/{md5}', 'https://a.example/{+cid}', 'https://a.example/%7Bcid%7D',
    'https://a.example/#{cid}', 'https://me@a.example/{cid}', 'https://a.example/a b/{cid}',
  ]) {
    assert.equal(check('blog', { manifest, fileServers: [server] }), false, server);
    assert.throws(() => fileUrl(server, cid), /fileServers/, server);
  }
  assert.throws(() => fileUrl('https://ipfs.example/ipfs/{cid}', 'bafkqaaa'), /cid/);
});

test('the same files have the same manifest, in whatever order they are listed (kinds/site.md#the-manifest)', () => {
  const a = encodeManifest({ files: { '/a.html': file('a'), '/b.html': file('b') } });
  const b = encodeManifest({ files: { '/b.html': file('b'), '/a.html': file('a') } });
  assert.deepEqual(a, b);
  assert.deepEqual(parseManifest(a.bytes, a.manifest), { files: { '/a.html': file('a'), '/b.html': file('b') } });
});

test('a manifest may list more files than fit in a record (kinds/site.md#the-manifest)', () => {
  const files = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`/docs/${i}.html`, file(String(i))]));
  const { bytes, manifest } = encodeManifest({ files });
  assert.ok(bytes.length > 65_536);
  assert.equal(Object.keys(parseManifest(bytes, manifest).files).length, 5000);
  assert.equal(check('docs', { manifest, fileServers: ['https://blossom.example/{sha256}'] }), true);
});

test('paths are absolute, with no empty, . or .. segments, written as they read (kinds/site.md#the-manifest)', () => {
  for (const p of ['/index.html', '/about', '/a/b/c.js', '/über uns.html', '/.well-known/x', '/100%.html', '/what?.html', '/...']) assert.equal(isSitePath(p), true, p);
  for (const p of ['', '/', 'index.html', '/a/', '//a', '/a//b', '/./a', '/a/..', '/a\\b', '/a\nb', '/a\u007f', '/\ud800', 5]) assert.equal(isSitePath(p), false, String(p));
});

test('bytes that aren\'t the ones named, or aren\'t canonical JSON, are refused (kinds/site.md#the-manifest, kinds/site.md#fetching)', () => {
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

test('members a manifest doesn\'t name are ignored (kinds/site.md#the-manifest)', () => {
  assert.doesNotThrow(() => checkManifest({ files: { '/index.html': { ...file('hi'), later: true } }, later: [1] }));
});

const pages: Manifest = { files: { '/index.html': file('home'), '/about': file('about'), '/blog/index.html': file('blog'), '/über uns.html': file('us'), '/404.html': file('none') } };
/** What the pages answer, with these rules. */
const answer = (target: string, rules: string) => resolveSitePath({ files: { ...pages.files, [REDIRECTS_PATH]: file(rules, 'text/plain') } }, target, utf8(rules));

test('a path finds a file, an index or a redirect to one, else nothing, whatever 404.html there is (kinds/site.md#paths)', () => {
  assert.deepEqual(resolveSitePath(pages, '/'), { status: 200, path: '/index.html' });
  assert.deepEqual(resolveSitePath(pages, '/about?x=1#y'), { status: 200, path: '/about' });
  assert.deepEqual(resolveSitePath(pages, '/%C3%BCber%20uns.html'), { status: 200, path: '/über uns.html' });
  assert.deepEqual(resolveSitePath(pages, '/blog?page=2'), { status: 308, location: '/blog/?page=2' });
  assert.deepEqual(resolveSitePath(pages, '/blog/'), { status: 200, path: '/blog/index.html' });
  for (const t of ['/none', '/toString', '/%ff']) assert.deepEqual(resolveSitePath(pages, t), { status: 404 }, t);
});

test('rules answer only paths the site has no file for, the first that matches (kinds/site.md#redirects)', () => {
  const app = '/* /index.html 200';
  assert.deepEqual(answer('/none/deeper', app), { status: 200, path: '/index.html' });
  assert.deepEqual(answer('/about', app), { status: 200, path: '/about' });
  assert.deepEqual(answer('/blog', app), { status: 308, location: '/blog/' });
  assert.deepEqual(answer('/none', '/* /404.html 404'), { status: 404, path: '/404.html' });
  assert.deepEqual(answer('/a', '/a /b\n/a /c'), { status: 301, location: '/b' });
  assert.deepEqual(answer('/z', '/a /b'), { status: 404 });
  assert.throws(() => resolveSitePath({ files: { ...pages.files, [REDIRECTS_PATH]: file(app) } }, '/none'), /_redirects/, 'its rules are needed');
});

test('what a rule matched goes encoded in where it goes, and never to another site (kinds/site.md#redirects)', () => {
  assert.deepEqual(answer('/p/a%20b/c', '/p/:x/:y /q/:y/:x'), { status: 301, location: '/q/c/a%20b' });
  assert.deepEqual(answer('/p/a%3Fb/c%23d', '/p/* /q/:splat'), { status: 301, location: '/q/a%3Fb/c%23d' });
  for (const t of ['/x//evil.example', '/x/%2F/evil.example', '/x/%5C%5Cevil.example', '/x///evil.example/', '/x/%2e%2e%2f%2fevil.example', '/x/a/%2e%2e%2f%2e%2e%2f%2f%2fevil.example']) {
    const a = answer(t, '/x/* /:splat') as { location: string };
    assert.equal(new URL(a.location, 'https://site.example').origin, 'https://site.example', `${t} to ${a.location}`);
  }
});

test('a redirect keeps the query asked with, in place of parameters of the same names (kinds/site.md#redirects)', () => {
  assert.deepEqual(answer('/s?q=1&q=2', '/s /t?q=0&r=3'), { status: 301, location: '/t?r=3&q=1&q=2' });
  assert.deepEqual(answer('/s?', '/s /t?q=0'), { status: 301, location: '/t?q=0' });
});

test('a redirects file that breaks a rule is an error for paths that come to it (kinds/site.md#redirects)', () => {
  assert.deepEqual(answer('/none', '/* /index.html 200!'), { status: 500 });
  assert.deepEqual(answer('/about', '/* /index.html 200!'), { status: 200, path: '/about' });
  const line = '/a /b\n';
  assert.equal(parseRedirects(utf8(line.repeat(Math.floor(MAX_REDIRECTS_BYTES / line.length)))).length, 10_922);
  assert.throws(() => parseRedirects(utf8(line.repeat(Math.ceil(MAX_REDIRECTS_BYTES / line.length)))), /at most 65536 bytes/);
  assert.throws(() => parseRedirects(new Uint8Array([0x2f, 0xff])), /UTF-8/);
});

test('IPFS\'s own example file parses and answers as its gateways do (kinds/site.md#redirects)', () => {
  const rules = [
    '/redirect-one /one.html', '/301-redirect-one /one.html 301', '/302-redirect-two /two.html 302', '/200-index /index.html 200',
    '/posts/:year/:month/:day/:title /articles/:year/:month/:day/:title 301', '/splat/* /redirected-splat/:splat 301',
    '/not-found/* /404.html 404', '/gone/* /410.html 410', '/unavail/* /451.html 451', '/* /index.html 200',
  ].join('\n');
  assert.deepEqual(answer('/redirect-one', rules), { status: 301, location: '/one.html' });
  assert.deepEqual(answer('/302-redirect-two', rules), { status: 302, location: '/two.html' });
  assert.deepEqual(answer('/200-index', rules), { status: 200, path: '/index.html' });
  assert.deepEqual(answer('/posts/2022/01/01/hello-world', rules), { status: 301, location: '/articles/2022/01/01/hello-world' });
  assert.deepEqual(answer('/splat/one.html', rules), { status: 301, location: '/redirected-splat/one.html' });
  assert.deepEqual(answer('/not-found/has-no-redirects-entry', rules), { status: 404, path: '/404.html' });
  assert.deepEqual(answer('/gone/has-no-redirects-entry', rules), { status: 410 }, 'these pages have no /410.html');
  assert.deepEqual(answer('/catch-all', rules), { status: 200, path: '/index.html' });
});

test('site vectors verify (kinds/site.md)', () => {
  const v = JSON.parse(readFileSync(new URL('../vectors/sites.json', import.meta.url), 'utf8'));
  for (const c of v.manifests) {
    const bytes = utf8(c.text);
    assert.deepEqual(refOfBytes(bytes), c.manifest, c.name);
    if (c.valid) assert.doesNotThrow(() => parseManifest(bytes, c.manifest), c.name);
    else assert.throws(() => parseManifest(bytes, c.manifest), (e: Error) => e.message === `invalid: ${c.reason}`, c.name);
  }
  for (const s of v.paths) {
    const redirects = s.redirects === undefined ? undefined : utf8(s.redirects);
    if (redirects) assert.ok(isFile(redirects, s.manifest.files[REDIRECTS_PATH]), s.name);
    for (const r of s.requests) assert.deepEqual(resolveSitePath(s.manifest, r.target, redirects), r.expected, `${s.name}: ${r.target}`);
  }
  for (const f of v.fileUrls) assert.equal(fileUrl(f.fileServer, f.cid), f.url, f.fileServer);
  for (const r of v.invalidRedirects) assert.throws(() => parseRedirects(utf8(r.text)), (e: Error) => e.message === `invalid: ${r.reason}`, r.name);
});

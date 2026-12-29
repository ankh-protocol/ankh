// What relays that store files are asked and say (14), against vectors/files.json.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { readInfo } from '../src/info.ts';
import { fileUrl } from '../src/sites.ts';
import { checkFileCid, FILE_EXTENSIONS, fileAnswer, fileAt, readFileName, readKeepRequest, takesType, typeOfBytes } from '../src/uploads.ts';
import { rawCid, utf8 } from '../src/codec.ts';
import { assertSchema, schemaOf } from './openapi.ts';

const v = JSON.parse(readFileSync(new URL('../vectors/files.json', import.meta.url), 'utf8'));

test('a file is at its CID under the server, as a site\'s mirror has it (14 §1)', () => {
  for (const f of v.files) {
    assert.equal(fileAt(f.base, f.cid, f.type), f.url);
    if (!f.type) assert.equal(fileUrl(`${f.base}/files/{cid}`, f.cid), f.url);
  }
});

test('an extension says a file\'s type, if it\'s listed (14 §2.1)', () => {
  for (const { name, text, valid, error, ...read } of v.names) {
    if (valid) assert.deepEqual(readFileName(text), read, name);
    else assert.throws(() => readFileName(text), { code: error }, name);
  }
  // The specification's table is this one, in its order.
  const section = readFileSync(new URL('../../spec/14-files.md', import.meta.url), 'utf8').split('### 2.1')[1]!.split('\n## ')[0]!;
  const listed = [...section.matchAll(/^\| (`[^|]+`) \| `([^`]+)` \|$/gm)].flatMap(([, names, type]) => [...names!.matchAll(/`([^`]+)`/g)].map(([, x]) => [x, type]));
  assert.deepEqual(listed, Object.entries(FILE_EXTENSIONS));
});

test('without an extension, a file is what its bytes show (14 §2)', () => {
  const shown = (start: string) => typeOfBytes(Uint8Array.from(start, (c) => c.charCodeAt(0)));
  for (const [start, type] of [
    ['\0\0\0\x20ftypavif', 'image/avif'],
    ['GIF89a', 'image/gif'],
    ['\xff\xd8\xff\xe0', 'image/jpeg'],
    ['\0\0\0\x0cJXL \r\n\x87\n', 'image/jxl'],
    ['\x89PNG\r\n\x1a\n', 'image/png'],
    ['RIFF\n\0\0\0WEBPVP8 ', 'image/webp'],
    ['\0\0\0\x14ftypqt  ', 'video/quicktime'],
    ['\0\0\0\x20ftypisom', 'video/mp4'],
    ['\x1a\x45\xdf\xa3\x9f\x42\x86\x81\x01\x42\x82\x84webm', 'video/webm'],
    ['fLaC\0', 'audio/flac'],
    ['\0\0\0\x20ftypM4A ', 'audio/mp4'],
    ['ID3\x04', 'audio/mpeg'],
    ['OggS'.padEnd(28, '\0') + 'OpusHead', 'audio/ogg'],
    ['RIFF\n\0\0\0WAVEfmt ', 'audio/wav'],
    ['%PDF-1.7', 'application/pdf'],
    ['WEBVTT\n', 'text/vtt'],
    ['PK\x03\x04', 'application/zip'],
  ] as const) {
    assert.equal(shown(start), type);
    assert.ok(Object.values(FILE_EXTENSIONS).includes(type), type);
  }
  for (const start of ['', 'hello', '{}', '<!doctype html>', '<svg xmlns="http://www.w3.org/2000/svg">', ' GIF89a', '\x89PNG', '\0\0\0\x20ftypheic', '\x1a\x45\xdf\xa3\x42\x82\x88matroska']) assert.equal(shown(start), 'application/octet-stream', start);
});

test('requests to keep files are read, or refused as a whole (14 §4)', () => {
  for (const r of v.requests) {
    if (r.valid) {
      assert.equal(readKeepRequest(r.request), r.request, r.name);
      assertSchema('keep-request', r.request, r.name);
    } else assert.throws(() => readKeepRequest(r.request), { code: r.error }, r.name);
  }
  assert.ok(!schemaOf('keep-request')({ files: [] }));
  const local = { files: [{ cid: rawCid(utf8('x')), size: 1 }], from: ['http://127.0.0.1:9/files/{cid}'] };
  assert.throws(() => readKeepRequest(local), /https/);
  assert.doesNotThrow(() => readKeepRequest(local, { loopback: true }));
});

test('a file\'s name is a CID that\'s supported (14 §1)', () => {
  assert.doesNotThrow(() => checkFileCid(rawCid(utf8('x'))));
  const other = v.requests.find((r: { name: string }) => r.name.includes('isn\'t supported')).request.files[0].cid;
  assert.throws(() => checkFileCid(other), { code: 'unsupported' });
  assert.throws(() => checkFileCid(rawCid(utf8('x')).toUpperCase()), { code: 'invalid' });
});

test('a server says what it takes in /info (14 §7)', () => {
  for (const t of v.types) assert.equal(takesType({ types: t.types }, t.type), t.taken, t.type);
  for (const files of [{}, { maxBytes: 16_777_216, types: ['image/*', 'text/css'], restricted: true, keep: 30, later: 'x' }, { keep: 'forever', resumable: true }]) {
    assert.deepEqual(readInfo({ files }).files, files);
    assertSchema('info', { files });
  }
  for (const files of [true, { maxBytes: 16_777_215 }, { types: ['*'] }, { types: ['*/*'] }, { types: 'image/*' }, { keep: 0 }, { restricted: 1 }]) assert.throws(() => readInfo({ files }), { code: 'invalid' }, JSON.stringify(files));
});

test('how a file is read: whole, in part, or not again (14 §2)', () => {
  const cid = rawCid(utf8('0123456789'));
  const read = (request: Parameters<typeof fileAnswer>[2], size = 10) => {
    const { status, start, end, headers } = fileAnswer(cid, { size, type: 'text/plain' }, request);
    return [status, start, end, headers['Content-Range']];
  };
  assert.deepEqual(read({}), [200, 0, 10, undefined]);
  assert.deepEqual(read({ range: 'bytes=2-3' }), [206, 2, 4, 'bytes 2-3/10']);
  assert.deepEqual(read({ range: 'bytes=-3', ifRange: `"${cid}"` }), [206, 7, 10, 'bytes 7-9/10']);
  assert.deepEqual(read({ range: 'bytes=2-3', ifRange: `W/"${cid}"` }), [200, 0, 10, undefined], 'a weak tag is of other bytes');
  assert.deepEqual(read({ range: 'bytes=3-2' }), [200, 0, 10, undefined]);
  assert.deepEqual(read({ range: 'bytes=-0' }), [416, 0, 0, 'bytes */10']);
  assert.deepEqual(read({ range: 'bytes=0-' }, 0), [416, 0, 0, 'bytes */0']);
  for (const ifNoneMatch of ['*', `W/"${cid}"`, `"x", "${cid}"`]) assert.equal(read({ ifNoneMatch, range: 'bytes=2-3' })[0], 304);
});

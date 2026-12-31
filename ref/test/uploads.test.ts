// What relays that store files are asked and say (11), against vectors/files.json.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { readInfo } from '../src/info.ts';
import { checkFileCid, FILE_TYPES, fileAnswer, fileAt, fileUrl, readKeepRequest, takesType, typeOfBytes } from '../src/uploads.ts';
import { cidHash, hex, rawCid, utf8 } from '../src/codec.ts';
import { assertSchema, schemaOf } from './openapi.ts';

const v = JSON.parse(readFileSync(new URL('../vectors/files.json', import.meta.url), 'utf8'));

test('a file is at its CID under the server, and where a URL with a place for its hash says (11 §1, 11 §4)', () => {
  for (const f of v.files) {
    assert.equal(fileAt(f.base, f.cid), f.url);
    assert.equal(fileUrl(`${f.base}/files/{cid}`, f.cid), f.url);
    assert.equal(fileUrl('https://blossom.example/{sha256}', f.cid), `https://blossom.example/${hex(cidHash(f.cid))}`);
  }
});

test('nothing follows a file\'s CID in its URL (11 §1)', () => {
  for (const { name, text, valid, error } of v.names) {
    if (valid) assert.doesNotThrow(() => checkFileCid(text), name);
    else assert.throws(() => checkFileCid(text), { code: error }, name);
  }
});

test('a file is of the type that its first bytes show (11 §2.1)', () => {
  const shown = new Set<string>();
  for (const { bytes, type } of v.starts) {
    assert.equal(typeOfBytes(Buffer.from(bytes, 'hex')), type, bytes);
    shown.add(type);
  }
  assert.deepEqual([...shown].sort(), [...Object.keys(FILE_TYPES), 'application/octet-stream'].sort());
  // The specification's table is this one, in its order.
  const section = readFileSync(new URL('../../spec/11-files.md', import.meta.url), 'utf8').split('### 2.1')[1]!.split('\n## ')[0]!;
  const listed = [...section.matchAll(/^\| `([^`]+\/[^`]+)` \| (.+) \|$/gm)].map(([, type, starts]) => [type, [...starts!.matchAll(/`([^`]+)`/g)].map(([, s]) => s)]);
  assert.deepEqual(listed, Object.entries(FILE_TYPES));
});

test('requests to keep files are read, or refused as a whole (11 §4)', () => {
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

test('a file\'s name is a CID that\'s supported (11 §1)', () => {
  assert.doesNotThrow(() => checkFileCid(rawCid(utf8('x'))));
  const other = v.requests.find((r: { name: string }) => r.name.includes('isn\'t supported')).request.files[0].cid;
  assert.throws(() => checkFileCid(other), { code: 'unsupported' });
  assert.throws(() => checkFileCid(rawCid(utf8('x')).toUpperCase()), { code: 'invalid' });
});

test('a server says what it takes (11 §7)', () => {
  for (const t of v.types) assert.equal(takesType({ types: t.types }, t.type), t.taken, t.type);
  for (const files of [{}, { maxBytes: 16_777_216, types: ['image/*', 'text/css'], restricted: true, keep: 30, later: 'x' }, { keep: 'forever', resumable: true }]) {
    assert.deepEqual(readInfo({ path: '', files }).files, files);
    assertSchema('info', { path: '', files });
  }
  for (const files of [true, { maxBytes: 16_777_215 }, { types: ['*'] }, { types: ['*/*'] }, { types: 'image/*' }, { keep: 0 }, { restricted: 1 }]) assert.throws(() => readInfo({ path: '', files }), { code: 'invalid' }, JSON.stringify(files));
});

test('how a file is read: whole, in part, or not again (11 §2)', () => {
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

// Encrypted files (11 §3), and the records that name them (kinds/media.md).

import assert from 'node:assert/strict';
import { createDecipheriv } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatKey } from '../src/algs.ts';
import { b64u, concat, rawCid, varint } from '../src/codec.ts';
import { createFileSecret, decryptFile, decryptRange, encryptedFileSize, encryptedRange, encryptFile, FILE_CHUNK, paddedFileSize } from '../src/files.ts';
import { checkRecord } from '../src/record.ts';
import { kem, seed } from './helpers.ts';

const secret = formatKey('chacha20poly1305', seed('files/secret', 32));
const SEALED_CHUNK = FILE_CHUNK + 16;

/** Bytes that differ from chunk to chunk. */
const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + (i >> 16)) & 0xff);

test('sizes are padded and encrypted to those the spec gives', () => {
  for (const [size, padded, encrypted] of [
    [0, 1024, 1040],
    [1, 1024, 1040],
    [1024, 1024, 1040],
    [1025, 1088, 1104],
    [183_412, 184_320, 184_368],
    [524_288, 524_288, 524_416],
    [31_457_281, 31_981_568, 31_989_376],
  ] as const) {
    assert.equal(paddedFileSize(size), padded, `${size}`);
    assert.equal(encryptedFileSize(size), encrypted, `${size}`);
  }
  for (let size = 1024; size < 5_000_000; size += 997) {
    const padded = paddedFileSize(size);
    assert.ok(padded >= size && padded <= size * 1.0625, `${size}`);
    assert.equal(paddedFileSize(padded), padded, `${size}`);
  }
  for (const bad of [-1, 1.5, NaN, 2 ** 60]) assert.throws(() => paddedFileSize(bad), /invalid: size/);
});

test('a file opens to what it was, at every edge of a chunk and when empty', () => {
  for (const n of [0, 1, 1024, 1025, FILE_CHUNK - 1, FILE_CHUNK, FILE_CHUNK + 1, 3 * FILE_CHUNK + 5]) {
    const file = bytes(n);
    const encrypted = encryptFile(secret, file);
    assert.equal(encrypted.length, encryptedFileSize(n));
    assert.deepEqual(decryptFile(secret, n, encrypted), file, `${n}`);
  }
});

test('each chunk is ChaCha20-Poly1305 as the spec says, by another implementation', () => {
  const file = bytes(FILE_CHUNK + 5);
  const encrypted = encryptFile(secret, file);
  const plain = [0, 1].map((i) => {
    const chunk = encrypted.slice(i * SEALED_CHUNK, (i + 1) * SEALED_CHUNK);
    const d = createDecipheriv('chacha20-poly1305', seed('files/secret', 32), Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, i, i]), { authTagLength: 16 });
    d.setAuthTag(chunk.slice(-16));
    return Uint8Array.from(Buffer.concat([d.update(chunk.slice(0, -16)), d.final()]));
  });
  const padded = new Uint8Array(paddedFileSize(file.length));
  padded.set(file);
  assert.deepEqual(concat(...plain), padded);
});

test('part of a file opens with only the chunks it is in', () => {
  const size = 3 * FILE_CHUNK + 5;
  const file = bytes(size);
  const encrypted = encryptFile(secret, file);
  for (const [start, end] of [[0, 1], [0, size], [FILE_CHUNK - 1, FILE_CHUNK + 1], [FILE_CHUNK, 2 * FILE_CHUNK], [size - 1, size]] as const) {
    const range = encryptedRange(size, start, end);
    assert.deepEqual(decryptRange(secret, size, start, end, encrypted.slice(range.start, range.end)), file.slice(start, end), `${start}-${end}`);
  }
  assert.deepEqual(encryptedRange(size, FILE_CHUNK, FILE_CHUNK + 1), { start: SEALED_CHUNK, end: 2 * SEALED_CHUNK });
  for (const [start, end] of [[0, 0], [2, 1], [-1, 1], [0, size + 1]] as const) assert.throws(() => encryptedRange(size, start, end), /invalid: range/);
});

test('a file that was changed, cut, reordered or given another size or secret doesn\'t open', () => {
  const size = 2 * FILE_CHUNK + 5;
  const encrypted = encryptFile(secret, bytes(size));
  const chunk = (i: number) => encrypted.slice(i * SEALED_CHUNK, (i + 1) * SEALED_CHUNK);
  for (const i of [0, SEALED_CHUNK - 1, encrypted.length - 1]) assert.throws(() => decryptFile(secret, size, encrypted.map((b, j) => (i === j ? b ^ 1 : b))), /doesn't open/, `byte ${i}`);
  assert.throws(() => decryptFile(secret, size, concat(chunk(1), chunk(0), chunk(2))), /chunk 0 doesn't open/);
  assert.throws(() => decryptFile(secret, size, encrypted.slice(0, 2 * SEALED_CHUNK)), /must be \d+ bytes/);
  // Cut to whole chunks, and said to be that long: what's now last wasn't.
  assert.throws(() => decryptFile(secret, 2 * FILE_CHUNK, encrypted.slice(0, 2 * SEALED_CHUNK)), /chunk 1 doesn't open/);
  assert.throws(() => decryptFile(createFileSecret(), size, encrypted), /chunk 0 doesn't open/);
});

test('a secret names its type: others are unsupported, or keys for something else', () => {
  assert.equal(secret.length, 48);
  assert.ok(secret.startsWith('ugMAC'));
  assert.notEqual(createFileSecret(), createFileSecret());
  const later = `u${b64u.encode(concat(varint(0x2000), seed('files/aes', 32)))}`;
  assert.throws(() => decryptFile(later, 1, new Uint8Array(1040)), /unsupported:/);
  assert.throws(() => encryptFile(kem('files').key, bytes(1)), /invalid: .*file keys/);
});

test('encrypted file vectors open, or don\'t, as they say', () => {
  const { files } = JSON.parse(readFileSync(new URL('../vectors/encryption.json', import.meta.url), 'utf8'));
  assert.ok(files.length > 0);
  for (const c of files) {
    const encrypted = c.encrypted === undefined ? encryptFile(c.secret, new Uint8Array(c.size).fill(c.fill)) : b64u.decode(c.encrypted, c.name);
    if (!c.valid) {
      assert.throws(() => decryptFile(c.secret, c.size, encrypted), new RegExp(c.unsupported ? 'unsupported:' : 'invalid:'), c.name);
      continue;
    }
    assert.equal(encrypted.length, c.encryptedSize, c.name);
    assert.equal(rawCid(encrypted), c.cid, c.name);
    assert.deepEqual(decryptFile(c.secret, c.size, encrypted), c.file === undefined ? new Uint8Array(c.size).fill(c.fill) : b64u.decode(c.file, c.name), c.name);
  }
});

test('the record vectors have encrypted files in a post and in a message', () => {
  const { cases } = JSON.parse(readFileSync(new URL('../vectors/records.json', import.meta.url), 'utf8'));
  const withSecret = cases.filter((r: { expected?: string; name: string }) => /encrypted (image|file|video)/.test(r.name));
  assert.ok(withSecret.length >= 2);
  for (const r of withSecret) if (/: valid/.test(r.name)) assert.doesNotThrow(() => checkRecord(r.record), r.name);
});

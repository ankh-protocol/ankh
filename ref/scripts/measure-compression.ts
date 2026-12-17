// Measures how close compressed JSON comes to a binary layout for records
// (rationale, "JSON over HTTP, compressed"). The binary layout is the one
// proposed in #13, adapted to today's records: kinds as digests, regular and
// addressable records, and several `prev`.
//
//   node scripts/measure-compression.ts

import { brotliCompressSync, constants, gzipSync, zstdCompressSync } from 'node:zlib';
import { parseKey } from '../src/algs.ts';
import { b64u, concat, digestBytes, utf8 } from '../src/codec.ts';
import { type AnkhRecord } from '../src/record.ts';
import { KEY_KIND, POST_KIND, PROFILE_KIND } from '../src/kinds.ts';
import { record, K, makeIdentity, text } from '../test/helpers.ts';

// --- The binary layout -----------------------------------------------------

/** Unsigned LEB128. */
function uleb(n: number): Uint8Array {
  const out: number[] = [];
  do {
    let b = n & 0x7f;
    n = Math.floor(n / 128);
    if (n > 0) b |= 0x80;
    out.push(b);
  } while (n > 0);
  return new Uint8Array(out);
}

/** Deterministic CBOR (RFC 8949 §4.2.1) for JSON values. */
function cbor(x: unknown): Uint8Array {
  const head = (major: number, n: number): Uint8Array => {
    const m = major << 5;
    if (n < 24) return new Uint8Array([m | n]);
    if (n < 0x100) return new Uint8Array([m | 24, n]);
    if (n < 0x10000) return new Uint8Array([m | 25, n >> 8, n & 0xff]);
    if (n < 0x100000000) return new Uint8Array([m | 26, n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
    const b = new Uint8Array(9);
    b[0] = m | 27;
    new DataView(b.buffer).setBigUint64(1, BigInt(n));
    return b;
  };
  if (x instanceof Uint8Array) return concat(head(2, x.length), x);
  if (x === null) return new Uint8Array([0xf6]);
  if (x === true) return new Uint8Array([0xf5]);
  if (x === false) return new Uint8Array([0xf4]);
  if (typeof x === 'number') {
    if (Number.isInteger(x)) return x >= 0 ? head(0, x) : head(1, -1 - x);
    const b = new Uint8Array(9);
    b[0] = 0xfb;
    new DataView(b.buffer).setFloat64(1, x);
    return b;
  }
  if (typeof x === 'string') {
    const s = utf8(x);
    return concat(head(3, s.length), s);
  }
  if (Array.isArray(x)) return concat(head(4, x.length), ...x.map(cbor));
  const entries = Object.entries(x as Record<string, unknown>).map(([k, v]) => [cbor(k), cbor(v)] as const);
  entries.sort(([a], [b]) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
    return a.length - b.length;
  });
  return concat(head(5, entries.length), ...entries.flat());
}

function ms(t: string): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigInt64(0, BigInt(Date.parse(t)));
  return b;
}

const field = (bytes: Uint8Array) => concat(uleb(bytes.length), bytes);
const raw32 = (d: string) => digestBytes(d).slice(2);

/**
 * A record in #13's layout: fixed-size raw fields (the kind a raw digest),
 * then for an addressable record its `updated` and length-prefixed slot, then
 * the body. A key record's body has the key it issues as raw bytes.
 */
function binary(e: AnkhRecord): Uint8Array {
  const body = e.kind === KEY_KIND ? { ...e.body, key: parseKey(e.body.key, 'signing').publicKey } : e.body;
  const addressable = e.slot !== undefined;
  const flags = (addressable ? 1 : 0) | (e.prev !== undefined ? 2 : 0) | (e.expires !== undefined ? 4 : 0);
  const key = e.kind === KEY_KIND ? parseKey(e.key, 'root').publicKey : raw32(e.key);
  return concat(
    new Uint8Array([1, flags]),
    parseKey(e.author, 'root').publicKey,
    key,
    raw32(e.kind),
    ms(e.published),
    addressable ? ms(e.updated!) : new Uint8Array(),
    e.expires !== undefined ? ms(e.expires) : new Uint8Array(),
    e.prev !== undefined ? concat(new Uint8Array([e.prev.length]), ...e.prev.map(raw32)) : new Uint8Array(),
    addressable ? field(utf8(e.slot!)) : new Uint8Array(),
    field(cbor(body)),
    raw32(e.id),
    field(b64u.decode(e.sig)),
  );
}

// --- A corpus --------------------------------------------------------------

/** A deterministic generator, so every run measures the same records. */
function rng(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}
const WORDS = (
  'the a to and of in is it that for on with this was be have are not but at you I my what so just about ' +
  'relay key post today people think new phone protocol nostr ankh signing time really one more like good ' +
  'should would could from your all they there out up when we can if more get some now how much work'
).split(' ');
function sentence(r: () => number, words: number): string {
  const ws = Array.from({ length: words }, () => WORDS[Math.floor(r() * WORDS.length)]!);
  return ws.join(' ').replace(/^./, (c) => c.toUpperCase()) + '.';
}

const r = rng(7);
const people = Array.from({ length: 10 }, (_, i) => makeIdentity(`measure/${i}`));
const keyRecords = people.map((p) => p.issue(0, { name: 'Phone' }));
const posts: AnkhRecord[] = [];
for (let n = 0; n < 50; n++) {
  const who = people[n % people.length]!;
  const words = 5 + Math.floor(r() * 45);
  const body = r() < 0.3 ? text(sentence(r, words), { topics: ['ankh'] }) : text(sentence(r, words));
  posts.push(record(who, { at: n * 60_000, body }));
}
const profiles = people.map((p, i) =>
  record(p, { kind: K.profile, slot: '', at: 1_000 + i, body: { name: `Person ${i}`, content: sentence(r, 12) } }),
);

// --- Measuring -------------------------------------------------------------

const level = { gzip: 9, br: 11, zstd: 19 };
const gz = (b: Uint8Array) => gzipSync(b, { level: level.gzip }).length;
const br = (b: Uint8Array) => brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: level.br } }).length;
const zs = (b: Uint8Array) => zstdCompressSync(b, { params: { [constants.ZSTD_c_compressionLevel]: level.zstd } }).length;

function measure(name: string, json: Uint8Array, bin: Uint8Array) {
  const best = Math.min(gz(json), br(json), zs(json));
  return {
    name,
    json: json.length,
    'json gzip': gz(json),
    'json br': br(json),
    'json zstd': zs(json),
    'json zstd+dict': zd(json),
    binary: bin.length,
    'binary zstd': zs(bin),
    'best json / binary': `${((best / bin.length - 1) * 100).toFixed(1)}%`,
    'best json / binary zstd': `${((best / Math.min(zs(bin), bin.length) - 1) * 100).toFixed(1)}%`,
    'json zstd+dict / binary zstd': `${((zd(json) / Math.min(zs(bin), bin.length) - 1) * 100).toFixed(1)}%`,
  };
}

/**
 * A shared dictionary (RFC 9842) of what every record has: member names, the
 * ids of common kinds, and the start of ids, keys and timestamps. Nothing
 * from the records measured.
 */
const dictionary = utf8(
  [
    '{"records":[',
    '{"id":"1220","author":"did:key:z4cy","key":"1220","kind":"' + POST_KIND + '","published":"2026-12-15T00:00:00.000Z",',
    '"body":{"content":"","topics":["ankh"],"reply":"1220"},"expires":"2026-12-15T00:00:00.000Z","sig":""}',
    '"kind":"' + PROFILE_KIND + '","published":"2026-12-15T00:00:00.000Z","updated":"2026-12-15T00:00:00.000Z","slot":"","prev":["1220"],"body":{"name":"","content":"","avatar":{"url":"https://"}},"sig":""}',
    '"kind":"' + KEY_KIND + '","slot":"1220","body":{"key":"did:key:zEAB","name":"Phone","until":"2026-12-15T00:00:00.000Z"},"sig":""}',
    '],"next":""}',
  ].join(''),
);
const zd = (b: Uint8Array) =>
  zstdCompressSync(b, { dictionary, params: { [constants.ZSTD_c_compressionLevel]: level.zstd } } as object).length;

const one = (e: AnkhRecord) => [utf8(JSON.stringify(e)), binary(e)] as const;
const page = (es: AnkhRecord[]) =>
  [utf8(JSON.stringify({ records: es })), concat(...es.map((e) => field(binary(e))))] as const;
/** The median of the measurements of each record alone. */
function median(name: string, es: AnkhRecord[]) {
  const rows = es.map((e) => measure(name, ...one(e)));
  const key = (row: ReturnType<typeof measure>) => row.binary;
  return rows.sort((a, b) => key(a) - key(b))[Math.floor(rows.length / 2)]!;
}

console.log(`Each record alone and in pages; gzip -${level.gzip}, brotli -q ${level.br}, zstd -${level.zstd}; sizes in bytes.`);
console.table([
  median('one post (median)', posts),
  median('one profile (median)', profiles),
  measure('one key record', ...one(keyRecords[0]!)),
  measure('20 posts', ...page(posts.slice(0, 20))),
  measure('50 posts', ...page(posts)),
  measure('10 key records', ...page(keyRecords)),
  measure('10 profiles', ...page(profiles)),
]);

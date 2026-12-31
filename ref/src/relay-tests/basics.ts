// What a relay says of itself (10 §1), HTTP (07 §1), and definitions as files (07 §4.1).

import { isRelayUrl } from '../address.ts';
import { b32, concat, isObject, rawCid } from '../codec.ts';
import { ERROR_STATUS, percentEncode, queryTarget } from '../http.ts';
import { INFO_PATH, isBasePath, readInfo } from '../info.ts';
import { definitionBytes, isUrl, kindOf, PROTOCOL_DEFINITIONS, SIGNING_KEY_KIND, type Definition } from '../kinds.ts';
import { canonicalQuery } from '../codec.ts';
import type { Test } from './index.ts';
import { K } from './kinds.ts';
import { equal, Fail, gzipOf, header, jsonBytes, must, random, refused, said, Skip, status, zstdOf, type Answer, type Tester } from './tester.ts';

/** Can `fetch` here say which encodings it takes? In a browser it can't. */
const setsEncoding = () => new Request('https://example.com', { headers: { 'Accept-Encoding': 'gzip' } }).headers.has('accept-encoding');

export const about: Test[] = [
  ['07 §1.2', 'Says of itself what it is, and where its endpoints are, at /.well-known/ankh/relay.json', async (t) => {
    const a = status(await t.call('GET', INFO_PATH), 200);
    must(a.json, `GET ${INFO_PATH} was answered with something that isn’t a JSON object.`);
    t.setClock(a.headers.get('date'));
    try {
      t.info = readInfo(a.json);
    } catch {
      // The next test says what's wrong with it. The others go by the least a relay does.
      t.info = readInfo({ path: isObject(a.json) && isBasePath(a.json.path) ? a.json.path : '' });
    }
  }],
  ['10 §1.2', 'What it says there is in the form it should be, and no limit is under the least', async (t) => {
    const a = status(await t.call('GET', INFO_PATH), 200);
    try {
      readInfo(a.json);
    } catch (e) {
      throw new Fail(`GET ${INFO_PATH}: ${(e as Error).message.replace(/^invalid: /, '')}.`);
    }
    for (const m of ['name', 'description', 'icon', 'operator', 'contact', 'terms']) must(!(m in a.json!) || typeof a.json![m] === 'string', `GET ${INFO_PATH}: ${m} isn’t a string.`);
    for (const m of ['icon', 'contact', 'terms']) must(!(m in a.json!) || isUrl(a.json![m]), `GET ${INFO_PATH}: ${m} isn’t a URL in its one form.`);
  }],
  ['07 §1.1', 'Is at an https URL', async (t) => {
    if (t.url.startsWith('http:') && isRelayUrl(t.url)) throw new Skip('It’s on this computer or an onion service, where http will do.');
    must(t.url.startsWith('https://'), `${t.url} isn’t https.`);
  }],
];

/** The headers of a preflight's answer (07 §1.4). `*` doesn't cover Authorization. */
function preflight(a: Answer): void {
  status(a, 204);
  header(a, 'access-control-allow-origin', '*');
  header(a, 'access-control-allow-methods', '*');
  const allowed = (a.headers.get('access-control-allow-headers') ?? '').split(',').map((x) => x.trim().toLowerCase());
  must(allowed.includes('*') && allowed.includes('authorization'), `${a.line}: Access-Control-Allow-Headers is “${allowed.join(', ')}”, not “*, Authorization”.`);
  header(a, 'access-control-max-age', '86400');
}

/** What a `Link` header has for a relation, as an absolute URL. */
function linked(t: Tester, a: Answer, rel: string): string {
  const link = a.headers.get('link') ?? '';
  const target = [...link.matchAll(/<([^>]*)>([^<]*)/g)].find(([, , params]) => new RegExp(`rel="?([^"]* )?${rel}( [^"]*)?"?`).test(params!))?.[1];
  must(target !== undefined, `${a.line} has no Link with rel="${rel}".`);
  return new URL(target, t.base).href;
}

export const http: Test[] = [
  ['07 §1.4', 'Answers preflights, so that any web page can use it', async (t) => {
    const paths = [INFO_PATH, '/records', '/query', '/count', `/files/${SIGNING_KEY_KIND}`, '/scheduled', '/push'];
    for (const a of await Promise.all(paths.map((p) => t.call('OPTIONS', p)))) preflight(a);
  }],
  ['07 §1.6', 'Refuses a method that an endpoint doesn’t take as invalid', async (t) => {
    const a = await t.call('GET', '/records');
    must(a.status >= 400 && a.status < 500 && a.code === 'invalid', `GET /records was answered ${said(a)}, not 405 invalid.`);
  }],
  ['05 §1', 'Refuses JSON that readers could take in two ways: a member given twice, half a character, a fraction', async (t) => {
    queries(t);
    const bodies = ['{"where":{},"where":{}}', '{"where":{"slot":"\\ud800"}}', '{"where":{"slot":1.5}}', '{"where":{}', '[]', ''];
    for (const body of bodies) refused(await t.call('POST', '/query', { body, headers: { 'Content-Type': 'application/json' } }), 'invalid', 'auth-required');
  }],
  ['07 §1.3', 'Compresses answers over 1 KB, with gzip and with zstd', async (t) => {
    queries(t);
    const { ann } = await t.people();
    // A key record is some 12 KB.
    const q = { where: { kind: SIGNING_KEY_KIND, author: ann.identity } };
    if (!setsEncoding()) return header(await t.ask('/query', q), 'content-encoding', /^(gzip|zstd|br|deflate)$/);
    for (const e of ['gzip', 'zstd']) header(status(await t.ask('/query', q, { headers: { 'Accept-Encoding': e } }), 200), 'content-encoding', e);
  }],
  ['07 §1.3', 'Takes request bodies compressed with gzip and with zstd', async (t) => {
    queries(t);
    await t.people();
    const body = jsonBytes({ where: { kind: SIGNING_KEY_KIND }, limit: 1 });
    for (const [name, bytes] of [['gzip', await gzipOf(body)], ['zstd', zstdOf(body)]] as const) {
      const a = await t.call('POST', '/query', { as: t.info!.auth.read ? (await t.people()).ann : undefined, body: bytes, headers: { 'Content-Type': 'application/json', 'Content-Encoding': name } });
      if (a.status !== 200) throw new Fail(`A query compressed with ${name} was answered ${said(a)}, not 200.`);
    }
  }],
  ['07 §1.3', 'Refuses a body in another encoding with 415, and says which it takes', async (t) => {
    queries(t);
    const { ann } = await t.people();
    const a = status(await t.call('POST', '/query', { as: ann, body: 'x', headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'x-unheard-of' } }), 415);
    equal(a.code, 'invalid', `${a.line}: the error’s code`);
    for (const e of ['gzip', 'zstd']) header(a, 'accept-encoding', new RegExp(`\\b${e}\\b`));
  }],
  ['07 §1.3', 'Takes a URL of 8,000 bytes', async (t) => {
    queries(t);
    const target = (n: number) => queryTarget('/query', { where: { kind: K.entry, slot: 'x'.repeat(n) } });
    const base = t.info!.path.length;
    status(await t.ask('/query', { where: { kind: K.entry, slot: 'x'.repeat(8_000 - base - target(0).length) } }, { get: true }), 200);
  }],
  ['08 §1', 'Takes a query in a URL in one form only', async (t) => {
    queries(t);
    const q = { where: { kind: K.entry }, limit: 5 };
    status(await t.ask('/query', q, { get: true }), 200);
    const { ann } = await t.people();
    const one = percentEncode(canonicalQuery(q));
    for (const target of [
      `?q=${percentEncode(JSON.stringify({ where: q.where, limit: 5 }))}`,
      `?q=${percentEncode(JSON.stringify(q, null, 1))}`,
      `?q=${one.replaceAll('%7B', '%7b')}`,
      `?q=${one}&x=1`,
      `?x=1&q=${one}`,
      `?q=${percentEncode('{"where":')}`,
      '',
    ]) refused(await t.call('GET', `/query${target}`, { as: t.info!.auth.read ? ann : undefined }), 'invalid');
  }],
  ['07 §1.5', 'Tells caches that answers to queries vary by Accept', async (t) => {
    queries(t);
    header(status(await t.ask('/query', { where: { kind: K.entry }, limit: 1 }, { get: true }), 200), 'vary', /(^|,)\s*(accept|\*)\s*(,|$)/i);
  }],
  ['07 §1.7', 'Links its answers to the JSON Schemas of them, and the first to an OpenAPI document, and serves both', async (t) => {
    const info = await t.call('GET', INFO_PATH);
    const answers = [info, await t.call('GET', '/records')];
    if (!t.filesAlone) answers.push(await t.ask('/count', { where: { kind: K.entry } }));
    for (const url of new Set([...answers.map((a) => linked(t, a, 'describedby')), linked(t, info, 'service-desc')])) {
      const at = url.replace(/#.*/, '');
      must(at.startsWith(t.base), `${at} isn’t served by the relay itself.`);
      const a = status(await t.call('GET', at.slice(t.base.length)), 200);
      must(isObject(a.json), `${a.line} isn’t JSON.`);
    }
  }, 'should'],
];

/** Skips what's about queries, at a relay that has none (07 §5.1). */
export function queries(t: Tester): void {
  if (t.filesAlone) throw new Skip('The relay is for files alone.');
}

const path = (kind: string) => `/files/${kind}`;
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The CID of a file that nobody has. */
const unheardOf = () => rawCid(new TextEncoder().encode(random()));

/** What every answer with a file has (14 §2). */
export function fileHeaders(a: Answer, cid: string, type: string): void {
  header(a, 'content-type', type);
  // Weak, if it's compressed.
  header(a, 'etag', new RegExp(`^(W/)?"${cid}"$`));
  header(a, 'x-content-type-options', 'nosniff');
  header(a, 'content-security-policy', /(^|;)\s*sandbox\s*(;|$)/);
  header(a, 'cross-origin-resource-policy', 'cross-origin');
}

export const definitions: Test[] = [
  ['07 §4', 'Has the protocol’s own kinds, and serves their exact bytes', async (t) => {
    await Promise.all(
      Object.entries(PROTOCOL_DEFINITIONS).map(async ([name, d]) => {
        const a = status(await t.call('GET', path(kindOf(d))), 200);
        must(sameBytes(a.bytes, definitionBytes(d)), `${a.line}: these aren’t the bytes of the definition of ${name}.`);
      }),
    );
  }],
  ['07 §4.1', 'Gives a definition as JSON, with the headers of a file', async (t) => {
    fileHeaders(status(await t.call('GET', path(SIGNING_KEY_KIND)), 200), SIGNING_KEY_KIND, 'application/json');
  }],
  ['14 §2', 'Answers HEAD, one range, and If-None-Match', async (t) => {
    const bytes = definitionBytes(PROTOCOL_DEFINITIONS['signing-key']!);
    const at = path(SIGNING_KEY_KIND);
    const head = status(await t.call('HEAD', at), 200);
    must(head.bytes.length === 0, `${head.line} was answered with a body.`);
    const part = status(await t.call('GET', at, { headers: { Range: 'bytes=2-5' } }), 206);
    must(sameBytes(part.bytes, bytes.slice(2, 6)), `${part.line} with a range of 2 to 5: these aren’t its bytes.`);
    header(part, 'content-range', `bytes 2-5/${bytes.length}`);
    status(await t.call('GET', at, { headers: { 'If-None-Match': `"${SIGNING_KEY_KIND}"` } }), 304);
  }],
  ['07 §1.6', 'Says not-found of one it doesn’t have, unsupported of a CID of another hash, and invalid of anything else', async (t) => {
    refused(await t.call('GET', path(unheardOf())), 'not-found');
    const sha3 = `b${b32.encode(concat(Uint8Array.of(0x01, 0x55, 0x16, 0x20), new Uint8Array(32)))}`;
    refused(await t.call('GET', path(sha3)), 'unsupported');
    for (const p of ['/files/nonsense', `${path(SIGNING_KEY_KIND)}?x=1`, `${path(SIGNING_KEY_KIND)}.json`]) refused(await t.call('GET', p), 'invalid');
  }],
  ['07 §2', 'Learns a kind from a record it takes, and from none that it refuses', async (t) => {
    queries(t);
    const { ann } = await t.people();
    const d: Definition = { name: `relay-test-${random().slice(0, 12)}`, body: { type: 'object', fields: { title: { type: 'string', max: 100 } } } };
    const kind = kindOf(d);
    const e = t.record(ann, kind, { title: 'of a new kind' });
    const bad = { ...e, sig: ann.record.sig };
    const no = await t.publish(bad, { definitions: [d] });
    refused(no, 'invalid');
    refused(await t.call('GET', path(kind)), 'not-found');
    await t.taken(e, { definitions: [d] });
    const a = status(await t.call('GET', path(kind)), 200);
    must(sameBytes(a.bytes, definitionBytes(d)), `${a.line}: these aren’t the bytes of the definition it was sent.`);
  }],
];

/** Of all that was answered: what holds for every answer. */
export const always: Test[] = [
  ['07 §1.4', 'Every answer had the headers that let web pages read it, errors too', async (t) => {
    for (const [name, value] of [['access-control-allow-origin', '*'], ['access-control-expose-headers', '*']] as const) {
      const without = t.seen.filter((a) => a.headers.get(name) !== value);
      must(without.length === 0, `${without.length} of ${t.seen.length} answers lacked ${name}: ${value}, such as ${without[0]?.line} (${without[0]?.status}).`);
    }
  }],
  ['07 §1.6', 'Every error had a code in JSON, and the status that goes with it', async (t) => {
    for (const a of t.seen) {
      if (a.status < 400 || a.line.startsWith('HEAD')) continue;
      const expected = ERROR_STATUS[a.code as keyof typeof ERROR_STATUS];
      must(a.code !== undefined, `${a.line} was answered ${a.status} without an error in JSON.`);
      // Others are HTTP's own, which use invalid, or of a later version.
      must(expected === undefined || a.status === expected || (a.code === 'invalid' && a.status < 500) || (a.code === 'failed' && a.status >= 500), `${a.line} was answered ${a.status} with ${a.code}, whose status is ${expected}.`);
      must(a.status !== 401 || /^ankh\b/i.test(a.headers.get('www-authenticate') ?? ''), `${a.line} was answered 401 without WWW-Authenticate: Ankh.`);
    }
  }],
  ['07 §1.6', 'It never failed', async (t) => {
    const failed = t.seen.filter((a) => a.status >= 500);
    must(failed.length === 0, `${failed.length} requests were answered with an error of the relay’s own, such as ${failed[0]?.line} (${failed[0]?.status}).`);
  }],
];

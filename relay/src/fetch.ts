// Getting what's where someone else says: a file (11 §4), never more of it than
// they say it has, and what a relay answers (13 §4.1). Only from the internet.

import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { pipeline, Readable } from 'node:stream';
import * as zlib from 'node:zlib';
import { namesPrivateAddress, publicLookup } from './addresses.ts';

const MAX_REDIRECTS = 3;
/** With nothing sent for this long, it's given up on. */
const IDLE_MS = 30_000;

function get(url: URL, loopback: boolean, signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    if (!loopback && url.protocol !== 'https:') return reject(new Error('not https'));
    if (!loopback && namesPrivateAddress(url)) return reject(new Error('not on the internet'));
    const send = url.protocol === 'http:' ? httpRequest : httpsRequest;
    const req = send(url, { headers: { 'Accept-Encoding': 'identity' }, ...(loopback ? {} : { lookup: publicLookup }), signal, timeout: IDLE_MS }, resolve);
    req.on('timeout', () => req.destroy(new Error('nothing came')));
    req.on('error', reject);
    req.end();
  });
}

/** The body at a URL, after any redirects, if it may have `size` bytes. Throws if there's none. `loopback` lets it be anywhere, over `http` too, for tests. */
export async function openRemote(url: string, size: number, loopback: boolean, signal: AbortSignal): Promise<IncomingMessage> {
  let at = new URL(url);
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const res = await get(at, loopback, signal);
    const { statusCode = 0, headers } = res;
    const length = headers['content-length'];
    if (statusCode === 200 && !headers['content-encoding'] && (length === undefined || Number(length) === size)) return res;
    res.on('error', () => {});
    res.destroy();
    if (![301, 302, 303, 307, 308].includes(statusCode) || !headers.location) throw new Error(`${at.host} answered ${statusCode}`);
    at = new URL(headers.location, at);
  }
  throw new Error('too many redirects');
}

/** Relays send something every 30 seconds on a stream (08 §10), so one that's silent for so long is gone. */
const SILENT_MS = 90_000;
/** The largest answer it reads, once decompressed, but for a stream, which has no end. */
const MAX_ANSWER = 67_108_864;

const DECOMPRESS: Readonly<Record<string, () => NodeJS.ReadWriteStream>> = { zstd: zlib.createZstdDecompress, gzip: zlib.createGunzip };

/** `fetch`, for asking relays: only on the internet, over `https`, and never redirected. `loopback` lets them be anywhere, over `http` too, for tests. */
export function fetchPublic(loopback: boolean): typeof fetch {
  return (input, init = {}) =>
    new Promise((resolve, reject) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (!loopback && (url.protocol !== 'https:' || namesPrivateAddress(url))) return reject(new Error('not on the internet'));
      const send = url.protocol === 'http:' ? httpRequest : httpsRequest;
      const body = typeof init.body === 'string' ? Buffer.from(init.body) : undefined;
      const headers = { ...Object.fromEntries(new Headers(init.headers)), 'accept-encoding': 'zstd, gzip', ...(body ? { 'content-length': String(body.length) } : {}) };
      const req = send(url, { method: init.method ?? 'GET', headers, ...(loopback ? {} : { lookup: publicLookup }), ...(init.signal ? { signal: init.signal } : {}), timeout: SILENT_MS }, (res) => {
        const { statusCode = 0 } = res;
        if (statusCode >= 300 && statusCode < 400) {
          res.on('error', () => {});
          res.destroy();
          return reject(new Error(`${url.host} answered ${statusCode}`));
        }
        const encoding = res.headers['content-encoding'];
        const through = encoding === undefined ? undefined : DECOMPRESS[encoding]?.();
        if (encoding !== undefined && !through) {
          res.destroy();
          return reject(new Error(`${url.host} answered in ${encoding}`));
        }
        const out = (through ? pipeline(res, through, () => {}) : res) as Readable;
        if (!/^text\/event-stream/.test(res.headers['content-type'] ?? '')) {
          let size = 0;
          out.on('data', (chunk: Buffer) => {
            if ((size += chunk.length) > MAX_ANSWER) out.destroy(new Error(`${url.host} answered with too much`));
          });
          out.pause();
        }
        const answer = new Headers();
        for (const [name, value] of Object.entries(res.headers)) if (value !== undefined) answer.set(name, Array.isArray(value) ? value.join(', ') : value);
        const empty = [204, 205].includes(statusCode);
        if (empty) res.resume();
        resolve(new Response(empty ? null : (Readable.toWeb(out) as ReadableStream<Uint8Array>), { status: statusCode, headers: answer }));
      });
      req.on('timeout', () => req.destroy(new Error('nothing came')));
      req.on('error', reject);
      req.end(body);
    });
}

// Getting a file from where someone says it is (15 §4): only from the internet,
// and never more of it than they say it has.

import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { namesPrivateAddress, publicLookup } from '../../relay/src/addresses.ts';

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

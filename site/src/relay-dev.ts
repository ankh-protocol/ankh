// In dev, answers /files/<kind>.json as relays do (07 §4.1), headers, errors and all, so
// clients can be tried against it. It sits in front of Astro, which would
// hide query strings and request headers from the static route. The built
// site is static files; whatever headers its host sends, the bytes at
// /files/<kind>.json hash to the kind.

import { Readable } from 'node:stream';
import type { AstroIntegration } from 'astro';
import { AnkhError } from '../../ref/src/codec.ts';
import { DEFINITION_TYPE, fileAnswer, readFileName } from '../../ref/src/uploads.ts';
import type { Kind } from './kinds';
import { importNow } from './live.ts';

/** The CORS headers relays send with every response (07 §1.4). */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'Location, ETag, Accept-Ranges, Content-Length, Content-Range, Retry-After, WWW-Authenticate, Accept-Encoding, Ankh-Challenge',
};

/** An error as relays answer one (07 §1.6). */
const fail = (status: number, error: string, message: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error, message }), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json', ...headers },
  });

function definition(request: Request, url: URL, kinds: Kind[]): Response {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...CORS,
        'Access-Control-Allow-Methods': 'GET, POST, DELETE',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, Content-Encoding, Range, If-Range, If-None-Match',
        'Access-Control-Max-Age': '86400',
      },
    });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return fail(405, 'invalid', '/files/ takes GET, HEAD', { Allow: 'GET, HEAD' });
  }
  let cid: string;
  try {
    ({ cid } = readFileName(url.pathname.slice('/files/'.length)));
  } catch (err) {
    if (!(err instanceof AnkhError)) throw err;
    return fail(400, err.code, err.message);
  }
  if (url.search !== '') return fail(400, 'invalid', 'a file\'s URL has no query string');
  const kind = kinds.find((k) => k.id === cid);
  if (!kind) return fail(404, 'not-found', 'this site has no definition with this CID', { 'Cache-Control': 'no-cache' });
  const asked = (name: string) => request.headers.get(name) ?? undefined;
  const range = request.method === 'GET' ? { range: asked('range'), ifRange: asked('if-range') } : {};
  const { status, headers, start, end } = fileAnswer(cid, { size: kind.bytes.length, type: DEFINITION_TYPE }, { ...range, ifNoneMatch: asked('if-none-match') });
  if (status === 416) return fail(416, 'invalid', 'the file has no such range', headers);
  const body = request.method === 'HEAD' || status === 304 ? null : new Uint8Array(kind.bytes).subarray(start, end);
  return new Response(body, { status, headers: { ...CORS, ...headers } });
}

export default function relayDev(): AstroIntegration {
  return {
    name: 'ankh-relay-dev',
    hooks: {
      'astro:server:setup': ({ server }) => {
        server.middlewares.use(async (req, res, next) => {
          const url = new URL(req.originalUrl ?? req.url ?? '/', 'http://dev');
          if (!url.pathname.startsWith('/files/')) return next();
          try {
            // Through Vite, so it has the vectors as they are now.
            const { officialKinds } = await importNow<typeof import('./kinds')>(server, '/src/kinds.ts');
            const { REPO } = await importNow<typeof import('./paths')>(server, '/src/paths.ts');
            const headers = new Headers(Object.entries(req.headers).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])));
            const response = definition(new Request(url, { method: req.method, headers }), url, officialKinds(REPO));
            res.writeHead(response.status, Object.fromEntries(response.headers));
            if (response.body) Readable.fromWeb(response.body as never).pipe(res);
            else res.end();
          } catch (e) {
            next(e);
          }
        });
      },
    },
  };
}

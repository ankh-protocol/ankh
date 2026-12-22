// In dev, answers /kinds/ as relays do (05 §6.1), headers, errors and all, so
// clients can be tried against it. It sits in front of Astro, which would
// hide query strings and request headers from the static route. The built
// site is static files; whatever headers its host sends, the bytes at
// /kinds/<kind> hash to the kind.

import { Readable } from 'node:stream';
import type { AstroIntegration } from 'astro';
import type { Kind } from './kinds';

/** The CORS headers relays send with every response (05 §1.4). */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'Location, ETag, Retry-After, WWW-Authenticate',
};

/** An error as relays answer one (05 §1.6). */
const fail = (status: number, error: string, message: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error, message }), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json', ...headers },
  });

/** The site takes no definitions, so only GET and HEAD are answered. */
function definition(request: Request, url: URL, kinds: Kind[]): Response {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...CORS,
        'Access-Control-Allow-Methods': 'GET, POST, PUT',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, Content-Encoding, Last-Event-ID',
        'Access-Control-Max-Age': '86400',
      },
    });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return fail(405, 'invalid', 'this site serves definitions and takes none; give them to a relay', { Allow: 'GET, HEAD' });
  }
  const rest = url.pathname.slice('/kinds/'.length);
  // In the relay's order: paths under a kind, then a kind that isn't a CID,
  // then a query string, then a kind it doesn't have.
  if (rest.includes('/')) return fail(404, 'not-found', "this site serves only a kind's definition, at the kind");
  if (!/^b[a-z2-7]+$/.test(rest)) return fail(400, 'invalid', 'not a CID in the form 01 §2 allows');
  if (url.search !== '') return fail(400, 'invalid', '/kinds/ takes nothing in its URL but the kind');
  const kind = kinds.find((k) => k.id === rest);
  if (!kind) return fail(404, 'not-found', "this site doesn't have the kind", { 'Cache-Control': 'no-cache' });
  const etag = `"${rest}"`;
  const headers = {
    ...CORS,
    'Content-Type': 'application/json',
    'Cache-Control': 'public, max-age=29030400, immutable',
    ETag: etag,
  };
  const match = request.headers.get('if-none-match');
  if (match?.split(',').some((t) => t.trim().replace(/^W\//, '') === etag || t.trim() === '*')) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(request.method === 'HEAD' ? null : new Uint8Array(kind.bytes), {
    headers: { ...headers, 'Content-Length': String(kind.bytes.length) },
  });
}

export default function relayDev(): AstroIntegration {
  return {
    name: 'ankh-relay-dev',
    hooks: {
      'astro:server:setup': ({ server }) => {
        server.middlewares.use(async (req, res, next) => {
          const url = new URL(req.originalUrl ?? req.url ?? '/', 'http://dev');
          // Only what's under /kinds/: a mount at '/kinds/' would also take
          // /kinds.html, the index, since Connect matches /kinds followed by '.'.
          if (!url.pathname.startsWith('/kinds/')) return next();
          try {
            // Through Vite, so it reads the Markdown and vectors as they are now.
            const { officialKinds } = (await server.ssrLoadModule('/src/kinds.ts')) as typeof import('./kinds');
            const headers = new Headers(Object.entries(req.headers).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])));
            const response = definition(new Request(url, { method: req.method, headers }), url, officialKinds());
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

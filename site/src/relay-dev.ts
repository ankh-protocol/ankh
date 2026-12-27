// In dev, answers /kinds/<kind> as relays do (07 §4.1), headers, errors and all, so
// clients can be tried against it. It sits in front of Astro, which would
// hide query strings and request headers from the static route. The built
// site is static files; whatever headers its host sends, the bytes at
// /kinds/<kind> hash to the kind.

import { Readable } from 'node:stream';
import type { AstroIntegration } from 'astro';
import { isWellFormedCid } from '../../ref/src/codec.ts';
import type { Kind } from './kinds';
import { importNow } from './live.ts';

/** The CORS headers relays send with every response (07 §1.4). */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'Location, ETag, Retry-After, WWW-Authenticate, Accept-Encoding, Ankh-Challenge',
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
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, Content-Encoding',
        'Access-Control-Max-Age': '86400',
      },
    });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return fail(405, 'invalid', '/kinds/ takes GET, HEAD', { Allow: 'GET, HEAD' });
  }
  const rest = url.pathname.slice('/kinds/'.length);
  // In the relay's order: paths under a kind, then a kind that isn't a CID,
  // then a query string, then a kind it doesn't have.
  if (rest.includes('/')) return fail(404, 'not-found', "this site serves only a kind's definition, at the kind");
  if (!isWellFormedCid(rest)) return fail(400, 'invalid', 'not a CID in the form 05 §2 allows');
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
          // Only what's under /kinds/, and not the site's own pages there.
          if (!url.pathname.startsWith('/kinds/')) return next();
          try {
            // Through Vite, so it has the pages, Markdown and vectors as they are now.
            const { pages } = await importNow<typeof import('./site')>(server, '/src/site.ts');
            if (pages.some((p) => p.path === url.pathname || p.path === `${url.pathname}/`)) return next();
            const { officialKinds } = await importNow<typeof import('./kinds')>(server, '/src/kinds.ts');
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

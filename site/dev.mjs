// Serves site/dist, rebuilds it when the Markdown or the site's own files
// change, and reloads open pages when a build finishes.
//
//   cd site && npm ci && npm run dev        # http://localhost:8642
//   PORT=9000 npm run dev

import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { watch } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const dist = join(here, 'dist');
const port = Number(process.env.PORT ?? 8642);
const host = process.env.HOST ?? '127.0.0.1';

/** What to watch: directories of Markdown, and the files the build reads besides. */
const WATCH = [
  { dir: join(root, 'spec'), recursive: true },
  { dir: join(root, 'docs'), recursive: true },
  { dir: join(root, 'ref', 'vectors'), also: ['kinds.json'] },
  { dir: root, only: ['README.md'] },
  { dir: here, only: ['build.mjs', 'style.css', 'site.js'] },
];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

/** Added to every page: reload when a build finishes. */
const RELOAD = `<script>new EventSource('/__reload').addEventListener('reload', () => location.reload());</script>`;

/** Pages open in a browser, waiting to be told to reload. */
const clients = new Set();

let building = false;
let again = false;

/** Run build.mjs in a process of its own, so every build reads the files afresh. */
function build() {
  if (building) {
    again = true;
    return;
  }
  building = true;
  const started = Date.now();
  const child = spawn(process.execPath, [join(here, 'build.mjs')], { cwd: here, stdio: 'inherit' });
  child.on('exit', (code) => {
    building = false;
    console.log(code === 0 ? `  in ${Date.now() - started} ms` : `  build failed (exit ${code})`);
    if (again) {
      again = false;
      build();
      return;
    }
    for (const res of clients) res.write('event: reload\ndata: {}\n\n');
  });
}

let timer;
function changed(file) {
  console.log(`changed: ${relative(root, file)}`);
  clearTimeout(timer);
  timer = setTimeout(build, 50);
}

for (const w of WATCH) {
  watch(w.dir, { recursive: w.recursive ?? false }, (_, name) => {
    if (!name) return;
    const file = join(w.dir, name.toString());
    const wanted = w.only ? w.only.includes(name.toString()) : extname(file) === '.md' || w.also?.includes(name.toString());
    if (!wanted) return;
    changed(file);
  });
}

/** The CORS headers relays send with every response (05 §1.4). */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'Location, ETag, Retry-After, WWW-Authenticate',
};

/** An error as relays answer one (05 §1.6). */
function fail(res, status, code, message, headers = {}) {
  res
    .writeHead(status, { ...CORS, 'Content-Type': 'application/json', ...headers })
    .end(JSON.stringify({ error: code, message }));
}

/**
 * GET /kinds/<kind>, as relays serve a definition (05 §6.1): the bytes the
 * build wrote, as JSON, immutable, with the kind as the ETag. The site takes
 * no definitions, so PUT is refused.
 */
async function definition(req, res, rest) {
  if (req.method === 'OPTIONS') {
    res
      .writeHead(204, {
        ...CORS,
        'Access-Control-Allow-Methods': 'GET, POST, PUT',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, Content-Encoding, Last-Event-ID',
        'Access-Control-Max-Age': '86400',
      })
      .end();
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    fail(res, 405, 'invalid', 'this site serves definitions and takes none; give them to a relay', { Allow: 'GET, HEAD' });
    return;
  }
  // In the relay's order: paths under a kind, then a kind that isn't a CID,
  // then a query string, then a kind it doesn't have.
  if (rest.includes('/')) {
    fail(res, 404, 'not-found', 'this site serves only a kind\'s definition, at the kind');
    return;
  }
  if (!/^b[a-z2-7]+$/.test(rest)) {
    fail(res, 400, 'invalid', 'not a CID in the form 01 §2 allows');
    return;
  }
  if (new URL(req.url ?? '/', 'http://dev').search !== '') {
    fail(res, 400, 'invalid', '/kinds/ takes nothing in its URL but the kind');
    return;
  }
  let body;
  try {
    body = await readFile(join(dist, 'kinds', rest));
  } catch {
    fail(res, 404, 'not-found', 'this site doesn\'t have the kind', { 'Cache-Control': 'no-cache' });
    return;
  }
  const etag = `"${rest}"`;
  const headers = {
    ...CORS,
    'Content-Type': 'application/json',
    'Cache-Control': 'public, max-age=29030400, immutable',
    ETag: etag,
  };
  const match = req.headers['if-none-match'];
  if (match && match.split(',').some((t) => t.trim().replace(/^W\//, '') === etag || t.trim() === '*')) {
    res.writeHead(304, headers).end();
    return;
  }
  res.writeHead(200, { ...headers, 'Content-Length': body.length }).end(req.method === 'HEAD' ? undefined : body);
}

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://dev').pathname);
  if (path === '/__reload') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    res.write(': waiting for builds\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (path.startsWith('/kinds/')) {
    await definition(req, res, path.slice('/kinds/'.length));
    return;
  }
  const file = normalize(join(dist, path.endsWith('/') ? path + 'index.html' : path));
  if (!file.startsWith(dist)) {
    res.writeHead(403).end();
    return;
  }
  try {
    let body = await readFile(file);
    const type = TYPES[extname(file)] ?? 'application/octet-stream';
    if (extname(file) === '.html') body = Buffer.from(body.toString('utf8').replace('</body>', `${RELOAD}</body>`));
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end(`no ${path} in site/dist\n`);
  }
});

build();
server.listen(port, host, () => console.log(`serving site/dist at http://${host === '127.0.0.1' ? 'localhost' : host}:${port}, rebuilding on changes`));

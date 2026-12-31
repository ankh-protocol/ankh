#!/usr/bin/env node
// The demo: its page, and a relay with live channels, whose records are in
// memory, unless it's told of another. Browsers run the same TypeScript as Node, with its types taken out.

import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createServer as createProbe } from 'node:net';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { extname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { relayUrlFrom } from '../../ref/src/address.ts';
import { createRelay } from '../../relay/src/server.ts';
import { serveTransport } from '../src/webtransport.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** What a browser may have. */
const SERVED = ['ref/src/', 'ref/node_modules/@noble/', 'ref/node_modules/@scure/', 'ref/node_modules/canonicalize/', 'live/src/', 'live/demo/'];
const TYPES: Record<string, string> = { '.ts': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml' };

/** Its imports of packages by where they are here, as an import map would, but that workers have none. */
function withPaths(code: string, file: string): string {
  const { resolve } = createRequire(file);
  return code.replace(/^((?:import|(?:import|export)\b[^;'"=]*?\bfrom)\s*['"])([^'"./][^'"]*)(?=['"])/gm, (_, start: string, name: string) => `${start}/${relative(ROOT, resolve(name))}`);
}

const freePort = (host: string) =>
  new Promise<number>((resolve) => {
    const s = createProbe().listen(0, host, () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

/** The demo's own relay, and WebTransport for it. */
async function startRelay({ relayPort, host, relayUrl, transportUrl }: { relayPort: number; host: string; relayUrl?: string; transportUrl?: string }) {
  const at = relayPort || (await freePort(host));
  const relay = createRelay({
    host,
    port: at,
    url: relayUrl ?? `http://127.0.0.1:${at}`,
    database: ':memory:',
    name: 'Live channels',
    description: 'A relay to try live channels with. It forgets everything when it stops.',
    publish: [{ where: {} }],
    auth: { work: { hashwx: 0 } },
    live: {},
  });
  await relay.listen();
  // The same port as the relay's, but of UDP. Where the relay is reached at another URL, it's only there if it's said where.
  const transport = relayUrl !== undefined && transportUrl === undefined ? undefined : await serveTransport(relay.live!, { port: at, host, url: transportUrl });
  return {
    url: relay.config.url,
    close: async () => {
      transport?.close();
      await relay.close();
    },
  };
}

/** `useRelay` is the URL of a relay to use, in place of one of its own. */
export async function startDemo({ port = 8790, relayPort = 8791, host = '127.0.0.1', relayUrl = undefined as string | undefined, transportUrl = undefined as string | undefined, useRelay = undefined as string | undefined } = {}) {
  const relay = useRelay === undefined ? await startRelay({ relayPort, host, relayUrl, transportUrl }) : { url: relayUrlFrom(useRelay), close: async () => {} };

  const server = createServer((req, res) => {
    void (async () => {
      const path = decodeURIComponent(new URL(req.url ?? '/', 'http://page').pathname);
      const file = path === '/' ? 'live/demo/index.html' : normalize(path).replace(/^\/+/, '');
      const type = TYPES[extname(file)];
      if (!type || !SERVED.some((dir) => file.startsWith(dir))) throw new Error('not here');
      let body = await readFile(join(ROOT, file), 'utf8');
      if (file.endsWith('.ts')) body = stripTypeScriptTypes(body);
      if (/\.[tj]s$/.test(file)) body = withPaths(body, join(ROOT, file));
      if (path === '/') body = body.replace('%RELAY%', relay.url);
      res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-cache' });
      res.end(body);
    })().catch(() => {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
    });
  });
  await new Promise<void>((resolve) => server.listen(port, host, resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    relay,
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await relay.close();
    },
  };
}

if (import.meta.main) {
  const flag = (name: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const number = (name: string) => (flag(name) === undefined ? undefined : Number(flag(name)));
  const demo = await startDemo({ port: number('port'), relayPort: number('relay-port'), host: flag('host'), relayUrl: flag('relay-url'), transportUrl: flag('transport-url'), useRelay: flag('relay') });
  console.log(`Star duel: ${demo.url} (relay: ${demo.relay.url})`);
}

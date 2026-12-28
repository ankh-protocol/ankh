// 15: a file server's HTTP API: files (files.ts), the key records it checks tokens by, and what it says of itself.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AnkhError, checkToken, errorFrom, isObject, KEY_KIND, publishResponse, ServiceKeys, type BoundRequest, type RelayInfo } from '../../ref/src/index.ts';
import { descriptions } from '../../ref/src/described.ts';
import { answer, CORS, createFiles, cutOff, FILES_DEFAULTS, isFilesPath, needsToken, readJson, Refusal, SILENT_MS, type FilesConfig } from './files.ts';
import type { FileStore } from './store.ts';

export interface Config extends FilesConfig {
  /** The server's base URL, which tokens name. */
  url: string;
  host: string;
  port: number;
  name: string;
  description: string;
  operator?: string;
  contact?: string;
  terms?: string;
}

export const DEFAULTS: Config = {
  ...FILES_DEFAULTS,
  url: 'http://127.0.0.1:8789',
  host: '127.0.0.1',
  port: 8789,
  dir: 'data',
  name: 'Ankh file server',
  description: 'The Ankh reference file server.',
};

const PREFLIGHT = {
  ...CORS,
  'Access-Control-Allow-Methods': 'GET, HEAD, PUT, POST, DELETE',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Content-Encoding, Range, If-Range, If-None-Match',
  'Access-Control-Max-Age': '86400',
};

export interface FileServer {
  readonly config: Config;
  readonly store: FileStore;
  readonly server: Server;
  address(): AddressInfo;
  listen(): Promise<void>;
  close(): Promise<void>;
}

/** A file server with this configuration. `listen` starts it. */
export function createFileServer(config: Partial<Config> = {}, now: () => number = () => Date.now()): FileServer {
  const c: Config = { ...DEFAULTS, ...config };
  const base = new URL(c.url).pathname.replace(/\/$/, '');
  /** What it says of its answers (07 §1.7). */
  const described = descriptions(c.url, { files: true });
  const files = createFiles(c, { url: c.url, now, authorOf, link: described.link });
  const { store } = files;
  const info: RelayInfo = {
    name: c.name,
    description: c.description,
    ...(c.operator ? { operator: c.operator } : {}),
    ...(c.contact ? { contact: c.contact } : {}),
    ...(c.terms ? { terms: c.terms } : {}),
    // It isn't a relay, and takes only what it checks tokens by.
    publish: [{ where: { kind: KEY_KIND }, ...(c.identities ? { restricted: true } : {}) }],
    files: files.info,
  };
  const keys = new ServiceKeys(now);
  for (const r of store.keyRequests()) keys.receive(r);

  /** Who a request is by, which needs a token for the operation (15 §8), and what the token is bound to. */
  function authorOf(req: IncomingMessage, operation: string): { author: string; bound?: BoundRequest } {
    const target = (req.url ?? '').slice(base.length);
    const r = checkToken(req.headers.authorization, { url: c.url, now: now(), request: { method: req.method ?? '', target }, operation, keyRecords: keys.keyRecords });
    if (!r) throw needsToken(c.url, 'this takes a token');
    if (!r.ok) {
      if (r.code === 'restricted') throw new Refusal('restricted', r.message);
      throw r.code === 'auth-required' ? needsToken(c.url, r.message) : needsToken(c.url, r.message, r.code, r.code === 'key-missing' ? r.key : undefined);
    }
    return { author: r.author, bound: r.request };
  }

  /** `POST /records`: a key record (09 §3.1). */
  async function sendKey(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readJson(req, c.url);
    const record = isObject(body) && isObject(body.record) ? body.record : {};
    if (record.kind === KEY_KIND && typeof record.author === 'string') files.letIn(record.author);
    const { id, result } = keys.receive(body);
    // An older version than the one it has isn't kept.
    if (result.ok && !('duplicate' in result && result.duplicate) && !('current' in result && result.current)) store.saveKey(String(record.author), String(record.slot), body);
    const r = publishResponse(id, result);
    answer(res, r.status, r.body, described.link(r.status >= 400 ? 'error' : 'published'));
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, PREFLIGHT);
      res.end();
      return;
    }
    const target = (req.url ?? '/').startsWith(base) ? (req.url ?? '/').slice(base.length) : '';
    const path = target.split('?')[0]!;
    if (isFilesPath(path)) return files.handle(req, res, target);
    const methods: Record<string, string[]> = { '/info': ['GET', 'HEAD'], '/records': ['POST'] };
    const description = described.at(path);
    const allowed = description ? ['GET', 'HEAD'] : Object.hasOwn(methods, path) ? methods[path]! : undefined;
    if (!allowed) throw new Refusal('invalid', 'no such endpoint', { status: 404 });
    if (!allowed.includes(req.method ?? '')) throw new Refusal('invalid', `this takes ${allowed.join(', ')}`, { status: 405, headers: { Allow: allowed.join(', ') } });
    if (description) return answer(res, 200, description.body, { 'Content-Type': description.type, 'Cache-Control': 'public, max-age=300' });
    if (path === '/info') return answer(res, 200, info, { ...described.link('info'), 'Cache-Control': 'public, max-age=300' });
    return sendKey(req, res);
  }

  const server = createServer({ requestTimeout: 0 }, (req, res) => {
    handle(req, res).catch((err: unknown) => {
      if (res.headersSent || res.destroyed) return void res.destroy();
      const headers = { ...described.link('error'), ...cutOff(req) };
      if (err instanceof Refusal) return answer(res, err.status, err.body, { ...headers, ...err.headers });
      if (err instanceof AnkhError) {
        const r = errorFrom(err);
        return answer(res, r.status, r.body, headers);
      }
      console.error(err);
      answer(res, 500, { error: 'error', message: 'the server failed' }, headers);
    });
  });
  server.timeout = SILENT_MS;

  return {
    config: c,
    store,
    server,
    address: () => server.address() as AddressInfo,
    listen: () => new Promise((resolve) => server.listen(c.port, c.host, () => resolve())),
    close: async () => {
      await files.stop();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      store.close();
    },
  };
}

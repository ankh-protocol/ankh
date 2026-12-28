#!/usr/bin/env node
// Run a file server: node src/main.ts [files.json]
// Drop a file, and never take it again: node src/main.ts [files.json] --block <cid> (see README.md)

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { checkFileCid } from '../../ref/src/index.ts';
import { createFileServer, DEFAULTS, type Config } from './server.ts';
import { FileStore } from './store.ts';

const args = process.argv.slice(2);
const at = args.indexOf('--block');
const block = at < 0 ? undefined : args.splice(at, 2)[1];
const [path] = args;
const file = path === undefined ? {} : (JSON.parse(readFileSync(path, 'utf8')) as Partial<Config>);
const c: Config = { ...DEFAULTS, ...file };
c.url = (file.url ?? `http://${c.host}:${c.port}`).replace(/\/+$/, '');
if (path !== undefined) c.dir = resolve(dirname(path), c.dir);

if (at >= 0) {
  checkFileCid(block);
  const store = new FileStore(c.dir);
  store.block(block);
  store.close();
  console.log(`ankh-files: ${block} is blocked`);
} else {
  const server = createFileServer(c);
  await server.listen();
  const { address, port } = server.address();
  console.log(`ankh-files: ${c.url} (listening on ${address}:${port}, files in ${c.dir})`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void server.close().then(() => process.exit(0)));
}

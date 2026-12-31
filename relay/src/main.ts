#!/usr/bin/env node
// Drop a file, and never take it again: the same with --block <cid> (see README.md)
// Run a relay: node src/main.ts [--config relay.json] [--port 8787] [--host 127.0.0.1] [--url https://relay.example.com] [--path /ankh] [--database relay.db]

import { atRelay, checkFileCid } from '../../ref/src/index.ts';
import { FileStore } from './file-store.ts';
import { filesOf, loadConfig } from './config.ts';
import { createRelay } from './server.ts';

const config = loadConfig();
const at = process.argv.indexOf('--block');
if (at >= 0) {
  const cid = process.argv[at + 1];
  checkFileCid(cid);
  const files = filesOf(config);
  if (!files) throw new Error('this relay stores no files');
  const store = new FileStore(files.dir);
  store.block(cid);
  store.close();
  console.log(`ankh-relay: ${cid} is blocked`);
  process.exit(0);
}
const relay = createRelay(config);
await relay.listen();
const { address, port } = relay.address();
console.log(`ankh-relay: ${atRelay(relay.config.url, relay.config.path)} (listening on ${address}:${port}, records in ${relay.config.database}, ${relay.files ? `files in ${filesOf(config)!.dir}` : 'no files'})`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void relay.close().then(() => process.exit(0));
  });
}

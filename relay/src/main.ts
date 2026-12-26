#!/usr/bin/env node
// Run a relay: node src/main.ts [--config relay.json] [--port 8787] [--host 127.0.0.1] [--url https://relay.example.com] [--database relay.db]

import { loadConfig } from './config.ts';
import { createRelay } from './server.ts';

const relay = createRelay(loadConfig());
await relay.listen();
const { address, port } = relay.address();
console.log(`ankh-relay: ${relay.config.url} (listening on ${address}:${port}, records in ${relay.config.database})`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void relay.close().then(() => process.exit(0));
  });
}

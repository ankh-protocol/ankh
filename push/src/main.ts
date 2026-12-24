#!/usr/bin/env node
// Run a gateway: node src/main.ts gateway.json (see README.md)

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createGateway } from './gateway.ts';
import { apns, fcm, type ApnsConfig, type FcmConfig, type Platform } from './platforms.ts';

interface File {
  url: string;
  host?: string;
  port?: number;
  secret?: string;
  /** Each app is a platform of its own: `keyFile` has the .p8. */
  apns?: Record<string, Omit<ApnsConfig, 'key'> & { keyFile: string }>;
  /** `accountFile` has the service account's JSON. */
  fcm?: Record<string, Omit<FcmConfig, 'account'> & { accountFile: string }>;
}

const path = process.argv[2];
if (!path) {
  console.error('usage: node src/main.ts gateway.json');
  process.exit(1);
}
const c = JSON.parse(readFileSync(path, 'utf8')) as File;
const file = (name: string) => readFileSync(resolve(dirname(path), name), 'utf8');
const secret = process.env.ANKH_PUSH_SECRET ?? c.secret;
if (!secret) throw new Error('set secret, or ANKH_PUSH_SECRET');

const platforms: Record<string, Platform> = {};
const add = (name: string, p: Platform) => {
  if (name in platforms) throw new Error(`two platforms are named ${name}`);
  platforms[name] = p;
};
for (const [name, { keyFile, ...o }] of Object.entries(c.apns ?? {})) add(name, apns({ ...o, key: file(keyFile) }));
for (const [name, { accountFile, ...o }] of Object.entries(c.fcm ?? {})) add(name, fcm({ ...o, account: JSON.parse(file(accountFile)) }));

const server = createGateway({ url: c.url.replace(/\/+$/, ''), secret, platforms });
server.listen(c.port ?? 8788, c.host ?? '127.0.0.1', () => console.log(`ankh-push: ${c.url}, for ${Object.keys(platforms).join(', ')}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => server.close(() => process.exit(0)));

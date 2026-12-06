import { mkdirSync, writeFileSync } from 'node:fs';
import { buildVectors } from './build-vectors.ts';

const dir = new URL('../vectors/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const [name, data] of Object.entries(buildVectors())) {
  writeFileSync(new URL(name, dir), JSON.stringify(data, null, 2) + '\n');
  console.log(`wrote vectors/${name}`);
}

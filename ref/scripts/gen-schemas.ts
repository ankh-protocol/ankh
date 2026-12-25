import { mkdirSync, writeFileSync } from 'node:fs';
import { buildSchemas } from './build-schemas.ts';

const dir = new URL('../schemas/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const [name, data] of Object.entries(buildSchemas())) {
  writeFileSync(new URL(name, dir), JSON.stringify(data, null, 2) + '\n');
  console.log(`wrote schemas/${name}`);
}

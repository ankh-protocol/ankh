import { writeFileSync } from 'node:fs';
import { buildPicture } from './build-picture.ts';

for (const [name, text] of Object.entries(buildPicture())) writeFileSync(new URL(`../picture/${name}`, import.meta.url), text);

// Makes what the npm package has: dist/, as Node runs no TypeScript from node_modules, and the license.

import { execFileSync } from 'node:child_process';
import { copyFileSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
rmSync('dist', { recursive: true, force: true });
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.build.json'], { stdio: 'inherit' });
// The compiler leaves the names of the sources in declarations.
for (const f of readdirSync('dist').filter((f) => f.endsWith('.d.ts'))) {
  writeFileSync(`dist/${f}`, readFileSync(`dist/${f}`, 'utf8').replace(/((?:from |import\()['"]\.[^'"]*)\.ts(?=['"])/g, '$1.js'));
}
copyFileSync('../LICENSE', 'LICENSE');

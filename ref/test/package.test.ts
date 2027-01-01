// The npm package, as an app gets it: packed, unpacked, and used by its name.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const REF = fileURLToPath(new URL('..', import.meta.url));
const app = mkdtempSync(join(tmpdir(), 'ankh-package-'));
after(() => rmSync(app, { recursive: true, force: true }));
const run = (command: string, ...args: string[]) => execFileSync(command, args, { cwd: app, encoding: 'utf8' });

// What it's made by and from, which scripts/test.ts reads here.
for (const f of ['../scripts/build.ts', '../tsconfig.build.json', '../tsconfig.json', '../../LICENSE']) readFileSync(new URL(f, import.meta.url));
const sources = readdirSync(new URL('../src/', import.meta.url)).filter((f) => f.endsWith('.ts') && f !== 'described.ts');
const { name, dependencies } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { name: string; dependencies: Record<string, string> };

const [packed] = JSON.parse(execFileSync('npm', ['pack', '--json', '--silent', '--pack-destination', app], { cwd: REF, encoding: 'utf8' }).replace(/^[^[]*/, '')) as [{ filename: string }];
const installed = join(app, 'node_modules', name);
mkdirSync(installed, { recursive: true });
run('tar', '-xzf', packed.filename, '-C', installed, '--strip-components=1');
// Only what it says it depends on, and what those do.
for (const d of new Set(Object.keys(dependencies).map((d) => d.split('/')[0]!))) symlinkSync(join(REF, 'node_modules', d), join(app, 'node_modules', d));
writeFileSync(join(app, 'package.json'), '{ "type": "module" }');

test('it has each module, with types, and none needs Node', () => {
  const files = readdirSync(join(installed, 'dist')).sort();
  assert.deepEqual(files, sources.flatMap((f) => [f.replace(/ts$/, 'd.ts'), f.replace(/ts$/, 'js')]).sort());
  assert.deepEqual(readdirSync(installed).sort(), ['LICENSE', 'README.md', 'dist', 'package.json']);
  for (const f of files) assert.doesNotMatch(readFileSync(join(installed, 'dist', f), 'utf8'), /(?:from|import) ?\(?["']node:|["']\.[^"'\n]*\.ts["'];|types="node"/, f);
  writeFileSync(join(app, 'all.js'), sources.map((f) => `import '${name}/${f.slice(0, -3)}';`).join('\n'));
  run(process.execPath, 'all.js');
});

test('what makes an identity in its README has no type errors in an app, and runs', () => {
  const example = /```ts\n([\s\S]*?)```/.exec(readFileSync(new URL('../README.md', import.meta.url), 'utf8').split('## Make an identity')[1]!)![1]!;
  writeFileSync(join(app, 'example.ts'), `${example}\nconsole.log(valid, secretCode);\n`);
  const options = { target: 'es2024', lib: ['es2024', 'dom', 'dom.iterable'], module: 'esnext', moduleResolution: 'bundler', strict: true, noEmit: true, types: [] };
  writeFileSync(join(app, 'tsconfig.json'), JSON.stringify({ compilerOptions: options, files: ['example.ts'] }));
  try {
    run(process.execPath, join(REF, 'node_modules/typescript/bin/tsc'), '-p', '.');
  } catch (e) {
    assert.fail((e as { stdout: string }).stdout);
  }
  assert.match(run(process.execPath, 'example.ts'), /^true ankh-secret:[\w-]{36}\n$/);
});

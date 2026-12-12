// Mesh2Play — developed by Serot.Dev — MIT License
// Installs the packed packages (exactly what npm would publish) into a fresh
// project, type-checks a small app in strict mode, runs it, and bundles the
// client packages for the browser. Catches missing files, broken exports,
// wrong types and Node built-ins (or their types) leaking into browser code.
// Run after `npm run build`: node scripts/check-packages.mjs
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'm2p-consumer-'));
const run = (cmd, args, cwd = dir) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });

const tgz = join(dir, 'tgz');
mkdirSync(tgz);
for (const p of readdirSync(join(root, 'packages'))) run('npm', ['pack', '--pack-destination', tgz], join(root, 'packages', p));
writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }));
run('npm', ['install', '--no-audit', '--no-fund', ...readdirSync(tgz).map((f) => join(tgz, f)), 'typescript@5', '@types/node']);
for (const f of ['app.ts', 'browser.ts', 'tsconfig.json', 'tsconfig.browser.json']) cpSync(join(root, 'scripts/consumer', f), join(dir, f));

run('npx', ['tsc', '-p', '.']);
// A browser game type-checks every package it imports without @types/node (it used to need it).
try {
  run('npx', ['tsc', '-p', 'tsconfig.browser.json']);
} catch (e) {
  console.error(e.stdout || e.message);
  throw new Error('the browser app does not type-check without @types/node', { cause: e });
}
console.log('browser app: type-checks with the DOM lib only (no @types/node)');
console.log('node app:', run('node', ['out/app.js']).trim());

const esbuild = await import(join(root, 'node_modules/esbuild/lib/main.js'));
const r = await (esbuild.default ?? esbuild).build({ entryPoints: [join(dir, 'browser.ts')], bundle: true, platform: 'browser', format: 'esm', outfile: join(dir, 'out/browser.js'), minify: true, metafile: true, logLevel: 'silent' });
console.log(`browser bundle: ${(Object.values(r.metafile.outputs)[0].bytes / 1024).toFixed(0)} KiB, no Node built-ins`);

// Mesh2Play — developed by Serot.Dev — MIT License
// Installs the packed packages (exactly what npm would publish) into a fresh
// project, type-checks a small app in strict mode, runs it, and bundles the
// client packages for the browser. Catches missing files, broken exports,
// wrong types and Node built-ins (or their types) leaking into browser code.
// Run after `npm run build`: node scripts/check-packages.mjs
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The most the smallest game may weigh, in bytes. */
const MAX_GAME = 340 * 1024;
/** One small thing of each package: whoever uses only that must not carry the rest. */
const LIGHT = { '@mesh2play/core': 'VERSION', '@mesh2play/proof': 'latencyWeight', '@mesh2play/hub': 'ROOM_RULES', '@mesh2play/weave': 'proximityVolume', '@mesh2play/verified': 'committeeSize', '@mesh2play/game': 'opposite', mesh2play: 'needsUpdate' };
/** …the most it may weigh, in bytes. */
const MAX_LIGHT = 4 * 1024;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'm2p-consumer-'));
const run = (cmd, args, cwd = dir) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });

const tgz = join(dir, 'tgz');
mkdirSync(tgz);
for (const p of readdirSync(join(root, 'packages'))) run('npm', ['pack', '--pack-destination', tgz], join(root, 'packages', p));
writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }));
run('npm', ['install', '--no-audit', '--no-fund', ...readdirSync(tgz).map((f) => join(tgz, f)), 'typescript@5', '@types/node', 'i18next']);
for (const f of ['app.ts', 'browser.ts', 'game.ts', 'tsconfig.json', 'tsconfig.browser.json']) cpSync(join(root, 'scripts/consumer', f), join(dir, f));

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

// What the players of a game download: the library without the hub's own code (its server, its staff
// page and its validation went in every game once, and were two thirds of it).
const small = await (esbuild.default ?? esbuild).build({ entryPoints: [join(dir, 'game.ts')], bundle: true, platform: 'browser', format: 'esm', write: false, minify: true, metafile: true, logLevel: 'silent' });
const bytes = small.outputFiles[0].contents.length, from = Object.keys(small.metafile.inputs).filter((f) => /node_modules\/zod\/|hub\/dist\/server/.test(f));
const kept = Object.entries(Object.values(small.metafile.outputs)[0].inputs).filter(([f, x]) => from.includes(f) && x.bytesInOutput > 0).map(([f]) => f);
console.log(`a small game: ${(bytes / 1024).toFixed(0)} KiB (${(gzipSync(small.outputFiles[0].contents).length / 1024).toFixed(0)} KiB compressed)`);
for (const [name, thing] of Object.entries(LIGHT)) {
  const one = await (esbuild.default ?? esbuild).build({ stdin: { contents: `import { ${thing} } from '${name}'; globalThis.x = ${thing};`, resolveDir: dir }, bundle: true, platform: 'browser', format: 'esm', write: false, minify: true, logLevel: 'silent' });
  const n = one.outputFiles[0].contents.length;
  if (n > MAX_LIGHT) throw new Error(`${name}: \`${thing}\` alone brings ${(n / 1024).toFixed(0)} KiB: something at the top of a file cannot be left out (mark it /* @__PURE__ */)`);
}
console.log(`${Object.keys(LIGHT).length} packages: a game carries only what it uses`);
if (kept.length) throw new Error(`a game downloads code of the server: ${kept.join(', ')}`);
if (bytes > MAX_GAME) throw new Error(`a small game is over ${MAX_GAME / 1024} KiB: something its players do not need went in`);

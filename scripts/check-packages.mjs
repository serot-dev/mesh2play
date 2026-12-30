// Mesh2Play — developed by Serot.Dev — MIT License
// Installs the packed packages (exactly what npm would publish) into a fresh
// project, type-checks a small app in strict mode, runs it, and bundles the
// client packages for the browser. Catches missing files, broken exports,
// wrong types and Node built-ins (or their types) leaking into browser code. And Platform Race as people
// download it, with these packages.
// Run after `npm run build`: node scripts/check-packages.mjs
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The most the smallest game may weigh, in bytes. */
const MAX_GAME = 340 * 1024;
/** One small thing of each package: whoever uses only that must not carry the rest. */
const LIGHT = { '@mesh2play/core': 'VERSION', '@mesh2play/proof': 'latencyWeight', '@mesh2play/hub': 'ROOM_RULES', '@mesh2play/weave': 'proximityVolume', '@mesh2play/verified': 'committeeSize', mesh2play: 'needsUpdate' };
/** …the most it may weigh, in bytes. */
const MAX_LIGHT = 4 * 1024;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'm2p-consumer-'));
/** Runs one step; if it fails, says which one and shows the end of what it wrote. */
const run = (cmd, args, cwd = dir) => {
  try {
    return execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  } catch (e) {
    console.error(`${`${e.stdout ?? ''}${e.stderr ?? ''}`.slice(-4000)}\n${cmd} ${args.slice(0, 3).join(' ')}: failed (${e.status ?? e.signal ?? e.code})`);
    process.exit(1);
  }
};

/** The packages that go to npm: the private ones are for this repository. */
const published = readdirSync(join(root, 'packages')).filter((p) => !JSON.parse(readFileSync(join(root, 'packages', p, 'package.json'), 'utf8')).private);

// npm 12 publishes a package without its commands if their paths begin with `./`, and only warns.
for (const p of published) {
  const { name, bin = {} } = JSON.parse(readFileSync(join(root, 'packages', p, 'package.json'), 'utf8'));
  for (const [command, file] of Object.entries(bin)) if (file.startsWith('./') || !existsSync(join(root, 'packages', p, file))) throw new Error(`${name}: npm would drop its command \`${command}\` (${file})`);
}

const tgz = join(dir, 'tgz');
mkdirSync(tgz);
for (const p of published) run('npm', ['pack', '--pack-destination', tgz], join(root, 'packages', p));
writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }));
run('npm', ['install', '--no-audit', '--no-fund', ...readdirSync(tgz).map((f) => join(tgz, f)), 'typescript@5', '@types/node', 'i18next']);
for (const f of ['app.ts', 'browser.ts', 'game.ts', 'tsconfig.json', 'tsconfig.browser.json']) cpSync(join(root, 'scripts/consumer', f), join(dir, f));

run('npx', ['tsc', '-p', '.']);
// A browser game type-checks every package it imports without @types/node (it used to need it).
run('npx', ['tsc', '-p', 'tsconfig.browser.json']);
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

// Platform Race as people download it: unzipped on its own, with these packages in place of npm's, it
// passes its tests and builds.
run('node', [join(root, 'scripts/game-zip.mjs'), join(dir, 'game.zip')]);
run('unzip', ['-q', 'game.zip']);
const game = join(dir, 'platform-race'), pkg = JSON.parse(readFileSync(join(game, 'package.json'), 'utf8'));
const packed = Object.fromEntries(readdirSync(tgz).map((f) => [/^(mesh2play)-(?!\d)/.test(f) ? f.replace(/^mesh2play-(.*)-\d.*$/, '@mesh2play/$1') : 'mesh2play', `file:${join(tgz, f)}`]));
for (const name of Object.keys(pkg.dependencies)) if (!packed[name]) throw new Error(`Platform Race: ${name} is not one of the packages`);
writeFileSync(join(game, 'package.json'), JSON.stringify({ ...pkg, dependencies: Object.fromEntries(Object.keys(pkg.dependencies).map((n) => [n, packed[n]])), overrides: packed }));
// (Its tools need a newer Node than the packages: with an older one npm cannot even install them.)
const [need, have] = [pkg.engines.node, process.versions.node].map((v) => /(\d+)\.(\d+)/.exec(v).slice(1).map(Number));
if (have[0] < need[0] || (have[0] === need[0] && have[1] < need[1])) {
  console.log(`Platform Race: not checked here, it needs Node ${pkg.engines.node} and this is ${process.versions.node}`);
} else {
  run('npm', ['install', '--no-audit', '--no-fund'], game);
  run('npm', ['test'], game);
  run('npm', ['run', 'build'], game);
  if (!readdirSync(join(game, 'dist')).includes('index.html')) throw new Error('Platform Race: nothing built');
  console.log('Platform Race, unzipped on its own: installs, passes its tests and builds');
}

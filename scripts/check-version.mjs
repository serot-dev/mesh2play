// Mesh2Play — developed by Serot.Dev — MIT License
// One release number everywhere: the root package.json, every package and its @mesh2play
// dependencies, the complete projects and the packages they use, VERSION in @mesh2play/core, App::VERSION in the PHP hub, the Rust crate, the C#
// bindings, the READMEs and the newest CHANGELOG entry. Run by `npm run docs:check`.
import { readFileSync, readdirSync } from 'node:fs';
import { URL } from 'node:url';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const want = JSON.parse(read('package.json')).version;
const found = [];
const expect = (where, got) => {
  if (got !== want) found.push(`${where}: ${got ?? 'missing'} (want ${want})`);
};

for (const dir of readdirSync(new URL('packages/', root))) {
  const p = JSON.parse(read(`packages/${dir}/package.json`));
  expect(`packages/${dir}/package.json`, p.version);
  for (const [name, range] of Object.entries({ ...p.dependencies, ...p.devDependencies, ...p.peerDependencies })) {
    if (name.startsWith('@mesh2play/') || name === 'mesh2play') expect(`packages/${dir} → ${name}`, range);
  }
}
// The complete projects (projects/<name>): their version, and the npm packages they use when downloaded.
for (const dir of readdirSync(new URL('projects/', root))) {
  const p = JSON.parse(read(`projects/${dir}/package.json`));
  expect(`projects/${dir}/package.json`, p.version);
  for (const [name, range] of Object.entries(p.dependencies ?? {})) {
    if (name.startsWith('@mesh2play/') || name === 'mesh2play') expect(`projects/${dir} → ${name}`, range.replace(/^\^/, ''));
  }
}
expect('packages/core/src/version.ts', /VERSION = '([^']+)'/.exec(read('packages/core/src/version.ts'))?.[1]);
expect('hub-php/src/App.php', /const VERSION = '([^']+)'/.exec(read('hub-php/src/App.php'))?.[1]);
expect('native/core/Cargo.toml', /^version = "([^"]+)"/m.exec(read('native/core/Cargo.toml'))?.[1]);
expect('native/bindings/csharp/Mesh2Play.cs', /Version = "([^"]+)"/.exec(read('native/bindings/csharp/Mesh2Play.cs'))?.[1]);
expect('README.md', /\*\*Version ([^*]+)\*\*/.exec(read('README.md'))?.[1]);
expect('README.es.md', /\*\*Versión ([^*]+)\*\*/.exec(read('README.es.md'))?.[1]);
for (const p of [...readdirSync(new URL('packages/', root)).map((d) => `packages/${d}/README.md`), 'hub-php/README.md', 'native/README.md']) {
  expect(p, /^Mesh2Play (\S+) · developed by Serot\.Dev/m.exec(read(p))?.[1]);
}
// "Unreleased" (Keep a Changelog) collects what is not released yet: the newest numbered entry must match.
expect('CHANGELOG.md (newest entry)', /^## \[(?!Unreleased\])([^\]]+)\]/m.exec(read('CHANGELOG.md'))?.[1]);

if (found.length) {
  for (const f of found) console.error(`✖ ${f}`);
  process.exit(1);
}
console.log(`version ${want} everywhere (${readdirSync(new URL('packages/', root)).length} packages, projects, core, PHP hub, Rust, C#, READMEs, CHANGELOG)`);

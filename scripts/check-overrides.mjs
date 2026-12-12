// Mesh2Play — developed by Serot.Dev — MIT License
// Every entry in package.json "overrides" is a temporary fix for a dependency that is behind.
// This fails as soon as one is no longer needed, with what to remove, so none stays forever.
// Run by `npm run docs:check`.
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const major = (range) => Number(/(\d+)/.exec(range ?? '')?.[1] ?? NaN);
const dep = (pkg, name) => require(`${pkg}/package.json`).dependencies?.[name];

/** Each override we keep: why, and the test that says it is still needed. */
const known = {
  typedoc: {
    why: 'typedoc depends on minimatch 10 (GHSA-g3hv-75wg-m249); scripts/minimatch-for-typedoc adapts minimatch 11',
    needed: () => major(dep('typedoc', 'minimatch')) < 11,
    remove: 'typedoc now depends on minimatch 11+: delete scripts/minimatch-for-typedoc, the "typedoc" entry in "overrides" and (if unused) the minimatch devDependency; then npm install, npm audit, npm run docs:api (see scripts/minimatch-for-typedoc/README.md)',
  },
  vitepress: {
    why: 'vitepress 1 depends on vite 5, whose esbuild (<=0.24.2) lets any website read the dev server (GHSA-67mh-4wv8-2f99); vite 6 uses a fixed esbuild',
    needed: () => major(dep('vitepress', 'vite')) < 6,
    remove: 'vitepress now depends on vite 6+: delete the "vitepress" entry in "overrides", then npm install, npm audit and npm run docs:build',
  },
};

const problems = [];
for (const name of Object.keys(root.overrides ?? {})) {
  const k = known[name];
  if (!k) problems.push(`override "${name}" is not listed in scripts/check-overrides.mjs: add why it is there and when it can go`);
  else if (!k.needed()) problems.push(`override "${name}" is no longer needed: ${k.remove}`);
}
for (const name of Object.keys(known)) if (!(name in (root.overrides ?? {}))) problems.push(`scripts/check-overrides.mjs lists "${name}", which is no longer in "overrides": remove it from the list`);
if (problems.length) {
  for (const p of problems) console.error(`✖ ${p}`);
  process.exit(1);
}
console.log(`${Object.keys(known).length} temporary overrides, each still needed: ${Object.values(known).map((k) => k.why).join('; ')}`);

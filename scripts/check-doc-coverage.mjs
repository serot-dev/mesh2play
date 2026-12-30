// Mesh2Play — developed by Serot.Dev — MIT License
// Every public function, class and constant of every way into every package must be explained in the
// guides or its package page, in English and in Spanish. Types are covered by the API
// reference (every one has a doc comment). Run by `npm run docs:check`.
import fs from 'node:fs';
import ts from 'typescript';
import { sources } from './sources.mjs';

const read = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => fs.readFileSync(`${dir}/${f}`, 'utf8')).join('\n');
const enDocs = read('docs/guide');
const esDocs = read('docs/es/guide');
const ways = Object.entries(sources());
const program = ts.createProgram(ways.map(([, file]) => file), {
  module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, moduleResolution: ts.ModuleResolutionKind.Bundler, skipLibCheck: true, noEmit: true,
  paths: Object.fromEntries(ways.map(([name, file]) => [name, [file]])),
});
const checker = program.getTypeChecker();
const problems = [];
let total = 0;
for (const [name, file] of ways) {
  const [, dir] = /(.*\/packages\/[^/]+)\//.exec(file);
  const page = dir.split('/').pop();
  // (The edge hub is not on the site: its README explains it.)
  const own = page === 'edge' ? ['packages/edge/README.md', 'packages/edge/README.es.md'] : [`docs/packages/${page}.md`, `docs/es/packages/${page}.md`];
  const [en, es] = [fs.readFileSync(own[0], 'utf8') + enDocs, fs.readFileSync(own[1], 'utf8') + esDocs];
  for (const e of checker.getExportsOfModule(checker.getSymbolAtLocation(program.getSourceFile(file)))) {
    const thing = e.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(e) : e;
    // (A type; or a name passed on from another package, which is explained with that package.)
    if (!(thing.flags & ts.SymbolFlags.Value) || !thing.declarations?.[0]?.getSourceFile().fileName.startsWith(`${dir}/`)) continue;
    total++;
    const re = new RegExp(`\\b${e.name}\\b`);
    if (!re.test(en)) problems.push(`EN ${name}: ${e.name}`);
    if (!re.test(es)) problems.push(`ES ${name}: ${e.name}`);
  }
}
if (problems.length) {
  console.error(`Public exports not explained in the docs:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`doc coverage: ${total} public functions, classes and constants explained in EN and ES`);

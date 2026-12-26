// Mesh2Play — developed by Serot.Dev — MIT License
// Every public function, class and constant of every package must be explained
// in the guides, recipes or its package page, in English and in Spanish.
// Types are covered by the API reference (every one has a doc comment).
import fs from 'node:fs';

const read = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => fs.readFileSync(`${dir}/${f}`, 'utf8')).join('\n');
const enDocs = read('docs/guide') + read('docs/recipes');
const esDocs = read('docs/es/guide') + read('docs/es/recipes');
const problems = [];
let total = 0;
for (const p of fs.readdirSync('packages')) {
  if (!fs.existsSync(`packages/${p}/dist/index.d.ts`)) {
    console.error(`check-doc-coverage: packages/${p}/dist is missing; run \`npm run build\` first`);
    process.exit(1);
  }
  // (Every way in: the hub's client and its server.)
  const dts = ['index', 'server'].map((x) => `packages/${p}/dist/${x}.d.ts`).filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  const names = new Set();
  // (Names passed on from another package, `export { … } from '…'`, are explained with that package.)
  for (const m of dts.matchAll(/export \{([^}]+)\}(?!\s*from)/g)) {
    for (const n of m[1].split(',')) {
      if (n.trim().startsWith('type ')) continue;
      const x = n.trim().split(/\s+as\s+/).pop().trim();
      if (x && !x.startsWith('_')) names.add(x);
    }
  }
  for (const m of dts.matchAll(/export (?:declare )?(?:abstract )?(?:class|function|const|enum) ([A-Za-z0-9_]+)/g)) names.add(m[1]);
  const en = fs.readFileSync(`docs/packages/${p}.md`, 'utf8') + enDocs;
  const es = fs.readFileSync(`docs/es/packages/${p}.md`, 'utf8') + esDocs;
  for (const n of names) {
    total++;
    const re = new RegExp(`\\b${n}\\b`);
    if (!re.test(en)) problems.push(`EN @mesh2play/${p}: ${n}`);
    if (!re.test(es)) problems.push(`ES @mesh2play/${p}: ${n}`);
  }
}
if (problems.length) {
  console.error(`Public exports not explained in the docs:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`doc coverage: ${total} public functions, classes and constants explained in EN and ES`);

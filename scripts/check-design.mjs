// Mesh2Play — developed by Serot.Dev — MIT License
// Checks the design contract in design/: the API declarations (design/api/*.d.ts) must compile
// under strict TypeScript, and every ```ts block of the design pages must compile against them,
// so the pages cannot describe an API the contract does not have. Names a block uses without
// declaring (`player`, `pos`…) become `any`. Opt out a block with ```ts no-check.
// Run by `npm run docs:check`.
import ts from 'typescript';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'design');
const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const all = walk(dir);
const decls = all.filter((f) => f.endsWith('.d.ts'));
const pages = all.filter((f) => f.endsWith('.md'));

const snippets = [];
for (const f of pages) {
  const lines = readFileSync(f, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^```(ts|typescript)(.*)$/.exec(lines[i]);
    if (!m) continue;
    let j = i + 1;
    while (j < lines.length && !lines[j].startsWith('```')) j++;
    if (!/no-check/.test(m[2])) snippets.push({ file: f.slice(root.length + 1), line: i + 2, code: lines.slice(i + 1, j).join('\n') });
    i = j;
  }
}

const opts = {
  module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true, noEmit: true, skipLibCheck: false, lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'], types: [], baseUrl: root,
  paths: { mesh2play: ['design/api/mesh2play.d.ts'], '@mesh2play/*': ['design/api/*.d.ts'] },
};
// Top-level await, implicit any in a snippet's own callbacks, names declared twice across blocks.
const IGNORE = new Set([1375, 1378, 7006, 7031, 2451, 2393, 2300]);
const MISSING = new Set([2304, 2552, 2582, 18004]);

function build(sn, declared) {
  const lines = sn.code.split('\n');
  const imports = lines.filter((l) => /^\s*import\b/.test(l)).join('\n');
  const rest = lines.filter((l) => !/^\s*import\b/.test(l)).join('\n');
  const decl = [...declared].map((n) => `declare let ${n}: any;`).join('\n');
  if (/^export\s/m.test(rest)) return `${imports}\n${decl}\n${rest}\n`;
  return `${imports}\n${decl}\nexport {};\nasync function __snippet(): Promise<unknown> {\n${rest}\nreturn undefined;\n}\n`;
}

const name = (i) => join(root, 'design', `__snippet_${i}__.ts`);
const declared = snippets.map(() => new Set());
let prog;
let diags = new Map();
for (let round = 0; round < 6; round++) {
  const srcs = new Map(snippets.map((sn, i) => [name(i), build(sn, declared[i])]));
  const host = ts.createCompilerHost(opts);
  const orig = host.getSourceFile;
  host.getSourceFile = (f, l) => (srcs.has(f) ? ts.createSourceFile(f, srcs.get(f), l) : orig(f, l));
  host.fileExists = ((fe) => (f) => srcs.has(f) || fe(f))(host.fileExists);
  prog = ts.createProgram([...decls, ...srcs.keys()], opts, host);
  let more = false;
  diags = new Map();
  snippets.forEach((sn, i) => {
    const sf = prog.getSourceFile(name(i));
    const d = [...prog.getSyntacticDiagnostics(sf), ...prog.getSemanticDiagnostics(sf)];
    diags.set(i, d);
    for (const x of d) {
      if (!MISSING.has(x.code)) continue;
      const n = ts.flattenDiagnosticMessageText(x.messageText, '\n').match(/'([^']+)'/)?.[1];
      if (n && /^[A-Za-z_]\w*$/.test(n) && !declared[i].has(n)) {
        declared[i].add(n);
        more = true;
      }
    }
  });
  if (!more) break;
}

let failures = 0;
for (const f of decls) {
  const sf = prog.getSourceFile(f);
  const d = [...prog.getSyntacticDiagnostics(sf), ...prog.getSemanticDiagnostics(sf)];
  if (!d.length) continue;
  failures++;
  console.log(`\n${f.slice(root.length + 1)}`);
  for (const x of d.slice(0, 6)) {
    const at = x.start === undefined ? '' : `:${sf.getLineAndCharacterOfPosition(x.start).line + 1}`;
    console.log(`  ${at} TS${x.code}: ${ts.flattenDiagnosticMessageText(x.messageText, ' ')}`);
  }
}
snippets.forEach((sn, i) => {
  const real = diags.get(i).filter((d) => !IGNORE.has(d.code) && !MISSING.has(d.code));
  if (!real.length) return;
  failures++;
  console.log(`\n${sn.file}:${sn.line}`);
  for (const d of real.slice(0, 4)) console.log(`  TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
});
console.log(`design: ${decls.length} declaration files and ${snippets.length} snippets checked, ${failures} with errors`);
process.exit(failures ? 1 : 0);

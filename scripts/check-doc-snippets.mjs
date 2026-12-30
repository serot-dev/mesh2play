// Mesh2Play — developed by Serot.Dev — MIT License
// Type-checks every ```ts block of the docs against the real packages, so the
// docs cannot drift from the code. Names a snippet uses but does not declare
// (`hub`, `x`, `player`…) become `any`; exported Mesh2Play names are imported
// automatically. What remains are real mismatches: wrong method names, wrong
// arguments, removed options. Opt out a block with ```ts no-check.
import ts from 'typescript';
import { readFileSync, readdirSync, statSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sources } from './sources.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** Every way into the packages, from its source. */
const ways = sources();
/** The game kit is code to copy: the docs import it as a file of the reader's (`./game-kit`). */
const kit = join(root, 'examples/game-kit/index.ts');
const paths = Object.fromEntries(Object.entries(ways).map(([name, file]) => [name, [file]]));
const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  if (f === 'api' || f === 'node_modules' || f.startsWith('.')) return [];
  return statSync(p).isDirectory() ? walk(p) : p.endsWith('.md') ? [p] : [];
});
const files = [...walk(join(root, 'docs')), join(root, 'README.md'), join(root, 'README.es.md'), ...readdirSync(join(root, 'packages')).map((d) => join(root, 'packages', d, 'README.md'))];

// Every exported value/type of every package, for automatic imports.
const exportsOf = new Map();
for (const [name, idx] of [...Object.entries(ways), ['./examples/game-kit', kit]]) {
  const prog = ts.createProgram([idx], { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, moduleResolution: ts.ModuleResolutionKind.Bundler, skipLibCheck: true, noEmit: true, paths });
  const checker = prog.getTypeChecker();
  const sym = checker.getSymbolAtLocation(prog.getSourceFile(idx));
  for (const e of checker.getExportsOfModule(sym)) if (!exportsOf.has(e.name)) exportsOf.set(e.name, name);
}

const snippets = [];
for (const f of files) {
  const lines = readFileSync(f, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^```(ts|typescript)(.*)$/.exec(lines[i]);
    if (!m) continue;
    const start = i + 1;
    let j = start;
    while (j < lines.length && !lines[j].startsWith('```')) j++;
    if (!/no-check/.test(m[2])) snippets.push({ file: f.slice(root.length + 1), line: start + 1, code: lines.slice(start, j).join('\n') });
    i = j;
  }
}

const opts = {
  module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: false, noEmit: true, skipLibCheck: true, lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'], types: ['node'],
  paths, baseUrl: root, allowJs: false,
};
const IGNORE = new Set([1375, 1378, 2307, 7006, 1208, 2451, 2393, 2300]);
const MISSING = new Set([2304, 2552, 2582, 18004, 2749, 2867, 2868]); // 2867/2868: runtime globals (Bun, Deno) without their types

function build(sn, declared) {
  const imported = new Set();
  for (const m of sn.code.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*'(?:@mesh2play\/[\w/]+|mesh2play|\.\/game-kit)'/g))
    for (const n of m[1].split(',')) imported.add(n.replace(/\btype\b/, '').split(' as ').pop().trim());
  const used = new Set(sn.code.match(/\b[A-Za-z_]\w*\b/g) ?? []);
  const auto = new Map();
  const usedAsApi = (n) => /^[A-Z]/.test(n) || new RegExp(`(^|[^.\\w])${n}\\s*[(<]`).test(sn.code);
  for (const n of used) if (!imported.has(n) && exportsOf.has(n) && usedAsApi(n) && !new RegExp(`(const|let|class|function|interface|type)\\s+${n}\\b|[(,]\\s*${n}\\s*[,)=]`).test(sn.code)) {
    const p = exportsOf.get(n);
    auto.set(p, [...(auto.get(p) ?? []), n]);
  }
  const head = [...auto].map(([p, ns]) => `import { ${ns.join(', ')} } from '${p}';`).join('\n');
  const decl = [...declared].map((n) => `declare let ${n}: any; type ${n} = any;`).join('\n');
  const lines = sn.code.replaceAll("'./game-kit'", "'./examples/game-kit'").split('\n');
  const imports = lines.filter((l) => /^\s*import\b/.test(l)).join('\n');
  const rest = lines.filter((l) => !/^\s*import\b/.test(l)).join('\n');
  // Modules (with exports) stay as they are; other snippets use top-level
  // `return`/`await`, so their body goes inside an async function.
  if (/^export\s/m.test(rest)) return `${head}\n${imports}\n${decl}\n${rest}\n`;
  return `${head}\n${imports}\n${decl}\nexport {};\nasync function __snippet(): Promise<any> {\n${rest}\n}\n`;
}

const name = (i) => join(root, `__snippet_${i}__.ts`);
const declared = snippets.map(() => new Set());
let diags = new Map();
for (let round = 0; round < 6; round++) {
  const srcs = new Map(snippets.map((sn, i) => [name(i), build(sn, declared[i])]));
  const host = ts.createCompilerHost(opts);
  const orig = host.getSourceFile;
  host.getSourceFile = (f, l) => (srcs.has(f) ? ts.createSourceFile(f, srcs.get(f), l) : orig(f, l));
  const prog = ts.createProgram([...srcs.keys()], opts, host);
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

// API outlines ("hub.trades(); hub.sell(uid, …)") use … placeholders and are
// not meant to parse; they are counted, not failed. Everything else must compile.
const outline = (code) => /…|\.\.\.\s*[)\]}]|\{\s*\.\.\.\s*\}|\(\s*\.\.\.|\?\)|^\s*\{/m.test(code);
let failures = 0, outlines = 0;
snippets.forEach((sn, i) => {
  const real = diags.get(i).filter((d) => !IGNORE.has(d.code) && !MISSING.has(d.code));
  if (!real.length) return;
  if (outline(sn.code) && real.some((d) => d.code < 2000)) return void outlines++;
  failures++;
  console.log(`\n${sn.file}:${sn.line}`);
  for (const d of real.slice(0, 4)) console.log(`  TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
});
// PHP blocks: config fragments ('key' => …) are linted inside `return [ … ];`.
const tmp = mkdtempSync(join(tmpdir(), 'm2p-php-'));
let php = 0;
if (spawnSync('php', ['-v']).status === 0) {
  for (const f of files) {
    for (const m of readFileSync(f, 'utf8').matchAll(/```php\n([\s\S]*?)```/g)) {
      php++;
      const code = m[1].trimStart().startsWith('<?php') ? m[1] : `<?php\nreturn [\n${m[1]}\n];\n`;
      const file = join(tmp, `s${php}.php`);
      writeFileSync(file, code);
      const r = spawnSync('php', ['-l', file], { encoding: 'utf8' });
      if (r.status !== 0) {
        failures++;
        console.log(`\n${f.slice(root.length + 1)} (php)\n  ${r.stdout.trim().split('\n')[0]}`);
      }
    }
  }
}
rmSync(tmp, { recursive: true, force: true });
console.log(`\n${snippets.length} TypeScript and ${php} PHP snippets checked (${outlines} API outlines with … placeholders), ${failures} with errors`);
process.exit(failures ? 1 : 0);

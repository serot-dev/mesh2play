// Mesh2Play — developed by Serot.Dev — MIT License
// The drawings of the docs that the READMEs show, as files with their own colours (light and dark).
//   node scripts/drawings.mjs            writes them to docs/public/drawings
//   node scripts/drawings.mjs --check    says whether every drawing can be drawn, in both languages,
//                                        is used in some page, and those files are the newest
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { drawing, drawings } from '../docs/.vitepress/drawings/index.mjs';

const FILES = ['mesh', 'things', 'committee', 'proof', 'hub'];
const DIR = 'docs/public/drawings';
const problems = [];
const pages = (dir) => readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.md') && !/^(api|public|es)[\\/]/.test(f)).map((f) => readFileSync(`${dir}/${f}`, 'utf8')).join('\n');
const text = { en: pages('docs'), es: pages('docs/es') };

for (const name of Object.keys(drawings)) {
  for (const lang of ['en', 'es']) {
    const svg = `${drawing(name, lang, true)}\n`; // (throws if a text does not fit)
    if (!text[lang].includes(`<Drawing name="${name}"`)) problems.push(`${name}: no page in "${lang}" shows it`);
    if (!FILES.includes(name)) continue;
    const file = `${DIR}/${name}${lang === 'es' ? '-es' : ''}.svg`;
    if (!process.argv.includes('--check')) {
      mkdirSync(DIR, { recursive: true });
      writeFileSync(file, svg);
    } else if (!existsSync(file) || readFileSync(file, 'utf8').replace(/\r\n/g, '\n') !== svg) problems.push(`${file} is old: run "node scripts/drawings.mjs"`);
  }
}
if (process.argv.includes('--check') && problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`drawings: ${Object.keys(drawings).length}, each in English and Spanish; ${FILES.length} of them as files for the READMEs`);

// Mesh2Play — developed by Serot.Dev — MIT License
// Every link of the docs to a section (`/guide/hub#backups`, `#limits`) must name a heading that is
// there, and every page must exist in English and in Spanish. (VitePress checks the pages a link
// names, not their sections.) Run by `npm run docs:check`.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { posix } from 'node:path';

/** The id VitePress gives a heading. */
const slugify = (title) => title.normalize('NFKD').replace(/[\u0300-\u036F]/g, '').replace(/[\s~`!@#$%^&*()\-_+=[\]{}|\\;:"'“”‘’<>,.?/]+/g, '-').replace(/^-+|-+$/g, '').replace(/^(\d)/, '_$1').toLowerCase();

const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = `${dir}/${f}`;
  if (f.startsWith('.') || p === 'docs/api' || p === 'docs/public') return [];
  return statSync(p).isDirectory() ? walk(p) : f.endsWith('.md') ? [p] : [];
});
const pages = walk('docs');
const problems = [];
for (const p of pages) {
  const other = p.startsWith('docs/es/') ? p.replace('docs/es/', 'docs/') : p.replace('docs/', 'docs/es/');
  if (!existsSync(other)) problems.push(`${p}: has no ${other}`);
}

/** A page's text without its code blocks, and the ids of its headings. */
const read = (file) => {
  const text = readFileSync(file, 'utf8').replace(/^([ \t]*)(```|~~~)[\s\S]*?^\1\2\s*$/gm, '');
  const seen = new Map();
  const ids = new Set([...text.matchAll(/<[^>]*\bid="([^"]+)"/g)].map((m) => m[1]));
  for (const [, title] of text.matchAll(/^#{1,6} (.+)$/gm)) {
    const own = /\{#([\w-]+)\}\s*$/.exec(title)?.[1];
    // (What a heading shows: a link's text, no marks.)
    const id = own ?? slugify(title.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/`|\*\*|<[^>]+>/g, '').trim());
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    ids.add(n ? `${id}-${n}` : id);
  }
  return { text, ids };
};
const all = new Map(pages.map((p) => [p, read(p)]));
let links = 0;
for (const [p, { text }] of all) {
  for (const [, to] of text.matchAll(/\]\(((?:\/|\.|#)[^)\s]*)\)/g)) {
    const [path, id] = to.split('#');
    if (id === undefined || path.startsWith('/api')) continue;
    links++;
    const at = path === '' ? p : path.startsWith('/') ? `docs${path}` : posix.join(posix.dirname(p), path);
    const file = [at, `${at}.md`, `${at.replace(/\/$/, '')}/index.md`].find((f) => all.has(f));
    if (!file) problems.push(`${p}: ${to} names no page`);
    else if (!all.get(file).ids.has(decodeURIComponent(id))) problems.push(`${p}: ${to} names no heading`);
  }
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`doc links: ${links} links to sections, all there; ${pages.length} pages, each in English and Spanish`);

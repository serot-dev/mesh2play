// Mesh2Play — developed by Serot.Dev — MIT License
// Every way into the packages (`mesh2play`, `@mesh2play/hub`, `@mesh2play/hub/server`…) and the source
// file behind it, read from the `exports` of each package: tests, demos and the games in this
// repository run on the source, with nothing built and no list to keep by hand.
import { readFileSync, readdirSync } from 'node:fs';
import { URL, fileURLToPath } from 'node:url';

const packages = new URL('../packages/', import.meta.url);

/** Way in → source file, the longest first (so `@mesh2play/hub/server` is not taken for `@mesh2play/hub`). */
export function sources() {
  const all = readdirSync(packages).flatMap((dir) => {
    const { name, exports } = JSON.parse(readFileSync(new URL(`${dir}/package.json`, packages), 'utf8'));
    return Object.keys(exports).map((way) => [name + way.slice(1), fileURLToPath(new URL(`${dir}/src/${way === '.' ? 'index' : way.slice(2)}.ts`, packages))]);
  });
  return Object.fromEntries(all.sort(([a], [b]) => b.length - a.length));
}

/** The same as the `alias` of Vite and Vitest, each matching its whole name. */
export const viteAliases = () => Object.entries(sources()).map(([name, file]) => ({ find: new RegExp(`^${name}$`), replacement: file }));

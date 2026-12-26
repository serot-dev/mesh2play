// Mesh2Play — developed by Serot.Dev — MIT License
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Node 20 has no Map.groupBy, which vitest's report of a failed test uses: without it a failure on
// Node 20 showed only "Map.groupBy is not a function", not what failed.
if (!('groupBy' in Map)) {
  const groupBy = <K, T>(items: Iterable<T>, key: (item: T, i: number) => K) => {
    const out = new Map<K, T[]>();
    let i = 0;
    for (const item of items) {
      const k = key(item, i++);
      const list = out.get(k);
      if (list) list.push(item);
      else out.set(k, [item]);
    }
    return out;
  };
  Object.defineProperty(Map, 'groupBy', { value: groupBy, configurable: true, writable: true });
}

const pkgs = ['core', 'ecs', 'world', 'rules', 'sync', 'net', 'trust', 'auth', 'hub', 'mesh', 'client', 'sdk', 'verified'];
const src = (path: string) => fileURLToPath(new URL(`./packages/${path}`, import.meta.url));

export default defineConfig({
  resolve: {
    // Tests run against the source directly, without building.
    alias: [
      ...['iap', 'server'].map((x) => ({ find: `@mesh2play/hub/${x}`, replacement: src(`hub/src/${x}.ts`) })),
      ...pkgs.map((p) => ({ find: new RegExp(`^@mesh2play/${p}$`), replacement: src(`${p}/src/index.ts`) })),
      { find: /^mesh2play$/, replacement: src('mesh2play/src/index.ts') },
    ],
  },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'projects/*/test/**/*.test.ts'],
    // The simulations are seeded, and slow on a busy machine: how fast it is must not decide a test.
    testTimeout: 30_000,
    coverage: { include: ['packages/*/src/**'], reporter: ['text', 'html'] },
  },
});
